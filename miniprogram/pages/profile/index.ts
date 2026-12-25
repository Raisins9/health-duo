import { apiClient } from '../../services/apiClient';
import { privacyService } from '../../services/privacyService';
import { requestHabitReminderSubscription } from '../../services/subscribeService';
import { SHARE_PERMISSION_LABELS } from '../../shared/schema/jsonSchema';
import { roundTo } from '../../shared/parser/unitConverter';
import type { AchievementSummary, SharePermissionKey, UserProfile } from '../../shared/schema/types';

Page({
  data: {
    configError: '',
    user: null as UserProfile | null,
    achievements: null as AchievementSummary | null,
    permItems: [] as Array<{ key: SharePermissionKey; label: string; enabled: boolean }>,
    // Editable profile & goals form
    nicknameInput: '',
    heightInput: '',
    goalWeightInput: '',
    goalStepsInput: '',
    goalWaterInput: '',
    goalSleepHoursInput: '',
    savingProfile: false,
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
        achievements: null,
        permItems: [],
      });
      return;
    }

    this.setData({ configError: '' });
    try {
      const [u, achievements] = await Promise.all([
        apiClient.ensureAuth(),
        apiClient.getAchievements().catch(() => null),
      ]);
      const permItems = (Object.keys(SHARE_PERMISSION_LABELS) as SharePermissionKey[]).map((key) => ({
        key,
        label: SHARE_PERMISSION_LABELS[key],
        enabled: Boolean(u.sharePermissions[key]),
      }));
      this.setData({
        user: u,
        achievements,
        permItems,
        nicknameInput: u.nickname,
        heightInput: String(u.heightCm),
        goalWeightInput: String(u.goals.stageWeightTargetKg),
        goalStepsInput: String(u.goals.dailySteps),
        goalWaterInput: String(u.goals.dailyWaterMl),
        goalSleepHoursInput: String(roundTo(u.goals.dailySleepMinutes / 60, 1)),
      });
    } catch (err: any) {
      this.setData({ configError: err?.message ?? '加载用户信息失败' });
    }
  },
  onNicknameInput(e: WechatMiniprogram.Input) {
    this.setData({ nicknameInput: e.detail.value });
  },
  onHeightInput(e: WechatMiniprogram.Input) {
    this.setData({ heightInput: e.detail.value });
  },
  onGoalWeightInput(e: WechatMiniprogram.Input) {
    this.setData({ goalWeightInput: e.detail.value });
  },
  onGoalStepsInput(e: WechatMiniprogram.Input) {
    this.setData({ goalStepsInput: e.detail.value });
  },
  onGoalWaterInput(e: WechatMiniprogram.Input) {
    this.setData({ goalWaterInput: e.detail.value });
  },
  onGoalSleepHoursInput(e: WechatMiniprogram.Input) {
    this.setData({ goalSleepHoursInput: e.detail.value });
  },
  async onSaveProfileAndGoals() {
    const user = this.data.user;
    if (!user || this.data.savingProfile) return;

    const nickname = this.data.nicknameInput.trim().slice(0, 20);
    const heightCm = Number(this.data.heightInput.trim());
    const stageWeightTargetKg = Number(this.data.goalWeightInput.trim());
    const dailySteps = Math.round(Number(this.data.goalStepsInput.trim()));
    const dailyWaterMl = Math.round(Number(this.data.goalWaterInput.trim()));
    const sleepHours = Number(this.data.goalSleepHoursInput.trim());
    const dailySleepMinutes = Math.round(sleepHours * 60);

    if (!nickname) {
      wx.showToast({ title: '昵称不能为空', icon: 'none' });
      return;
    }
    if (Number.isNaN(heightCm) || heightCm < 100 || heightCm > 250) {
      wx.showToast({ title: '身高需在 100~250 cm 之间', icon: 'none' });
      return;
    }
    if (Number.isNaN(stageWeightTargetKg) || stageWeightTargetKg < 25 || stageWeightTargetKg > 250) {
      wx.showToast({ title: '目标体重需在 25~250 kg 之间', icon: 'none' });
      return;
    }
    if (Number.isNaN(dailySteps) || dailySteps < 500 || dailySteps > 100000) {
      wx.showToast({ title: '每日步数目标需在 500~100000 之间', icon: 'none' });
      return;
    }
    if (Number.isNaN(dailyWaterMl) || dailyWaterMl < 200 || dailyWaterMl > 10000) {
      wx.showToast({ title: '每日饮水目标需在 200~10000 ml 之间', icon: 'none' });
      return;
    }
    if (Number.isNaN(sleepHours) || dailySleepMinutes < 180 || dailySleepMinutes > 900) {
      wx.showToast({ title: '每日睡眠目标需在 3~15 小时之间', icon: 'none' });
      return;
    }

    this.setData({ savingProfile: true });
    try {
      await apiClient.updateProfile({
        nickname,
        heightCm: roundTo(heightCm, 1),
        goals: {
          ...user.goals,
          stageWeightTargetKg: roundTo(stageWeightTargetKg, 1),
          dailySteps,
          dailyWaterMl,
          dailySleepMinutes,
        },
      });
      this.setData({ savingProfile: false });
      wx.showToast({ title: '资料与目标已保存', icon: 'success' });
      await this.loadData();
    } catch (err: any) {
      this.setData({ savingProfile: false });
      wx.showToast({ title: err?.message ?? '保存失败，请重试', icon: 'none' });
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
  async onSubscribeReminder() {
    const res = await requestHabitReminderSubscription();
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
              this.setData({ user: null, achievements: null, permItems: [] });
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
