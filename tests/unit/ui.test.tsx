import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../../src/App';

const reminder = {
  id: 'r1',
  content: '歯医者\n定期検診',
  scheduledAt: '2099-07-13T01:00:00.000Z',
  createdAt: '2026-07-12T00:00:00.000Z',
  updatedAt: '2026-07-12T00:00:00.000Z',
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('reminder UI', () => {
  it('shows the all-reminders empty state and opens the centered add modal', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ reminders: [] })));
    render(<App />);
    expect(await screen.findByText('これからの予定はありません')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '予定一覧' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '予定を追加' }));
    expect(screen.getByRole('dialog', { name: '予定を追加' })).toBeInTheDocument();
    expect(screen.getByLabelText(/予定内容/)).toHaveFocus();
  });

  it('renders API field errors beside the add form', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ reminders: [] }))
      .mockResolvedValueOnce(Response.json({ error: '入力内容を確認してください', fields: { content: '予定内容を入力してください' } }, { status: 422 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    await screen.findByText('これからの予定はありません');
    await userEvent.click(screen.getByRole('button', { name: '予定を追加' }));
    await userEvent.click(screen.getByRole('dialog', { name: '予定を追加' }).querySelector('button[type="submit"]')!);
    expect(await screen.findByText('予定内容を入力してください')).toBeInTheDocument();
  });

  it('shows reminder details and future notification schedule', async () => {
    window.history.replaceState(null, '', '/reminders/r1');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      reminder: {
        ...reminder,
        remainingNotificationCount: 1,
        notifications: [{
          id: 'n1', reminderId: 'r1', scheduledAt: '2099-07-13T00:30:00.000Z', kind: 'minutes_30',
          status: 'pending', attemptCount: 0, nextAttemptAt: '2099-07-13T00:30:00.000Z', sentAt: null,
          lastError: null, createdAt: reminder.createdAt, updatedAt: reminder.updatedAt,
        }],
      },
    })));
    render(<App />);
    expect(await screen.findByRole('heading', { name: /歯医者\s+定期検診/ })).toBeInTheDocument();
    expect(screen.getByText('30分前')).toBeInTheDocument();
    expect(screen.getByText('1件')).toBeInTheDocument();
  });

  it('requires confirmation and completes only once', async () => {
    window.history.replaceState(null, '', '/reminders/r1');
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ reminder: { ...reminder, remainingNotificationCount: 2, notifications: [] } }))
      .mockResolvedValueOnce(Response.json({ found: true, stoppedCount: 2 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    await screen.findByRole('heading', { name: /歯医者\s+定期検診/ });
    await userEvent.click(screen.getByRole('button', { name: '完了して残りの通知をすべて停止' }));
    expect(screen.getByText('この予定を完了し、残りの通知をすべて停止しますか？')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '完了する' }));
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/complete')).length).toBe(1);
  });

  it('shows communication errors with a retry action', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Response.json({ error: 'D1 unavailable' }, { status: 500 })));
    render(<App />);
    expect(await screen.findByText('D1 unavailable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '再試行' })).toBeInTheDocument();
  });

  it('replaces the legacy reminder-list URL with home', async () => {
    window.history.replaceState(null, '', '/reminders');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ reminders: [] })));
    render(<App />);
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(await screen.findByRole('heading', { name: '予定一覧' })).toBeInTheDocument();
  });
});
