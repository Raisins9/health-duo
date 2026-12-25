import { METRIC_META_MAP } from '../schema/jsonSchema';
import type {
  HealthRecord,
  ParsedFieldCandidate,
  SleepValue,
  WorkoutValue,
} from '../schema/types';

export interface ValidationIssue {
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

const LOCAL_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidLocalDate(dateStr: string): boolean {
  if (!LOCAL_DATE_RE.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function validateParsedCandidate(candidate: ParsedFieldCandidate): ValidationResult {
  const issues: ValidationIssue[] = [];
  const meta = METRIC_META_MAP[candidate.metricType];

  if (!meta) {
    issues.push({ field: 'metricType', message: `不支持的指标类型: ${candidate.metricType}`, severity: 'error' });
    return { valid: false, issues };
  }

  if (!isValidLocalDate(candidate.localDate)) {
    issues.push({ field: 'localDate', message: `日期格式无效: ${candidate.localDate}`, severity: 'error' });
  }

  if (candidate.confidence < 0 || candidate.confidence > 1 || Number.isNaN(candidate.confidence)) {
    issues.push({ field: 'confidence', message: '置信度必须在 0 到 1 之间', severity: 'error' });
  }

  if (candidate.metricType === 'sleep') {
    const sl = candidate.value as SleepValue;
    if (!sl || typeof sl.durationMinutes !== 'number' || sl.durationMinutes < 10 || sl.durationMinutes > 1200) {
      issues.push({ field: 'value', message: '睡眠时长超出合理范围（10~1200 分钟）', severity: 'error' });
    }
  } else if (
    candidate.metricType === 'strength_training' ||
    candidate.metricType === 'cardio_training' ||
    candidate.metricType === 'outdoor_activity'
  ) {
    const wk = candidate.value as WorkoutValue;
    if (!wk || !wk.activityName || typeof wk.durationMinutes !== 'number' || wk.durationMinutes < 1 || wk.durationMinutes > 600) {
      issues.push({ field: 'value', message: '运动记录需包含名称和有效时长', severity: 'error' });
    }
  } else if (candidate.metricType === 'device_worn' || candidate.metricType === 'stayed_up_late') {
    if (typeof candidate.value !== 'boolean') {
      issues.push({ field: 'value', message: `${meta.label} 必须为布尔状态值`, severity: 'error' });
    }
  } else if (candidate.metricType === 'work_mode') {
    if (!['wfh', 'office', 'rest', 'travel'].includes(String(candidate.value))) {
      issues.push({ field: 'value', message: '不支持的办公模式枚举值', severity: 'error' });
    }
  } else if (meta.category === 'diet') {
    const meal = candidate.value as { items?: unknown };
    if (!meal || !Array.isArray(meal.items) || meal.items.length === 0) {
      issues.push({ field: 'value', message: '饮食记录需包含至少一项食物', severity: 'error' });
    }
  } else if (typeof meta.min === 'number' || typeof meta.max === 'number') {
    if (typeof candidate.value !== 'number' || Number.isNaN(candidate.value) || !Number.isFinite(candidate.value)) {
      issues.push({ field: 'value', message: `${meta.label} 必须为有效数值`, severity: 'error' });
    } else {
      if (typeof meta.min === 'number' && candidate.value < meta.min) {
        issues.push({ field: 'value', message: `${meta.label} 不能低于 ${meta.min} ${meta.defaultUnit}`, severity: 'error' });
      }
      if (typeof meta.max === 'number' && candidate.value > meta.max) {
        issues.push({ field: 'value', message: `${meta.label} 不能高于 ${meta.max} ${meta.defaultUnit}`, severity: 'error' });
      }
    }
  }

  if (candidate.confidence < 0.75) {
    issues.push({
      field: 'confidence',
      message: candidate.lowConfidenceReason ?? '置信度较低，请确认后再保存',
      severity: 'warning',
    });
  }

  return {
    valid: !issues.some((i) => i.severity === 'error'),
    issues,
  };
}

export function assertOwnerIsolation(
  recordOwnerId: string,
  authenticatedUserId: string,
  requestedOwnerId?: string,
): { allowed: boolean; reason?: string } {
  if (requestedOwnerId && requestedOwnerId !== authenticatedUserId) {
    return {
      allowed: false,
      reason: '安全拦截：不允许通过客户端指定他人 ID 读写健康数据',
    };
  }
  if (recordOwnerId !== authenticatedUserId) {
    return {
      allowed: false,
      reason: '安全拦截：无权修改或删除非本人名下的健康记录',
    };
  }
  return { allowed: true };
}

export function sanitizeRecordForLog(record: Partial<HealthRecord>): Record<string, unknown> {
  // Never log raw health values, notes, or utterances
  return {
    recordId: record.recordId,
    metricType: record.metricType,
    category: record.category,
    localDate: record.localDate,
    source: record.source,
    entryMode: record.entryMode,
    version: record.version,
  };
}
