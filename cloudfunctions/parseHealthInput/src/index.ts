import cloud from 'wx-server-sdk';
import { extractHealthInputHybrid } from '@shared/parser/llmExtractor';
import { METRIC_META_MAP } from '@shared/schema/jsonSchema';
import type { HealthRecord, MetricType, ParseHealthResult, ParsedFieldCandidate, RecordSource } from '@shared/schema/types';
import { generateId } from '@shared/utils/idempotency';
import { DEFAULT_TIMEZONE, formatLocalDate } from '@shared/utils/time';
import {
  checkAiQuotaStatus,
  recordAiUsage,
  resolveUserDoc,
} from '../../common/src/cloudHelpers';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });

function parseLlmJsonResponse(rawContent: string, fallbackLocalDate: string, timeZone: string, rawText: string): ParseHealthResult | null {
  const cleaned = rawContent.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  const parsed = JSON.parse(cleaned) as {
    intent?: ParseHealthResult['intent'];
    candidates?: Array<{
      metricType: MetricType;
      value: ParsedFieldCandidate['value'];
      unit?: string;
      localDate?: string;
      entryMode?: ParsedFieldCandidate['entryMode'];
      confidence?: number;
      measurementSource?: string;
      displayValue?: string;
    }>;
  };
  if (!parsed || !Array.isArray(parsed.candidates)) return null;

  const candidates: ParsedFieldCandidate[] = [];
  for (const item of parsed.candidates) {
    const meta = METRIC_META_MAP[item.metricType];
    if (!meta) continue;
    const unit = typeof item.unit === 'string' ? item.unit : meta.defaultUnit;
    const displayValue =
      typeof item.displayValue === 'string' && item.displayValue.trim()
        ? item.displayValue.trim()
        : typeof item.value === 'number' || typeof item.value === 'string'
          ? `${item.value}${unit ? ` ${unit}` : ''}`
          : JSON.stringify(item.value);
    candidates.push({
      candidateId: generateId('llmc'),
      intent: parsed.intent === 'modify_last' ? 'modify_last' : 'create',
      metricType: item.metricType,
      category: meta.category,
      label: meta.label,
      value: item.value,
      unit,
      displayValue,
      localDate: typeof item.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.localDate) ? item.localDate : fallbackLocalDate,
      entryMode: item.entryMode ?? 'point',
      confidence: typeof item.confidence === 'number' ? item.confidence : 0.78,
      needsConfirmation: true,
      source: 'text_llm',
      measurementSource: item.measurementSource,
    });
  }

  return {
    rawText,
    intent: parsed.intent ?? (candidates.length > 0 ? 'create' : 'unknown'),
    engine: 'llm',
    timezone: timeZone,
    candidates,
    warnings: [],
    ambiguityPrompts: [],
    unauthorizedBlocked: false,
  };
}

export async function main(event: { text?: string; timeZone?: string; source?: RecordSource }) {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, error: '未登录' };
  if (!event.text || !event.text.trim()) return { ok: false, error: '输入内容为空' };

  const db = cloud.database();
  const userResolved = await resolveUserDoc(db, OPENID);
  const userDoc = userResolved?.doc ?? null;
  const timeZone = event.timeZone ?? (typeof userDoc?.timezone === 'string' ? userDoc.timezone : DEFAULT_TIMEZONE);

  // Collect real user & partner nicknames so LLM sanitization strips actual names
  const knownNames: string[] = [];
  if (typeof userDoc?.nickname === 'string' && userDoc.nickname.trim()) {
    knownNames.push(userDoc.nickname.trim());
  }
  const famRes = await db.collection('families').where({ memberIds: OPENID }).limit(1).get();
  const partnerOpenId = (famRes.data[0]?.memberIds as string[] | undefined)?.find((id) => id !== OPENID);
  if (partnerOpenId) {
    const partnerResolved = await resolveUserDoc(db, partnerOpenId);
    if (typeof partnerResolved?.doc?.nickname === 'string' && partnerResolved.doc.nickname.trim()) {
      knownNames.push(partnerResolved.doc.nickname.trim());
    }
  }

  // Fetch recent records for modify_last before/after diff
  const recentRes = await db
    .collection('health_records')
    .where({ ownerId: OPENID, deleted: false })
    .orderBy('occurredAt', 'desc')
    .limit(20)
    .get();
  const recentRecords = (recentRes.data ?? []) as unknown as HealthRecord[];

  const quota = await checkAiQuotaStatus(db, OPENID, userDoc);

  const llmProviderName = (process.env.LLM_PROVIDER || '').trim().toLowerCase();
  const llmBaseUrl = (process.env.LLM_API_BASE_URL || '').trim();
  const llmApiKey = (process.env.LLM_API_KEY || '').trim();
  const llmModel = (process.env.LLM_MODEL || '').trim();
  const isLlmConfigured =
    (llmProviderName === 'openai_compatible' || llmProviderName === 'hunyuan') &&
    Boolean(llmBaseUrl) &&
    Boolean(llmApiKey) &&
    Boolean(llmModel);

  const fallbackLocalDate = formatLocalDate(new Date(), timeZone);

  const result = await extractHealthInputHybrid(
    event.text,
    {
      timeZone,
      source: event.source ?? 'text_rule',
      recentRecords,
    },
    {
      // P0-7: Default false when user has not explicitly consented
      aiEnabled: Boolean(userDoc?.aiEnabled === true),
      monthlyQuota: quota.monthlyQuota,
      usedThisMonth: quota.usedThisMonth,
      knownNames,
      unconfiguredReason:
        quota.code === 'AI_RATE_LIMITED'
          ? quota.reason
          : !isLlmConfigured
            ? '云端大模型服务尚未配置，已使用本地规则引擎完成解析。'
            : undefined,
      provider:
        isLlmConfigured && quota.allowed
          ? async (sanitizedText, tz) => {
              const controller = new AbortController();
              const timeoutMs = Number(process.env.LLM_TIMEOUT_MS || 8000);
              const timer = setTimeout(() => controller.abort(), timeoutMs);
              try {
                const endpoint = `${llmBaseUrl.replace(/\/$/, '')}/chat/completions`;
                const resp = await fetch(endpoint, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${llmApiKey}`,
                  },
                  body: JSON.stringify({
                    model: llmModel,
                    temperature: 0,
                    response_format: { type: 'json_object' },
                    messages: [
                      {
                        role: 'system',
                        content:
                          `你是家庭健康记录结构化提取器。今天日期是 ${fallbackLocalDate}（时区 ${tz}）。` +
                          `请仅返回合法 JSON：{"intent":"create"|"modify_last"|"unknown","candidates":[{"metricType":"...","value":...,"unit":"...","localDate":"YYYY-MM-DD","entryMode":"point"|"incremental"|"cumulative"|"flag","confidence":0.85}]}。不要编造未提及的数值，不要输出诊断建议。`,
                      },
                      { role: 'user', content: sanitizedText },
                    ],
                  }),
                  signal: controller.signal,
                });
                if (!resp.ok) return null;
                await recordAiUsage(db, OPENID, quota);
                const body = (await resp.json()) as {
                  choices?: Array<{ message?: { content?: string } }>;
                };
                const content = body?.choices?.[0]?.message?.content;
                if (!content) return null;
                return parseLlmJsonResponse(content, fallbackLocalDate, tz, event.text!);
              } finally {
                clearTimeout(timer);
              }
            }
          : undefined,
    },
  );

  return { ok: true, result };
}
