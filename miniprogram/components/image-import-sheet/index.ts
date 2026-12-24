import { apiClient, isCloudConfigured } from '../../services/apiClient';
import { appStore } from '../../stores/appStore';
import { buildUserTempCloudPath } from '../../shared/utils/idempotency';
import { DEFAULT_TIMEZONE, formatLocalDate } from '../../shared/utils/time';
import type { ImageScreenshotType, ImageValidationResult } from '../../shared/schema/types';

const IMAGE_TYPE_OPTIONS: Array<{ value: ImageScreenshotType; label: string }> = [
  { value: 'apple_fitness', label: 'Apple Fitness' },
  { value: 'weight_scale', label: '体重秤' },
  { value: 'food_photo', label: '饮食照片' },
  { value: 'lab_report', label: '体检报告' },
];

Component({
  options: {
    styleIsolation: 'apply-shared',
  },
  data: {
    open: false,
    loading: false,
    errorText: '',
    imageType: 'apple_fitness' as ImageScreenshotType,
    imageTypeOptions: IMAGE_TYPE_OPTIONS,
    validation: null as ImageValidationResult | null,
  },
  lifetimes: {
    attached() {
      (this as any)._unsub = appStore.subscribe(() => {
        if (this.data.open !== appStore.imageSheetOpen) {
          this.setData({ open: appStore.imageSheetOpen });
        }
      });
    },
    detached() {
      (this as any)._unsub?.();
    },
  },
  methods: {
    noop() {},
    onClose() {
      appStore.openImageSheet(false);
      this.setData({ open: false, loading: false, errorText: '', validation: null });
    },
    onSelectType(e: WechatMiniprogram.TouchEvent) {
      const value = e.currentTarget.dataset.type as ImageScreenshotType;
      if (value) this.setData({ imageType: value, errorText: '' });
    },
    async onChooseMedia() {
      if (!isCloudConfigured() && !apiClient.isDevMockActive()) {
        this.setData({
          errorText: '云开发环境或视觉识别服务尚未配置，暂不支持截图识别，请使用语音或文字输入。',
          validation: null,
        });
        return;
      }

      let user = apiClient.getCachedUser();
      try {
        user = user ?? (await apiClient.ensureAuth());
      } catch (err: any) {
        this.setData({ errorText: err?.message ?? '获取用户信息失败，请稍后重试' });
        return;
      }

      if (!user.aiEnabled) {
        this.setData({
          errorText: '请先前往「我的」明确授权开启 AI 辅助识别，再使用截图识别功能。',
          validation: null,
        });
        return;
      }

      wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['album', 'camera'],
        sizeType: ['compressed'],
        success: async (mediaRes) => {
          const tempFile = mediaRes.tempFiles?.[0];
          if (!tempFile?.tempFilePath) {
            this.setData({ errorText: '未读取到所选图片，请重新选择' });
            return;
          }
          this.setData({ loading: true, errorText: '', validation: null });
          let uploadedFileID = '';
          try {
            const extMatch = /\.([a-zA-Z0-9]+)$/.exec(tempFile.tempFilePath);
            const ext = extMatch ? extMatch[1] : 'jpg';
            const cloudPath = buildUserTempCloudPath(user!.userId, 'tmp_images', ext);
            const up = await wx.cloud.uploadFile({
              cloudPath,
              filePath: tempFile.tempFilePath,
            });
            uploadedFileID = up.fileID;
            const today = formatLocalDate(new Date(), user!.timezone || DEFAULT_TIMEZONE);
            const res = await apiClient.recognizeImage(up.fileID, this.data.imageType, today);
            if (!res.ok || !res.validation) {
              this.setData({
                loading: false,
                errorText: res.error ?? '截图识别失败，请改用文字或语音记录',
                validation: null,
              });
              return;
            }
            this.setData({
              loading: false,
              validation: res.validation,
              errorText:
                res.validation.acceptedCandidates.length === 0
                  ? '未从图片中提取到可入库的有效健康指标，请确认图片清晰度或改用手动录入。'
                  : '',
            });
          } catch (err: any) {
            if (uploadedFileID && typeof wx !== 'undefined' && wx.cloud?.deleteFile) {
              try {
                await wx.cloud.deleteFile({ fileList: [uploadedFileID] });
              } catch {
                // ignore cleanup failure; cloud storage TTL will sweep orphans
              }
            }
            this.setData({
              loading: false,
              errorText: err?.message ?? '截图上传识别失败，请改用文字记录',
              validation: null,
            });
          }
        },
        fail: () => {
          // User canceled media picker
        },
      });
    },
    async onConfirmImport() {
      const v = this.data.validation;
      if (!v || v.isDuplicate || !v.acceptedCandidates.length) return;
      try {
        await apiClient.commitCandidates(v.acceptedCandidates, '截图识别导入', v.fingerprint);
        appStore.markUndoAvailable(true);
        this.onClose();
        appStore.emit();
        wx.showToast({ title: '已导入确认指标', icon: 'success' });
      } catch (err: any) {
        wx.showToast({ title: err?.message ?? '导入失败', icon: 'none' });
      }
    },
  },
});
