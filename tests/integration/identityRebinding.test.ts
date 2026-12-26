import { describe, expect, it } from 'vitest';
import type { AccessIdentity } from '../../worker/access';
import { createApp } from '../../worker/app';
import type { Env } from '../../worker/env';
import { ReminderService } from '../../worker/reminderService';
import { MemoryRepository } from '../helpers/memoryRepository';

const fixedNow = new Date('2026-07-12T00:00:00.000Z');
const email = 'same-google-account@example.com';

describe('Access identity rebinding', () => {
  it('keeps the same app user and data when Access sub changes for the same verified email', async () => {
    const repository = new MemoryRepository();
    let currentIdentity: AccessIdentity = {
      subject: 'old-access-subject',
      email,
      displayName: 'Same Person',
    };
    let reminderId = 0;
    let appUserId = 0;
    const createId = () => `reminder-${++reminderId}`;
    const handler = createApp({
      repository,
      reminderService: new ReminderService(repository, createId),
      deliveryService: null,
      now: () => fixedNow,
      createId,
      createUserId: () => `stable-user-${++appUserId}`,
      resolveIdentity: async () => currentIdentity,
    });
    const env = { ASSETS: { fetch: () => new Response('asset') } } as unknown as Env;
    const request = (path: string, init: RequestInit = {}) => handler(new Request(`https://example.com${path}`, init), env);

    const created = await request('/api/reminders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'create-before-sub-change' },
      body: JSON.stringify({ content: 'sub変更後も残る予定', scheduledAtText: '2026/7/13 15:00' }),
    });
    expect(created.status).toBe(201);
    const stableUserId = repository.identityUsers.get('old-access-subject');
    expect(stableUserId).toBe('stable-user-1');

    currentIdentity = {
      subject: 'new-access-subject',
      email,
      displayName: 'Same Person',
    };
    const list = await request('/api/reminders');
    expect(list.status).toBe(200);
    expect((await list.json() as { reminders: Array<{ content: string }> }).reminders.map((item) => item.content))
      .toEqual(['sub変更後も残る予定']);
    expect(repository.identityUsers.get('new-access-subject')).toBe(stableUserId);
    expect(repository.users.size).toBe(1);
    expect(appUserId).toBe(1);
  });

  it('does not merge two different verified emails into one app user', async () => {
    const repository = new MemoryRepository();
    const first = await repository.resolveUser(
      { subject: 'subject-a', email: 'a@example.com', displayName: 'A' },
      fixedNow.toISOString(),
      () => 'stable-a',
    );
    const second = await repository.resolveUser(
      { subject: 'subject-b', email: 'b@example.com', displayName: 'B' },
      fixedNow.toISOString(),
      () => 'stable-b',
    );
    expect(first).toBe('stable-a');
    expect(second).toBe('stable-b');
    expect(first).not.toBe(second);
  });
});
