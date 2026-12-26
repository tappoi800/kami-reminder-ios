import type {
  Diagnostics,
  NotificationTarget,
  Reminder,
  ReminderHistoryEntry,
  ReminderWithNotifications,
} from './domain/types';
import type { ReminderInput } from './domain/validation';

const REQUEST_TIMEOUT_MS = 8_000;
const RETRY_DELAY_MS = 250;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type RequestOptions = {
  retries?: number;
};

async function request<T>(path: string, init?: RequestInit, options: RequestOptions = {}): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase();
  const retries = options.retries ?? (method === 'GET' ? 1 : 0);
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await requestOnce<T>(path, init);
    } catch (error) {
      lastError = error;
      if (attempt >= retries || !isRetryable(error)) throw error;
      await delay(RETRY_DELAY_MS * (attempt + 1));
    }
  }

  throw lastError;
}

async function requestOnce<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const upstreamSignal = init?.signal;
  let timedOut = false;

  const abortFromUpstream = () => controller.abort(upstreamSignal?.reason);
  if (upstreamSignal?.aborted) abortFromUpstream();
  else upstreamSignal?.addEventListener('abort', abortFromUpstream, { once: true });

  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      signal: controller.signal,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    });
  } catch (error) {
    if (timedOut) throw new ApiError('通信がタイムアウトしました。再試行してください', 0);
    if (upstreamSignal?.aborted) throw error;
    throw new ApiError('サーバーに接続できませんでした。通信状態を確認して再試行してください', 0);
  } finally {
    clearTimeout(timeout);
    upstreamSignal?.removeEventListener('abort', abortFromUpstream);
  }

  const body = await response.json().catch(() => ({ error: 'サーバーから不正な応答を受信しました' })) as {
    error?: string;
    fields?: Record<string, string>;
  };
  if (!response.ok) throw new ApiError(body.error ?? '通信に失敗しました', response.status, body.fields);
  return body as T;
}

function isRetryable(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return error.status === 0 || error.status === 408 || error.status === 425 || error.status === 429 || error.status >= 500;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export const api = {
  async listReminders(): Promise<Reminder[]> {
    return (await request<{ reminders: Reminder[] }>('/api/reminders')).reminders;
  },
  async listHistory(): Promise<ReminderHistoryEntry[]> {
    return (await request<{ history: ReminderHistoryEntry[] }>('/api/history')).history;
  },
  async getReminder(id: string): Promise<ReminderWithNotifications> {
    return (await request<{ reminder: ReminderWithNotifications }>(`/api/reminders/${encodeURIComponent(id)}`)).reminder;
  },
  async getHistory(id: string): Promise<ReminderHistoryEntry> {
    return (await request<{ history: ReminderHistoryEntry }>(`/api/history/${encodeURIComponent(id)}`)).history;
  },
  async getNotificationTarget(id: string): Promise<NotificationTarget> {
    return (await request<{ target: NotificationTarget }>(`/api/notification-target/${encodeURIComponent(id)}`)).target;
  },
  async createReminder(input: ReminderInput): Promise<ReminderWithNotifications> {
    const idempotencyKey = crypto.randomUUID();
    return (await request<{ reminder: ReminderWithNotifications }>('/api/reminders', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(input),
    }, { retries: 1 })).reminder;
  },
  async updateReminder(id: string, input: ReminderInput): Promise<ReminderWithNotifications> {
    return (await request<{ reminder: ReminderWithNotifications }>(`/api/reminders/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    })).reminder;
  },
  async deleteReminder(id: string): Promise<{ stoppedCount: number }> {
    return request(`/api/reminders/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  async completeReminder(id: string): Promise<{ stoppedCount: number }> {
    return request(`/api/reminders/${encodeURIComponent(id)}/complete`, { method: 'POST' });
  },
  async diagnostics(): Promise<Diagnostics> {
    return (await request<{ diagnostics: Diagnostics }>('/api/diagnostics')).diagnostics;
  },
  async subscribe(subscription: PushSubscriptionJSON): Promise<void> {
    await request('/api/push/subscriptions', { method: 'POST', body: JSON.stringify(subscription) });
  },
  async unsubscribe(endpoint: string): Promise<void> {
    await request('/api/push/subscriptions', { method: 'DELETE', body: JSON.stringify({ endpoint }) });
  },
  async testPush(): Promise<{ successCount: number; invalidCount: number }> {
    return request('/api/push/test', { method: 'POST' });
  },
};
