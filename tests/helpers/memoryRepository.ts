import type {
  Diagnostics,
  NotificationSchedule,
  PushSubscriptionRecord,
  Reminder,
  ReminderHistoryEntry,
  ReminderWithNotifications,
} from '../../src/domain/types';
import {
  DEFAULT_REPOSITORY_USER_ID,
  type AppUser,
  type AuthenticatedIdentity,
  type OwnedReminder,
  type ReminderRepository,
  type SavedResponse,
} from '../../worker/repository';

export class MemoryRepository implements ReminderRepository {
  reminders = new Map<string, Reminder>();
  reminderOwners = new Map<string, string | null>();
  histories = new Map<string, ReminderHistoryEntry>();
  historyOwners = new Map<string, string | null>();
  notifications = new Map<string, NotificationSchedule>();
  subscriptions = new Map<string, PushSubscriptionRecord>();
  subscriptionOwners = new Map<string, string | null>();
  idempotency = new Map<string, SavedResponse>();
  users = new Map<string, AppUser>();
  identityUsers = new Map<string, string>();
  legacyOwnerUserId: string | undefined;

  async resolveUser(
    identity: AuthenticatedIdentity,
    _now: string,
    createUserId: () => string,
  ): Promise<string> {
    const email = identity.email.trim().toLowerCase();
    const linkedUserId = this.identityUsers.get(identity.subject);
    if (linkedUserId) {
      const emailOwner = [...this.users.values()].find((user) => user.email.toLowerCase() === email);
      if (emailOwner && emailOwner.id !== linkedUserId) {
        throw new Error('このメールアドレスは別のユーザーへ関連付けられています');
      }
      this.users.set(linkedUserId, { id: linkedUserId, email, displayName: identity.displayName });
      this.adoptLegacyData(linkedUserId);
      return linkedUserId;
    }

    const existing = [...this.users.values()].find((user) => user.email.toLowerCase() === email);
    const userId = existing?.id ?? createUserId();
    this.users.set(userId, { id: userId, email, displayName: identity.displayName });
    this.identityUsers.set(identity.subject, userId);
    this.adoptLegacyData(userId);
    return userId;
  }

  async listReminders(now: string, userId = DEFAULT_REPOSITORY_USER_ID): Promise<Reminder[]> {
    return [...this.reminders.values()]
      .filter((item) => this.reminderOwner(item.id) === userId && item.scheduledAt >= now)
      .sort((left, right) => left.scheduledAt.localeCompare(right.scheduledAt));
  }

  async listHistory(
    now: string,
    cutoff: string,
    limit: number,
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<ReminderHistoryEntry[]> {
    const eligible = [...this.histories.values()]
      .filter((item) => this.historyOwner(item.id) === userId)
      .filter((item) => item.status === 'completed' || item.scheduledAt < now)
      .filter((item) => (item.completedAt ?? item.scheduledAt) >= cutoff)
      .sort((left, right) => right.scheduledAt.localeCompare(left.scheduledAt) || right.updatedAt.localeCompare(left.updatedAt));

    const keep = new Set(eligible.slice(0, limit).map((item) => item.id));
    for (const item of eligible.slice(limit)) this.deleteHistoryAndPastReminder(item.id, userId, now);
    for (const item of [...this.histories.values()]) {
      if (this.historyOwner(item.id) !== userId) continue;
      const historyAt = item.completedAt ?? item.scheduledAt;
      if ((item.status === 'completed' || item.scheduledAt < now) && historyAt < cutoff) {
        this.deleteHistoryAndPastReminder(item.id, userId, now);
      }
    }

    return eligible.filter((item) => keep.has(item.id)).slice(0, limit);
  }

  async getReminder(id: string, userId = DEFAULT_REPOSITORY_USER_ID): Promise<ReminderWithNotifications | null> {
    if (this.reminderOwner(id) !== userId) return null;
    const reminder = this.reminders.get(id);
    return reminder ? this.withNotifications(reminder) : null;
  }

  async getHistory(
    id: string,
    now: string,
    cutoff: string,
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<ReminderHistoryEntry | null> {
    const visible = await this.listHistory(now, cutoff, 100, userId);
    return visible.find((item) => item.id === id) ?? null;
  }

  async getReminderForDelivery(id: string): Promise<OwnedReminder | null> {
    const userId = this.reminderOwner(id);
    if (userId === null) {
      const reminder = this.reminders.get(id);
      return reminder ? { userId, reminder: this.withNotifications(reminder) } : null;
    }
    const reminder = await this.getReminder(id, userId);
    return reminder ? { userId, reminder } : null;
  }

  async createReminder(
    reminder: Reminder,
    schedules: NotificationSchedule[],
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<void> {
    this.reminders.set(reminder.id, reminder);
    this.reminderOwners.set(reminder.id, userId);
    this.histories.set(reminder.id, { ...reminder, status: 'elapsed', completedAt: null });
    this.historyOwners.set(reminder.id, userId);
    schedules.forEach((item) => this.notifications.set(item.id, item));
  }

  async updateReminder(
    reminder: Reminder,
    schedules: NotificationSchedule[] | null,
    now: string,
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<void> {
    if (this.reminderOwner(reminder.id) !== userId) return;
    this.reminders.set(reminder.id, reminder);
    this.histories.set(reminder.id, { ...reminder, status: 'elapsed', completedAt: null });
    this.historyOwners.set(reminder.id, userId);
    if (schedules) {
      for (const item of this.notifications.values()) {
        if (item.reminderId === reminder.id && (item.status === 'pending' || item.status === 'retrying')) {
          this.notifications.set(item.id, { ...item, status: 'cancelled', nextAttemptAt: null, updatedAt: now });
        }
      }
      schedules.forEach((item) => this.notifications.set(item.id, item));
    }
  }

  async completeReminder(
    id: string,
    now: string,
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<{ found: boolean; stoppedCount: number }> {
    if (this.reminderOwner(id) !== userId && this.historyOwner(id) !== userId) return { found: false, stoppedCount: 0 };
    const history = this.histories.get(id);
    if (history) this.histories.set(id, { ...history, status: 'completed', completedAt: now, updatedAt: now });
    const found = this.reminders.delete(id) || Boolean(history);
    this.reminderOwners.delete(id);
    const stoppedCount = this.removeNotifications(id);
    return { found, stoppedCount };
  }

  async removeReminder(
    id: string,
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<{ found: boolean; stoppedCount: number }> {
    if (this.reminderOwner(id) !== userId && this.historyOwner(id) !== userId) return { found: false, stoppedCount: 0 };
    const found = this.reminders.delete(id) || this.histories.has(id);
    this.reminderOwners.delete(id);
    this.histories.delete(id);
    this.historyOwners.delete(id);
    const stoppedCount = this.removeNotifications(id);
    return { found, stoppedCount };
  }

  async findIdempotentResponse(key: string, userId = DEFAULT_REPOSITORY_USER_ID): Promise<SavedResponse | null> {
    return this.idempotency.get(idempotencyKey(userId, key)) ?? null;
  }

  async saveIdempotentResponse(
    key: string,
    response: SavedResponse,
    _now?: string,
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<void> {
    const scopedKey = idempotencyKey(userId, key);
    if (!this.idempotency.has(scopedKey)) this.idempotency.set(scopedKey, response);
  }

  async upsertPushSubscription(
    subscription: PushSubscriptionRecord,
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<void> {
    const existing = [...this.subscriptions.values()].find((item) => item.endpoint === subscription.endpoint);
    const id = existing?.id ?? subscription.id;
    const sameOwner = existing ? this.subscriptionOwner(id) === userId : true;
    this.subscriptions.set(id, {
      ...subscription,
      id,
      isActive: true,
      lastSuccessAt: sameOwner ? (existing?.lastSuccessAt ?? subscription.lastSuccessAt) : subscription.lastSuccessAt,
      lastFailureAt: sameOwner ? (existing?.lastFailureAt ?? subscription.lastFailureAt) : subscription.lastFailureAt,
      lastError: sameOwner ? null : subscription.lastError,
    });
    this.subscriptionOwners.set(id, userId);
  }

  async deactivatePushSubscription(id: string, error: string, now: string): Promise<void> {
    const item = this.subscriptions.get(id);
    if (item) this.subscriptions.set(id, { ...item, isActive: false, lastFailureAt: now, lastError: error, updatedAt: now });
  }

  async markPushSuccess(id: string, now: string): Promise<void> {
    const item = this.subscriptions.get(id);
    if (item) this.subscriptions.set(id, { ...item, lastSuccessAt: now, lastError: null, updatedAt: now });
  }

  async markPushFailure(id: string, error: string, now: string): Promise<void> {
    const item = this.subscriptions.get(id);
    if (item) this.subscriptions.set(id, { ...item, lastFailureAt: now, lastError: error, updatedAt: now });
  }

  async listActivePushSubscriptions(
    userId: string | null = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<PushSubscriptionRecord[]> {
    return [...this.subscriptions.values()].filter(
      (item) => item.isActive && this.subscriptionOwner(item.id) === userId,
    );
  }

  async getDiagnostics(userId = DEFAULT_REPOSITORY_USER_ID): Promise<Diagnostics> {
    const items = [...this.subscriptions.values()].filter((item) => this.subscriptionOwner(item.id) === userId);
    return {
      activeSubscriptionCount: items.filter((item) => item.isActive).length,
      inactiveSubscriptionCount: items.filter((item) => !item.isActive).length,
      lastSuccessAt: items.map((item) => item.lastSuccessAt).filter(Boolean).sort().at(-1) ?? null,
      lastError: items.map((item) => item.lastError).filter(Boolean).at(-1) ?? null,
      vapidPublicKey: 'public-key',
    };
  }

  async listDueNotifications(now: string, staleClaimBefore: string, limit: number): Promise<NotificationSchedule[]> {
    return [...this.notifications.values()]
      .filter((item) =>
        ((item.status === 'pending' && item.scheduledAt <= now && (item.nextAttemptAt ?? item.scheduledAt) <= now) ||
          item.status === 'retrying') &&
        (!item.claimToken || (item.claimedAt ?? '') < staleClaimBefore))
      .sort((left, right) => {
        if (left.status === 'pending' && right.status !== 'pending') return -1;
        if (left.status !== 'pending' && right.status === 'pending') return 1;
        return left.scheduledAt.localeCompare(right.scheduledAt);
      })
      .slice(0, limit);
  }

  async claimNotification(id: string, token: string, now: string, staleClaimBefore: string, recordAttempt: boolean): Promise<boolean> {
    const item = this.notifications.get(id);
    if (!item || (item.status !== 'pending' && item.status !== 'retrying')) return false;
    if (item.claimToken && (item.claimedAt ?? '') >= staleClaimBefore) return false;
    this.notifications.set(id, {
      ...item,
      attemptCount: item.attemptCount + (recordAttempt ? 1 : 0),
      claimToken: token,
      claimedAt: now,
    });
    return true;
  }

  async listNotificationSchedules(reminderId: string): Promise<NotificationSchedule[]> {
    return [...this.notifications.values()]
      .filter((item) => item.reminderId === reminderId && item.status !== 'cancelled')
      .sort((left, right) => left.scheduledAt.localeCompare(right.scheduledAt));
  }

  async markNotificationSent(id: string, token: string, now: string): Promise<boolean> {
    const item = this.claimed(id, token);
    if (!item) return false;
    this.notifications.set(id, { ...item, status: 'sent', sentAt: now, nextAttemptAt: null, lastError: null, claimToken: null, claimedAt: null, updatedAt: now });
    return true;
  }

  async markNotificationFailed(id: string, token: string, attemptCount: number, error: string, now: string): Promise<boolean> {
    const item = this.claimed(id, token);
    if (!item) return false;
    this.notifications.set(id, { ...item, status: 'expired', attemptCount, nextAttemptAt: null, lastError: error, claimToken: null, claimedAt: null, updatedAt: now });
    return true;
  }

  async markNotificationExpired(id: string, token: string, now: string, error: string): Promise<boolean> {
    const item = this.claimed(id, token);
    if (!item) return false;
    this.notifications.set(id, { ...item, status: 'expired', nextAttemptAt: null, lastError: error, claimToken: null, claimedAt: null, updatedAt: now });
    return true;
  }

  private adoptLegacyData(userId: string): void {
    if (this.legacyOwnerUserId !== undefined) return;
    this.legacyOwnerUserId = userId;
    for (const id of this.reminders.keys()) {
      if (!this.reminderOwners.has(id)) this.reminderOwners.set(id, userId);
    }
    for (const id of this.histories.keys()) {
      if (!this.historyOwners.has(id)) this.historyOwners.set(id, userId);
    }
    for (const id of this.subscriptions.keys()) {
      if (!this.subscriptionOwners.has(id)) this.subscriptionOwners.set(id, userId);
    }
  }

  private withNotifications(reminder: Reminder): ReminderWithNotifications {
    const notifications = [...this.notifications.values()]
      .filter((item) => item.reminderId === reminder.id && (item.status === 'pending' || item.status === 'retrying'))
      .sort((left, right) => left.scheduledAt.localeCompare(right.scheduledAt));
    return { ...reminder, notifications, remainingNotificationCount: notifications.length };
  }

  private removeNotifications(reminderId: string): number {
    let stoppedCount = 0;
    for (const [notificationId, item] of this.notifications) {
      if (item.reminderId !== reminderId) continue;
      if (item.status === 'pending' || item.status === 'retrying') stoppedCount += 1;
      this.notifications.delete(notificationId);
    }
    return stoppedCount;
  }

  private deleteHistoryAndPastReminder(id: string, userId: string, now: string): void {
    this.histories.delete(id);
    this.historyOwners.delete(id);
    const reminder = this.reminders.get(id);
    if (reminder && reminder.scheduledAt < now && this.reminderOwner(id) === userId) {
      this.reminders.delete(id);
      this.reminderOwners.delete(id);
      this.removeNotifications(id);
    }
  }

  private reminderOwner(id: string): string | null {
    return this.reminderOwners.has(id) ? this.reminderOwners.get(id)! : DEFAULT_REPOSITORY_USER_ID;
  }

  private historyOwner(id: string): string | null {
    return this.historyOwners.has(id) ? this.historyOwners.get(id)! : DEFAULT_REPOSITORY_USER_ID;
  }

  private subscriptionOwner(id: string): string | null {
    return this.subscriptionOwners.has(id) ? this.subscriptionOwners.get(id)! : DEFAULT_REPOSITORY_USER_ID;
  }

  private claimed(id: string, token: string): NotificationSchedule | null {
    const item = this.notifications.get(id);
    return item?.claimToken === token ? item : null;
  }
}

function idempotencyKey(userId: string, key: string): string {
  return `${userId}\u0000${key}`;
}
