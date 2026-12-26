import { convertWeightToKg, formatMinutesAsHourMin, roundTo } from './unitConverter';
import type { ParsedFieldCandidate, SleepValue, WorkoutValue } from '../schema/types';

/**
 * Extract the editable numeric string for a candidate (returns null if non-numeric flag/meal).
 */
export function getCandidateEditableNumber(cand: ParsedFieldCandidate): string | null {
  if (typeof cand.value === 'number') {
    return String(cand.value);
  }
  if (cand.metricType === 'sleep') {
    const sl = cand.value as SleepValue;
    return typeof sl?.durationMinutes === 'number' ? String(sl.durationMinutes) : null;
  }
  if (
    cand.metricType === 'strength_training' ||
    cand.metricType === 'cardio_training' ||
    cand.metricType === 'outdoor_activity'
  ) {
    const wk = cand.value as WorkoutValue;
    return typeof wk?.durationMinutes === 'number' ? String(wk.durationMinutes) : null;
  }
  return null;
}

/**
 * Apply a user-edited numeric value to a candidate, updating value, displayValue, and modify diff.
 */
export function applyCandidateNumericEdit(
  cand: ParsedFieldCandidate,
  rawInput: string,
): ParsedFieldCandidate {
  const num = Number(rawInput.trim());
  if (!rawInput.trim() || Number.isNaN(num) || !Number.isFinite(num)) {
    return cand;
  }

  let nextValue = cand.value;
  let nextDisplay = cand.displayValue;

  if (typeof cand.value === 'number') {
    const normalized =
      cand.metricType === 'weight' || cand.metricType === 'waist' || cand.metricType === 'body_fat' || cand.metricType === 'distance'
        ? roundTo(num, 2)
        : Math.round(num);
    nextValue = normalized;
    nextDisplay = `${normalized}${cand.unit ? ` ${cand.unit}` : ''}`;
  } else if (cand.metricType === 'sleep') {
    const mins = Math.round(num);
    const prev = cand.value as SleepValue;
    const nextSleep: SleepValue = { ...prev, durationMinutes: mins };
    nextValue = nextSleep;
    const baseText = formatMinutesAsHourMin(mins);
    nextDisplay = nextSleep.sleepKind === 'in_bed' ? `${baseText}（卧床时长）` : baseText;
  } else if (
    cand.metricType === 'strength_training' ||
    cand.metricType === 'cardio_training' ||
    cand.metricType === 'outdoor_activity'
  ) {
    const mins = Math.round(num);
    const prev = cand.value as WorkoutValue;
    const nextWk: WorkoutValue = { ...prev, durationMinutes: mins };
    nextValue = nextWk;
    nextDisplay = `${nextWk.activityName} ${mins}分钟`;
  }

  return {
    ...cand,
    value: nextValue,
    displayValue: nextDisplay,
    confidence: Math.max(cand.confidence, 0.98),
    lowConfidenceReason: undefined,
    diff: cand.diff ? { ...cand.diff, afterDisplay: nextDisplay } : undefined,
  };
}

/**
 * Resolve weight unit disambiguation ('kg' vs '斤') from the original spoken number.
 */
export function resolveWeightUnitDisambiguation(
  cand: ParsedFieldCandidate,
  chosenUnit: 'kg' | '斤',
): ParsedFieldCandidate {
  if (cand.metricType !== 'weight') return cand;
  const baseRaw =
    typeof cand.ambiguityOriginalValue === 'number'
      ? cand.ambiguityOriginalValue
      : typeof cand.value === 'number'
        ? cand.value
        : null;
  if (baseRaw === null) return cand;

  const converted = convertWeightToKg(baseRaw, chosenUnit);
  const displayValue =
    chosenUnit === '斤'
      ? `${converted.valueKg} kg（${baseRaw} 斤）`
      : `${converted.valueKg} kg`;

  return {
    ...cand,
    value: converted.valueKg,
    unit: 'kg',
    displayValue,
    confidence: 0.98,
    lowConfidenceReason: undefined,
    ambiguityQuestion: undefined,
    ambiguityOriginalValue: baseRaw,
    measurementSource: chosenUnit === '斤' ? `手动确认单位（原值 ${baseRaw} 斤）` : '手动确认单位（kg）',
    diff: cand.diff ? { ...cand.diff, afterDisplay: displayValue } : undefined,
  };
}

/**
 * Remove a candidate at the specified index immutably.
 */
export function removeCandidateAt(
  candidates: ParsedFieldCandidate[],
  index: number,
): ParsedFieldCandidate[] {
  if (index < 0 || index >= candidates.length) return [...candidates];
  return [...candidates.slice(0, index), ...candidates.slice(index + 1)];
}
