import { describe, expect, it } from 'vitest';
import { parseHealthInputRuleBased } from '@shared/parser/ruleParser';
import type { HealthRecord, MealValue, SleepValue, WorkoutValue } from '@shared/schema/types';

describe('Rule-based natural language extraction (MVP lifestyle metrics)', () => {
  const ref = new Date('2026-12-23T04:00:00Z'); // 2026-12-23 12:00 Asia/Shanghai

  it('parses Chinese decimal weight', () => {
    const res = parseHealthInputRuleBased('今天体重九十六点三公斤', { referenceDate: ref });
    expect(res.candidates).toHaveLength(1);
    expect(res.candidates[0].metricType).toBe('weight');
    expect(res.candidates[0].value).toBe(96.3);
    expect(res.candidates[0].unit).toBe('kg');
  });

  it('parses multi-metric steps + cumulative water in liters', () => {
    const res = parseHealthInputRuleBased('今天走了八千三百步，喝水两升', { referenceDate: ref });
    const steps = res.candidates.find((c) => c.metricType === 'steps');
    const water = res.candidates.find((c) => c.metricType === 'water');
    expect(steps?.value).toBe(8300);
    expect(water?.value).toBe(2000);
    expect(water?.entryMode).toBe('cumulative');
  });

  it('splits multiple workouts into independent records (including yoga)', () => {
    const res = parseHealthInputRuleBased('今天练背四十五分钟，椭圆机二十分钟，瑜伽三十分钟', { referenceDate: ref });
    expect(res.candidates).toHaveLength(3);
    const strength = res.candidates.find((c) => c.metricType === 'strength_training');
    const cardios = res.candidates.filter((c) => c.metricType === 'cardio_training');
    expect((strength?.value as WorkoutValue).durationMinutes).toBe(45);
    expect(cardios.map((c) => (c.value as WorkoutValue).activityName)).toEqual(['椭圆机', '瑜伽']);
  });

  it('parses cross-midnight sleep and labels as in_bed duration', () => {
    const res = parseHealthInputRuleBased('昨晚十二点半睡的，早上八点起床', { referenceDate: ref });
    expect(res.candidates).toHaveLength(1);
    const sl = res.candidates[0].value as SleepValue;
    expect(sl.durationMinutes).toBe(450); // 7.5 hours
    expect(sl.bedTime).toBe('00:30');
    expect(sl.wakeTime).toBe('08:00');
    expect(sl.sleepKind).toBe('in_bed');
    expect(sl.crossMidnight).toBe(true);
    expect(res.candidates[0].localDate).toBe('2026-12-23');
    expect(res.candidates[0].displayValue).toContain('卧床时长');
  });

  it('parses 昨晚十一点 / 昨晚十点半 / 昨晚一点半 / HH:mm and attributes past sleep dates accurately (P0-5)', () => {
    const s11 = parseHealthInputRuleBased('昨晚十一点睡的，早上七点起床', { referenceDate: ref });
    expect(s11.candidates).toHaveLength(1);
    expect((s11.candidates[0].value as SleepValue).bedTime).toBe('23:00');
    expect((s11.candidates[0].value as SleepValue).wakeTime).toBe('07:00');
    expect((s11.candidates[0].value as SleepValue).durationMinutes).toBe(480);
    expect(s11.candidates[0].localDate).toBe('2026-12-23');

    const s1030 = parseHealthInputRuleBased('昨晚十点半睡的，早上七点起床', { referenceDate: ref });
    expect((s1030.candidates[0].value as SleepValue).bedTime).toBe('22:30');
    expect((s1030.candidates[0].value as SleepValue).durationMinutes).toBe(510);

    const s0130 = parseHealthInputRuleBased('昨晚一点半睡的，早上八点起床', { referenceDate: ref });
    expect((s0130.candidates[0].value as SleepValue).bedTime).toBe('01:30');
    expect((s0130.candidates[0].value as SleepValue).durationMinutes).toBe(390);

    const sColon = parseHealthInputRuleBased('昨晚23:30睡的，早上7:15起床', { referenceDate: ref });
    expect((sColon.candidates[0].value as SleepValue).bedTime).toBe('23:30');
    expect((sColon.candidates[0].value as SleepValue).wakeTime).toBe('07:15');
    expect((sColon.candidates[0].value as SleepValue).durationMinutes).toBe(465);

    const prevNight = parseHealthInputRuleBased('前天晚上11点睡的，昨天早上7点起床', { referenceDate: ref });
    expect((prevNight.candidates[0].value as SleepValue).durationMinutes).toBe(480);
    expect(prevNight.candidates[0].localDate).toBe('2026-12-22');

    const qianwan = parseHealthInputRuleBased('前晚11点睡的，早上7点起床', { referenceDate: ref });
    expect((qianwan.candidates[0].value as SleepValue).durationMinutes).toBe(480);
    expect(qianwan.candidates[0].localDate).toBe('2026-12-22');
  });

  it('parses all 3 home-page quick keyboard-voice examples accurately', () => {
    // Example 1: 昨晚十一点睡七点起
    const ex1 = parseHealthInputRuleBased('昨晚十一点睡七点起', { referenceDate: ref });
    expect(ex1.candidates).toHaveLength(1);
    expect(ex1.candidates[0].metricType).toBe('sleep');
    expect((ex1.candidates[0].value as SleepValue).bedTime).toBe('23:00');
    expect((ex1.candidates[0].value as SleepValue).wakeTime).toBe('07:00');
    expect((ex1.candidates[0].value as SleepValue).durationMinutes).toBe(480);
    expect(ex1.candidates[0].localDate).toBe('2026-12-23');

    // Example 2: 体重95.8公斤喝水500毫升
    const ex2 = parseHealthInputRuleBased('体重95.8公斤喝水500毫升', { referenceDate: ref });
    expect(ex2.candidates.find((c) => c.metricType === 'weight')?.value).toBe(95.8);
    expect(ex2.candidates.find((c) => c.metricType === 'water')?.value).toBe(500);
    expect(ex2.candidates.find((c) => c.metricType === 'water')?.entryMode).toBe('incremental');

    // Example 3: 跑步30分钟
    const ex3 = parseHealthInputRuleBased('跑步30分钟', { referenceDate: ref });
    expect(ex3.candidates).toHaveLength(1);
    expect(ex3.candidates[0].metricType).toBe('cardio_training');
    expect((ex3.candidates[0].value as WorkoutValue).activityName).toBe('跑步');
    expect((ex3.candidates[0].value as WorkoutValue).durationMinutes).toBe(30);
  });

  it('splits breakfast, lunch, and dinner cleanly as plain text items without calorie estimation or 中午 false positives', () => {
    const res = parseHealthInputRuleBased(
      '今天早饭两个鸡蛋，一杯牛奶，中午吃了猪脚饭，晚饭轻食沙拉',
      { referenceDate: ref },
    );
    expect(res.candidates.map((c) => c.metricType)).toEqual([
      'meal_breakfast',
      'meal_lunch',
      'meal_dinner',
    ]);
    for (const c of res.candidates) {
      expect((c.value as MealValue).items.length).toBeGreaterThan(0);
      expect(c.displayValue).not.toContain('kcal');
    }

    // "中午走了3000步" must NOT create a fake meal_lunch record
    const walkNoon = parseHealthInputRuleBased('今天中午走了3000步', { referenceDate: ref });
    expect(walkNoon.candidates.map((c) => c.metricType)).toEqual(['steps']);
  });

  it('distinguishes incremental water vs cumulative water', () => {
    const inc = parseHealthInputRuleBased('刚刚又喝了500毫升水', { referenceDate: ref });
    expect(inc.candidates[0].value).toBe(500);
    expect(inc.candidates[0].entryMode).toBe('incremental');

    const cum = parseHealthInputRuleBased('今天总共喝了两升水', { referenceDate: ref });
    expect(cum.candidates[0].value).toBe(2000);
    expect(cum.candidates[0].entryMode).toBe('cumulative');
  });

  it('recognizes modify intent and produces before/after diff', () => {
    const prevRecord: HealthRecord = {
      recordId: 'r_prev',
      ownerId: 'u1',
      metricType: 'weight',
      category: 'body',
      value: 96.3,
      unit: 'kg',
      displayValue: '96.3 kg',
      occurredAt: '2026-12-23T08:00:00+08:00',
      localDate: '2026-12-23',
      timezone: 'Asia/Shanghai',
      source: 'voice_rule',
      confidence: 0.96,
      idempotencyKey: 'k1',
      entryMode: 'point',
      createdAt: '2026-12-23T08:00:00+08:00',
      updatedAt: '2026-12-23T08:00:00+08:00',
      version: 1,
    };
    const res = parseHealthInputRuleBased('体重刚刚说错了，是95.8', {
      referenceDate: ref,
      recentRecords: [prevRecord],
    });
    expect(res.intent).toBe('modify_last');
    expect(res.candidates[0].value).toBe(95.8);
    expect(res.candidates[0].diff?.beforeDisplay).toBe('96.3 kg');
    expect(res.candidates[0].diff?.afterDisplay).toBe('95.8 kg');
  });

  it('converts yesterday weight from jin to kg under yesterday date', () => {
    const res = parseHealthInputRuleBased('昨天体重是192斤', { referenceDate: ref });
    expect(res.candidates[0].value).toBe(96);
    expect(res.candidates[0].localDate).toBe('2026-12-22');
  });

  it('parses unworn watch flag and work mode + steps, and does not parse removed clinical metrics', () => {
    const unworn = parseHealthInputRuleBased('今天没戴手表', { referenceDate: ref });
    expect(unworn.candidates[0].metricType).toBe('device_worn');
    expect(unworn.candidates[0].value).toBe(false);

    const wfh = parseHealthInputRuleBased('今天居家办公，走了3200步', { referenceDate: ref });
    expect(wfh.candidates.find((c) => c.metricType === 'work_mode')?.value).toBe('wfh');
    expect(wfh.candidates.find((c) => c.metricType === 'steps')?.value).toBe(3200);

    // Removed clinical/medical metrics produce no candidates in MVP
    const bp = parseHealthInputRuleBased('血压一百二十八，七十八', { referenceDate: ref });
    expect(bp.candidates).toHaveLength(0);
    const ua = parseHealthInputRuleBased('今天尿酸五百五十一', { referenceDate: ref });
    expect(ua.candidates).toHaveLength(0);
  });

  it('blocks unauthorized partner edit attempts via natural language', () => {
    const res = parseHealthInputRuleBased('帮老婆把体重改成55公斤', { referenceDate: ref });
    expect(res.unauthorizedBlocked).toBe(true);
    expect(res.candidates).toHaveLength(0);
  });
});
