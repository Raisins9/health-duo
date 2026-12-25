import cloud from 'wx-server-sdk';
import { computeDailySummary } from '@shared/calculations/dailySummary';
import type { HealthRecord, ParsedFieldCandidate } from '@shared/schema/types';
import { buildIdempotencyKey, derivePublicUserId, generateId } from '@shared/utils/idempotency';
import {
  DEFAULT_TIMEZONE,
  addDaysToLocalDate,
  buildIsoWithTimezone,
  formatLocalDate,
  formatLocalTime,
} from '@shared/utils/time';
import { assertOwnerIsolation, sanitizeRecordForLog, validateParsedCandidate } from '@shared/validation/recordValidator';
import {
  DEFAULT_USER_GOALS,
  fetchAllUserRecords,
  resolveUserDoc,
  safeDocGet,
} from '../../common/src/cloudHelpers';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });

export async function main(event: {
  action: 'commit' | 'list' | 'delete' | 'update' | 'undo' | 'dailySummary';
  candidates?: ParsedFieldCandidate[];
  requestedOwnerId?: string;
  recordId?: string;
  value?: HealthRecord['value'];
  displayValue?: string;
  rawUtterance?: string;
  clientNonce?: string;
  localDate?: string;
  startDate?: string;
  endDate?: string;
}) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: '未登录' };

  const isolation = assertOwnerIsolation(OPENID, OPENID, event.requestedOwnerId);
  if (!isolation.allowed) {
    return { ok: false, error: isolation.reason };
  }

  const db = cloud.database();
  const col = db.collection('health_records');
  const publicUserId = derivePublicUserId(OPENID);
  const userResolved = await resolveUserDoc(db, OPENID);
  const userDocId = userResolved?.docId ?? publicUserId;
  const userTz = typeof userResolved?.doc?.timezone === 'string' ? userResolved.doc.timezone : DEFAULT_TIMEZONE;

  const sanitizePublicRecord = (r: HealthRecord): HealthRecord => ({
    ...r,
    ownerId: publicUserId,
  });

  if (event.action === 'list') {
    const records = (
      await fetchAllUserRecords(db, OPENID, {
        startDate: event.startDate,
        endDate: event.endDate,
      })
    ).map(sanitizePublicRecord);
    return { ok: true, records };
  }

  if (event.action === 'dailySummary') {
    const targetDate = event.localDate ?? formatLocalDate(new Date(), userTz);
    const startDate = addDaysToLocalDate(targetDate, -30);
    const records = (await fetchAllUserRecords(db, OPENID, { startDate, endDate: targetDate })).map(
      sanitizePublicRecord,
    );
    const goals = { ...DEFAULT_USER_GOALS, ...(userResolved?.doc?.goals ?? {}) };
    const heightCm = typeof userResolved?.doc?.heightCm === 'number' ? userResolved.doc.heightCm : 175;
    const summary = computeDailySummary({
      records,
      localDate: targetDate,
      goals,
      heightCm,
    });
    return { ok: true, summary, localDate: targetDate };
  }

  if (event.action === 'delete' && event.recordId) {
    const docRes = await col.where({ recordId: event.recordId, ownerId: OPENID, deleted: false }).limit(1).get();
    if (docRes.data.length === 0) return { ok: false, error: '记录不存在或无权操作' };
    const doc = docRes.data[0];
    const check = assertOwnerIsolation(doc.ownerId, OPENID);
    if (!check.allowed) return { ok: false, error: check.reason };
    const nowIso = new Date().toISOString();

    await db.runTransaction(async (tx) => {
      await tx.collection('health_records').doc(String(doc._id)).update({
        data: { deleted: true, version: (doc.version ?? 1) + 1, updatedAt: nowIso },
      });
      if (userResolved) {
        await tx.collection('users').doc(userDocId).update({
          data: { dataVersion: db.command.inc(1), updatedAt: nowIso },
        });
      }
    });
    return { ok: true };
  }

  if (event.action === 'update' && event.recordId && event.value !== undefined) {
    const docRes = await col.where({ recordId: event.recordId, ownerId: OPENID, deleted: false }).limit(1).get();
    if (docRes.data.length === 0) return { ok: false, error: '记录不存在或无权操作' };
    const doc = docRes.data[0];
    const check = assertOwnerIsolation(doc.ownerId, OPENID);
    if (!check.allowed) return { ok: false, error: check.reason };

    const validation = validateParsedCandidate({
      candidateId: `upd_${doc.recordId}`,
      intent: 'modify_last',
      metricType: doc.metricType,
      category: doc.category,
      label: doc.metricType,
      value: event.value,
      unit: doc.unit ?? '',
      displayValue: event.displayValue ?? String(event.value),
      localDate: doc.localDate,
      entryMode: doc.entryMode ?? 'point',
      confidence: 1,
      needsConfirmation: false,
      source: doc.source ?? 'manual',
    });
    if (!validation.valid) {
      return {
        ok: false,
        error: validation.issues.find((i) => i.severity === 'error')?.message ?? '修改后的数值无效',
      };
    }

    const nowIso = new Date().toISOString();
    const nextVersion = (doc.version ?? 1) + 1;
    const nextDisplay = event.displayValue ?? `${event.value}${doc.unit ? ` ${doc.unit}` : ''}`;

    await db.runTransaction(async (tx) => {
      await tx.collection('health_records').doc(String(doc._id)).update({
        data: {
          value: event.value,
          displayValue: nextDisplay,
          version: nextVersion,
          updatedAt: nowIso,
          meta: {
            ...(doc.meta ?? {}),
            previousValue: doc.value,
            previousDisplayValue: doc.displayValue,
          },
        },
      });
      if (userResolved) {
        await tx.collection('users').doc(userDocId).update({
          data: { dataVersion: db.command.inc(1), updatedAt: nowIso },
        });
      }
    });

    return {
      ok: true,
      record: sanitizePublicRecord({
        ...(doc as unknown as HealthRecord),
        value: event.value,
        displayValue: nextDisplay,
        version: nextVersion,
        updatedAt: nowIso,
      }),
    };
  }

  if (event.action === 'undo') {
    const latestRes = await col
      .where({ ownerId: OPENID, deleted: false })
      .orderBy('updatedAt', 'desc')
      .limit(1)
      .get();
    if (latestRes.data.length === 0) {
      return { ok: true, undone: false };
    }
    const doc = latestRes.data[0];
    const nowIso = new Date().toISOString();
    const prevVal = doc.meta?.previousValue;
    const prevDisplay = doc.meta?.previousDisplayValue;

    await db.runTransaction(async (tx) => {
      if (prevVal !== undefined && prevVal !== null && (doc.version ?? 1) > 1) {
        await tx.collection('health_records').doc(String(doc._id)).update({
          data: {
            value: prevVal,
            displayValue: prevDisplay ?? doc.displayValue,
            version: (doc.version ?? 1) + 1,
            updatedAt: nowIso,
            meta: { ...(doc.meta ?? {}), previousValue: null, previousDisplayValue: null },
          },
        });
      } else {
        await tx.collection('health_records').doc(String(doc._id)).update({
          data: { deleted: true, version: (doc.version ?? 1) + 1, updatedAt: nowIso },
        });
      }
      if (userResolved) {
        await tx.collection('users').doc(userDocId).update({
          data: { dataVersion: db.command.inc(1), updatedAt: nowIso },
        });
      }
    });
    return { ok: true, undone: true, label: String(doc.displayValue ?? doc.metricType) };
  }

  if (event.action === 'commit' && Array.isArray(event.candidates)) {
    if (event.candidates.some((c) => c.intent === 'unauthorized_partner_edit')) {
      return { ok: false, error: '不能通过自然语言修改伴侣的数据' };
    }

    const saved: string[] = [];
    const errors: string[] = [];
    let skipped = 0;

    const modifyTargetDocIds = new Map<string, string>();
    for (const cand of event.candidates) {
      if (cand.intent === 'modify_last' && cand.diff?.targetRecordId) {
        const found = await col
          .where({ recordId: cand.diff.targetRecordId, ownerId: OPENID, deleted: false })
          .limit(1)
          .get();
        if (found.data.length > 0) {
          modifyTargetDocIds.set(cand.diff.targetRecordId, String(found.data[0]._id));
        }
      }
    }

    await db.runTransaction(async (tx) => {
      const txCol = tx.collection('health_records');
      const localTime = formatLocalTime(new Date(), userTz);
      const nowIso = new Date().toISOString();

      for (let i = 0; i < event.candidates!.length; i++) {
        const cand = event.candidates![i];
        const validation = validateParsedCandidate(cand);
        if (!validation.valid) {
          errors.push(...validation.issues.filter((x) => x.severity === 'error').map((x) => x.message));
          continue;
        }

        if (cand.intent === 'modify_last' && cand.diff?.targetRecordId) {
          const targetDocId = modifyTargetDocIds.get(cand.diff.targetRecordId);
          if (targetDocId) {
            const targetDoc = await safeDocGet(txCol, targetDocId);
            if (targetDoc && targetDoc.ownerId === OPENID && !targetDoc.deleted) {
              await txCol.doc(targetDocId).update({
                data: {
                  value: cand.value,
                  displayValue: cand.displayValue,
                  version: (targetDoc.version ?? 1) + 1,
                  updatedAt: nowIso,
                  meta: {
                    ...(targetDoc.meta ?? {}),
                    rawUtterance: event.rawUtterance,
                    previousValue: targetDoc.value,
                    previousDisplayValue: targetDoc.displayValue,
                  },
                },
              });
              saved.push(String(targetDoc.recordId));
              continue;
            }
          }
        }

        const idemKey = buildIdempotencyKey({
          ownerId: OPENID,
          metricType: cand.metricType,
          localDate: cand.localDate,
          value: cand.value,
          entryMode: cand.entryMode,
          clientNonce: event.clientNonce ? `${event.clientNonce}_${i}` : undefined,
        });

        const recordDocId = `${publicUserId}_${idemKey}`;
        const existing = await safeDocGet(txCol, recordDocId);
        if (existing && !existing.deleted) {
          skipped++;
          continue;
        }

        const record: HealthRecord = {
          recordId: generateId('rec'),
          ownerId: OPENID,
          metricType: cand.metricType,
          category: cand.category,
          value: cand.value,
          unit: cand.unit,
          displayValue: cand.displayValue,
          occurredAt: buildIsoWithTimezone(cand.localDate, localTime, userTz),
          localDate: cand.localDate,
          timezone: userTz,
          source: cand.source,
          confidence: cand.confidence,
          idempotencyKey: idemKey,
          entryMode: cand.entryMode,
          meta: {
            rawUtterance: event.rawUtterance,
            measurementSource: cand.measurementSource,
            lowConfidenceReason: cand.lowConfidenceReason,
          },
          deleted: false,
          createdAt: nowIso,
          updatedAt: nowIso,
          version: existing ? (existing.version ?? 1) + 1 : 1,
        };

        await txCol.doc(recordDocId).set({ data: record as unknown as Record<string, unknown> });
        saved.push(record.recordId);
        console.log('[healthRecord] committed', JSON.stringify(sanitizeRecordForLog(record)));
      }

      if (saved.length > 0 && userResolved) {
        await tx.collection('users').doc(userDocId).update({
          data: { dataVersion: db.command.inc(1), updatedAt: nowIso },
        });
      }
    });

    return { ok: errors.length === 0 || saved.length > 0, savedIds: saved, duplicateSkipped: skipped, errors };
  }

  return { ok: false, error: '不支持的操作类型' };
}
