import cloud from 'wx-server-sdk';
import { generateWeeklyReport } from '@shared/calculations/weeklyReport';
import { DEFAULT_TIMEZONE, addDaysToLocalDate, formatLocalDate } from '@shared/utils/time';
import { fetchAllUserRecords, resolveUserDoc } from '../../common/src/cloudHelpers';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });

export async function main(event: { endLocalDate?: string }) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: '未登录' };

  const db = cloud.database();
  const userResolved = await resolveUserDoc(db, OPENID);
  const userTz = typeof userResolved?.doc?.timezone === 'string' ? userResolved.doc.timezone : DEFAULT_TIMEZONE;
  const endLocalDate = event.endLocalDate ?? formatLocalDate(new Date(), userTz);
  // Weekly report uses 28-day WFH vs Office comparison + 6 leading days for MA7
  const startDate = addDaysToLocalDate(endLocalDate, -34);

  const records = await fetchAllUserRecords(db, OPENID, {
    startDate,
    endDate: endLocalDate,
  });

  const report = generateWeeklyReport({
    records,
    endLocalDate,
  });
  return { ok: true, report };
}
