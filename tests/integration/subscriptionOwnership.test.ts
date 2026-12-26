import { describe, expect, it } from 'vitest';
import type { PushSubscriptionRecord } from '../../src/domain/types';
import type { AccessIdentity } from '../../worker/access';
import { createApp } from '../../worker/app';
import { DeliveryService } from '../../worker/deliveryService';
import type { Env } from '../../worker/env';
import type { PushGateway, PushResult } from '../../worker/push';
import { ReminderService } from '../../worker/reminderService';
import { MemoryRepository } from '../helpers/memoryRepository';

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

function createTestApp() {
  const repository = new MemoryRepository();
  const gateway = new RecordingGateway();
  let id = 0;
  let userId = 0;
  const createId = () => `id-${++id}`;
  const handler = createApp({
    repository,
    reminderService: new ReminderService(repository, createId),
    deliveryService: new DeliveryService(repository, gateway, createId, () => undefined),
    now: () => new Date('2026-07-12T00:00:00.000Z'),
    createId,
    createUserId: () => `stable-user-${++userId}`,
    resolveIdentity: async (request) => identities[request.headers.get('X-Test-User') ?? ''] ?? null,
  });
  const env = { ASSETS: { fetch: () => new Response('asset') } } as unknown as Env;
  const request = (user: 'a' | 'b', path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set('X-Test-User', user);
    return handler(new Request(`https://example.com${path}`, { ...init, headers }), env);
  };
  const subscribe = (user: 'a' | 'b', endpoint = 'https://push.example/shared-browser') => request(user, '/api/push/subscriptions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      endpoint,
      keys: { p256dh: `${user}-key`, auth: `${user}-auth` },
    }),
  });
  const unsubscribe = (user: 'a' | 'b', endpoint = 'https://push.example/shared-browser') => request(user, '/api/push/subscriptions', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint }),
  });
  return { repository, gateway, request, subscribe, unsubscribe };
}

describe('push subscription ownership', () => {
  it('moves a shared browser endpoint to the account that is currently logged in', async () => {
    const { gateway, request, subscribe } = createTestApp();

    expect((await subscribe('a')).status).toBe(201);
    expect((await subscribe('b')).status).toBe(201);

    const aDiagnostics = await request('a', '/api/diagnostics');
    const bDiagnostics = await request('b', '/api/diagnostics');
    expect((await aDiagnostics.json() as { diagnostics: { activeSubscriptionCount: number } }).diagnostics.activeSubscriptionCount).toBe(0);
    expect((await bDiagnostics.json() as { diagnostics: { activeSubscriptionCount: number } }).diagnostics.activeSubscriptionCount).toBe(1);

    expect((await request('a', '/api/push/test', { method: 'POST' })).status).toBe(503);
    expect((await request('b', '/api/push/test', { method: 'POST' })).status).toBe(200);
    expect(gateway.endpoints).toEqual(['https://push.example/shared-browser']);
  });

  it('disables only the current account endpoint and allows later re-enabling', async () => {
    const { request, subscribe, unsubscribe } = createTestApp();

    expect((await subscribe('a')).status).toBe(201);

    const wrongAccountDisable = await unsubscribe('b');
    expect(wrongAccountDisable.status).toBe(200);
    expect((await request('a', '/api/push/test', { method: 'POST' })).status).toBe(200);

    const ownerDisable = await unsubscribe('a');
    expect(ownerDisable.status).toBe(200);
    expect(await ownerDisable.json()).toEqual({ ok: true, disabledCount: 1 });
    expect((await request('a', '/api/push/test', { method: 'POST' })).status).toBe(503);

    expect((await subscribe('a')).status).toBe(201);
    expect((await request('a', '/api/push/test', { method: 'POST' })).status).toBe(200);
  });
});