import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = (message: { method: string; json?: string }) => unknown;

/** A new copy of the app on a pretend iPhone. */
async function openApp(answers: Record<string, Answer> = {}) {
  vi.resetModules();
  const phone = { json: null as string | null, permission: 'granted', openPath: null as string | null, calls: [] as string[] };
  const standard: Record<string, Answer> = {
    load: () => phone.json,
    save: ({ json }) => { phone.json = json!; return true; },
    status: () => ({ permission: phone.permission, reserved: 3, problem: null, shortcutRefilledAt: null }),
    requestPermission: () => { phone.permission = 'granted'; return true; },
    takeOpenPath: () => { const path = phone.openPath; phone.openPath = null; return path; },
  };
  vi.stubGlobal('webkit', { messageHandlers: { kami: { postMessage: async (message: { method: string; json?: string }) => {
    phone.calls.push(message.method);
    return (answers[message.method] ?? standard[message.method] ?? (() => true))(message);
  } } } });
  const { default: App } = await import('../../src/App');
  const { navigate } = await import('../../src/router');
  return { phone, navigate, start: () => render(<App />) };
}

async function addReminder(content: string, when: string) {
  await userEvent.click(await screen.findByRole('button', { name: '予定を追加' }));
  const dialog = screen.getByRole('dialog', { name: '予定を追加' });
  await userEvent.type(screen.getByLabelText(/予定内容/), content);
  await userEvent.type(screen.getByLabelText(/予定日時/), when);
  await userEvent.click(dialog.querySelector('button[type="submit"]')!);
}

beforeEach(() => window.history.replaceState(null, '', '/'));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('reminder UI', () => {
  it('shows the empty state and opens the add modal', async () => {
    (await openApp()).start();
    expect(await screen.findByText('これからの予定はありません')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '予定を追加' }));
    expect(screen.getByLabelText(/予定内容/)).toHaveFocus();
  });

  it('shows input errors beside the add form', async () => {
    (await openApp()).start();
    await screen.findByText('これからの予定はありません');
    await userEvent.click(screen.getByRole('button', { name: '予定を追加' }));
    await userEvent.click(screen.getByRole('dialog').querySelector('button[type="submit"]')!);
    expect(await screen.findByText('予定内容を入力してください')).toBeInTheDocument();
  });

  it('adds, shows the notifications of, and completes a reminder', async () => {
    const { phone, start } = await openApp();
    start();
    await addReminder('歯医者', '2099/7/20 10:00');
    await userEvent.click(await screen.findByRole('button', { name: /歯医者/ }));
    expect(await screen.findByText('30分前')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '完了して残りの通知をすべて停止' }));
    await userEvent.click(screen.getByRole('button', { name: '完了する' }));
    expect(await screen.findByText('完了しました。12件の通知を停止しました')).toBeInTheDocument();
    expect(JSON.parse(phone.json!).reminders[0].notifications).toEqual([]);
  });

  it('asks for permission after the first reminder only', async () => {
    const { phone, start } = await openApp();
    phone.permission = 'notDetermined';
    start();
    expect(await screen.findByText('⚠ 通知OFF')).toBeInTheDocument();
    expect(phone.calls).not.toContain('requestPermission');
    await addReminder('A', '2099/7/20 10:00');
    await waitFor(() => expect(phone.calls.filter((call) => call === 'requestPermission')).toHaveLength(1));
    await screen.findByRole('button', { name: /^.*A$/ });
    await addReminder('B', '2099/7/21 10:00');
    await screen.findByRole('button', { name: /^.*B$/ });
    expect(phone.calls.filter((call) => call === 'requestPermission')).toHaveLength(1);
  });

  it('turns the notifications off and on', async () => {
    const { phone, start } = await openApp();
    start();
    await userEvent.click(await screen.findByRole('button', { name: '通知設定・診断' }));
    expect(await screen.findByText('有効')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '通知を無効化' }));
    await userEvent.click(screen.getByRole('button', { name: '無効にする' }));
    expect(await screen.findByText('無効')).toBeInTheDocument();
    expect(JSON.parse(phone.json!).notificationsEnabled).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: '通知を有効化' }));
    expect(await screen.findByText('有効')).toBeInTheDocument();
  });

  it('opens the reminder of a tapped notification', async () => {
    const { phone, start } = await openApp();
    start();
    await addReminder('歯医者', '2099/7/20 10:00');
    await screen.findByRole('button', { name: /歯医者/ });
    phone.openPath = `/notification/${JSON.parse(phone.json!).reminders[0].id}`;
    act(() => { window.dispatchEvent(new Event('kami:open')); });
    expect(await screen.findByRole('heading', { name: '歯医者' })).toBeInTheDocument();
    phone.openPath = '/notification/gone';
    act(() => { window.dispatchEvent(new Event('kami:open')); });
    expect(await screen.findByText('この予定は削除済みか、保存期間を過ぎています')).toBeInTheDocument();
  });

  it('opens the reminder, not an error, when its notification is tapped within the same minute', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-07-13T01:00:20.000Z') });
    try {
      const { phone, start } = await openApp();
      phone.json = JSON.stringify({ version: 1, notificationsEnabled: true, reminders: [{
        id: 'r1', content: '歯医者', scheduledAt: '2026-07-13T01:00:00.000Z',
        createdAt: '2026-07-12T00:00:00.000Z', updatedAt: '2026-07-12T00:00:00.000Z', completedAt: null, notifications: [],
      }] });
      phone.openPath = '/notification/r1';
      start();
      expect(await screen.findByRole('heading', { name: '歯医者' })).toBeInTheDocument();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(screen.getByRole('heading', { name: '歯医者' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows a read error with a retry', async () => {
    let broken = true;
    (await openApp({ load: () => { if (broken) throw new Error('読めません'); return null; } })).start();
    expect(await screen.findByText('読めません')).toBeInTheDocument();
    broken = false;
    await userEvent.click(screen.getByRole('button', { name: '再試行' }));
    expect(await screen.findByText('これからの予定はありません')).toBeInTheDocument();
  });
});
