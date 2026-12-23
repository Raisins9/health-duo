import { describe, expect, it } from 'vitest';
import {
  normalizeChineseClockTime,
  parseChineseNumber,
  parseDurationToMinutes,
} from '@shared/parser/chineseNumber';

describe('Chinese number, clock time, and duration parsing', () => {
  it('parses decimal and integer Chinese numbers accurately', () => {
    expect(parseChineseNumber('九十六点三')).toBeCloseTo(96.3, 2);
    expect(parseChineseNumber('八千三百')).toBe(8300);
    expect(parseChineseNumber('八千三')).toBe(8300);
    expect(parseChineseNumber('两')).toBe(2);
    expect(parseChineseNumber('一百二十八')).toBe(128);
    expect(parseChineseNumber('七十八')).toBe(78);
    expect(parseChineseNumber('五百五十一')).toBe(551);
    expect(parseChineseNumber('五五一')).toBe(551);
    expect(parseChineseNumber('四十五')).toBe(45);
    expect(parseChineseNumber('95.8')).toBeCloseTo(95.8, 2);
  });

  it('parses spoken durations in hours and minutes', () => {
    expect(parseDurationToMinutes('四十五分钟')).toBe(45);
    expect(parseDurationToMinutes('二十分钟')).toBe(20);
    expect(parseDurationToMinutes('一个半小时')).toBe(90);
    expect(parseDurationToMinutes('半小时')).toBe(30);
    expect(parseDurationToMinutes('1小时20分')).toBe(80);
    expect(parseDurationToMinutes('两小时')).toBe(120);
  });

  it('normalizes Chinese clock times across night and morning', () => {
    expect(normalizeChineseClockTime('十二', '半', '昨晚')).toEqual({ hour: 0, minute: 30 });
    expect(normalizeChineseClockTime('八', undefined, '早上')).toEqual({ hour: 8, minute: 0 });
    expect(normalizeChineseClockTime('十一', '二十', '晚上')).toEqual({ hour: 23, minute: 20 });
  });
});
