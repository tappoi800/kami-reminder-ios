import type {
  Diagnostics,
  NotificationSchedule,
  PushSubscriptionRecord,
  Reminder,
  ReminderHistoryEntry,
  ReminderWithNotifications,
} from '../src/domain/types';

export const DEFAULT_REPOSITORY_USER_ID = 'local-user';

export interface AuthenticatedIdentity {
  subject: string;
  email: string;
  displayName: string | null;
}

export interface AppUser {
  id: string;
  email: string;
  displayName: string | null;
}

export interface OwnedReminder {
  userId: string | null;
  reminder: ReminderWithNotifications;
}

export interface SavedResponse {
  status: number;
  body: string;
}

export interface ReminderRepository {
  resolveUser(identity: AuthenticatedIdentity, now: string, createUserId: () => string): Promise<string>;

  listReminders(now: string, userId?: string): Promise<Reminder[]>;
  listHistory(now: string, cutoff: string, limit: number, userId?: string): Promise<ReminderHistoryEntry[]>;
  getReminder(id: string, userId?: string): Promise<ReminderWithNotifications | null>;
  getHistory(id: string, now: string, cutoff: string, userId?: string): Promise<ReminderHistoryEntry | null>;
  getReminderForDelivery(id: string): Promise<OwnedReminder | null>;
  createReminder(reminder: Reminder, schedules: NotificationSchedule[], userId?: string): Promise<void>;
  updateReminder(
    reminder: Reminder,
    schedules: NotificationSchedule[] | null,
    now: string,
    userId?: string,
  ): Promise<void>;
  completeReminder(id: string, now: string, userId?: string): Promise<{ found: boolean; stoppedCount: number }>;
  removeReminder(id: string, userId?: string): Promise<{ found: boolean; stoppedCount: number }>;
  findIdempotentResponse(key: string, userId?: string): Promise<SavedResponse | null>;
  saveIdempotentResponse(key: string, response: SavedResponse, now: string, userId?: string): Promise<void>;

  upsertPushSubscription(subscription: PushSubscriptionRecord, userId?: string): Promise<void>;
  deactivatePushSubscription(id: string, error: string, now: string): Promise<void>;
  markPushSuccess(id: string, now: string): Promise<void>;
  markPushFailure(id: string, error: string, now: string): Promise<void>;
  listActivePushSubscriptions(userId?: string | null): Promise<PushSubscriptionRecord[]>;
  getDiagnostics(userId?: string): Promise<Diagnostics>;

  listDueNotifications(now: string, staleClaimBefore: string, limit: number): Promise<NotificationSchedule[]>;
  claimNotification(
    id: string,
    token: string,
    now: string,
    staleClaimBefore: string,
    recordAttempt: boolean,
  ): Promise<boolean>;
  listNotificationSchedules(reminderId: string): Promise<NotificationSchedule[]>;
  markNotificationSent(id: string, token: string, now: string): Promise<boolean>;
  markNotificationFailed(
    id: string,
    token: string,
    attemptCount: number,
    error: string,
    now: string,
  ): Promise<boolean>;
  markNotificationExpired(id: string, token: string, now: string, error: string): Promise<boolean>;
}
