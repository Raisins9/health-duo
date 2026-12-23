import { computeTrendSeries } from './trendAnalytics';
import { computeWorkModeComparison } from './workModeComparison';
import { roundTo } from '../parser/unitConverter';
import type { HealthRecord, WeeklyReport } from '../schema/types';
import { addDaysToLocalDate } from '../utils/time';

export function generateWeeklyReport(params: {
  records: HealthRecord[];
  endLocalDate: string;
}): WeeklyReport {
  const weekEnd = params.endLocalDate;
  const weekStart = addDaysToLocalDate(weekEnd, -6);
  const prevEnd = addDaysToLocalDate(weekStart, -1);
  const prevStart = addDaysToLocalDate(prevEnd, -6);

  const curWeight = computeTrendSeries({
    records: params.records,
    metricType: 'weight',
    startDate: weekStart,
    endDate: weekEnd,
  });
  const prevWeight = computeTrendSeries({
    records: params.records,
    metricType: 'weight',
    startDate: prevStart,
    endDate: prevEnd,
  });
  const curSteps = computeTrendSeries({
    records: params.records,
    metricType: 'steps',
    startDate: weekStart,
    endDate: weekEnd,
  });
  const curSleep = computeTrendSeries({
    records: params.records,
    metricType: 'sleep',
    startDate: weekStart,
    endDate: weekEnd,
  });
  const curEx = computeTrendSeries({
    records: params.records,
    metricType: 'exercise_minutes',
    startDate: weekStart,
    endDate: weekEnd,
  });

  const weekRecords = params.records.filter(
    (r) => !r.deleted && r.localDate >= weekStart && r.localDate <= weekEnd,
  );
  const strengthWorkouts = weekRecords.filter((r) => r.metricType === 'strength_training').length;
  const cardioWorkouts = weekRecords.filter((r) => r.metricType === 'cardio_training').length;
  const totalExerciseMinutes = curEx.points.reduce((sum, p) => sum + (p.value ?? 0), 0);

  // Use 28-day window for stable WFH vs Office comparison insight inside weekly summary
  const modeComp = computeWorkModeComparison({
    records: params.records,
    startDate: addDaysToLocalDate(weekEnd, -27),
    endDate: weekEnd,
  });

  const weightDeltaKg =
    curWeight.average !== null && prevWeight.average !== null
      ? roundTo(curWeight.average - prevWeight.average, 2)
      : null;

  const insufficientData =
    curWeight.validSamples < 2 && curSteps.validSamples < 2 && curSleep.validSamples < 2;

  const highlights: string[] = [];
  if (curWeight.average !== null) {
    let line = `本周平均体重 ${curWeight.average}kg（${curWeight.validSamples}/7 天有效样本）`;
    if (weightDeltaKg !== null) {
      if (weightDeltaKg < 0) line += `，较上周下降 ${Math.abs(weightDeltaKg)}kg`;
      else if (weightDeltaKg > 0) line += `，较上周上升 ${weightDeltaKg}kg（正常波动范围内）`;
      else line += `，与上周基本持平`;
    }
    highlights.push(line + '。');
  } else {
    highlights.push('本周暂无体重记录，数据不足，不进行变化推算。');
  }

  if (strengthWorkouts > 0 || cardioWorkouts > 0) {
    const parts: string[] = [];
    if (strengthWorkouts > 0) parts.push(`${strengthWorkouts} 次力量训练`);
    if (cardioWorkouts > 0) parts.push(`${cardioWorkouts} 次有氧训练`);
    highlights.push(`本周共完成 ${parts.join('、')}，累计锻炼约 ${Math.round(totalExerciseMinutes)} 分钟。`);
  } else if (totalExerciseMinutes > 0) {
    highlights.push(`本周累计记录锻炼 ${Math.round(totalExerciseMinutes)} 分钟。`);
  }

  if (modeComp.stepsDiffWfhVsOffice !== null && modeComp.stepsDiffWfhVsOffice < -500) {
    highlights.push(
      `近 28 天居家办公日平均比办公室日少走 ${Math.abs(modeComp.stepsDiffWfhVsOffice).toLocaleString()} 步。`,
    );
  }

  let summaryText = '';
  let gentleSuggestion = '';

  if (insufficientData) {
    summaryText = '本周记录样本偏少，暂不足以生成完整周度趋势对比。';
    gentleSuggestion = '下周每天顺手记录体重、步数或喝水任意 1 项，周末就能看到更清晰的温和趋势。';
  } else {
    summaryText = highlights.join('');
    if (modeComp.stepsDiffWfhVsOffice !== null && modeComp.stepsDiffWfhVsOffice < -1000) {
      gentleSuggestion = '下周建议在居家办公日的午饭后增加 15 分钟轻快步行，也可以邀伴侣晚上一起散散步。';
    } else if (curSleep.average !== null && curSleep.average < 420) {
      gentleSuggestion = '本周平均睡眠偏短，下周试着把睡前放下手机的时间提前 20 分钟。';
    } else {
      gentleSuggestion = '保持当下的温和节奏就好，规律作息和持续记录本身就是很棒的积累。';
    }
  }

  return {
    weekStart,
    weekEnd,
    avgWeightKg: curWeight.average,
    prevWeekAvgWeightKg: prevWeight.average,
    weightDeltaKg,
    weightSamples: curWeight.validSamples,
    strengthWorkouts,
    cardioWorkouts,
    totalExerciseMinutes: Math.round(totalExerciseMinutes),
    avgSteps: curSteps.average,
    avgSleepMinutes: curSleep.average,
    wfhVsOfficeStepDiff: modeComp.stepsDiffWfhVsOffice,
    insufficientData,
    summaryText,
    gentleSuggestion,
    highlights,
  };
}
