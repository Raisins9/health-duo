import { describe, expect, it, vi } from 'vitest';
import { MockBackendEngine } from '@shared/mock/mockBackendEngine';
import { DEMO_USER_LIN_ID, DEMO_USER_SU_ID } from '@shared/mock/seed90Days';
import { extractHealthInputHybrid, sanitizeTextForLlm } from '@shared/parser/llmExtractor';
import { parseHealthInputRuleBased } from '@shared/parser/ruleParser';
import { CloudAsrSpeechProvider } from '../../miniprogram/services/speechProvider';

describe('Resilience: offline queue, voice denied fallback, AI failure/disabled, export/import/delete', () => {
  it('gracefully falls back to text input when microphone permission is denied', () => {
    const originalWx = (globalThis as Record<string, unknown>).wx;
    const mockRecorder = {
      onStart: vi.fn(),
      onStop: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    (globalThis as Record<string, unknown>).wx = {
      getRecorderManager: () => mockRecorder,
      authorize: ({ fail }: { fail?: () => void }) => fail?.(),
    };

    try {
      const provider = new CloudAsrSpeechProvider();
      expect(provider.isAvailable()).toBe(true);
      const onError = vi.fn();
      expect(() => provider.start({ onError })).not.toThrow();
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0][1]).toBe(true);
      expect(onError.mock.calls[0][0]).toContain('文字输入');
      expect(mockRecorder.start).not.toHaveBeenCalled();
    } finally {
      if (originalWx === undefined) {
        delete (globalThis as Record<string, unknown>).wx;
      } else {
        (globalThis as Record<string, unknown>).wx = originalWx;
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

  it('sanitizes personal info before LLM and falls back to rule parser when AI fails or is disabled', async () => {
    const sanitized = sanitizeTextForLlm('林深在华山医院体检openid:abc12345尿酸551手机13800138000');
    expect(sanitized).not.toContain('林深');
    expect(sanitized).not.toContain('abc12345');
    expect(sanitized).not.toContain('13800138000');
    expect(sanitized).not.toContain('华山医院');

    const disabledRes = await extractHealthInputHybrid(
      '今天早饭吃了个不明能量棒',
      { referenceDate: new Date('2026-12-23T04:00:00Z') },
      { aiEnabled: false, monthlyQuota: 120, usedThisMonth: 0 },
    );
    expect(disabledRes.engine).toBe('rule');
    expect(disabledRes.aiFallbackReason).toContain('已关闭');

    const failedRes = await extractHealthInputHybrid(
      '今天体重九十六点三公斤',
      { referenceDate: new Date('2026-12-23T04:00:00Z') },
      {
        aiEnabled: true,
        monthlyQuota: 120,
        usedThisMonth: 10,
        provider: async () => {
          throw new Error('503 service unavailable');
        },
      },
    );
    expect(failedRes.candidates[0].value).toBe(96.3);
  });

  it('handles quota limit cleanly without losing rule parsing', async () => {
    const quotaRes = await extractHealthInputHybrid(
      '随便说点模糊的话',
      { referenceDate: new Date('2026-12-23T04:00:00Z') },
      { aiEnabled: true, monthlyQuota: 100, usedThisMonth: 100 },
    );
    expect(quotaRes.aiQuotaExceeded).toBe(true);
    expect(quotaRes.engine).toBe('rule_fallback');
  });

  it('exports JSON/CSV, imports deduplicated data, and permanently deletes user data without harming partner', () => {
    const engine = new MockBackendEngine({ anchorDate: new Date('2026-12-23T04:00:00Z') });
    const bundle = engine.exportUserBundle(DEMO_USER_LIN_ID);
    expect(bundle.records.length).toBeGreaterThan(200);

    const csv = engine.exportUserCsv(DEMO_USER_LIN_ID);
    expect(csv.split('\n')[0]).toContain('recordId,localDate,category,metricType');

    // Duplicate import skips existing keys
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
