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
import { METRIC_META_MAP, WORK_MODE_LABELS } from '../../shared/schema/jsonSchema';
import { formatMinutesAsHourMin, roundTo } from '../../shared/parser/unitConverter';
import type {
  DailySummary,
  HealthRecord,
  MealValue,
  ParseHealthResult,
  PartnerSnapshot,
  SleepValue,
  TrendDataPoint,
  UserProfile,
  WorkMode,
  WorkoutValue,
} from '../../shared/schema/types';

const QUICK_INPUT_EXAMPLES = [
  '昨晚十一点睡七点起',
  '体重95.8公斤喝水500毫升',
  '跑步30分钟',
];

interface TodayRecordView extends HealthRecord {
  metricLabel: string;
  canEdit: boolean;
}

function toTodayRecordViews(records: HealthRecord[]): TodayRecordView[] {
  return records.map((r) => ({
    ...r,
    metricLabel: METRIC_META_MAP[r.metricType]?.label ?? r.metricType,
    canEdit: r.metricType !== 'device_worn' && r.metricType !== 'work_mode',
  }));
}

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
    todayRecords: [] as TodayRecordView[],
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
    // Record inline edit modal
    editModalOpen: false,
    editingRecord: null as TodayRecordView | null,
    editInputValue: '',
    editUnitHint: '',
    editSaving: false,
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
      if (!appStore.voiceSheetOpen && !appStore.backfillSheetOpen && !this.data.editModalOpen) {
        this.refresh();
      }
    });
    this.refresh();
  },
  onUnload() {
    (this as any)._unsub?.();
  },
  noop() {},
  async refresh() {
    if (!apiClient.isCloudConfigured() && !apiClient.isDevMockActive()) {
      const today = formatLocalDate(new Date(), DEFAULT_TIMEZONE);
      this.setData({
        dateHeader: formatChineseDateHeader(today),
        greeting: getGreetingByHour(getLocalHour(new Date(), DEFAULT_TIMEZONE), '你好'),
        configError: '尚未配置云开发环境 ID（CLOUD_ENV_ID），请先在 CloudBase 控制台创建环境并部署云函数。',
        summary: null,
        todayRecords: [],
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
        todayRecords: toTodayRecordViews(summary.records ?? []),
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
  onOpenEditRecord(e: WechatMiniprogram.TouchEvent) {
    const recordId = e.currentTarget.dataset.id as string;
    const rec = this.data.todayRecords.find((r) => r.recordId === recordId);
    if (!rec || !rec.canEdit) return;

    let editInputValue = '';
    let editUnitHint = rec.unit || '';
    if (typeof rec.value === 'number') {
      editInputValue = String(rec.value);
    } else if (rec.metricType === 'sleep') {
      editInputValue = String((rec.value as SleepValue)?.durationMinutes ?? '');
      editUnitHint = '分钟';
    } else if (
      rec.metricType === 'strength_training' ||
      rec.metricType === 'cardio_training' ||
      rec.metricType === 'outdoor_activity'
    ) {
      editInputValue = String((rec.value as WorkoutValue)?.durationMinutes ?? '');
      editUnitHint = '分钟';
    } else if (rec.category === 'diet') {
      editInputValue = ((rec.value as MealValue)?.items ?? []).join('、');
      editUnitHint = '用顿号或逗号分隔食物';
    }

    appStore.setEditModalOpen(true);
    this.setData({
      editModalOpen: true,
      editingRecord: rec,
      editInputValue,
      editUnitHint,
      editSaving: false,
    });
  },
  onEditInput(e: WechatMiniprogram.Input) {
    this.setData({ editInputValue: e.detail.value });
  },
  onCloseEditModal() {
    appStore.setEditModalOpen(false);
    this.setData({ editModalOpen: false, editingRecord: null, editInputValue: '', editSaving: false });
  },
  async onSaveEditRecord() {
    const rec = this.data.editingRecord;
    if (!rec || this.data.editSaving) return;
    const raw = this.data.editInputValue.trim();
    if (!raw) {
      wx.showToast({ title: '请输入修改后的内容', icon: 'none' });
      return;
    }

    let nextValue: HealthRecord['value'] = rec.value;
    let nextDisplay = rec.displayValue ?? '';

    if (typeof rec.value === 'number') {
      const num = Number(raw);
      if (Number.isNaN(num) || !Number.isFinite(num)) {
        wx.showToast({ title: '请输入有效数字', icon: 'none' });
        return;
      }
      const norm =
        rec.metricType === 'weight' || rec.metricType === 'waist' || rec.metricType === 'body_fat' || rec.metricType === 'distance'
          ? roundTo(num, 2)
          : Math.round(num);
      nextValue = norm;
      nextDisplay = `${norm}${rec.unit ? ` ${rec.unit}` : ''}`;
    } else if (rec.metricType === 'sleep') {
      const mins = Math.round(Number(raw));
      if (Number.isNaN(mins) || mins < 10 || mins > 1200) {
        wx.showToast({ title: '睡眠时长需在 10~1200 分钟之间', icon: 'none' });
        return;
      }
      const prev = rec.value as SleepValue;
      nextValue = { ...prev, durationMinutes: mins };
      const baseText = formatMinutesAsHourMin(mins);
      nextDisplay = prev.sleepKind === 'in_bed' ? `${baseText}（卧床时长）` : baseText;
    } else if (
      rec.metricType === 'strength_training' ||
      rec.metricType === 'cardio_training' ||
      rec.metricType === 'outdoor_activity'
    ) {
      const mins = Math.round(Number(raw));
      if (Number.isNaN(mins) || mins < 1 || mins > 600) {
        wx.showToast({ title: '运动时长需在 1~600 分钟之间', icon: 'none' });
        return;
      }
      const prev = rec.value as WorkoutValue;
      nextValue = { ...prev, durationMinutes: mins };
      nextDisplay = `${prev.activityName} ${mins}分钟`;
    } else if (rec.category === 'diet') {
      const items = raw
        .split(/[，,、]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (items.length === 0) {
        wx.showToast({ title: '请至少保留一项食物', icon: 'none' });
        return;
      }
      const prev = rec.value as MealValue;
      nextValue = { ...prev, items, rawText: raw };
      nextDisplay = items.join('、');
    }

    this.setData({ editSaving: true });
    try {
      await apiClient.updateRecord(rec.recordId, nextValue, nextDisplay);
      appStore.markUndoAvailable(true);
      this.onCloseEditModal();
      wx.showToast({ title: '记录已更新', icon: 'success' });
      await this.refresh();
    } catch (err: any) {
      this.setData({ editSaving: false });
      wx.showToast({ title: err?.message ?? '修改失败', icon: 'none' });
    }
  },
  onDeleteRecord(e: WechatMiniprogram.TouchEvent) {
    const recordId = e.currentTarget.dataset.id as string;
    const rec = this.data.todayRecords.find((r) => r.recordId === recordId);
    if (!rec) return;

    wx.showModal({
      title: '删除这条记录',
      content: `确定删除「${rec.metricLabel}：${rec.displayValue || rec.value}」吗？`,
      confirmText: '确认删除',
      confirmColor: '#c65d47',
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await apiClient.deleteRecord(recordId);
          wx.showToast({ title: '已删除记录', icon: 'success' });
          await this.refresh();
        } catch (err: any) {
          wx.showToast({ title: err?.message ?? '删除失败', icon: 'none' });
        }
      },
    });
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
  onOpenBackfill() {
    appStore.openBackfillSheet(true);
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
