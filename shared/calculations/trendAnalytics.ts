import { computeDailyExerciseMinutes, computeDailyWaterMl, isDeviceWornOnDay } from './dailySummary';
import { roundTo } from '../parser/unitConverter';
import { METRIC_META_MAP } from '../schema/jsonSchema';
import type {
  HealthRecord,
  LabValue,
  MetricType,
  SleepValue,
  TrendDataPoint,
  TrendSeriesResult,
} from '../schema/types';
import { addDaysToLocalDate, diffDaysBetweenLocalDates } from '../utils/time';

const WATCH_DEPENDENT_METRICS = new Set<MetricType>([
  'steps',
  'distance',
  'active_energy',
  'stand_hours',
]);

export function groupRecordsByDate(records: HealthRecord[]): Map<string, HealthRecord[]> {
  const map = new Map<string, HealthRecord[]>();
  for (const r of records) {
    if (r.deleted) continue;
    const arr = map.get(r.localDate) ?? [];
    arr.push(r);
    map.set(r.localDate, arr);
  }
  return map;
}

function extractDailyScalar(dayRecords: HealthRecord[], metricType: MetricType): number | null {
  if (metricType === 'water') return computeDailyWaterMl(dayRecords);
  if (metricType === 'exercise_minutes') return computeDailyExerciseMinutes(dayRecords);

  const filtered = dayRecords
    .filter((r) => r.metricType === metricType)
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));

  if (filtered.length === 0) return null;
  const last = filtered[filtered.length - 1];

  if (metricType === 'sleep') {
    return (last.value as SleepValue)?.durationMinutes ?? null;
  }
  if (metricType.startsWith('lab_')) {
    const lab = last.value as LabValue;
    return typeof lab?.numericValue === 'number' ? lab.numericValue : null;
  }
  return typeof last.value === 'number' ? last.value : null;
}

export function computeTrendSeries(params: {
  records: HealthRecord[];
  metricType: MetricType;
  startDate: string;
  endDate: string;
}): TrendSeriesResult {
  const byDate = groupRecordsByDate(params.records);
  const totalDays = Math.max(1, diffDaysBetweenLocalDates(params.startDate, params.endDate) + 1);
  const points: TrendDataPoint[] = [];
  const validValues: number[] = [];
  let excludedNotWornDays = 0;

  // Build extended map for smooth 7-day moving average calculation on weight
  const needsMa7 = params.metricType === 'weight';
  const weightLookup = new Map<string, number>();
  if (needsMa7) {
    for (let i = -6; i < totalDays; i++) {
      const d = addDaysToLocalDate(params.startDate, i);
      const val = extractDailyScalar(byDate.get(d) ?? [], 'weight');
      if (val !== null) weightLookup.set(d, val);
    }
  }

  for (let i = 0; i < totalDays; i++) {
    const localDate = addDaysToLocalDate(params.startDate, i);
    const dayRecords = byDate.get(localDate) ?? [];
    const worn = isDeviceWornOnDay(dayRecords);

    if (!worn && WATCH_DEPENDENT_METRICS.has(params.metricType)) {
      excludedNotWornDays++;
      points.push({ localDate, value: null, excludedNotWorn: true });
      continue;
    }

    const val = extractDailyScalar(dayRecords, params.metricType);
    if (val !== null) validValues.push(val);

    let ma7: number | null | undefined;
    if (needsMa7) {
      const windowVals: number[] = [];
      for (let w = 6; w >= 0; w--) {
        const wd = addDaysToLocalDate(localDate, -w);
        const wv = weightLookup.get(wd);
        if (typeof wv === 'number') windowVals.push(wv);
      }
      ma7 =
        windowVals.length > 0
          ? roundTo(windowVals.reduce((a, b) => a + b, 0) / windowVals.length, 2)
          : null;
    }

    points.push({ localDate, value: val, ma7 });
  }

  const denominator = Math.max(1, totalDays - excludedNotWornDays);
  const coverageRate = roundTo(Math.min(1, validValues.length / denominator), 3);
  const average =
    validValues.length > 0
      ? roundTo(validValues.reduce((a, b) => a + b, 0) / validValues.length, 1)
      : null;
  const min = validValues.length > 0 ? Math.min(...validValues) : null;
  const max = validValues.length > 0 ? Math.max(...validValues) : null;
  const changeFromFirstToLast =
    validValues.length >= 2
      ? roundTo(validValues[validValues.length - 1] - validValues[0], 2)
      : null;

  const meta = METRIC_META_MAP[params.metricType];
  return {
    metricType: params.metricType,
    label: meta?.label ?? params.metricType,
    unit: meta?.defaultUnit ?? '',
    startDate: params.startDate,
    endDate: params.endDate,
    totalDays,
    validSamples: validValues.length,
    excludedNotWornDays,
    coverageRate,
    average,
    min,
    max,
    changeFromFirstToLast,
    points,
  };
}
