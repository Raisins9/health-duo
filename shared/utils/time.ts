export const DEFAULT_TIMEZONE = 'Asia/Shanghai';

export function formatLocalDate(date: Date, timeZone: string = DEFAULT_TIMEZONE): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function formatLocalTime(date: Date, timeZone: string = DEFAULT_TIMEZONE): string {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return formatter.format(date);
}

export function getLocalHour(date: Date, timeZone: string = DEFAULT_TIMEZONE): number {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    hour12: false,
  });
  const raw = formatter.format(date);
  const h = Number.parseInt(raw, 10);
  return Number.isNaN(h) ? 12 : h % 24;
}

export function addDaysToLocalDate(localDate: string, deltaDays: number): string {
  const [y, m, d] = localDate.split('-').map((n) => Number.parseInt(n, 10));
  const utc = Date.UTC(y, m - 1, d + deltaDays);
  const dt = new Date(utc);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function diffDaysBetweenLocalDates(startDate: string, endDate: string): number {
  const [sy, sm, sd] = startDate.split('-').map((n) => Number.parseInt(n, 10));
  const [ey, em, ed] = endDate.split('-').map((n) => Number.parseInt(n, 10));
  const ms = Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd);
  return Math.round(ms / 86_400_000);
}

export function getWeekdayIndex(localDate: string): number {
  const [y, m, d] = localDate.split('-').map((n) => Number.parseInt(n, 10));
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
}

export function getWeekdayLabel(localDate: string): string {
  const labels = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return labels[getWeekdayIndex(localDate)];
}

export function formatChineseDateHeader(localDate: string): string {
  const [, m, d] = localDate.split('-').map((n) => Number.parseInt(n, 10));
  return `${m}月${d}日 · ${getWeekdayLabel(localDate)}`;
}

export function getGreetingByHour(hour: number, nickname: string): string {
  if (hour >= 5 && hour < 11) return `早上好，${nickname}`;
  if (hour >= 11 && hour < 14) return `中午好，${nickname}`;
  if (hour >= 14 && hour < 18) return `下午好，${nickname}`;
  if (hour >= 18 && hour < 23) return `晚上好，${nickname}`;
  return `夜深了，${nickname}`;
}

export function buildIsoWithTimezone(
  localDate: string,
  hhmm: string = '12:00',
  timeZone: string = DEFAULT_TIMEZONE,
): string {
  // Resolve offset for Asia/Shanghai and general IANA zones without relying on container local TZ
  const [y, m, d] = localDate.split('-').map((n) => Number.parseInt(n, 10));
  const [hh, mm] = hhmm.split(':').map((n) => Number.parseInt(n, 10));
  const approxUtc = new Date(Date.UTC(y, m - 1, d, hh, mm, 0));
  const offsetParts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    timeZoneName: 'longOffset',
  }).formatToParts(approxUtc);
  const tzName = offsetParts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT+08:00';
  const offsetMatch = tzName.match(/GMT([+-]\d{2}:\d{2})/);
  const offset = offsetMatch ? offsetMatch[1] : tzName === 'GMT' ? '+00:00' : '+08:00';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${localDate}T${pad(hh)}:${pad(mm)}:00${offset}`;
}

export function generateDateRange(endLocalDate: string, days: number): string[] {
  const result: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    result.push(addDaysToLocalDate(endLocalDate, -i));
  }
  return result;
}
