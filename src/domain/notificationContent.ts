import type { NotificationKind, Reminder } from './types';
import { formatTokyoDateTime } from './time';

export interface NotificationContent {
  title: string;
  body: string;
}

/** Short: the title is one line, and the date must fit after it. */
const labels: Record<NotificationKind, string> = {
  day_7: 'あと7日',
  day_3: 'あと3日',
  day_2: 'あと2日',
  day_1: '予定は明日です',
  same_day_6: '本日の予定です',
  hours_3: 'あと3時間',
  hours_2: 'あと2時間',
  hour_1: 'あと1時間',
  minutes_30: 'あと30分',
  minutes_10: 'あと10分',
  minutes_5: 'あと5分',
  at_time: '予定時刻です',
};

/** Title: how long is left and when. Body: the reminder as written, which may be long. */
export function buildNotificationContent(reminder: Reminder, kind: NotificationKind): NotificationContent {
  return {
    title: `${labels[kind]}（${formatTokyoDateTime(reminder.scheduledAt, false)}）`,
    body: reminder.content,
  };
}
