import { apiClient } from '../../services/apiClient';
import type { EncouragementMessage, FamilySpace, PartnerSnapshot } from '../../shared/schema/types';

Page({
  data: {
    family: null as FamilySpace | null,
    partner: null as PartnerSnapshot | null,
    encouragements: [] as EncouragementMessage[],
    inviteCode: '',
  },
  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 2 });
    }
    this.loadData();
  },
  loadData() {
    const engine = apiClient.getEngine();
    const u = engine.getCurrentUser();
    this.setData({
      family: engine.getFamilySpace(u.userId),
      partner: engine.getPartnerSnapshot(u.userId),
      encouragements: engine.getEncouragements(u.userId),
    });
  },
  onSendEncourage(e: WechatMiniprogram.TouchEvent) {
    const text = e.currentTarget.dataset.text as string;
    const engine = apiClient.getEngine();
    const u = engine.getCurrentUser();
    engine.sendEncouragement(u.userId, text, '💚');
    wx.showToast({ title: '已发送鼓励', icon: 'success' });
    this.loadData();
  },
  onCreateInvite() {
    const engine = apiClient.getEngine();
    const inv = engine.createInviteCode(engine.getCurrentUser().userId);
    this.setData({ inviteCode: inv.code });
  },
});
