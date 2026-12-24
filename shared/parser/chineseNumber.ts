const DIGIT_MAP: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  壹: 1,
  二: 2,
  两: 2,
  俩: 2,
  贰: 2,
  三: 3,
  叁: 3,
  四: 4,
  肆: 4,
  五: 5,
  伍: 5,
  六: 6,
  陆: 6,
  七: 7,
  柒: 7,
  八: 8,
  捌: 8,
  九: 9,
  玖: 9,
};

const UNIT_MAP: Record<string, number> = {
  十: 10,
  拾: 10,
  百: 100,
  佰: 100,
  千: 1000,
  仟: 1000,
  万: 10000,
};

/**
 * Parse a Chinese or Arabic numeric string (e.g. "九十六点三", "八千三", "八千三百", "两", "128", "500").
 */
export function parseChineseNumber(raw: string): number | null {
  const s = raw.trim().replace(/\s+/g, '');
  if (!s) return null;

  // Direct Arabic number
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const val = Number.parseFloat(s);
    return Number.isNaN(val) ? null : val;
  }

  // Handle "点" decimal separator (e.g. 九十六点三 or 96点3)
  const dotParts = s.split(/[点.]/);
  if (dotParts.length > 2) return null;

  const intVal = parseChineseInteger(dotParts[0]);
  if (intVal === null) return null;

  if (dotParts.length === 1) return intVal;

  const fracRaw = dotParts[1];
  if (!fracRaw) return intVal;
  let fracStr = '';
  for (const ch of fracRaw) {
    if (/\d/.test(ch)) {
      fracStr += ch;
    } else if (ch in DIGIT_MAP) {
      fracStr += String(DIGIT_MAP[ch]);
    } else {
      return null;
    }
  }
  const result = Number.parseFloat(`${intVal}.${fracStr}`);
  return Number.isNaN(result) ? null : result;
}

function parseChineseInteger(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number.parseInt(s, 10);

  // Colloquial "八千三" -> 8300, "三百五" -> 350, "一千二" -> 1200
  const colloquialMatch = s.match(/^([一二两三四五六七八九\d]+)(万|千|百)([一二两三四五六七八九\d])$/);
  if (colloquialMatch) {
    const head = parseChineseInteger(colloquialMatch[1]);
    const unit = UNIT_MAP[colloquialMatch[2]];
    const tailDigit = /\d/.test(colloquialMatch[3])
      ? Number.parseInt(colloquialMatch[3], 10)
      : DIGIT_MAP[colloquialMatch[3]];
    if (head !== null && tailDigit !== undefined) {
      return head * unit + tailDigit * (unit / 10);
    }
  }

  // Pure digit-by-digit reading like "五五一" -> 551, "一二八" -> 128
  if ([...s].every((ch) => ch in DIGIT_MAP || /\d/.test(ch))) {
    const digits = [...s].map((ch) => (/\d/.test(ch) ? ch : String(DIGIT_MAP[ch]))).join('');
    return Number.parseInt(digits, 10);
  }

  let total = 0;
  let section = 0;
  let current = 0;
  let hasAny = false;

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (/\d/.test(ch)) {
      current = current * 10 + Number.parseInt(ch, 10);
      hasAny = true;
    } else if (ch in DIGIT_MAP) {
      current = DIGIT_MAP[ch];
      hasAny = true;
    } else if (ch in UNIT_MAP) {
      const unit = UNIT_MAP[ch];
      hasAny = true;
      if (unit === 10000) {
        section = (section + current) * unit;
        total += section;
        section = 0;
        current = 0;
      } else {
        if (current === 0 && (unit === 10 || i === 0)) {
          current = 1;
        }
        section += current * unit;
        current = 0;
      }
    } else {
      return null;
    }
  }

  if (!hasAny) return null;
  return total + section + current;
}

/**
 * Convert common Chinese spoken number expressions inside a full sentence into Arabic digits
 * while leaving ambiguous contexts intact.
 */
export function normalizeChineseClockTime(
  hourRaw: string,
  minuteRaw?: string,
  period?: string,
): { hour: number; minute: number } | null {
  const h = parseChineseNumber(hourRaw);
  if (h === null || h < 0 || h > 24) return null;
  let minute = 0;
  if (minuteRaw) {
    if (minuteRaw === '半') {
      minute = 30;
    } else if (minuteRaw === '一刻' || minuteRaw === '一十五') {
      minute = 15;
    } else if (minuteRaw === '三刻') {
      minute = 45;
    } else {
      const parsedMin = parseChineseNumber(minuteRaw.replace(/分$/, ''));
      if (parsedMin === null || parsedMin < 0 || parsedMin >= 60) return null;
      minute = Math.round(parsedMin);
    }
  }

  let hour = Math.round(h);
  if (period) {
    const isNightBedPeriod =
      period.includes('昨晚') ||
      period.includes('前晚') ||
      period.includes('晚上') ||
      period.includes('夜');
    if (isNightBedPeriod) {
      if (hour === 12) {
        hour = 0;
      } else if (hour >= 6 && hour < 12) {
        // e.g. "昨晚十一点" -> 23:00, "昨晚十点半" -> 22:30, "晚上九点" -> 21:00
        // Keep 1..5 as post-midnight (e.g. "昨晚一点半睡" -> 01:30)
        hour += 12;
      }
    } else if ((period.includes('下午') || period.includes('傍晚')) && hour >= 1 && hour < 12) {
      hour += 12;
    } else if ((period.includes('凌晨') || period.includes('半夜')) && hour === 12) {
      hour = 0;
    } else if (period.includes('早上') && hour === 12) {
      hour = 12;
    }
  }
  return { hour: hour % 24, minute };
}

/**
 * Parse spoken duration like "四十五分钟", "一个半小时", "1小时20分", "两小时", "半小时".
 */
export function parseDurationToMinutes(raw: string): number | null {
  const s = raw.trim().replace(/个/g, '').replace(/\s+/g, '');
  if (!s) return null;

  if (s === '半小时' || s === '半钟头') return 30;

  // "一个半小时" -> "一半小时"
  const oneAndHalf = s.match(/^([一二两三四五六七八九十\d]+)(?:小时|钟头)?半(?:小时|钟头)?$/);
  if (oneAndHalf && s.includes('半') && (s.includes('小时') || s.includes('钟头'))) {
    const hours = parseChineseNumber(oneAndHalf[1]);
    if (hours !== null) return Math.round(hours * 60 + 30);
  }

  // Combined "1小时20分钟" or "一小时二十分"
  const combo = s.match(/^([一二两三四五六七八九十百\d.]+)(?:小时|钟头)([一二两三四五六七八九十\d]+)(?:分钟|分)?$/);
  if (combo) {
    const hours = parseChineseNumber(combo[1]);
    const mins = parseChineseNumber(combo[2]);
    if (hours !== null && mins !== null) {
      return Math.round(hours * 60 + mins);
    }
  }

  // Pure hours
  const hoursOnly = s.match(/^([一二两三四五六七八九十百点.\d]+)(?:小时|钟头|h)$/i);
  if (hoursOnly) {
    const hours = parseChineseNumber(hoursOnly[1]);
    if (hours !== null) return Math.round(hours * 60);
  }

  // Pure minutes
  const minsOnly = s.match(/^([一二两三四五六七八九十百点.\d]+)(?:分钟|分|min|m)$/i);
  if (minsOnly) {
    const mins = parseChineseNumber(minsOnly[1]);
    if (mins !== null) return Math.round(mins);
  }

  return null;
}

export const CN_NUM_PATTERN = '[零〇一二两俩三四五六七八九十百千万点\\d.]+';
