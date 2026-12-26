import { addMinutes, floorToMinute, isFutureMinute, tokyoLocalToUtc, tokyoParts } from './time';

export interface ParsedReminderDateTime {
  scheduledAt: string;
  interpretation: string;
}

export class DateTimeParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DateTimeParseError';
  }
}

const WEEKDAYS: Record<string, number> = {
  日: 0,
  月: 1,
  火: 2,
  水: 3,
  木: 4,
  金: 5,
  土: 6,
};

export function normalizeDateTimeInput(value: string): string {
  return value.trim().replace(/[\s\u3000]+/g, ' ');
}

export function parseReminderDateTime(value: string, now = new Date()): ParsedReminderDateTime {
  const input = normalizeDateTimeInput(value);
  if (!input) throw new DateTimeParseError('予定日時を入力してください');

  const current = tokyoParts(floorToMinute(now));
  let scheduledAt: string | null = null;

  const fullDate = input.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})(?: (\d{1,2}):(\d{2}))?$/);
  if (fullDate) {
    scheduledAt = createTokyoDateTime(
      Number(fullDate[1]),
      Number(fullDate[2]),
      Number(fullDate[3]),
      timeParts(fullDate[4], fullDate[5]),
    );
  }

  const japaneseFullDate = !scheduledAt && input.match(/^(\d{4}) ?年 ?(\d{1,2}) ?月 ?(\d{1,2}) ?日(?: ?(?:の ?)?(\d{1,2}):(\d{2}))?$/);
  if (japaneseFullDate) {
    scheduledAt = createTokyoDateTime(
      Number(japaneseFullDate[1]),
      Number(japaneseFullDate[2]),
      Number(japaneseFullDate[3]),
      timeParts(japaneseFullDate[4], japaneseFullDate[5]),
    );
  }

  const partialDate = !scheduledAt && input.match(/^(\d{1,2})\/(\d{1,2})(?: (\d{1,2}):(\d{2}))?$/);
  if (partialDate) {
    scheduledAt = createTokyoDateTime(
      current.year,
      Number(partialDate[1]),
      Number(partialDate[2]),
      timeParts(partialDate[3], partialDate[4]),
    );
  }
  const japanesePartialDate = !scheduledAt && input.match(/^(\d{1,2}) ?月 ?(\d{1,2}) ?日(?: ?(?:の ?)?(\d{1,2}):(\d{2}))?$/);
  if (japanesePartialDate) {
    scheduledAt = createTokyoDateTime(
      current.year,
      Number(japanesePartialDate[1]),
      Number(japanesePartialDate[2]),
      timeParts(japanesePartialDate[3], japanesePartialDate[4]),
    );
  }

  const timeOnly = !scheduledAt && input.match(/^(\d{1,2}):(\d{2})$/);
  if (timeOnly) {
    scheduledAt = nextClockOccurrence(current, timeParts(timeOnly[1], timeOnly[2]), now);
  }

  const japaneseTimeOnly = !scheduledAt && input.match(/^(\d{1,2}) ?時(?: ?(\d{1,2}) ?分)?$/);
  if (japaneseTimeOnly) {
    scheduledAt = nextClockOccurrence(current, timeParts(japaneseTimeOnly[1], japaneseTimeOnly[2] ?? '0'), now);
  }

  const elapsedHoursAndMinutes = !scheduledAt && input.match(/^([1-9]\d*) ?時間 ?([1-9]\d*) ?分後$/);
  if (elapsedHoursAndMinutes) {
    scheduledAt = addMinutes(floorToMinute(now), Number(elapsedHoursAndMinutes[1]) * 60 + Number(elapsedHoursAndMinutes[2])).toISOString();
  }

  const elapsed = !scheduledAt && input.match(/^([1-9]\d*) ?(分|時間)後$/);
  if (elapsed) {
    const minutes = Number(elapsed[1]) * (elapsed[2] === '時間' ? 60 : 1);
    scheduledAt = addMinutes(floorToMinute(now), minutes).toISOString();
  }

  const relative = !scheduledAt && input.match(/^(今日|明日|明後日|明明後日)(?: ?(?:の ?)?(\d{1,2}):(\d{2}))?$/);
  if (relative) {
    const days = relative[1] === '今日' ? 0 : relative[1] === '明日' ? 1 : relative[1] === '明後日' ? 2 : 3;
    const target = addCalendarDays(current.year, current.month, current.day, days);
    scheduledAt = createTokyoDateTime(target.year, target.month, target.day, timeParts(relative[2], relative[3]));
  }

  const relativeCalendar = !scheduledAt && input.match(/^([1-9]\d*) ?(日|週間)後(?: ?(?:の ?)?(\d{1,2}):(\d{2}))?$/);
  if (relativeCalendar) {
    const days = Number(relativeCalendar[1]) * (relativeCalendar[2] === '週間' ? 7 : 1);
    const target = addCalendarDays(current.year, current.month, current.day, days);
    scheduledAt = createTokyoDateTime(target.year, target.month, target.day, timeParts(relativeCalendar[3], relativeCalendar[4]));
  }

  const relativeMonthDay = !scheduledAt && input.match(/^(今月|来月|再来月) ?(\d{1,2}) ?日(?: ?(?:の ?)?(\d{1,2}):(\d{2}))?$/);
  if (relativeMonthDay) {
    const monthOffset = relativeMonthDay[1] === '今月' ? 0 : relativeMonthDay[1] === '来月' ? 1 : 2;
    const target = addCalendarMonths(current.year, current.month, monthOffset);
    scheduledAt = createTokyoDateTime(target.year, target.month, Number(relativeMonthDay[2]), timeParts(relativeMonthDay[3], relativeMonthDay[4]));
  }

  const monthEnd = !scheduledAt && input.match(/^(今月|来月)末(?: ?(?:の ?)?(\d{1,2}):(\d{2}))?$/);
  if (monthEnd) {
    const target = addCalendarMonths(current.year, current.month, monthEnd[1] === '来月' ? 1 : 0);
    scheduledAt = createTokyoDateTime(target.year, target.month, lastDayOfMonth(target.year, target.month), timeParts(monthEnd[2], monthEnd[3]));
  }

  const dayOnly = !scheduledAt && input.match(/^(\d{1,2}) ?日(?: ?(?:の ?)?(\d{1,2}):(\d{2}))?$/);
  if (dayOnly) {
    const day = Number(dayOnly[1]);
    const time = timeParts(dayOnly[2], dayOnly[3]);
    scheduledAt = createTokyoDateTime(current.year, current.month, day, time);
    if (!isFutureMinute(scheduledAt, now)) {
      const nextMonth = addCalendarMonths(current.year, current.month, 1);
      scheduledAt = createTokyoDateTime(nextMonth.year, nextMonth.month, day, time);
    }
  }

  const explicitWeekday = !scheduledAt && input.match(/^(今週|来週|再来週) ?([日月火水木金土])曜(?:日)?(?: ?(?:の ?)?(\d{1,2}):(\d{2}))?$/);
  if (explicitWeekday) {
    const weekOffset = explicitWeekday[1] === '今週' ? 0 : explicitWeekday[1] === '来週' ? 7 : 14;
    const startOfWeek = addCalendarDays(current.year, current.month, current.day, -current.weekday + weekOffset);
    const target = addCalendarDays(startOfWeek.year, startOfWeek.month, startOfWeek.day, WEEKDAYS[explicitWeekday[2]]);
    scheduledAt = createTokyoDateTime(target.year, target.month, target.day, timeParts(explicitWeekday[3], explicitWeekday[4]));
  }

  const weekdayOnly = !scheduledAt && input.match(/^(?:次の ?)?([日月火水木金土])曜(?:日)?(?: ?(?:の ?)?(\d{1,2}):(\d{2}))?$/);
  if (weekdayOnly) {
    const weekday = WEEKDAYS[weekdayOnly[1]];
    let daysAhead = (weekday - current.weekday + 7) % 7;
    const time = timeParts(weekdayOnly[2], weekdayOnly[3]);
    let target = addCalendarDays(current.year, current.month, current.day, daysAhead);
    scheduledAt = createTokyoDateTime(target.year, target.month, target.day, time);
    if (daysAhead === 0 && !isFutureMinute(scheduledAt, now)) {
      daysAhead = 7;
      target = addCalendarDays(current.year, current.month, current.day, daysAhead);
      scheduledAt = createTokyoDateTime(target.year, target.month, target.day, time);
    }
  }

  if (!scheduledAt) {
    throw new DateTimeParseError('対応していない形式です。入力例を確認してください');
  }
  if (!isFutureMinute(scheduledAt, now)) {
    throw new DateTimeParseError('現在より後の日時を入力してください');
  }
  return { scheduledAt, interpretation: formatInterpretation(scheduledAt) };
}

function nextClockOccurrence(current: ReturnType<typeof tokyoParts>, time: { hour: number; minute: number }, now: Date): string {
  let scheduledAt = createTokyoDateTime(current.year, current.month, current.day, time);
  if (!isFutureMinute(scheduledAt, now)) {
    const tomorrow = addCalendarDays(current.year, current.month, current.day, 1);
    scheduledAt = createTokyoDateTime(tomorrow.year, tomorrow.month, tomorrow.day, time);
  }
  return scheduledAt;
}

export function formatInterpretation(value: string): string {
  const parts = tokyoParts(value);
  return `${parts.year}年${parts.month}月${parts.day}日 ${pad(parts.hour)}:${pad(parts.minute)}`;
}

export function toDateTimeTextInput(value: string): string {
  const parts = tokyoParts(value);
  return `${parts.year}/${parts.month}/${parts.day} ${pad(parts.hour)}:${pad(parts.minute)}`;
}

function timeParts(hourText?: string, minuteText?: string): { hour: number; minute: number } {
  if (hourText === undefined || minuteText === undefined) return { hour: 9, minute: 0 };
  const hour = Number(hourText);
  const minute = Number(minuteText);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new DateTimeParseError('時刻は0:00〜23:59で入力してください');
  }
  return { hour, minute };
}

function createTokyoDateTime(
  year: number,
  month: number,
  day: number,
  time: { hour: number; minute: number },
): string {
  try {
    return tokyoLocalToUtc(
      `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`,
      `${pad(time.hour)}:${pad(time.minute)}`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : '日付が正しくありません';
    if (message.includes('時刻')) throw new DateTimeParseError('時刻は0:00〜23:59で入力してください');
    throw new DateTimeParseError(message);
  }
}

function addCalendarDays(year: number, month: number, day: number, days: number) {
  const result = new Date(Date.UTC(year, month - 1, day + days));
  return {
    year: result.getUTCFullYear(),
    month: result.getUTCMonth() + 1,
    day: result.getUTCDate(),
  };
}

function addCalendarMonths(year: number, month: number, months: number) {
  const result = new Date(Date.UTC(year, month - 1 + months, 1));
  return {
    year: result.getUTCFullYear(),
    month: result.getUTCMonth() + 1,
  };
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}
