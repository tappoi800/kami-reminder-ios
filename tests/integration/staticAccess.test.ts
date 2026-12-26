import { describe, expect, it } from 'vitest';
import { createApp } from '../../worker/app';
import type { Env } from '../../worker/env';
import { ReminderService } from '../../worker/reminderService';
import { MemoryRepository } from '../helpers/memoryRepository';

function setup(verified: boolean) {
  const repository = new MemoryRepository();
  const handler = createApp({
    repository,
    reminderService: new ReminderService(repository),
    deliveryService: null,
    verifyRequest: async () => verified,
  });
  const env = {
    ASSETS: { fetch: () => new Response('private-app-shell') },
  } as unknown as Env;
  return (path: string) => handler(new Request(`https://example.com${path}`), env);
}

describe('static application access', () => {
  it('does not expose the app shell without a valid authenticated identity', async () => {
    const response = await setup(false)('/');
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('Not Found');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('serves the app shell after authentication', async () => {
    const response = await setup(true)('/');
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('private-app-shell');
  });
});
