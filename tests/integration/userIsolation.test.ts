import { describe, expect, it } from 'vitest';
import type { NotificationSchedule, PushSubscriptionRecord, Reminder } from '../../src/domain/types';
import type { AccessIdentity } from '../../worker/access';
import { createApp } from '../../worker/app';
import { DeliveryService } from '../../worker/deliveryService';
import type { Env } from '../../worker/env';
import type { PushGateway, PushResult } from '../../worker/push';
import { ReminderService } from '../../worker/reminderService';
import { MemoryRepository } from '../helpers/memoryRepository';

const fixedNow = new Date('2026-07-12T00:00:00.000Z');

const identities: Record<string, AccessIdentity> = {
  a: { subject: 'subject-a', email: 'a@example.com', displayName: 'A' },
  b: { subject: 'subject-b', email: 'b@example.com', displayName: 'B' },
};

class RecordingGateway implements PushGateway {
  endpoints: string[] = [];

  async send(subscription: PushSubscriptionRecord): Promise<PushResult> {
    this.endpoints.push(subscription.endpoint);
    return { ok: true, invalid: false, httpStatus: 201, error: null };
  }
}

function apiSetup() {
  const repository = new MemoryRepository();
  const gateway = new RecordingGateway();
  let id = 0;
  let userId = 0;
  const createId = () => `id-${++id}`;
  const createUserId = () => `user-${++userId}`;
  const reminderService = new ReminderService(repository, createId);
  const deliveryService = new DeliveryService(repository, gateway, createId, () => undefined);
  const handler = createApp({
    repository,
    reminderService,
    deliveryService,
    now: () => fixedNow,
    createId,
    createUserId,
    resolveIdentity: async (request) => identities[request.headers.get('X-Test-User') ?? ''] ?? null,
  });
  const env = { ASSETS: { fetch: () => new Response('asset') } } as unknown as Env;
  const request = (user: keyof typeof identities, path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set('X-Test-User', user);
    return handler(new Request(`https://example.com${path}`, { ...init, headers }), env);
  };
  return { repository, gateway, request };
}

const input = { content: '家族別の予定', scheduledAtText: '2026/7/13 15:00' };

describe('authenticated user isolation', () => {
  it('keeps reminders and idempotency responses separate for every user', async () => {
    const { repository, request } = apiSetup();
    const create = (user: 'a' | 'b') => request(user, '/api/reminders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'same-device-key' },
      body: JSON.stringify({ ...input, content: `予定-${user}` }),
    });

    const aResponse = await create('a');
    const bResponse = await create('b');
    expect(aResponse.status).toBe(201);
    expect(bResponse.status).toBe(201);
    const aId = (await aResponse.json() as { reminder: { id: string } }).reminder.id;
    const bId = (await bResponse.json() as { reminder: { id: string } }).reminder.id;
    expect(aId).not.toBe(bId);
    expect(repository.reminders.size).toBe(2);
    expect(repository.idempotency.size).toBe(2);

    const aList = await request('a', '/api/reminders');
    const bList = await request('b', '/api/reminders');
    expect((await aList.json() as { reminders: Array<{ id: string }> }).reminders.map((item) => item.id)).toEqual([aId]);
    expect((await bList.json() as { reminders: Array<{ id: string }> }).reminders.map((item) => item.id)).toEqual([bId]);
  });

  it('returns not found when another user tries to read, edit, complete, or delete a reminder', async () => {
    const { repository, request } = apiSetup();
    const created = await request('a', '/api/reminders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'owner-create' },
      body: JSON.stringify(input),
    });
    const id = (await created.json() as { reminder: { id: string } }).reminder.id;

    expect((await request('b', `/api/reminders/${id}`)).status).toBe(404);
    expect((await request('b', `/api/reminders/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...input, content: '不正変更' }),
    })).status).toBe(404);
    expect((await request('b', `/api/reminders/${id}/complete`, { method: 'POST' })).status).toBe(404);
    expect((await request('b', `/api/reminders/${id}`, { method: 'DELETE' })).status).toBe(404);
    expect(repository.reminders.get(id)?.content).toBe(input.content);
    expect((await request('a', `/api/reminders/${id}`)).status).toBe(200);
  });

  it('sends test notifications only to the current user devices', async () => {
    const { gateway, request } = apiSetup();
    const subscribe = (user: 'a' | 'b', endpoint: string) => request(user, '/api/push/subscriptions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint, keys: { p256dh: `${user}-key`, auth: `${user}-auth` } }),
    });
    expect((await subscribe('a', 'https://push.example/a')).status).toBe(201);
    expect((await subscribe('b', 'https://push.example/b')).status).toBe(201);

    expect((await request('a', '/api/push/test', { method: 'POST' })).status).toBe(200);
    expect(gateway.endpoints).toEqual(['https://push.example/a']);
    gateway.endpoints.length = 0;
    expect((await request('b', '/api/push/test', { method: 'POST' })).status).toBe(200);
    expect(gateway.endpoints).toEqual(['https://push.example/b']);
  });
});

describe('scheduled notification ownership', () => {
  it('delivers a reminder only to subscriptions owned by the same user', async () => {
    const repository = new MemoryRepository();
    const gateway = new RecordingGateway();
    const reminder: Reminder = {
      id: 'r-a',
      content: 'Aだけの予定',
      scheduledAt: '2026-07-12T01:30:00.000Z',
      createdAt: '2026-07-11T00:00:00.000Z',
      updatedAt: '2026-07-11T00:00:00.000Z',
    };
    const notification: NotificationSchedule = {
      id: 'n-a',
      reminderId: reminder.id,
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
    repository.reminders.set(reminder.id, reminder);
    repository.reminderOwners.set(reminder.id, 'user-a');
    repository.notifications.set(notification.id, notification);
    for (const user of ['a', 'b'] as const) {
      const id = `s-${user}`;
      repository.subscriptions.set(id, {
        id,
        endpoint: `https://push.example/${user}`,
        p256dh: `${user}-key`,
        auth: `${user}-auth`,
        isActive: true,
        lastSuccessAt: null,
        lastFailureAt: null,
        lastError: null,
        createdAt: '2026-07-11T00:00:00.000Z',
        updatedAt: '2026-07-11T00:00:00.000Z',
      });
      repository.subscriptionOwners.set(id, `user-${user}`);
    }

    const service = new DeliveryService(repository, gateway, () => 'claim', () => undefined);
    await service.processDue(new Date(notification.scheduledAt));
    expect(gateway.endpoints).toEqual(['https://push.example/a']);
    expect(repository.notifications.get(notification.id)?.status).toBe('sent');
  });
});
