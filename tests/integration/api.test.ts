import { describe, expect, it } from 'vitest';
import { createApp } from '../../worker/app';
import { ReminderService } from '../../worker/reminderService';
import type { Env } from '../../worker/env';
import { MemoryRepository } from '../helpers/memoryRepository';

const fixedNow = new Date('2026-07-12T00:00:00.000Z');

function setup(verified = true) {
  const repository = new MemoryRepository();
  let id = 0;
  const createId = () => `id-${++id}`;
  const reminderService = new ReminderService(repository, createId);
  const handler = createApp({
    repository,
    reminderService,
    deliveryService: null,
    now: () => fixedNow,
    createId,
    verifyRequest: async () => verified,
  });
  const env = { ASSETS: { fetch: () => new Response('asset') } } as unknown as Env;
  const request = (path: string, init?: RequestInit) => handler(new Request(`https://example.com${path}`, init), env);
  return { repository, request };
}

const input = { content: '通院\n診察券', scheduledAtText: '2026/7/13 15:00' };

describe('Worker reminder API', () => {
  it('creates once for a repeated idempotency key and lists the reminder', async () => {
    const { repository, request } = setup();
    const init = { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'same-key' }, body: JSON.stringify(input) };
    const first = await request('/api/reminders', init);
    const second = await request('/api/reminders', init);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(await second.json()).toEqual(await first.json());
    expect(repository.reminders.size).toBe(1);

    const listed = await request('/api/reminders');
    const body = await listed.json() as { reminders: Array<{ content: string }> };
    expect(body.reminders.map((item) => item.content)).toEqual(['通院\n診察券']);
  });

  it('validates required fields and future minutes', async () => {
    const { request } = setup();
    const response = await request('/api/reminders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'invalid' },
      body: JSON.stringify({ content: ' ', scheduledAtText: '2026/7/12 09:00' }),
    });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ fields: { content: expect.any(String), scheduledAtText: expect.any(String) } });
  });

  it('returns field errors instead of a server error when JSON fields are missing', async () => {
    const { request } = setup();
    const response = await request('/api/reminders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'missing' },
      body: '{}',
    });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ fields: { content: expect.any(String), scheduledAtText: expect.any(String) } });
  });

  it('accepts an extended relative date-time through the API and stores UTC ISO', async () => {
    const { request } = setup();
    const response = await request('/api/reminders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'relative-date' },
      body: JSON.stringify({ content: '相対日時', scheduledAtText: '5日後15:10' }),
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ reminder: { scheduledAt: '2026-07-17T06:10:00.000Z' } });
  });

  it('keeps schedule times for text-only edits and regenerates for date edits', async () => {
    const { request } = setup();
    const createdResponse = await request('/api/reminders', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'create' }, body: JSON.stringify(input),
    });
    const created = (await createdResponse.json() as { reminder: { id: string; notifications: Array<{ scheduledAt: string }> } }).reminder;
    const originalTimes = created.notifications.map((item) => item.scheduledAt);

    const textEdit = await request(`/api/reminders/${created.id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...input, content: '通院（変更）' }),
    });
    const textEdited = (await textEdit.json() as { reminder: { notifications: Array<{ scheduledAt: string }> } }).reminder;
    expect(textEdited.notifications.map((item) => item.scheduledAt)).toEqual(originalTimes);

    const dateEdit = await request(`/api/reminders/${created.id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...input, scheduledAtText: '2026/7/20 15:00' }),
    });
    const dateEdited = (await dateEdit.json() as { reminder: { notifications: Array<{ scheduledAt: string }> } }).reminder;
    expect(dateEdited.notifications.map((item) => item.scheduledAt)).not.toEqual(originalTimes);
  });

  it('completes atomically, stops notifications, and keeps repeated completion idempotent', async () => {
    const { repository, request } = setup();
    const create = await request('/api/reminders', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'complete' }, body: JSON.stringify(input),
    });
    const id = (await create.json() as { reminder: { id: string } }).reminder.id;
    const first = await request(`/api/reminders/${id}/complete`, { method: 'POST' });
    const body = await first.json() as { stoppedCount: number };
    expect(first.status).toBe(200);
    expect(body.stoppedCount).toBeGreaterThan(0);
    expect(repository.reminders.size).toBe(0);
    expect(repository.notifications.size).toBe(0);
    const second = await request(`/api/reminders/${id}/complete`, { method: 'POST' });
    expect(second.status).toBe(200);
    expect((await second.json() as { stoppedCount: number }).stoppedCount).toBe(0);
  });

  it('deletes reminders with their notifications', async () => {
    const { repository, request } = setup();
    const create = await request('/api/reminders', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'delete' }, body: JSON.stringify(input),
    });
    const id = (await create.json() as { reminder: { id: string } }).reminder.id;
    expect((await request(`/api/reminders/${id}`, { method: 'DELETE' })).status).toBe(200);
    expect(repository.reminders.size).toBe(0);
    expect(repository.notifications.size).toBe(0);
  });

  it('rejects API access when Access verification fails', async () => {
    const { request } = setup(false);
    expect((await request('/api/reminders')).status).toBe(401);
  });
});

