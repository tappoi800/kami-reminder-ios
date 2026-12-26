import { describe, expect, it } from 'vitest';
import type { AccessIdentity } from '../../worker/access';
import { createApp } from '../../worker/app';
import type { Env } from '../../worker/env';
import { ReminderService } from '../../worker/reminderService';
import { MemoryRepository } from '../helpers/memoryRepository';

const fixedNow = new Date('2026-07-12T00:00:00.000Z');

const owner: AccessIdentity = {
  subject: 'owner-subject',
  email: 'owner@example.com',
  displayName: 'Owner',
};

const family: AccessIdentity = {
  subject: 'family-subject',
  email: 'family@example.com',
  displayName: 'Family',
};

describe('legacy data ownership adoption', () => {
  it('assigns unowned reminders and subscriptions to the first authenticated user only', async () => {
    const repository = new MemoryRepository();
    repository.reminders.set('legacy-reminder', {
      id: 'legacy-reminder',
      content: '既存の予定',
      scheduledAt: '2026-07-13T00:00:00.000Z',
      createdAt: '2026-07-10T00:00:00.000Z',
      updatedAt: '2026-07-10T00:00:00.000Z',
    });
    repository.subscriptions.set('legacy-subscription', {
      id: 'legacy-subscription',
      endpoint: 'https://push.example/legacy',
      p256dh: 'legacy-key',
      auth: 'legacy-auth',
      isActive: true,
      lastSuccessAt: null,
      lastFailureAt: null,
      lastError: null,
      createdAt: '2026-07-10T00:00:00.000Z',
      updatedAt: '2026-07-10T00:00:00.000Z',
    });

    const reminderService = new ReminderService(repository);
    let userId = 0;
    const handler = createApp({
      repository,
      reminderService,
      deliveryService: null,
      now: () => fixedNow,
      createUserId: () => `stable-user-${++userId}`,
      resolveIdentity: async (request) => request.headers.get('X-Test-User') === 'owner' ? owner : family,
    });
    const env = { ASSETS: { fetch: () => new Response('asset') } } as unknown as Env;
    const request = (user: 'owner' | 'family', path: string) => handler(new Request(`https://example.com${path}`, {
      headers: { 'X-Test-User': user },
    }), env);

    const ownerList = await request('owner', '/api/reminders');
    expect((await ownerList.json() as { reminders: Array<{ id: string }> }).reminders.map((item) => item.id))
      .toEqual(['legacy-reminder']);
    expect((await request('owner', '/api/diagnostics').then((response) => response.json()) as {
      diagnostics: { activeSubscriptionCount: number };
    }).diagnostics.activeSubscriptionCount).toBe(1);

    const familyList = await request('family', '/api/reminders');
    expect((await familyList.json() as { reminders: unknown[] }).reminders).toEqual([]);
    expect((await request('family', '/api/diagnostics').then((response) => response.json()) as {
      diagnostics: { activeSubscriptionCount: number };
    }).diagnostics.activeSubscriptionCount).toBe(0);
    expect(repository.legacyOwnerUserId).toBe(repository.identityUsers.get(owner.subject));
    expect(repository.identityUsers.get(owner.subject)).not.toBe(repository.identityUsers.get(family.subject));
  });
});
