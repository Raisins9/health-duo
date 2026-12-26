import { apiClient } from '../../services/apiClient';
import { DEFAULT_TIMEZONE, addDaysToLocalDate, formatLocalDate } from '../../shared/utils/time';
import type { MetricType, TrendSeriesResult, WeeklyReport, WorkModeComparisonResult } from '../../shared/schema/types';

Page({
  data: {
    days: 30,
    metric: 'weight' as MetricType,
    configError: '',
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
  async loadData() {
    if (!apiClient.isCloudConfigured() && !apiClient.isDevMockActive()) {
      this.setData({
        configError: '尚未配置云开发环境 ID（CLOUD_ENV_ID），请完成 CloudBase 配置后查看趋势分析。',
        series: null,
        workMode: null,
        weeklyReport: null,
      });
      return;
    }

    this.setData({ configError: '' });
    try {
      const user = await apiClient.ensureAuth();
      const end = formatLocalDate(new Date(), user.timezone || DEFAULT_TIMEZONE);
      const start = addDaysToLocalDate(end, -(this.data.days - 1));
      const [series, workMode, weeklyReport] = await Promise.all([
        apiClient.getTrend(this.data.metric, start, end),
        apiClient.getWorkModeComparison(start, end),
        apiClient.getWeeklyReport(end),
      ]);
      this.setData({
        series,
        workMode,
        weeklyReport,
        coveragePct: Math.round(series.coverageRate * 100),
      });
    } catch (err: any) {
      this.setData({ configError: err?.message ?? '加载趋势数据失败' });
    }
  },
  onRangeChange(e: WechatMiniprogram.TouchEvent) {
    this.setData({ days: Number(e.currentTarget.dataset.days) }, () => this.loadData());
  },
  onMetricChange(e: WechatMiniprogram.TouchEvent) {
    this.setData({ metric: e.currentTarget.dataset.metric as MetricType }, () => this.loadData());
  },
});
