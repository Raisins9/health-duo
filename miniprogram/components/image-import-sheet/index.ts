import { apiClient } from '../../services/apiClient';
import { appStore } from '../../stores/appStore';
import type { ImageValidationResult } from '../../shared/schema/types';

Component({
  data: {
    open: false,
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
    onClose() {
      appStore.openImageSheet(false);
      this.setData({ open: false, validation: null });
    },
    async onChooseMedia() {
      wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['album', 'camera'],
        success: async () => {
          const today = apiClient.getEngine().getTodayDate();
          const v = await apiClient.recognizeImageMockOrCloud('apple_fitness', today, [
            { label: '今日步数', rawText: '8,150 步', value: 8150, unit: '步', contextHint: 'today', metricTypeHint: 'steps' },
            { label: '活动热量', rawText: '420/600 千卡', value: '420/600', unit: 'kcal', contextHint: 'active_energy', metricTypeHint: 'active_energy' },
            { label: '全年平均步数', rawText: '6,820 步', value: 6820, unit: '步', contextHint: 'year_avg', metricTypeHint: 'steps' },
          ]);
          this.setData({ validation: v });
        },
      });
    },
    async onConfirmImport() {
      const v = this.data.validation;
      if (!v || v.isDuplicate || !v.acceptedCandidates.length) return;
      await apiClient.commitCandidates(v.acceptedCandidates, '截图识别导入', v.fingerprint);
      this.onClose();
      appStore.emit();
      wx.showToast({ title: '已导入确认指标', icon: 'success' });
    },
  },
});
