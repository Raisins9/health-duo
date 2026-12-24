import { METRIC_META_MAP } from '../schema/jsonSchema';
import type {
  ImageScreenshotType,
  ImageValidationResult,
  LabValue,
  MetricType,
  ParsedFieldCandidate,
  RawImageMetricBlock,
  WorkoutValue,
} from '../schema/types';
import { buildImageFingerprint, generateId } from '../utils/idempotency';
import { evaluateLabStatus, validateParsedCandidate } from '../validation/recordValidator';

const AVERAGE_KEYWORDS = /(全年平均|年均|7日平均|七日平均|周均|月均|历史平均|平均步数|日均|去年同期|过去一年)/;
const TOTAL_ENERGY_KEYWORDS = /(总消耗|全天总|总热量|静息.*动态|基础代谢)/;
const GOAL_KEYWORDS = /(目标|达成率|已完成.*%)/;

/**
 * Validate OCR/VLM extracted metric blocks against Health Duo anti-misrecognition rules:
 * 1) Never import 7d average or yearly average as today's value.
 * 2) Separate goal value vs actual value (e.g. "420/600 千卡" -> actual 420 kcal).
 * 3) Distinguish active energy vs total daily energy.
 * 4) Distinguish single workout vs daily cumulative totals.
 * 5) Compute fingerprint to prevent duplicate screenshot imports.
 */
export function validateImageExtraction(params: {
  imageType: ImageScreenshotType;
  localDate: string;
  blocks: RawImageMetricBlock[];
  existingFingerprints?: Set<string>;
  rawTextForFingerprint?: string;
}): ImageValidationResult {
  const rawBlob =
    params.rawTextForFingerprint ??
    params.blocks.map((b) => `${b.label}:${b.rawText}:${b.value}:${b.unit ?? ''}`).join('|');
  const fingerprint = buildImageFingerprint(rawBlob, params.imageType, params.localDate);
  const isDuplicate = params.existingFingerprints?.has(fingerprint) ?? false;

  const acceptedCandidates: ParsedFieldCandidate[] = [];
  const ignoredBlocks: ImageValidationResult['ignoredBlocks'] = [];
  const warnings: string[] = [];

  if (isDuplicate) {
    warnings.push('检测到与历史导入记录完全相同的截图指纹，请勿重复导入。');
  }

  for (const block of params.blocks) {
    const combined = `${block.label} ${block.rawText}`;

    // Rule 1: Block 7d / yearly averages
    if (block.contextHint === 'year_avg' || block.contextHint === '7d_avg' || AVERAGE_KEYWORDS.test(combined)) {
      ignoredBlocks.push({
        label: block.label,
        rawText: block.rawText,
        reason: '已拦截平均值（全年/7日/月均），避免误导入为单日记录',
      });
      continue;
    }

    // Rule 2: Block pure goal target rows
    if (block.contextHint === 'goal' || (GOAL_KEYWORDS.test(block.label) && !block.rawText.includes('/'))) {
      ignoredBlocks.push({
        label: block.label,
        rawText: block.rawText,
        reason: '已忽略目标值，仅提取实际完成数值',
      });
      continue;
    }

    // Rule 3: Distinguish total daily energy from active energy
    if (block.contextHint === 'total_energy' || TOTAL_ENERGY_KEYWORDS.test(combined)) {
      ignoredBlocks.push({
        label: block.label,
        rawText: block.rawText,
        reason: '检测到全天总消耗（含静息代谢），未计入活动热量',
      });
      continue;
    }

    // Rule 4: Parse "actual/goal" format (e.g. "420/600 千卡")
    let numericVal: number | null = typeof block.value === 'number' ? block.value : null;
    let parsedNote: string | undefined;
    const ratioMatch = block.rawText.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
    if (ratioMatch && block.metricTypeHint !== 'blood_pressure') {
      numericVal = Number.parseFloat(ratioMatch[1]);
      parsedNote = `已从「${ratioMatch[1]}/${ratioMatch[2]}」拆分实际完成值 ${ratioMatch[1]}，忽略目标 ${ratioMatch[2]}`;
    } else if (numericVal === null && typeof block.value === 'string') {
      const m = block.value.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
      if (m) numericVal = Number.parseFloat(m[1]);
    }

    // Determine metric type
    let metricType: MetricType | undefined = block.metricTypeHint;
    if (!metricType) {
      if (/步数/.test(combined)) metricType = 'steps';
      else if (/动态|活动热量|活动千卡/.test(combined)) metricType = 'active_energy';
      else if (/锻炼|训练时长/.test(combined)) metricType = 'exercise_minutes';
      else if (/站立/.test(combined)) metricType = 'stand_hours';
      else if (/距离|公里/.test(combined)) metricType = 'distance';
      else if (/体重/.test(combined)) metricType = 'weight';
      else if (/体脂/.test(combined)) metricType = 'body_fat';
      else if (/尿酸/.test(combined)) metricType = 'lab_uric_acid';
      else if (/空腹血糖/.test(combined)) metricType = 'lab_fasting_glucose';
      else if (/甘油三酯/.test(combined)) metricType = 'lab_triglycerides';
      else if (/ALT/i.test(combined)) metricType = 'lab_alt';
    }

    if (!metricType) {
      ignoredBlocks.push({
        label: block.label,
        rawText: block.rawText,
        reason: '未识别的指标类型，可手动补录',
      });
      continue;
    }

    const meta = METRIC_META_MAP[metricType];
    let finalValue: ParsedFieldCandidate['value'];
    let entryMode: ParsedFieldCandidate['entryMode'] = 'cumulative';
    let confidence = 0.88;
    let displayValue = '';

    if (block.contextHint === 'single_workout' && (metricType === 'cardio_training' || metricType === 'strength_training' || metricType === 'outdoor_activity')) {
      const mins = Math.round(numericVal ?? 0);
      if (mins <= 0) continue;
      finalValue = { activityName: block.label, durationMinutes: mins } as WorkoutValue;
      entryMode = 'point';
      displayValue = `${block.label} ${mins}分钟（单次运动）`;
    } else if (meta.category === 'lab') {
      const isText = metricType === 'lab_h_pylori';
      const labVal: LabValue = {
        indicatorName: meta.label,
        numericValue: isText ? undefined : numericVal ?? undefined,
        textValue: isText ? String(block.value) : undefined,
        unit: block.unit ?? meta.defaultUnit,
        referenceRange: meta.refText,
        refMin: meta.refMin,
        refMax: meta.refMax,
        measurementSource: '体检报告截图识别',
        status: evaluateLabStatus(metricType, numericVal ?? undefined, isText ? String(block.value) : undefined, meta.refMin, meta.refMax),
      };
      finalValue = labVal;
      entryMode = 'point';
      confidence = 0.84;
      displayValue = `${labVal.numericValue ?? labVal.textValue ?? ''} ${labVal.unit}`.trim();
    } else {
      if (numericVal === null || Number.isNaN(numericVal)) continue;
      finalValue = metricType === 'distance' ? Math.round(numericVal * 100) / 100 : metricType === 'weight' || metricType === 'body_fat' ? Math.round(numericVal * 10) / 10 : Math.round(numericVal);
      entryMode = metricType === 'weight' || metricType === 'body_fat' ? 'point' : block.contextHint === 'single_workout' ? 'point' : 'cumulative';
      displayValue = `${finalValue} ${block.unit ?? meta.defaultUnit}`;
    }

    const candidate: ParsedFieldCandidate = {
      candidateId: generateId('imgc'),
      intent: 'create',
      metricType,
      category: meta.category,
      label: block.contextHint === 'single_workout' ? `${meta.label}（单次）` : meta.label,
      value: finalValue,
      unit: block.unit ?? meta.defaultUnit,
      displayValue,
      localDate: params.localDate,
      entryMode,
      confidence,
      needsConfirmation: true,
      lowConfidenceReason: parsedNote,
      source: 'image_ocr',
      measurementSource: `${params.imageType} 截图识别`,
    };
    const check = validateParsedCandidate(candidate);
    if (!check.valid) {
      ignoredBlocks.push({
        label: block.label,
        rawText: block.rawText,
        reason: check.issues.find((i) => i.severity === 'error')?.message ?? '识别结果未通过数值范围校验',
      });
      continue;
    }
    acceptedCandidates.push(candidate);
  }

  return {
    imageType: params.imageType,
    fingerprint,
    isDuplicate,
    localDate: params.localDate,
    acceptedCandidates,
    ignoredBlocks,
    warnings,
  };
}
