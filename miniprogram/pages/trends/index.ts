import { apiClient } from '../../services/apiClient';
import { addDaysToLocalDate } from '../../shared/utils/time';
import type { MetricType, TrendSeriesResult, WeeklyReport, WorkModeComparisonResult } from '../../shared/schema/types';

Page({
  data: {
    days: 30,
    metric: 'weight' as MetricType,
    series: null as TrendSeriesResult | null,
    workMode: null as WorkModeComparisonResult | null,
    weeklyReport: null as WeeklyReport | null,
    coveragePct: 0,
  },
  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 });
    }
    this.loadData();
  },
  loadData() {
    const engine = apiClient.getEngine();
    const user = engine.getCurrentUser();
    const end = engine.getTodayDate();
    const start = addDaysToLocalDate(end, -(this.data.days - 1));
    const series = engine.getTrendSeries(user.userId, this.data.metric, start, end);
    const workMode = engine.getWorkModeComparison(user.userId, this.data.days);
    const weeklyReport = engine.getWeeklyReport(user.userId, end);
    this.setData({
      series,
      workMode,
      weeklyReport,
      coveragePct: Math.round(series.coverageRate * 100),
    });
  },
  onRangeChange(e: WechatMiniprogram.TouchEvent) {
    this.setData({ days: Number(e.currentTarget.dataset.days) }, () => this.loadData());
  },
  onMetricChange(e: WechatMiniprogram.TouchEvent) {
    this.setData({ metric: e.currentTarget.dataset.metric as MetricType }, () => this.loadData());
  },
});
