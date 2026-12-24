import { computeDailyExerciseMinutes, computeDailyWaterMl } from './dailySummary';
import { groupRecordsByDate } from './trendAnalytics';
import type {
  AchievementBadge,
  AchievementSummary,
  HealthRecord,
  UserGoals,
} from '../schema/types';
import { diffDaysBetweenLocalDates } from '../utils/time';

const WORKOUT_METRICS = new Set(['strength_training', 'cardio_training', 'outdoor_activity']);

function computeLongestStreak(sortedDates: string[]): number {
  if (sortedDates.length === 0) return 0;
  let best = 1;
  let current = 1;
  for (let i = 1; i < sortedDates.length; i++) {
    const diff = diffDaysBetweenLocalDates(sortedDates[i - 1], sortedDates[i]);
    if (diff === 1) {
      current += 1;
      if (current > best) best = current;
    } else if (diff > 1) {
      current = 1;
    }
  }
  return best;
}

function getActiveWorkoutDates(records: HealthRecord[]): Set<string> {
  const byDate = groupRecordsByDate(records);
  const dates = new Set<string>();
  for (const [date, dayRecs] of byDate.entries()) {
    const mins = computeDailyExerciseMinutes(dayRecs);
    if ((mins !== null && mins > 0) || dayRecs.some((r) => WORKOUT_METRICS.has(r.metricType))) {
      dates.add(date);
    }
  }
  return dates;
}

/**
 * Compute gentle, zero-ranking personal & couple achievements strictly from existing records.
 */
export function computeAchievements(params: {
  records: HealthRecord[];
  goals: UserGoals;
  hasPartner?: boolean;
  partnerRecords?: HealthRecord[];
  partnerSharesActivity?: boolean;
}): AchievementSummary {
  const activeRecords = params.records.filter((r) => !r.deleted);
  const byDate = groupRecordsByDate(activeRecords);
  const sortedDates = [...byDate.keys()].sort();

  const totalRecords = activeRecords.length;
  const longestStreak = computeLongestStreak(sortedDates);

  // Count distinct workout sessions (fallback to days with exercise_minutes if no explicit workout sessions on that day)
  let totalWorkouts = 0;
  for (const dayRecs of byDate.values()) {
    const explicitSessions = dayRecs.filter((r) => WORKOUT_METRICS.has(r.metricType)).length;
    if (explicitSessions > 0) {
      totalWorkouts += explicitSessions;
    } else {
      const mins = computeDailyExerciseMinutes(dayRecs);
      if (mins !== null && mins > 0) totalWorkouts += 1;
    }
  }

  let waterGoalDays = 0;
  let sleepRecordedDays = 0;
  for (const dayRecs of byDate.values()) {
    const waterMl = computeDailyWaterMl(dayRecs);
    if (waterMl !== null && params.goals.dailyWaterMl > 0 && waterMl >= params.goals.dailyWaterMl) {
      waterGoalDays += 1;
    }
    if (dayRecs.some((r) => r.metricType === 'sleep')) {
      sleepRecordedDays += 1;
    }
  }

  const personal: AchievementBadge[] = [
    {
      id: 'first_record',
      scope: 'personal',
      icon: '🌱',
      title: '初见好习惯',
      description: '完成你的第 1 条日常健康记录',
      current: Math.min(1, totalRecords),
      target: 1,
      unit: '条',
      unlocked: totalRecords >= 1,
    },
    {
      id: 'streak_7_days',
      scope: 'personal',
      icon: '🔥',
      title: '连续记录 7 天',
      description: '连续 7 个自然日有任意健康记录',
      current: Math.min(7, longestStreak),
      target: 7,
      unit: '天',
      unlocked: longestStreak >= 7,
    },
    {
      id: 'workouts_10',
      scope: 'personal',
      icon: '🏃',
      title: '累计运动 10 次',
      description: '累计记录 10 次力量、有氧或户外运动',
      current: Math.min(10, totalWorkouts),
      target: 10,
      unit: '次',
      unlocked: totalWorkouts >= 10,
    },
    {
      id: 'water_goal_7_days',
      scope: 'personal',
      icon: '💧',
      title: '饮水达标 7 天',
      description: `累计 7 天饮水量达到个人目标（${params.goals.dailyWaterMl}ml）`,
      current: Math.min(7, waterGoalDays),
      target: 7,
      unit: '天',
      unlocked: waterGoalDays >= 7,
    },
    {
      id: 'sleep_7_days',
      scope: 'personal',
      icon: '🌙',
      title: '规律作息 7 天',
      description: '累计 7 天记录睡眠时长',
      current: Math.min(7, sleepRecordedDays),
      target: 7,
      unit: '天',
      unlocked: sleepRecordedDays >= 7,
    },
  ];

  // Couple badges (strictly cooperative, zero ranking, respects partner share permissions)
  let sharedWorkoutDays = 0;
  let sharedActiveDays = 0;
  const canComputeCouple = Boolean(params.hasPartner && params.partnerSharesActivity && params.partnerRecords);

  if (canComputeCouple && params.partnerRecords) {
    const selfWorkoutDates = getActiveWorkoutDates(activeRecords);
    const partnerWorkoutDates = getActiveWorkoutDates(params.partnerRecords);
    for (const d of selfWorkoutDates) {
      if (partnerWorkoutDates.has(d)) sharedWorkoutDays += 1;
    }

    const partnerDateSet = new Set(groupRecordsByDate(params.partnerRecords).keys());
    for (const d of sortedDates) {
      if (partnerDateSet.has(d)) sharedActiveDays += 1;
    }
  }

  const coupleHint = !params.hasPartner
    ? '绑定伴侣后即可一起点亮'
    : !params.partnerSharesActivity
      ? '伴侣开启「目标完成」或「运动时长」共享后自动统计'
      : undefined;

  const couple: AchievementBadge[] = [
    {
      id: 'couple_same_day_workout',
      scope: 'couple',
      icon: '🤝',
      title: '双人共同运动',
      description: '同一天夫妻双方各自都有运动记录，累计 3 天',
      current: Math.min(3, sharedWorkoutDays),
      target: 3,
      unit: '天',
      unlocked: sharedWorkoutDays >= 3,
      hint: coupleHint,
    },
    {
      id: 'couple_active_7_days',
      scope: 'couple',
      icon: '💚',
      title: '彼此陪伴 7 天',
      description: '同一天双方都有健康记录，累计陪伴 7 天',
      current: Math.min(7, sharedActiveDays),
      target: 7,
      unit: '天',
      unlocked: sharedActiveDays >= 7,
      hint: coupleHint,
    },
  ];

  const all = [...personal, ...couple];
  return {
    unlockedCount: all.filter((b) => b.unlocked).length,
    totalCount: all.length,
    personal,
    couple,
    noRankingNotice: '成就徽章仅记录个人坚持与夫妻陪伴，不做排名或体重比较。',
  };
}
