import { describe, expect, it } from 'vitest';
import type { Reminder } from '../../src/domain/types';
import type { AccessIdentity } from '../../worker/access';
import { createApp } from '../../worker/app';
import type { Env } from '../../worker/env';
import { ReminderService } from '../../worker/reminderService';
import { MemoryRepository } from '../helpers/memoryRepository';

const identity: AccessIdentity = {
  subject: 'subject-a',
  email: 'a@example.com',
  displayName: 'A',
};

function createHistoryApp(initialNow: string) {
  const repository = new MemoryRepository();
  let currentNow = new Date(initialNow);
  let id = 0;
  const createId = () => `id-${++id}`;
  const reminderService = new ReminderService(repository, createId);
  const handler = createApp({
    repository,
    reminderService,
    deliveryService: null,
    now: () => currentNow,
    createId,
    createUserId: () => 'stable-user-a',
    resolveIdentity: async () => identity,
  });
  const env = { ASSETS: { fetch: () => new Response('asset') } } as unknown as Env;
  const request = (path: string, init: RequestInit = {}) => handler(new Request(`https://example.com${path}`, init), env);
  return {
    repository,
    request,
    setNow: (value: string) => { currentNow = new Date(value); },
  };
}

function reminder(id: string, scheduledAt: string): Reminder {
  return {
    id,
    content: `予定 ${id}`,
    scheduledAt,
    createdAt: '2026-07-12T00:00:00.000Z',
    updatedAt: '2026-07-12T00:00:00.000Z',
  };
}

describe('reminder history', () => {
  it('routes notification clicks to upcoming detail before the time and history detail after it', async () => {
    const app = createHistoryApp('2026-07-12T00:00:00.000Z');
    const userId = await app.repository.resolveUser(identity, '2026-07-12T00:00:00.000Z', () => 'stable-user-a');
    await app.repository.createReminder(reminder('future', '2026-07-13T00:00:00.000Z'), [], userId);

    const upcoming = await app.request('/api/notification-target/future');
    expect(upcoming.status).toBe(200);
    expect(await upcoming.json()).toEqual({
      target: { kind: 'upcoming', path: '/reminders/future' },
    });

    app.setNow('2026-07-14T00:00:00.000Z');
    const history = await app.request('/api/history');
    expect(history.status).toBe(200);
    expect((await history.json() as { history: Array<{ id: string }> }).history.map((item) => item.id)).toEqual(['future']);

    const elapsed = await app.request('/api/notification-target/future');
    expect(elapsed.status).toBe(200);
    expect(await elapsed.json()).toEqual({
      target: { kind: 'history', path: '/history/future' },
    });
  });

  it('keeps completed reminders in history and allows explicit permanent deletion', async () => {
    const app = createHistoryApp('2026-07-12T00:00:00.000Z');
    const userId = await app.repository.resolveUser(identity, '2026-07-12T00:00:00.000Z', () => 'stable-user-a');
    await app.repository.createReminder(reminder('complete-me', '2026-07-20T00:00:00.000Z'), [], userId);

    const completed = await app.request('/api/reminders/complete-me/complete', { method: 'POST' });
    expect(completed.status).toBe(200);

    const detail = await app.request('/api/history/complete-me');
    expect(detail.status).toBe(200);
    expect((await detail.json() as { history: { status: string } }).history.status).toBe('completed');

    const removed = await app.request('/api/reminders/complete-me', { method: 'DELETE' });
    expect(removed.status).toBe(200);
    expect((await app.request('/api/history/complete-me')).status).toBe(404);
  });

  it('shows newest scheduled time first and limits history to 100 entries', async () => {
    const app = createHistoryApp('2026-08-20T00:00:00.000Z');
    const userId = await app.repository.resolveUser(identity, '2026-08-20T00:00:00.000Z', () => 'stable-user-a');
    for (let index = 0; index < 105; index += 1) {
      const day = String(index + 1).padStart(3, '0');
      await app.repository.createReminder(reminder(`history-${day}`, new Date(Date.UTC(2026, 7, 19, 0, 0, index)).toISOString()), [], userId);
    }

    const response = await app.request('/api/history');
    const items = (await response.json() as { history: Array<{ id: string; scheduledAt: string }> }).history;
    expect(items).toHaveLength(100);
    expect(items[0].scheduledAt >= items[1].scheduledAt).toBe(true);
  });
});
