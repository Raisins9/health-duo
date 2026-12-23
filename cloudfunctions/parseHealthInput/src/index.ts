import cloud from 'wx-server-sdk';
import { extractHealthInputHybrid } from '@shared/parser/llmExtractor';
import { DEFAULT_TIMEZONE } from '@shared/utils/time';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });
const db = cloud.database();

export async function main(event: { text?: string; timeZone?: string }) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: '未登录' };
  if (!event.text || !event.text.trim()) return { ok: false, error: '输入内容为空' };

  const userRes = await db.collection('users').where({ openId: OPENID }).limit(1).get();
  const user = userRes.data[0];
  const monthKey = new Date().toISOString().slice(0, 7);
  const usageRes = await db.collection('ai_usage').where({ ownerId: OPENID, monthKey }).limit(1).get();
  const usedThisMonth = usageRes.data[0]?.count ?? 0;
  const monthlyQuota = user?.aiMonthlyQuota ?? Number(process.env.AI_MONTHLY_QUOTA_PER_USER || 120);

  const result = await extractHealthInputHybrid(
    event.text,
    { timeZone: event.timeZone ?? user?.timezone ?? DEFAULT_TIMEZONE },
    {
      aiEnabled: Boolean(user?.aiEnabled ?? false),
      monthlyQuota,
      usedThisMonth,
      provider:
        process.env.LLM_PROVIDER === 'openai_compatible' && process.env.LLM_API_KEY
          ? async () => {
              // Increment usage atomically in real deployment and call configured endpoint with sanitized text only.
              return null;
            }
          : undefined,
    },
  );

  return { ok: true, result };
}
