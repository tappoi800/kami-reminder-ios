import type {
  Diagnostics,
  NotificationKind,
  NotificationSchedule,
  NotificationStatus,
  PushSubscriptionRecord,
  Reminder,
  ReminderHistoryEntry,
  ReminderWithNotifications,
} from '../src/domain/types';
import {
  DEFAULT_REPOSITORY_USER_ID,
  type AuthenticatedIdentity,
  type OwnedReminder,
  type ReminderRepository,
  type SavedResponse,
} from './repository';

type ReminderRow = {
  id: string;
  user_id: string | null;
  title: string;
  description: string;
  content: string;
  scheduled_at: string;
  created_at: string;
  updated_at: string;
};

type HistoryRow = {
  id: string;
  user_id: string;
  content: string;
  scheduled_at: string;
  status: 'scheduled' | 'completed';
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

type NotificationRow = {
  id: string;
  reminder_id: string;
  scheduled_at: string;
  kind: NotificationKind;
  status: NotificationStatus;
  attempt_count: number;
  next_attempt_at: string | null;
  sent_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  claim_token: string | null;
  claimed_at: string | null;
};

type SubscriptionRow = {
  id: string;
  user_id: string | null;
  endpoint: string;
  p256dh: string;
  auth: string;
  is_active: number;
  last_success_at: string | null;
  last_failure_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};

type UserRow = {
  id: string;
  email: string;
  display_name: string | null;
};

type IdentityRow = {
  user_id: string;
  email: string;
};

export class D1ReminderRepository implements ReminderRepository {
  constructor(private readonly db: D1Database, private readonly vapidPublicKey: string | null) {}

  async resolveUser(
    identity: AuthenticatedIdentity,
    now: string,
    createUserId: () => string,
  ): Promise<string> {
    const email = identity.email.trim().toLowerCase();
    const bySubject = await this.db
      .prepare('SELECT user_id, email FROM user_identities WHERE access_subject = ?')
      .bind(identity.subject)
      .first<IdentityRow>();

    if (bySubject) {
      const user = await this.db.prepare('SELECT id, email, display_name FROM users WHERE id = ?')
        .bind(bySubject.user_id)
        .first<UserRow>();
      if (!user) throw new Error('認証IDに対応するユーザーが存在しません');

      const emailChanged = user.email.trim().toLowerCase() !== email;
      const identityEmailChanged = bySubject.email.trim().toLowerCase() !== email;
      const displayNameChanged = user.display_name !== identity.displayName;
      if (!emailChanged && !identityEmailChanged && !displayNameChanged) return user.id;

      if (emailChanged) await this.assertEmailAvailable(email, user.id);
      const updates: D1PreparedStatement[] = [];
      if (emailChanged || displayNameChanged) {
        updates.push(
          this.db.prepare('UPDATE users SET email = ?, display_name = ?, updated_at = ? WHERE id = ?')
            .bind(email, identity.displayName, now, user.id),
        );
      }
      if (emailChanged || identityEmailChanged) {
        updates.push(
          this.db.prepare('UPDATE user_identities SET email = ?, updated_at = ? WHERE access_subject = ?')
            .bind(email, now, identity.subject),
        );
      }
      if (updates.length) await this.db.batch(updates);
      return user.id;
    }

    let user = await this.db
      .prepare('SELECT id, email, display_name FROM users WHERE email = ? COLLATE NOCASE')
      .bind(email)
      .first<UserRow>();

    if (!user) {
      const candidateId = createUserId();
      await this.db
        .prepare(`INSERT OR IGNORE INTO users
          (id, email, display_name, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?)`)
        .bind(candidateId, email, identity.displayName, now, now)
        .run();
      user = await this.db
        .prepare('SELECT id, email, display_name FROM users WHERE email = ? COLLATE NOCASE')
        .bind(email)
        .first<UserRow>();
      if (!user) throw new Error('認証ユーザーを作成できませんでした');
    } else if (user.display_name !== identity.displayName) {
      await this.db.prepare('UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?')
        .bind(identity.displayName, now, user.id)
        .run();
    }

    await this.db
      .prepare(`INSERT OR IGNORE INTO user_identities
        (access_subject, user_id, email, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?)`)
      .bind(identity.subject, user.id, email, now, now)
      .run();

    const resolved = await this.db
      .prepare(`SELECT i.user_id, u.email
        FROM user_identities i
        JOIN users u ON u.id = i.user_id
        WHERE i.access_subject = ?`)
      .bind(identity.subject)
      .first<IdentityRow>();
    if (!resolved) throw new Error('認証IDをユーザーへ関連付けできませんでした');
    if (resolved.email.toLowerCase() !== email) {
      throw new Error('この認証IDは別のメールアドレスへ関連付けられています');
    }

    await this.adoptLegacyData(resolved.user_id, now);
    return resolved.user_id;
  }

  async listReminders(now: string, userId = DEFAULT_REPOSITORY_USER_ID): Promise<Reminder[]> {
    const result = await this.db
      .prepare('SELECT * FROM reminders WHERE user_id = ? AND scheduled_at >= ? ORDER BY scheduled_at')
      .bind(userId, now)
      .all<ReminderRow>();
    return result.results.map(mapReminder);
  }

  async listHistory(
    now: string,
    cutoff: string,
    limit: number,
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<ReminderHistoryEntry[]> {
    await this.pruneHistory(now, cutoff, limit, userId);
    const rows = await this.db
      .prepare(`SELECT * FROM reminder_history
        WHERE user_id = ?
          AND (status = 'completed' OR scheduled_at < ?)
          AND COALESCE(completed_at, scheduled_at) >= ?
        ORDER BY scheduled_at DESC, updated_at DESC
        LIMIT ?`)
      .bind(userId, now, cutoff, limit)
      .all<HistoryRow>();
    return rows.results.map(mapHistory);
  }

  async getReminder(id: string, userId = DEFAULT_REPOSITORY_USER_ID): Promise<ReminderWithNotifications | null> {
    const row = await this.db
      .prepare('SELECT * FROM reminders WHERE id = ? AND user_id = ?')
      .bind(id, userId)
      .first<ReminderRow>();
    return row ? this.withNotifications(row) : null;
  }

  async getHistory(
    id: string,
    now: string,
    cutoff: string,
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<ReminderHistoryEntry | null> {
    const row = await this.db
      .prepare(`SELECT * FROM reminder_history
        WHERE id = ?
          AND user_id = ?
          AND (status = 'completed' OR scheduled_at < ?)
          AND COALESCE(completed_at, scheduled_at) >= ?
          AND id IN (
            SELECT id FROM reminder_history
            WHERE user_id = ?
              AND (status = 'completed' OR scheduled_at < ?)
              AND COALESCE(completed_at, scheduled_at) >= ?
            ORDER BY scheduled_at DESC, updated_at DESC
            LIMIT 100
          )`)
      .bind(id, userId, now, cutoff, userId, now, cutoff)
      .first<HistoryRow>();
    return row ? mapHistory(row) : null;
  }

  async getReminderForDelivery(id: string): Promise<OwnedReminder | null> {
    const row = await this.db.prepare('SELECT * FROM reminders WHERE id = ?').bind(id).first<ReminderRow>();
    if (!row) return null;
    return { userId: row.user_id, reminder: await this.withNotifications(row) };
  }

  async createReminder(
    reminder: Reminder,
    schedules: NotificationSchedule[],
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<void> {
    await this.db.batch([
      this.db
        .prepare(`INSERT INTO reminders
          (id, user_id, title, description, content, scheduled_at, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`) 
        .bind(
          reminder.id,
          userId,
          legacyTitle(reminder.content),
          '',
          reminder.content,
          reminder.scheduledAt,
          reminder.createdAt,
          reminder.updatedAt,
        ),
      this.db
        .prepare(`INSERT INTO reminder_history
          (id, user_id, content, scheduled_at, status, completed_at, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'scheduled', NULL, ?, ?)`) 
        .bind(
          reminder.id,
          userId,
          reminder.content,
          reminder.scheduledAt,
          reminder.createdAt,
          reminder.updatedAt,
        ),
      ...schedules.map((schedule) => this.insertNotification(schedule)),
    ]);
  }

  async updateReminder(
    reminder: Reminder,
    schedules: NotificationSchedule[] | null,
    now: string,
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<void> {
    const statements: D1PreparedStatement[] = [
      this.db
        .prepare(`UPDATE reminders
          SET title = ?, description = ?, content = ?, scheduled_at = ?, updated_at = ?
          WHERE id = ? AND user_id = ?`)
        .bind(
          legacyTitle(reminder.content),
          '',
          reminder.content,
          reminder.scheduledAt,
          reminder.updatedAt,
          reminder.id,
          userId,
        ),
      this.db
        .prepare(`UPDATE reminder_history
          SET content = ?, scheduled_at = ?, status = 'scheduled', completed_at = NULL, updated_at = ?
          WHERE id = ? AND user_id = ?`)
        .bind(reminder.content, reminder.scheduledAt, reminder.updatedAt, reminder.id, userId),
    ];
    if (schedules) {
      statements.push(
        this.db
          .prepare(`UPDATE notification_schedules
            SET status = 'cancelled', next_attempt_at = NULL, claim_token = NULL, claimed_at = NULL, updated_at = ?
            WHERE reminder_id = ?
              AND status IN ('pending', 'retrying')
              AND EXISTS (SELECT 1 FROM reminders WHERE id = ? AND user_id = ?)`) 
          .bind(now, reminder.id, reminder.id, userId),
        ...schedules.map((schedule) => this.insertNotificationForUser(schedule, userId)),
      );
    }
    await this.db.batch(statements);
  }

  async completeReminder(
    id: string,
    now: string,
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<{ found: boolean; stoppedCount: number }> {
    const results = await this.db.batch([
      this.db
        .prepare(`SELECT COUNT(*) AS count
          FROM notification_schedules n
          JOIN reminders r ON r.id = n.reminder_id
          WHERE n.reminder_id = ? AND r.user_id = ? AND n.status IN ('pending', 'retrying')`)
        .bind(id, userId),
      this.db
        .prepare(`UPDATE reminder_history
          SET status = 'completed', completed_at = ?, updated_at = ?
          WHERE id = ? AND user_id = ?`)
        .bind(now, now, id, userId),
      this.db.prepare('DELETE FROM reminders WHERE id = ? AND user_id = ?').bind(id, userId),
    ]);
    const stoppedCount = Number((results[0].results[0] as { count?: number } | undefined)?.count ?? 0);
    const found = (results[1].meta.changes ?? 0) > 0 || (results[2].meta.changes ?? 0) > 0;
    return { found, stoppedCount };
  }

  async removeReminder(
    id: string,
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<{ found: boolean; stoppedCount: number }> {
    const results = await this.db.batch([
      this.db
        .prepare(`SELECT COUNT(*) AS count
          FROM notification_schedules n
          JOIN reminders r ON r.id = n.reminder_id
          WHERE n.reminder_id = ? AND r.user_id = ? AND n.status IN ('pending', 'retrying')`)
        .bind(id, userId),
      this.db.prepare('DELETE FROM reminders WHERE id = ? AND user_id = ?').bind(id, userId),
      this.db.prepare('DELETE FROM reminder_history WHERE id = ? AND user_id = ?').bind(id, userId),
    ]);
    const stoppedCount = Number((results[0].results[0] as { count?: number } | undefined)?.count ?? 0);
    const found = (results[1].meta.changes ?? 0) > 0 || (results[2].meta.changes ?? 0) > 0;
    return { found, stoppedCount };
  }

  async findIdempotentResponse(key: string, userId = DEFAULT_REPOSITORY_USER_ID): Promise<SavedResponse | null> {
    const row = await this.db
      .prepare('SELECT response_status, response_body FROM idempotency_keys WHERE user_id = ? AND key = ?')
      .bind(userId, key)
      .first<{ response_status: number; response_body: string }>();
    return row ? { status: row.response_status, body: row.response_body } : null;
  }

  async saveIdempotentResponse(
    key: string,
    response: SavedResponse,
    now: string,
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<void> {
    await this.db
      .prepare(`INSERT OR IGNORE INTO idempotency_keys
        (user_id, key, response_status, response_body, created_at)
        VALUES (?, ?, ?, ?, ?)`) 
      .bind(userId, key, response.status, response.body, now)
      .run();
  }

  async upsertPushSubscription(
    subscription: PushSubscriptionRecord,
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<void> {
    await this.db
      .prepare(`INSERT INTO push_subscriptions
        (id, user_id, endpoint, p256dh, auth, is_active, last_success_at, last_failure_at, last_error, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
        ON CONFLICT(endpoint) DO UPDATE SET
          user_id = excluded.user_id,
          p256dh = excluded.p256dh,
          auth = excluded.auth,
          is_active = 1,
          last_success_at = CASE
            WHEN push_subscriptions.user_id = excluded.user_id THEN push_subscriptions.last_success_at
            ELSE excluded.last_success_at
          END,
          last_failure_at = CASE
            WHEN push_subscriptions.user_id = excluded.user_id THEN push_subscriptions.last_failure_at
            ELSE excluded.last_failure_at
          END,
          last_error = CASE
            WHEN push_subscriptions.user_id = excluded.user_id THEN NULL
            ELSE excluded.last_error
          END,
          updated_at = excluded.updated_at`)
      .bind(
        subscription.id,
        userId,
        subscription.endpoint,
        subscription.p256dh,
        subscription.auth,
        subscription.lastSuccessAt,
        subscription.lastFailureAt,
        subscription.lastError,
        subscription.createdAt,
        subscription.updatedAt,
      )
      .run();
  }

  async deactivatePushSubscription(id: string, error: string, now: string): Promise<void> {
    await this.db
      .prepare('UPDATE push_subscriptions SET is_active = 0, last_failure_at = ?, last_error = ?, updated_at = ? WHERE id = ?')
      .bind(now, error, now, id)
      .run();
  }

  async markPushSuccess(id: string, now: string): Promise<void> {
    await this.db
      .prepare('UPDATE push_subscriptions SET last_success_at = ?, last_error = NULL, updated_at = ? WHERE id = ?')
      .bind(now, now, id)
      .run();
  }

  async markPushFailure(id: string, error: string, now: string): Promise<void> {
    await this.db
      .prepare('UPDATE push_subscriptions SET last_failure_at = ?, last_error = ?, updated_at = ? WHERE id = ?')
      .bind(now, error, now, id)
      .run();
  }

  async listActivePushSubscriptions(userId: string | null = DEFAULT_REPOSITORY_USER_ID): Promise<PushSubscriptionRecord[]> {
    const rows = userId === null
      ? await this.db
          .prepare('SELECT * FROM push_subscriptions WHERE user_id IS NULL AND is_active = 1 ORDER BY created_at')
          .all<SubscriptionRow>()
      : await this.db
          .prepare('SELECT * FROM push_subscriptions WHERE user_id = ? AND is_active = 1 ORDER BY created_at')
          .bind(userId)
          .all<SubscriptionRow>();
    return rows.results.map(mapSubscription);
  }

  async getDiagnostics(userId = DEFAULT_REPOSITORY_USER_ID): Promise<Diagnostics> {
    const counts = await this.db
      .prepare(`SELECT
          SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active,
          SUM(CASE WHEN is_active = 0 THEN 1 ELSE 0 END) AS inactive,
          MAX(last_success_at) AS last_success
        FROM push_subscriptions
        WHERE user_id = ?`)
      .bind(userId)
      .first<{ active: number | null; inactive: number | null; last_success: string | null }>();
    const error = await this.db
      .prepare(`SELECT last_error
        FROM push_subscriptions
        WHERE user_id = ? AND last_error IS NOT NULL
        ORDER BY last_failure_at DESC
        LIMIT 1`)
      .bind(userId)
      .first<{ last_error: string }>();
    return {
      activeSubscriptionCount: Number(counts?.active ?? 0),
      inactiveSubscriptionCount: Number(counts?.inactive ?? 0),
      lastSuccessAt: counts?.last_success ?? null,
      lastError: error?.last_error ?? null,
      vapidPublicKey: this.vapidPublicKey,
    };
  }

  async listDueNotifications(now: string, staleClaimBefore: string, limit: number): Promise<NotificationSchedule[]> {
    const rows = await this.db
      .prepare(`SELECT * FROM notification_schedules
        WHERE ((status = 'pending'
            AND scheduled_at <= ?
            AND COALESCE(next_attempt_at, scheduled_at) <= ?)
          OR status = 'retrying')
          AND (claim_token IS NULL OR claimed_at < ?)
        ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END,
          COALESCE(next_attempt_at, scheduled_at), scheduled_at
        LIMIT ?`)
      .bind(now, now, staleClaimBefore, limit)
      .all<NotificationRow>();
    return rows.results.map(mapNotification);
  }

  async claimNotification(
    id: string,
    token: string,
    now: string,
    staleClaimBefore: string,
    recordAttempt: boolean,
  ): Promise<boolean> {
    const result = await this.db
      .prepare(`UPDATE notification_schedules
        SET claim_token = ?, claimed_at = ?, updated_at = ?, attempt_count = attempt_count + ?
        WHERE id = ? AND status IN ('pending', 'retrying') AND (claim_token IS NULL OR claimed_at < ?)`) 
      .bind(token, now, now, recordAttempt ? 1 : 0, id, staleClaimBefore)
      .run();
    return (result.meta.changes ?? 0) === 1;
  }

  async listNotificationSchedules(reminderId: string): Promise<NotificationSchedule[]> {
    const rows = await this.db
      .prepare("SELECT * FROM notification_schedules WHERE reminder_id = ? AND status != 'cancelled' ORDER BY scheduled_at")
      .bind(reminderId)
      .all<NotificationRow>();
    return rows.results.map(mapNotification);
  }

  async markNotificationSent(id: string, token: string, now: string): Promise<boolean> {
    const result = await this.db
      .prepare("UPDATE notification_schedules SET status = 'sent', sent_at = ?, next_attempt_at = NULL, last_error = NULL, claim_token = NULL, claimed_at = NULL, updated_at = ? WHERE id = ? AND claim_token = ?")
      .bind(now, now, id, token)
      .run();
    return (result.meta.changes ?? 0) === 1;
  }

  async markNotificationFailed(id: string, token: string, attemptCount: number, error: string, now: string): Promise<boolean> {
    const result = await this.db
      .prepare("UPDATE notification_schedules SET status = 'expired', attempt_count = ?, next_attempt_at = NULL, last_error = ?, claim_token = NULL, claimed_at = NULL, updated_at = ? WHERE id = ? AND claim_token = ?")
      .bind(attemptCount, error, now, id, token)
      .run();
    return (result.meta.changes ?? 0) === 1;
  }

  async markNotificationExpired(id: string, token: string, now: string, error: string): Promise<boolean> {
    const result = await this.db
      .prepare("UPDATE notification_schedules SET status = 'expired', next_attempt_at = NULL, last_error = ?, claim_token = NULL, claimed_at = NULL, updated_at = ? WHERE id = ? AND claim_token = ?")
      .bind(error, now, id, token)
      .run();
    return (result.meta.changes ?? 0) === 1;
  }

  private async withNotifications(row: ReminderRow): Promise<ReminderWithNotifications> {
    const notifications = await this.db
      .prepare("SELECT * FROM notification_schedules WHERE reminder_id = ? AND status IN ('pending', 'retrying') ORDER BY scheduled_at")
      .bind(row.id)
      .all<NotificationRow>();
    return {
      ...mapReminder(row),
      notifications: notifications.results.map(mapNotification),
      remainingNotificationCount: notifications.results.length,
    };
  }

  private insertNotification(schedule: NotificationSchedule): D1PreparedStatement {
    return this.db
      .prepare(`INSERT INTO notification_schedules
        (id, reminder_id, scheduled_at, kind, status, attempt_count, next_attempt_at, sent_at, last_error, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`) 
      .bind(
        schedule.id,
        schedule.reminderId,
        schedule.scheduledAt,
        schedule.kind,
        schedule.status,
        schedule.attemptCount,
        schedule.nextAttemptAt,
        schedule.sentAt,
        schedule.lastError,
        schedule.createdAt,
        schedule.updatedAt,
      );
  }

  private insertNotificationForUser(schedule: NotificationSchedule, userId: string): D1PreparedStatement {
    return this.db
      .prepare(`INSERT INTO notification_schedules
        (id, reminder_id, scheduled_at, kind, status, attempt_count, next_attempt_at, sent_at, last_error, created_at, updated_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM reminders WHERE id = ? AND user_id = ?)`) 
      .bind(
        schedule.id,
        schedule.reminderId,
        schedule.scheduledAt,
        schedule.kind,
        schedule.status,
        schedule.attemptCount,
        schedule.nextAttemptAt,
        schedule.sentAt,
        schedule.lastError,
        schedule.createdAt,
        schedule.updatedAt,
        schedule.reminderId,
        userId,
      );
  }

  private async pruneHistory(now: string, cutoff: string, limit: number, userId: string): Promise<void> {
    await this.db.batch([
      this.db
        .prepare(`DELETE FROM reminder_history
          WHERE user_id = ?
            AND (status = 'completed' OR scheduled_at < ?)
            AND COALESCE(completed_at, scheduled_at) < ?`)
        .bind(userId, now, cutoff),
      this.db
        .prepare(`DELETE FROM reminder_history
          WHERE id IN (
            SELECT id FROM reminder_history
            WHERE user_id = ? AND (status = 'completed' OR scheduled_at < ?)
            ORDER BY scheduled_at DESC, updated_at DESC
            LIMIT -1 OFFSET ?
          )`)
        .bind(userId, now, limit),
      this.db
        .prepare(`DELETE FROM reminders
          WHERE user_id = ?
            AND scheduled_at < ?
            AND NOT EXISTS (
              SELECT 1 FROM reminder_history h
              WHERE h.id = reminders.id AND h.user_id = reminders.user_id
            )`)
        .bind(userId, now),
    ]);
  }

  private async assertEmailAvailable(email: string, currentUserId: string): Promise<void> {
    const owner = await this.db
      .prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE')
      .bind(email)
      .first<{ id: string }>();
    if (owner && owner.id !== currentUserId) {
      throw new Error('このメールアドレスは別のユーザーへ関連付けられています');
    }
  }

  private async adoptLegacyData(userId: string, now: string): Promise<void> {
    const existing = await this.db
      .prepare("SELECT value FROM app_state WHERE key = 'legacy_owner_user_id'")
      .first<{ value: string }>();
    if (existing) return;

    await this.db.batch([
      this.db
        .prepare("INSERT OR IGNORE INTO app_state (key, value, updated_at) VALUES ('legacy_owner_user_id', ?, ?)")
        .bind(userId, now),
      this.db.prepare(`UPDATE reminders
        SET user_id = (SELECT value FROM app_state WHERE key = 'legacy_owner_user_id')
        WHERE user_id IS NULL`),
      this.db.prepare(`UPDATE push_subscriptions
        SET user_id = (SELECT value FROM app_state WHERE key = 'legacy_owner_user_id')
        WHERE user_id IS NULL`),
      this.db.prepare(`UPDATE idempotency_keys
        SET user_id = (SELECT value FROM app_state WHERE key = 'legacy_owner_user_id')
        WHERE user_id IS NULL`),
    ]);
  }
}

function mapReminder(row: ReminderRow): Reminder {
  return {
    id: row.id,
    content: row.content || [row.title, row.description].filter(Boolean).join('\n'),
    scheduledAt: row.scheduled_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapHistory(row: HistoryRow): ReminderHistoryEntry {
  return {
    id: row.id,
    content: row.content,
    scheduledAt: row.scheduled_at,
    status: row.status === 'completed' ? 'completed' : 'elapsed',
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function legacyTitle(content: string): string {
  return content.replace(/\s+/g, ' ').trim().slice(0, 100) || '予定';
}

function mapNotification(row: NotificationRow): NotificationSchedule {
  return {
    id: row.id,
    reminderId: row.reminder_id,
    scheduledAt: row.scheduled_at,
    kind: row.kind,
    status: row.status,
    attemptCount: row.attempt_count,
    nextAttemptAt: row.next_attempt_at,
    sentAt: row.sent_at,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    claimToken: row.claim_token,
    claimedAt: row.claimed_at,
  };
}

function mapSubscription(row: SubscriptionRow): PushSubscriptionRecord {
  return {
    id: row.id,
    endpoint: row.endpoint,
    p256dh: row.p256dh,
    auth: row.auth,
    isActive: row.is_active === 1,
    lastSuccessAt: row.last_success_at,
    lastFailureAt: row.last_failure_at,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
