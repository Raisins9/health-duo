import { describe, expect, it } from 'vitest';
import { validateImageExtraction } from '@shared/parser/imageExtractionValidator';

describe('Image screenshot extraction validation and anti-misrecognition', () => {
  it('ignores 7d/yearly averages, separates actual/goal kcal, and ignores total daily energy', () => {
    const res = validateImageExtraction({
      imageType: 'apple_fitness',
      localDate: '2026-12-23',
      blocks: [
        { label: '今日步数', rawText: '8,420 步', value: 8420, unit: '步', contextHint: 'today', metricTypeHint: 'steps' },
        { label: '活动热量', rawText: '420/600 千卡', value: '420/600', unit: 'kcal', contextHint: 'active_energy', metricTypeHint: 'active_energy' },
        { label: '全天总消耗', rawText: '2,350 千卡', value: 2350, unit: 'kcal', contextHint: 'total_energy' },
        { label: '全年平均步数', rawText: '6,812 步', value: 6812, unit: '步', contextHint: 'year_avg', metricTypeHint: 'steps' },
        { label: '7日平均动态热量', rawText: '390 千卡', value: 390, unit: 'kcal', contextHint: '7d_avg', metricTypeHint: 'active_energy' },
        { label: '热量目标', rawText: '600 千卡', value: 600, unit: 'kcal', contextHint: 'goal' },
      ],
    });

    expect(res.acceptedCandidates).toHaveLength(2);
    expect(res.acceptedCandidates.find((c) => c.metricType === 'steps')?.value).toBe(8420);
    expect(res.acceptedCandidates.find((c) => c.metricType === 'active_energy')?.value).toBe(420);
    expect(res.ignoredBlocks).toHaveLength(4);
    expect(res.ignoredBlocks.some((b) => b.reason.includes('平均值'))).toBe(true);
    expect(res.ignoredBlocks.some((b) => b.reason.includes('总消耗'))).toBe(true);
  });

  it('flags duplicate screenshots via fingerprint', () => {
    const blocks = [{ label: '体重', rawText: '95.4 kg', value: 95.4, unit: 'kg', metricTypeHint: 'weight' as const }];
    const first = validateImageExtraction({
      imageType: 'weight_scale',
      localDate: '2026-12-23',
      blocks,
    });
    expect(first.isDuplicate).toBe(false);

    const second = validateImageExtraction({
      imageType: 'weight_scale',
      localDate: '2026-12-23',
      blocks,
      existingFingerprints: new Set([first.fingerprint]),
    });
    expect(second.isDuplicate).toBe(true);
  });
});
