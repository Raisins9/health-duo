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

  it('uses WechatSI plugin automatically when requirePlugin("WechatSI") is available and guides keyboard voice on permission denial', () => {
    const originalRequirePlugin = (globalThis as Record<string, unknown>).requirePlugin;
    const mockManager: Record<string, any> = {
      start: vi.fn(),
      stop: vi.fn(),
    };
    (globalThis as Record<string, unknown>).requirePlugin = (name: string) =>
      name === 'WechatSI' ? { getRecordRecognitionManager: () => mockManager } : null;

    try {
      const si = new WechatSISpeechProvider();
      expect(si.isAvailable()).toBe(true);
      const onError = vi.fn();
      si.start({ onError });
      expect(mockManager.start).toHaveBeenCalledWith({ lang: 'zh_CN', duration: 60000 });
      // Simulate permission denied error from plugin
      mockManager.onError({ retcode: -30001, msg: 'auth denied' });
      expect(onError).toHaveBeenCalledWith(expect.stringContaining('手机键盘自带语音'), true);
    } finally {
      if (originalRequirePlugin === undefined) {
        delete (globalThis as Record<string, unknown>).requirePlugin;
      } else {
        (globalThis as Record<string, unknown>).requirePlugin = originalRequirePlugin;
      }
    }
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
