import cloud from 'wx-server-sdk';
import { DEFAULT_TIMEZONE } from '@shared/utils/time';
import type { UserProfile } from '@shared/schema/types';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });
const db = cloud.database();

export async function main(event: { action?: string; patch?: Partial<UserProfile> }) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) {
    return { ok: false, error: '未获取到微信身份标识' };
  }

  const usersCol = db.collection('users');
  const existing = await usersCol.where({ openId: OPENID }).limit(1).get();

  if (existing.data.length === 0) {
    const now = new Date().toISOString();
    const profile: UserProfile & { openId: string } = {
      openId: OPENID,
      userId: OPENID,
      nickname: '我',
      avatarEmoji: '🌿',
      avatarBg: '#E3F1EC',
      roleLabel: '家庭成员',
      heightCm: 175,
      timezone: DEFAULT_TIMEZONE,
      aiEnabled: true,
      aiMonthlyQuota: Number(process.env.AI_MONTHLY_QUOTA_PER_USER || 120),
      aiUsedThisMonth: 0,
      sharePermissions: {
        goals: false,
        steps: false,
        exercise: false,
        sleep: false,
        weight: false,
        diet: false,
        labs: false,
      },
      goals: {
        targetWeightKg: 75,
        stageWeightTargetKg: 80,
        dailySteps: 8000,
        dailyActiveEnergyKcal: 450,
        dailyExerciseMinutes: 30,
        dailyWaterMl: 2000,
        weeklyWorkouts: 3,
        weeklyCardioMinutes: 120,
        dailySleepMinutes: 450,
        reviewReminderDays: 90,
      },
      dataVersion: 1,
      createdAt: now,
      updatedAt: now,
    };
    await usersCol.add({ data: profile as unknown as Record<string, unknown> });
    return { ok: true, user: { ...profile, openId: undefined } };
  }

  const doc = existing.data[0];
  if (event.action === 'updateProfile' && event.patch) {
    const allowed: Partial<UserProfile> = {};
    if (typeof event.patch.nickname === 'string') allowed.nickname = event.patch.nickname.slice(0, 20);
    if (typeof event.patch.heightCm === 'number' && event.patch.heightCm >= 100 && event.patch.heightCm <= 250) {
      allowed.heightCm = event.patch.heightCm;
    }
    if (typeof event.patch.timezone === 'string') allowed.timezone = event.patch.timezone;
    if (typeof event.patch.aiEnabled === 'boolean') allowed.aiEnabled = event.patch.aiEnabled;
    if (event.patch.goals) allowed.goals = { ...doc.goals, ...event.patch.goals };
    allowed.updatedAt = new Date().toISOString();
    await usersCol.doc(doc._id).update({ data: allowed });
    return { ok: true, user: { ...doc, ...allowed, openId: undefined } };
  }

  return { ok: true, user: { ...doc, openId: undefined } };
}
