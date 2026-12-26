import { apiClient } from '../../services/apiClient';
import type {
  AchievementSummary,
  EncouragementMessage,
  FamilySpace,
  PartnerSnapshot,
} from '../../shared/schema/types';

Page({
  data: {
    configError: '',
    family: null as FamilySpace | null,
    partner: null as PartnerSnapshot | null,
    encouragements: [] as EncouragementMessage[],
    achievements: null as AchievementSummary | null,
    inviteCode: '',
    inviteInput: '',
  },
  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 2 });
    }
    this.loadData();
  },
  async loadData() {
    if (!apiClient.isCloudConfigured() && !apiClient.isDevMockActive()) {
      this.setData({
        configError: '尚未配置云开发环境 ID（CLOUD_ENV_ID），请完成 CloudBase 配置后使用夫妻空间。',
        family: null,
        partner: null,
        encouragements: [],
        achievements: null,
      });
      return;
    }

    this.setData({ configError: '' });
    try {
      await apiClient.ensureAuth();
      const [family, partner, encouragements, achievements] = await Promise.all([
        apiClient.getFamily(),
        apiClient.getPartnerSnapshot(),
        apiClient.getEncouragements(),
        apiClient.getAchievements(),
      ]);
      this.setData({ family, partner, encouragements, achievements });
    } catch (err: any) {
      this.setData({ configError: err?.message ?? '加载家庭空间失败' });
    }
  },
  onInviteInput(e: WechatMiniprogram.Input) {
    this.setData({ inviteInput: e.detail.value });
  },
  async onSendEncourage(e: WechatMiniprogram.TouchEvent) {
    const text = e.currentTarget.dataset.text as string;
    try {
      await apiClient.sendEncouragement(text, '💚');
      wx.showToast({ title: '已发送鼓励', icon: 'success' });
      await this.loadData();
    } catch (err: any) {
      wx.showToast({ title: err?.message ?? '发送失败', icon: 'none' });
    }
  },
  async onCreateInvite() {
    try {
      const inv = await apiClient.createInvite();
      this.setData({ inviteCode: inv.code });
      wx.showToast({ title: '已生成 15 分钟有效邀请码', icon: 'none' });
    } catch (err: any) {
      wx.showToast({ title: err?.message ?? '生成邀请码失败', icon: 'none' });
    }
  },
  async onAcceptInvite() {
    const code = this.data.inviteInput.trim();
    if (!/^\d{6}$/.test(code)) {
      wx.showToast({ title: '请输入 6 位数字邀请码', icon: 'none' });
      return;
    }
    try {
      await apiClient.acceptInvite(code);
      this.setData({ inviteInput: '', inviteCode: '' });
      wx.showToast({ title: '家庭绑定成功', icon: 'success' });
      await this.loadData();
    } catch (err: any) {
      wx.showToast({ title: err?.message ?? '绑定失败', icon: 'none' });
    }
  },
  onUnbind() {
    wx.showModal({
      title: '解除家庭绑定',
      content: '解除后将立即撤销双方的全部 6 项共享权限，不会删除各自的历史健康记录。确定解除吗？',
      confirmText: '确认解除',
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await apiClient.unbindFamily();
          this.setData({ inviteCode: '' });
          wx.showToast({ title: '已解除绑定并撤销共享', icon: 'success' });
          await this.loadData();
        } catch (err: any) {
          wx.showToast({ title: err?.message ?? '解绑失败', icon: 'none' });
        }
      },
    });
  },
});
