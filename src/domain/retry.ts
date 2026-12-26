import type { NotificationSchedule } from './types';
import { addMinutes } from './time';

export function notificationExpiry(
  target: NotificationSchedule,
  allForReminder: NotificationSchedule[],
): Date {
  const targetTime = new Date(target.scheduledAt).getTime();
  const next = allForReminder
    .filter((item) => new Date(item.scheduledAt).getTime() > targetTime)
    .sort((left, right) => left.scheduledAt.localeCompare(right.scheduledAt))[0];
  return next ? new Date(next.scheduledAt) : addMinutes(target.scheduledAt, 30);
}

export function isExpired(
  target: NotificationSchedule,
  allForReminder: NotificationSchedule[],
  now: Date,
): boolean {
  return now.getTime() >= notificationExpiry(target, allForReminder).getTime();
}

