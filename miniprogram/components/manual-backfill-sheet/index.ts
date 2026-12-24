import { apiClient } from '../../services/apiClient';
import { appStore } from '../../stores/appStore';
import { calculateCrossMidnightSleep } from '../../shared/parser/dateResolver';
import { convertWeightToKg, formatMinutesAsHourMin } from '../../shared/parser/unitConverter';
import { DEFAULT_TIMEZONE, formatLocalDate } from '../../shared/utils/time';
import { validateParsedCandidate } from '../../shared/validation/recordValidator';
import type { MetricType, ParsedFieldCandidate, SleepValue, WorkoutValue } from '../../shared/schema/types';

type BackfillTab = 'weight' | 'steps' | 'water' | 'sleep' | 'workout';
type WorkoutKind = 'cardio_training' | 'strength_training' | 'outdoor_activity';

const BACKFILL_TABS: Array<{ key: BackfillTab; label: string }> = [
  { key: 'weight', label: '体重' },
  { key: 'steps', label: '步数' },
  { key: 'water', label: '饮水' },
  { key: 'sleep', label: '睡眠' },
  { key: 'workout', label: '运动' },
];

const WORKOUT_KINDS: Array<{ key: WorkoutKind; label: string; defaultName: string }> = [
  { key: 'cardio_training', label: '有氧', defaultName: '跑步' },
  { key: 'strength_training', label: '力量', defaultName: '力量训练' },
  { key: 'outdoor_activity', label: '户外', defaultName: '散步' },
];

function computeSleepPreview(bedTime: string, wakeTime: string): { durationMinutes: number; preview: string; crossMidnight: boolean } {
  const [bh, bm] = bedTime.split(':').map((n) => Number.parseInt(n, 10));
  const [wh, wm] = wakeTime.split(':').map((n) => Number.parseInt(n, 10));
  const calc = calculateCrossMidnightSleep(bh || 0, bm || 0, wh || 0, wm || 0);
  return {
    durationMinutes: calc.durationMinutes,
    preview: `${formatMinutesAsHourMin(calc.durationMinutes)}（卧床时长）`,
    crossMidnight: calc.crossMidnight,
  };
}

Component({
  options: {
    styleIsolation: 'apply-shared',
  },
  data: {
    open: false,
    saving: false,
    activeTab: 'weight' as BackfillTab,
    tabs: BACKFILL_TABS,
    localDate: formatLocalDate(new Date(), DEFAULT_TIMEZONE),
    // Weight
    weightInput: '',
    weightUnit: 'kg' as 'kg' | '斤',
    // Steps
    stepsInput: '',
    // Water
    waterInput: '',
    waterMode: 'incremental' as 'incremental' | 'cumulative',
    // Sleep
    bedTime: '23:00',
    wakeTime: '07:00',
    sleepPreview: computeSleepPreview('23:00', '07:00').preview,
    // Workout
    workoutKinds: WORKOUT_KINDS,
    workoutKind: 'cardio_training' as WorkoutKind,
    workoutName: '跑步',
    workoutMinutes: '30',
  },
  lifetimes: {
    attached() {
      (this as any)._unsub = appStore.subscribe(() => {
        if (this.data.open !== appStore.backfillSheetOpen) {
          const tz = apiClient.getCachedUser()?.timezone || DEFAULT_TIMEZONE;
          this.setData({
            open: appStore.backfillSheetOpen,
            localDate: formatLocalDate(new Date(), tz),
            saving: false,
          });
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
      appStore.openBackfillSheet(false);
      this.setData({ open: false, saving: false });
    },
    onSwitchTab(e: WechatMiniprogram.TouchEvent) {
      const key = e.currentTarget.dataset.key as BackfillTab;
      if (key) this.setData({ activeTab: key });
    },
    onDateChange(e: WechatMiniprogram.PickerChange) {
      this.setData({ localDate: String(e.detail.value) });
    },
    onWeightInput(e: WechatMiniprogram.Input) {
      this.setData({ weightInput: e.detail.value });
    },
    onWeightUnitChange(e: WechatMiniprogram.TouchEvent) {
      const unit = e.currentTarget.dataset.unit as 'kg' | '斤';
      if (unit) this.setData({ weightUnit: unit });
    },
    onStepsInput(e: WechatMiniprogram.Input) {
      this.setData({ stepsInput: e.detail.value });
    },
    onWaterInput(e: WechatMiniprogram.Input) {
      this.setData({ waterInput: e.detail.value });
    },
    onWaterModeChange(e: WechatMiniprogram.TouchEvent) {
      const mode = e.currentTarget.dataset.mode as 'incremental' | 'cumulative';
      if (mode) this.setData({ waterMode: mode });
    },
    onBedTimeChange(e: WechatMiniprogram.PickerChange) {
      const bedTime = String(e.detail.value);
      const { preview } = computeSleepPreview(bedTime, this.data.wakeTime);
      this.setData({ bedTime, sleepPreview: preview });
    },
    onWakeTimeChange(e: WechatMiniprogram.PickerChange) {
      const wakeTime = String(e.detail.value);
      const { preview } = computeSleepPreview(this.data.bedTime, wakeTime);
      this.setData({ wakeTime, sleepPreview: preview });
    },
    onWorkoutKindChange(e: WechatMiniprogram.TouchEvent) {
      const kind = e.currentTarget.dataset.kind as WorkoutKind;
      const spec = WORKOUT_KINDS.find((k) => k.key === kind);
      if (spec) {
        this.setData({ workoutKind: kind, workoutName: spec.defaultName });
      }
    },
    onWorkoutNameInput(e: WechatMiniprogram.Input) {
      this.setData({ workoutName: e.detail.value });
    },
    onWorkoutMinutesInput(e: WechatMiniprogram.Input) {
      this.setData({ workoutMinutes: e.detail.value });
    },
    buildCandidate(): ParsedFieldCandidate | { error: string } {
      const localDate = this.data.localDate;
      const tab = this.data.activeTab;

      if (tab === 'weight') {
        const raw = Number(this.data.weightInput.trim());
        if (!this.data.weightInput.trim() || Number.isNaN(raw)) {
          return { error: '请输入有效体重数值' };
        }
        const converted = convertWeightToKg(raw, this.data.weightUnit);
        return {
          candidateId: `bf_w_${Date.now()}`,
          intent: 'create',
          metricType: 'weight',
          category: 'body',
          label: '体重',
          value: converted.valueKg,
          unit: 'kg',
          displayValue:
            this.data.weightUnit === '斤'
              ? `${converted.valueKg} kg（${raw} 斤）`
              : `${converted.valueKg} kg`,
          localDate,
          entryMode: 'point',
          confidence: 1,
          needsConfirmation: false,
          source: 'manual',
          measurementSource: '手动补录',
        };
      }

      if (tab === 'steps') {
        const steps = Math.round(Number(this.data.stepsInput.trim()));
        if (!this.data.stepsInput.trim() || Number.isNaN(steps)) {
          return { error: '请输入有效步数' };
        }
        return {
          candidateId: `bf_s_${Date.now()}`,
          intent: 'create',
          metricType: 'steps',
          category: 'exercise',
          label: '步数',
          value: steps,
          unit: '步',
          displayValue: `${steps} 步`,
          localDate,
          entryMode: 'cumulative',
          confidence: 1,
          needsConfirmation: false,
          source: 'manual',
        };
      }

      if (tab === 'water') {
        const ml = Math.round(Number(this.data.waterInput.trim()));
        if (!this.data.waterInput.trim() || Number.isNaN(ml)) {
          return { error: '请输入有效饮水量（ml）' };
        }
        return {
          candidateId: `bf_wa_${Date.now()}`,
          intent: 'create',
          metricType: 'water',
          category: 'lifestyle',
          label: this.data.waterMode === 'cumulative' ? '饮水量（当日累计）' : '饮水量（新增）',
          value: ml,
          unit: 'ml',
          displayValue: `${ml} ml`,
          localDate,
          entryMode: this.data.waterMode,
          confidence: 1,
          needsConfirmation: false,
          source: 'manual',
        };
      }

      if (tab === 'sleep') {
        const calc = computeSleepPreview(this.data.bedTime, this.data.wakeTime);
        const sleepVal: SleepValue = {
          durationMinutes: calc.durationMinutes,
          bedTime: this.data.bedTime,
          wakeTime: this.data.wakeTime,
          sleepKind: 'in_bed',
          crossMidnight: calc.crossMidnight,
        };
        return {
          candidateId: `bf_sl_${Date.now()}`,
          intent: 'create',
          metricType: 'sleep',
          category: 'lifestyle',
          label: '睡眠（卧床时长）',
          value: sleepVal,
          unit: '分钟',
          displayValue: calc.preview,
          localDate,
          entryMode: 'point',
          confidence: 1,
          needsConfirmation: false,
          source: 'manual',
        };
      }

      const mins = Math.round(Number(this.data.workoutMinutes.trim()));
      const name = this.data.workoutName.trim();
      if (!name) return { error: '请输入运动名称' };
      if (!this.data.workoutMinutes.trim() || Number.isNaN(mins)) {
        return { error: '请输入有效运动时长（分钟）' };
      }
      const wkVal: WorkoutValue = {
        activityName: name,
        durationMinutes: mins,
        intensity: 'moderate',
      };
      const metricType: MetricType = this.data.workoutKind;
      return {
        candidateId: `bf_wk_${Date.now()}`,
        intent: 'create',
        metricType,
        category: 'exercise',
        label: WORKOUT_KINDS.find((k) => k.key === this.data.workoutKind)?.label ?? '运动',
        value: wkVal,
        unit: '分钟',
        displayValue: `${name} ${mins}分钟`,
        localDate,
        entryMode: 'point',
        confidence: 1,
        needsConfirmation: false,
        source: 'manual',
      };
    },
    async onSubmit() {
      if (this.data.saving) return;
      const built = this.buildCandidate();
      if ('error' in built) {
        wx.showToast({ title: built.error, icon: 'none' });
        return;
      }
      const check = validateParsedCandidate(built);
      if (!check.valid) {
        const msg = check.issues.find((i) => i.severity === 'error')?.message ?? '输入超出合理范围';
        wx.showToast({ title: msg, icon: 'none' });
        return;
      }

      this.setData({ saving: true });
      try {
        const res = await apiClient.commitCandidates([built], `手动补录：${built.displayValue}`, `bf_${Date.now()}`);
        if (!res.ok && res.errors?.length) {
          this.setData({ saving: false });
          wx.showToast({ title: res.errors[0], icon: 'none' });
          return;
        }
        this.setData({
          saving: false,
          weightInput: '',
          stepsInput: '',
          waterInput: '',
        });
        appStore.markUndoAvailable(true);
        appStore.openBackfillSheet(false);
        wx.showToast({ title: '补录已保存', icon: 'success' });
      } catch (err: any) {
        this.setData({ saving: false });
        wx.showToast({ title: err?.message ?? '保存失败', icon: 'none' });
      }
    },
  },
});
