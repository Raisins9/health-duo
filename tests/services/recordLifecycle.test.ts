import { describe, expect, it } from 'vitest';
import { MockBackendEngine } from '@shared/mock/mockBackendEngine';
import { DEMO_USER_LIN_ID } from '@shared/mock/seed90Days';
import { parseHealthInputRuleBased } from '@shared/parser/ruleParser';

describe('Record lifecycle: water cumulative/incremental, idempotency, modify and undo', () => {
  it('handles cumulative baseline followed by incremental water additions without overwriting or doubling', () => {
    const engine = new MockBackendEngine({ anchorDate: new Date('2026-12-23T04:00:00Z') });
    const ref = new Date('2026-12-23T04:00:00Z');

    // Set daily cumulative total to 2000ml
    const cumParsed = parseHealthInputRuleBased('今天总共喝了两升水', { referenceDate: ref });
    engine.commitCandidates({
      authenticatedUserId: DEMO_USER_LIN_ID,
      candidates: cumParsed.candidates,
      clientNonce: 'c1',
    });
    expect(engine.getDailySummary(DEMO_USER_LIN_ID).waterMl).toBe(2000);

    // Add 500ml incrementally AFTER cumulative baseline
    const incParsed = parseHealthInputRuleBased('刚刚又喝了500毫升水', { referenceDate: ref });
    engine.commitCandidates({
      authenticatedUserId: DEMO_USER_LIN_ID,
      candidates: incParsed.candidates,
      clientNonce: 'c2',
    });
    expect(engine.getDailySummary(DEMO_USER_LIN_ID).waterMl).toBe(2500);
  });

  it('prevents duplicate submissions via idempotency keys', () => {
    const engine = new MockBackendEngine({ anchorDate: new Date('2026-12-23T04:00:00Z') });
    const parsed = parseHealthInputRuleBased('今天走了8888步', { referenceDate: new Date('2026-12-23T04:00:00Z') });

    const first = engine.commitCandidates({
      authenticatedUserId: DEMO_USER_LIN_ID,
      candidates: parsed.candidates,
    });
    const second = engine.commitCandidates({
      authenticatedUserId: DEMO_USER_LIN_ID,
      candidates: parsed.candidates,
    });

    expect(first.savedRecords).toHaveLength(1);
    expect(second.savedRecords).toHaveLength(0);
    expect(second.duplicateSkipped).toBe(1);
  });

  it('modifies last weight record, increments version, and supports undo rollback', () => {
    const engine = new MockBackendEngine({ anchorDate: new Date('2026-12-23T04:00:00Z') });
    const beforeWeight = engine.getDailySummary(DEMO_USER_LIN_ID).weightKg;
    expect(beforeWeight).toBe(95.6);

    const parsed = parseHealthInputRuleBased('体重刚刚说错了，是95.2', {
      referenceDate: new Date('2026-12-23T04:00:00Z'),
      recentRecords: engine.getUserRecords(DEMO_USER_LIN_ID),
    });
    const saveRes = engine.commitCandidates({
      authenticatedUserId: DEMO_USER_LIN_ID,
      candidates: parsed.candidates,
    });

    expect(saveRes.savedRecords[0].version).toBe(2);
    expect(engine.getDailySummary(DEMO_USER_LIN_ID).weightKg).toBe(95.2);

    const undoRes = engine.undoLastAction(DEMO_USER_LIN_ID);
    expect(undoRes.undone).toBe(true);
    expect(engine.getDailySummary(DEMO_USER_LIN_ID).weightKg).toBe(95.6);
  });
});
