import cloud from 'wx-server-sdk';
import { derivePublicUserId } from '@shared/utils/idempotency';
import { DEFAULT_TIMEZONE } from '@shared/utils/time';
import type { UserProfile } from '@shared/schema/types';
import {
  DEFAULT_USER_GOALS,
  ZERO_SHARE_PERMISSIONS,
  checkContentSecurity,
  isValidTimeZone,
  resolveUserDoc,
  safeDocGet,
  sanitizeUserGoals,
  toPublicUserProfile,
} from '../../common/src/cloudHelpers';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });

export async function main(event: { action?: string; patch?: Partial<UserProfile> }) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) {
    return { ok: false, error: '未获取到微信身份标识' };
  }

  const db = cloud.database();
  const usersCol = db.collection('users');
  const publicUserId = derivePublicUserId(OPENID);
  const monthKey = new Date().toISOString().slice(0, 7);
  const usageDoc = await safeDocGet(db.collection('ai_usage'), `${publicUserId}_${monthKey}`);
  const usedThisMonth = typeof usageDoc?.count === 'number' ? usageDoc.count : 0;

  const existing = await resolveUserDoc(db, OPENID);

  if (!existing) {
    const now = new Date().toISOString();
    const profile: UserProfile & { openId: string; familyId: string | null } = {
      openId: OPENID,
      userId: publicUserId,
      familyId: null,
      nickname: '我',
      avatarEmoji: '🌿',
      avatarBg: '#E3F1EC',
      roleLabel: '家庭成员',
      heightCm: 175,
      timezone: DEFAULT_TIMEZONE,
      // P0-7: Default aiEnabled to false; requires explicit user consent before sending data to third-party AI
      aiEnabled: false,
      aiMonthlyQuota: Number(process.env.AI_MONTHLY_QUOTA_PER_USER || 120),
      aiUsedThisMonth: usedThisMonth,
      sharePermissions: { ...ZERO_SHARE_PERMISSIONS },
      goals: { ...DEFAULT_USER_GOALS },
      dataVersion: 1,
      createdAt: now,
      updatedAt: now,
    };
    await usersCol.doc(publicUserId).set({ data: profile as unknown as Record<string, unknown> });
    return { ok: true, user: toPublicUserProfile(profile) };
  }

  const { docId, doc } = existing;
  if (event.action === 'updateProfile' && event.patch) {
    const allowed: Record<string, unknown> = {};

    if (typeof event.patch.nickname === 'string') {
      const trimmed = event.patch.nickname.trim().slice(0, 20);
      if (!trimmed) {
        return { ok: false, error: '昵称不能为空' };
      }
      const sec = await checkContentSecurity(cloud, OPENID, trimmed, 1);
      if (!sec.safe) {
        return { ok: false, error: sec.error ?? '昵称未通过内容安全审核' };
      }
      allowed.nickname = trimmed;
    }

    if (typeof event.patch.heightCm === 'number') {
      if (!Number.isFinite(event.patch.heightCm) || event.patch.heightCm < 100 || event.patch.heightCm > 250) {
        return { ok: false, error: '身高需在 100~250 cm 之间' };
      }
      allowed.heightCm = Math.round(event.patch.heightCm * 10) / 10;
    }

    if (typeof event.patch.timezone === 'string') {
      if (!isValidTimeZone(event.patch.timezone)) {
        return { ok: false, error: '无效的时区标识' };
      }
      allowed.timezone = event.patch.timezone;
    }

    if (typeof event.patch.aiEnabled === 'boolean') {
      allowed.aiEnabled = event.patch.aiEnabled;
      allowed.aiConsentUpdatedAt = new Date().toISOString();
    }

    if (event.patch.goals) {
      const { goals, error } = sanitizeUserGoals(event.patch.goals, doc.goals);
      if (error) {
        return { ok: false, error };
      }
      allowed.goals = goals;
    }

    allowed.updatedAt = new Date().toISOString();
    // Migrate legacy openId-leaking userId if present
    if (!doc.userId || doc.userId === OPENID) {
      allowed.userId = publicUserId;
    }

    await usersCol.doc(docId).update({ data: allowed });
    return {
      ok: true,
      user: toPublicUserProfile({ ...doc, ...allowed, aiUsedThisMonth: usedThisMonth }),
    };
  }

  return {
    ok: true,
    user: toPublicUserProfile({ ...doc, aiUsedThisMonth: usedThisMonth }),
  };
}
