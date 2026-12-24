import cloud from 'wx-server-sdk';
import { derivePublicUserId } from '@shared/utils/idempotency';
import {
  ZERO_SHARE_PERMISSIONS,
  fetchAllUserRecords,
  resolveUserDoc,
  safeDocGet,
} from '../../common/src/cloudHelpers';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });

function escapeCsvCell(v: unknown): string {
  let s = String(v ?? '');
  // Neutralize CSV formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function main(event: { action: 'exportJson' | 'exportCsv' | 'deleteAll' }) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: '未登录' };

  const db = cloud.database();

  if (event.action === 'deleteAll') {
    let unboundFamily = false;

    // 1. If user belongs to a family, atomically unbind family and immediately revoke partner's share permissions
    const famRes = await db.collection('families').where({ memberIds: OPENID }).limit(1).get();
    if (famRes.data.length > 0) {
      const fam = famRes.data[0];
      const famId = String(fam._id);
      const members: string[] = Array.isArray(fam.memberIds) ? fam.memberIds : [];
      const partnerDocIds: string[] = [];
      for (const mId of members) {
        if (mId === OPENID) continue;
        const resolved = await resolveUserDoc(db, mId);
        if (resolved) partnerDocIds.push(resolved.docId);
      }

      const nowIso = new Date().toISOString();
      await db.runTransaction(async (tx) => {
        const freshFam = await safeDocGet(tx.collection('families'), famId);
        if (!freshFam) return;
        await tx.collection('families').doc(famId).remove();
        for (const pDocId of partnerDocIds) {
          await tx.collection('users').doc(pDocId).update({
            data: {
              sharePermissions: { ...ZERO_SHARE_PERMISSIONS },
              familyId: null,
              updatedAt: nowIso,
            },
          });
        }
      });

      await db.collection('encouragements').where({ familyId: famId }).remove();
      unboundFamily = true;
    }

    // 2. Delete all user-owned collections completely (including invites, encouragements, audit logs, and user profile)
    await db.collection('health_records').where({ ownerId: OPENID }).remove();
    await db.collection('reminders').where({ ownerId: OPENID }).remove();
    await db.collection('import_fingerprints').where({ ownerId: OPENID }).remove();
    await db.collection('stats_cache').where({ ownerId: OPENID }).remove();
    await db.collection('ai_usage').where({ ownerId: OPENID }).remove();
    await db.collection('audit_logs').where({ ownerId: OPENID }).remove();
    await db.collection('family_invites').where({ creatorId: OPENID }).remove();
    await db.collection('encouragements').where({ fromUserId: OPENID }).remove();
    await db.collection('encouragements').where({ toUserId: OPENID }).remove();

    const userResolved = await resolveUserDoc(db, OPENID);
    if (userResolved) {
      await db.collection('users').doc(userResolved.docId).remove();
    }
    await db.collection('users').where({ openId: OPENID }).remove();

    return { ok: true, deleted: true, unboundFamily };
  }

  const publicUserId = derivePublicUserId(OPENID);
  const records = (await fetchAllUserRecords(db, OPENID)).map((r) => ({
    ...r,
    ownerId: publicUserId,
  }));

  if (event.action === 'exportCsv') {
    const headers = ['recordId', 'localDate', 'category', 'metricType', 'displayValue', 'unit', 'entryMode', 'source', 'confidence', 'occurredAt'];
    const csv =
      '\uFEFF' +
      [
        headers.join(','),
        ...records.map((r) =>
          [
            r.recordId,
            r.localDate,
            r.category,
            r.metricType,
            r.displayValue ?? r.value,
            r.unit,
            r.entryMode,
            r.source,
            r.confidence,
            r.occurredAt,
          ]
            .map(escapeCsvCell)
            .join(','),
        ),
      ].join('\n');
    return { ok: true, format: 'csv', content: csv };
  }

  return { ok: true, format: 'json', exportedAt: new Date().toISOString(), records };
}
