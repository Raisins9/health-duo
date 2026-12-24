import { apiClient } from '../../services/apiClient';
import { privacyService } from '../../services/privacyService';
import { requestReviewReminderSubscription } from '../../services/subscribeService';
import { SHARE_PERMISSION_LABELS } from '../../shared/schema/jsonSchema';
import type { SharePermissionKey, UserProfile } from '../../shared/schema/types';

Page({
  data: {
    configError: '',
    user: null as UserProfile | null,
    permItems: [] as Array<{ key: SharePermissionKey; label: string; enabled: boolean }>,
  },
  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 3 });
    }
    this.loadData();
  },
  async loadData() {
    if (!apiClient.isCloudConfigured() && !apiClient.isDevMockActive()) {
      this.setData({
        configError: '尚未配置云开发环境 ID（CLOUD_ENV_ID），请完成 CloudBase 配置后管理个人设置。',
        user: null,
        permItems: [],
      });
      return;
    }

    this.setData({ configError: '' });
    try {
      const u = await apiClient.ensureAuth();
      const permItems = (Object.keys(SHARE_PERMISSION_LABELS) as SharePermissionKey[]).map((key) => ({
        key,
        label: SHARE_PERMISSION_LABELS[key],
        enabled: Boolean(u.sharePermissions[key]),
      }));
      this.setData({ user: u, permItems });
    } catch (err: any) {
      this.setData({ configError: err?.message ?? '加载用户信息失败' });
    }
  },
  async onTogglePerm(e: WechatMiniprogram.CustomEvent) {
    const key = e.currentTarget.dataset.key as SharePermissionKey;
    const enabled = Boolean(e.detail.value);
    try {
      await apiClient.updatePermissions({ [key]: enabled });
      await this.loadData();
    } catch (err: any) {
      wx.showToast({ title: err?.message ?? '权限更新失败', icon: 'none' });
      await this.loadData();
    }
  },
  async onToggleAi(e: WechatMiniprogram.CustomEvent) {
    const enabled = Boolean(e.detail.value);
    if (enabled) {
      wx.showModal({
        title: 'AI 辅助识别授权说明',
        content:
          '开启后，仅在本地规则无法完全识别或你主动上传截图时，才会将脱敏后的记录文本或临时截图发送至云端 AI 服务；不会发送 OpenID、真实姓名或医院全称，临时图片识别后即刻删除。可随时关闭。',
        confirmText: '同意并开启',
        cancelText: '暂不开启',
        success: async (res) => {
          if (!res.confirm) {
            await this.loadData();
            return;
          }
          try {
            await apiClient.setAiEnabled(true);
            await this.loadData();
            wx.showToast({ title: '已开启 AI 辅助识别', icon: 'success' });
          } catch (err: any) {
            wx.showToast({ title: err?.message ?? '开启失败', icon: 'none' });
            await this.loadData();
          }
        },
      });
      return;
    }

    try {
      await apiClient.setAiEnabled(false);
      await this.loadData();
      wx.showToast({ title: '已关闭 AI 服务（规则解析仍可用）', icon: 'none' });
    } catch (err: any) {
      wx.showToast({ title: err?.message ?? '关闭失败', icon: 'none' });
      await this.loadData();
    }
  },
  async onSubscribeReminder() {
    const res = await requestReviewReminderSubscription();
    wx.showToast({ title: res.message, icon: 'none' });
  },
  onOpenPrivacyContract() {
    privacyService.openPrivacyContract();
  },
  async onExportJson() {
    try {
      const bundle = await apiClient.exportJson();
      wx.setClipboardData({
        data: JSON.stringify(bundle),
        success: () => wx.showToast({ title: '已复制 JSON 备份', icon: 'success' }),
      });
    } catch (err: any) {
      wx.showToast({ title: err?.message ?? '导出 JSON 失败', icon: 'none' });
    }
  },
  async onExportCsv() {
    try {
      const csv = await apiClient.exportCsv();
      wx.setClipboardData({
        data: csv,
        success: () => wx.showToast({ title: '已复制 CSV 备份', icon: 'success' }),
      });
    } catch (err: any) {
      wx.showToast({ title: err?.message ?? '导出 CSV 失败', icon: 'none' });
    }
  },
  onDeleteAllData() {
    wx.showModal({
      title: '永久删除全部数据',
      content: '此操作将永久删除你的个人档案、全部健康记录、提醒、统计缓存，并自动解除家庭绑定与撤销伴侣共享，无法恢复。确定继续吗？',
      confirmText: '继续删除',
      confirmColor: '#c65d47',
      success: (step1) => {
        if (!step1.confirm) return;
        wx.showModal({
          title: '再次确认删除',
          content: '建议先导出 JSON/CSV 备份。确认立即永久删除全部云端与本地数据？',
          confirmText: '确认永久删除',
          confirmColor: '#c65d47',
          success: async (step2) => {
            if (!step2.confirm) return;
            try {
              await apiClient.deleteAllUserData();
              try {
                wx.clearStorageSync();
              } catch {
                // ignore storage cleanup errors
              }
              this.setData({ user: null, permItems: [] });
              wx.showToast({ title: '已永久删除全部数据', icon: 'success' });
            } catch (err: any) {
              wx.showToast({ title: err?.message ?? '删除失败，请重试', icon: 'none' });
            }
          },
        });
      },
    });
  },
});
