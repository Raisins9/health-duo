import { describe, expect, it } from 'vitest';
import { MockBackendEngine } from '@shared/mock/mockBackendEngine';
import { DEMO_USER_LIN_ID, DEMO_USER_SU_ID } from '@shared/mock/seed90Days';

describe('Family binding, data isolation, 6-field sharing, achievements, and instant revocation', () => {
  it('strictly isolates records and blocks cross-ownerId writes', () => {
    const engine = new MockBackendEngine({ anchorDate: new Date('2026-12-23T04:00:00Z') });
    expect(() => engine.getUserRecords(DEMO_USER_LIN_ID, DEMO_USER_SU_ID)).toThrow(/安全拦截/);

    const badCommit = engine.commitCandidates({
      authenticatedUserId: DEMO_USER_LIN_ID,
      requestedOwnerId: DEMO_USER_SU_ID,
      candidates: [],
    });
    expect(badCommit.errors.length).toBeGreaterThan(0);

    const suRecId = engine.getUserRecords(DEMO_USER_SU_ID)[0].recordId;
    expect(() => engine.deleteRecord(DEMO_USER_LIN_ID, suRecId)).toThrow(/无权/);
  });

  it('projects partner data strictly according to 6 independent lifestyle permission switches', () => {
    const engine = new MockBackendEngine({ anchorDate: new Date('2026-12-23T04:00:00Z') });
    // Default: Su shares goals, steps, exercise, sleep; keeps weight and diet private
    const snap = engine.getPartnerSnapshot(DEMO_USER_LIN_ID);
    expect(snap).not.toBeNull();
    expect(snap!.steps).not.toBeNull();
    expect(snap!.weightKg).toBeNull();
    expect(snap!.meals).toBeNull();

    // Grant diet temporarily and verify read-only visibility
    engine.updateSharePermissions(DEMO_USER_SU_ID, { diet: true });
    const snap2 = engine.getPartnerSnapshot(DEMO_USER_LIN_ID);
    expect(snap2!.meals).not.toBeNull();

    // Verify achievements compute non-ranking personal & couple badges
    const ach = engine.getAchievements(DEMO_USER_LIN_ID);
    expect(ach.personal.find((b) => b.id === 'streak_7_days')?.unlocked).toBe(true);
    expect(ach.couple.find((b) => b.id === 'couple_same_day_workout')?.unlocked).toBe(true);
  });

  it('revokes all permissions immediately upon unbind and enforces one-time expiring invite codes', () => {
    const engine = new MockBackendEngine({ anchorDate: new Date('2026-12-23T04:00:00Z') });
    engine.unbindFamily(DEMO_USER_LIN_ID);
    expect(engine.getPartnerSnapshot(DEMO_USER_LIN_ID)).toBeNull();
    expect(engine.getCurrentUser(DEMO_USER_LIN_ID).sharePermissions.steps).toBe(false);
    expect(engine.getCurrentUser(DEMO_USER_SU_ID).sharePermissions.steps).toBe(false);

    const now = Date.now();
    const expiredInvite = engine.createInviteCode(DEMO_USER_LIN_ID, now - 20 * 60 * 1000);
    expect(engine.acceptInviteCode(DEMO_USER_SU_ID, expiredInvite.code, now).ok).toBe(false);

    const validInvite = engine.createInviteCode(DEMO_USER_LIN_ID, now);
    expect(engine.acceptInviteCode(DEMO_USER_SU_ID, validInvite.code, now).ok).toBe(true);
    // Re-using the same code must fail
    expect(engine.acceptInviteCode(DEMO_USER_SU_ID, validInvite.code, now).ok).toBe(false);
  });
});
