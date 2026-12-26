import type { NotificationKind, NotificationSchedule } from './types';
import { addMinutes, calendarDayDifference, floorToMinute, tokyoDayAt, tokyoParts } from './time';

interface Candidate {
  at: Date;
  kind: NotificationKind;
}

const KIND_PRIORITY: NotificationKind[] = [
  'at_time',
  'minutes_5',
  'minutes_10',
  'minutes_30',
  'hour_1',
  'hours_2',
  'hours_3',
  'same_day_6',
  'day_1',
  'day_2',
  'day_3',
  'day_7',
];

export function generateNotificationSchedules(
  reminderId: string,
  scheduledAt: string,
  registeredAt: Date,
  createId: () => string,
): NotificationSchedule[] {
  const scheduled = floorToMinute(scheduledAt);
  const registered = floorToMinute(registeredAt);
  const candidates: Candidate[] = [];
  const calendarDays = calendarDayDifference(registered, scheduled);

  for (const daysBefore of dayOffsetsFor(calendarDays)) {
    candidates.push({
      at: tokyoDayAt(scheduled, -daysBefore, 9),
      kind: `day_${daysBefore}` as NotificationKind,
    });
  }

  const scheduledParts = tokyoParts(scheduled);
  const early = scheduledParts.hour < 9;
  const sameDaySix = tokyoDayAt(scheduled, 0, 6);
  if (sameDaySix.getTime() < scheduled.getTime()) {
    candidates.push({ at: sameDaySix, kind: 'same_day_6' });
  }

  const relative: Array<[number, NotificationKind]> = [
    [180, 'hours_3'],
    [120, 'hours_2'],
    [60, 'hour_1'],
    [30, 'minutes_30'],
    [10, 'minutes_10'],
    [5, 'minutes_5'],
    [0, 'at_time'],
  ];
  for (const [minutes, kind] of relative) {
    const at = addMinutes(scheduled, -minutes);
    if (early && minutes >= 120 && tokyoParts(at).hour < 6) continue;
    candidates.push({ at, kind });
  }

  const deduplicated = new Map<string, Candidate>();
  for (const candidate of candidates) {
    const at = floorToMinute(candidate.at);
    if (at.getTime() <= registered.getTime()) continue;
    const key = at.toISOString();
    const existing = deduplicated.get(key);
    if (!existing || priority(candidate.kind) < priority(existing.kind)) {
      deduplicated.set(key, { ...candidate, at });
    }
  }

  return [...deduplicated.values()]
    .sort((left, right) => left.at.getTime() - right.at.getTime())
    .map((candidate) => ({
      id: createId(),
      reminderId,
      scheduledAt: candidate.at.toISOString(),
      kind: candidate.kind,
    }));
}

/**
 * Whether it breaks through a Focus: the first one of the reminder's day, 3 hours before and 30 minutes before.
 * `all`: every notification of the reminder, also those that have rung.
 */
export function isTimeSensitive(
  item: Pick<NotificationSchedule, 'kind' | 'scheduledAt'>,
  all: Array<Pick<NotificationSchedule, 'scheduledAt'>>,
  reminderAt: string,
): boolean {
  if (item.kind === 'hours_3' || item.kind === 'minutes_30') return true;
  const sameDay = all
    .map((other) => other.scheduledAt)
    .filter((at) => calendarDayDifference(at, reminderAt) === 0)
    .sort();
  return item.scheduledAt === sameDay[0];
}

function dayOffsetsFor(calendarDays: number): number[] {
  if (calendarDays >= 21) return [7, 3, 2, 1];
  if (calendarDays >= 7) return [3, 2, 1];
  if (calendarDays >= 4) return [1];
  return [];
}

function priority(kind: NotificationKind): number {
  return KIND_PRIORITY.indexOf(kind);
}

