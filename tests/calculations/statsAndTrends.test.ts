import { describe, expect, it } from 'vitest';
import { calculate7DayAverageWeight, calculateBmi } from '@shared/calculations/bodyMetrics';
import { MockBackendEngine } from '@shared/mock/mockBackendEngine';
import { DEMO_USER_LIN_ID, DEMO_USER_SU_ID } from '@shared/mock/seed90Days';
import { addDaysToLocalDate } from '@shared/utils/time';

describe('Health statistics, BMI, 7d average, missing values, and work mode comparison', () => {
  it('calculates BMI correctly', () => {
    expect(calculateBmi(95.6, 178)).toBe(30.2);
    expect(calculateBmi(null, 178)).toBeNull();
  });

  it('never treats missing values as zero in daily summary or 7-day moving average', () => {
    const engine = new MockBackendEngine({ anchorDate: new Date('2026-12-23T04:00:00Z') });
    // Su Qing intentionally has no weight record today
    const suToday = engine.getDailySummary(DEMO_USER_SU_ID);
    expect(suToday.weightKg).toBeNull();
    expect(suToday.weightToStageGoalKg).toBeNull();

    const avg7 = calculate7DayAverageWeight(engine.getUserRecords(DEMO_USER_SU_ID), engine.getTodayDate());
    expect(avg7.avgKg).not.toBeNull();
    expect(avg7.avgKg!).toBeGreaterThan(50);
  });

  it('excludes unworn watch days from steps trend average and computes WFH vs Office comparison', () => {
    const engine = new MockBackendEngine({ anchorDate: new Date('2026-12-23T04:00:00Z') });
    const end = engine.getTodayDate();
    const start = addDaysToLocalDate(end, -89);

    const stepsTrend = engine.getTrendSeries(DEMO_USER_LIN_ID, 'steps', start, end);
    expect(stepsTrend.excludedNotWornDays).toBe(4);
    expect(stepsTrend.points.some((p) => p.excludedNotWorn && p.value === null)).toBe(true);

    const comp = engine.getWorkModeComparison(DEMO_USER_LIN_ID, 90);
    expect(comp.stepsDiffWfhVsOffice).not.toBeNull();
    expect(comp.stepsDiffWfhVsOffice!).toBeLessThan(0); // WFH lower steps than office
    expect(comp.nonCausalNotice).toContain('相关性');

    const report = engine.getWeeklyReport(DEMO_USER_LIN_ID);
    expect(report.insufficientData).toBe(false);
    expect(report.summaryText.length).toBeGreaterThan(10);
  });
});
