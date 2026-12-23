import cloud from 'wx-server-sdk';
import { computeTrendSeries } from '@shared/calculations/trendAnalytics';
import { computeWorkModeComparison } from '@shared/calculations/workModeComparison';
import type { HealthRecord, MetricType } from '@shared/schema/types';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });
const db = cloud.database();

export async function main(event: {
  metricType?: MetricType;
  startDate: string;
  endDate: string;
  includeWorkMode?: boolean;
}) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: '未登录' };

  const userRes = await db.collection('users').where({ openId: OPENID }).limit(1).get();
  const dataVersion = userRes.data[0]?.dataVersion ?? 1;
  const cacheKey = `${event.metricType ?? 'wm'}:${event.startDate}:${event.endDate}:v${dataVersion}`;

  const cached = await db.collection('stats_cache').where({ ownerId: OPENID, cacheKey }).limit(1).get();
  if (cached.data.length > 0) {
    return { ok: true, cached: true, data: cached.data[0].payload };
  }

  const recRes = await db.collection('health_records').where({ ownerId: OPENID, deleted: false }).limit(1000).get();
  const records = recRes.data as unknown as HealthRecord[];
  const payload = event.includeWorkMode
    ? computeWorkModeComparison({ records, startDate: event.startDate, endDate: event.endDate })
    : computeTrendSeries({
        records,
        metricType: event.metricType ?? 'weight',
        startDate: event.startDate,
        endDate: event.endDate,
      });

  await db.collection('stats_cache').add({
    data: { ownerId: OPENID, cacheKey, payload, createdAt: new Date().toISOString() },
  });

  return { ok: true, cached: false, data: payload };
}
