import { describe, expect, it, vi } from 'vitest';
import { MockBackendEngine } from '@shared/mock/mockBackendEngine';
import { DEMO_USER_LIN_ID, DEMO_USER_SU_ID } from '@shared/mock/seed90Days';
import { parseHealthInputRuleBased } from '@shared/parser/ruleParser';
import {
  KEYBOARD_VOICE_TIP,
  TextFallbackSpeechProvider,
  WechatSISpeechProvider,
  createSpeechProvider,
} from '../../miniprogram/services/speechProvider';
import { CLOUD_ENV_ID, ENABLE_DEV_MOCK, apiClient } from '../../miniprogram/services/apiClient';
import { appStore } from '../../miniprogram/stores/appStore';
import { derivePublicUserId } from '@shared/utils/idempotency';

describe('Resilience: WechatSI + text fallback, offline queue, production apiClient defaults, export/import/delete', () => {
  it('guides users calmly to phone keyboard voice input when WechatSI plugin is unavailable (no error, no Tencent ASR)', () => {
    const provider = createSpeechProvider();
    expect(provider.name).toBe('keyboard_voice_fallback');
    expect(provider.isAvailable()).toBe(false);

    const onError = vi.fn();
    expect(() => provider.start({ onError })).not.toThrow();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][1]).toBe(false);
    expect(onError.mock.calls[0][0]).toBe(KEYBOARD_VOICE_TIP);
    expect(onError.mock.calls[0][0]).toContain('微信键盘');

    const textOnly = new TextFallbackSpeechProvider();
    expect(textOnly.isAvailable()).toBe(false);
  });

  it('uses WechatSI plugin automatically when requirePlugin("WechatSI") is available and handles wx.authorize denial & start errors cleanly', () => {
    const originalRequirePlugin = (globalThis as Record<string, unknown>).requirePlugin;
    const originalWx = (globalThis as Record<string, unknown>).wx;
    const mockManager: Record<string, any> = {
      start: vi.fn(),
      stop: vi.fn(),
    };
    (globalThis as Record<string, unknown>).requirePlugin = (name: string) =>
      name === 'WechatSI' ? { getRecordRecognitionManager: () => mockManager } : null;

    try {
      // Case 1: wx.authorize denies scope.record -> guides keyboard voice & does not launch manager
      (globalThis as Record<string, unknown>).wx = {
        authorize: ({ fail }: { fail?: () => void }) => fail?.(),
      };
      const siDenied = new WechatSISpeechProvider();
      expect(siDenied.isAvailable()).toBe(true);
      const onDeniedErr = vi.fn();
      siDenied.start({ onError: onDeniedErr });
      expect(mockManager.start).not.toHaveBeenCalled();
      expect(onDeniedErr).toHaveBeenCalledWith(expect.stringContaining('手机键盘自带语音'), true);

      // Case 2: wx.authorize succeeds -> launches manager and handles runtime onError
      (globalThis as Record<string, unknown>).wx = {
        authorize: ({ success }: { success?: () => void }) => success?.(),
      };
      const si = new WechatSISpeechProvider();
      const onError = vi.fn();
      si.start({ onError });
      expect(mockManager.start).toHaveBeenCalledWith({ lang: 'zh_CN', duration: 60000 });
      mockManager.onError({ retcode: -30001, msg: 'auth denied' });
      expect(onError).toHaveBeenCalledWith(expect.stringContaining('手机键盘自带语音'), true);

      // Case 3: synchronous manager.start throw is caught cleanly
      mockManager.start.mockImplementationOnce(() => {
        throw new Error('recorder busy');
      });
      const onCrash = vi.fn();
      expect(() => si.start({ onError: onCrash })).not.toThrow();
      expect(onCrash).toHaveBeenCalledWith(expect.stringContaining('手机键盘语音'), false);
    } finally {
      if (originalRequirePlugin === undefined) {
        delete (globalThis as Record<string, unknown>).requirePlugin;
      } else {
        (globalThis as Record<string, unknown>).requirePlugin = originalRequirePlugin;
      }
      if (originalWx === undefined) {
        delete (globalThis as Record<string, unknown>).wx;
      } else {
        (globalThis as Record<string, unknown>).wx = originalWx;
      }
    }
  });

  it('tracks overlay open states in appStore so custom-tab-bar hides whenever a bottom sheet or modal opens', () => {
    appStore.openVoiceSheet(false);
    appStore.openBackfillSheet(false);
    appStore.setEditModalOpen(false);
    expect(appStore.isAnyOverlayOpen()).toBe(false);

    appStore.openVoiceSheet(true);
    expect(appStore.isAnyOverlayOpen()).toBe(true);
    appStore.openBackfillSheet(true);
    expect(appStore.voiceSheetOpen).toBe(false);
    expect(appStore.isAnyOverlayOpen()).toBe(true);
    appStore.openBackfillSheet(false);
    expect(appStore.isAnyOverlayOpen()).toBe(false);
  });

  it('queues records when offline and syncs cleanly when network recovers', () => {
    const engine = new MockBackendEngine({ anchorDate: new Date('2026-12-23T04:00:00Z') });
    engine.setOfflineMode(true);
    const parsed = parseHealthInputRuleBased('刚刚又喝了250毫升水', { referenceDate: new Date('2026-12-23T04:00:00Z') });
    const queued = engine.commitCandidates({
      authenticatedUserId: DEMO_USER_LIN_ID,
      candidates: parsed.candidates,
    });
    expect(queued.queuedOffline).toBe(true);
    expect(engine.getOfflineQueueCount(DEMO_USER_LIN_ID)).toBe(1);

    engine.setOfflineMode(false);
    const flushed = engine.flushOfflineQueue(DEMO_USER_LIN_ID);
    expect(flushed.synced).toBe(1);
    expect(flushed.remaining).toBe(0);
  });

  it('enforces production Mini Program apiClient defaults and anonymized public userId', async () => {
    expect(CLOUD_ENV_ID).toBe('');
    expect(ENABLE_DEV_MOCK).toBe(false);
    expect(apiClient.isDevMockActive()).toBe(false);
    await expect(apiClient.ensureAuth()).rejects.toThrow(/CLOUD_ENV_ID/);

    const pub = derivePublicUserId('o_real_user_a');
    expect(pub).toMatch(/^usr_[0-9a-f]+$/);
    expect(pub).not.toBe('o_real_user_a');
  });

  it('exports JSON/CSV, imports deduplicated data, and permanently deletes user data without harming partner', () => {
    const engine = new MockBackendEngine({ anchorDate: new Date('2026-12-23T04:00:00Z') });
    const bundle = engine.exportUserBundle(DEMO_USER_LIN_ID);
    expect(bundle.records.length).toBeGreaterThan(200);

    const csv = engine.exportUserCsv(DEMO_USER_LIN_ID);
    expect(csv.split('\n')[0]).toContain('recordId,localDate,category,metricType');

    const dupImport = engine.importUserJson(DEMO_USER_LIN_ID, bundle);
    expect(dupImport.imported).toBe(0);
    expect(dupImport.skippedDuplicates).toBe(bundle.records.length);

    const suCountBefore = engine.getUserRecords(DEMO_USER_SU_ID).length;
    const delRes = engine.deleteAllUserData(DEMO_USER_LIN_ID);
    expect(delRes.deletedRecords).toBe(bundle.records.length);
    expect(engine.getUserRecords(DEMO_USER_LIN_ID)).toHaveLength(0);
    expect(engine.getUserRecords(DEMO_USER_SU_ID)).toHaveLength(suCountBefore);
    expect(engine.getPartnerSnapshot(DEMO_USER_SU_ID)).toBeNull();
  });
});
