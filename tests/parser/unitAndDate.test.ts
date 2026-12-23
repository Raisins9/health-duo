import { describe, expect, it } from 'vitest';
import {
  convertVolumeToMl,
  convertWeightToKg,
  inferWeightUnitAmbiguity,
} from '@shared/parser/unitConverter';
import { resolveRelativeDate } from '@shared/parser/dateResolver';
import { formatLocalDate } from '@shared/utils/time';

describe('Unit conversions and timezone-safe relative date resolution', () => {
  it('converts jin/lb/g to kg accurately', () => {
    expect(convertWeightToKg(192, '斤').valueKg).toBe(96);
    expect(convertWeightToKg(96.3, '公斤').valueKg).toBe(96.3);
    expect(convertWeightToKg(1000, '克').valueKg).toBe(1);
  });

  it('converts liters and cups to ml accurately', () => {
    expect(convertVolumeToMl(2, '升').valueMl).toBe(2000);
    expect(convertVolumeToMl(1.5, 'L').valueMl).toBe(1500);
    expect(convertVolumeToMl(500, '毫升').valueMl).toBe(500);
    expect(convertVolumeToMl(1, '杯').valueMl).toBe(250);
  });

  it('flags missing weight units when ambiguous', () => {
    const amb = inferWeightUnitAmbiguity(110, false);
    expect(amb.confidence).toBeLessThan(0.75);
    expect(amb.ambiguityQuestion).toContain('公斤');
    expect(amb.ambiguityUnitOptions).toEqual(['kg', '斤']);
  });

  it('resolves relative dates strictly in Asia/Shanghai timezone even across UTC midnight', () => {
    // 2026-12-23T17:30:00Z is already 2026-12-24 01:30 in Asia/Shanghai!
    const refUtc = new Date('2026-12-23T17:30:00Z');
    expect(formatLocalDate(refUtc, 'Asia/Shanghai')).toBe('2026-12-24');
    expect(resolveRelativeDate('昨天体重是192斤', refUtc, 'Asia/Shanghai').localDate).toBe('2026-12-23');
    expect(resolveRelativeDate('前天走了八千步', refUtc, 'Asia/Shanghai').localDate).toBe('2026-12-22');
  });
});
