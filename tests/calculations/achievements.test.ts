import { describe, expect, it } from 'vitest';
import { computeAchievements } from '@shared/calculations/achievements';
import type { HealthRecord, UserGoals } from '@shared/schema/types';
import { addDaysToLocalDate } from '@shared/utils/time';

const baseGoals: UserGoals = {
  targetWeightKg: 75,
  stageWeightTargetKg: 80,
  dailySteps: 8000,
  dailyActiveEnergyKcal: 450,
  dailyExerciseMinutes: 30,
  dailyWaterMl: 2000,
  weeklyWorkouts: 3,
  weeklyCardioMinutes: 120,
  dailySleepMinutes: 450,
};

function makeRecord(
  ownerId: string,
  localDate: string,
  metricType: HealthRecord['metricType'],
  category: HealthRecord['category'],
  value: HealthRecord['value'],
  entryMode: HealthRecord['entryMode'] = 'point',
  seq = 1,
): HealthRecord {
  const ts = `${localDate}T09:00:00+08:00`;
  return {
    recordId: `r_${ownerId}_${localDate}_${metricType}_${seq}`,
    ownerId,
    metricType,
    category,
    value,
    unit: '',
    occurredAt: ts,
    localDate,
    timezone: 'Asia/Shanghai',
    source: 'manual',
    confidence: 1,
    idempotencyKey: `k_${ownerId}_${localDate}_${metricType}_${seq}`,
    entryMode,
    deleted: false,
    createdAt: ts,
    updatedAt: ts,
    version: 1,
  };
}

describe('Non-ranking personal & couple achievement badges', () => {
  it('unlocks streak 7d, 10 workouts, water goal 7d, and sleep 7d strictly from existing records', () => {
    const start = '2026-12-01';
    const records: HealthRecord[] = [];
    for (let i = 0; i < 10; i++) {
      const d = addDaysToLocalDate(start, i);
      records.push(
        makeRecord('u1', d, 'strength_training', 'exercise', { activityName: '练背', durationMinutes: 40 }, 'point', i),
      );
      if (i < 7) {
        records.push(makeRecord('u1', d, 'water', 'lifestyle', 2000, 'cumulative', i));
        records.push(makeRecord('u1', d, 'sleep', 'lifestyle', { durationMinutes: 450, sleepKind: 'in_bed' }, 'point', i));
      }
    }

    const summary = computeAchievements({ records, goals: baseGoals, hasPartner: false });
    expect(summary.noRankingNotice).toContain('不做排名');
    expect(summary.personal.find((b) => b.id === 'first_record')?.unlocked).toBe(true);
    expect(summary.personal.find((b) => b.id === 'streak_7_days')?.unlocked).toBe(true);
    expect(summary.personal.find((b) => b.id === 'workouts_10')?.unlocked).toBe(true);
    expect(summary.personal.find((b) => b.id === 'water_goal_7_days')?.unlocked).toBe(true);
    expect(summary.personal.find((b) => b.id === 'sleep_7_days')?.unlocked).toBe(true);
    expect(summary.couple.every((b) => !b.unlocked)).toBe(true);
  });

  it('unlocks couple badges only when partner shares activity/goals and never ranks individuals', () => {
    const start = '2026-12-01';
    const selfRecords: HealthRecord[] = [];
    const partnerRecords: HealthRecord[] = [];
    for (let i = 0; i < 7; i++) {
      const d = addDaysToLocalDate(start, i);
      selfRecords.push(makeRecord('u1', d, 'outdoor_activity', 'exercise', { activityName: '散步', durationMinutes: 20 }, 'point', i));
      partnerRecords.push(makeRecord('u2', d, 'outdoor_activity', 'exercise', { activityName: '散步', durationMinutes: 20 }, 'point', i));
    }

    // Without partner share permission -> couple badges stay locked with calm hint
    const privateRes = computeAchievements({
      records: selfRecords,
      goals: baseGoals,
      hasPartner: true,
      partnerSharesActivity: false,
      partnerRecords,
    });
    expect(privateRes.couple.find((b) => b.id === 'couple_same_day_workout')?.unlocked).toBe(false);
    expect(privateRes.couple.find((b) => b.id === 'couple_same_day_workout')?.hint).toContain('共享');

    // With partner share permission -> both couple badges unlock
    const sharedRes = computeAchievements({
      records: selfRecords,
      goals: baseGoals,
      hasPartner: true,
      partnerSharesActivity: true,
      partnerRecords,
    });
    expect(sharedRes.couple.find((b) => b.id === 'couple_same_day_workout')?.unlocked).toBe(true);
    expect(sharedRes.couple.find((b) => b.id === 'couple_active_7_days')?.unlocked).toBe(true);
    expect(sharedRes.unlockedCount).toBe(sharedRes.personal.filter((b) => b.unlocked).length + 2);
  });
});
