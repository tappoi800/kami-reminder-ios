export type NotificationKind =
  | 'day_7'
  | 'day_3'
  | 'day_2'
  | 'day_1'
  | 'same_day_6'
  | 'hours_3'
  | 'hours_2'
  | 'hour_1'
  | 'minutes_30'
  | 'minutes_10'
  | 'minutes_5'
  | 'at_time';

export interface Reminder {
  id: string;
  content: string;
  scheduledAt: string;
  createdAt: string;
  updatedAt: string;
}

export type ReminderHistoryStatus = 'elapsed' | 'completed';

export interface ReminderHistoryEntry extends Reminder {
  status: ReminderHistoryStatus;
  completedAt: string | null;
}

export interface NotificationSchedule {
  id: string;
  reminderId: string;
  scheduledAt: string;
  kind: NotificationKind;
}

export interface ReminderWithNotifications extends Reminder {
  notifications: NotificationSchedule[];
  remainingNotificationCount: number;
}
