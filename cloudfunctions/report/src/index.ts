import cloud from 'wx-server-sdk';
import { generateWeeklyReport } from '@shared/calculations/weeklyReport';
import type { HealthRecord } from '@shared/schema/types';
import { DEFAULT_TIMEZONE, formatLocalDate } from '@shared/utils/time';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });
const db = cloud.database();

export async function main(event: { endLocalDate?: string }) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: '未登录' };

  const recRes = await db.collection('health_records').where({ ownerId: OPENID, deleted: false }).limit(1000).get();
  const report = generateWeeklyReport({
    records: recRes.data as unknown as HealthRecord[],
    endLocalDate: event.endLocalDate ?? formatLocalDate(new Date(), DEFAULT_TIMEZONE),
  });
  return { ok: true, report };
}
