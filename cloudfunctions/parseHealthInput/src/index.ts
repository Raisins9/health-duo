import cloud from 'wx-server-sdk';
import { parseHealthInputRuleBased } from '@shared/parser/ruleParser';
import type { HealthRecord, RecordSource } from '@shared/schema/types';
import { DEFAULT_TIMEZONE } from '@shared/utils/time';
import { resolveUserDoc } from '../../common/src/cloudHelpers';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });

/**
 * 最基本版纯规则解析云函数：
 * 零外部大模型依赖、零 AI 成本，直接基于 shared/parser/ruleParser 结合用户近期记录完成提取与纠错对比。
 */
export async function main(event: { text?: string; timeZone?: string; source?: RecordSource }) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: '未登录' };
  if (!event.text || !event.text.trim()) return { ok: false, error: '输入内容为空' };

  const db = cloud.database();
  const userResolved = await resolveUserDoc(db, OPENID);
  const userDoc = userResolved?.doc ?? null;
  const timeZone = event.timeZone ?? (typeof userDoc?.timezone === 'string' ? userDoc.timezone : DEFAULT_TIMEZONE);

  const recentRes = await db
    .collection('health_records')
    .where({ ownerId: OPENID, deleted: false })
    .orderBy('occurredAt', 'desc')
    .limit(20)
    .get();
  const recentRecords = (recentRes.data ?? []) as unknown as HealthRecord[];

  const result = parseHealthInputRuleBased(event.text, {
    timeZone,
    source: event.source ?? 'text_rule',
    recentRecords,
  });

  return { ok: true, result };
}
