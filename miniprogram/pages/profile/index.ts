import { apiClient } from '../../services/apiClient';
import { requestReviewReminderSubscription } from '../../services/subscribeService';
import { SHARE_PERMISSION_LABELS } from '../../shared/schema/jsonSchema';
import type { SharePermissionKey, UserProfile } from '../../shared/schema/types';

Page({
  data: {
    user: null as UserProfile | null,
    permItems: [] as Array<{ key: SharePermissionKey; label: string; enabled: boolean }>,
  },
  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 3 });
    }
    this.loadData();
  },
  loadData() {
    const u = apiClient.getEngine().getCurrentUser();
    const permItems = (Object.keys(SHARE_PERMISSION_LABELS) as SharePermissionKey[]).map((key) => ({
      key,
      label: SHARE_PERMISSION_LABELS[key],
      enabled: Boolean(u.sharePermissions[key]),
    }));
    this.setData({ user: u, permItems });
  },
  onTogglePerm(e: WechatMiniprogram.CustomEvent) {
    const key = e.currentTarget.dataset.key as SharePermissionKey;
    const enabled = Boolean(e.detail.value);
    apiClient.updatePermissions({ [key]: enabled });
    this.loadData();
  },
  onToggleAi(e: WechatMiniprogram.CustomEvent) {
    const enabled = Boolean(e.detail.value);
    const engine = apiClient.getEngine();
    engine.setAiEnabled(engine.getCurrentUser().userId, enabled);
    this.loadData();
  },
  async onSubscribeReminder() {
    const res = await requestReviewReminderSubscription();
    wx.showToast({ title: res.message, icon: 'none' });
  },
  onExportJson() {
    const engine = apiClient.getEngine();
    const bundle = engine.exportUserBundle(engine.getCurrentUser().userId);
    wx.setClipboardData({
      data: JSON.stringify(bundle),
      success: () => wx.showToast({ title: '已复制 JSON 备份', icon: 'success' }),
    });
  },
});
