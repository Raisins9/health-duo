export type MetricCategory = 'body' | 'exercise' | 'lifestyle' | 'diet' | 'lab';

export type MetricType =
  // 身体指标
  | 'weight'
  | 'height'
  | 'bmi'
  | 'waist'
  | 'body_fat'
  | 'blood_pressure'
  | 'resting_hr'
  | 'hrv'
  | 'vo2_max'
  // 运动指标
  | 'steps'
  | 'distance'
  | 'active_energy'
  | 'exercise_minutes'
  | 'stand_hours'
  | 'strength_training'
  | 'cardio_training'
  | 'outdoor_activity'
  | 'device_worn'
  | 'work_mode'
  // 生活习惯
  | 'water'
  | 'sleep'
  | 'mood'
  | 'energy_level'
  | 'stayed_up_late'
  // 饮食指标
  | 'meal_breakfast'
  | 'meal_lunch'
  | 'meal_dinner'
  | 'meal_snack'
  // 体检指标
  | 'lab_uric_acid'
  | 'lab_alt'
  | 'lab_ast'
  | 'lab_ggt'
  | 'lab_total_cholesterol'
  | 'lab_ldl'
  | 'lab_hdl'
  | 'lab_triglycerides'
  | 'lab_apob'
  | 'lab_fasting_glucose'
  | 'lab_hba1c'
  | 'lab_creatinine'
  | 'lab_h_pylori'
  | 'lab_custom';

export type WorkMode = 'wfh' | 'office' | 'rest' | 'travel';

export type RecordSource =
  | 'manual'
  | 'quick_action'
  | 'voice_rule'
  | 'voice_llm'
  | 'text_rule'
  | 'text_llm'
  | 'image_ocr'
  | 'import_csv'
  | 'import_json'
  | 'shortcut';

export type EntryMode = 'point' | 'incremental' | 'cumulative' | 'flag';

export interface BloodPressureValue {
  systolic: number;
  diastolic: number;
}

export interface SleepValue {
  durationMinutes: number;
  bedTime?: string; // HH:mm
  wakeTime?: string; // HH:mm
  sleepKind: 'in_bed' | 'actual_sleep';
  crossMidnight?: boolean;
}

export interface WorkoutValue {
  activityName: string;
  durationMinutes: number;
  calories?: number;
  intensity?: 'light' | 'moderate' | 'vigorous';
}

export interface MealValue {
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  items: string[];
  rawText?: string;
  estimatedCalories?: number;
  proteinG?: number;
  fatG?: number;
  carbsG?: number;
  isEstimated: true;
  portionIncomplete?: boolean;
}

export interface LabValue {
  indicatorName: string;
  numericValue?: number;
  textValue?: string; // e.g. 阴性 / 阳性
  unit: string;
  hospital?: string;
  referenceRange?: string;
  refMin?: number;
  refMax?: number;
  reviewDate?: string;
  measurementSource?: string;
  status?: 'normal' | 'above_range' | 'below_range' | 'unknown';
}

export type HealthValue =
  | number
  | string
  | boolean
  | BloodPressureValue
  | SleepValue
  | WorkoutValue
  | MealValue
  | LabValue;

export interface HealthRecord {
  recordId: string;
  ownerId: string;
  metricType: MetricType;
  category: MetricCategory;
  value: HealthValue;
  unit: string;
  displayValue?: string;
  occurredAt: string;
  localDate: string;
  timezone: string;
  source: RecordSource;
  confidence: number;
  idempotencyKey: string;
  entryMode: EntryMode;
  meta?: {
    note?: string;
    measurementSource?: string;
    rawUtterance?: string;
    replacesRecordId?: string;
    previousValue?: HealthValue;
    imageFingerprint?: string;
    lowConfidenceReason?: string;
    [key: string]: unknown;
  };
  deleted?: boolean;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface UserGoals {
  targetWeightKg: number;
  stageWeightTargetKg: number;
  dailySteps: number;
  dailyActiveEnergyKcal: number;
  dailyExerciseMinutes: number;
  dailyWaterMl: number;
  weeklyWorkouts: number;
  weeklyCardioMinutes: number;
  dailySleepMinutes: number;
  reviewReminderDays: number;
}

export type SharePermissionKey =
  | 'goals'
  | 'steps'
  | 'exercise'
  | 'sleep'
  | 'weight'
  | 'diet'
  | 'labs';

export type SharePermissions = Record<SharePermissionKey, boolean>;

export interface UserProfile {
  userId: string;
  nickname: string;
  avatarEmoji: string;
  avatarBg: string;
  roleLabel: string;
  heightCm: number;
  timezone: string;
  workScheduleNote?: string;
  aiEnabled: boolean;
  aiMonthlyQuota: number;
  aiUsedThisMonth: number;
  sharePermissions: SharePermissions;
  goals: UserGoals;
  dataVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface FamilyChallenge {
  challengeId: string;
  title: string;
  description: string;
  metric: 'after_dinner_walk' | 'weekly_workouts' | 'outdoor_count' | 'steps_days';
  targetValue: number;
  progressSelf: number;
  progressPartner: number;
  unit: string;
  periodLabel: string;
}

export interface FamilySpace {
  familyId: string;
  name: string;
  memberIds: string[];
  createdAt: string;
  challenges: FamilyChallenge[];
}

export interface FamilyInvite {
  code: string;
  creatorId: string;
  familyId: string;
  createdAt: string;
  expiresAt: string;
  used: boolean;
  usedBy?: string;
}

export interface EncouragementMessage {
  id: string;
  familyId: string;
  fromUserId: string;
  toUserId: string;
  text: string;
  emoji: string;
  createdAt: string;
}

export interface ReminderItem {
  id: string;
  ownerId: string;
  title: string;
  dueDate: string;
  type: 'lab_review' | 'habit' | 'weekly_report';
  channel: 'in_app_todo' | 'subscribe_message';
  authorized: boolean;
  completed: boolean;
  note?: string;
}

export type ParseIntentType = 'create' | 'modify_last' | 'unauthorized_partner_edit' | 'unknown';

export interface ParsedFieldCandidate {
  candidateId: string;
  intent: ParseIntentType;
  metricType: MetricType;
  category: MetricCategory;
  label: string;
  value: HealthValue;
  unit: string;
  displayValue: string;
  localDate: string;
  entryMode: EntryMode;
  confidence: number;
  needsConfirmation: boolean;
  lowConfidenceReason?: string;
  ambiguityQuestion?: string;
  ambiguityUnitOptions?: string[];
  source: RecordSource;
  measurementSource?: string;
  diff?: {
    targetRecordId: string;
    beforeDisplay: string;
    afterDisplay: string;
  };
}

export interface ParseHealthResult {
  rawText: string;
  intent: ParseIntentType;
  engine: 'rule' | 'llm' | 'rule_fallback';
  timezone: string;
  candidates: ParsedFieldCandidate[];
  warnings: string[];
  ambiguityPrompts: string[];
  unauthorizedBlocked: boolean;
  aiQuotaExceeded?: boolean;
  aiFallbackReason?: string;
}

export type ImageScreenshotType =
  | 'apple_fitness'
  | 'apple_health'
  | 'apple_watch_workout'
  | 'weight_scale'
  | 'food_photo'
  | 'lab_report'
  | 'gym_log';

export interface RawImageMetricBlock {
  label: string;
  rawText: string;
  value: number | string;
  unit?: string;
  contextHint?: 'today' | '7d_avg' | 'year_avg' | 'goal' | 'total_energy' | 'active_energy' | 'single_workout' | 'daily_total' | 'unknown';
  metricTypeHint?: MetricType;
}

export interface ImageValidationResult {
  imageType: ImageScreenshotType;
  fingerprint: string;
  isDuplicate: boolean;
  localDate: string;
  acceptedCandidates: ParsedFieldCandidate[];
  ignoredBlocks: Array<{
    label: string;
    rawText: string;
    reason: string;
  }>;
  warnings: string[];
}

export interface DailySummary {
  localDate: string;
  weightKg: number | null;
  weightPrevDiffKg: number | null;
  weight7DayAvgKg: number | null;
  weightToStageGoalKg: number | null;
  bmi: number | null;
  waistCm: number | null;
  steps: number | null;
  activeEnergyKcal: number | null;
  exerciseMinutes: number | null;
  waterMl: number | null;
  sleepMinutes: number | null;
  sleepKind: 'in_bed' | 'actual_sleep' | null;
  sleepBedTime?: string;
  sleepWakeTime?: string;
  restingHr: number | null;
  workMode: WorkMode | null;
  deviceWorn: boolean; // false only when explicitly flagged as not worn
  rings: {
    activityRatio: number | null;
    exerciseRatio: number | null;
    waterRatio: number | null;
  };
  records: HealthRecord[];
  suggestions: string[];
}

export interface TrendDataPoint {
  localDate: string;
  value: number | null;
  ma7?: number | null;
  excludedNotWorn?: boolean;
}

export interface TrendSeriesResult {
  metricType: MetricType;
  label: string;
  unit: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  validSamples: number;
  excludedNotWornDays: number;
  coverageRate: number; // 0..1
  average: number | null;
  min: number | null;
  max: number | null;
  changeFromFirstToLast: number | null;
  points: TrendDataPoint[];
}

export interface WorkModeGroupStats {
  mode: WorkMode;
  label: string;
  days: number;
  avgSteps: number | null;
  stepsSamples: number;
  avgActiveEnergy: number | null;
  energySamples: number;
  avgSleepMinutes: number | null;
  sleepSamples: number;
  avgExerciseMinutes: number | null;
  exerciseSamples: number;
  avgWaterMl: number | null;
  waterSamples: number;
  excludedNotWornDays: number;
}

export interface WorkModeComparisonResult {
  startDate: string;
  endDate: string;
  groups: WorkModeGroupStats[];
  stepsDiffWfhVsOffice: number | null;
  insightText: string;
  nonCausalNotice: string;
}

export interface WeeklyReport {
  weekStart: string;
  weekEnd: string;
  avgWeightKg: number | null;
  prevWeekAvgWeightKg: number | null;
  weightDeltaKg: number | null;
  weightSamples: number;
  strengthWorkouts: number;
  cardioWorkouts: number;
  totalExerciseMinutes: number;
  avgSteps: number | null;
  avgSleepMinutes: number | null;
  wfhVsOfficeStepDiff: number | null;
  insufficientData: boolean;
  summaryText: string;
  gentleSuggestion: string;
  highlights: string[];
}

export interface PartnerSnapshot {
  userId: string;
  nickname: string;
  avatarEmoji: string;
  avatarBg: string;
  sharedKeys: SharePermissionKey[];
  goalCompletionRate: number | null;
  steps: number | null;
  exerciseMinutes: number | null;
  sleepMinutes: number | null;
  weightKg: number | null;
  meals: string[] | null;
  latestLabs: Array<{ name: string; display: string; status: string }> | null;
  workModeLabel: string | null;
  completedTasksToday: string[];
}

export interface ExportBundle {
  schemaVersion: string;
  exportedAt: string;
  timezone: string;
  user: Pick<UserProfile, 'nickname' | 'heightCm' | 'timezone' | 'goals' | 'sharePermissions'>;
  records: HealthRecord[];
  reminders: ReminderItem[];
}
