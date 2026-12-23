import {
  calculate7DayAverageWeight,
  calculateBmi,
  getPreviousWeightComparison,
} from './bodyMetrics';
import { roundTo } from '../parser/unitConverter';
import type {
  DailySummary,
  HealthRecord,
  SleepValue,
  UserGoals,
  WorkMode,
  WorkoutValue,
} from '../schema/types';

/**
 * Compute daily water total safely combining cumulative baseline records
 * and subsequent incremental additions without overwriting or double counting.
 */
export function computeDailyWaterMl(dayRecords: HealthRecord[]): number | null {
  const waterRecords = dayRecords
    .filter((r) => !r.deleted && r.metricType === 'water' && typeof r.value === 'number')
    .sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || Date.parse(a.createdAt) - Date.parse(b.createdAt));

  if (waterRecords.length === 0) return null;

  let total = 0;
  for (const rec of waterRecords) {
    const val = rec.value as number;
    if (rec.entryMode === 'cumulative') {
      total = val;
    } else {
      total += val;
    }
  }
  return Math.round(total);
}

export function isDeviceWornOnDay(dayRecords: HealthRecord[]): boolean {
  const flags = dayRecords
    .filter((r) => !r.deleted && r.metricType === 'device_worn' && typeof r.value === 'boolean')
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  if (flags.length === 0) return true;
  return flags[flags.length - 1].value as boolean;
}

export function getWorkModeOnDay(dayRecords: HealthRecord[]): WorkMode | null {
  const modes = dayRecords
    .filter((r) => !r.deleted && r.metricType === 'work_mode')
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  if (modes.length === 0) return null;
  return modes[modes.length - 1].value as WorkMode;
}

function getLatestNumeric(dayRecords: HealthRecord[], metricType: string): number | null {
  const filtered = dayRecords
    .filter((r) => !r.deleted && r.metricType === metricType && typeof r.value === 'number')
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  if (filtered.length === 0) return null;
  return filtered[filtered.length - 1].value as number;
}

export function computeDailyExerciseMinutes(dayRecords: HealthRecord[]): number | null {
  const summaryRec = getLatestNumeric(dayRecords, 'exercise_minutes');
  const workoutRecs = dayRecords.filter(
    (r) =>
      !r.deleted &&
      (r.metricType === 'strength_training' ||
        r.metricType === 'cardio_training' ||
        r.metricType === 'outdoor_activity'),
  );
  const workoutSum = workoutRecs.reduce((acc, r) => {
    const wk = r.value as WorkoutValue;
    return acc + (wk?.durationMinutes ?? 0);
  }, 0);

  if (summaryRec === null && workoutRecs.length === 0) return null;
  // Avoid double counting if both Apple Watch summary and individual workouts are present
  return Math.max(summaryRec ?? 0, Math.round(workoutSum));
}

export function computeDailySummary(params: {
  records: HealthRecord[];
  localDate: string;
  goals: UserGoals;
  heightCm: number;
}): DailySummary {
  const allActive = params.records.filter((r) => !r.deleted);
  const dayRecords = allActive
    .filter((r) => r.localDate === params.localDate)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  const deviceWorn = isDeviceWornOnDay(dayRecords);
  const workMode = getWorkModeOnDay(dayRecords);
  const weightComp = getPreviousWeightComparison(allActive, params.localDate);
  const avg7 = calculate7DayAverageWeight(allActive, params.localDate);

  // Use today's weight or latest 7d average for BMI reference display if today is missing?
  // Strict rule: weightKg is strictly today's recorded weight (null if missing).
  const weightKg = weightComp.currentKg;
  const bmi = calculateBmi(weightKg, params.heightCm);
  const weightToStageGoalKg =
    weightKg !== null ? roundTo(weightKg - params.goals.stageWeightTargetKg, 2) : null;

  const waistCm = getLatestNumeric(dayRecords, 'waist');
  const steps = getLatestNumeric(dayRecords, 'steps');
  const activeEnergyKcal = getLatestNumeric(dayRecords, 'active_energy');
  const exerciseMinutes = computeDailyExerciseMinutes(dayRecords);
  const waterMl = computeDailyWaterMl(dayRecords);
  const restingHr = getLatestNumeric(dayRecords, 'resting_hr');

  const sleepRecs = dayRecords
    .filter((r) => r.metricType === 'sleep')
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const sleepObj = sleepRecs.length > 0 ? (sleepRecs[sleepRecs.length - 1].value as SleepValue) : null;

  const activityRatio =
    steps !== null && params.goals.dailySteps > 0
      ? roundTo(steps / params.goals.dailySteps, 3)
      : activeEnergyKcal !== null && params.goals.dailyActiveEnergyKcal > 0
        ? roundTo(activeEnergyKcal / params.goals.dailyActiveEnergyKcal, 3)
        : null;

  const exerciseRatio =
    exerciseMinutes !== null && params.goals.dailyExerciseMinutes > 0
      ? roundTo(exerciseMinutes / params.goals.dailyExerciseMinutes, 3)
      : null;

  const waterRatio =
    waterMl !== null && params.goals.dailyWaterMl > 0
      ? roundTo(waterMl / params.goals.dailyWaterMl, 3)
      : null;

  const suggestions = buildGentleSuggestions({
    weightKg,
    steps,
    waterMl,
    exerciseMinutes,
    sleepMinutes: sleepObj?.durationMinutes ?? null,
    workMode,
    deviceWorn,
    goals: params.goals,
  });

  return {
    localDate: params.localDate,
    weightKg,
    weightPrevDiffKg: weightComp.diffKg,
    weight7DayAvgKg: avg7.avgKg,
    weightToStageGoalKg,
    bmi,
    waistCm,
    steps,
    activeEnergyKcal,
    exerciseMinutes,
    waterMl,
    sleepMinutes: sleepObj?.durationMinutes ?? null,
    sleepKind: sleepObj?.sleepKind ?? null,
    sleepBedTime: sleepObj?.bedTime,
    sleepWakeTime: sleepObj?.wakeTime,
    restingHr,
    workMode,
    deviceWorn,
    rings: { activityRatio, exerciseRatio, waterRatio },
    records: dayRecords,
    suggestions,
  };
}

function buildGentleSuggestions(ctx: {
  weightKg: number | null;
  steps: number | null;
  waterMl: number | null;
  exerciseMinutes: number | null;
  sleepMinutes: number | null;
  workMode: WorkMode | null;
  deviceWorn: boolean;
  goals: UserGoals;
}): string[] {
  const tips: string[] = [];

  if (!ctx.deviceWorn) {
    tips.push('今天未佩戴设备，休息好也很重要；本天数据不会拉低你的活动量统计。');
  } else if (ctx.workMode === 'wfh' && (ctx.steps === null || ctx.steps < ctx.goals.dailySteps * 0.6)) {
    tips.push('居家办公容易久坐，午饭后或傍晚可以顺路下楼慢走 15 分钟。');
  }

  if (ctx.waterMl === null) {
    tips.push('手边放一杯温水，从轻松的一小杯 250ml 开始记录今天的饮水。');
  } else if (ctx.waterMl < ctx.goals.dailyWaterMl * 0.6) {
    tips.push(`今天已喝 ${ctx.waterMl}ml，接下来两小时慢慢补充 250~500ml 会很舒服。`);
  }

  if (ctx.sleepMinutes !== null && ctx.sleepMinutes < ctx.goals.dailySleepMinutes - 60) {
    tips.push('昨晚休息时间偏短，今天工作间隙可闭目放松 10 分钟，晚上试着早一点放下手机。');
  }

  if (ctx.exerciseMinutes !== null && ctx.exerciseMinutes >= ctx.goals.dailyExerciseMinutes) {
    tips.push('今天的锻炼目标已经达成啦，记得适当拉伸和补充水分。');
  } else if (ctx.weightKg === null) {
    tips.push('如果方便，随时点下方麦克风说一句“今天体重xx公斤”，30 秒内完成记录。');
  }

  if (tips.length === 0) {
    tips.push('节奏保持得很稳，健康是长期积累的过程，按自己的步调慢慢来就好。');
  }

  return tips.slice(0, 2);
}
