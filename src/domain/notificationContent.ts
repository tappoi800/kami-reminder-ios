import type { NotificationKind, Reminder } from './types';
import { formatTokyoDateTime } from './time';

export interface NotificationContent {
  title: string;
  body: string;
}

const messages: Record<NotificationKind, string> = {
  day_7: '予定まであと7日です',
  day_3: '予定まであと3日です',
  day_2: '予定まであと2日です',
  day_1: '予定は明日です',
  same_day_6: '本日の予定です',
  hours_3: '予定まであと3時間です',
  hours_2: '予定まであと2時間です',
  hour_1: '予定まであと1時間です',
  minutes_30: '予定まであと30分です',
  minutes_10: '予定まであと10分です',
  minutes_5: '予定まであと5分です',
  at_time: '予定時刻になりました',
};

/**
 * Title: the reminder's first line. Body: why it rings now, then the other lines.
 * A banner shows only the first lines, so both of these must come first.
 */
export function buildNotificationContent(reminder: Reminder, kind: NotificationKind): NotificationContent {
  const [title, ...rest] = reminder.content
    .split(/\r\n?|\n/)
    .map((line) => line.replace(/[\t ]+/g, ' ').trim())
    .filter(Boolean);
  const reason = `${messages[kind]}。（${formatTokyoDateTime(reminder.scheduledAt, false)}）`;
  return { title: title ?? '', body: [reason, ...rest].join('\n') };
}
