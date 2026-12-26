import {
  CN_NUM_PATTERN,
  normalizeChineseClockTime,
  parseChineseNumber,
  parseDurationToMinutes,
} from './chineseNumber';
import { calculateCrossMidnightSleep, resolveRelativeDate } from './dateResolver';
import { classifyIntent, detectWaterEntryMode } from './intentClassifier';
import {
  convertVolumeToMl,
  convertWeightToKg,
  inferWeightUnitAmbiguity,
  roundTo,
} from './unitConverter';
import { METRIC_META_MAP } from '../schema/jsonSchema';
import type {
  HealthRecord,
  MealValue,
  MetricType,
  ParseHealthResult,
  ParsedFieldCandidate,
  RecordSource,
  SleepValue,
  WorkMode,
  WorkoutValue,
} from '../schema/types';
import { DEFAULT_TIMEZONE, addDaysToLocalDate, formatLocalDate } from '../utils/time';
import { generateId } from '../utils/idempotency';

export interface RuleParseOptions {
  referenceDate?: Date;
  timeZone?: string;
  source?: RecordSource;
  recentRecords?: HealthRecord[];
}

const STRENGTH_KEYWORDS = [
  '练背', '练胸', '练腿', '练肩', '练手臂', '力量训练', '举铁', '深蹲', '硬拉', '卧推', '哑铃', '引体向上', '核心训练', '器械', '健身',
];
const CARDIO_KEYWORDS = [
  '椭圆机', '跑步', '慢跑', '快走', '骑车', '动感单车', '游泳', '划船机', '跳绳', '爬楼', '爬坡', '有氧', '瑜伽', '普拉提', '羽毛球',
];
const OUTDOOR_KEYWORDS = ['散步', '遛弯', '走路', '徒步', '爬山', '骑行', '户外', '公园走'];

function formatCandidateDisplay(metricType: MetricType, value: unknown, unit: string): string {
  if (metricType === 'sleep') {
    const sl = value as SleepValue;
    const h = Math.floor(sl.durationMinutes / 60);
    const m = sl.durationMinutes % 60;
    const kind = sl.sleepKind === 'in_bed' ? '（卧床时长）' : '';
    return `${h}小时${m > 0 ? `${m}分` : ''}${kind}`;
  }
  if (metricType === 'strength_training' || metricType === 'cardio_training' || metricType === 'outdoor_activity') {
    const wk = value as WorkoutValue;
    return `${wk.activityName} ${wk.durationMinutes}分钟`;
  }
  if (metricType === 'work_mode') {
    const map: Record<string, string> = { wfh: '居家办公', office: '办公室', rest: '休息日', travel: '出差旅行' };
    return map[String(value)] ?? String(value);
  }
  if (metricType === 'device_worn') {
    return value === false ? '未佩戴手表/设备' : '已佩戴设备';
  }
  if (metricType.startsWith('meal_')) {
    const meal = value as MealValue;
    return meal.items.join('、');
  }
  return `${value}${unit ? ` ${unit}` : ''}`;
}

function attachModifyDiff(
  candidate: ParsedFieldCandidate,
  recentRecords: HealthRecord[] | undefined,
): ParsedFieldCandidate {
  if (!recentRecords || recentRecords.length === 0) {
    return {
      ...candidate,
      confidence: Math.min(candidate.confidence, 0.7),
      lowConfidenceReason: '未找到最近一条同指标记录，保存时将作为新记录写入',
    };
  }
  const latest = [...recentRecords]
    .filter((r) => !r.deleted && r.metricType === candidate.metricType)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))[0];

  if (!latest) {
    return {
      ...candidate,
      confidence: Math.min(candidate.confidence, 0.7),
      lowConfidenceReason: '未找到可修改的历史记录，保存时将作为新记录写入',
    };
  }

  return {
    ...candidate,
    intent: 'modify_last',
    localDate: latest.localDate,
    diff: {
      targetRecordId: latest.recordId,
      beforeDisplay: latest.displayValue ?? formatCandidateDisplay(latest.metricType, latest.value, latest.unit),
      afterDisplay: candidate.displayValue,
    },
  };
}

export function parseHealthInputRuleBased(
  rawText: string,
  options: RuleParseOptions = {},
): ParseHealthResult {
  const text = rawText.trim();
  const timeZone = options.timeZone ?? DEFAULT_TIMEZONE;
  const referenceDate = options.referenceDate ?? new Date();
  const source: RecordSource = options.source ?? 'text_rule';
  const intent = classifyIntent(text);
  const resolvedDate = resolveRelativeDate(text, referenceDate, timeZone);

  if (intent === 'unauthorized_partner_edit') {
    return {
      rawText: text,
      intent: 'unauthorized_partner_edit',
      engine: 'rule',
      timezone: timeZone,
      candidates: [],
      warnings: ['安全限制：不能通过自然语言修改伴侣的数据，伴侣数据仅在其授权下只读展示。'],
      ambiguityPrompts: [],
      unauthorizedBlocked: true,
    };
  }

  const candidates: ParsedFieldCandidate[] = [];
  const warnings: string[] = [];
  const ambiguityPrompts: string[] = [];

  const pushCandidate = (partial: Omit<ParsedFieldCandidate, 'candidateId' | 'displayValue' | 'source'>) => {
    const displayValue = formatCandidateDisplay(partial.metricType, partial.value, partial.unit);
    let candidate: ParsedFieldCandidate = {
      ...partial,
      candidateId: generateId('cand'),
      displayValue,
      source,
    };
    if (intent === 'modify_last') {
      candidate = attachModifyDiff(candidate, options.recentRecords);
    }
    if (candidate.ambiguityQuestion) {
      ambiguityPrompts.push(candidate.ambiguityQuestion);
    }
    candidates.push(candidate);
  };

  // 1. Device not worn flag: "今天没戴手表"
  if (/(没戴手表|没带手表|未佩戴手表|没戴表|手表没电|没戴手环|未佩戴设备)/.test(text)) {
    pushCandidate({
      intent: 'create',
      metricType: 'device_worn',
      category: 'exercise',
      label: '设备佩戴状态',
      value: false,
      unit: '',
      localDate: resolvedDate.localDate,
      entryMode: 'flag',
      confidence: 0.98,
      needsConfirmation: true,
    });
    warnings.push('已标记当天未佩戴设备，低活动量分析将自动排除该日。');
  }

  // 2. Work mode: 居家办公 / 办公室 / 休息 / 出差
  const workModeMap: Array<[RegExp, WorkMode]> = [
    [/(居家办公|在家办公|居家工作|远程办公|WFH)/i, 'wfh'],
    [/(办公室办公|去办公室|在办公室|去公司|到公司)/, 'office'],
    [/(休息日|今天休息|休假|放假)/, 'rest'],
    [/(出差|旅行|外出旅游)/, 'travel'],
  ];
  for (const [regex, mode] of workModeMap) {
    if (regex.test(text)) {
      pushCandidate({
        intent: 'create',
        metricType: 'work_mode',
        category: 'exercise',
        label: '办公模式',
        value: mode,
        unit: '',
        localDate: resolvedDate.localDate,
        entryMode: 'flag',
        confidence: 0.95,
        needsConfirmation: true,
      });
      break;
    }
  }

  // 3. Weight: explicit unit or modify-last implicit value
  const weightRegex = new RegExp(
    `(?:体重(?:刚刚说错了|说错了|记错了|其实是|是|为|改成|改为)?[，, ]*)?(${CN_NUM_PATTERN})\\s*(公斤|千克|kg|市斤|斤|磅|lbs?)`,
    'i',
  );
  const weightMatch = text.match(weightRegex);
  if (weightMatch && /体重|公斤|千克|kg|斤|磅|lbs?/i.test(text)) {
    const num = parseChineseNumber(weightMatch[1]);
    if (num !== null && num >= 25 && num <= 350) {
      const converted = convertWeightToKg(num, weightMatch[2]);
      pushCandidate({
        intent: intent === 'modify_last' ? 'modify_last' : 'create',
        metricType: 'weight',
        category: 'body',
        label: '体重',
        value: converted.valueKg,
        unit: 'kg',
        localDate: resolvedDate.localDate,
        entryMode: 'point',
        confidence: 0.96,
        needsConfirmation: true,
        measurementSource: converted.originalUnit !== 'kg' ? `语音输入（原单位 ${num}${converted.originalUnit}）` : '语音/文字记录',
      });
    }
  } else if (/体重/.test(text)) {
    const bareWeightRegex = new RegExp(`体重[^\\d零一二两三四五六七八九十]*?(${CN_NUM_PATTERN})`);
    const bareMatch = text.match(bareWeightRegex);
    if (bareMatch) {
      const num = parseChineseNumber(bareMatch[1]);
      if (num !== null && num >= 25 && num <= 320) {
        if (intent === 'modify_last') {
          const prevWeight = options.recentRecords
            ?.filter((r) => !r.deleted && r.metricType === 'weight')
            .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))[0];
          const valKg =
            prevWeight && typeof prevWeight.value === 'number' && Math.abs(prevWeight.value - num) < 25
              ? roundTo(num, 2)
              : inferWeightUnitAmbiguity(num, false).valueKg;
          pushCandidate({
            intent: 'modify_last',
            metricType: 'weight',
            category: 'body',
            label: '体重',
            value: valKg,
            unit: 'kg',
            localDate: prevWeight?.localDate ?? resolvedDate.localDate,
            entryMode: 'point',
            confidence: 0.92,
            needsConfirmation: true,
          });
        } else {
          const amb = inferWeightUnitAmbiguity(num, false);
          pushCandidate({
            intent: 'create',
            metricType: 'weight',
            category: 'body',
            label: '体重',
            value: amb.valueKg,
            unit: 'kg',
            localDate: resolvedDate.localDate,
            entryMode: 'point',
            confidence: amb.confidence,
            needsConfirmation: true,
            lowConfidenceReason: amb.ambiguityQuestion,
            ambiguityQuestion: amb.ambiguityQuestion,
            ambiguityUnitOptions: amb.ambiguityUnitOptions,
            ambiguityOriginalValue: amb.ambiguityUnitOptions ? num : undefined,
          });
        }
      }
    }
  }

  // 4. Steps
  const stepsRegex = new RegExp(`(?:走了|步数(?:是|为)?|共走)?\\s*(${CN_NUM_PATTERN})\\s*步`);
  const stepsMatch = text.match(stepsRegex);
  if (stepsMatch) {
    const stepsVal = parseChineseNumber(stepsMatch[1]);
    if (stepsVal !== null && stepsVal >= 1 && stepsVal <= 100000) {
      pushCandidate({
        intent: 'create',
        metricType: 'steps',
        category: 'exercise',
        label: '步数',
        value: Math.round(stepsVal),
        unit: '步',
        localDate: resolvedDate.localDate,
        entryMode: 'cumulative',
        confidence: 0.96,
        needsConfirmation: true,
      });
    }
  }

  // 5. Water (incremental vs cumulative)
  const waterRegex = new RegExp(
    `(?:喝了?|喝水|饮水|补水)[了 ]*(${CN_NUM_PATTERN})\\s*(毫升|ml|公升|升|l|杯)`,
    'ig',
  );
  const waterMatches = [...text.matchAll(waterRegex)];
  const fallbackWaterRegex = new RegExp(`(${CN_NUM_PATTERN})\\s*(毫升|ml|公升|升|l)\\s*水`, 'ig');
  const combinedWaterMatches = waterMatches.length > 0 ? waterMatches : [...text.matchAll(fallbackWaterRegex)];

  for (const wm of combinedWaterMatches) {
    const num = parseChineseNumber(wm[1]);
    if (num !== null && num > 0) {
      const converted = convertVolumeToMl(num, wm[2]);
      let entryMode = detectWaterEntryMode(text);
      if (converted.valueMl >= 1000 && !/(又喝|再喝|刚喝|刚刚)/.test(text)) {
        entryMode = 'cumulative';
      }
      pushCandidate({
        intent: 'create',
        metricType: 'water',
        category: 'lifestyle',
        label: entryMode === 'cumulative' ? '饮水量（当日累计）' : '饮水量（新增）',
        value: converted.valueMl,
        unit: 'ml',
        localDate: resolvedDate.localDate,
        entryMode,
        confidence: 0.95,
        needsConfirmation: true,
      });
    }
  }

  // 6. Active energy & waist & resting HR
  const energyMatch = text.match(new RegExp(`(?:活动热量|动态消耗|消耗|热量)[了是 ]*(${CN_NUM_PATTERN})\\s*(?:千卡|大卡|kcal)`, 'i'));
  if (energyMatch) {
    const kcal = parseChineseNumber(energyMatch[1]);
    if (kcal !== null && kcal >= 1 && kcal <= 6000) {
      pushCandidate({
        intent: 'create',
        metricType: 'active_energy',
        category: 'exercise',
        label: '活动热量',
        value: Math.round(kcal),
        unit: 'kcal',
        localDate: resolvedDate.localDate,
        entryMode: 'cumulative',
        confidence: 0.92,
        needsConfirmation: true,
      });
    }
  }

  const waistMatch = text.match(new RegExp(`腰围[是 ]*(${CN_NUM_PATTERN})\\s*(厘米|cm)?`, 'i'));
  if (waistMatch) {
    const val = parseChineseNumber(waistMatch[1]);
    if (val !== null && val >= 45 && val <= 180) {
      pushCandidate({
        intent: 'create',
        metricType: 'waist',
        category: 'body',
        label: '腰围',
        value: roundTo(val, 1),
        unit: 'cm',
        localDate: resolvedDate.localDate,
        entryMode: 'point',
        confidence: 0.93,
        needsConfirmation: true,
      });
    }
  }

  const hrMatch = text.match(new RegExp(`(?:静息心率|心率)[是 ]*(${CN_NUM_PATTERN})`, 'i'));
  if (hrMatch) {
    const val = parseChineseNumber(hrMatch[1]);
    if (val !== null && val >= 30 && val <= 140) {
      pushCandidate({
        intent: 'create',
        metricType: 'resting_hr',
        category: 'body',
        label: '静息心率',
        value: Math.round(val),
        unit: 'bpm',
        localDate: resolvedDate.localDate,
        entryMode: 'point',
        confidence: 0.92,
        needsConfirmation: true,
      });
    }
  }

  // 7. Workouts: split multiple activities like "今天练背四十五分钟，椭圆机二十分钟"
  const workoutClauses = text.split(/[，,、;；和及]/);
  for (const clause of workoutClauses) {
    const durationMatch = clause.match(
      new RegExp(`(${CN_NUM_PATTERN}(?:个)?(?:半)?(?:小时|钟头)(?:${CN_NUM_PATTERN}(?:分钟|分)?)?|半小时|${CN_NUM_PATTERN}(?:分钟|分|min))`, 'i'),
    );
    if (!durationMatch) continue;
    const mins = parseDurationToMinutes(durationMatch[1]);
    if (mins === null || mins < 1 || mins > 600) continue;

    if (/睡|起床/.test(clause)) continue;

    let matchedKw: string | undefined;
    let metricType: MetricType | undefined;

    for (const kw of STRENGTH_KEYWORDS) {
      if (clause.includes(kw)) {
        matchedKw = kw;
        metricType = 'strength_training';
        break;
      }
    }
    if (!metricType) {
      for (const kw of CARDIO_KEYWORDS) {
        if (clause.includes(kw)) {
          matchedKw = kw;
          metricType = 'cardio_training';
          break;
        }
      }
    }
    if (!metricType) {
      for (const kw of OUTDOOR_KEYWORDS) {
        if (clause.includes(kw)) {
          matchedKw = kw;
          metricType = 'outdoor_activity';
          break;
        }
      }
    }

    if (metricType && matchedKw) {
      const value: WorkoutValue = {
        activityName: matchedKw,
        durationMinutes: mins,
        intensity: 'moderate',
      };
      pushCandidate({
        intent: 'create',
        metricType,
        category: 'exercise',
        label: METRIC_META_MAP[metricType].label,
        value,
        unit: '分钟',
        localDate: resolvedDate.localDate,
        entryMode: 'point',
        confidence: 0.94,
        needsConfirmation: true,
      });
    }
  }

  // 8. Cross-midnight sleep: "昨晚十二点半睡的，早上八点起床" / "昨晚十一点睡七点起" / "前天晚上11点睡的，昨天早上7点起床"
  const sleepRangeMatch = text.match(
    new RegExp(
      `(大前天晚上|前天晚上|前晚|昨天晚上|昨晚|晚上|夜里|半夜|凌晨)?\\s*(${CN_NUM_PATTERN})(?:点(半|一刻|三刻|${CN_NUM_PATTERN}分?)?|[:：](\\d{1,2}))\\s*(?:睡的|睡觉|入睡|睡)[，,、 ]*(大前天|前天|昨天|昨日|今天|今早)?(早上|早晨|上午|中午)?\\s*(${CN_NUM_PATTERN})(?:点(半|一刻|三刻|${CN_NUM_PATTERN}分?)?|[:：](\\d{1,2}))\\s*(?:起床|醒来|醒|起)`,
    ),
  );
  if (sleepRangeMatch) {
    const bedPeriod = sleepRangeMatch[1] || '昨晚';
    const bedHourRaw = sleepRangeMatch[2];
    const bedMinRaw = sleepRangeMatch[3] || sleepRangeMatch[4];
    const wakeDayPrefix = sleepRangeMatch[5] || '';
    const wakePeriod = sleepRangeMatch[6] || '早上';
    const wakeHourRaw = sleepRangeMatch[7];
    const wakeMinRaw = sleepRangeMatch[8] || sleepRangeMatch[9];

    const bed = normalizeChineseClockTime(bedHourRaw, bedMinRaw, bedPeriod);
    const wake = normalizeChineseClockTime(wakeHourRaw, wakeMinRaw, wakePeriod);
    if (bed && wake) {
      const sleepCalc = calculateCrossMidnightSleep(bed.hour, bed.minute, wake.hour, wake.minute);
      const todayDate = formatLocalDate(referenceDate, timeZone);
      let sleepLocalDate = todayDate;
      if (wakeDayPrefix === '大前天') {
        sleepLocalDate = addDaysToLocalDate(todayDate, -3);
      } else if (wakeDayPrefix === '前天') {
        sleepLocalDate = addDaysToLocalDate(todayDate, -2);
      } else if (wakeDayPrefix === '昨天' || wakeDayPrefix === '昨日') {
        sleepLocalDate = addDaysToLocalDate(todayDate, -1);
      } else if (wakeDayPrefix === '今天' || wakeDayPrefix === '今早') {
        sleepLocalDate = todayDate;
      } else if (bedPeriod.includes('大前天')) {
        sleepLocalDate = addDaysToLocalDate(todayDate, -2);
      } else if (bedPeriod.includes('前天') || bedPeriod.includes('前晚')) {
        sleepLocalDate = addDaysToLocalDate(todayDate, -1);
      } else if (bedPeriod.includes('昨晚') || bedPeriod.includes('昨天')) {
        sleepLocalDate = todayDate;
      } else if (/(\d{4}[-年/]\d{1,2}[-月/]\d{1,2})|(\d{1,2}月\d{1,2}[日号])/.test(text)) {
        sleepLocalDate = resolvedDate.localDate;
      }

      const sleepVal: SleepValue = {
        durationMinutes: sleepCalc.durationMinutes,
        bedTime: sleepCalc.bedTime,
        wakeTime: sleepCalc.wakeTime,
        sleepKind: 'in_bed',
        crossMidnight: sleepCalc.crossMidnight,
      };
      pushCandidate({
        intent: 'create',
        metricType: 'sleep',
        category: 'lifestyle',
        label: '睡眠（卧床时长）',
        value: sleepVal,
        unit: '分钟',
        localDate: sleepLocalDate,
        entryMode: 'point',
        confidence: 0.93,
        needsConfirmation: true,
        measurementSource: '口述入睡/起床时间（标记为卧床时长）',
      });
    }
  } else if (/睡/.test(text) && !/没睡/.test(text)) {
    const directSleepMatch = text.match(
      new RegExp(`睡[了觉 ]*(${CN_NUM_PATTERN}(?:个)?(?:半)?(?:小时|钟头)(?:${CN_NUM_PATTERN}(?:分钟|分)?)?|${CN_NUM_PATTERN}(?:分钟|分))`),
    );
    if (directSleepMatch) {
      const mins = parseDurationToMinutes(directSleepMatch[1]);
      if (mins && mins >= 10 && mins <= 1200) {
        const todayDate = formatLocalDate(referenceDate, timeZone);
        const directDate = /前晚|前天晚上/.test(text)
          ? addDaysToLocalDate(todayDate, -1)
          : /昨晚|昨天晚上/.test(text)
            ? todayDate
            : resolvedDate.localDate;
        pushCandidate({
          intent: 'create',
          metricType: 'sleep',
          category: 'lifestyle',
          label: '睡眠（卧床时长）',
          value: { durationMinutes: mins, sleepKind: 'in_bed' } as SleepValue,
          unit: '分钟',
          localDate: directDate,
          entryMode: 'point',
          confidence: 0.88,
          needsConfirmation: true,
        });
      }
    }
  }

  // 9. Meals (simple text journal, no calorie/macro estimation)
  const mealMarkers: Array<{ type: MealValue['mealType']; metricType: MetricType; label: string; regex: RegExp }> = [
    { type: 'breakfast', metricType: 'meal_breakfast', label: '早餐', regex: /(?:早饭|早餐|早上吃了?)/ },
    { type: 'lunch', metricType: 'meal_lunch', label: '午餐', regex: /(?:午饭|午餐|中午吃了?)/ },
    { type: 'dinner', metricType: 'meal_dinner', label: '晚餐', regex: /(?:晚饭|晚餐|晚上吃了?)/ },
    { type: 'snack', metricType: 'meal_snack', label: '加餐', regex: /(?:加餐|夜宵|下午茶)/ },
  ];

  const foundMarkers: Array<{ index: number; len: number; marker: (typeof mealMarkers)[number] }> = [];
  for (const marker of mealMarkers) {
    const m = text.match(marker.regex);
    if (m && m.index !== undefined) {
      foundMarkers.push({ index: m.index, len: m[0].length, marker });
    }
  }
  foundMarkers.sort((a, b) => a.index - b.index);

  for (let i = 0; i < foundMarkers.length; i++) {
    const cur = foundMarkers[i];
    const start = cur.index + cur.len;
    const end = i + 1 < foundMarkers.length ? foundMarkers[i + 1].index : text.length;
    const slice = text
      .slice(start, end)
      .replace(/^[，,、。\s]+/, '')
      .replace(/^(?:吃了?)/, '')
      .replace(/[，,、。\s]+$/, '')
      .trim();

    if (!slice) continue;
    const items = slice
      .split(/[，,、和与及]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && !/^(今天|昨晚|昨天|走了|喝水|练)/.test(s));

    if (items.length === 0) continue;
    const mealValue: MealValue = {
      mealType: cur.marker.type,
      items,
      rawText: slice,
    };

    pushCandidate({
      intent: 'create',
      metricType: cur.marker.metricType,
      category: 'diet',
      label: cur.marker.label,
      value: mealValue,
      unit: '餐',
      localDate: resolvedDate.localDate,
      entryMode: 'point',
      confidence: 0.9,
      needsConfirmation: true,
    });
  }

  if (candidates.length === 0) {
    return {
      rawText: text,
      intent: 'unknown',
      engine: 'rule',
      timezone: timeZone,
      candidates: [],
      warnings: ['暂未从这句话中识别到明确的健康数值或事件，你可以补充单位或换种说法（如“今天体重70公斤”“走了8000步”）。'],
      ambiguityPrompts: [],
      unauthorizedBlocked: false,
    };
  }

  return {
    rawText: text,
    intent,
    engine: 'rule',
    timezone: timeZone,
    candidates,
    warnings,
    ambiguityPrompts,
    unauthorizedBlocked: false,
  };
}
