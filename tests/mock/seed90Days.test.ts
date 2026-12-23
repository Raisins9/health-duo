import { describe, expect, it } from 'vitest';
import { DEMO_USER_LIN_ID, DEMO_USER_SU_ID, createSeedState } from '@shared/mock/seed90Days';

describe('90-day synthetic dataset', () => {
  it('generates continuous 90 days of synthetic records for both users without real personal data', () => {
    const seed = createSeedState(new Date('2026-12-23T08:00:00Z'));
    const linRecords = seed.records.filter((r) => r.ownerId === DEMO_USER_LIN_ID);
    const suRecords = seed.records.filter((r) => r.ownerId === DEMO_USER_SU_ID);

    const linDates = new Set(linRecords.map((r) => r.localDate));
    const suDates = new Set(suRecords.map((r) => r.localDate));

    expect(linDates.size).toBe(90);
    expect(suDates.size).toBe(90);
    expect(linRecords.some((r) => r.metricType === 'device_worn' && r.value === false)).toBe(true);
    expect(linRecords.filter((r) => r.category === 'lab').length).toBeGreaterThanOrEqual(20);
    expect(suRecords.some((r) => r.localDate === seed.todayDate && r.metricType === 'weight')).toBe(false);
    expect(JSON.stringify(seed.records)).toContain('合成示例医院');
  });
});
