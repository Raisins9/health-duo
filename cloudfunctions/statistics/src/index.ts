import cloud from 'wx-server-sdk';
import { computeTrendSeries } from '@shared/calculations/trendAnalytics';
import { computeWorkModeComparison } from '@shared/calculations/workModeComparison';
import type { MetricType } from '@shared/schema/types';
import { computeSimpleHash, derivePublicUserId } from '@shared/utils/idempotency';
import { addDaysToLocalDate } from '@shared/utils/time';
import { fetchAllUserRecords, resolveUserDoc, safeDocGet } from '../../common/src/cloudHelpers';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });

export async function main(event: {
  metricType?: MetricType;
  startDate: string;
  endDate: string;
  includeWorkMode?: boolean;
}) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: '未登录' };
  if (!event.startDate || !event.endDate) return { ok: false, error: '缺少起止日期参数' };

  const db = cloud.database();
  const userResolved = await resolveUserDoc(db, OPENID);
  const dataVersion = typeof userResolved?.doc?.dataVersion === 'number' ? userResolved.doc.dataVersion : 1;
  const modePrefix = event.includeWorkMode ? 'wm' : `trend:${event.metricType ?? 'weight'}`;
  const cacheKey = `${modePrefix}:${event.startDate}:${event.endDate}:v${dataVersion}`;
  const cacheDocId = `${derivePublicUserId(OPENID)}_${computeSimpleHash(cacheKey)}`;

  const cached = await safeDocGet(db.collection('stats_cache'), cacheDocId);
  if (cached && cached.ownerId === OPENID && cached.cacheKey === cacheKey) {
    return { ok: true, cached: true, data: cached.payload };
  }

  // Include 6 extra leading days for accurate 7-day moving average at startDate
  const queryStart = addDaysToLocalDate(event.startDate, -6);
  const records = await fetchAllUserRecords(db, OPENID, {
    startDate: queryStart,
    endDate: event.endDate,
  });

  const payload = event.includeWorkMode
    ? computeWorkModeComparison({ records, startDate: event.startDate, endDate: event.endDate })
    : computeTrendSeries({
        records,
        metricType: event.metricType ?? 'weight',
        startDate: event.startDate,
        endDate: event.endDate,
      });

  await db.collection('stats_cache').doc(cacheDocId).set({
    data: { ownerId: OPENID, cacheKey, payload, createdAt: new Date().toISOString() },
  });

  return { ok: true, cached: false, data: payload };
}
