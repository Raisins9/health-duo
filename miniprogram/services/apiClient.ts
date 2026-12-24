import type {
  DailySummary,
  EncouragementMessage,
  FamilySpace,
  HealthRecord,
  ImageScreenshotType,
  ImageValidationResult,
  MetricType,
  ParseHealthResult,
  ParsedFieldCandidate,
  PartnerSnapshot,
  RecordSource,
  SharePermissions,
  TrendSeriesResult,
  UserGoals,
  UserProfile,
  WeeklyReport,
  WorkModeComparisonResult,
} from '../shared/schema/types';

/**
 * 正式部署前请在此填入微信云开发环境 ID（例如 'cloud1-xxxx'）。
 * 严禁在生产包中启用开发 Mock 或打包合成假数据。
 */
export const CLOUD_ENV_ID = '';

/**
 * 仅限本地开发调试的显式开关；默认 false。
 * 生产构建（scripts/sync-shared.mjs）不会同步 shared/mock/ 至小程序目录。
 */
export const ENABLE_DEV_MOCK = false;

export interface CommitResult {
  ok: boolean;
  savedIds: string[];
  duplicateSkipped: number;
  errors: string[];
}

export interface ImageRecognizeResult {
  ok: boolean;
  validation?: ImageValidationResult;
  error?: string;
  code?: string;
}

export interface ApiBackendAdapter {
  ensureAuth(): Promise<UserProfile>;
  updateProfile(patch: Partial<UserProfile>): Promise<UserProfile>;
  getDailySummary(localDate?: string): Promise<{ summary: DailySummary; localDate: string }>;
  listRecords(startDate?: string, endDate?: string): Promise<HealthRecord[]>;
  deleteRecord(recordId: string): Promise<void>;
  undoLast(): Promise<{ undone: boolean; label?: string }>;
  parseInput(text: string, source?: RecordSource): Promise<ParseHealthResult>;
  commitCandidates(
    candidates: ParsedFieldCandidate[],
    rawUtterance?: string,
    imageFingerprint?: string,
    clientNonce?: string,
  ): Promise<CommitResult>;
  recognizeImage(
    fileID: string,
    imageType: ImageScreenshotType,
    localDate: string,
  ): Promise<ImageRecognizeResult>;
  getTrend(metricType: MetricType, startDate: string, endDate: string): Promise<TrendSeriesResult>;
  getWorkModeComparison(startDate: string, endDate: string): Promise<WorkModeComparisonResult>;
  getWeeklyReport(endLocalDate?: string): Promise<WeeklyReport>;
  getFamily(): Promise<FamilySpace | null>;
  getPartnerSnapshot(): Promise<PartnerSnapshot | null>;
  getEncouragements(): Promise<EncouragementMessage[]>;
  createInvite(): Promise<{ code: string; expiresAt: string }>;
  acceptInvite(code: string): Promise<{ familyId: string; family: FamilySpace | null }>;
  unbindFamily(): Promise<void>;
  updatePermissions(patch: Partial<SharePermissions>): Promise<SharePermissions>;
  sendEncouragement(text: string, emoji?: string): Promise<EncouragementMessage>;
  exportJson(): Promise<{ exportedAt: string; records: HealthRecord[] }>;
  exportCsv(): Promise<string>;
  deleteAllUserData(): Promise<{ deleted: boolean; unboundFamily: boolean }>;
}

let devMockAdapter: ApiBackendAdapter | null = null;
let cachedUser: UserProfile | null = null;

/**
 * 仅在 ENABLE_DEV_MOCK === true 的本地开发环境下允许注册外部 Mock 适配器。
 */
export function registerDevMockAdapter(adapter: ApiBackendAdapter | null): void {
  devMockAdapter = adapter;
}

function getActiveMockAdapter(): ApiBackendAdapter | null {
  return ENABLE_DEV_MOCK ? devMockAdapter : null;
}

export function isCloudConfigured(): boolean {
  return Boolean(CLOUD_ENV_ID && typeof wx !== 'undefined' && wx.cloud);
}

async function callCloud<T extends { ok?: boolean; error?: string }>(
  name: string,
  data: Record<string, unknown>,
): Promise<T> {
  if (!isCloudConfigured()) {
    throw new Error('未配置云开发环境 ID（CLOUD_ENV_ID），请先完成 CloudBase 环境配置');
  }
  const res = await wx.cloud.callFunction({ name, data });
  const result = res.result as unknown as T | undefined;
  if (!result) {
    throw new Error(`云函数 ${name} 未返回有效结果`);
  }
  if (result.ok === false) {
    throw new Error(result.error || `云函数 ${name} 调用失败`);
  }
  return result;
}

export const apiClient = {
  isCloudConfigured,
  isDevMockActive: () => Boolean(getActiveMockAdapter()),
  getCachedUser: () => cachedUser,
  clearSession: () => {
    cachedUser = null;
  },

  async ensureAuth(): Promise<UserProfile> {
    const mock = getActiveMockAdapter();
    if (mock) {
      cachedUser = await mock.ensureAuth();
      return cachedUser;
    }
    const res = await callCloud<{ ok: boolean; user: UserProfile; error?: string }>('auth', {
      action: 'getProfile',
    });
    cachedUser = res.user;
    return res.user;
  },

  async updateProfile(patch: Partial<UserProfile>): Promise<UserProfile> {
    const mock = getActiveMockAdapter();
    if (mock) {
      cachedUser = await mock.updateProfile(patch);
      return cachedUser;
    }
    const res = await callCloud<{ ok: boolean; user: UserProfile; error?: string }>('auth', {
      action: 'updateProfile',
      patch,
    });
    cachedUser = res.user;
    return res.user;
  },

  async updateGoals(patch: Partial<UserGoals>): Promise<UserProfile> {
    return this.updateProfile({ goals: patch as UserGoals });
  },

  async setAiEnabled(enabled: boolean): Promise<UserProfile> {
    return this.updateProfile({ aiEnabled: enabled });
  },

  async getDailySummary(localDate?: string): Promise<{ summary: DailySummary; localDate: string }> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.getDailySummary(localDate);
    const res = await callCloud<{ ok: boolean; summary: DailySummary; localDate: string; error?: string }>(
      'healthRecord',
      { action: 'dailySummary', localDate },
    );
    return { summary: res.summary, localDate: res.localDate };
  },

  async listRecords(startDate?: string, endDate?: string): Promise<HealthRecord[]> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.listRecords(startDate, endDate);
    const res = await callCloud<{ ok: boolean; records: HealthRecord[]; error?: string }>('healthRecord', {
      action: 'list',
      startDate,
      endDate,
    });
    return res.records;
  },

  async deleteRecord(recordId: string): Promise<void> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.deleteRecord(recordId);
    await callCloud<{ ok: boolean; error?: string }>('healthRecord', {
      action: 'delete',
      recordId,
    });
  },

  async undoLast(): Promise<{ undone: boolean; label?: string }> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.undoLast();
    const res = await callCloud<{ ok: boolean; undone: boolean; label?: string; error?: string }>(
      'healthRecord',
      { action: 'undo' },
    );
    return { undone: Boolean(res.undone), label: res.label };
  },

  async parseInput(text: string, source: RecordSource = 'text_rule'): Promise<ParseHealthResult> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.parseInput(text, source);
    const res = await callCloud<{ ok: boolean; result: ParseHealthResult; error?: string }>(
      'parseHealthInput',
      { text, source },
    );
    return res.result;
  },

  async commitCandidates(
    candidates: ParsedFieldCandidate[],
    rawUtterance?: string,
    imageFingerprint?: string,
    clientNonce?: string,
  ): Promise<CommitResult> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.commitCandidates(candidates, rawUtterance, imageFingerprint, clientNonce);
    return callCloud<CommitResult & { error?: string }>('healthRecord', {
      action: 'commit',
      candidates,
      rawUtterance,
      imageFingerprint,
      clientNonce,
    });
  },

  async recognizeImage(
    fileID: string,
    imageType: ImageScreenshotType,
    localDate: string,
  ): Promise<ImageRecognizeResult> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.recognizeImage(fileID, imageType, localDate);
    if (!isCloudConfigured()) {
      return {
        ok: false,
        code: 'CLOUD_NOT_CONFIGURED',
        error: '未配置云开发环境 ID，无法使用截图识别',
      };
    }
    const res = await wx.cloud.callFunction({
      name: 'recognizeImage',
      data: { fileID, imageType, localDate },
    });
    return (res.result as unknown as ImageRecognizeResult) ?? { ok: false, error: '截图识别未返回有效结果' };
  },

  async getTrend(metricType: MetricType, startDate: string, endDate: string): Promise<TrendSeriesResult> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.getTrend(metricType, startDate, endDate);
    const res = await callCloud<{ ok: boolean; data: TrendSeriesResult; error?: string }>('statistics', {
      metricType,
      startDate,
      endDate,
    });
    return res.data;
  },

  async getWorkModeComparison(startDate: string, endDate: string): Promise<WorkModeComparisonResult> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.getWorkModeComparison(startDate, endDate);
    const res = await callCloud<{ ok: boolean; data: WorkModeComparisonResult; error?: string }>('statistics', {
      includeWorkMode: true,
      startDate,
      endDate,
    });
    return res.data;
  },

  async getWeeklyReport(endLocalDate?: string): Promise<WeeklyReport> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.getWeeklyReport(endLocalDate);
    const res = await callCloud<{ ok: boolean; report: WeeklyReport; error?: string }>('report', {
      endLocalDate,
    });
    return res.report;
  },

  async getFamily(): Promise<FamilySpace | null> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.getFamily();
    const res = await callCloud<{ ok: boolean; family: FamilySpace | null; error?: string }>('family', {
      action: 'getFamily',
    });
    return res.family;
  },

  async getPartnerSnapshot(): Promise<PartnerSnapshot | null> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.getPartnerSnapshot();
    const res = await callCloud<{ ok: boolean; partner: PartnerSnapshot | null; error?: string }>('family', {
      action: 'getPartnerSnapshot',
    });
    return res.partner;
  },

  async getEncouragements(): Promise<EncouragementMessage[]> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.getEncouragements();
    const res = await callCloud<{ ok: boolean; encouragements: EncouragementMessage[]; error?: string }>('family', {
      action: 'getEncouragements',
    });
    return res.encouragements ?? [];
  },

  async createInvite(): Promise<{ code: string; expiresAt: string }> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.createInvite();
    const res = await callCloud<{ ok: boolean; code: string; expiresAt: string; error?: string }>('family', {
      action: 'createInvite',
    });
    return { code: res.code, expiresAt: res.expiresAt };
  },

  async acceptInvite(code: string): Promise<{ familyId: string; family: FamilySpace | null }> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.acceptInvite(code);
    const res = await callCloud<{ ok: boolean; familyId: string; family: FamilySpace | null; error?: string }>(
      'family',
      { action: 'acceptInvite', code },
    );
    return { familyId: res.familyId, family: res.family };
  },

  async unbindFamily(): Promise<void> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.unbindFamily();
    await callCloud<{ ok: boolean; error?: string }>('family', { action: 'unbind' });
  },

  async updatePermissions(patch: Partial<SharePermissions>): Promise<SharePermissions> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.updatePermissions(patch);
    const res = await callCloud<{ ok: boolean; sharePermissions: SharePermissions; error?: string }>('family', {
      action: 'updatePermissions',
      permissions: patch,
    });
    if (cachedUser) {
      cachedUser = { ...cachedUser, sharePermissions: res.sharePermissions };
    }
    return res.sharePermissions;
  },

  async sendEncouragement(text: string, emoji = '💚'): Promise<EncouragementMessage> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.sendEncouragement(text, emoji);
    const res = await callCloud<{ ok: boolean; message: EncouragementMessage; error?: string }>('family', {
      action: 'sendEncouragement',
      text,
      emoji,
    });
    return res.message;
  },

  async exportJson(): Promise<{ exportedAt: string; records: HealthRecord[] }> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.exportJson();
    const res = await callCloud<{ ok: boolean; exportedAt: string; records: HealthRecord[]; error?: string }>(
      'export',
      { action: 'exportJson' },
    );
    return { exportedAt: res.exportedAt, records: res.records };
  },

  async exportCsv(): Promise<string> {
    const mock = getActiveMockAdapter();
    if (mock) return mock.exportCsv();
    const res = await callCloud<{ ok: boolean; content: string; error?: string }>('export', {
      action: 'exportCsv',
    });
    return res.content;
  },

  async deleteAllUserData(): Promise<{ deleted: boolean; unboundFamily: boolean }> {
    const mock = getActiveMockAdapter();
    if (mock) {
      const res = await mock.deleteAllUserData();
      cachedUser = null;
      return res;
    }
    const res = await callCloud<{ ok: boolean; deleted: boolean; unboundFamily?: boolean; error?: string }>(
      'export',
      { action: 'deleteAll' },
    );
    cachedUser = null;
    return { deleted: Boolean(res.deleted), unboundFamily: Boolean(res.unboundFamily) };
  },
};
