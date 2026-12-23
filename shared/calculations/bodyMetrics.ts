import { roundTo } from '../parser/unitConverter';
import type { HealthRecord } from '../schema/types';
import { addDaysToLocalDate } from '../utils/time';

export function calculateBmi(weightKg: number | null, heightCm: number | null): number | null {
  if (weightKg === null || heightCm === null || weightKg <= 0 || heightCm <= 0) {
    return null;
  }
  const heightM = heightCm / 100;
  return roundTo(weightKg / (heightM * heightM), 1);
}

export function getBmiCategoryLabel(bmi: number | null): string {
  if (bmi === null) return '未记录';
  if (bmi < 18.5) return '偏低';
  if (bmi < 24) return '标准区间';
  if (bmi < 28) return '偏高';
  return '需关注';
}

export function getDailyWeightMap(records: HealthRecord[]): Map<string, number> {
  const byDate = new Map<string, HealthRecord>();
  for (const r of records) {
    if (r.deleted || r.metricType !== 'weight' || typeof r.value !== 'number') continue;
    const existing = byDate.get(r.localDate);
    if (!existing || r.occurredAt.localeCompare(existing.occurredAt) >= 0) {
      byDate.set(r.localDate, r);
    }
  }
  const result = new Map<string, number>();
  for (const [d, rec] of byDate.entries()) {
    result.set(d, rec.value as number);
  }
  return result;
}

/**
 * 7-day moving average strictly excluding missing dates (never treating missing as 0).
 */
export function calculate7DayAverageWeight(
  records: HealthRecord[],
  endLocalDate: string,
): { avgKg: number | null; validSamples: number } {
  const map = getDailyWeightMap(records);
  const values: number[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDaysToLocalDate(endLocalDate, -i);
    const val = map.get(d);
    if (typeof val === 'number') values.push(val);
  }
  if (values.length === 0) return { avgKg: null, validSamples: 0 };
  const sum = values.reduce((acc, v) => acc + v, 0);
  return { avgKg: roundTo(sum / values.length, 2), validSamples: values.length };
}

export function getPreviousWeightComparison(
  records: HealthRecord[],
  localDate: string,
): { currentKg: number | null; prevKg: number | null; diffKg: number | null } {
  const map = getDailyWeightMap(records);
  const dates = [...map.keys()].sort();
  const currentKg = map.get(localDate) ?? null;

  const prevDates = dates.filter((d) => d < localDate);
  const prevKg = prevDates.length > 0 ? map.get(prevDates[prevDates.length - 1]) ?? null : null;

  if (currentKg !== null && prevKg !== null) {
    return { currentKg, prevKg, diffKg: roundTo(currentKg - prevKg, 2) };
  }
  // If today has no weight yet, return latest available comparison as null diff for today card
  return { currentKg, prevKg, diffKg: null };
}
