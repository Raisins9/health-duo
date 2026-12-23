import cloud from 'wx-server-sdk';
import type { ParsedFieldCandidate } from '@shared/schema/types';
import { buildIdempotencyKey, generateId } from '@shared/utils/idempotency';
import { DEFAULT_TIMEZONE, buildIsoWithTimezone, formatLocalTime } from '@shared/utils/time';
import { assertOwnerIsolation, sanitizeRecordForLog, validateParsedCandidate } from '@shared/validation/recordValidator';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });
const db = cloud.database();

export async function main(event: {
  action: 'commit' | 'list' | 'delete';
  candidates?: ParsedFieldCandidate[];
  requestedOwnerId?: string;
  recordId?: string;
  clientNonce?: string;
}) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: '未登录' };

  const isolation = assertOwnerIsolation(OPENID, OPENID, event.requestedOwnerId);
  if (!isolation.allowed) {
    return { ok: false, error: isolation.reason };
  }

  const col = db.collection('health_records');

  if (event.action === 'list') {
    const res = await col.where({ ownerId: OPENID, deleted: false }).orderBy('occurredAt', 'desc').limit(500).get();
    return { ok: true, records: res.data };
  }

  if (event.action === 'delete' && event.recordId) {
    const docRes = await col.where({ recordId: event.recordId }).limit(1).get();
    if (docRes.data.length === 0) return { ok: false, error: '记录不存在' };
    const doc = docRes.data[0];
    const check = assertOwnerIsolation(doc.ownerId, OPENID);
    if (!check.allowed) return { ok: false, error: check.reason };
    await col.doc(doc._id).update({ data: { deleted: true, version: (doc.version ?? 1) + 1, updatedAt: new Date().toISOString() } });
    return { ok: true };
  }

  if (event.action === 'commit' && Array.isArray(event.candidates)) {
    const saved: string[] = [];
    const errors: string[] = [];
    let skipped = 0;

    await db.runTransaction(async (tx) => {
      const txCol = tx.collection('health_records');
      const localTime = formatLocalTime(new Date(), DEFAULT_TIMEZONE);
      const nowIso = new Date().toISOString();

      for (let i = 0; i < event.candidates!.length; i++) {
        const cand = event.candidates![i];
        const validation = validateParsedCandidate(cand);
        if (!validation.valid) {
          errors.push(...validation.issues.filter((x) => x.severity === 'error').map((x) => x.message));
          continue;
        }
        const idemKey = buildIdempotencyKey({
          ownerId: OPENID,
          metricType: cand.metricType,
          localDate: cand.localDate,
          value: cand.value,
          entryMode: cand.entryMode,
          clientNonce: event.clientNonce ? `${event.clientNonce}_${i}` : undefined,
        });
        const dup = await txCol.where({ ownerId: OPENID, idempotencyKey: idemKey, deleted: false }).limit(1).get();
        if (dup.data.length > 0) {
          skipped++;
          continue;
        }
        const record = {
          recordId: generateId('rec'),
          ownerId: OPENID, // Server-enforced ownerId
          metricType: cand.metricType,
          category: cand.category,
          value: cand.value,
          unit: cand.unit,
          displayValue: cand.displayValue,
          occurredAt: buildIsoWithTimezone(cand.localDate, localTime, DEFAULT_TIMEZONE),
          localDate: cand.localDate,
          timezone: DEFAULT_TIMEZONE,
          source: cand.source,
          confidence: cand.confidence,
          idempotencyKey: idemKey,
          entryMode: cand.entryMode,
          deleted: false,
          createdAt: nowIso,
          updatedAt: nowIso,
          version: 1,
        };
        await txCol.add({ data: record });
        saved.push(record.recordId);
        // Log sanitized metadata only (never health values)
        console.log('[healthRecord] committed', JSON.stringify(sanitizeRecordForLog(record)));
      }
      if (saved.length > 0) {
        await tx.collection('users').where({ openId: OPENID }).update({
          data: { dataVersion: db.command.inc(1) },
        });
      }
    });

    return { ok: true, savedIds: saved, duplicateSkipped: skipped, errors };
  }

  return { ok: false, error: '不支持的操作类型' };
}
