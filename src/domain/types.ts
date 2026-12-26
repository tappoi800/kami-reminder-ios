export type NotificationStatus =
  | 'pending'
  | 'retrying'
  | 'sent'
  | 'cancelled'
  | 'expired';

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

export type NotificationTargetKind = 'upcoming' | 'history';

export interface NotificationTarget {
  kind: NotificationTargetKind;
  path: string;
}

export interface NotificationSchedule {
  id: string;
  reminderId: string;
  scheduledAt: string;
  kind: NotificationKind;
  status: NotificationStatus;
  attemptCount: number;
  nextAttemptAt: string | null;
  sentAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  claimToken?: string | null;
  claimedAt?: string | null;
}

export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  isActive: boolean;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReminderWithNotifications extends Reminder {
  notifications: NotificationSchedule[];
  remainingNotificationCount: number;
}

export interface Diagnostics {
  activeSubscriptionCount: number;
  inactiveSubscriptionCount: number;
  lastSuccessAt: string | null;
  lastError: string | null;
  vapidPublicKey: string | null;
}
