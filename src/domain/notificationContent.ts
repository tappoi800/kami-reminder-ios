import type { NotificationKind, Reminder } from './types';
import { formatTokyoDateTime } from './time';

export interface NotificationContent {
  title: string;
  body: string;
  data: {
    url: string;
    reminderId: string;
    notificationScheduleId: string;
    scheduledAt: string;
    reminderScheduledAt: string;
  };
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

export function buildNotificationContent(
  reminder: Reminder,
  kind: NotificationKind,
  notificationScheduleId: string,
  notificationScheduledAt: string,
): NotificationContent {
  const content = reminder.content
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[\t ]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return {
    title: '',
    body: `${content}\n\n${messages[kind]}。（${formatTokyoDateTime(reminder.scheduledAt, false)}）`,
    data: {
      url: `/notification/${encodeURIComponent(reminder.id)}`,
      reminderId: reminder.id,
      notificationScheduleId,
      scheduledAt: notificationScheduledAt,
      reminderScheduledAt: reminder.scheduledAt,
    },
  };
}

