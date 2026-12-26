import { describe, expect, it } from 'vitest';
import type { PushSubscriptionRecord } from '../../src/domain/types';
import type { AccessIdentity } from '../../worker/access';
import { createApp } from '../../worker/app';
import { DeliveryService } from '../../worker/deliveryService';
import type { Env } from '../../worker/env';
import type { PushGateway, PushResult } from '../../worker/push';
import { ReminderService } from '../../worker/reminderService';
import { MemoryRepository } from '../helpers/memoryRepository';

const identity: AccessIdentity = {
  subject: 'same-access-subject',
  email: 'same@example.com',
  displayName: 'Same User',
};

class RecordingGateway implements PushGateway {
  endpoints: string[] = [];

  async send(subscription: PushSubscriptionRecord): Promise<PushResult> {
    this.endpoints.push(subscription.endpoint);
    return { ok: true, invalid: false, httpStatus: 201, error: null };
  }
}

describe('multiple devices for one account', () => {
  it('shares one stable user account and sends test notifications to every registered device', async () => {
    const repository = new MemoryRepository();
    const gateway = new RecordingGateway();
    let id = 0;
    const createId = () => `id-${++id}`;
    const deliveryService = new DeliveryService(repository, gateway, createId, () => undefined);
    const handler = createApp({
      repository,
      reminderService: new ReminderService(repository, createId),
      deliveryService,
      now: () => new Date('2026-07-12T00:00:00.000Z'),
      createId,
      createUserId: () => 'stable-same-user',
      resolveIdentity: async () => identity,
    });
    const env = { ASSETS: { fetch: () => new Response('asset') } } as unknown as Env;
    const request = (path: string, init: RequestInit = {}) => handler(new Request(`https://example.com${path}`, init), env);

    for (const endpoint of ['https://push.example/iphone', 'https://push.example/ipad', 'https://push.example/pc']) {
      const response = await request('/api/push/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint, keys: { p256dh: `${endpoint}-key`, auth: `${endpoint}-auth` } }),
      });
      expect(response.status).toBe(201);
    }

    const test = await request('/api/push/test', { method: 'POST' });
    expect(test.status).toBe(200);
    expect(new Set(gateway.endpoints)).toEqual(new Set([
      'https://push.example/iphone',
      'https://push.example/ipad',
      'https://push.example/pc',
    ]));
    expect((await test.json() as { successCount: number }).successCount).toBe(3);
    expect(repository.identityUsers.get(identity.subject)).toBe('stable-same-user');
  });
});
