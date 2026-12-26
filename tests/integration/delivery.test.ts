import { describe, expect, it } from 'vitest';
import type { NotificationSchedule, PushSubscriptionRecord, Reminder } from '../../src/domain/types';
import { DeliveryService, type DeliveryLogEvent } from '../../worker/deliveryService';
import type { PushGateway, PushResult } from '../../worker/push';
import { MemoryRepository } from '../helpers/memoryRepository';

const accepted: PushResult = { ok: true, invalid: false, httpStatus: 201, error: null };
const rejected: PushResult = { ok: false, invalid: false, httpStatus: 503, error: 'Push API HTTP 503' };

type GatewayHandler = (payload: unknown, callIndex: number) => PushResult | Promise<PushResult>;

class FakeGateway implements PushGateway {
  calls = 0;
  payloads: unknown[] = [];

  constructor(private readonly handler: PushResult | GatewayHandler) {}

  async send(_subscription: PushSubscriptionRecord, payload: unknown): Promise<PushResult> {
    const callIndex = this.calls;
    this.calls += 1;
    this.payloads.push(payload);
    return typeof this.handler === 'function' ? this.handler(payload, callIndex) : this.handler;
  }
}

function reminder(id = 'r1'): Reminder {
  return {
    id,
    content: '予定\n持ち物を確認',
    scheduledAt: '2026-07-12T01:30:00.000Z',
    createdAt: '2026-07-11T00:00:00.000Z',
    updatedAt: '2026-07-11T00:00:00.000Z',
  };
}

function notification(id = 'n1', reminderId = 'r1'): NotificationSchedule {
  return {
    id,
    reminderId,
    scheduledAt: '2026-07-12T01:00:00.000Z',
    kind: 'minutes_30',
    status: 'pending',
    attemptCount: 0,
    nextAttemptAt: '2026-07-12T01:00:00.000Z',
    sentAt: null,
    lastError: null,
    createdAt: '2026-07-11T00:00:00.000Z',
    updatedAt: '2026-07-11T00:00:00.000Z',
  };
}

function addSubscription(repository: MemoryRepository): void {
  repository.subscriptions.set('s1', {
    id: 's1',
    endpoint: 'https://push.example/sub',
    p256dh: 'public-key',
    auth: 'auth-secret',
    isActive: true,
    lastSuccessAt: null,
    lastFailureAt: null,
    lastError: null,
    createdAt: '2026-07-11T00:00:00.000Z',
    updatedAt: '2026-07-11T00:00:00.000Z',
  });
}

function setup(push: PushResult | GatewayHandler = accepted, logs: DeliveryLogEvent[] = []) {
  const repository = new MemoryRepository();
  const item = reminder();
  const schedule = notification();
  repository.reminders.set(item.id, item);
  repository.notifications.set(schedule.id, schedule);
  addSubscription(repository);
  const gateway = new FakeGateway(push);
  let claim = 0;
  const service = new DeliveryService(repository, gateway, () => `claim-${++claim}`, (event) => logs.push(event));
  return { repository, gateway, service, schedule, logs };
}

function setupFive(push: PushResult | GatewayHandler = accepted, logs: DeliveryLogEvent[] = []) {
  const repository = new MemoryRepository();
  for (let index = 1; index <= 5; index += 1) {
    const item = { ...reminder(`r${index}`), content: '同じ予定', scheduledAt: '2026-07-12T01:30:00.000Z' };
    const schedule = notification(`n${index}`, item.id);
    repository.reminders.set(item.id, item);
    repository.notifications.set(schedule.id, schedule);
  }
  addSubscription(repository);
  const gateway = new FakeGateway(push);
  let claim = 0;
  const service = new DeliveryService(repository, gateway, () => `claim-${++claim}`, (event) => logs.push(event));
  return { repository, gateway, service, logs };
}

function payloadData(payload: unknown): { notificationScheduleId: string } {
  return (payload as { data: { notificationScheduleId: string } }).data;
}

describe('scheduled notification delivery', () => {
  it('marks an accepted notification sent and does not send it twice', async () => {
    const { repository, gateway, service, schedule } = setup();
    await service.processDue(new Date(schedule.scheduledAt));
    await service.processDue(new Date(schedule.scheduledAt));
    expect(repository.notifications.get(schedule.id)?.status).toBe('sent');
    expect(gateway.calls).toBe(1);
  });

  it('terminates a failed notification and never sends it again', async () => {
    const { repository, gateway, service, schedule } = setup(rejected);
    await service.processDue(new Date(schedule.scheduledAt));
    await service.processDue(new Date('2026-07-12T01:10:00.000Z'));
    expect(repository.notifications.get(schedule.id)).toMatchObject({
      status: 'expired',
      attemptCount: 1,
      lastError: 'Push API HTTP 503',
      nextAttemptAt: null,
      claimToken: null,
      claimedAt: null,
    });
    expect(gateway.calls).toBe(1);
  });

  it('does not resend when PushGateway throws an exception', async () => {
    const { repository, gateway, service, schedule } = setup(async () => {
      throw new Error('PushGateway exploded');
    });
    await service.processDue(new Date(schedule.scheduledAt));
    await service.processDue(new Date('2026-07-12T01:10:00.000Z'));
    expect(gateway.calls).toBe(1);
    expect(repository.notifications.get(schedule.id)).toMatchObject({
      status: 'expired',
      attemptCount: 1,
      nextAttemptAt: null,
      lastError: 'PushGateway exploded',
      claimToken: null,
      claimedAt: null,
    });
  });

  it('terminates without Push when subscription lookup throws', async () => {
    const { repository, gateway, service, schedule } = setup();
    repository.listActivePushSubscriptions = async () => {
      throw new Error('subscription lookup failed');
    };
    await service.processDue(new Date(schedule.scheduledAt));
    await service.processDue(new Date('2026-07-12T01:10:00.000Z'));
    expect(gateway.calls).toBe(0);
    expect(repository.notifications.get(schedule.id)).toMatchObject({
      status: 'expired', nextAttemptAt: null, lastError: 'subscription lookup failed', claimToken: null,
    });
  });

  it('terminates a legacy retrying notification immediately without calling Push', async () => {
    const { repository, gateway, service, schedule } = setup();
    repository.notifications.set(schedule.id, {
      ...schedule,
      status: 'retrying',
      attemptCount: 3,
      nextAttemptAt: '2026-07-13T01:20:00.000Z',
    });
    await service.processDue(new Date(schedule.scheduledAt));
    expect(repository.notifications.get(schedule.id)).toMatchObject({
      status: 'expired',
      attemptCount: 3,
      nextAttemptAt: null,
      claimToken: null,
      claimedAt: null,
      lastError: '再送廃止前の失敗通知を終端化しました',
    });
    expect(gateway.calls).toBe(0);
  });

  it('disables an invalid subscription', async () => {
    const { repository, service, schedule } = setup({
      ok: false,
      invalid: true,
      httpStatus: 410,
      error: 'Push API HTTP 410',
    });
    await service.processDue(new Date(schedule.scheduledAt));
    expect(repository.subscriptions.get('s1')).toMatchObject({ isActive: false, lastError: 'Push API HTTP 410' });
    expect(repository.notifications.get(schedule.id)).toMatchObject({
      status: 'expired', nextAttemptAt: null, lastError: 'Push API HTTP 410',
    });
  });

  it('marks the notification sent when at least one subscription succeeds', async () => {
    const { repository, gateway, service, schedule } = setup((_payload, callIndex) =>
      callIndex === 0 ? accepted : rejected);
    repository.subscriptions.set('s2', {
      ...repository.subscriptions.get('s1')!,
      id: 's2',
      endpoint: 'https://push.example/second',
    });
    await service.processDue(new Date(schedule.scheduledAt));
    expect(gateway.calls).toBe(2);
    expect(repository.notifications.get(schedule.id)).toMatchObject({
      status: 'sent', sentAt: schedule.scheduledAt, attemptCount: 1,
    });
    expect(repository.subscriptions.get('s1')?.lastSuccessAt).toBe(schedule.scheduledAt);
    expect(repository.subscriptions.get('s2')?.lastError).toBe('Push API HTTP 503');
  });

  it('keeps a successful notification sent when only diagnostic persistence fails', async () => {
    const { repository, gateway, service, schedule } = setup();
    repository.markPushSuccess = async () => {
      throw new Error('diagnostic write failed');
    };
    await service.processDue(new Date(schedule.scheduledAt));
    await service.processDue(new Date('2026-07-12T01:10:00.000Z'));
    expect(gateway.calls).toBe(1);
    expect(repository.notifications.get(schedule.id)).toMatchObject({ status: 'sent', sentAt: schedule.scheduledAt });
  });

  it('does not send removed reminders', async () => {
    const { repository, gateway, service, schedule } = setup();
    repository.reminders.delete('r1');
    await service.processDue(new Date(schedule.scheduledAt));
    expect(gateway.calls).toBe(0);
    expect(repository.notifications.get(schedule.id)?.status).toBe('expired');
  });

  it('records sentAt and never resends a successfully delivered notification', async () => {
    const { repository, gateway, service, schedule } = setup();
    await service.processDue(new Date(schedule.scheduledAt));
    await service.processDue(new Date('2026-07-12T01:30:00.000Z'));
    expect(repository.notifications.get(schedule.id)).toMatchObject({
      status: 'sent',
      sentAt: schedule.scheduledAt,
      attemptCount: 1,
      nextAttemptAt: null,
      claimToken: null,
      claimedAt: null,
    });
    expect(gateway.calls).toBe(1);
  });

  it('uses an empty title and the iPhone body format for test notifications', async () => {
    const { gateway, service } = setup();
    await service.sendTest(new Date('2026-07-12T00:00:00.000Z'));
    expect(gateway.payloads).toEqual([{
      title: '',
      body: 'テスト通知\n\n神リマインダーの通知テストです。（7月12日 09:00）',
      data: {
        url: '/diagnostics',
        notificationScheduleId: 'test-claim-1',
        scheduledAt: '2026-07-12T00:00:00.000Z',
      },
    }]);
  });
});

describe('same-time delivery isolation', () => {
  it('sends all five logical notifications and gives every one a distinct tag', async () => {
    const { repository, gateway, service } = setupFive();
    const result = await service.processDue(new Date('2026-07-12T01:00:00.000Z'));
    expect(result).toEqual({ examined: 5, sent: 5, retried: 0, expired: 0 });
    expect(gateway.calls).toBe(5);
    expect(new Set(gateway.payloads.map((payload) => payloadData(payload).notificationScheduleId)).size).toBe(5);
    expect([...repository.notifications.values()].every((item) => item.status === 'sent')).toBe(true);
  });

  it('does not lose notifications across 50 runs with randomized completion order', async () => {
    for (let run = 0; run < 50; run += 1) {
      const { repository, gateway, service } = setupFive(async () => {
        await new Promise((resolve) => setTimeout(resolve, Math.floor(Math.random() * 5)));
        return accepted;
      });
      await service.processDue(new Date('2026-07-12T01:00:00.000Z'));
      expect(gateway.calls, `run ${run + 1}`).toBe(5);
      expect(
        [...repository.notifications.values()].filter((item) => item.status === 'sent').length,
        `run ${run + 1}`,
      ).toBe(5);
    }
  });

  it('continues the remaining four notifications when one Push request fails', async () => {
    const { repository, gateway, service } = setupFive((payload) =>
      payloadData(payload).notificationScheduleId === 'n3' ? rejected : accepted);
    const result = await service.processDue(new Date('2026-07-12T01:00:00.000Z'));
    expect(gateway.calls).toBe(5);
    expect(result).toEqual({ examined: 5, sent: 4, retried: 0, expired: 1 });
    expect(repository.notifications.get('n3')).toMatchObject({
      status: 'expired', nextAttemptAt: null, lastError: 'Push API HTTP 503',
    });
    expect([...repository.notifications.values()].filter((item) => item.status === 'sent')).toHaveLength(4);
  });

  it('isolates an unexpected repository exception to its notification', async () => {
    const { repository, gateway, service } = setupFive();
    const getReminder = repository.getReminder.bind(repository);
    repository.getReminder = async (id: string) => {
      if (id === 'r3') throw new Error('temporary D1 failure');
      return getReminder(id);
    };
    const result = await service.processDue(new Date('2026-07-12T01:00:00.000Z'));
    expect(gateway.calls).toBe(4);
    expect(result).toEqual({ examined: 5, sent: 4, retried: 0, expired: 1 });
    expect(repository.notifications.get('n3')).toMatchObject({
      status: 'expired', nextAttemptAt: null, lastError: 'temporary D1 failure', claimToken: null,
    });
    expect([...repository.notifications.values()].filter((item) => item.status === 'sent')).toHaveLength(4);
  });

  it('falls back to terminal expiration if the primary failure transition throws', async () => {
    const { repository, gateway, service, schedule } = setup(rejected);
    repository.markNotificationFailed = async () => {
      throw new Error('temporary transition failure');
    };
    await service.processDue(new Date(schedule.scheduledAt));
    await service.processDue(new Date('2026-07-12T01:10:00.000Z'));
    expect(gateway.calls).toBe(1);
    expect(repository.notifications.get(schedule.id)).toMatchObject({
      status: 'expired',
      nextAttemptAt: null,
      lastError: 'Push API HTTP 503',
      claimToken: null,
      claimedAt: null,
    });
  });

  it('uses the claimed attempt as a fence when all terminal updates initially fail', async () => {
    const { repository, gateway, service, schedule } = setup(rejected);
    const markExpired = repository.markNotificationExpired.bind(repository);
    repository.markNotificationFailed = async () => {
      throw new Error('primary transition unavailable');
    };
    repository.markNotificationExpired = async () => {
      throw new Error('fallback transition unavailable');
    };

    await service.processDue(new Date(schedule.scheduledAt));
    expect(repository.notifications.get(schedule.id)).toMatchObject({
      status: 'pending', attemptCount: 1, claimToken: 'claim-1',
    });

    repository.markNotificationExpired = markExpired;
    await service.processDue(new Date('2026-07-12T01:06:00.000Z'));
    expect(gateway.calls).toBe(1);
    expect(repository.notifications.get(schedule.id)).toMatchObject({
      status: 'expired',
      attemptCount: 1,
      nextAttemptAt: null,
      lastError: '送信試行済みの未完了通知を再送せず終端化しました',
      claimToken: null,
      claimedAt: null,
    });
  });

  it('prevents duplicate sends when two Cron executions overlap', async () => {
    const logs: DeliveryLogEvent[] = [];
    const { repository, gateway } = setupFive(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2));
      return accepted;
    }, logs);
    let leftClaim = 0;
    let rightClaim = 0;
    const left = new DeliveryService(repository, gateway, () => `left-${++leftClaim}`, (event) => logs.push(event));
    const right = new DeliveryService(repository, gateway, () => `right-${++rightClaim}`, (event) => logs.push(event));
    await Promise.all([
      left.processDue(new Date('2026-07-12T01:00:00.000Z')),
      right.processDue(new Date('2026-07-12T01:00:00.000Z')),
    ]);
    expect(gateway.calls).toBe(5);
    expect([...repository.notifications.values()].every((item) => item.status === 'sent')).toBe(true);
    for (let index = 1; index <= 5; index += 1) {
      const claims = logs.filter((event) => event.event === 'claim-result' && event.notificationScheduleId === `n${index}`);
      expect(claims.filter((event) => event.claimSucceeded)).toHaveLength(1);
    }
  });

  it('does not mix a failed notification with a later notification from another reminder', async () => {
    const { repository, gateway, service, schedule } = setup((_payload, callIndex) => callIndex === 0 ? rejected : accepted);
    const laterReminder = { ...reminder('r2'), content: '予定B', scheduledAt: '2026-07-12T01:40:00.000Z' };
    const laterNotification = {
      ...notification('n2', 'r2'),
      scheduledAt: '2026-07-12T01:10:00.000Z',
      nextAttemptAt: '2026-07-12T01:10:00.000Z',
    };
    repository.reminders.set(laterReminder.id, laterReminder);
    repository.notifications.set(laterNotification.id, laterNotification);

    await service.processDue(new Date(schedule.scheduledAt));
    await service.processDue(new Date(laterNotification.scheduledAt));

    expect(gateway.payloads.map((payload) => payloadData(payload).notificationScheduleId)).toEqual(['n1', 'n2']);
    expect(repository.notifications.get('n1')?.status).toBe('expired');
    expect(repository.notifications.get('n2')?.status).toBe('sent');
  });

  it('does not mix a failed notification with a later notification from the same reminder', async () => {
    const { repository, gateway, service, schedule } = setup((_payload, callIndex) => callIndex === 0 ? rejected : accepted);
    const laterNotification = {
      ...notification('n2', 'r1'),
      scheduledAt: '2026-07-12T01:20:00.000Z',
      nextAttemptAt: '2026-07-12T01:20:00.000Z',
      kind: 'minutes_10' as const,
    };
    repository.notifications.set(laterNotification.id, laterNotification);

    await service.processDue(new Date(schedule.scheduledAt));
    await service.processDue(new Date(laterNotification.scheduledAt));

    expect(gateway.payloads.map((payload) => payloadData(payload).notificationScheduleId)).toEqual(['n1', 'n2']);
    expect(repository.notifications.get('n1')?.status).toBe('expired');
    expect(repository.notifications.get('n2')?.status).toBe('sent');
  });

  it('emits per-notification claim, Push status, state, and tag logs without secrets', async () => {
    const logs: DeliveryLogEvent[] = [];
    const { service } = setupFive(accepted, logs);
    await service.processDue(new Date('2026-07-12T01:00:00.000Z'));
    for (let index = 1; index <= 5; index += 1) {
      const id = `n${index}`;
      expect(logs).toContainEqual(expect.objectContaining({
        event: 'claim-result', notificationScheduleId: id, reminderId: `r${index}`, claimSucceeded: true,
      }));
      expect(logs).toContainEqual(expect.objectContaining({
        event: 'push-response', notificationScheduleId: id, httpStatus: 201, tag: id, attemptCount: 1,
      }));
      expect(logs).toContainEqual(expect.objectContaining({
        event: 'state-transition', notificationScheduleId: id, state: 'sent',
      }));
    }
    const serialized = JSON.stringify(logs);
    expect(serialized).not.toContain('auth-secret');
    expect(serialized).not.toContain('public-key');
    expect(serialized).not.toContain('push.example');
  });

  it('redacts endpoint URLs and token-shaped values from error logs', async () => {
    const logs: DeliveryLogEvent[] = [];
    const { service, schedule } = setup({
      ok: false,
      invalid: false,
      httpStatus: null,
      error: 'failed https://push.example/private-token eyJheader.payload.signature',
    }, logs);
    await service.processDue(new Date(schedule.scheduledAt));
    const serialized = JSON.stringify(logs);
    expect(serialized).toContain('[redacted-url]');
    expect(serialized).toContain('[redacted-token]');
    expect(serialized).not.toContain('private-token');
    expect(serialized).not.toContain('eyJheader.payload.signature');
  });
});
