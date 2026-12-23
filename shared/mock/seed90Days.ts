import type {
  EncouragementMessage,
  FamilySpace,
  HealthRecord,
  LabValue,
  MealValue,
  ReminderItem,
  SleepValue,
  UserProfile,
  WorkMode,
  WorkoutValue,
} from '../schema/types';
import { METRIC_META_MAP } from '../schema/jsonSchema';
import { buildIdempotencyKey } from '../utils/idempotency';
import {
  DEFAULT_TIMEZONE,
  addDaysToLocalDate,
  buildIsoWithTimezone,
  formatLocalDate,
  getWeekdayIndex,
} from '../utils/time';
import { evaluateLabStatus } from '../validation/recordValidator';

export const DEMO_USER_LIN_ID = 'user_lin_shen';
export const DEMO_USER_SU_ID = 'user_su_qing';
export const DEMO_FAMILY_ID = 'family_duo_home';

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createSeedState(anchorDate: Date = new Date()): {
  todayDate: string;
  users: Record<string, UserProfile>;
  records: HealthRecord[];
  family: FamilySpace;
  encouragements: EncouragementMessage[];
  reminders: ReminderItem[];
} {
  const todayDate = formatLocalDate(anchorDate, DEFAULT_TIMEZONE);
  const nowIso = buildIsoWithTimezone(todayDate, '09:30', DEFAULT_TIMEZONE);

  const users: Record<string, UserProfile> = {
    [DEMO_USER_LIN_ID]: {
      userId: DEMO_USER_LIN_ID,
      nickname: '林深',
      avatarEmoji: '🌿',
      avatarBg: '#E3F1EC',
      roleLabel: '软件开发 · 居家3天/办公2天',
      heightCm: 178,
      timezone: DEFAULT_TIMEZONE,
      workScheduleNote: '周一、周三、周四居家办公；周二、周五办公室办公',
      aiEnabled: true,
      aiMonthlyQuota: 120,
      aiUsedThisMonth: 14,
      sharePermissions: {
        goals: true,
        steps: true,
        exercise: true,
        sleep: true,
        weight: false,
        diet: false,
        labs: false,
      },
      goals: {
        targetWeightKg: 82,
        stageWeightTargetKg: 93,
        dailySteps: 8000,
        dailyActiveEnergyKcal: 480,
        dailyExerciseMinutes: 35,
        dailyWaterMl: 2000,
        weeklyWorkouts: 3,
        weeklyCardioMinutes: 120,
        dailySleepMinutes: 450,
        reviewReminderDays: 90,
      },
      dataVersion: 1,
      createdAt: buildIsoWithTimezone(addDaysToLocalDate(todayDate, -90), '08:00'),
      updatedAt: nowIso,
    },
    [DEMO_USER_SU_ID]: {
      userId: DEMO_USER_SU_ID,
      nickname: '苏晴',
      avatarEmoji: '☀️',
      avatarBg: '#E8EFFB',
      roleLabel: '伴侣 · 办公室通勤',
      heightCm: 164,
      timezone: DEFAULT_TIMEZONE,
      workScheduleNote: '工作日办公室通勤，傍晚偶尔瑜伽/散步',
      aiEnabled: true,
      aiMonthlyQuota: 120,
      aiUsedThisMonth: 9,
      sharePermissions: {
        goals: true,
        steps: true,
        exercise: true,
        sleep: true,
        weight: false, // Default private!
        diet: false,
        labs: false,
      },
      goals: {
        targetWeightKg: 54,
        stageWeightTargetKg: 55.5,
        dailySteps: 7500,
        dailyActiveEnergyKcal: 360,
        dailyExerciseMinutes: 30,
        dailyWaterMl: 1800,
        weeklyWorkouts: 3,
        weeklyCardioMinutes: 100,
        dailySleepMinutes: 465,
        reviewReminderDays: 180,
      },
      dataVersion: 1,
      createdAt: buildIsoWithTimezone(addDaysToLocalDate(todayDate, -90), '08:00'),
      updatedAt: nowIso,
    },
  };

  const rand = seededRand(20261223);
  const records: HealthRecord[] = [];
  let recCounter = 1;

  const push = (
    ownerId: string,
    localDate: string,
    hhmm: string,
    metricType: HealthRecord['metricType'],
    category: HealthRecord['category'],
    value: HealthRecord['value'],
    unit: string,
    entryMode: HealthRecord['entryMode'] = 'point',
    displayValue?: string,
    source: HealthRecord['source'] = 'manual',
    meta?: HealthRecord['meta'],
  ) => {
    const id = `seed_${recCounter++}`;
    const ts = buildIsoWithTimezone(localDate, hhmm, DEFAULT_TIMEZONE);
    records.push({
      recordId: id,
      ownerId,
      metricType,
      category,
      value,
      unit,
      displayValue,
      occurredAt: ts,
      localDate,
      timezone: DEFAULT_TIMEZONE,
      source,
      confidence: 0.98,
      idempotencyKey: buildIdempotencyKey({
        ownerId,
        metricType,
        localDate,
        value,
        entryMode,
        clientNonce: id,
      }),
      entryMode,
      meta,
      deleted: false,
      createdAt: ts,
      updatedAt: ts,
      version: 1,
    });
  };

  // Generate 90 days ending at todayDate
  for (let offset = 89; offset >= 0; offset--) {
    const localDate = addDaysToLocalDate(todayDate, -offset);
    const dayIndex = 89 - offset; // 0..89
    const wd = getWeekdayIndex(localDate); // 0 Sun .. 6 Sat
    const isToday = offset === 0;

    // ===== 林深 (Lin Shen) =====
    // 3 days WFH (Mon=1, Wed=3, Thu=4), 2 days office (Tue=2, Fri=5), 2 rest (Sat=6, Sun=0)
    const linMode: WorkMode = wd === 0 || wd === 6 ? 'rest' : wd === 2 || wd === 5 ? 'office' : 'wfh';
    push(DEMO_USER_LIN_ID, localDate, '08:30', 'work_mode', 'exercise', linMode, '', 'flag', linMode === 'wfh' ? '居家办公' : linMode === 'office' ? '办公室' : '休息日', 'quick_action');

    // Intentional missing weight days (about 15%) to verify anti-zero handling
    const linWeightMissing = !isToday && (dayIndex % 11 === 4 || dayIndex % 17 === 9);
    if (!linWeightMissing) {
      const progress = dayIndex / 89;
      const weight = Math.round((98.6 - progress * 3.0 + (rand() - 0.5) * 0.65) * 10) / 10;
      const val = isToday ? 95.6 : weight;
      push(DEMO_USER_LIN_ID, localDate, '07:45', 'weight', 'body', val, 'kg', 'point', `${val} kg`, isToday ? 'voice_rule' : 'manual', { measurementSource: '家用体脂秤' });
    }

    // Weekly waist measurement on Sundays (except today if not Sunday)
    if (wd === 0) {
      const waist = Math.round((102.5 - (dayIndex / 89) * 2.4 + (rand() - 0.5) * 0.4) * 10) / 10;
      push(DEMO_USER_LIN_ID, localDate, '07:50', 'waist', 'body', waist, 'cm', 'point', `${waist} cm`);
    }

    // Resting HR most days
    if (dayIndex % 6 !== 3) {
      const rhr = Math.round(69 - (dayIndex / 89) * 3 + (rand() - 0.5) * 4);
      push(DEMO_USER_LIN_ID, localDate, '08:00', 'resting_hr', 'body', rhr, 'bpm', 'point', `${rhr} bpm`, 'image_ocr');
    }

    // 4 unworn watch days in the 90-day span (must be excluded from low-activity averages!)
    const linNotWorn = !isToday && (dayIndex === 14 || dayIndex === 37 || dayIndex === 62 || dayIndex === 81);
    if (linNotWorn) {
      push(DEMO_USER_LIN_ID, localDate, '21:00', 'device_worn', 'exercise', false, '', 'flag', '未佩戴手表/设备', 'voice_rule');
    } else {
      // Steps: WFH significantly lower (~4300), Office higher (~7600), Rest moderate (~6900)
      const baseSteps = linMode === 'wfh' ? 4250 : linMode === 'office' ? 7650 : 6850;
      const steps = isToday ? 4860 : Math.max(1800, Math.round(baseSteps + (rand() - 0.5) * 2100));
      const activeEnergy = isToday ? 295 : Math.max(140, Math.round(steps * 0.056 + (rand() - 0.5) * 65));
      push(DEMO_USER_LIN_ID, localDate, '21:30', 'steps', 'exercise', steps, '步', 'cumulative', `${steps.toLocaleString()} 步`, 'image_ocr');
      push(DEMO_USER_LIN_ID, localDate, '21:30', 'active_energy', 'exercise', activeEnergy, 'kcal', 'cumulative', `${activeEnergy} kcal`, 'image_ocr');
    }

    // Workouts: Strength 2x/week (Tue/Thu), Cardio 1-2x/week (Sat)
    if (wd === 2 || wd === 4) {
      const dur = isToday ? 40 : 40 + Math.round((rand() - 0.5) * 16);
      const actName = wd === 2 ? '练背力量' : '胸肩力量';
      const wk: WorkoutValue = { activityName: actName, durationMinutes: dur, intensity: 'moderate' };
      push(DEMO_USER_LIN_ID, localDate, '19:30', 'strength_training', 'exercise', wk, '分钟', 'point', `${actName} ${dur}分钟`, 'voice_rule');
      push(DEMO_USER_LIN_ID, localDate, '20:15', 'exercise_minutes', 'exercise', dur, '分钟', 'cumulative', `${dur} 分钟`);
    } else if (wd === 6) {
      const dur = 28 + Math.round((rand() - 0.5) * 12);
      const wk: WorkoutValue = { activityName: '椭圆机', durationMinutes: dur, intensity: 'moderate' };
      push(DEMO_USER_LIN_ID, localDate, '10:30', 'cardio_training', 'exercise', wk, '分钟', 'point', `椭圆机 ${dur}分钟`);
      push(DEMO_USER_LIN_ID, localDate, '11:00', 'exercise_minutes', 'exercise', dur, '分钟', 'cumulative', `${dur} 分钟`);
    } else if (isToday) {
      const wk: WorkoutValue = { activityName: '午后散步', durationMinutes: 22, intensity: 'light' };
      push(DEMO_USER_LIN_ID, localDate, '13:15', 'outdoor_activity', 'exercise', wk, '分钟', 'point', '午后散步 22分钟', 'voice_rule');
      push(DEMO_USER_LIN_ID, localDate, '13:40', 'exercise_minutes', 'exercise', 22, '分钟', 'cumulative', '22 分钟');
    } else if (wd === 0 || wd === 3) {
      const walkDur = 20 + Math.round(rand() * 15);
      const wk: WorkoutValue = { activityName: '晚饭后散步', durationMinutes: walkDur, intensity: 'light' };
      push(DEMO_USER_LIN_ID, localDate, '20:10', 'outdoor_activity', 'exercise', wk, '分钟', 'point', `晚饭后散步 ${walkDur}分钟`);
      push(DEMO_USER_LIN_ID, localDate, '20:35', 'exercise_minutes', 'exercise', walkDur, '分钟', 'cumulative', `${walkDur} 分钟`);
    }

    // Water (leave some missing days in past; today starts at 1250ml so user can tap +250ml/+500ml)
    if (isToday) {
      push(DEMO_USER_LIN_ID, localDate, '08:30', 'water', 'lifestyle', 500, 'ml', 'incremental', '500 ml', 'quick_action');
      push(DEMO_USER_LIN_ID, localDate, '09:45', 'water', 'lifestyle', 500, 'ml', 'incremental', '500 ml', 'quick_action');
      push(DEMO_USER_LIN_ID, localDate, '11:05', 'water', 'lifestyle', 250, 'ml', 'incremental', '250 ml', 'quick_action');
    } else if (dayIndex % 8 !== 5) {
      const water = Math.round((1500 + rand() * 800) / 50) * 50;
      push(DEMO_USER_LIN_ID, localDate, '20:00', 'water', 'lifestyle', water, 'ml', 'cumulative', `${water} ml`);
    }

    // Sleep (last night's sleep attributed to wake-up date)
    if (isToday || dayIndex % 10 !== 6) {
      const sleepMins = isToday ? 438 : Math.round(395 + rand() * 90);
      const sl: SleepValue = {
        durationMinutes: sleepMins,
        bedTime: isToday ? '00:12' : '23:50',
        wakeTime: isToday ? '07:30' : '07:10',
        sleepKind: isToday ? 'in_bed' : 'actual_sleep',
        crossMidnight: true,
      };
      push(
        DEMO_USER_LIN_ID,
        localDate,
        '07:35',
        'sleep',
        'lifestyle',
        sl,
        '分钟',
        'point',
        `${Math.floor(sleepMins / 60)}小时${sleepMins % 60}分${sl.sleepKind === 'in_bed' ? '（卧床时长）' : ''}`,
      );
    }

    // Meals for today
    if (isToday) {
      const bf: MealValue = {
        mealType: 'breakfast',
        items: ['2个鸡蛋', '1杯牛奶', '全麦吐司'],
        estimatedCalories: 410,
        proteinG: 23,
        fatG: 16,
        carbsG: 38,
        isEstimated: true,
      };
      push(DEMO_USER_LIN_ID, localDate, '08:25', 'meal_breakfast', 'diet', bf, '餐', 'point', '2个鸡蛋、1杯牛奶、全麦吐司（约 410 kcal，估算值）', 'voice_rule');
    }

    // ===== 苏晴 (Su Qing) =====
    const suMode: WorkMode = wd === 0 || wd === 6 ? 'rest' : 'office';
    push(DEMO_USER_SU_ID, localDate, '08:40', 'work_mode', 'exercise', suMode, '', 'flag', suMode === 'office' ? '办公室' : '休息日', 'quick_action');

    const suWeightMissing = isToday || dayIndex % 9 === 2; // Keep Su's weight unrecorded today to test missing UX
    if (!suWeightMissing) {
      const sw = Math.round((56.4 - (dayIndex / 89) * 0.9 + (rand() - 0.5) * 0.4) * 10) / 10;
      push(DEMO_USER_SU_ID, localDate, '07:40', 'weight', 'body', sw, 'kg', 'point', `${sw} kg`);
    }

    const suSteps = isToday ? 6420 : Math.round((suMode === 'office' ? 7800 : 7200) + (rand() - 0.5) * 2000);
    push(DEMO_USER_SU_ID, localDate, '21:15', 'steps', 'exercise', suSteps, '步', 'cumulative', `${suSteps.toLocaleString()} 步`);
    push(DEMO_USER_SU_ID, localDate, '21:15', 'active_energy', 'exercise', Math.round(suSteps * 0.048), 'kcal', 'cumulative', `${Math.round(suSteps * 0.048)} kcal`);

    if (wd === 1 || wd === 3 || wd === 6 || isToday) {
      const dur = isToday ? 30 : 30 + Math.round(rand() * 15);
      const wk: WorkoutValue = { activityName: wd === 6 ? '户外快走' : '晚饭后散步', durationMinutes: dur, intensity: 'light' };
      push(DEMO_USER_SU_ID, localDate, '20:05', wd === 6 ? 'cardio_training' : 'outdoor_activity', 'exercise', wk, '分钟', 'point', `${wk.activityName} ${dur}分钟`);
      push(DEMO_USER_SU_ID, localDate, '20:40', 'exercise_minutes', 'exercise', dur, '分钟', 'cumulative', `${dur} 分钟`);
    }

    if (isToday) {
      push(DEMO_USER_SU_ID, localDate, '14:00', 'water', 'lifestyle', 1100, 'ml', 'cumulative', '1100 ml');
    } else if (dayIndex % 7 !== 3) {
      const swater = Math.round((1300 + rand() * 700) / 50) * 50;
      push(DEMO_USER_SU_ID, localDate, '20:00', 'water', 'lifestyle', swater, 'ml', 'cumulative', `${swater} ml`);
    }

    const suSleepMins = isToday ? 462 : Math.round(430 + rand() * 70);
    push(DEMO_USER_SU_ID, localDate, '07:20', 'sleep', 'lifestyle', { durationMinutes: suSleepMins, bedTime: '23:25', wakeTime: '07:07', sleepKind: 'actual_sleep', crossMidnight: true } as SleepValue, '分钟', 'point', `${Math.floor(suSleepMins / 60)}小时${suSleepMins % 60}分`);
  }

  // ===== Synthetic Checkup Lab Records (Two periods for historical comparison, NO real personal data) =====
  const lab1Date = addDaysToLocalDate(todayDate, -78);
  const lab2Date = addDaysToLocalDate(todayDate, -12);
  const labEntries: Array<[HealthRecord['metricType'], string, number | string | undefined, number | string | undefined, string, string]> = [
    ['lab_uric_acid', '尿酸', 512, 468, 'μmol/L', '合成示例医院A'],
    ['lab_alt', 'ALT 谷丙转氨酶', 46, 36, 'U/L', '合成示例医院A'],
    ['lab_ast', 'AST 谷草转氨酶', 29, 24, 'U/L', '合成示例医院A'],
    ['lab_ggt', 'GGT 谷氨酰转移酶', 54, 43, 'U/L', '合成示例医院A'],
    ['lab_total_cholesterol', '总胆固醇', 5.3, 4.9, 'mmol/L', '合成示例医院A'],
    ['lab_ldl', 'LDL 低密度脂蛋白', 3.4, 3.0, 'mmol/L', '合成示例医院A'],
    ['lab_hdl', 'HDL 高密度脂蛋白', 1.05, 1.18, 'mmol/L', '合成示例医院A'],
    ['lab_triglycerides', '甘油三酯', 2.05, 1.62, 'mmol/L', '合成示例医院A'],
    ['lab_apob', 'ApoB 载脂蛋白B', 1.02, 0.91, 'g/L', '合成示例医院A'],
    ['lab_fasting_glucose', '空腹血糖', 5.5, 5.2, 'mmol/L', '合成示例医院A'],
    ['lab_hba1c', 'HbA1c 糖化血红蛋白', 5.6, 5.4, '%', '合成示例医院A'],
    ['lab_creatinine', '肌酐', 84, 81, 'μmol/L', '合成示例医院A'],
    ['lab_h_pylori', '幽门螺杆菌', '阴性', '阴性', '', '合成示例医院A'],
  ];

  for (const [metricType, name, v1, v2, unit, hospital] of labEntries) {
    const meta = METRIC_META_MAP[metricType];
    for (const [d, val] of [
      [lab1Date, v1],
      [lab2Date, v2],
    ] as const) {
      if (val === undefined) continue;
      const isNum = typeof val === 'number';
      const labVal: LabValue = {
        indicatorName: name,
        numericValue: isNum ? val : undefined,
        textValue: !isNum ? val : undefined,
        unit,
        hospital,
        referenceRange: meta.refText,
        refMin: meta.refMin,
        refMax: meta.refMax,
        reviewDate: addDaysToLocalDate(d, 90),
        measurementSource: '合成测试体检报告',
        status: evaluateLabStatus(metricType, isNum ? val : undefined, !isNum ? val : undefined, meta.refMin, meta.refMax),
      };
      push(DEMO_USER_LIN_ID, d, '09:00', metricType, 'lab', labVal, unit, 'point', `${val} ${unit}`.trim(), 'manual');
    }
  }

  // Su Qing private lab record (must never leak to Lin Shen when labs=false)
  const suLabVal: LabValue = {
    indicatorName: '尿酸',
    numericValue: 265,
    unit: 'μmol/L',
    hospital: '合成示例医院B',
    referenceRange: '150-360 μmol/L',
    refMin: 150,
    refMax: 360,
    status: 'normal',
    measurementSource: '合成测试体检报告',
  };
  push(DEMO_USER_SU_ID, lab2Date, '09:00', 'lab_uric_acid', 'lab', suLabVal, 'μmol/L', 'point', '265 μmol/L', 'manual');

  const family: FamilySpace = {
    familyId: DEMO_FAMILY_ID,
    name: '林深 & 苏晴的小家',
    memberIds: [DEMO_USER_LIN_ID, DEMO_USER_SU_ID],
    createdAt: buildIsoWithTimezone(addDaysToLocalDate(todayDate, -85), '20:00'),
    challenges: [
      {
        challengeId: 'ch_walk_7',
        title: '连续7天晚饭后散步',
        description: '饭后一起慢慢走 15 分钟，不比速度，只享受散步时间',
        metric: 'after_dinner_walk',
        targetValue: 7,
        progressSelf: 4,
        progressPartner: 5,
        unit: '天',
        periodLabel: '进行中',
      },
      {
        challengeId: 'ch_workout_3',
        title: '每人每周运动3次',
        description: '力量、有氧、快走或瑜伽都算，保持身体活力',
        metric: 'weekly_workouts',
        targetValue: 3,
        progressSelf: 2,
        progressPartner: 3,
        unit: '次',
        periodLabel: '本周',
      },
      {
        challengeId: 'ch_outdoor_10',
        title: '一起完成10次户外活动',
        description: '公园散步、周末徒步或骑行，累计共同阳光时间',
        metric: 'outdoor_count',
        targetValue: 10,
        progressSelf: 6,
        progressPartner: 6,
        unit: '次',
        periodLabel: '本月',
      },
      {
        challengeId: 'ch_steps_5',
        title: '本周各有5天达到步数目标',
        description: '按各自设定的步数目标独立计算，不做横向比较',
        metric: 'steps_days',
        targetValue: 5,
        progressSelf: 3,
        progressPartner: 4,
        unit: '天',
        periodLabel: '本周',
      },
    ],
  };

  const encouragements: EncouragementMessage[] = [
    {
      id: 'enc_1',
      familyId: DEMO_FAMILY_ID,
      fromUserId: DEMO_USER_SU_ID,
      toUserId: DEMO_USER_LIN_ID,
      text: '今天居家办公也记得午饭后下楼晒晒太阳哦！',
      emoji: '🌤️',
      createdAt: buildIsoWithTimezone(todayDate, '11:45'),
    },
    {
      id: 'enc_2',
      familyId: DEMO_FAMILY_ID,
      fromUserId: DEMO_USER_LIN_ID,
      toUserId: DEMO_USER_SU_ID,
      text: '晚饭后等你一起去公园绕一圈～',
      emoji: '🌿',
      createdAt: buildIsoWithTimezone(todayDate, '14:05'),
    },
  ];

  const reminders: ReminderItem[] = [
    {
      id: 'rem_1',
      ownerId: DEMO_USER_LIN_ID,
      title: '尿酸与血脂复查提醒',
      dueDate: addDaysToLocalDate(lab2Date, 90),
      type: 'lab_review',
      channel: 'in_app_todo',
      authorized: false,
      completed: false,
      note: '未开启微信订阅消息前，保存在小程序内温和待办列表中。',
    },
  ];

  return { todayDate, users, records, family, encouragements, reminders };
}
