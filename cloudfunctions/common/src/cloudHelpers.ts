import type cloud from 'wx-server-sdk';
import { derivePublicUserId } from '@shared/utils/idempotency';
import { DEFAULT_TIMEZONE } from '@shared/utils/time';
import type {
  HealthRecord,
  SharePermissionKey,
  SharePermissions,
  UserGoals,
  UserProfile,
} from '@shared/schema/types';

export const SHARE_PERMISSION_KEYS: readonly SharePermissionKey[] = [
  'goals',
  'steps',
  'exercise',
  'sleep',
  'weight',
  'diet',
] as const;

export const ZERO_SHARE_PERMISSIONS: SharePermissions = {
  goals: false,
  steps: false,
  exercise: false,
  sleep: false,
  weight: false,
  diet: false,
};

export const DEFAULT_USER_GOALS: UserGoals = {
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

const GOAL_BOUNDS: Record<keyof UserGoals, [number, number]> = {
  targetWeightKg: [25, 250],
  stageWeightTargetKg: [25, 250],
  dailySteps: [500, 100000],
  dailyActiveEnergyKcal: [50, 5000],
  dailyExerciseMinutes: [5, 600],
  dailyWaterMl: [200, 10000],
  weeklyWorkouts: [1, 21],
  weeklyCardioMinutes: [10, 2000],
  dailySleepMinutes: [180, 900],
};

export function isValidTimeZone(tz: string): boolean {
  if (typeof tz !== 'string' || !tz.trim() || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function sanitizeSharePermissions(
  patch: Partial<SharePermissions>,
  current: SharePermissions = ZERO_SHARE_PERMISSIONS,
): SharePermissions {
  const next: SharePermissions = {
    goals: Boolean(current.goals),
    steps: Boolean(current.steps),
    exercise: Boolean(current.exercise),
    sleep: Boolean(current.sleep),
    weight: Boolean(current.weight),
    diet: Boolean(current.diet),
  };
  for (const key of SHARE_PERMISSION_KEYS) {
    if (Object.prototype.hasOwnProperty.call(patch, key) && typeof patch[key] === 'boolean') {
      next[key] = Boolean(patch[key]);
    }
  }
  return next;
}

export function sanitizeUserGoals(
  patch: Partial<UserGoals>,
  current: UserGoals = DEFAULT_USER_GOALS,
): { goals: UserGoals; error?: string } {
  const next: UserGoals = { ...DEFAULT_USER_GOALS, ...current };
  for (const key of Object.keys(GOAL_BOUNDS) as Array<keyof UserGoals>) {
    if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
    const raw = patch[key];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      return { goals: next, error: `目标字段 ${key} 必须为有效数值` };
    }
    const [min, max] = GOAL_BOUNDS[key];
    if (raw < min || raw > max) {
      return { goals: next, error: `目标字段 ${key} 超出合理范围（${min}~${max}）` };
    }
    next[key] = raw;
  }
  return { goals: next };
}

export function toPublicUserProfile(doc: Record<string, any>): UserProfile {
  const openId = typeof doc.openId === 'string' ? doc.openId : '';
  const publicId =
    typeof doc.userId === 'string' && doc.userId && doc.userId !== openId
      ? doc.userId
      : derivePublicUserId(openId || String(doc._id || 'unknown'));
  return {
    userId: publicId,
    nickname: typeof doc.nickname === 'string' ? doc.nickname : '我',
    avatarEmoji: typeof doc.avatarEmoji === 'string' ? doc.avatarEmoji : '🌿',
    avatarBg: typeof doc.avatarBg === 'string' ? doc.avatarBg : '#E3F1EC',
    roleLabel: typeof doc.roleLabel === 'string' ? doc.roleLabel : '家庭成员',
    heightCm: typeof doc.heightCm === 'number' ? doc.heightCm : 175,
    timezone: typeof doc.timezone === 'string' && isValidTimeZone(doc.timezone) ? doc.timezone : DEFAULT_TIMEZONE,
    workScheduleNote: typeof doc.workScheduleNote === 'string' ? doc.workScheduleNote : undefined,
    sharePermissions: sanitizeSharePermissions(doc.sharePermissions ?? {}, ZERO_SHARE_PERMISSIONS),
    goals: { ...DEFAULT_USER_GOALS, ...(doc.goals ?? {}) },
    dataVersion: typeof doc.dataVersion === 'number' ? doc.dataVersion : 1,
    createdAt: typeof doc.createdAt === 'string' ? doc.createdAt : new Date().toISOString(),
    updatedAt: typeof doc.updatedAt === 'string' ? doc.updatedAt : new Date().toISOString(),
  };
}

export async function safeDocGet(
  col: { doc(id: string): { get(): Promise<{ data: Record<string, any> }> } },
  docId: string,
): Promise<Record<string, any> | null> {
  try {
    const res = await col.doc(docId).get();
    return res?.data ?? null;
  } catch (err: any) {
    const msg = String(err?.message ?? err?.errMsg ?? err ?? '');
    if (
      msg.includes('does not exist') ||
      msg.includes('not exist') ||
      msg.includes('not found') ||
      msg.includes('DOCUMENT_NOT_FOUND') ||
      err?.errCode === -502005
    ) {
      return null;
    }
    throw err;
  }
}

export async function resolveUserDoc(
  db: ReturnType<typeof cloud.database>,
  openId: string,
): Promise<{ docId: string; doc: Record<string, any> } | null> {
  const deterministicId = derivePublicUserId(openId);
  const direct = await safeDocGet(db.collection('users'), deterministicId);
  if (direct) {
    return { docId: deterministicId, doc: direct };
  }
  const legacy = await db.collection('users').where({ openId }).limit(1).get();
  if (legacy.data.length > 0) {
    return { docId: String(legacy.data[0]._id), doc: legacy.data[0] };
  }
  return null;
}

export async function fetchAllUserRecords(
  db: ReturnType<typeof cloud.database>,
  openId: string,
  options?: { startDate?: string; endDate?: string },
): Promise<HealthRecord[]> {
  const pageSize = 1000;
  const all: HealthRecord[] = [];
  let skip = 0;

  const query: Record<string, unknown> = { ownerId: openId, deleted: false };
  if (options?.startDate && options?.endDate) {
    query.localDate = db.command.and(db.command.gte(options.startDate), db.command.lte(options.endDate));
  } else if (options?.startDate) {
    query.localDate = db.command.gte(options.startDate);
  } else if (options?.endDate) {
    query.localDate = db.command.lte(options.endDate);
  }

  while (true) {
    const res = await db
      .collection('health_records')
      .where(query)
      .orderBy('occurredAt', 'desc')
      .skip(skip)
      .limit(pageSize)
      .get();
    const batch = (res.data ?? []) as unknown as HealthRecord[];
    all.push(...batch);
    if (batch.length < pageSize) break;
    skip += batch.length;
    if (skip >= 50000) break;
  }
  return all;
}

export async function checkContentSecurity(
  cloudSdk: typeof cloud,
  openId: string,
  content: string,
  scene: 1 | 2 | 3 | 4,
): Promise<{ safe: boolean; error?: string }> {
  const trimmed = content.trim();
  if (!trimmed) return { safe: true };

  if (!cloudSdk.openapi?.security?.msgSecCheck) {
    return { safe: false, error: '内容安全接口不可用，已阻止提交' };
  }

  try {
    const res = await cloudSdk.openapi.security.msgSecCheck({
      openid: openId,
      scene,
      version: 2,
      content: trimmed,
    });
    const suggest = res?.result?.suggest;
    if (res?.errCode && res.errCode !== 0) {
      if (res.errCode === 87014) {
        return { safe: false, error: '输入内容未通过微信内容安全审核，请修改后重试' };
      }
      return { safe: false, error: '内容安全校验失败，请稍后重试' };
    }
    if (suggest === 'risky' || suggest === 'review') {
      return { safe: false, error: '输入内容包含不合规信息，请修改后重试' };
    }
    return { safe: true };
  } catch {
    return { safe: false, error: '内容安全校验服务暂不可用，请稍后重试' };
  }
}
