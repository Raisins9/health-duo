import { apiClient } from '../../services/apiClient';
import { appStore } from '../../stores/appStore';
import { formatChineseDateHeader, getGreetingByHour, getLocalHour, addDaysToLocalDate } from '../../shared/utils/time';
import { WORK_MODE_LABELS } from '../../shared/schema/jsonSchema';
import { formatMinutesAsHourMin } from '../../shared/parser/unitConverter';
import type { DailySummary, PartnerSnapshot, TrendDataPoint, UserProfile, WorkMode } from '../../shared/schema/types';

Page({
  data: {
    dateHeader: '',
    greeting: '',
    user: null as UserProfile | null,
    partner: null as PartnerSnapshot | null,
    summary: null as DailySummary | null,
    sleepDisplay: '未记录',
    workModeLabel: '未标记',
    weight7Points: [] as TrendDataPoint[],
    steps7Points: [] as TrendDataPoint[],
    canUndo: false,
  },
  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 });
    }
    this.refresh();
  },
  onLoad() {
    (this as any)._unsub = appStore.subscribe(() => this.refresh());
    this.refresh();
  },
  onUnload() {
    (this as any)._unsub?.();
  },
  refresh() {
    const engine = apiClient.getEngine();
    const user = engine.getCurrentUser();
    const today = engine.getTodayDate();
    const summary = engine.getDailySummary(user.userId, today);
    const partner = engine.getPartnerSnapshot(user.userId);
    const start7 = addDaysToLocalDate(today, -6);
    const w7 = engine.getTrendSeries(user.userId, 'weight', start7, today);
    const s7 = engine.getTrendSeries(user.userId, 'steps', start7, today);
    const sleepText = summary.sleepMinutes !== null ? formatMinutesAsHourMin(summary.sleepMinutes) : '未记录';
    this.setData({
      dateHeader: formatChineseDateHeader(today),
      greeting: getGreetingByHour(getLocalHour(new Date(), user.timezone), user.nickname),
      user,
      partner,
      summary,
      sleepDisplay: summary.sleepKind === 'in_bed' && summary.sleepMinutes !== null ? `${sleepText}（卧床）` : sleepText,
      workModeLabel: summary.workMode ? WORK_MODE_LABELS[summary.workMode] : '未标记',
      weight7Points: w7.points,
      steps7Points: s7.points,
      canUndo: Boolean(engine.getLatestUndoEntry(user.userId)),
    });
  },
  async onQuickWater(e: WechatMiniprogram.TouchEvent) {
    const ml = Number(e.currentTarget.dataset.ml);
    const engine = apiClient.getEngine();
    const user = engine.getCurrentUser();
    await apiClient.commitCandidates([
      {
        candidateId: `w_${Date.now()}`,
        intent: 'create',
        metricType: 'water',
        category: 'lifestyle',
        label: '饮水量（新增）',
        value: ml,
        unit: 'ml',
        displayValue: `${ml} ml`,
        localDate: engine.getTodayDate(),
        entryMode: 'incremental',
        confidence: 1,
        needsConfirmation: false,
        source: 'quick_action',
      },
    ]);
    wx.showToast({ title: `已记录 +${ml}ml`, icon: 'success' });
    this.refresh();
  },
  async onSetWorkMode(e: WechatMiniprogram.TouchEvent) {
    const mode = e.currentTarget.dataset.mode as WorkMode;
    const engine = apiClient.getEngine();
    await apiClient.commitCandidates([
      {
        candidateId: `wm_${Date.now()}`,
        intent: 'create',
        metricType: 'work_mode',
        category: 'exercise',
        label: '办公模式',
        value: mode,
        unit: '',
        displayValue: WORK_MODE_LABELS[mode],
        localDate: engine.getTodayDate(),
        entryMode: 'flag',
        confidence: 1,
        needsConfirmation: false,
        source: 'quick_action',
      },
    ]);
    this.refresh();
  },
  onOpenVoice() {
    appStore.openVoiceSheet(true);
  },
  onOpenImage() {
    appStore.openImageSheet(true);
  },
  onUndo() {
    const res = appStore.undoLast();
    if (res.undone) {
      wx.showToast({ title: '已撤销上一条操作', icon: 'none' });
    }
  },
});
