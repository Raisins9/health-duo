import { MockBackendEngine } from '../shared/mock/mockBackendEngine';
import { extractHealthInputHybrid } from '../shared/parser/llmExtractor';
import { validateImageExtraction } from '../shared/parser/imageExtractionValidator';
import type {
  ImageScreenshotType,
  MetricType,
  ParseHealthResult,
  ParsedFieldCandidate,
  RawImageMetricBlock,
  SharePermissions,
  UserGoals,
} from '../shared/schema/types';

/**
 * 填入你的微信云开发环境 ID 后，将 USE_MOCK 设为 false 即可无缝切换至 CloudBase。
 */
export const CLOUD_ENV_ID = '';
export const USE_MOCK = !CLOUD_ENV_ID;

const mockEngine = new MockBackendEngine();

export const apiClient = {
  isMock: () => USE_MOCK,
  getEngine: () => mockEngine,

  async parseInput(text: string): Promise<ParseHealthResult> {
    if (!USE_MOCK && typeof wx !== 'undefined' && wx.cloud) {
      const res = await wx.cloud.callFunction({
        name: 'parseHealthInput',
        data: { text },
      });
      const payload = res.result as { ok: boolean; result?: ParseHealthResult };
      if (payload?.ok && payload.result) return payload.result;
    }
    const user = mockEngine.getCurrentUser();
    return extractHealthInputHybrid(
      text,
      {
        timeZone: user.timezone,
        recentRecords: mockEngine.getUserRecords(user.userId),
      },
      {
        aiEnabled: user.aiEnabled,
        monthlyQuota: user.aiMonthlyQuota,
        usedThisMonth: user.aiUsedThisMonth,
      },
    );
  },

  async commitCandidates(candidates: ParsedFieldCandidate[], rawUtterance?: string, imageFingerprint?: string) {
    const user = mockEngine.getCurrentUser();
    if (!USE_MOCK && typeof wx !== 'undefined' && wx.cloud) {
      const res = await wx.cloud.callFunction({
        name: 'healthRecord',
        data: { action: 'commit', candidates },
      });
      return res.result;
    }
    return mockEngine.commitCandidates({
      authenticatedUserId: user.userId,
      candidates,
      rawUtterance,
      imageFingerprint,
    });
  },

  async recognizeImageMockOrCloud(
    imageType: ImageScreenshotType,
    localDate: string,
    blocks: RawImageMetricBlock[],
  ) {
    if (!USE_MOCK && typeof wx !== 'undefined' && wx.cloud) {
      const res = await wx.cloud.callFunction({
        name: 'recognizeImage',
        data: { imageType, localDate, mockBlocks: blocks },
      });
      return (res.result as { validation: ReturnType<typeof validateImageExtraction> }).validation;
    }
    const user = mockEngine.getCurrentUser();
    return validateImageExtraction({
      imageType,
      localDate,
      blocks,
      existingFingerprints: mockEngine.getExistingFingerprints(user.userId),
    });
  },

  getDailySummary() {
    const u = mockEngine.getCurrentUser();
    return mockEngine.getDailySummary(u.userId);
  },

  getTrend(metricType: MetricType, startDate: string, endDate: string) {
    const u = mockEngine.getCurrentUser();
    return mockEngine.getTrendSeries(u.userId, metricType, startDate, endDate);
  },

  getWorkModeComparison(days = 90) {
    const u = mockEngine.getCurrentUser();
    return mockEngine.getWorkModeComparison(u.userId, days);
  },

  getWeeklyReport() {
    const u = mockEngine.getCurrentUser();
    return mockEngine.getWeeklyReport(u.userId);
  },

  getPartnerSnapshot() {
    const u = mockEngine.getCurrentUser();
    return mockEngine.getPartnerSnapshot(u.userId);
  },

  updatePermissions(patch: Partial<SharePermissions>) {
    const u = mockEngine.getCurrentUser();
    return mockEngine.updateSharePermissions(u.userId, patch);
  },

  updateGoals(patch: Partial<UserGoals>) {
    const u = mockEngine.getCurrentUser();
    return mockEngine.updateGoals(u.userId, patch);
  },
};
