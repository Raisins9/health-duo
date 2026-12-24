import crypto from 'node:crypto';
import cloud from 'wx-server-sdk';
import { computeAchievements } from '@shared/calculations/achievements';
import { computeDailySummary } from '@shared/calculations/dailySummary';
import { WORK_MODE_LABELS } from '@shared/schema/jsonSchema';
import type {
  FamilyChallenge,
  FamilySpace,
  HealthRecord,
  MealValue,
  PartnerSnapshot,
  SharePermissionKey,
  SharePermissions,
} from '@shared/schema/types';
import { derivePublicUserId, generateId } from '@shared/utils/idempotency';
import { DEFAULT_TIMEZONE, addDaysToLocalDate, formatLocalDate } from '@shared/utils/time';
import {
  DEFAULT_USER_GOALS,
  SHARE_PERMISSION_KEYS,
  ZERO_SHARE_PERMISSIONS,
  checkContentSecurity,
  fetchAllUserRecords,
  resolveUserDoc,
  safeDocGet,
  sanitizeSharePermissions,
} from '../../common/src/cloudHelpers';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });

function createDefaultChallenges(): FamilyChallenge[] {
  return [
    {
      challengeId: 'ch_walk_7',
      title: '连续7天晚饭后散步',
      description: '饭后一起慢慢走 15 分钟，不比速度，只享受散步时间',
      metric: 'after_dinner_walk',
      targetValue: 7,
      progressSelf: 0,
      progressPartner: 0,
      unit: '天',
      periodLabel: '进行中',
    },
    {
      challengeId: 'ch_workout_3',
      title: '每人每周运动3次',
      description: '力量、有氧、快走或瑜伽都算，保持身体活力',
      metric: 'weekly_workouts',
      targetValue: 3,
      progressSelf: 0,
      progressPartner: 0,
      unit: '次',
      periodLabel: '本周',
    },
    {
      challengeId: 'ch_outdoor_10',
      title: '一起完成10次户外活动',
      description: '公园散步、周末徒步或骑行，累计共同阳光时间',
      metric: 'outdoor_count',
      targetValue: 10,
      progressSelf: 0,
      progressPartner: 0,
      unit: '次',
      periodLabel: '本月',
    },
    {
      challengeId: 'ch_steps_5',
      title: '本周各有5天达到步数目标',
      description: '按各自设定的步数目标独立计算，不做横向比较',
      metric: 'steps_days',
      targetValue: 5,
      progressSelf: 0,
      progressPartner: 0,
      unit: '天',
      periodLabel: '本周',
    },
  ];
}

function toPublicFamily(fam: Record<string, any> | null): FamilySpace | null {
  if (!fam) return null;
  const rawMembers: string[] = Array.isArray(fam.memberIds) ? fam.memberIds : [];
  const publicMembers: string[] =
    Array.isArray(fam.memberPublicIds) && fam.memberPublicIds.length === rawMembers.length
      ? fam.memberPublicIds
      : rawMembers.map((id) => derivePublicUserId(id));
  const challenges: FamilyChallenge[] =
    Array.isArray(fam.challenges) && fam.challenges.length > 0 ? fam.challenges : createDefaultChallenges();
  return {
    familyId: String(fam._id ?? fam.familyId ?? ''),
    name: typeof fam.name === 'string' ? fam.name : '我们的健康小家',
    memberIds: publicMembers,
    createdAt: typeof fam.createdAt === 'string' ? fam.createdAt : new Date().toISOString(),
    challenges,
  };
}

function toPublicEncouragement(doc: Record<string, any>) {
  return {
    id: String(doc.id ?? doc._id ?? ''),
    familyId: String(doc.familyId ?? ''),
    fromUserId:
      typeof doc.fromPublicId === 'string'
        ? doc.fromPublicId
        : derivePublicUserId(String(doc.fromUserId ?? '')),
    toUserId:
      typeof doc.toPublicId === 'string'
        ? doc.toPublicId
        : derivePublicUserId(String(doc.toUserId ?? '')),
    text: String(doc.text ?? ''),
    emoji: String(doc.emoji ?? '💚'),
    createdAt: String(doc.createdAt ?? ''),
  };
}

export async function main(event: {
  action:
    | 'createInvite'
    | 'acceptInvite'
    | 'unbind'
    | 'updatePermissions'
    | 'sendEncouragement'
    | 'getFamily'
    | 'getPartnerSnapshot'
    | 'getEncouragements'
    | 'getAchievements';
  code?: string;
  permissions?: Partial<SharePermissions>;
  text?: string;
  emoji?: string;
}) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: '未登录' };

  const db = cloud.database();
  const familiesCol = db.collection('families');
  const invitesCol = db.collection('family_invites');
  const usersCol = db.collection('users');
  const callerPublicId = derivePublicUserId(OPENID);

  if (event.action === 'createInvite') {
    const callerResolved = await resolveUserDoc(db, OPENID);
    const callerDocId = callerResolved?.docId ?? callerPublicId;
    const famRes = await familiesCol.where({ memberIds: OPENID }).limit(1).get();
    const fam = famRes.data[0];

    if (fam && Array.isArray(fam.memberIds) && fam.memberIds.length >= 2) {
      return { ok: false, error: '当前家庭已绑定满 2 位成员，不能再邀请他人' };
    }

    const nowIso = new Date().toISOString();
    let familyId = fam?._id ? String(fam._id) : '';
    if (!familyId) {
      const created = await familiesCol.add({
        data: {
          name: '我们的健康小家',
          memberIds: [OPENID],
          memberPublicIds: [callerPublicId],
          createdAt: nowIso,
          updatedAt: nowIso,
          challenges: createDefaultChallenges(),
        },
      });
      familyId = String(created._id);
      if (callerResolved) {
        await usersCol.doc(callerDocId).update({ data: { familyId, updatedAt: nowIso } });
      }
    }

    let code = '';
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = String(crypto.randomInt(100000, 1000000));
      const existing = await safeDocGet(invitesCol, candidate);
      if (!existing || existing.used || Date.parse(existing.expiresAt) <= Date.now()) {
        code = candidate;
        break;
      }
    }
    if (!code) {
      return { ok: false, error: '生成邀请码失败，请稍后重试' };
    }

    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    await invitesCol.doc(code).set({
      data: {
        code,
        creatorId: OPENID,
        creatorPublicId: callerPublicId,
        familyId,
        used: false,
        createdAt: nowIso,
        expiresAt,
      },
    });
    return { ok: true, code, expiresAt };
  }

  if (event.action === 'acceptInvite') {
    const code = (event.code ?? '').trim();
    if (!/^\d{6}$/.test(code)) return { ok: false, error: '请输入 6 位数字邀请码' };

    const callerResolved = await resolveUserDoc(db, OPENID);
    const callerDocId = callerResolved?.docId ?? callerPublicId;

    const callerFamRes = await familiesCol.where({ memberIds: OPENID }).limit(1).get();
    const existingCallerFam = callerFamRes.data[0];

    return await db.runTransaction(async (tx) => {
      const inv = await safeDocGet(tx.collection('family_invites'), code);
      if (!inv) return { ok: false, error: '邀请码无效' };
      if (inv.used) return { ok: false, error: '邀请码已使用' };
      if (Date.parse(inv.expiresAt) <= Date.now()) return { ok: false, error: '邀请码已过期' };
      if (inv.creatorId === OPENID) return { ok: false, error: '不能绑定自己' };

      const callerUser = await safeDocGet(tx.collection('users'), callerDocId);
      const userFamId = callerUser?.familyId
        ? String(callerUser.familyId)
        : existingCallerFam?._id
          ? String(existingCallerFam._id)
          : null;
      if (userFamId && userFamId !== String(inv.familyId)) {
        return { ok: false, error: '你已绑定其他家庭，请先解除原家庭绑定后再加入' };
      }

      const targetFam = await safeDocGet(tx.collection('families'), String(inv.familyId));
      if (!targetFam) return { ok: false, error: '目标家庭不存在或已解散' };

      const currentMembers: string[] = Array.isArray(targetFam.memberIds) ? targetFam.memberIds : [];
      if (currentMembers.includes(OPENID)) {
        return { ok: false, error: '你已在该家庭中' };
      }
      if (currentMembers.length >= 2) {
        return { ok: false, error: '该家庭已满（最多 2 位成员），无法加入' };
      }

      const currentPublicIds: string[] =
        Array.isArray(targetFam.memberPublicIds) && targetFam.memberPublicIds.length === currentMembers.length
          ? targetFam.memberPublicIds
          : currentMembers.map((id) => derivePublicUserId(id));

      const nowIso = new Date().toISOString();
      const nextMembers = [...currentMembers, OPENID];
      const nextPublicIds = [...currentPublicIds, callerPublicId];
      const challenges =
        Array.isArray(targetFam.challenges) && targetFam.challenges.length > 0
          ? targetFam.challenges
          : createDefaultChallenges();

      await tx.collection('family_invites').doc(code).update({
        data: { used: true, usedBy: callerPublicId, usedByOpenId: OPENID, usedAt: nowIso },
      });
      await tx.collection('families').doc(String(inv.familyId)).update({
        data: {
          memberIds: nextMembers,
          memberPublicIds: nextPublicIds,
          challenges,
          updatedAt: nowIso,
        },
      });
      if (callerUser) {
        await tx.collection('users').doc(callerDocId).update({
          data: { familyId: String(inv.familyId), updatedAt: nowIso },
        });
      }

      return {
        ok: true,
        familyId: String(inv.familyId),
        family: toPublicFamily({
          ...targetFam,
          _id: inv.familyId,
          memberIds: nextMembers,
          memberPublicIds: nextPublicIds,
          challenges,
        }),
      };
    });
  }

  if (event.action === 'unbind') {
    const famRes = await familiesCol.where({ memberIds: OPENID }).limit(1).get();
    if (famRes.data.length === 0) return { ok: false, error: '当前未绑定家庭' };
    const fam = famRes.data[0];
    const famId = String(fam._id);
    const members: string[] = Array.isArray(fam.memberIds) ? fam.memberIds : [];

    const memberDocIds: string[] = [];
    for (const memberOpenId of members) {
      const resolved = await resolveUserDoc(db, memberOpenId);
      if (resolved) memberDocIds.push(resolved.docId);
    }

    const nowIso = new Date().toISOString();
    await db.runTransaction(async (tx) => {
      const freshFam = await safeDocGet(tx.collection('families'), famId);
      if (!freshFam) return;
      await tx.collection('families').doc(famId).remove();
      for (const docId of memberDocIds) {
        await tx.collection('users').doc(docId).update({
          data: {
            sharePermissions: { ...ZERO_SHARE_PERMISSIONS },
            familyId: null,
            updatedAt: nowIso,
          },
        });
      }
    });
    return { ok: true };
  }

  if (event.action === 'updatePermissions' && event.permissions) {
    const resolved = await resolveUserDoc(db, OPENID);
    if (!resolved) return { ok: false, error: '用户不存在' };
    const merged = sanitizeSharePermissions(event.permissions, resolved.doc.sharePermissions);
    await usersCol.doc(resolved.docId).update({
      data: { sharePermissions: merged, updatedAt: new Date().toISOString() },
    });
    return { ok: true, sharePermissions: merged };
  }

  if (event.action === 'sendEncouragement') {
    const rawText = typeof event.text === 'string' ? event.text.trim().slice(0, 120) : '';
    if (!rawText) return { ok: false, error: '鼓励内容不能为空' };

    const famRes = await familiesCol.where({ memberIds: OPENID }).limit(1).get();
    if (famRes.data.length === 0) return { ok: false, error: '未绑定家庭' };
    const fam = famRes.data[0];
    const partnerOpenId = (fam.memberIds as string[]).find((id) => id !== OPENID);
    if (!partnerOpenId) return { ok: false, error: '家庭中暂无伴侣' };

    const sec = await checkContentSecurity(cloud, OPENID, rawText, 2);
    if (!sec.safe) {
      return { ok: false, error: sec.error ?? '鼓励内容未通过安全审核' };
    }

    const partnerPublicId = derivePublicUserId(partnerOpenId);
    const msg = {
      id: generateId('enc'),
      familyId: String(fam._id),
      fromUserId: OPENID,
      toUserId: partnerOpenId,
      fromPublicId: callerPublicId,
      toPublicId: partnerPublicId,
      text: rawText,
      emoji: typeof event.emoji === 'string' ? event.emoji.slice(0, 8) : '💚',
      createdAt: new Date().toISOString(),
    };
    await db.collection('encouragements').add({ data: msg });
    return { ok: true, message: toPublicEncouragement(msg) };
  }

  if (event.action === 'getEncouragements') {
    const famRes = await familiesCol.where({ memberIds: OPENID }).limit(1).get();
    if (famRes.data.length === 0) return { ok: true, encouragements: [] };
    const famId = String(famRes.data[0]._id);
    const encRes = await db
      .collection('encouragements')
      .where({ familyId: famId })
      .orderBy('createdAt', 'desc')
      .limit(50)
      .get();
    return {
      ok: true,
      encouragements: (encRes.data ?? []).map(toPublicEncouragement),
    };
  }

  if (event.action === 'getPartnerSnapshot') {
    const famRes = await familiesCol.where({ memberIds: OPENID }).limit(1).get();
    if (famRes.data.length === 0) return { ok: true, partner: null };
    const fam = famRes.data[0];
    const members: string[] = Array.isArray(fam.memberIds) ? fam.memberIds : [];
    if (!members.includes(OPENID)) return { ok: true, partner: null };
    const partnerOpenId = members.find((id) => id !== OPENID);
    if (!partnerOpenId) return { ok: true, partner: null };

    const partnerResolved = await resolveUserDoc(db, partnerOpenId);
    if (!partnerResolved) return { ok: true, partner: null };
    const partnerDoc = partnerResolved.doc;
    const perms = sanitizeSharePermissions(partnerDoc.sharePermissions ?? {}, ZERO_SHARE_PERMISSIONS);
    const sharedKeys = SHARE_PERMISSION_KEYS.filter((k) => perms[k]) as SharePermissionKey[];
    const partnerPublicId = derivePublicUserId(partnerOpenId);

    let partnerRecords: HealthRecord[] = [];
    const tz = typeof partnerDoc.timezone === 'string' ? partnerDoc.timezone : DEFAULT_TIMEZONE;
    const todayDate = formatLocalDate(new Date(), tz);
    if (sharedKeys.length > 0) {
      const startDate = addDaysToLocalDate(todayDate, -7);
      partnerRecords = await fetchAllUserRecords(db, partnerOpenId, { startDate, endDate: todayDate });
    }

    const goals = { ...DEFAULT_USER_GOALS, ...(partnerDoc.goals ?? {}) };
    const summary = computeDailySummary({
      records: partnerRecords,
      localDate: todayDate,
      goals,
      heightCm: typeof partnerDoc.heightCm === 'number' ? partnerDoc.heightCm : 170,
    });

    const ratios = [
      summary.rings.activityRatio,
      summary.rings.exerciseRatio,
      summary.rings.waterRatio,
    ].filter((v): v is number => v !== null);
    const goalCompletionRate =
      ratios.length > 0
        ? Math.min(1, Math.round((ratios.reduce((a, b) => a + Math.min(1, b), 0) / 3) * 100) / 100)
        : null;

    const completedTasksToday: string[] = [];
    if (perms.goals || perms.steps) {
      if ((summary.steps ?? 0) >= goals.dailySteps) completedTasksToday.push('步数达标');
    }
    if (perms.goals || perms.exercise) {
      if ((summary.exerciseMinutes ?? 0) >= goals.dailyExerciseMinutes) completedTasksToday.push('完成锻炼');
    }
    if (perms.goals && (summary.waterMl ?? 0) >= goals.dailyWaterMl) {
      completedTasksToday.push('饮水达标');
    }

    const meals = perms.diet
      ? summary.records
          .filter((r) => r.category === 'diet')
          .map((r) => ((r.value as MealValue)?.items ?? []).join('、'))
          .filter(Boolean)
      : null;

    const snapshot: PartnerSnapshot = {
      userId: partnerPublicId,
      nickname: typeof partnerDoc.nickname === 'string' ? partnerDoc.nickname : '伴侣',
      avatarEmoji: typeof partnerDoc.avatarEmoji === 'string' ? partnerDoc.avatarEmoji : '☀️',
      avatarBg: typeof partnerDoc.avatarBg === 'string' ? partnerDoc.avatarBg : '#E8EFFB',
      sharedKeys,
      goalCompletionRate: perms.goals ? goalCompletionRate : null,
      steps: perms.steps ? summary.steps : null,
      exerciseMinutes: perms.exercise ? summary.exerciseMinutes : null,
      sleepMinutes: perms.sleep ? summary.sleepMinutes : null,
      weightKg: perms.weight ? summary.weightKg : null,
      meals,
      workModeLabel:
        perms.goals || perms.steps || perms.exercise
          ? summary.workMode
            ? WORK_MODE_LABELS[summary.workMode]
            : null
          : null,
      completedTasksToday,
    };
    return { ok: true, partner: snapshot };
  }

  if (event.action === 'getAchievements') {
    const callerResolved = await resolveUserDoc(db, OPENID);
    const goals = { ...DEFAULT_USER_GOALS, ...(callerResolved?.doc?.goals ?? {}) };
    const selfRecords = await fetchAllUserRecords(db, OPENID);

    const famRes = await familiesCol.where({ memberIds: OPENID }).limit(1).get();
    const fam = famRes.data[0];
    const members: string[] = Array.isArray(fam?.memberIds) ? fam.memberIds : [];
    const partnerOpenId = members.includes(OPENID) ? members.find((id) => id !== OPENID) : undefined;

    let partnerRecords: HealthRecord[] | undefined;
    let partnerSharesActivity = false;
    if (partnerOpenId) {
      const partnerResolved = await resolveUserDoc(db, partnerOpenId);
      const perms = sanitizeSharePermissions(partnerResolved?.doc?.sharePermissions ?? {}, ZERO_SHARE_PERMISSIONS);
      partnerSharesActivity = Boolean(perms.exercise || perms.goals);
      if (partnerSharesActivity) {
        partnerRecords = await fetchAllUserRecords(db, partnerOpenId);
      }
    }

    const achievements = computeAchievements({
      records: selfRecords,
      goals,
      hasPartner: Boolean(partnerOpenId),
      partnerSharesActivity,
      partnerRecords,
    });
    return { ok: true, achievements };
  }

  const famRes = await familiesCol.where({ memberIds: OPENID }).limit(1).get();
  return { ok: true, family: toPublicFamily(famRes.data[0] ?? null) };
}
