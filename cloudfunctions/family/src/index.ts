import cloud from 'wx-server-sdk';
import type { SharePermissions } from '@shared/schema/types';
import { generateId } from '@shared/utils/idempotency';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });
const db = cloud.database();

export async function main(event: {
  action: 'createInvite' | 'acceptInvite' | 'unbind' | 'updatePermissions' | 'sendEncouragement' | 'getFamily';
  code?: string;
  permissions?: Partial<SharePermissions>;
  text?: string;
  emoji?: string;
}) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: '未登录' };

  const familiesCol = db.collection('families');
  const invitesCol = db.collection('family_invites');
  const usersCol = db.collection('users');

  if (event.action === 'createInvite') {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const famRes = await familiesCol.where({ memberIds: OPENID }).limit(1).get();
    let familyId = famRes.data[0]?._id as string | undefined;
    if (!familyId) {
      const created = await familiesCol.add({
        data: { name: '我们的健康小家', memberIds: [OPENID], createdAt: new Date().toISOString(), challenges: [] },
      });
      familyId = String(created._id);
    }
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    await invitesCol.add({
      data: { code, creatorId: OPENID, familyId, used: false, createdAt: new Date().toISOString(), expiresAt },
    });
    return { ok: true, code, expiresAt };
  }

  if (event.action === 'acceptInvite') {
    const code = (event.code ?? '').trim();
    if (!code) return { ok: false, error: '请输入邀请码' };
    return await db.runTransaction(async (tx) => {
      const invRes = await tx.collection('family_invites').where({ code }).limit(1).get();
      if (invRes.data.length === 0) return { ok: false, error: '邀请码无效' };
      const inv = invRes.data[0];
      if (inv.used) return { ok: false, error: '邀请码已使用' };
      if (Date.parse(inv.expiresAt) <= Date.now()) return { ok: false, error: '邀请码已过期' };
      if (inv.creatorId === OPENID) return { ok: false, error: '不能绑定自己' };

      await tx.collection('family_invites').doc(inv._id).update({ data: { used: true, usedBy: OPENID } });
      await tx.collection('families').doc(inv.familyId).update({
        data: { memberIds: db.command.addToSet(OPENID) },
      });
      return { ok: true, familyId: inv.familyId };
    });
  }

  if (event.action === 'unbind') {
    const famRes = await familiesCol.where({ memberIds: OPENID }).limit(1).get();
    if (famRes.data.length === 0) return { ok: false, error: '当前未绑定家庭' };
    const fam = famRes.data[0];
    const zeroPerms: SharePermissions = {
      goals: false, steps: false, exercise: false, sleep: false, weight: false, diet: false, labs: false,
    };
    await db.runTransaction(async (tx) => {
      await tx.collection('families').doc(fam._id).remove();
      for (const memberId of fam.memberIds ?? []) {
        await tx.collection('users').where({ openId: memberId }).update({ data: { sharePermissions: zeroPerms } });
      }
    });
    return { ok: true };
  }

  if (event.action === 'updatePermissions' && event.permissions) {
    const userRes = await usersCol.where({ openId: OPENID }).limit(1).get();
    if (userRes.data.length === 0) return { ok: false, error: '用户不存在' };
    const merged = { ...userRes.data[0].sharePermissions, ...event.permissions };
    await usersCol.doc(userRes.data[0]._id).update({ data: { sharePermissions: merged, updatedAt: new Date().toISOString() } });
    return { ok: true, sharePermissions: merged };
  }

  if (event.action === 'sendEncouragement' && event.text) {
    const famRes = await familiesCol.where({ memberIds: OPENID }).limit(1).get();
    if (famRes.data.length === 0) return { ok: false, error: '未绑定家庭' };
    const fam = famRes.data[0];
    const partnerId = (fam.memberIds as string[]).find((id) => id !== OPENID);
    if (!partnerId) return { ok: false, error: '家庭中暂无伴侣' };
    const msg = {
      id: generateId('enc'),
      familyId: fam._id,
      fromUserId: OPENID,
      toUserId: partnerId,
      text: event.text.trim().slice(0, 120),
      emoji: event.emoji ?? '💚',
      createdAt: new Date().toISOString(),
    };
    await db.collection('encouragements').add({ data: msg });
    return { ok: true, message: msg };
  }

  const famRes = await familiesCol.where({ memberIds: OPENID }).limit(1).get();
  return { ok: true, family: famRes.data[0] ?? null };
}
