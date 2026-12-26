import { describe, expect, it } from 'vitest';
import {
  applyCandidateNumericEdit,
  getCandidateEditableNumber,
  removeCandidateAt,
  resolveWeightUnitDisambiguation,
} from '@shared/parser/candidateEditor';
import { parseHealthInputRuleBased } from '@shared/parser/ruleParser';
import type { SleepValue, WorkoutValue } from '@shared/schema/types';

describe('Confirm card candidate editing, per-item deletion, and kg/斤 disambiguation (P1)', () => {
  const ref = new Date('2026-12-23T04:00:00Z');

  it('removes individual candidates immutably from a multi-metric batch', () => {
    const res = parseHealthInputRuleBased('体重95.8公斤喝水500毫升', { referenceDate: ref });
    expect(res.candidates).toHaveLength(2);

    const remaining = removeCandidateAt(res.candidates, 0);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].metricType).toBe('water');
    expect(res.candidates).toHaveLength(2);
  });

  it('edits numeric, sleep duration, and workout duration values cleanly', () => {
    const weightRes = parseHealthInputRuleBased('体重95.8公斤', { referenceDate: ref });
    const wEdited = applyCandidateNumericEdit(weightRes.candidates[0], '94.6');
    expect(wEdited.value).toBe(94.6);
    expect(wEdited.displayValue).toBe('94.6 kg');

    const sleepRes = parseHealthInputRuleBased('昨晚十一点睡七点起', { referenceDate: ref });
    expect(getCandidateEditableNumber(sleepRes.candidates[0])).toBe('480');
    const slEdited = applyCandidateNumericEdit(sleepRes.candidates[0], '450');
    expect((slEdited.value as SleepValue).durationMinutes).toBe(450);
    expect(slEdited.displayValue).toContain('7 小时 30 分');

    const wkRes = parseHealthInputRuleBased('跑步30分钟', { referenceDate: ref });
    expect(getCandidateEditableNumber(wkRes.candidates[0])).toBe('30');
    const wkEdited = applyCandidateNumericEdit(wkRes.candidates[0], '45');
    expect((wkEdited.value as WorkoutValue).durationMinutes).toBe(45);
    expect(wkEdited.displayValue).toBe('跑步 45分钟');
  });

  it('switches weight kg/斤 disambiguation cleanly from original spoken number', () => {
    const res = parseHealthInputRuleBased('今天体重110', { referenceDate: ref });
    expect(res.candidates).toHaveLength(1);
    const cand = res.candidates[0];
    expect(cand.ambiguityUnitOptions).toEqual(['kg', '斤']);
    expect(cand.ambiguityOriginalValue).toBe(110);
    expect(cand.confidence).toBeLessThan(0.75);

    const asJin = resolveWeightUnitDisambiguation(cand, '斤');
    expect(asJin.value).toBe(55);
    expect(asJin.unit).toBe('kg');
    expect(asJin.displayValue).toContain('55 kg');
    expect(asJin.confidence).toBeGreaterThanOrEqual(0.95);
    expect(asJin.lowConfidenceReason).toBeUndefined();

    const backToKg = resolveWeightUnitDisambiguation(asJin, 'kg');
    expect(backToKg.value).toBe(110);
    expect(backToKg.displayValue).toBe('110 kg');
  });
});
