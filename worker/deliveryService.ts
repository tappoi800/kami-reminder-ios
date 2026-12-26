import { buildNotificationContent } from '../src/domain/notificationContent';
import { isExpired } from '../src/domain/retry';
import { addMinutes, formatTokyoDateTime, nowIso } from '../src/domain/time';
import type { NotificationSchedule, PushSubscriptionRecord } from '../src/domain/types';
import type { PushGateway } from './push';
import { DEFAULT_REPOSITORY_USER_ID, type ReminderRepository } from './repository';

type DeliveryOutcome = 'sent' | 'expired' | 'skipped';

export interface DeliveryLogEvent {
  source: 'notification-delivery';
  event: string;
  notificationScheduleId?: string | null;
  reminderId?: string | null;
  scheduledAt?: string | null;
  claimSucceeded?: boolean;
  attemptCount?: number;
  httpStatus?: number | null;
  state?: 'pending' | 'retrying' | 'sent' | 'expired';
  tag?: string | null;
  error?: string | null;
  examined?: number;
}

export type DeliveryLogger = (event: DeliveryLogEvent) => void;

interface DeliveryContext {
  notificationScheduleId: string;
  reminderId: string | null;
  scheduledAt: string;
  attemptCount: number;
  tag: string;
}

export class DeliveryService {
  constructor(
    private readonly repository: ReminderRepository,
    private readonly gateway: PushGateway,
    private readonly createId: () => string = () => crypto.randomUUID(),
    private readonly logger: DeliveryLogger = (event) => console.log(JSON.stringify(event)),
  ) {}

  async processDue(now = new Date(), limit = 50): Promise<{ examined: number; sent: number; retried: number; expired: number }> {
    const timestamp = nowIso(now);
    const staleClaimBefore = addMinutes(timestamp, -5).toISOString();
    let due: NotificationSchedule[];
    try {
      due = await this.repository.listDueNotifications(timestamp, staleClaimBefore, limit);
    } catch (error) {
      this.log({ event: 'due-query-failed', error: errorMessage(error) });
      throw error;
    }
    this.log({ event: 'due-query-complete', examined: due.length });
    for (const notification of due) this.logFor(notification, { event: 'due-selected' });

    const settled = await Promise.allSettled(
      due.map((notification) => this.processNotification(notification, timestamp, staleClaimBefore)),
    );
    const result = { examined: due.length, sent: 0, retried: 0, expired: 0 };
    settled.forEach((item, index) => {
      if (item.status === 'rejected') {
        this.logFor(due[index], { event: 'notification-unhandled-error', error: errorMessage(item.reason) });
        return;
      }
      if (item.value !== 'skipped') result[item.value] += 1;
    });
    return result;
  }

  async sendTest(
    now = new Date(),
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<{ successCount: number; invalidCount: number; error: string | null }> {
    const timestamp = nowIso(now);
    const notificationScheduleId = `test-${this.createId()}`;
    return this.sendToSubscriptions(
      await this.repository.listActivePushSubscriptions(userId),
      {
        title: '',
        body: `テスト通知\n\n神リマインダーの通知テストです。（${formatTokyoDateTime(timestamp, false)}）`,
        data: {
          url: '/diagnostics',
          notificationScheduleId,
          scheduledAt: timestamp,
        },
      },
      timestamp,
      {
        notificationScheduleId,
        reminderId: null,
        scheduledAt: timestamp,
        attemptCount: 1,
        tag: notificationScheduleId,
      },
    );
  }

  private async processNotification(
    notification: NotificationSchedule,
    timestamp: string,
    staleClaimBefore: string,
  ): Promise<DeliveryOutcome> {
    const claimToken = this.createId();
    let claimed = false;
    try {
      const firstAttempt = notification.status === 'pending' && notification.attemptCount === 0;
      claimed = await this.repository.claimNotification(
        notification.id,
        claimToken,
        timestamp,
        staleClaimBefore,
        firstAttempt,
      );
      this.logFor(notification, { event: 'claim-result', claimSucceeded: claimed });
    } catch (error) {
      this.logFor(notification, { event: 'claim-error', claimSucceeded: false, error: errorMessage(error) });
      return 'skipped';
    }
    if (!claimed) return 'skipped';

    try {
      if (notification.status === 'retrying') {
        return await this.expire(notification, claimToken, timestamp, '再送廃止前の失敗通知を終端化しました');
      }
      if (notification.attemptCount > 0) {
        return await this.expire(notification, claimToken, timestamp, '送信試行済みの未完了通知を再送せず終端化しました');
      }
      const ownedReminder = await this.repository.getReminderForDelivery(notification.reminderId);
      if (!ownedReminder) {
        return await this.expire(notification, claimToken, timestamp, '予定が削除済みです');
      }
      const { reminder, userId } = ownedReminder;
      const allSchedules = await this.repository.listNotificationSchedules(notification.reminderId);
      if (isExpired(notification, allSchedules, new Date(timestamp))) {
        return await this.expire(notification, claimToken, timestamp, '再試行期限を過ぎました');
      }

      const attemptCount = notification.attemptCount + 1;
      const context: DeliveryContext = {
        notificationScheduleId: notification.id,
        reminderId: notification.reminderId,
        scheduledAt: notification.scheduledAt,
        attemptCount,
        tag: notification.id,
      };
      this.logFor(notification, { event: 'push-attempt', attemptCount, tag: notification.id });
      const delivery = await this.sendToSubscriptions(
        await this.repository.listActivePushSubscriptions(userId),
        buildNotificationContent(reminder, notification.kind, notification.id, notification.scheduledAt),
        timestamp,
        context,
      );
      if (delivery.successCount > 0) {
        const transitioned = await this.repository.markNotificationSent(notification.id, claimToken, timestamp);
        this.logFor(notification, {
          event: 'state-transition',
          attemptCount,
          state: 'sent',
          error: transitioned ? null : 'claimを保持していないためsentへ更新できませんでした',
        });
        return 'sent';
      }
      return await this.terminateFailure(
        notification,
        claimToken,
        attemptCount,
        timestamp,
        delivery.error ?? '有効なPush購読がありません',
      );
    } catch (error) {
      const message = errorMessage(error);
      this.logFor(notification, { event: 'notification-error', error: message });
      return this.terminateFailure(notification, claimToken, notification.attemptCount + 1, timestamp, message);
    }
  }

  private async terminateFailure(
    notification: NotificationSchedule,
    claimToken: string,
    attemptCount: number,
    timestamp: string,
    error: string,
  ): Promise<DeliveryOutcome> {
    try {
      const transitioned = await this.repository.markNotificationFailed(
        notification.id,
        claimToken,
        attemptCount,
        error,
        timestamp,
      );
      this.logFor(notification, {
        event: 'state-transition',
        attemptCount,
        state: 'expired',
        error: transitioned ? error : `claimを保持していないためexpiredへ更新できませんでした: ${error}`,
      });
    } catch (transitionError) {
      this.logFor(notification, {
        event: 'state-transition-error',
        attemptCount,
        state: 'expired',
        error: errorMessage(transitionError),
      });
      try {
        await this.repository.markNotificationExpired(notification.id, claimToken, timestamp, error);
      } catch (fallbackError) {
        this.logFor(notification, {
          event: 'state-transition-fallback-error',
          attemptCount,
          state: 'expired',
          error: errorMessage(fallbackError),
        });
      }
    }
    return 'expired';
  }

  private async expire(
    notification: NotificationSchedule,
    claimToken: string,
    timestamp: string,
    error: string,
  ): Promise<DeliveryOutcome> {
    const transitioned = await this.repository.markNotificationExpired(notification.id, claimToken, timestamp, error);
    this.logFor(notification, {
      event: 'state-transition',
      attemptCount: notification.attemptCount,
      state: 'expired',
      error: transitioned ? error : `claimを保持していないためexpiredへ更新できませんでした: ${error}`,
    });
    return 'expired';
  }

  private async sendToSubscriptions(
    subscriptions: PushSubscriptionRecord[],
    payload: unknown,
    now: string,
    context: DeliveryContext,
  ): Promise<{ successCount: number; invalidCount: number; error: string | null }> {
    if (subscriptions.length === 0) {
      this.logContext(context, { event: 'push-not-called', httpStatus: null, error: '有効なPush購読がありません' });
      return { successCount: 0, invalidCount: 0, error: '有効なPush購読がありません' };
    }
    const deliveries = await Promise.all(subscriptions.map(async (subscription) => {
      try {
        const sent = await this.gateway.send(subscription, payload);
        this.logContext(context, {
          event: 'push-response',
          httpStatus: sent.httpStatus,
          error: sent.error,
        });
        try {
          if (sent.ok) await this.repository.markPushSuccess(subscription.id, now);
          else if (sent.invalid) await this.repository.deactivatePushSubscription(subscription.id, sent.error ?? 'Push購読が無効です', now);
          else await this.repository.markPushFailure(subscription.id, sent.error ?? 'Push送信に失敗しました', now);
        } catch (error) {
          this.logContext(context, { event: 'push-diagnostics-error', httpStatus: sent.httpStatus, error: errorMessage(error) });
        }
        return sent;
      } catch (error) {
        const message = errorMessage(error);
        this.logContext(context, { event: 'push-error', httpStatus: null, error: message });
        return { ok: false, invalid: false, httpStatus: null, error: message };
      }
    }));
    let lastError: string | null = null;
    for (const delivery of deliveries) {
      if (delivery.error) lastError = delivery.error;
    }
    return {
      successCount: deliveries.filter((item) => item.ok).length,
      invalidCount: deliveries.filter((item) => item.invalid).length,
      error: lastError,
    };
  }

  private logFor(notification: NotificationSchedule, event: Omit<DeliveryLogEvent, 'source' | 'notificationScheduleId' | 'reminderId' | 'scheduledAt'>): void {
    this.log({
      ...event,
      notificationScheduleId: notification.id,
      reminderId: notification.reminderId,
      scheduledAt: notification.scheduledAt,
    });
  }

  private logContext(context: DeliveryContext, event: Omit<DeliveryLogEvent, 'source' | keyof DeliveryContext>): void {
    this.log({ ...event, ...context });
  }

  private log(event: Omit<DeliveryLogEvent, 'source'>): void {
    this.logger({
      source: 'notification-delivery',
      ...event,
      ...(event.error ? { error: sanitizeLogError(event.error) } : {}),
    });
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sanitizeLogError(error: string): string {
  return error
    .replace(/https?:\/\/[^\s]+/gi, '[redacted-url]')
    .replace(/\b[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[redacted-token]')
    .slice(0, 1_000);
}
