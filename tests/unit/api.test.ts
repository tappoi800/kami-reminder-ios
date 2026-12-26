import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../src/api';

function response(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('browser API client recovery', () => {
  it('retries a transient GET failure once', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError('temporary network failure'))
      .mockResolvedValueOnce(response({ reminders: [] }));
    vi.stubGlobal('fetch', fetchMock);

    const pending = api.listReminders();
    await vi.advanceTimersByTimeAsync(250);

    await expect(pending).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('aborts a stuck GET and does not leave it pending forever', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    }));
    vi.stubGlobal('fetch', fetchMock);

    const pending = expect(api.listReminders()).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
      message: expect.stringContaining('タイムアウト'),
    });

    await vi.advanceTimersByTimeAsync(16_500);
    await pending;
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reuses the same idempotency key when retrying reminder creation', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError('temporary network failure'))
      .mockResolvedValueOnce(response({ reminder: { id: 'reminder-1' } }));
    vi.stubGlobal('fetch', fetchMock);

    const pending = api.createReminder({ content: '予定', scheduledAtText: '2026/8/10 12:00' });
    await vi.advanceTimersByTimeAsync(250);
    await pending;

    const firstHeaders = new Headers(fetchMock.mock.calls[0][1]?.headers);
    const secondHeaders = new Headers(fetchMock.mock.calls[1][1]?.headers);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(firstHeaders.get('Idempotency-Key')).toBeTruthy();
    expect(secondHeaders.get('Idempotency-Key')).toBe(firstHeaders.get('Idempotency-Key'));
  });
});
