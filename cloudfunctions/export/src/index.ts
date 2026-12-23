import cloud from 'wx-server-sdk';
import type { HealthRecord } from '@shared/schema/types';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });
const db = cloud.database();

export async function main(event: { action: 'exportJson' | 'exportCsv' | 'deleteAll' }) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: '未登录' };

  if (event.action === 'deleteAll') {
    await db.collection('health_records').where({ ownerId: OPENID }).remove();
    await db.collection('reminders').where({ ownerId: OPENID }).remove();
    await db.collection('import_fingerprints').where({ ownerId: OPENID }).remove();
    await db.collection('stats_cache').where({ ownerId: OPENID }).remove();
    await db.collection('ai_usage').where({ ownerId: OPENID }).remove();
    return { ok: true, deleted: true };
  }

  const recRes = await db.collection('health_records').where({ ownerId: OPENID, deleted: false }).limit(1000).get();
  const records = recRes.data as unknown as HealthRecord[];

  if (event.action === 'exportCsv') {
    const headers = ['recordId', 'localDate', 'category', 'metricType', 'displayValue', 'unit', 'entryMode', 'source', 'confidence', 'occurredAt'];
    const esc = (v: unknown) => (/[",\n]/.test(String(v ?? '')) ? `"${String(v ?? '').replace(/"/g, '""')}"` : String(v ?? ''));
    const csv = [
      headers.join(','),
      ...records.map((r) => [r.recordId, r.localDate, r.category, r.metricType, r.displayValue ?? r.value, r.unit, r.entryMode, r.source, r.confidence, r.occurredAt].map(esc).join(',')),
    ].join('\n');
    return { ok: true, format: 'csv', content: csv };
  }

  return { ok: true, format: 'json', exportedAt: new Date().toISOString(), records };
}
