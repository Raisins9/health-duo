import crypto from 'node:crypto';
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
  'labs',
] as const;

export const ZERO_SHARE_PERMISSIONS: SharePermissions = {
  goals: false,
  steps: false,
  exercise: false,
  sleep: false,
  weight: false,
  diet: false,
  labs: false,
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
  reviewReminderDays: 90,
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
  reviewReminderDays: [7, 730],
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
    labs: Boolean(current.labs),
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
    aiEnabled: Boolean(doc.aiEnabled),
    aiMonthlyQuota: typeof doc.aiMonthlyQuota === 'number' ? doc.aiMonthlyQuota : 120,
    aiUsedThisMonth: typeof doc.aiUsedThisMonth === 'number' ? doc.aiUsedThisMonth : 0,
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
    if (skip >= 50000) break; // safety cap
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

export interface AiQuotaStatus {
  allowed: boolean;
  monthKey: string;
  usageDocId: string;
  usedThisMonth: number;
  monthlyQuota: number;
  minuteKey: string;
  minuteCount: number;
  rateLimitPerMinute: number;
  reason?: string;
  code?: 'AI_DISABLED' | 'AI_QUOTA_EXCEEDED' | 'AI_RATE_LIMITED';
}

export async function checkAiQuotaStatus(
  db: ReturnType<typeof cloud.database>,
  openId: string,
  userDoc: Record<string, any> | null,
  now: Date = new Date(),
): Promise<AiQuotaStatus> {
  const userDocId = derivePublicUserId(openId);
  const monthKey = now.toISOString().slice(0, 7);
  const minuteKey = now.toISOString().slice(0, 16);
  const usageDocId = `${userDocId}_${monthKey}`;
  const monthlyQuota = Number(userDoc?.aiMonthlyQuota ?? process.env.AI_MONTHLY_QUOTA_PER_USER ?? 120);
  const rateLimitPerMinute = Number(process.env.AI_RATE_LIMIT_PER_MINUTE ?? 10);

  const usageDoc = await safeDocGet(db.collection('ai_usage'), usageDocId);
  const usedThisMonth = typeof usageDoc?.count === 'number' ? usageDoc.count : 0;
  const minuteCount = usageDoc?.minuteKey === minuteKey && typeof usageDoc?.minuteCount === 'number' ? usageDoc.minuteCount : 0;

  if (!userDoc?.aiEnabled) {
    return {
      allowed: false,
      monthKey,
      usageDocId,
      usedThisMonth,
      monthlyQuota,
      minuteKey,
      minuteCount,
      rateLimitPerMinute,
      code: 'AI_DISABLED',
      reason: 'AI 辅助识别未开启，请在「我的」中明确授权后再启用。',
    };
  }
  if (usedThisMonth >= monthlyQuota) {
    return {
      allowed: false,
      monthKey,
      usageDocId,
      usedThisMonth,
      monthlyQuota,
      minuteKey,
      minuteCount,
      rateLimitPerMinute,
      code: 'AI_QUOTA_EXCEEDED',
      reason: `本月 AI 调用额度（${monthlyQuota} 次）已用完。`,
    };
  }
  if (minuteCount >= rateLimitPerMinute) {
    return {
      allowed: false,
      monthKey,
      usageDocId,
      usedThisMonth,
      monthlyQuota,
      minuteKey,
      minuteCount,
      rateLimitPerMinute,
      code: 'AI_RATE_LIMITED',
      reason: 'AI 调用过于频繁，请 1 分钟后再试。',
    };
  }

  return {
    allowed: true,
    monthKey,
    usageDocId,
    usedThisMonth,
    monthlyQuota,
    minuteKey,
    minuteCount,
    rateLimitPerMinute,
  };
}

export async function recordAiUsage(
  db: ReturnType<typeof cloud.database>,
  openId: string,
  status: AiQuotaStatus,
): Promise<void> {
  const nowIso = new Date().toISOString();
  await db.runTransaction(async (tx) => {
    const existing = await safeDocGet(tx.collection('ai_usage'), status.usageDocId);
    const nextCount = (typeof existing?.count === 'number' ? existing.count : 0) + 1;
    const nextMinuteCount =
      existing?.minuteKey === status.minuteKey && typeof existing?.minuteCount === 'number'
        ? existing.minuteCount + 1
        : 1;
    await tx.collection('ai_usage').doc(status.usageDocId).set({
      data: {
        ownerId: openId,
        monthKey: status.monthKey,
        count: nextCount,
        minuteKey: status.minuteKey,
        minuteCount: nextMinuteCount,
        updatedAt: nowIso,
      },
    });
  });
}

export function signTencentCloudTC3(params: {
  secretId: string;
  secretKey: string;
  service: string;
  host: string;
  action: string;
  version: string;
  region: string;
  payload: string;
  timestampSec: number;
}): Record<string, string> {
  const { secretId, secretKey, service, host, action, version, region, payload, timestampSec } = params;
  const date = new Date(timestampSec * 1000).toISOString().slice(0, 10);
  const contentType = 'application/json; charset=utf-8';
  const hashedPayload = crypto.createHash('sha256').update(payload).digest('hex');
  const canonicalHeaders = `content-type:${contentType}\nhost:${host}\nx-tc-action:${action.toLowerCase()}\n`;
  const signedHeaders = 'content-type;host;x-tc-action';
  const canonicalRequest = ['POST', '/', '', canonicalHeaders, signedHeaders, hashedPayload].join('\n');
  const credentialScope = `${date}/${service}/tc3_request`;
  const hashedCanonicalRequest = crypto.createHash('sha256').update(canonicalRequest).digest('hex');
  const stringToSign = ['TC3-HMAC-SHA256', String(timestampSec), credentialScope, hashedCanonicalRequest].join('\n');

  const hmac = (key: Buffer | string, data: string) =>
    crypto.createHmac('sha256', key).update(data).digest();
  const secretDate = hmac(`TC3${secretKey}`, date);
  const secretService = hmac(secretDate, service);
  const secretSigning = hmac(secretService, 'tc3_request');
  const signature = crypto.createHmac('sha256', secretSigning).update(stringToSign).digest('hex');

  const authorization =
    `TC3-HMAC-SHA256 Credential=${secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    Authorization: authorization,
    'Content-Type': contentType,
    Host: host,
    'X-TC-Action': action,
    'X-TC-Version': version,
    'X-TC-Region': region,
    'X-TC-Timestamp': String(timestampSec),
  };
}
