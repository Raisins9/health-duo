import type { MetricCategory, MetricType } from './types';

export interface MetricMeta {
  type: MetricType;
  label: string;
  category: MetricCategory;
  defaultUnit: string;
  min?: number;
  max?: number;
  refMin?: number;
  refMax?: number;
  refText?: string;
}

export const METRIC_META_MAP: Record<MetricType, MetricMeta> = {
  weight: { type: 'weight', label: '体重', category: 'body', defaultUnit: 'kg', min: 25, max: 300 },
  height: { type: 'height', label: '身高', category: 'body', defaultUnit: 'cm', min: 100, max: 250 },
  bmi: { type: 'bmi', label: 'BMI', category: 'body', defaultUnit: 'kg/m²', min: 10, max: 60 },
  waist: { type: 'waist', label: '腰围', category: 'body', defaultUnit: 'cm', min: 45, max: 180 },
  body_fat: { type: 'body_fat', label: '体脂率', category: 'body', defaultUnit: '%', min: 3, max: 65 },
  blood_pressure: { type: 'blood_pressure', label: '血压', category: 'body', defaultUnit: 'mmHg' },
  resting_hr: { type: 'resting_hr', label: '静息心率', category: 'body', defaultUnit: 'bpm', min: 30, max: 140 },
  hrv: { type: 'hrv', label: 'HRV', category: 'body', defaultUnit: 'ms', min: 5, max: 250 },
  vo2_max: { type: 'vo2_max', label: '有氧适能', category: 'body', defaultUnit: 'mL/kg/min', min: 15, max: 90 },

  steps: { type: 'steps', label: '步数', category: 'exercise', defaultUnit: '步', min: 0, max: 100000 },
  distance: { type: 'distance', label: '步行距离', category: 'exercise', defaultUnit: 'km', min: 0, max: 150 },
  active_energy: { type: 'active_energy', label: '活动热量', category: 'exercise', defaultUnit: 'kcal', min: 0, max: 6000 },
  exercise_minutes: { type: 'exercise_minutes', label: '锻炼分钟', category: 'exercise', defaultUnit: '分钟', min: 0, max: 600 },
  stand_hours: { type: 'stand_hours', label: '站立小时', category: 'exercise', defaultUnit: '小时', min: 0, max: 24 },
  strength_training: { type: 'strength_training', label: '力量训练', category: 'exercise', defaultUnit: '分钟', min: 1, max: 360 },
  cardio_training: { type: 'cardio_training', label: '有氧训练', category: 'exercise', defaultUnit: '分钟', min: 1, max: 360 },
  outdoor_activity: { type: 'outdoor_activity', label: '户外活动', category: 'exercise', defaultUnit: '分钟', min: 1, max: 600 },
  device_worn: { type: 'device_worn', label: '佩戴设备', category: 'exercise', defaultUnit: '' },
  work_mode: { type: 'work_mode', label: '办公模式', category: 'exercise', defaultUnit: '' },

  water: { type: 'water', label: '饮水量', category: 'lifestyle', defaultUnit: 'ml', min: 10, max: 10000 },
  sleep: { type: 'sleep', label: '睡眠', category: 'lifestyle', defaultUnit: '分钟', min: 10, max: 1200 },
  mood: { type: 'mood', label: '心情', category: 'lifestyle', defaultUnit: '分', min: 1, max: 5 },
  energy_level: { type: 'energy_level', label: '精力状态', category: 'lifestyle', defaultUnit: '分', min: 1, max: 5 },
  stayed_up_late: { type: 'stayed_up_late', label: '是否熬夜', category: 'lifestyle', defaultUnit: '' },

  meal_breakfast: { type: 'meal_breakfast', label: '早餐', category: 'diet', defaultUnit: '餐' },
  meal_lunch: { type: 'meal_lunch', label: '午餐', category: 'diet', defaultUnit: '餐' },
  meal_dinner: { type: 'meal_dinner', label: '晚餐', category: 'diet', defaultUnit: '餐' },
  meal_snack: { type: 'meal_snack', label: '加餐', category: 'diet', defaultUnit: '餐' },

  lab_uric_acid: { type: 'lab_uric_acid', label: '尿酸', category: 'lab', defaultUnit: 'μmol/L', min: 50, max: 1200, refMin: 150, refMax: 420, refText: '150-420 μmol/L（成人参考）' },
  lab_alt: { type: 'lab_alt', label: 'ALT 谷丙转氨酶', category: 'lab', defaultUnit: 'U/L', min: 1, max: 1000, refMin: 0, refMax: 40, refText: '0-40 U/L' },
  lab_ast: { type: 'lab_ast', label: 'AST 谷草转氨酶', category: 'lab', defaultUnit: 'U/L', min: 1, max: 1000, refMin: 0, refMax: 40, refText: '0-40 U/L' },
  lab_ggt: { type: 'lab_ggt', label: 'GGT 谷氨酰转移酶', category: 'lab', defaultUnit: 'U/L', min: 1, max: 1000, refMin: 0, refMax: 50, refText: '0-50 U/L' },
  lab_total_cholesterol: { type: 'lab_total_cholesterol', label: '总胆固醇', category: 'lab', defaultUnit: 'mmol/L', min: 0.5, max: 20, refMin: 2.8, refMax: 5.2, refText: '2.8-5.2 mmol/L' },
  lab_ldl: { type: 'lab_ldl', label: 'LDL 低密度脂蛋白', category: 'lab', defaultUnit: 'mmol/L', min: 0.2, max: 15, refMin: 0, refMax: 3.4, refText: '< 3.4 mmol/L' },
  lab_hdl: { type: 'lab_hdl', label: 'HDL 高密度脂蛋白', category: 'lab', defaultUnit: 'mmol/L', min: 0.2, max: 6, refMin: 1.0, refMax: 2.2, refText: '≥ 1.0 mmol/L' },
  lab_triglycerides: { type: 'lab_triglycerides', label: '甘油三酯', category: 'lab', defaultUnit: 'mmol/L', min: 0.1, max: 30, refMin: 0, refMax: 1.7, refText: '< 1.7 mmol/L' },
  lab_apob: { type: 'lab_apob', label: 'ApoB 载脂蛋白B', category: 'lab', defaultUnit: 'g/L', min: 0.1, max: 5, refMin: 0.6, refMax: 1.1, refText: '0.6-1.1 g/L' },
  lab_fasting_glucose: { type: 'lab_fasting_glucose', label: '空腹血糖', category: 'lab', defaultUnit: 'mmol/L', min: 1.5, max: 30, refMin: 3.9, refMax: 6.1, refText: '3.9-6.1 mmol/L' },
  lab_hba1c: { type: 'lab_hba1c', label: 'HbA1c 糖化血红蛋白', category: 'lab', defaultUnit: '%', min: 3, max: 18, refMin: 4.0, refMax: 6.0, refText: '4.0-6.0 %' },
  lab_creatinine: { type: 'lab_creatinine', label: '肌酐', category: 'lab', defaultUnit: 'μmol/L', min: 10, max: 1500, refMin: 41, refMax: 111, refText: '41-111 μmol/L' },
  lab_h_pylori: { type: 'lab_h_pylori', label: '幽门螺杆菌', category: 'lab', defaultUnit: '', refText: '阴性' },
  lab_custom: { type: 'lab_custom', label: '自定义体检指标', category: 'lab', defaultUnit: '' },
};

export const LAB_METRIC_TYPES: MetricType[] = [
  'lab_uric_acid',
  'lab_alt',
  'lab_ast',
  'lab_ggt',
  'lab_total_cholesterol',
  'lab_ldl',
  'lab_hdl',
  'lab_triglycerides',
  'lab_apob',
  'lab_fasting_glucose',
  'lab_hba1c',
  'lab_creatinine',
  'lab_h_pylori',
  'lab_custom',
];

export const HEALTH_PARSE_JSON_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'ParsedHealthCandidateBatch',
  type: 'object',
  required: ['intent', 'candidates'],
  additionalProperties: false,
  properties: {
    intent: {
      type: 'string',
      enum: ['create', 'modify_last', 'unauthorized_partner_edit', 'unknown'],
    },
    candidates: {
      type: 'array',
      items: {
        type: 'object',
        required: ['metricType', 'category', 'value', 'unit', 'localDate', 'entryMode', 'confidence'],
        properties: {
          metricType: { type: 'string', enum: Object.keys(METRIC_META_MAP) },
          category: { type: 'string', enum: ['body', 'exercise', 'lifestyle', 'diet', 'lab'] },
          value: {},
          unit: { type: 'string' },
          localDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
          entryMode: { type: 'string', enum: ['point', 'incremental', 'cumulative', 'flag'] },
          confidence: { type: 'number', minimum: 0, maximum: 1 },
          measurementSource: { type: 'string' },
        },
      },
    },
  },
} as const;

export const WORK_MODE_LABELS = {
  wfh: '居家办公',
  office: '办公室',
  rest: '休息日',
  travel: '出差旅行',
} as const;

export const SHARE_PERMISSION_LABELS = {
  goals: '仅目标完成情况',
  steps: '步数',
  exercise: '运动时长',
  sleep: '睡眠',
  weight: '体重',
  diet: '饮食',
  labs: '体检数据',
} as const;
