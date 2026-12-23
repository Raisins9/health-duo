import {
  computeDailyExerciseMinutes,
  computeDailyWaterMl,
  getWorkModeOnDay,
  isDeviceWornOnDay,
} from './dailySummary';
import { groupRecordsByDate } from './trendAnalytics';
import { roundTo } from '../parser/unitConverter';
import { WORK_MODE_LABELS } from '../schema/jsonSchema';
import type {
  HealthRecord,
  SleepValue,
  WorkMode,
  WorkModeComparisonResult,
  WorkModeGroupStats,
} from '../schema/types';
import { addDaysToLocalDate, diffDaysBetweenLocalDates } from '../utils/time';

function avg(nums: number[], decimals = 0): number | null {
  if (nums.length === 0) return null;
  return roundTo(nums.reduce((a, b) => a + b, 0) / nums.length, decimals);
}

function getLatestNumeric(dayRecords: HealthRecord[], metricType: string): number | null {
  const arr = dayRecords
    .filter((r) => r.metricType === metricType && typeof r.value === 'number')
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  return arr.length > 0 ? (arr[arr.length - 1].value as number) : null;
}

export function computeWorkModeComparison(params: {
  records: HealthRecord[];
  startDate: string;
  endDate: string;
}): WorkModeComparisonResult {
  const byDate = groupRecordsByDate(params.records);
  const totalDays = Math.max(1, diffDaysBetweenLocalDates(params.startDate, params.endDate) + 1);

  const buckets: Record<
    WorkMode,
    {
      days: number;
      steps: number[];
      energy: number[];
      sleep: number[];
      exercise: number[];
      water: number[];
      excludedNotWornDays: number;
    }
  > = {
    wfh: { days: 0, steps: [], energy: [], sleep: [], exercise: [], water: [], excludedNotWornDays: 0 },
    office: { days: 0, steps: [], energy: [], sleep: [], exercise: [], water: [], excludedNotWornDays: 0 },
    rest: { days: 0, steps: [], energy: [], sleep: [], exercise: [], water: [], excludedNotWornDays: 0 },
    travel: { days: 0, steps: [], energy: [], sleep: [], exercise: [], water: [], excludedNotWornDays: 0 },
  };

  for (let i = 0; i < totalDays; i++) {
    const localDate = addDaysToLocalDate(params.startDate, i);
    const dayRecords = byDate.get(localDate) ?? [];
    const mode = getWorkModeOnDay(dayRecords);
    if (!mode) continue;

    const b = buckets[mode];
    b.days++;

    const worn = isDeviceWornOnDay(dayRecords);
    if (!worn) {
      b.excludedNotWornDays++;
    } else {
      const steps = getLatestNumeric(dayRecords, 'steps');
      const energy = getLatestNumeric(dayRecords, 'active_energy');
      if (steps !== null) b.steps.push(steps);
      if (energy !== null) b.energy.push(energy);
    }

    const sleepRec = dayRecords.filter((r) => r.metricType === 'sleep').slice(-1)[0];
    if (sleepRec) {
      const sl = sleepRec.value as SleepValue;
      if (typeof sl?.durationMinutes === 'number') b.sleep.push(sl.durationMinutes);
    }

    const ex = computeDailyExerciseMinutes(dayRecords);
    if (ex !== null) b.exercise.push(ex);

    const water = computeDailyWaterMl(dayRecords);
    if (water !== null) b.water.push(water);
  }

  const targetModes: WorkMode[] = ['wfh', 'office', 'rest'];
  const groups: WorkModeGroupStats[] = targetModes.map((mode) => {
    const b = buckets[mode];
    return {
      mode,
      label: WORK_MODE_LABELS[mode],
      days: b.days,
      avgSteps: avg(b.steps, 0),
      stepsSamples: b.steps.length,
      avgActiveEnergy: avg(b.energy, 0),
      energySamples: b.energy.length,
      avgSleepMinutes: avg(b.sleep, 0),
      sleepSamples: b.sleep.length,
      avgExerciseMinutes: avg(b.exercise, 0),
      exerciseSamples: b.exercise.length,
      avgWaterMl: avg(b.water, 0),
      waterSamples: b.water.length,
      excludedNotWornDays: b.excludedNotWornDays,
    };
  });

  const wfh = groups.find((g) => g.mode === 'wfh');
  const office = groups.find((g) => g.mode === 'office');
  const stepsDiffWfhVsOffice =
    wfh?.avgSteps !== null &&
    wfh?.avgSteps !== undefined &&
    office?.avgSteps !== null &&
    office?.avgSteps !== undefined
      ? Math.round(wfh.avgSteps - office.avgSteps)
      : null;

  let insightText = '标记更多「居家办公 / 办公室 / 休息」天数后，将自动展示不同场景的活动规律对比。';
  if (stepsDiffWfhVsOffice !== null) {
    if (stepsDiffWfhVsOffice < 0) {
      insightText = `统计期内，居家办公日平均比办公室日少走 ${Math.abs(stepsDiffWfhVsOffice).toLocaleString()} 步（已排除未佩戴设备日）。`;
    } else if (stepsDiffWfhVsOffice > 0) {
      insightText = `统计期内，居家办公日平均比办公室日多走 ${stepsDiffWfhVsOffice.toLocaleString()} 步，节奏保持得很好。`;
    } else {
      insightText = '居家办公日与办公室日的平均步数基本持平。';
    }
  }

  return {
    startDate: params.startDate,
    endDate: params.endDate,
    groups,
    stepsDiffWfhVsOffice,
    insightText,
    nonCausalNotice: '提示：分组对比仅呈现观察到的相关性，不代表直接因果关系。',
  };
}
