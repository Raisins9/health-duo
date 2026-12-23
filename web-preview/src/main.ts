import {
  DEMO_USER_LIN_ID,
  DEMO_USER_SU_ID,
  LAB_METRIC_TYPES,
  METRIC_META_MAP,
  MockBackendEngine,
  SHARE_PERMISSION_LABELS,
  WORK_MODE_LABELS,
  addDaysToLocalDate,
  evaluateLabStatus,
  extractHealthInputHybrid,
  formatChineseDateHeader,
  formatMinutesAsHourMin,
  getGreetingByHour,
  getLocalHour,
  validateImageExtraction,
  type ImageScreenshotType,
  type ImageValidationResult,
  type LabValue,
  type MetricType,
  type ParseHealthResult,
  type ParsedFieldCandidate,
  type RawImageMetricBlock,
  type SharePermissionKey,
  type WorkMode,
} from '@shared/index';
import { drawActivityRings } from './canvas/ringsCanvas';
import { drawTrendChart } from './canvas/chartCanvas';

type TabKey = 'today' | 'trends' | 'family' | 'profile';

const engine = new MockBackendEngine();

interface AppState {
  activeTab: TabKey;
  theme: 'light' | 'dark';
  voiceOpen: boolean;
  voiceText: string;
  voiceRecording: boolean;
  voiceCancelReady: boolean;
  voiceDurationSec: number;
  voiceStatusTip: string;
  parseResult: ParseHealthResult | null;
  imageOpen: boolean;
  imageType: ImageScreenshotType;
  imageValidation: ImageValidationResult | null;
  labModalOpen: boolean;
  trendDays: number;
  trendMetric: MetricType;
  trendHoverIdx: number | null;
  customStart: string;
  customEnd: string;
  inviteCode: string;
  inviteInput: string;
  toast: { message: string; canUndo?: boolean } | null;
  confirmDeleteStep: number;
  manualBackfillOpen: boolean;
  privacyModalOpen: boolean;
}

const todayInit = engine.getTodayDate();
const state: AppState = {
  activeTab: 'today',
  theme: 'light',
  voiceOpen: false,
  voiceText: '',
  voiceRecording: false,
  voiceCancelReady: false,
  voiceDurationSec: 0,
  voiceStatusTip: '按住说话 · 松开结束 · 上滑取消，或点下方示例快速体验',
  parseResult: null,
  imageOpen: false,
  imageType: 'apple_fitness',
  imageValidation: null,
  labModalOpen: false,
  trendDays: 30,
  trendMetric: 'weight',
  trendHoverIdx: null,
  customStart: addDaysToLocalDate(todayInit, -29),
  customEnd: todayInit,
  inviteCode: '',
  inviteInput: '',
  toast: null,
  confirmDeleteStep: 0,
  manualBackfillOpen: false,
  privacyModalOpen: false,
};

let voiceTimer: number | null = null;
let toastTimer: number | null = null;
let touchStartY = 0;

function esc(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(message: string, canUndo = false): void {
  state.toast = { message, canUndo };
  if (toastTimer) window.clearTimeout(toastTimer);
  render();
  toastTimer = window.setTimeout(() => {
    state.toast = null;
    render();
  }, 4200);
}

const VOICE_EXAMPLES = [
  '今天体重九十六点三公斤',
  '今天走了八千三百步，喝水两升',
  '今天练背四十五分钟，椭圆机二十分钟',
  '昨晚十二点半睡的，早上八点起床',
  '今天早饭两个鸡蛋，一杯牛奶，中午吃了猪脚饭，晚饭麦当劳板烧鸡腿堡',
  '刚刚又喝了500毫升水',
  '体重刚刚说错了，是95.8',
  '昨天体重是192斤',
  '今天没戴手表',
  '血压一百二十八，七十八',
  '今天尿酸五百五十一',
  '帮老婆把体重改成55公斤',
];

const IMAGE_PRESETS: Record<ImageScreenshotType, { label: string; desc: string; blocks: RawImageMetricBlock[] }> = {
  apple_fitness: {
    label: 'Apple Fitness',
    desc: '含步数、实际/目标热量拆分、全天总消耗与全年平均拦截',
    blocks: [
      { label: '今日步数', rawText: '8,420 步', value: 8420, unit: '步', contextHint: 'today', metricTypeHint: 'steps' },
      { label: '活动热量', rawText: '420/600 千卡', value: '420/600', unit: 'kcal', contextHint: 'active_energy', metricTypeHint: 'active_energy' },
      { label: '锻炼时长', rawText: '38/35 分钟', value: '38/35', unit: '分钟', contextHint: 'today', metricTypeHint: 'exercise_minutes' },
      { label: '站立小时', rawText: '10/12 小时', value: '10/12', unit: '小时', contextHint: 'today', metricTypeHint: 'stand_hours' },
      { label: '全天总消耗', rawText: '2,380 千卡', value: 2350, unit: 'kcal', contextHint: 'total_energy' },
      { label: '全年平均步数', rawText: '6,812 步', value: 6812, unit: '步', contextHint: 'year_avg', metricTypeHint: 'steps' },
      { label: '7日平均动态热量', rawText: '360 千卡', value: 360, unit: 'kcal', contextHint: '7d_avg', metricTypeHint: 'active_energy' },
    ],
  },
  apple_health: {
    label: 'Apple Health',
    desc: '含静息心率与步数，自动忽略周均',
    blocks: [
      { label: '静息心率', rawText: '65 次/分', value: 65, unit: 'bpm', contextHint: 'today', metricTypeHint: 'resting_hr' },
      { label: '步行距离', rawText: '5.8 公里', value: 5.8, unit: 'km', contextHint: 'today', metricTypeHint: 'distance' },
      { label: '过去一年日均步数', rawText: '6,400 步', value: 6400, unit: '步', contextHint: 'year_avg', metricTypeHint: 'steps' },
    ],
  },
  apple_watch_workout: {
    label: 'Watch 运动总结',
    desc: '单次运动记录（不覆盖全天累计）',
    blocks: [
      { label: '户外步行', rawText: '32 分钟', value: 32, unit: '分钟', contextHint: 'single_workout', metricTypeHint: 'outdoor_activity' },
      { label: '动态热量', rawText: '186 千卡', value: 186, unit: 'kcal', contextHint: 'active_energy', metricTypeHint: 'active_energy' },
    ],
  },
  weight_scale: {
    label: '体重秤截图',
    desc: '提取体重与体脂率',
    blocks: [
      { label: '体重', rawText: '95.4 kg', value: 95.4, unit: 'kg', contextHint: 'today', metricTypeHint: 'weight' },
      { label: '体脂率', rawText: '28.6 %', value: 28.6, unit: '%', contextHint: 'today', metricTypeHint: 'body_fat' },
    ],
  },
  food_photo: {
    label: '食物照片',
    desc: '示例：轻食鸡胸肉沙拉',
    blocks: [
      { label: '目标热量', rawText: '目标 2000 kcal', value: 2000, unit: 'kcal', contextHint: 'goal' },
      { label: '动态热量', rawText: '约 390 kcal', value: 390, unit: 'kcal', contextHint: 'active_energy', metricTypeHint: 'active_energy' },
    ],
  },
  lab_report: {
    label: '体检报告截图',
    desc: '合成测试指标（尿酸、空腹血糖、甘油三酯）',
    blocks: [
      { label: '尿酸', rawText: '462 μmol/L', value: 462, unit: 'μmol/L', contextHint: 'today', metricTypeHint: 'lab_uric_acid' },
      { label: '空腹血糖', rawText: '5.2 mmol/L', value: 5.2, unit: 'mmol/L', contextHint: 'today', metricTypeHint: 'lab_fasting_glucose' },
      { label: '甘油三酯', rawText: '1.58 mmol/L', value: 1.58, unit: 'mmol/L', contextHint: 'today', metricTypeHint: 'lab_triglycerides' },
    ],
  },
  gym_log: {
    label: '健身记录截图',
    desc: '单次力量训练',
    blocks: [
      { label: '练背器械', rawText: '48 分钟', value: 48, unit: '分钟', contextHint: 'single_workout', metricTypeHint: 'strength_training' },
    ],
  },
};

function renderHeader(): string {
  const user = engine.getCurrentUser();
  const partner = engine.getPartnerSnapshot(user.userId);
  const today = engine.getTodayDate();
  const dateHeader = formatChineseDateHeader(today);
  const hour = getLocalHour(new Date(), user.timezone);
  const titleMap: Record<TabKey, string> = {
    today: getGreetingByHour(hour, user.nickname),
    trends: '长期趋势',
    family: '我们的空间',
    profile: '目标与隐私',
  };
  const subMap: Record<TabKey, string> = {
    today: dateHeader,
    trends: '克制记录 · 看见变化',
    family: '伴侣只读授权 · 无体重排名',
    profile: `${user.nickname} · ${user.timezone}`,
  };

  return `
    <header class="top-header" id="top-header">
      <div class="top-status-row">
        <span class="date-caption">${esc(subMap[state.activeTab])}</span>
        <div class="wx-capsule" aria-label="微信小程序胶囊模拟">
          <span>•••</span>
          <span class="wx-capsule-sep"></span>
          <span>⊙</span>
        </div>
      </div>
      <div class="top-title-row">
        <h1 class="greeting-title">${esc(titleMap[state.activeTab])}</h1>
        <div class="avatar-stack">
          <button class="avatar-circle" id="btn-switch-user" style="background:${esc(user.avatarBg)}" title="点击切换林深/苏晴视角验证隐私隔离">
            ${esc(user.avatarEmoji)}
          </button>
          ${
            partner
              ? `<button class="avatar-circle partner" id="btn-partner-avatar" style="background:${esc(partner.avatarBg)}" title="查看伴侣授权共享状态">
                  ${esc(partner.avatarEmoji)}
                  <span class="share-dot"></span>
                </button>`
              : ''
          }
        </div>
      </div>
    </header>
  `;
}

function renderTodayPage(): string {
  const user = engine.getCurrentUser();
  const today = engine.getTodayDate();
  const summary = engine.getDailySummary(user.userId, today);
  const partner = engine.getPartnerSnapshot(user.userId);
  const undoEntry = engine.getLatestUndoEntry(user.userId);
  const offlineCount = engine.getOfflineQueueCount(user.userId);

  const wDiffText =
    summary.weightPrevDiffKg === null
      ? '未记录'
      : summary.weightPrevDiffKg === 0
        ? '持平'
        : `${summary.weightPrevDiffKg > 0 ? '+' : ''}${summary.weightPrevDiffKg} kg`;

  const stageText =
    summary.weightToStageGoalKg === null
      ? '未记录'
      : summary.weightToStageGoalKg <= 0
        ? '已达成'
        : `差 ${summary.weightToStageGoalKg} kg`;

  const sleepVal = summary.sleepMinutes !== null ? formatMinutesAsHourMin(summary.sleepMinutes) : '未记录';
  const sleepHint = summary.sleepMinutes !== null && summary.sleepKind === 'in_bed' ? '（卧床时长）' : '';
  const latestMode = summary.workMode;

  const weightRecLabel = (m: MetricType) => METRIC_META_MAP[m]?.label ?? m;

  return `
    ${
      engine.isOfflineMode()
        ? `<div class="banner-notice"><span>📡 当前模拟无网络状态，新记录将暂存离线队列（待同步 ${offlineCount} 条）</span><button class="btn-soft" id="btn-reconnect-sync">恢复同步</button></div>`
        : ''
    }
    <main class="main-content" id="page-today">
      <div class="status-strip">
        <span class="pill pill-primary">${latestMode ? WORK_MODE_LABELS[latestMode] : '今日状态未标记'}</span>
        ${!summary.deviceWorn ? `<span class="pill pill-accent">未佩戴手表（已排除均值）</span>` : ''}
        ${partner ? `<span class="pill">与${esc(partner.nickname)}共享 ${partner.sharedKeys.length}/7 项</span>` : `<span class="pill">未绑定伴侣 · 默认私密</span>`}
        ${undoEntry ? `<button class="pill pill-accent" id="btn-inline-undo">↶ 撤销：${esc(undoEntry.label)}</button>` : ''}
      </div>

      <!-- Weight Hero Card -->
      <section class="card" aria-label="今日体重摘要">
        <div class="weight-hero">
          <div>
            <div class="muted">今日体重</div>
            ${
              summary.weightKg !== null
                ? `<div class="hero-number">${summary.weightKg}<span class="hero-unit">kg</span></div>`
                : `<div class="hero-number missing">未记录</div>`
            }
          </div>
          <button class="btn-soft" id="btn-quick-weight">记体重</button>
        </div>
        <div class="weight-meta-grid">
          <div>
            <div class="meta-cell-label">较上次记录</div>
            <div class="meta-cell-val">${esc(wDiffText)}</div>
          </div>
          <div>
            <div class="meta-cell-label">7日平均</div>
            <div class="meta-cell-val">${summary.weight7DayAvgKg !== null ? `${summary.weight7DayAvgKg} kg` : '未记录'}</div>
          </div>
          <div>
            <div class="meta-cell-label">距阶段目标</div>
            <div class="meta-cell-val">${esc(stageText)}</div>
          </div>
        </div>
      </section>

      <!-- Three Activity Rings Card -->
      <section class="card" aria-label="三环进度与日常核心指标">
        <div class="rings-layout">
          <div class="rings-canvas-wrap">
            <canvas id="rings-canvas" aria-label="活动量、锻炼时间、饮水量三圆环"></canvas>
          </div>
          <div class="rings-legend">
            <div class="ring-metric-row">
              <span class="ring-metric-left"><span class="ring-dot" style="background:var(--color-primary)"></span>活动步数</span>
              <span class="ring-metric-val ${summary.steps === null ? 'missing' : ''}">${summary.steps !== null ? `${summary.steps.toLocaleString()} 步` : '未记录'}</span>
            </div>
            <div class="ring-metric-row">
              <span class="ring-metric-left"><span class="ring-dot" style="background:var(--color-accent)"></span>锻炼时间</span>
              <span class="ring-metric-val ${summary.exerciseMinutes === null ? 'missing' : ''}">${summary.exerciseMinutes !== null ? `${summary.exerciseMinutes} 分钟` : '未记录'}</span>
            </div>
            <div class="ring-metric-row">
              <span class="ring-metric-left"><span class="ring-dot" style="background:var(--color-secondary)"></span>饮水量</span>
              <span class="ring-metric-val ${summary.waterMl === null ? 'missing' : ''}">${summary.waterMl !== null ? `${summary.waterMl} ml` : '未记录'}</span>
            </div>
          </div>
        </div>
        <div class="secondary-metrics">
          <div class="sec-metric">
            <span class="muted">活动热量</span>
            <span class="sec-metric-val ${summary.activeEnergyKcal === null ? 'missing' : ''}">${summary.activeEnergyKcal !== null ? `${summary.activeEnergyKcal} kcal` : '未记录'}</span>
          </div>
          <div class="sec-metric">
            <span class="muted">昨晚睡眠</span>
            <span class="sec-metric-val ${summary.sleepMinutes === null ? 'missing' : ''}">${esc(sleepVal)}</span>
            ${sleepHint ? `<span class="muted" style="font-size:11px;white-space:nowrap;line-height:1.2;">${esc(sleepHint.replace(/[（）]/g, ''))}</span>` : ''}
          </div>
        </div>
      </section>

      <!-- Quick Actions -->
      <section aria-label="快捷记录">
        <div class="quick-actions">
          <button class="quick-btn" id="btn-water-250"><span class="quick-emoji">💧</span>喝水 +250</button>
          <button class="quick-btn" id="btn-water-500"><span class="quick-emoji">🫗</span>喝水 +500</button>
          <button class="quick-btn" id="btn-quick-workout"><span class="quick-emoji">🏃</span>记录运动</button>
          <button class="quick-btn" id="btn-quick-diet"><span class="quick-emoji">🥗</span>记录饮食</button>
          <button class="quick-btn" id="btn-quick-image"><span class="quick-emoji">🖼️</span>上传截图</button>
          <button class="quick-btn" id="btn-quick-backfill"><span class="quick-emoji">➕</span>快速补录</button>
          <button class="quick-btn" id="btn-quick-unworn"><span class="quick-emoji">⌚</span>没戴手表</button>
          <button class="quick-btn" id="btn-quick-lab"><span class="quick-emoji">🩺</span>录体检项</button>
        </div>
        <div class="mode-strip">
          <button class="mode-btn ${latestMode === 'wfh' ? 'active' : ''}" id="btn-mode-wfh">居家办公</button>
          <button class="mode-btn ${latestMode === 'office' ? 'active' : ''}" id="btn-mode-office">办公室</button>
          <button class="mode-btn ${latestMode === 'rest' ? 'active' : ''}" id="btn-mode-rest">休息日</button>
        </div>
      </section>

      <!-- 7-day Mini Trend Charts -->
      <section class="mini-charts-row">
        <div class="mini-chart-card">
          <div class="mini-chart-head">
            <span class="mini-chart-title">7日体重</span>
            <span class="muted">${summary.weight7DayAvgKg !== null ? `${summary.weight7DayAvgKg}kg` : '未记录'}</span>
          </div>
          <canvas class="mini-chart-canvas" id="mini-weight-chart"></canvas>
        </div>
        <div class="mini-chart-card">
          <div class="mini-chart-head">
            <span class="mini-chart-title">7日步数</span>
            <span class="muted">${summary.steps !== null ? `${summary.steps}` : '未记录'}</span>
          </div>
          <canvas class="mini-chart-canvas" id="mini-steps-chart"></canvas>
        </div>
      </section>

      <!-- Gentle Suggestions -->
      <section class="card">
        <div class="card-head">
          <h2 class="card-title">今日温和建议</h2>
          <span class="muted">不制造焦虑</span>
        </div>
        <div class="suggestion-list">
          ${summary.suggestions.map((tip) => `<div class="suggestion-item">${esc(tip)}</div>`).join('')}
        </div>
      </section>

      <!-- Today's Completed Timeline -->
      <section class="card">
        <div class="card-head">
          <h2 class="card-title">今日已完成记录（${summary.records.length}）</h2>
          <span class="muted">支持撤销与删除</span>
        </div>
        ${
          summary.records.length === 0
            ? `<div class="muted">今天还没有记录，点击底部中央麦克风即可 30 秒完成。</div>`
            : summary.records
                .map(
                  (r) => `
                <div class="record-row">
                  <div class="record-row-main">
                    <div class="record-label">${esc(weightRecLabel(r.metricType))} ${r.entryMode === 'incremental' ? '<span class="pill pill-secondary">增量</span>' : r.entryMode === 'cumulative' ? '<span class="pill">累计</span>' : ''}</div>
                    <div class="record-sub">${esc(r.source)} · 置信度 ${Math.round(r.confidence * 100)}%${r.version > 1 ? ` · v${r.version}` : ''}</div>
                  </div>
                  <div class="record-value-col">
                    <div class="record-val">${esc(r.displayValue ?? r.value)}</div>
                    <button class="record-del-btn" data-del-id="${esc(r.recordId)}">删除</button>
                  </div>
                </div>
              `,
                )
                .join('')
        }
      </section>
    </main>
  `;
}

function renderTrendsPage(): string {
  const user = engine.getCurrentUser();
  const end = state.trendDays === -1 ? state.customEnd : engine.getTodayDate();
  const start = state.trendDays === -1 ? state.customStart : addDaysToLocalDate(end, -(state.trendDays - 1));
  const series = engine.getTrendSeries(user.userId, state.trendMetric, start, end);
  const comp = engine.getWorkModeComparison(user.userId, state.trendDays > 0 ? state.trendDays : 90);
  const report = engine.getWeeklyReport(user.userId, engine.getTodayDate());
  const labs = engine.getLatestLabRecords(user.userId);

  const hoverPt = state.trendHoverIdx !== null ? series.points[state.trendHoverIdx] : null;
  const metricTabs: Array<[MetricType, string]> = [
    ['weight', '体重'],
    ['waist', '腰围'],
    ['steps', '步数'],
    ['active_energy', '动态热量'],
    ['exercise_minutes', '锻炼分钟'],
    ['sleep', '睡眠'],
    ['resting_hr', '静息心率'],
  ];

  return `
    <main class="main-content" id="page-trends">
      <div class="seg-bar" role="tablist">
        ${[
          [7, '7天'],
          [30, '30天'],
          [90, '90天'],
          [365, '一年'],
          [-1, '自定义'],
        ]
          .map(
            ([d, lbl]) =>
              `<button class="seg-btn ${state.trendDays === d ? 'active' : ''}" data-trend-days="${d}">${lbl}</button>`,
          )
          .join('')}
      </div>

      ${
        state.trendDays === -1
          ? `<div class="form-row">
              <label class="field-label">开始日期<input class="field-input" type="date" id="custom-start" value="${esc(state.customStart)}" /></label>
              <label class="field-label">结束日期<input class="field-input" type="date" id="custom-end" value="${esc(state.customEnd)}" /></label>
            </div>`
          : ''
      }

      <div class="metric-chip-scroll">
        ${metricTabs
          .map(
            ([m, lbl]) =>
              `<button class="chip-btn ${state.trendMetric === m ? 'active' : ''}" data-trend-metric="${m}">${lbl}</button>`,
          )
          .join('')}
      </div>

      <section class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title">${esc(series.label)}趋势</h2>
            <div class="muted">有效样本 ${series.validSamples}/${series.totalDays} 天 · 覆盖率 ${Math.round(series.coverageRate * 100)}%${series.excludedNotWornDays > 0 ? ` · 已排除 ${series.excludedNotWornDays} 天未戴手表` : ''}</div>
          </div>
          ${
            hoverPt
              ? `<span class="chart-tooltip">${esc(hoverPt.localDate.slice(5))}: ${hoverPt.value !== null ? `${hoverPt.value} ${esc(series.unit)}` : hoverPt.excludedNotWorn ? '未戴设备' : '未记录'}</span>`
              : `<span class="pill pill-primary">均值 ${series.average !== null ? `${series.average} ${esc(series.unit)}` : '未记录'}</span>`
          }
        </div>
        <canvas class="main-chart-canvas" id="main-trend-chart"></canvas>
        <div class="weight-meta-grid">
          <div>
            <div class="meta-cell-label">最小值</div>
            <div class="meta-cell-val">${series.min !== null ? `${series.min}` : '未记录'}</div>
          </div>
          <div>
            <div class="meta-cell-label">最大值</div>
            <div class="meta-cell-val">${series.max !== null ? `${series.max}` : '未记录'}</div>
          </div>
          <div>
            <div class="meta-cell-label">首末变化</div>
            <div class="meta-cell-val">${series.changeFromFirstToLast !== null ? `${series.changeFromFirstToLast > 0 ? '+' : ''}${series.changeFromFirstToLast}` : '未记录'}</div>
          </div>
        </div>
      </section>

      <!-- Work Mode Comparison -->
      <section class="card">
        <div class="card-head">
          <h2 class="card-title">居家办公 vs 办公室 vs 休息日</h2>
          <span class="pill">特色洞察</span>
        </div>
        <p style="font-size:13px; margin-bottom:6px;">${esc(comp.insightText)}</p>
        <div class="comp-table">
          <div class="comp-row head">
            <span>指标</span>
            <span style="text-align:right">居家办公</span>
            <span style="text-align:right">办公室</span>
            <span style="text-align:right">休息日</span>
          </div>
          <div class="comp-row">
            <span>平均步数</span>
            ${comp.groups
              .map(
                (g) =>
                  `<span class="comp-num">${g.avgSteps !== null ? g.avgSteps.toLocaleString() : '未记录'}<span class="comp-sub">${g.stepsSamples}天</span></span>`,
              )
              .join('')}
          </div>
          <div class="comp-row">
            <span>活动热量</span>
            ${comp.groups
              .map(
                (g) =>
                  `<span class="comp-num">${g.avgActiveEnergy !== null ? `${g.avgActiveEnergy}` : '未记录'}<span class="comp-sub">${g.energySamples}天</span></span>`,
              )
              .join('')}
          </div>
          <div class="comp-row">
            <span>锻炼分钟</span>
            ${comp.groups
              .map(
                (g) =>
                  `<span class="comp-num">${g.avgExerciseMinutes !== null ? `${g.avgExerciseMinutes}分` : '未记录'}<span class="comp-sub">${g.exerciseSamples}天</span></span>`,
              )
              .join('')}
          </div>
          <div class="comp-row">
            <span>平均睡眠</span>
            ${comp.groups
              .map(
                (g) =>
                  `<span class="comp-num">${g.avgSleepMinutes !== null ? `${(g.avgSleepMinutes / 60).toFixed(1)}h` : '未记录'}<span class="comp-sub">${g.sleepSamples}天</span></span>`,
              )
              .join('')}
          </div>
          <div class="comp-row">
            <span>饮水量</span>
            ${comp.groups
              .map(
                (g) =>
                  `<span class="comp-num">${g.avgWaterMl !== null ? `${g.avgWaterMl}` : '未记录'}<span class="comp-sub">${g.waterSamples}天</span></span>`,
              )
              .join('')}
          </div>
        </div>
        <div class="muted" style="margin-top:8px;">${esc(comp.nonCausalNotice)}</div>
      </section>

      <!-- Weekly Report -->
      <section class="card">
        <div class="card-head">
          <h2 class="card-title">每周健康总结</h2>
          <span class="muted">${esc(report.weekStart.slice(5))} ~ ${esc(report.weekEnd.slice(5))}</span>
        </div>
        <p style="font-size:13px; line-height:1.55;">${esc(report.summaryText)}</p>
        <div class="suggestion-item" style="margin-top:10px;">💡 ${esc(report.gentleSuggestion)}</div>
      </section>

      <!-- Annual Lab Checkup History -->
      <section class="card">
        <div class="card-head">
          <h2 class="card-title">年度体检指标对比</h2>
          <button class="btn-soft" id="btn-open-lab-modal">＋ 新增指标</button>
        </div>
        <div class="muted" style="margin-bottom:8px;">仅客观对比参考范围，不提供疾病诊断与药物处方。示例数据为程序合成。</div>
        ${
          labs.length === 0
            ? `<div class="muted">暂无体检记录</div>`
            : labs
                .map(({ latest, previous }) => {
                  const lv = latest.value as LabValue;
                  const pv = previous?.value as LabValue | undefined;
                  const statusBadge =
                    lv.status === 'above_range'
                      ? `<span class="pill pill-accent">高于参考范围</span>`
                      : lv.status === 'below_range'
                        ? `<span class="pill pill-accent">低于参考范围</span>`
                        : lv.status === 'normal'
                          ? `<span class="pill pill-primary">参考范围内</span>`
                          : '';
                  return `
                    <div class="record-row">
                      <div class="record-row-main">
                        <div class="record-label">${esc(lv.indicatorName)} ${statusBadge}</div>
                        <div class="record-sub">${esc(latest.localDate)}${lv.referenceRange ? ` · 参考 ${esc(lv.referenceRange)}` : ''}${pv ? ` · 上次 ${esc(pv.numericValue ?? pv.textValue)}` : ''}</div>
                      </div>
                      <div class="record-value-col">
                        <div class="record-val">${esc(lv.numericValue ?? lv.textValue)} ${esc(lv.unit)}</div>
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
      </section>
    </main>
  `;
}

function renderFamilyPage(): string {
  const user = engine.getCurrentUser();
  const family = engine.getFamilySpace(user.userId);
  const partner = engine.getPartnerSnapshot(user.userId);
  const encouragements = engine.getEncouragements(user.userId);
  const selfSummary = engine.getDailySummary(user.userId);
  const partnerId = engine.getDemoPartnerId(user.userId);
  const partnerProfile = engine.getCurrentUser(partnerId);
  const today = engine.getTodayDate();

  const selfCompletedTasks: string[] = [];
  if (selfSummary.steps !== null && selfSummary.steps >= user.goals.dailySteps) selfCompletedTasks.push('步数达标');
  if (selfSummary.exerciseMinutes !== null && selfSummary.exerciseMinutes >= user.goals.dailyExerciseMinutes) selfCompletedTasks.push('锻炼达标');
  if (selfSummary.waterMl !== null && selfSummary.waterMl >= user.goals.dailyWaterMl) selfCompletedTasks.push('饮水达标');

  const selfRatios = [
    selfSummary.rings.activityRatio,
    selfSummary.rings.exerciseRatio,
    selfSummary.rings.waterRatio,
  ].filter((v): v is number => v !== null);
  const selfGoalPct =
    selfRatios.length > 0
      ? Math.min(100, Math.round((selfRatios.reduce((a, b) => a + Math.min(1, b), 0) / 3) * 100))
      : null;

  const jointTasks = partner
    ? selfCompletedTasks.filter((t) => partner.completedTasksToday.includes(t))
    : [];

  const partnerSharesExercise = Boolean(
    partner && (partner.sharedKeys.includes('exercise') || partner.sharedKeys.includes('goals')),
  );
  let jointWorkoutDays = 0;
  if (partner && partnerSharesExercise) {
    for (let i = 0; i < 7; i++) {
      const d = addDaysToLocalDate(today, -i);
      const sDay = engine.getDailySummary(user.userId, d);
      const pDay = engine.getDailySummary(partner.userId, d);
      if ((sDay.exerciseMinutes ?? 0) > 0 && (pDay.exerciseMinutes ?? 0) > 0) {
        jointWorkoutDays++;
      }
    }
  }

  return `
    <main class="main-content" id="page-family">
      <div class="status-strip" style="margin-top:0;">
        <button class="pill pill-primary" id="btn-switch-perspective">当前视角：${esc(user.nickname)}（点击切至${esc(partnerProfile.nickname)}）</button>
      </div>

      ${
        family && partner
          ? `
            <section class="card">
              <div class="card-head">
                <div style="display:flex;align-items:center;gap:10px;">
                  <div class="avatar-circle" style="background:${esc(partner.avatarBg)};border:none;">${esc(partner.avatarEmoji)}</div>
                  <div>
                    <h2 class="card-title">${esc(partner.nickname)}的今日授权视图</h2>
                    <div class="muted">${partner.workModeLabel ? esc(partner.workModeLabel) : '状态未标记'} · 只读权限 ${partner.sharedKeys.length}/7 项</div>
                  </div>
                </div>
                <button class="btn-soft" id="btn-unbind-family">解除绑定</button>
              </div>
              <div class="partner-metrics-grid">
                <div class="pm-cell">
                  <div class="pm-label">目标达成</div>
                  <div class="pm-val ${partner.goalCompletionRate === null ? 'private' : ''}">${partner.goalCompletionRate !== null ? `${Math.round(partner.goalCompletionRate * 100)}%` : '私密'}</div>
                </div>
                <div class="pm-cell">
                  <div class="pm-label">步数</div>
                  <div class="pm-val ${partner.steps === null ? 'private' : ''}">${partner.steps !== null ? partner.steps.toLocaleString() : '私密'}</div>
                </div>
                <div class="pm-cell">
                  <div class="pm-label">锻炼时长</div>
                  <div class="pm-val ${partner.exerciseMinutes === null ? 'private' : ''}">${partner.exerciseMinutes !== null ? `${partner.exerciseMinutes}分` : '私密'}</div>
                </div>
                <div class="pm-cell">
                  <div class="pm-label">睡眠</div>
                  <div class="pm-val ${partner.sleepMinutes === null ? 'private' : ''}">${partner.sleepMinutes !== null ? `${(partner.sleepMinutes / 60).toFixed(1)}h` : '私密'}</div>
                </div>
                <div class="pm-cell">
                  <div class="pm-label">体重</div>
                  <div class="pm-val ${partner.weightKg === null ? 'private' : ''}">${partner.weightKg !== null ? `${partner.weightKg}kg` : '私密'}</div>
                </div>
                <div class="pm-cell">
                  <div class="pm-label">体检指标</div>
                  <div class="pm-val ${partner.latestLabs === null ? 'private' : ''}">${partner.latestLabs !== null ? `${partner.latestLabs.length}项` : '私密'}</div>
                </div>
              </div>
              <div class="weight-meta-grid" style="margin-top:12px;">
                <div>
                  <div class="meta-cell-label">各自目标完成率</div>
                  <div class="meta-cell-val" style="font-size:12px;">我 ${selfGoalPct !== null ? `${selfGoalPct}%` : '未记录'} · 伴侣 ${partner.goalCompletionRate !== null ? `${Math.round(partner.goalCompletionRate * 100)}%` : '未授权'}</div>
                </div>
                <div>
                  <div class="meta-cell-label">今日共同完成</div>
                  <div class="meta-cell-val" style="font-size:12px;">${jointTasks.length > 0 ? esc(jointTasks.join(' · ')) : '各自按节奏推进中'}</div>
                </div>
                <div>
                  <div class="meta-cell-label">本周共同运动</div>
                  <div class="meta-cell-val" style="font-size:12px;">${partnerSharesExercise ? `${jointWorkoutDays} 天` : '需共享运动权限'}</div>
                </div>
              </div>
              <div class="muted" style="margin-top:10px;">我今日已完成：${selfCompletedTasks.length > 0 ? esc(selfCompletedTasks.join(' · ')) : '按自己的节奏推进中'}</div>
              <div class="enc-btn-row">
                <button class="btn-soft" data-enc-text="晚饭后一起下楼散散步吧～">🚶 约散步</button>
                <button class="btn-soft" data-enc-text="记得喝口温水，别久坐啦">💧 提醒喝水</button>
                <button class="btn-soft" data-enc-text="今天状态真棒，给你点赞！">🌿 送点赞</button>
              </div>
            </section>

            <section class="card">
              <div class="card-head">
                <h2 class="card-title">温和共同挑战</h2>
                <span class="muted">不做体重排名</span>
              </div>
              ${family.challenges
                .map((ch) => {
                  const pSelf = Math.min(100, Math.round((ch.progressSelf / ch.targetValue) * 100));
                  const pPart = Math.min(100, Math.round((ch.progressPartner / ch.targetValue) * 100));
                  return `
                    <div style="padding:10px 0;border-bottom:1px solid var(--border-hairline);">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                        <strong style="font-size:13px;">${esc(ch.title)}</strong>
                        <span class="pill">${esc(ch.periodLabel)}</span>
                      </div>
                      <div class="muted" style="margin-top:2px;">${esc(ch.description)}</div>
                      <div style="display:flex;justify-content:space-between;font-size:11px;margin-top:6px;">
                        <span>${esc(user.nickname)} ${ch.progressSelf}/${ch.targetValue}${esc(ch.unit)}</span>
                        <span>${esc(partner.nickname)} ${ch.progressPartner}/${ch.targetValue}${esc(ch.unit)}</span>
                      </div>
                      <div class="progress-track"><div class="progress-fill" style="width:${pSelf}%"></div></div>
                      <div class="progress-track"><div class="progress-fill partner" style="width:${pPart}%"></div></div>
                    </div>
                  `;
                })
                .join('')}
            </section>

            <section class="card">
              <h2 class="card-title" style="margin-bottom:8px;">鼓励留言板</h2>
              ${encouragements
                .slice(0, 6)
                .map((m) => {
                  const sender = engine.getCurrentUser(m.fromUserId);
                  return `<div class="suggestion-item" style="margin-bottom:6px;">${esc(m.emoji)} <strong>${esc(sender.nickname)}：</strong>${esc(m.text)}</div>`;
                })
                .join('')}
            </section>
          `
          : `
            <section class="card">
              <h2 class="card-title" style="margin-bottom:6px;">尚未绑定家庭空间</h2>
              <p class="muted" style="margin-bottom:12px;">解绑后已即时撤销所有伴侣共享权限。可通过 15 分钟有效期的一次性邀请码重新建立绑定。</p>
              <button class="btn-primary" id="btn-gen-invite">生成一次性邀请码</button>
              ${state.inviteCode ? `<div class="suggestion-item" style="margin-top:10px;text-align:center;font-size:18px;font-weight:600;letter-spacing:3px;">${esc(state.inviteCode)}</div>` : ''}
              <div class="form-row" style="margin-top:12px;grid-template-columns:1fr 90px;">
                <input class="field-input" id="input-invite-code" placeholder="输入伴侣6位邀请码" value="${esc(state.inviteInput)}" />
                <button class="btn-soft" id="btn-accept-invite">确认绑定</button>
              </div>
            </section>
          `
      }
    </main>
  `;
}

function renderProfilePage(): string {
  const user = engine.getCurrentUser();
  const reminders = engine.getReminders(user.userId);
  const offline = engine.isOfflineMode();
  const queueCount = engine.getOfflineQueueCount(user.userId);

  return `
    <main class="main-content" id="page-profile">
      <section class="card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
          <div style="display:flex;align-items:center;gap:12px;">
            <div class="avatar-circle" style="width:48px;height:48px;font-size:24px;background:${esc(user.avatarBg)};border:none;">${esc(user.avatarEmoji)}</div>
            <div>
              <h2 class="card-title">${esc(user.nickname)}</h2>
              <div class="muted">${esc(user.roleLabel)} · 身高 ${user.heightCm}cm</div>
            </div>
          </div>
          <button class="btn-soft" id="btn-toggle-theme">${state.theme === 'dark' ? '☀️ 浅色' : '🌙 深色'}</button>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <h2 class="card-title">伴侣共享权限（7项独立开关）</h2>
          <span class="muted">默认私密 · 仅只读</span>
        </div>
        ${(Object.keys(SHARE_PERMISSION_LABELS) as SharePermissionKey[])
          .map(
            (key) => `
            <div class="switch-row">
              <span style="font-size:13px;">${esc(SHARE_PERMISSION_LABELS[key])}</span>
              <button class="toggle ${user.sharePermissions[key] ? 'on' : ''}" data-perm-key="${key}" aria-label="切换${esc(SHARE_PERMISSION_LABELS[key])}共享权限" aria-pressed="${user.sharePermissions[key]}"></button>
            </div>
          `,
          )
          .join('')}
      </section>

      <section class="card">
        <h2 class="card-title" style="margin-bottom:8px;">健康目标设置</h2>
        <div class="form-row">
          <label class="field-label">阶段体重目标 (kg)<input class="field-input" id="goal-stage-weight" type="number" step="0.1" value="${user.goals.stageWeightTargetKg}" /></label>
          <label class="field-label">每日步数目标<input class="field-input" id="goal-steps" type="number" value="${user.goals.dailySteps}" /></label>
          <label class="field-label">每日饮水 (ml)<input class="field-input" id="goal-water" type="number" value="${user.goals.dailyWaterMl}" /></label>
          <label class="field-label">每日锻炼 (分钟)<input class="field-input" id="goal-exercise" type="number" value="${user.goals.dailyExerciseMinutes}" /></label>
        </div>
        <button class="btn-outline" id="btn-save-goals" style="margin-top:10px;">保存目标</button>
      </section>

      <section class="card">
        <h2 class="card-title" style="margin-bottom:8px;">AI 服务、成本控制与离线模拟</h2>
        <div class="switch-row">
          <div>
            <div style="font-size:13px;">启用 AI 辅助解析</div>
            <div class="muted">本月已用 ${user.aiUsedThisMonth}/${user.aiMonthlyQuota} 次 · 关闭后规则引擎仍可用</div>
          </div>
          <button class="toggle ${user.aiEnabled ? 'on' : ''}" id="btn-toggle-ai" aria-pressed="${user.aiEnabled}"></button>
        </div>
        <div class="switch-row">
          <div>
            <div style="font-size:13px;">模拟无网络离线状态</div>
            <div class="muted">当前待同步队列 ${queueCount} 条</div>
          </div>
          <button class="toggle ${offline ? 'on' : ''}" id="btn-toggle-offline" aria-pressed="${offline}"></button>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <h2 class="card-title">提醒与待办</h2>
          <button class="btn-soft" id="btn-add-reminder">模拟订阅提醒</button>
        </div>
        <div class="muted" style="margin-bottom:6px;">浏览器与未授权真机环境下，自动降级为应用内待办，绝不伪造已发送通知。</div>
        ${reminders
          .map(
            (rem) => `<div class="record-row"><div class="record-row-main"><div class="record-label">${esc(rem.title)} <span class="pill">${rem.channel === 'in_app_todo' ? '应用内待办' : '订阅授权'}</span></div><div class="record-sub">到期：${esc(rem.dueDate)}</div></div></div>`,
          )
          .join('')}
      </section>

      <section class="card" style="display:flex;flex-direction:column;gap:8px;">
        <h2 class="card-title">数据导出、隐私与账户管理</h2>
        <button class="btn-outline" id="btn-export-json">导出 JSON 全量备份</button>
        <button class="btn-outline" id="btn-export-csv">导出 CSV 表格</button>
        <button class="btn-outline" id="btn-import-shortcut">模拟 iOS 快捷指令 JSON 导入</button>
        <button class="btn-outline" id="btn-open-privacy">查看隐私政策与权限清单</button>
        <button class="btn-danger-outline" id="btn-delete-all">${state.confirmDeleteStep === 1 ? '再次点击确认永久删除我的全部数据' : '永久删除我的全部健康数据'}</button>
      </section>
    </main>
  `;
}

function renderTabBar(): string {
  const icons: Record<TabKey, string> = {
    today: '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    trends: '<path d="M3 17l6-6 4 4 8-9"/><path d="M17 6h4v4"/>',
    family: '<path d="M12 21s-7-4.5-9-9.5C1.5 7.5 4.5 4 8 4c2 0 3.2 1.1 4 2.4C12.8 5.1 14 4 16 4c3.5 0 6.5 3.5 5 7.5-2 5-9 9.5-9 9.5z"/>',
    profile: '<circle cx="12" cy="8" r="4"/><path d="M4 20c1.6-4 5-6 8-6s6.4 2 8 6"/>',
  };

  return `
    <nav class="bottom-tabbar" aria-label="主导航">
      <button class="tab-btn ${state.activeTab === 'today' ? 'active' : ''}" id="tab-today" data-tab="today">
        <svg class="tab-svg" viewBox="0 0 24 24">${icons.today}</svg><span>今日</span>
      </button>
      <button class="tab-btn ${state.activeTab === 'trends' ? 'active' : ''}" id="tab-trends" data-tab="trends">
        <svg class="tab-svg" viewBox="0 0 24 24">${icons.trends}</svg><span>趋势</span>
      </button>
      <div class="mic-fab-slot">
        <button class="mic-fab" id="fab-voice" aria-label="语音或文字智能记录">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M12 17v4"/><path d="M8 21h8"/>
          </svg>
        </button>
      </div>
      <button class="tab-btn ${state.activeTab === 'family' ? 'active' : ''}" id="tab-family" data-tab="family">
        <svg class="tab-svg" viewBox="0 0 24 24">${icons.family}</svg><span>我们</span>
      </button>
      <button class="tab-btn ${state.activeTab === 'profile' ? 'active' : ''}" id="tab-profile" data-tab="profile">
        <svg class="tab-svg" viewBox="0 0 24 24">${icons.profile}</svg><span>我的</span>
      </button>
    </nav>
  `;
}

function renderVoiceSheet(): string {
  if (!state.voiceOpen) return '';
  const res = state.parseResult;

  return `
    <div class="sheet-backdrop" id="voice-backdrop">
      <div class="sheet-panel" id="voice-panel" role="dialog" aria-label="语音与文字智能记录">
        <div class="sheet-handle"></div>
        <div class="sheet-header">
          <h2 class="sheet-title">语音 / 文字智能记录</h2>
          <button class="muted" id="btn-close-voice">关闭</button>
        </div>

        <textarea class="voice-textarea" id="voice-input" placeholder="直接说或输入，例如：今天走了八千三百步，喝水两升">${esc(state.voiceText)}</textarea>

        <div class="example-chips">
          ${VOICE_EXAMPLES.slice(0, 8)
            .map((ex, i) => `<button class="example-chip" data-example-idx="${i}">${esc(ex)}</button>`)
            .join('')}
          <button class="example-chip" data-example-idx="10">今天尿酸五百五十一</button>
          <button class="example-chip" data-example-idx="11">越权测试：帮老婆改体重</button>
        </div>

        <div class="voice-action-bar">
          <button class="hold-record-btn ${state.voiceRecording ? (state.voiceCancelReady ? 'cancel' : 'recording') : ''}" id="btn-hold-record">
            ${
              state.voiceRecording
                ? `<span class="waveform"><span class="wave-bar"></span><span class="wave-bar"></span><span class="wave-bar"></span><span class="wave-bar"></span><span class="wave-bar"></span></span> ${state.voiceCancelReady ? '松开取消' : `聆听中 ${state.voiceDurationSec}s`}`
                : '🎙 按住说话（或点击模拟）'
            }
          </button>
          <button class="btn-soft" id="btn-parse-text" style="height:46px;padding:0 18px;">解析</button>
        </div>
        <div class="muted" style="text-align:center;margin-top:8px;">${esc(state.voiceStatusTip)}</div>

        ${
          res
            ? `<div style="margin-top:12px;border-top:1px solid var(--border-hairline);padding-top:10px;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                  <strong style="font-size:13px;">结构化确认卡片</strong>
                  <span class="pill">引擎：${res.engine === 'rule' ? '本地规则优先' : res.engine === 'llm' ? 'AI增强' : '规则回退'}</span>
                </div>
                ${res.warnings.map((w) => `<div class="suggestion-item" style="background:var(--color-accent-soft);margin-bottom:6px;">${esc(w)}</div>`).join('')}
                ${res.aiFallbackReason ? `<div class="muted" style="margin-bottom:6px;">${esc(res.aiFallbackReason)}</div>` : ''}
                ${res.candidates
                  .map(
                    (c, idx) => `
                    <div class="candidate-card ${c.confidence < 0.75 ? 'low-conf' : ''}">
                      <div style="display:flex;justify-content:space-between;align-items:center;">
                        <span style="font-size:12px;font-weight:600;">${esc(c.label)}</span>
                        <span class="pill">${esc(c.localDate)} · ${Math.round(c.confidence * 100)}%</span>
                      </div>
                      ${
                        c.diff
                          ? `<div style="font-size:14px;font-weight:600;margin-top:6px;color:var(--color-primary);">修改差异：${esc(c.diff.beforeDisplay)} → ${esc(c.diff.afterDisplay)}</div>`
                          : `<input class="cand-input" data-cand-idx="${idx}" value="${esc(c.displayValue)}" aria-label="${esc(c.label)}确认值" />`
                      }
                      ${c.lowConfidenceReason ? `<div class="muted" style="margin-top:4px;">${esc(c.lowConfidenceReason)}</div>` : ''}
                    </div>
                  `,
                  )
                  .join('')}
                ${
                  res.candidates.length > 0 && !res.unauthorizedBlocked
                    ? `<button class="btn-primary" id="btn-confirm-save" style="margin-top:12px;">一次确认保存（${res.candidates.length} 项）</button>`
                    : ''
                }
              </div>`
            : ''
        }
      </div>
    </div>
  `;
}

function renderImageSheet(): string {
  if (!state.imageOpen) return '';
  const v = state.imageValidation;
  return `
    <div class="sheet-backdrop" id="image-backdrop">
      <div class="sheet-panel" role="dialog" aria-label="截图智能识别确认">
        <div class="sheet-handle"></div>
        <div class="sheet-header">
          <h2 class="sheet-title">上传截图智能识别</h2>
          <button class="muted" id="btn-close-image">关闭</button>
        </div>
        <div class="muted" style="margin-bottom:8px;">支持 7 类健康截图，临时副本处理后立即删除；自动拦截全年平均、7日平均与热量目标混淆。</div>
        <div class="metric-chip-scroll" style="margin-bottom:10px;">
          ${(Object.keys(IMAGE_PRESETS) as ImageScreenshotType[])
            .map(
              (t) => `<button class="chip-btn ${state.imageType === t ? 'active' : ''}" data-img-type="${t}">${esc(IMAGE_PRESETS[t].label)}</button>`,
            )
            .join('')}
        </div>
        <div class="suggestion-item" style="margin-bottom:10px;">示例内容：${esc(IMAGE_PRESETS[state.imageType].desc)}</div>
        <div class="form-row">
          <button class="btn-primary" id="btn-run-img-ocr">运行示例识别校验</button>
          <label class="btn-outline" style="cursor:pointer;display:flex;align-items:center;justify-content:center;">
            选择本地图片
            <input type="file" accept="image/*" id="input-local-img" style="display:none;" />
          </label>
        </div>

        ${
          v
            ? `<div style="margin-top:12px;border-top:1px solid var(--border-hairline);padding-top:10px;">
                ${v.isDuplicate ? `<div class="suggestion-item" style="background:var(--color-danger-soft);color:var(--color-danger);margin-bottom:8px;">⚠️ 检测到重复截图指纹，已拦截重复导入！</div>` : ''}
                <strong style="font-size:12px;color:var(--color-primary);">✅ 可导入指标（${v.acceptedCandidates.length}）</strong>
                ${v.acceptedCandidates
                  .map(
                    (c) => `<div class="candidate-card"><div style="display:flex;justify-content:space-between;"><span>${esc(c.label)}</span><strong>${esc(c.displayValue)}</strong></div>${c.lowConfidenceReason ? `<div class="muted">${esc(c.lowConfidenceReason)}</div>` : ''}</div>`,
                  )
                  .join('')}
                <strong style="display:block;font-size:12px;color:var(--color-accent);margin-top:10px;">🛡️ 防误识已拦截（${v.ignoredBlocks.length}）</strong>
                ${v.ignoredBlocks
                  .map((b) => `<div class="record-row"><div class="record-row-main"><div class="record-label">${esc(b.label)}（${esc(b.rawText)}）</div><div class="record-sub">${esc(b.reason)}</div></div></div>`)
                  .join('')}
                <button class="btn-primary" id="btn-confirm-img-import" style="margin-top:12px;" ${v.isDuplicate || v.acceptedCandidates.length === 0 ? 'disabled' : ''}>确认导入 ${v.acceptedCandidates.length} 项指标</button>
              </div>`
            : ''
        }
      </div>
    </div>
  `;
}

function renderLabModal(): string {
  if (!state.labModalOpen) return '';
  return `
    <div class="sheet-backdrop" id="lab-backdrop">
      <div class="sheet-panel" role="dialog" aria-label="录入体检指标">
        <div class="sheet-handle"></div>
        <div class="sheet-header">
          <h2 class="sheet-title">录入体检指标</h2>
          <button class="muted" id="btn-close-lab">关闭</button>
        </div>
        <label class="field-label">指标类型
          <select class="field-select" id="lab-metric-select">
            ${LAB_METRIC_TYPES.map((t) => `<option value="${t}">${esc(METRIC_META_MAP[t].label)} (${esc(METRIC_META_MAP[t].defaultUnit || '定性')})</option>`).join('')}
          </select>
        </label>
        <div class="form-row">
          <label class="field-label">检查值（数值或阴性/阳性）<input class="field-input" id="lab-value-input" placeholder="例如 420 或 阴性" /></label>
          <label class="field-label">检查日期<input class="field-input" id="lab-date-input" type="date" value="${esc(engine.getTodayDate())}" /></label>
        </div>
        <div class="form-row">
          <label class="field-label">医院/机构<input class="field-input" id="lab-hospital-input" placeholder="选填" /></label>
          <label class="field-label">复查日期<input class="field-input" id="lab-review-input" type="date" /></label>
        </div>
        <button class="btn-primary" id="btn-save-lab" style="margin-top:14px;">保存体检记录</button>
      </div>
    </div>
  `;
}

function renderBackfillModal(): string {
  if (!state.manualBackfillOpen) return '';
  return `
    <div class="sheet-backdrop" id="backfill-backdrop">
      <div class="sheet-panel" role="dialog" aria-label="快速补录历史数据">
        <div class="sheet-handle"></div>
        <div class="sheet-header">
          <h2 class="sheet-title">快速补录</h2>
          <button class="muted" id="btn-close-backfill">关闭</button>
        </div>
        <div class="form-row">
          <label class="field-label">日期<input class="field-input" id="bf-date" type="date" value="${esc(engine.getTodayDate())}" /></label>
          <label class="field-label">指标
            <select class="field-select" id="bf-metric">
              <option value="weight">体重 (kg)</option>
              <option value="steps">步数 (步)</option>
              <option value="waist">腰围 (cm)</option>
              <option value="water">饮水 (ml)</option>
              <option value="active_energy">活动热量 (kcal)</option>
              <option value="resting_hr">静息心率 (bpm)</option>
            </select>
          </label>
        </div>
        <label class="field-label" style="margin-top:8px;">数值<input class="field-input" id="bf-value" type="number" step="0.1" placeholder="输入实际测量数值" /></label>
        <button class="btn-primary" id="btn-save-backfill" style="margin-top:14px;">保存补录</button>
      </div>
    </div>
  `;
}

function renderPrivacyModal(): string {
  if (!state.privacyModalOpen) return '';
  return `
    <div class="sheet-backdrop" id="privacy-backdrop">
      <div class="sheet-panel" role="dialog" aria-label="隐私政策与权限清单">
        <div class="sheet-handle"></div>
        <div class="sheet-header">
          <h2 class="sheet-title">隐私说明与微信权限清单</h2>
          <button class="muted" id="btn-close-privacy">关闭</button>
        </div>
        <div class="suggestion-list">
          <div class="suggestion-item">1. 最小化收集：仅保存你主动输入的健康记录，不读取通讯录与定位。</div>
          <div class="suggestion-item">2. 默认私密：7 项伴侣共享权限独立开关，解绑后即时撤权。</div>
          <div class="suggestion-item">3. 阅后即焚：语音与上传截图仅用于本次识别，临时副本处理后立即删除。</div>
          <div class="suggestion-item">4. AI 脱敏：调用外部模型前剥离昵称、OpenID、医院名，可随时关闭 AI。</div>
          <div class="suggestion-item">5. 微信权限：scope.record（按住说话）、wx.chooseMedia（上传截图）、订阅消息（可选）。</div>
        </div>
      </div>
    </div>
  `;
}

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function quickCommitSingle(candidate: ParsedFieldCandidate, toastText: string): void {
  const user = engine.getCurrentUser();
  const res = engine.commitCandidates({ authenticatedUserId: user.userId, candidates: [candidate] });
  if (res.queuedOffline) {
    showToast(`离线已暂存：${toastText}`, false);
  } else {
    showToast(toastText, Boolean(res.undoEntry));
  }
}

function drawCanvases(): void {
  const isDark = state.theme === 'dark';
  const user = engine.getCurrentUser();
  const today = engine.getTodayDate();

  if (state.activeTab === 'today') {
    const ringsEl = document.getElementById('rings-canvas') as HTMLCanvasElement | null;
    if (ringsEl) {
      const s = engine.getDailySummary(user.userId, today);
      drawActivityRings(ringsEl, {
        activityRatio: s.rings.activityRatio,
        exerciseRatio: s.rings.exerciseRatio,
        waterRatio: s.rings.waterRatio,
        isDark,
      });
    }
    const start7 = addDaysToLocalDate(today, -6);
    const mw = document.getElementById('mini-weight-chart') as HTMLCanvasElement | null;
    if (mw) {
      const ws = engine.getTrendSeries(user.userId, 'weight', start7, today);
      drawTrendChart(mw, { points: ws.points, color: isDark ? '#3BA386' : '#287D65', showMa7: true, isDark, compact: true });
    }
    const ms = document.getElementById('mini-steps-chart') as HTMLCanvasElement | null;
    if (ms) {
      const ss = engine.getTrendSeries(user.userId, 'steps', start7, today);
      drawTrendChart(ms, { points: ss.points, color: isDark ? '#7A9EEB' : '#6388D9', mode: 'bar', isDark, compact: true });
    }
  }

  if (state.activeTab === 'trends') {
    const mc = document.getElementById('main-trend-chart') as HTMLCanvasElement | null;
    if (mc) {
      const end = state.trendDays === -1 ? state.customEnd : today;
      const start = state.trendDays === -1 ? state.customStart : addDaysToLocalDate(end, -(state.trendDays - 1));
      const series = engine.getTrendSeries(user.userId, state.trendMetric, start, end);
      const isBar = state.trendMetric === 'steps' || state.trendMetric === 'active_energy' || state.trendMetric === 'exercise_minutes';
      const layout = drawTrendChart(mc, {
        points: series.points,
        color: isBar ? (isDark ? '#7A9EEB' : '#6388D9') : (isDark ? '#3BA386' : '#287D65'),
        showMa7: state.trendMetric === 'weight',
        mode: isBar ? 'bar' : 'line',
        isDark,
        unit: series.unit,
        highlightIndex: state.trendHoverIdx,
      });

      mc.onpointermove = (ev) => {
        if (!layout.xPositions.length) return;
        const rect = mc.getBoundingClientRect();
        const x = ev.clientX - rect.left;
        let closest = 0;
        let bestDist = Infinity;
        for (let i = 0; i < layout.xPositions.length; i++) {
          const d = Math.abs(layout.xPositions[i] - x);
          if (d < bestDist) {
            bestDist = d;
            closest = i;
          }
        }
        if (closest !== state.trendHoverIdx) {
          state.trendHoverIdx = closest;
          render();
        }
      };
      mc.onpointerleave = () => {
        if (state.trendHoverIdx !== null) {
          state.trendHoverIdx = null;
          render();
        }
      };
    }
  }
}

async function runParse(text: string): Promise<void> {
  const user = engine.getCurrentUser();
  state.voiceText = text;
  const result = await extractHealthInputHybrid(
    text,
    {
      referenceDate: new Date(),
      timeZone: user.timezone,
      source: 'voice_rule',
      recentRecords: engine.getUserRecords(user.userId),
    },
    {
      aiEnabled: user.aiEnabled,
      monthlyQuota: user.aiMonthlyQuota,
      usedThisMonth: user.aiUsedThisMonth,
    },
  );
  state.parseResult = result;
  render();
}

function bindEvents(): void {
  const user = engine.getCurrentUser();
  const today = engine.getTodayDate();

  // Tab switching
  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
    btn.onclick = () => {
      state.activeTab = btn.dataset.tab as TabKey;
      state.trendHoverIdx = null;
      state.confirmDeleteStep = 0;
      render();
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    };
  });

  // Switch user perspective (Lin Shen <-> Su Qing)
  const switchUser = () => {
    const nextId = user.userId === DEMO_USER_LIN_ID ? DEMO_USER_SU_ID : DEMO_USER_LIN_ID;
    engine.switchActiveUser(nextId);
    state.parseResult = null;
    state.imageValidation = null;
    state.confirmDeleteStep = 0;
    showToast(`已切换至「${engine.getCurrentUser().nickname}」视角`);
  };
  document.getElementById('btn-switch-user')?.addEventListener('click', switchUser);
  document.getElementById('btn-switch-perspective')?.addEventListener('click', switchUser);
  document.getElementById('btn-partner-avatar')?.addEventListener('click', () => {
    state.activeTab = 'family';
    render();
  });

  // Center Mic FAB
  document.getElementById('fab-voice')?.addEventListener('click', () => {
    state.toast = null;
    state.voiceOpen = true;
    render();
  });

  // Today quick actions
  document.getElementById('btn-water-250')?.addEventListener('click', () =>
    quickCommitSingle(
      { candidateId: `w_${Date.now()}`, intent: 'create', metricType: 'water', category: 'lifestyle', label: '饮水量（新增）', value: 250, unit: 'ml', displayValue: '250 ml', localDate: today, entryMode: 'incremental', confidence: 1, needsConfirmation: false, source: 'quick_action' },
      '已记录喝水 +250ml',
    ),
  );
  document.getElementById('btn-water-500')?.addEventListener('click', () =>
    quickCommitSingle(
      { candidateId: `w_${Date.now()}`, intent: 'create', metricType: 'water', category: 'lifestyle', label: '饮水量（新增）', value: 500, unit: 'ml', displayValue: '500 ml', localDate: today, entryMode: 'incremental', confidence: 1, needsConfirmation: false, source: 'quick_action' },
      '已记录喝水 +500ml',
    ),
  );
  document.getElementById('btn-quick-weight')?.addEventListener('click', () => {
    state.voiceOpen = true;
    state.voiceText = '今天体重95.5公斤';
    runParse(state.voiceText);
  });
  document.getElementById('btn-quick-workout')?.addEventListener('click', () => {
    state.voiceOpen = true;
    state.voiceText = '今天练背四十五分钟，椭圆机二十分钟';
    runParse(state.voiceText);
  });
  document.getElementById('btn-quick-diet')?.addEventListener('click', () => {
    state.voiceOpen = true;
    state.voiceText = '今天早饭两个鸡蛋，一杯牛奶，中午吃了猪脚饭';
    runParse(state.voiceText);
  });
  document.getElementById('btn-quick-unworn')?.addEventListener('click', () => {
    quickCommitSingle(
      { candidateId: `uw_${Date.now()}`, intent: 'create', metricType: 'device_worn', category: 'exercise', label: '设备佩戴状态', value: false, unit: '', displayValue: '未佩戴手表/设备', localDate: today, entryMode: 'flag', confidence: 1, needsConfirmation: false, source: 'quick_action' },
      '已标记今日未戴手表（不拉低均值）',
    );
  });
  (['wfh', 'office', 'rest'] as WorkMode[]).forEach((mode) => {
    document.getElementById(`btn-mode-${mode}`)?.addEventListener('click', () => {
      quickCommitSingle(
        { candidateId: `m_${Date.now()}`, intent: 'create', metricType: 'work_mode', category: 'exercise', label: '办公模式', value: mode, unit: '', displayValue: WORK_MODE_LABELS[mode], localDate: today, entryMode: 'flag', confidence: 1, needsConfirmation: false, source: 'quick_action' },
        `已切换今日为「${WORK_MODE_LABELS[mode]}」`,
      );
    });
  });
  document.getElementById('btn-quick-image')?.addEventListener('click', () => {
    state.toast = null;
    state.imageOpen = true;
    render();
  });
  document.getElementById('btn-quick-backfill')?.addEventListener('click', () => {
    state.toast = null;
    state.manualBackfillOpen = true;
    render();
  });
  document.getElementById('btn-quick-lab')?.addEventListener('click', () => {
    state.toast = null;
    state.labModalOpen = true;
    render();
  });

  // Delete single record
  document.querySelectorAll<HTMLButtonElement>('[data-del-id]').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.delId!;
      engine.deleteRecord(user.userId, id);
      showToast('已删除该条记录');
    };
  });

  // Undo & reconnect
  const doUndo = () => {
    const res = engine.undoLastAction(user.userId);
    if (res.undone) showToast(`已撤销：${res.label ?? ''}`);
  };
  document.getElementById('btn-inline-undo')?.addEventListener('click', doUndo);
  document.getElementById('btn-toast-undo')?.addEventListener('click', doUndo);
  document.getElementById('btn-reconnect-sync')?.addEventListener('click', () => {
    engine.setOfflineMode(false);
    const fl = engine.flushOfflineQueue(user.userId);
    showToast(`网络恢复，已自动同步 ${fl.synced} 条记录`);
  });

  // Trends controls
  document.querySelectorAll<HTMLButtonElement>('[data-trend-days]').forEach((btn) => {
    btn.onclick = () => {
      state.trendDays = Number(btn.dataset.trendDays);
      state.trendHoverIdx = null;
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>('[data-trend-metric]').forEach((btn) => {
    btn.onclick = () => {
      state.trendMetric = btn.dataset.trendMetric as MetricType;
      state.trendHoverIdx = null;
      render();
    };
  });
  document.getElementById('custom-start')?.addEventListener('change', (e) => {
    state.customStart = (e.target as HTMLInputElement).value;
    render();
  });
  document.getElementById('custom-end')?.addEventListener('change', (e) => {
    state.customEnd = (e.target as HTMLInputElement).value;
    render();
  });
  document.getElementById('btn-open-lab-modal')?.addEventListener('click', () => {
    state.toast = null;
    state.labModalOpen = true;
    render();
  });

  // Family controls
  document.querySelectorAll<HTMLButtonElement>('[data-enc-text]').forEach((btn) => {
    btn.onclick = () => {
      engine.sendEncouragement(user.userId, btn.dataset.encText!, '💚');
      showToast('已向伴侣发送一条温和鼓励');
    };
  });
  document.getElementById('btn-unbind-family')?.addEventListener('click', () => {
    engine.unbindFamily(user.userId);
    showToast('已解除家庭绑定并即时撤销全部共享权限');
  });
  document.getElementById('btn-gen-invite')?.addEventListener('click', () => {
    const inv = engine.createInviteCode(user.userId);
    state.inviteCode = inv.code;
    showToast(`已生成 15 分钟一次性邀请码：${inv.code}`);
  });
  document.getElementById('input-invite-code')?.addEventListener('input', (e) => {
    state.inviteInput = (e.target as HTMLInputElement).value;
  });
  document.getElementById('btn-accept-invite')?.addEventListener('click', () => {
    const res = engine.acceptInviteCode(user.userId, state.inviteInput);
    if (!res.ok) showToast(res.error ?? '绑定失败');
    else {
      state.inviteCode = '';
      state.inviteInput = '';
      showToast('家庭绑定成功！');
    }
  });

  // Profile controls
  document.getElementById('btn-toggle-theme')?.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    render();
  });
  document.querySelectorAll<HTMLButtonElement>('[data-perm-key]').forEach((btn) => {
    btn.onclick = () => {
      const k = btn.dataset.permKey as SharePermissionKey;
      engine.updateSharePermissions(user.userId, { [k]: !user.sharePermissions[k] });
      showToast(`已更新「${SHARE_PERMISSION_LABELS[k]}」共享权限`);
    };
  });
  document.getElementById('btn-save-goals')?.addEventListener('click', () => {
    const sw = Number((document.getElementById('goal-stage-weight') as HTMLInputElement)?.value);
    const st = Number((document.getElementById('goal-steps') as HTMLInputElement)?.value);
    const wt = Number((document.getElementById('goal-water') as HTMLInputElement)?.value);
    const ex = Number((document.getElementById('goal-exercise') as HTMLInputElement)?.value);
    engine.updateGoals(user.userId, {
      stageWeightTargetKg: sw || user.goals.stageWeightTargetKg,
      dailySteps: st || user.goals.dailySteps,
      dailyWaterMl: wt || user.goals.dailyWaterMl,
      dailyExerciseMinutes: ex || user.goals.dailyExerciseMinutes,
    });
    showToast('健康目标已更新');
  });
  document.getElementById('btn-toggle-ai')?.addEventListener('click', () => {
    engine.setAiEnabled(user.userId, !user.aiEnabled);
    showToast(!user.aiEnabled ? '已开启 AI 辅助解析' : '已关闭 AI 服务，仅使用本地规则解析');
  });
  document.getElementById('btn-toggle-offline')?.addEventListener('click', () => {
    const next = !engine.isOfflineMode();
    engine.setOfflineMode(next);
    if (!next) {
      const fl = engine.flushOfflineQueue(user.userId);
      showToast(`已恢复联网，同步队列 ${fl.synced} 条`);
    } else {
      showToast('已进入模拟离线模式');
    }
  });
  document.getElementById('btn-add-reminder')?.addEventListener('click', () => {
    engine.addReminder(user.userId, '血脂与尿酸季度复查提醒', addDaysToLocalDate(today, 30), 'lab_review', false);
    showToast('浏览器无微信订阅弹窗，已降级为应用内待办');
  });
  document.getElementById('btn-export-json')?.addEventListener('click', () => {
    const bundle = engine.exportUserBundle(user.userId);
    downloadTextFile(`health-duo-${user.nickname}-${today}.json`, JSON.stringify(bundle, null, 2), 'application/json');
    showToast(`已导出 ${bundle.records.length} 条记录（JSON）`);
  });
  document.getElementById('btn-export-csv')?.addEventListener('click', () => {
    const csv = engine.exportUserCsv(user.userId);
    downloadTextFile(`health-duo-${user.nickname}-${today}.csv`, csv, 'text/csv;charset=utf-8');
    showToast('已导出 CSV 表格');
  });
  document.getElementById('btn-import-shortcut')?.addEventListener('click', () => {
    const res = engine.importUserJson(user.userId, {
      records: [{ metricType: 'steps', category: 'exercise', value: 7850, unit: '步', displayValue: '7,850 步', localDate: addDaysToLocalDate(today, -1), source: 'shortcut', entryMode: 'cumulative' }],
    });
    showToast(`iOS 快捷指令兼容导入：新增 ${res.imported} 条，去重跳过 ${res.skippedDuplicates} 条`);
  });
  document.getElementById('btn-open-privacy')?.addEventListener('click', () => {
    state.privacyModalOpen = true;
    render();
  });
  document.getElementById('btn-delete-all')?.addEventListener('click', () => {
    if (state.confirmDeleteStep === 0) {
      state.confirmDeleteStep = 1;
      render();
      return;
    }
    const del = engine.deleteAllUserData(user.userId);
    state.confirmDeleteStep = 0;
    showToast(`已永久删除 ${del.deletedRecords} 条记录并自动解绑共享`);
  });

  // Voice sheet controls
  document.getElementById('btn-close-voice')?.addEventListener('click', () => {
    state.voiceOpen = false;
    state.voiceRecording = false;
    if (voiceTimer) window.clearInterval(voiceTimer);
    render();
  });
  document.getElementById('voice-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      state.voiceOpen = false;
      render();
    }
  });
  document.getElementById('voice-input')?.addEventListener('input', (e) => {
    state.voiceText = (e.target as HTMLTextAreaElement).value;
  });
  document.querySelectorAll<HTMLButtonElement>('[data-example-idx]').forEach((btn) => {
    btn.onclick = () => {
      const text = VOICE_EXAMPLES[Number(btn.dataset.exampleIdx)];
      runParse(text);
    };
  });
  document.getElementById('btn-parse-text')?.addEventListener('click', () => {
    if (state.voiceText.trim()) runParse(state.voiceText);
  });
  document.querySelectorAll<HTMLInputElement>('[data-cand-idx]').forEach((inp) => {
    inp.onchange = () => {
      if (!state.parseResult) return;
      const idx = Number(inp.dataset.candIdx);
      const cand = state.parseResult.candidates[idx];
      if (!cand) return;
      cand.displayValue = inp.value;
      const numMatch = inp.value.match(/(\d+(?:\.\d+)?)/);
      if (typeof cand.value === 'number' && numMatch) {
        cand.value = Number.parseFloat(numMatch[1]);
      }
      showToast(`已更新字段：${cand.label}`);
    };
  });
  const holdBtn = document.getElementById('btn-hold-record');
  if (holdBtn) {
    const startSim = (clientY: number) => {
      touchStartY = clientY;
      state.voiceRecording = true;
      state.voiceCancelReady = false;
      state.voiceDurationSec = 0;
      state.voiceStatusTip = '正在聆听（浏览器演示实时流式转写）…上滑取消';
      if (voiceTimer) window.clearInterval(voiceTimer);
      voiceTimer = window.setInterval(() => {
        state.voiceDurationSec += 1;
        if (state.voiceDurationSec === 1) state.voiceText = '今天走了';
        if (state.voiceDurationSec === 2) state.voiceText = '今天走了八千三百步，喝水两升';
        render();
      }, 900);
      render();
    };
    const endSim = () => {
      if (!state.voiceRecording) return;
      if (voiceTimer) window.clearInterval(voiceTimer);
      state.voiceRecording = false;
      if (state.voiceCancelReady) {
        state.voiceCancelReady = false;
        state.voiceStatusTip = '已取消本次录音';
        render();
        return;
      }
      if (!state.voiceText.trim()) state.voiceText = '今天走了八千三百步，喝水两升';
      state.voiceStatusTip = '转写完成，请核对下方结构化确认卡片';
      runParse(state.voiceText);
    };
    holdBtn.onpointerdown = (ev) => startSim(ev.clientY);
    holdBtn.onpointermove = (ev) => {
      if (!state.voiceRecording) return;
      const cancel = touchStartY - ev.clientY > 45;
      if (cancel !== state.voiceCancelReady) {
        state.voiceCancelReady = cancel;
        render();
      }
    };
    holdBtn.onpointerup = endSim;
  }
  document.getElementById('btn-confirm-save')?.addEventListener('click', () => {
    if (!state.parseResult || state.parseResult.unauthorizedBlocked) return;
    const res = engine.commitCandidates({
      authenticatedUserId: user.userId,
      candidates: state.parseResult.candidates,
      rawUtterance: state.parseResult.rawText,
    });
    state.voiceOpen = false;
    state.parseResult = null;
    state.voiceText = '';
    if (res.queuedOffline) showToast('离线已暂存队列，联网后自动同步');
    else if (res.duplicateSkipped > 0 && res.savedRecords.length === 0) showToast('幂等拦截：完全相同的记录已存在，未重复写入');
    else showToast(`已保存 ${res.savedRecords.length} 条记录`, Boolean(res.undoEntry));
  });

  // Image sheet controls
  document.getElementById('btn-close-image')?.addEventListener('click', () => {
    state.imageOpen = false;
    render();
  });
  document.getElementById('image-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      state.imageOpen = false;
      render();
    }
  });
  document.querySelectorAll<HTMLButtonElement>('[data-img-type]').forEach((btn) => {
    btn.onclick = () => {
      state.imageType = btn.dataset.imgType as ImageScreenshotType;
      state.imageValidation = null;
      render();
    };
  });
  const runPresetOcr = () => {
    const preset = IMAGE_PRESETS[state.imageType];
    state.imageValidation = validateImageExtraction({
      imageType: state.imageType,
      localDate: today,
      blocks: preset.blocks,
      existingFingerprints: engine.getExistingFingerprints(user.userId),
    });
    render();
  };
  document.getElementById('btn-run-img-ocr')?.addEventListener('click', runPresetOcr);
  document.getElementById('input-local-img')?.addEventListener('change', runPresetOcr);
  document.getElementById('btn-confirm-img-import')?.addEventListener('click', () => {
    const v = state.imageValidation;
    if (!v || v.isDuplicate) return;
    const res = engine.commitCandidates({
      authenticatedUserId: user.userId,
      candidates: v.acceptedCandidates,
      imageFingerprint: v.fingerprint,
      rawUtterance: `${v.imageType} 截图识别`,
    });
    state.imageOpen = false;
    state.imageValidation = null;
    showToast(`截图识别已导入 ${res.savedRecords.length} 项指标（临时原图已丢弃）`, Boolean(res.undoEntry));
  });

  // Lab modal controls
  document.getElementById('btn-close-lab')?.addEventListener('click', () => {
    state.labModalOpen = false;
    render();
  });
  document.getElementById('btn-save-lab')?.addEventListener('click', () => {
    const metricType = (document.getElementById('lab-metric-select') as HTMLSelectElement).value as MetricType;
    const rawVal = (document.getElementById('lab-value-input') as HTMLInputElement).value.trim();
    const localDate = (document.getElementById('lab-date-input') as HTMLInputElement).value || today;
    const hospital = (document.getElementById('lab-hospital-input') as HTMLInputElement).value.trim();
    const reviewDate = (document.getElementById('lab-review-input') as HTMLInputElement).value;
    if (!rawVal) {
      showToast('请输入检查数值或定性结果');
      return;
    }
    const meta = METRIC_META_MAP[metricType];
    const isNum = !Number.isNaN(Number(rawVal)) && metricType !== 'lab_h_pylori';
    const numVal = isNum ? Number(rawVal) : undefined;
    const labVal: LabValue = {
      indicatorName: meta.label,
      numericValue: numVal,
      textValue: isNum ? undefined : rawVal,
      unit: meta.defaultUnit,
      hospital: hospital || '自填体检记录',
      referenceRange: meta.refText,
      refMin: meta.refMin,
      refMax: meta.refMax,
      reviewDate: reviewDate || undefined,
      measurementSource: '手动录入体检报告',
      status: evaluateLabStatus(metricType, numVal, isNum ? undefined : rawVal, meta.refMin, meta.refMax),
    };
    quickCommitSingle(
      {
        candidateId: `lab_${Date.now()}`,
        intent: 'create',
        metricType,
        category: 'lab',
        label: meta.label,
        value: labVal,
        unit: meta.defaultUnit,
        displayValue: `${rawVal} ${meta.defaultUnit}`.trim(),
        localDate,
        entryMode: 'point',
        confidence: 1,
        needsConfirmation: false,
        source: 'manual',
      },
      `已保存体检指标：${meta.label}`,
    );
    state.labModalOpen = false;
    render();
  });

  // Backfill modal controls
  document.getElementById('btn-close-backfill')?.addEventListener('click', () => {
    state.manualBackfillOpen = false;
    render();
  });
  document.getElementById('btn-save-backfill')?.addEventListener('click', () => {
    const d = (document.getElementById('bf-date') as HTMLInputElement).value || today;
    const m = (document.getElementById('bf-metric') as HTMLSelectElement).value as MetricType;
    const v = Number((document.getElementById('bf-value') as HTMLInputElement).value);
    if (!v || Number.isNaN(v)) {
      showToast('请输入有效数值');
      return;
    }
    const meta = METRIC_META_MAP[m];
    quickCommitSingle(
      {
        candidateId: `bf_${Date.now()}`,
        intent: 'create',
        metricType: m,
        category: meta.category,
        label: meta.label,
        value: v,
        unit: meta.defaultUnit,
        displayValue: `${v} ${meta.defaultUnit}`,
        localDate: d,
        entryMode: m === 'water' ? 'incremental' : m === 'steps' || m === 'active_energy' ? 'cumulative' : 'point',
        confidence: 1,
        needsConfirmation: false,
        source: 'manual',
      },
      `已补录 ${d} ${meta.label}`,
    );
    state.manualBackfillOpen = false;
    render();
  });

  // Privacy modal close
  document.getElementById('btn-close-privacy')?.addEventListener('click', () => {
    state.privacyModalOpen = false;
    render();
  });
}

function render(): void {
  document.documentElement.setAttribute('data-theme', state.theme);
  const anySheetOpen =
    state.voiceOpen ||
    state.imageOpen ||
    state.labModalOpen ||
    state.manualBackfillOpen ||
    state.privacyModalOpen;
  document.documentElement.style.overflow = anySheetOpen ? 'hidden' : '';
  document.body.style.overflow = anySheetOpen ? 'hidden' : '';
  const appEl = document.getElementById('app');
  if (!appEl) return;

  const pageHtml =
    state.activeTab === 'today'
      ? renderTodayPage()
      : state.activeTab === 'trends'
        ? renderTrendsPage()
        : state.activeTab === 'family'
          ? renderFamilyPage()
          : renderProfilePage();

  appEl.innerHTML = `
    <div class="app-shell">
      ${renderHeader()}
      ${pageHtml}
      ${renderTabBar()}
    </div>
    ${renderVoiceSheet()}
    ${renderImageSheet()}
    ${renderLabModal()}
    ${renderBackfillModal()}
    ${renderPrivacyModal()}
    ${
      state.toast
        ? `<div class="toast" role="status"><span>${esc(state.toast.message)}</span>${state.toast.canUndo ? `<button class="toast-undo-btn" id="btn-toast-undo">撤销</button>` : ''}</div>`
        : ''
    }
  `;

  bindEvents();
  requestAnimationFrame(drawCanvases);
}

window.addEventListener('scroll', () => {
  const hdr = document.getElementById('top-header');
  if (hdr) hdr.classList.toggle('scrolled', window.scrollY > 8);
});
window.addEventListener('resize', () => requestAnimationFrame(drawCanvases));

render();
