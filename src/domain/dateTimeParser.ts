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

const UNSUPPORTED = '対応していない形式です。入力例を確認してください';

interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

interface ClockTime {
  hour: number;
  minute: number;
}

/** `end` is the last day of the month, whichever date that is. */
type DaySlot = number | 'end';

/** What the text says. Each slot can be filled once; `resolve` turns the filled slots into one date and time. */
interface Slots {
  year?: number;
  month?: number;
  /** 今月 and 来月 fix the year too, counted from the current month. */
  monthOffset?: number;
  day?: DaySlot;
  /** A word such as 明日 or 来週金曜, which fixes year, month and day at once. */
  date?: CalendarDate;
  weekday?: number;
  /** A weekday in parentheses only confirms a date that is written next to it. */
  weekdayNote?: number;
  time?: ClockTime;
  elapsedMinutes?: number;
}

type Current = ReturnType<typeof tokyoParts>;

interface Token {
  pattern: RegExp;
  read: (match: RegExpMatchArray, current: Current) => Slots;
}

const DAY_WORDS: Record<string, number> = {
  今日: 0,
  きょう: 0,
  本日: 0,
  明日: 1,
  あした: 1,
  あす: 1,
  明後日: 2,
  あさって: 2,
  明明後日: 3,
  明々後日: 3,
  しあさって: 3,
};
const YEAR_WORDS: Record<string, number> = { 今年: 0, 来年: 1, 再来年: 2 };
const MONTH_WORDS: Record<string, number> = { 今月: 0, 来月: 1, 再来月: 2 };
const WEEK_WORDS: Record<string, number> = { 今週: 0, 来週: 7, 再来週: 14 };

/**
 * The first pattern that matches wins. A pattern that ends in a digit refuses a digit after it,
 * so 1/315:10 (1/3 15:10 or 1/31 5:10) is an error instead of a guess.
 */
const TOKENS: Token[] = [
  { pattern: /^([1-9]\d*)時間(?:([1-9]\d*)分|(半))?後/, read: (m) => ({ elapsedMinutes: Number(m[1]) * 60 + (m[3] ? 30 : Number(m[2] ?? 0)) }) },
  { pattern: /^([1-9]\d*)分後/, read: (m) => ({ elapsedMinutes: Number(m[1]) }) },
  { pattern: /^([1-9]\d*)(日|週間)後/, read: (m, current) => ({ date: daysFrom(current, Number(m[1]) * (m[2] === '日' ? 1 : 7)) }) },
  {
    pattern: /^([1-9]\d*)[ヶケヵカか箇個]月後/,
    read: (m, current) => ({ date: { ...addCalendarMonths(current.year, current.month, Number(m[1])), day: current.day } }),
  },
  { pattern: /^(\d{4})([/.-])(\d{1,2})\2(\d{1,2})(?!\d)/, read: (m) => ({ year: Number(m[1]), month: Number(m[3]), day: Number(m[4]) }) },
  { pattern: /^(\d{1,2})\/(\d{1,2})(?![\d/])/, read: (m) => ({ month: Number(m[1]), day: Number(m[2]) }) },
  { pattern: /^(\d{4})年/, read: (m) => ({ year: Number(m[1]) }) },
  { pattern: /^(今年|来年|再来年)/, read: (m, current) => ({ year: current.year + YEAR_WORDS[m[1]] }) },
  { pattern: /^(\d{1,2})月(の?末)?/, read: (m) => ({ month: Number(m[1]), ...(m[2] && { day: 'end' }) }) },
  { pattern: /^(今月|来月|再来月)(の?末)?/, read: (m) => ({ monthOffset: MONTH_WORDS[m[1]], ...(m[2] && { day: 'end' }) }) },
  { pattern: /^月末/, read: () => ({ day: 'end' }) },
  { pattern: /^(\d{1,2})日/, read: (m) => ({ day: Number(m[1]) }) },
  {
    pattern: /^(今日|きょう|本日|明日|あした|あす|明後日|あさって|明明後日|明々後日|しあさって)/,
    read: (m, current) => ({ date: daysFrom(current, DAY_WORDS[m[1]]) }),
  },
  {
    // A week starts on Sunday.
    pattern: /^(今週|来週|再来週)の?([日月火水木金土])曜日?/,
    read: (m, current) => ({ date: daysFrom(current, WEEK_WORDS[m[1]] - current.weekday + WEEKDAYS[m[2]]) }),
  },
  { pattern: /^(?:次の)?([日月火水木金土])曜日?/, read: (m) => ({ weekday: WEEKDAYS[m[1]] }) },
  { pattern: /^\(([日月火水木金土])(?:曜日?)?\)/, read: (m) => ({ weekdayNote: WEEKDAYS[m[1]] }) },
  { pattern: /^正午/, read: () => ({ time: { hour: 12, minute: 0 } }) },
  { pattern: /^(午前|午後)?(\d{1,2}):(\d{2})(?!\d)/, read: (m) => ({ time: clockTime(m[1], m[2], m[3]) }) },
  { pattern: /^(午前|午後)?(\d{1,2})時(?!間)(?:(\d{1,2})分|(半))?/, read: (m) => ({ time: clockTime(m[1], m[2], m[4] ? '30' : m[3] ?? '0') }) },
];

export function normalizeDateTimeInput(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ');
}

export function parseReminderDateTime(value: string, now = new Date()): ParsedReminderDateTime {
  const input = normalizeDateTimeInput(value);
  if (!input) throw new DateTimeParseError('予定日時を入力してください');

  const scheduledAt = resolve(readSlots(input, tokyoParts(now)), now);
  if (!isFutureMinute(scheduledAt, now)) {
    throw new DateTimeParseError('現在より後の日時を入力してください');
  }
  return { scheduledAt, interpretation: formatInterpretation(scheduledAt) };
}

function readSlots(input: string, current: Current): Slots {
  // Spaces mean nothing, except between two digits, where they keep the numbers apart.
  let rest = input.replace(/(?<!\d) | (?!\d)/g, '');
  const slots: Slots = {};
  while (rest) {
    let found: Slots | undefined;
    for (const { pattern, read } of TOKENS) {
      const match = rest.match(pattern);
      if (!match) continue;
      found = read(match, current);
      rest = rest.slice(match[0].length);
      break;
    }
    if (!found) throw new DateTimeParseError(UNSUPPORTED);
    if (Object.keys(found).some((key) => key in slots)) {
      throw new DateTimeParseError('同じ項目が2回書かれています');
    }
    Object.assign(slots, found);
    rest = rest.replace(/^(?: |の(?=.))/, '');
  }
  return slots;
}

function resolve(slots: Slots, now: Date): string {
  if (slots.elapsedMinutes !== undefined) {
    if (Object.keys(slots).length > 1) throw new DateTimeParseError('「〜分後」「〜時間後」は単独で入力してください');
    const target = addMinutes(floorToMinute(now), slots.elapsedMinutes);
    if (Number.isNaN(target.getTime())) throw new DateTimeParseError('存在しない日付です');
    return target.toISOString();
  }

  const time = slots.time ?? { hour: 9, minute: 0 };
  const date = resolveDate(slots, time, now);
  const scheduledAt = createTokyoDateTime(date, time);
  const { weekday } = tokyoParts(scheduledAt);
  if ([slots.weekday, slots.weekdayNote].some((written) => written !== undefined && written !== weekday)) {
    throw new DateTimeParseError('日付と曜日が合っていません');
  }
  return scheduledAt;
}

function resolveDate(slots: Slots, time: ClockTime, now: Date): CalendarDate {
  const current = tokyoParts(now);
  const { year, month, monthOffset, day } = slots;
  const hasMonth = month !== undefined || monthOffset !== undefined;

  if (slots.date) {
    if (year !== undefined || hasMonth || day !== undefined) throw new DateTimeParseError('日付が2通りに書かれています');
    return slots.date;
  }
  if (day === undefined) {
    if (year !== undefined || hasMonth) throw new DateTimeParseError('何日かも入力してください');
    if (slots.weekday !== undefined) {
      const ahead = (slots.weekday - current.weekday + 7) % 7;
      return daysFrom(current, ahead === 0 && !isLaterThanNow(current, time, current) ? 7 : ahead);
    }
    if (!slots.time || slots.weekdayNote !== undefined) throw new DateTimeParseError(UNSUPPORTED);
    return daysFrom(current, isLaterThanNow(current, time, current) ? 0 : 1);
  }
  if (monthOffset !== undefined) {
    if (year !== undefined || month !== undefined) throw new DateTimeParseError('日付が2通りに書かれています');
    return dayInMonth(addCalendarMonths(current.year, current.month, monthOffset), day);
  }
  if (month === undefined) {
    if (year !== undefined) throw new DateTimeParseError('何月かも入力してください');
    const thisMonth = dayInMonth(current, day);
    return isLaterThanNow(thisMonth, time, current) ? thisMonth : dayInMonth(addCalendarMonths(current.year, current.month, 1), day);
  }
  if (year !== undefined) return dayInMonth({ year, month }, day);
  const thisYear = dayInMonth({ year: current.year, month }, day);
  return isLaterThanNow(thisYear, time, current) ? thisYear : dayInMonth({ year: current.year + 1, month }, day);
}

function dayInMonth({ year, month }: { year: number; month: number }, day: DaySlot): CalendarDate {
  return { year, month, day: day === 'end' ? lastDayOfMonth(year, month) : day };
}

/** Compares the written numbers, so it also works for a date that does not exist this year, such as 2/29. */
function isLaterThanNow(date: CalendarDate, time: ClockTime, current: Current): boolean {
  const written = [date.year, date.month, date.day, time.hour, time.minute];
  const present = [current.year, current.month, current.day, current.hour, current.minute];
  const index = written.findIndex((part, position) => part !== present[position]);
  return index >= 0 && written[index] > present[index];
}

export function formatInterpretation(value: string): string {
  const parts = tokyoParts(value);
  return `${parts.year}年${parts.month}月${parts.day}日 ${pad(parts.hour)}:${pad(parts.minute)}`;
}

export function toDateTimeTextInput(value: string): string {
  const parts = tokyoParts(value);
  return `${parts.year}/${parts.month}/${parts.day} ${pad(parts.hour)}:${pad(parts.minute)}`;
}

function clockTime(half: string | undefined, hourText: string, minuteText: string): ClockTime {
  const hour = Number(hourText);
  const minute = Number(minuteText);
  if (half && hour > 11) {
    throw new DateTimeParseError('午前・午後の時刻は0時〜11時で入力してください（昼の12時は「正午」か「12時」）');
  }
  if (hour > 23 || minute > 59) {
    throw new DateTimeParseError('時刻は0:00〜23:59で入力してください');
  }
  return { hour: half === '午後' ? hour + 12 : hour, minute };
}

function createTokyoDateTime({ year, month, day }: CalendarDate, time: ClockTime): string {
  try {
    return tokyoLocalToUtc(
      `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`,
      `${pad(time.hour)}:${pad(time.minute)}`,
    );
  } catch {
    // The time was checked when it was read, so only the date can be wrong.
    throw new DateTimeParseError('存在しない日付です');
  }
}

function daysFrom({ year, month, day }: CalendarDate, days: number): CalendarDate {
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
