const TOKYO_OFFSET_MS = 9 * 60 * 60 * 1000;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export interface TokyoParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number;
}

export function floorToMinute(value: Date | string): Date {
  const date = typeof value === 'string' ? new Date(value) : value;
  return new Date(Math.floor(date.getTime() / MINUTE_MS) * MINUTE_MS);
}

export function tokyoParts(value: Date | string): TokyoParts {
  const date = typeof value === 'string' ? new Date(value) : value;
  const shifted = new Date(date.getTime() + TOKYO_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    weekday: shifted.getUTCDay(),
  };
}

export function tokyoLocalToUtc(date: string, time: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
    throw new Error('日付または時刻の形式が正しくありません');
  }
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    throw new Error('日付または時刻の値が正しくありません');
  }
  const utc = new Date(Date.UTC(year, month - 1, day, hour - 9, minute));
  const parts = tokyoParts(utc);
  if (
    parts.year !== year ||
    parts.month !== month ||
    parts.day !== day ||
    parts.hour !== hour ||
    parts.minute !== minute
  ) {
    throw new Error('存在しない日付です');
  }
  return utc.toISOString();
}

export function toTokyoInput(value: string): { date: string; time: string } {
  const parts = tokyoParts(value);
  return {
    date: `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`,
    time: `${pad(parts.hour)}:${pad(parts.minute)}`,
  };
}

export function calendarDayDifference(from: Date | string, to: Date | string): number {
  const fromParts = tokyoParts(from);
  const toParts = tokyoParts(to);
  const fromDay = Date.UTC(fromParts.year, fromParts.month - 1, fromParts.day);
  const toDay = Date.UTC(toParts.year, toParts.month - 1, toParts.day);
  return Math.round((toDay - fromDay) / DAY_MS);
}

export function tokyoDayAt(value: Date | string, daysFrom: number, hour: number, minute = 0): Date {
  const parts = tokyoParts(value);
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day + daysFrom, hour - 9, minute));
}

export function addMinutes(value: Date | string, minutes: number): Date {
  const date = typeof value === 'string' ? new Date(value) : value;
  return new Date(date.getTime() + minutes * MINUTE_MS);
}

export function formatTokyoDateTime(value: Date | string, includeWeekday = true): string {
  const parts = tokyoParts(value);
  const weekday = ['日', '月', '火', '水', '木', '金', '土'][parts.weekday];
  return includeWeekday
    ? `${parts.month}月${parts.day}日（${weekday}） ${pad(parts.hour)}:${pad(parts.minute)}`
    : `${parts.month}月${parts.day}日 ${pad(parts.hour)}:${pad(parts.minute)}`;
}

export function formatTokyoListDateTime(value: Date | string, now = new Date()): string {
  const parts = tokyoParts(value);
  const current = tokyoParts(now);
  const year = parts.year === current.year ? '' : `${parts.year}年`;
  return `${year}${parts.month}月${parts.day}日 ${pad(parts.hour)}:${pad(parts.minute)}`;
}

export function isFutureMinute(scheduledAt: string, now: Date): boolean {
  return floorToMinute(scheduledAt).getTime() > floorToMinute(now).getTime();
}

export function nowIso(now = new Date()): string {
  return floorToMinute(now).toISOString();
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

