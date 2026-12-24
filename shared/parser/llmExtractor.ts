import { parseHealthInputRuleBased, type RuleParseOptions } from './ruleParser';
import type { ParseHealthResult } from '../schema/types';
import { validateParsedCandidate } from '../validation/recordValidator';

export interface LlmAdapterConfig {
  aiEnabled: boolean;
  monthlyQuota: number;
  usedThisMonth: number;
  knownNames?: string[];
  unconfiguredReason?: string;
  provider?: (sanitizedText: string, timeZone: string) => Promise<ParseHealthResult | null>;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strip personal identifiers before sending any text to an external LLM.
 */
export function sanitizeTextForLlm(rawText: string, knownNames: string[] = []): string {
  let out = rawText
    .replace(/openid[:：\s]*[a-zA-Z0-9_-]+/gi, '[已脱敏]')
    .replace(/(林深|苏晴)/g, '用户')
    .replace(/([\u4e00-\u9fa5]{2,10}(?:医院|体检中心|诊所))/g, '某医疗机构')
    .replace(/\b1[3-9]\d{9}\b/g, '[已脱敏]');

  for (const name of knownNames) {
    const trimmed = name.trim();
    if (trimmed.length >= 2) {
      out = out.replace(new RegExp(escapeRegExp(trimmed), 'g'), '用户');
    }
  }
  return out.trim();
}

/**
 * Rule-first hybrid extraction pipeline:
 * 1) Always run local ruleParser first (fast, ¥0 cost).
 * 2) Only invoke LLM when AI is enabled, quota remains, and rule extraction is empty or low-confidence.
 * 3) Validate every candidate with JSON Schema/range validator.
 * 4) Fall back gracefully to ruleParser if LLM errors or times out.
 */
export async function extractHealthInputHybrid(
  rawText: string,
  options: RuleParseOptions,
  llmConfig: LlmAdapterConfig,
): Promise<ParseHealthResult> {
  const ruleResult = parseHealthInputRuleBased(rawText, options);

  // Never forward unauthorized partner edit attempts to LLM
  if (ruleResult.unauthorizedBlocked) {
    return ruleResult;
  }

  // Filter valid candidates
  const allHighConfidence =
    ruleResult.candidates.length > 0 &&
    ruleResult.candidates.every((c) => c.confidence >= 0.8 && validateParsedCandidate(c).valid);

  if (allHighConfidence) {
    return ruleResult;
  }

  if (!llmConfig.aiEnabled) {
    return {
      ...ruleResult,
      engine: 'rule',
      aiFallbackReason: 'AI 增强解析已关闭，已使用本地规则引擎完成提取。',
    };
  }

  if (llmConfig.usedThisMonth >= llmConfig.monthlyQuota) {
    return {
      ...ruleResult,
      engine: 'rule_fallback',
      aiQuotaExceeded: true,
      aiFallbackReason: `本月 AI 调用额度（${llmConfig.monthlyQuota} 次）已用完，已自动回退本地规则解析。`,
    };
  }

  if (!llmConfig.provider) {
    return llmConfig.unconfiguredReason
      ? {
          ...ruleResult,
          engine: 'rule_fallback',
          aiFallbackReason: llmConfig.unconfiguredReason,
        }
      : ruleResult;
  }

  try {
    const sanitized = sanitizeTextForLlm(rawText, llmConfig.knownNames);
    const llmResult = await llmConfig.provider(sanitized, ruleResult.timezone);
    if (!llmResult || llmResult.candidates.length === 0) {
      return {
        ...ruleResult,
        engine: 'rule_fallback',
        aiFallbackReason: '大模型未返回有效字段，已保留本地规则结果。',
      };
    }

    const validatedCandidates = llmResult.candidates.filter((c) => validateParsedCandidate(c).valid);
    if (validatedCandidates.length === 0) {
      return {
        ...ruleResult,
        engine: 'rule_fallback',
        aiFallbackReason: '大模型返回结果未通过范围校验，已回退本地规则解析。',
      };
    }

    return {
      ...llmResult,
      rawText,
      engine: 'llm',
      candidates: validatedCandidates,
      unauthorizedBlocked: false,
    };
  } catch {
    return {
      ...ruleResult,
      engine: 'rule_fallback',
      aiFallbackReason: 'AI 服务暂时不可用，已自动切换为本地规则解析结果。',
    };
  }
}
