import { DEFAULT_TIMEZONE, addDaysToLocalDate, formatLocalDate } from '../utils/time';

export interface ResolvedDateResult {
  localDate: string;
  label: string;
  confidence: number;
}

export function resolveRelativeDate(
  text: string,
  referenceDate: Date = new Date(),
  timeZone: string = DEFAULT_TIMEZONE,
): ResolvedDateResult {
  const today = formatLocalDate(referenceDate, timeZone);

  // Explicit YYYY-MM-DD or YYYY年M月D日
  const isoMatch = text.match(/(\d{4})[-年/](\d{1,2})[-月/](\d{1,2})日?/);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, '0');
    const d = isoMatch[3].padStart(2, '0');
    return { localDate: `${y}-${m}-${d}`, label: `${y}-${m}-${d}`, confidence: 0.99 };
  }

  // Explicit M月D日
  const mdMatch = text.match(/(?:^|[^\d])(\d{1,2})月(\d{1,2})[日号]/);
  if (mdMatch) {
    const currentYear = today.slice(0, 4);
    const m = mdMatch[1].padStart(2, '0');
    const d = mdMatch[2].padStart(2, '0');
    return { localDate: `${currentYear}-${m}-${d}`, label: `${m}月${d}日`, confidence: 0.9 };
  }

  if (/大前天/.test(text)) {
    return { localDate: addDaysToLocalDate(today, -3), label: '大前天', confidence: 0.95 };
  }
  if (/前天/.test(text)) {
    return { localDate: addDaysToLocalDate(today, -2), label: '前天', confidence: 0.95 };
  }
  if (/昨天|昨日/.test(text)) {
    return { localDate: addDaysToLocalDate(today, -1), label: '昨天', confidence: 0.96 };
  }
  if (/今天|今日|刚刚|刚才|早上|今早|中午|午饭|晚饭|晚上/.test(text)) {
    return { localDate: today, label: '今天', confidence: 0.95 };
  }

  return { localDate: today, label: '今天', confidence: 0.85 };
}

/**
 * Resolve cross-midnight sleep duration (e.g. "昨晚十二点半睡的，早上八点起床").
 * Sleep belongs to the wake-up date (typically today).
 */
export function calculateCrossMidnightSleep(
  bedHour: number,
  bedMinute: number,
  wakeHour: number,
  wakeMinute: number,
): { durationMinutes: number; crossMidnight: boolean; bedTime: string; wakeTime: string } {
  const pad = (n: number) => String(n).padStart(2, '0');
  const bedTotal = bedHour * 60 + bedMinute;
  const wakeTotal = wakeHour * 60 + wakeMinute;

  let duration = wakeTotal - bedTotal;
  let crossMidnight = false;
  if (duration <= 0) {
    duration += 24 * 60;
    crossMidnight = true;
  } else if ((bedHour >= 18 || bedHour < 6) && wakeHour < 12) {
    crossMidnight = true;
  }

  return {
    durationMinutes: duration,
    crossMidnight,
    bedTime: `${pad(bedHour)}:${pad(bedMinute)}`,
    wakeTime: `${pad(wakeHour)}:${pad(wakeMinute)}`,
  };
}
