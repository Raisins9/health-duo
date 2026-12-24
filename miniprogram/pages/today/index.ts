import { apiClient } from '../../services/apiClient';
import { createSpeechProvider } from '../../services/speechProvider';
import { appStore } from '../../stores/appStore';
import {
  DEFAULT_TIMEZONE,
  addDaysToLocalDate,
  formatChineseDateHeader,
  formatLocalDate,
  getGreetingByHour,
  getLocalHour,
} from '../../shared/utils/time';
import { WORK_MODE_LABELS } from '../../shared/schema/jsonSchema';
import { formatMinutesAsHourMin } from '../../shared/parser/unitConverter';
import type {
  DailySummary,
  ParseHealthResult,
  PartnerSnapshot,
  TrendDataPoint,
  UserProfile,
  WorkMode,
} from '../../shared/schema/types';

const QUICK_INPUT_EXAMPLES = [
  '昨晚十一点睡七点起',
  '体重95.8公斤喝水500毫升',
  '跑步30分钟',
];

Page({
  data: {
    dateHeader: '',
    greeting: '',
    loading: false,
    configError: '',
    todayDate: '',
    user: null as UserProfile | null,
    partner: null as PartnerSnapshot | null,
    summary: null as DailySummary | null,
    sleepDisplay: '未记录',
    workModeLabel: '未标记',
    weight7Points: [] as TrendDataPoint[],
    steps7Points: [] as TrendDataPoint[],
    canUndo: false,
    speechAvailable: false,
    quickText: '',
    quickParsing: false,
    quickTip: '',
    quickParseResult: null as ParseHealthResult | null,
    quickExamples: QUICK_INPUT_EXAMPLES,
  },
  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 });
    }
    this.refresh();
  },
  onLoad() {
    const speechAvailable = createSpeechProvider().isAvailable();
    this.setData({ speechAvailable });
    (this as any)._unsub = appStore.subscribe(() => {
      this.setData({ canUndo: appStore.lastActionCanUndo });
      if (!appStore.voiceSheetOpen) {
        this.refresh();
      }
    });
    this.refresh();
  },
  onUnload() {
    (this as any)._unsub?.();
  },
  async refresh() {
    if (!apiClient.isCloudConfigured() && !apiClient.isDevMockActive()) {
      const today = formatLocalDate(new Date(), DEFAULT_TIMEZONE);
      this.setData({
        dateHeader: formatChineseDateHeader(today),
        greeting: getGreetingByHour(getLocalHour(new Date(), DEFAULT_TIMEZONE), '你好'),
        configError: '尚未配置云开发环境 ID（CLOUD_ENV_ID），请先在 CloudBase 控制台创建环境并部署云函数。',
        summary: null,
        user: null,
        partner: null,
      });
      return;
    }

    this.setData({ loading: true, configError: '' });
    try {
      const user = await apiClient.ensureAuth();
      const tz = user.timezone || DEFAULT_TIMEZONE;
      const today = formatLocalDate(new Date(), tz);
      const start7 = addDaysToLocalDate(today, -6);

      const [dailyRes, partner, w7, s7] = await Promise.all([
        apiClient.getDailySummary(today),
        apiClient.getPartnerSnapshot().catch(() => null),
        apiClient.getTrend('weight', start7, today),
        apiClient.getTrend('steps', start7, today),
      ]);

      const summary = dailyRes.summary;
      const sleepText = summary.sleepMinutes !== null ? formatMinutesAsHourMin(summary.sleepMinutes) : '未记录';
      this.setData({
        loading: false,
        todayDate: dailyRes.localDate,
        dateHeader: formatChineseDateHeader(dailyRes.localDate),
        greeting: getGreetingByHour(getLocalHour(new Date(), tz), user.nickname),
        user,
        partner,
        summary,
        sleepDisplay: summary.sleepKind === 'in_bed' && summary.sleepMinutes !== null ? `${sleepText}（卧床）` : sleepText,
        workModeLabel: summary.workMode ? WORK_MODE_LABELS[summary.workMode] : '未标记',
        weight7Points: w7.points,
        steps7Points: s7.points,
        canUndo: appStore.lastActionCanUndo,
      });
    } catch (err: any) {
      this.setData({
        loading: false,
        configError: err?.message ?? '加载今日数据失败，请检查网络连接或云开发配置',
      });
    }
  },
  onQuickInput(e: WechatMiniprogram.Input) {
    this.setData({ quickText: e.detail.value, quickTip: '' });
  },
  onTapQuickExample(e: WechatMiniprogram.TouchEvent) {
    const txt = e.currentTarget.dataset.text as string;
    if (!txt) return;
    this.setData({ quickText: txt, quickTip: '' }, () => {
      this.onQuickParse();
    });
  },
  onClearQuickInput() {
    this.setData({ quickText: '', quickParseResult: null, quickTip: '' });
  },
  async onQuickParse() {
    const text = this.data.quickText.trim();
    if (!text || this.data.quickParsing) return;
    this.setData({ quickParsing: true, quickTip: '' });
    try {
      const result = await apiClient.parseInput(text, 'text_rule');
      this.setData({
        quickParsing: false,
        quickParseResult: result,
        quickTip: '',
      });
    } catch (err: any) {
      this.setData({
        quickParsing: false,
        quickTip: err?.message ?? '解析失败，请稍后重试',
      });
    }
  },
  async onQuickSaved() {
    this.setData({ quickText: '', quickParseResult: null, quickTip: '' });
    appStore.markUndoAvailable(true);
    wx.showToast({ title: '已确认保存', icon: 'success' });
    await this.refresh();
  },
  async onQuickWater(e: WechatMiniprogram.TouchEvent) {
    const ml = Number(e.currentTarget.dataset.ml);
    const localDate = this.data.todayDate || formatLocalDate(new Date(), this.data.user?.timezone || DEFAULT_TIMEZONE);
    try {
      await apiClient.commitCandidates(
        [
          {
            candidateId: `w_${Date.now()}`,
            intent: 'create',
            metricType: 'water',
            category: 'lifestyle',
            label: '饮水量（新增）',
            value: ml,
            unit: 'ml',
            displayValue: `${ml} ml`,
            localDate,
            entryMode: 'incremental',
            confidence: 1,
            needsConfirmation: false,
            source: 'quick_action',
          },
        ],
        `快捷记录 +${ml}ml 水`,
        `water_${Date.now()}`,
      );
      appStore.markUndoAvailable(true);
      wx.showToast({ title: `已记录 +${ml}ml`, icon: 'success' });
      await this.refresh();
    } catch (err: any) {
      wx.showToast({ title: err?.message ?? '记录失败', icon: 'none' });
    }
  },
  async onSetWorkMode(e: WechatMiniprogram.TouchEvent) {
    const mode = e.currentTarget.dataset.mode as WorkMode;
    const localDate = this.data.todayDate || formatLocalDate(new Date(), this.data.user?.timezone || DEFAULT_TIMEZONE);
    try {
      await apiClient.commitCandidates(
        [
          {
            candidateId: `wm_${Date.now()}`,
            intent: 'create',
            metricType: 'work_mode',
            category: 'exercise',
            label: '办公模式',
            value: mode,
            unit: '',
            displayValue: WORK_MODE_LABELS[mode],
            localDate,
            entryMode: 'flag',
            confidence: 1,
            needsConfirmation: false,
            source: 'quick_action',
          },
        ],
        `切换办公模式：${WORK_MODE_LABELS[mode]}`,
        `wm_${Date.now()}`,
      );
      appStore.markUndoAvailable(true);
      await this.refresh();
    } catch (err: any) {
      wx.showToast({ title: err?.message ?? '设置失败', icon: 'none' });
    }
  },
  async onMarkNotWorn() {
    const localDate = this.data.todayDate || formatLocalDate(new Date(), this.data.user?.timezone || DEFAULT_TIMEZONE);
    try {
      await apiClient.commitCandidates(
        [
          {
            candidateId: `uw_${Date.now()}`,
            intent: 'create',
            metricType: 'device_worn',
            category: 'exercise',
            label: '设备佩戴状态',
            value: false,
            unit: '',
            displayValue: '未佩戴手表/设备',
            localDate,
            entryMode: 'flag',
            confidence: 1,
            needsConfirmation: false,
            source: 'quick_action',
          },
        ],
        '今天没戴手表',
        `uw_${Date.now()}`,
      );
      appStore.markUndoAvailable(true);
      wx.showToast({ title: '已标记未戴设备', icon: 'success' });
      await this.refresh();
    } catch (err: any) {
      wx.showToast({ title: err?.message ?? '标记失败', icon: 'none' });
    }
  },
  onOpenVoice() {
    appStore.openVoiceSheet(true);
  },
  async onUndo() {
    try {
      const res = await appStore.undoLast();
      if (res.undone) {
        wx.showToast({ title: '已撤销上一条操作', icon: 'none' });
        await this.refresh();
      } else {
        wx.showToast({ title: '暂无可撤销操作', icon: 'none' });
      }
    } catch (err: any) {
      wx.showToast({ title: err?.message ?? '撤销失败', icon: 'none' });
    }
  },
});
