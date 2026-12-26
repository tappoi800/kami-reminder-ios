import { describe, expect, it } from 'vitest';
import type { NativeBridge } from '../../src/local/bridge';
import { createId } from '../../src/local/id';
import { ReminderStore } from '../../src/local/reminderStore';

function setup(start = '2026-07-12T00:00:00.000Z') {
  const file: { json: string | null; fail: boolean } = { json: null, fail: false };
  const bridge = {
    load: async () => file.json,
    save: async (json: string) => {
      if (file.fail) throw new Error('disk full');
      file.json = json;
    },
  } as unknown as NativeBridge;
  let now = new Date(start);
  const open = () => new ReminderStore(() => bridge, () => now);
  return { file, open, store: open(), setNow: (value: string) => { now = new Date(value); }, saved: () => JSON.parse(file.json!) };
}

describe('reminder store', () => {
  it('saves a reminder with its notification texts and reads it back after a restart', async () => {
    const app = setup();
    const created = await app.store.createReminder({ content: ' 歯医者 ', scheduledAtText: '2026/7/13 10:00' });
    expect(created.remainingNotificationCount).toBe(8);
    expect(app.saved()).toMatchObject({ version: 1, notificationsEnabled: true });
    expect(app.saved().reminders[0].notifications.at(-1)).toMatchObject({
      kind: 'at_time', scheduledAt: '2026-07-13T01:00:00.000Z', title: '予定時刻です（7月13日 10:00）', body: '歯医者', timeSensitive: false,
    });
    expect((await app.open().listReminders()).map((item) => item.content)).toEqual(['歯医者']);
  });

  it('lists coming reminders in time order', async () => {
    const app = setup();
    await app.store.createReminder({ content: 'B', scheduledAtText: '2026/7/20 10:00' });
    await app.store.createReminder({ content: 'A', scheduledAtText: '2026/7/14 10:00' });
    expect((await app.store.listReminders()).map((item) => item.content)).toEqual(['A', 'B']);
  });

  it('rejects bad input without saving', async () => {
    const app = setup();
    await expect(app.store.createReminder({ content: '', scheduledAtText: '昨日' })).rejects.toMatchObject({
      fields: { content: expect.any(String), scheduledAtText: expect.any(String) },
    });
    expect(app.file.json).toBeNull();
  });

  it('keeps notification times but renews their texts when only the content changes', async () => {
    const app = setup();
    const { id } = await app.store.createReminder({ content: '前', scheduledAtText: '2026/7/13 10:00' });
    const before = app.saved().reminders[0].notifications;
    await app.store.updateReminder(id, { content: '後', scheduledAtText: '2026/7/13 10:00' });
    const after = app.saved().reminders[0].notifications;
    expect(after.map((item: { id: string }) => item.id)).toEqual(before.map((item: { id: string }) => item.id));
    expect(after[0].body).toBe('後');
  });

  it('renews the notifications of reminders saved by version 0.1.0, once', async () => {
    const app = setup();
    await app.store.createReminder({ content: '歯医者', scheduledAtText: '2026/7/13 15:00' });
    const current = app.file.json;
    const old = app.saved();
    for (const item of old.reminders[0].notifications) {
      item.title = '歯医者';
      item.body = '前の本文';
      delete item.timeSensitive;
    }
    app.file.json = JSON.stringify(old);
    app.setNow('2026-07-13T00:00:00.000Z');
    const store = app.open();
    await store.listReminders();
    expect(app.file.json).toBe(current);
    app.file.fail = true;
    await expect(app.open().listReminders()).resolves.toHaveLength(1);
  });

  it('replaces the notifications when the time changes', async () => {
    const app = setup();
    const { id } = await app.store.createReminder({ content: '予定', scheduledAtText: '2026/7/13 10:00' });
    const before = app.saved().reminders[0].notifications.map((item: { id: string }) => item.id);
    const updated = await app.store.updateReminder(id, { content: '予定', scheduledAtText: '2026/7/14 10:00' });
    expect(updated.notifications.at(-1)?.scheduledAt).toBe('2026-07-14T01:00:00.000Z');
    expect(updated.notifications.some((item) => before.includes(item.id))).toBe(false);
  });

  it('completes into the history, counts only the notifications still to come, and only once', async () => {
    const app = setup();
    const { id } = await app.store.createReminder({ content: '予定', scheduledAtText: '2026/7/13 10:00' });
    app.setNow('2026-07-13T00:45:00.000Z');
    expect(await app.store.completeReminder(id)).toEqual({ stoppedCount: 3 });
    expect(app.saved().reminders[0].notifications).toEqual([]);
    expect(await app.store.listReminders()).toEqual([]);
    expect(await app.store.getHistory(id)).toMatchObject({ status: 'completed' });
    await expect(app.store.completeReminder(id)).rejects.toThrow('この予定は完了済みまたは削除済みです');
    await app.store.deleteReminder(id);
    await expect(app.store.getHistory(id)).rejects.toThrow('削除済み');
  });

  it('opens a tapped notification as the reminder, then as its history, then not at all', async () => {
    const app = setup();
    const { id } = await app.store.createReminder({ content: '予定', scheduledAtText: '2026/7/13 10:00' });
    expect(await app.store.getNotificationPath(id)).toBe(`/reminders/${id}`);
    app.setNow('2026-07-13T01:05:00.000Z');
    expect(await app.store.getNotificationPath(id)).toBe(`/history/${id}`);
    expect(await app.store.getHistory(id)).toMatchObject({ status: 'elapsed', completedAt: null });
    app.setNow('2026-08-13T01:05:00.000Z');
    expect(await app.store.getNotificationPath(id)).toBeNull();
    expect(app.saved().reminders).toEqual([]);
  });

  it('keeps the newest 100 in the history and never drops a coming reminder', async () => {
    const app = setup();
    for (let index = 0; index < 105; index += 1) {
      await app.store.createReminder({ content: `予定${index}`, scheduledAtText: `${index + 1}分後` });
    }
    await app.store.createReminder({ content: '未来', scheduledAtText: '2026/7/20 10:00' });
    app.setNow('2026-07-13T00:00:00.000Z');
    const history = await app.store.listHistory();
    expect(history).toHaveLength(100);
    expect(history[0].content).toBe('予定104');
    expect(app.saved().reminders).toHaveLength(101);
  });

  it('does not lose changes made at the same time', async () => {
    const app = setup();
    await Promise.all(['A', 'B', 'C'].map((content) => app.store.createReminder({ content, scheduledAtText: '明日' })));
    expect(app.saved().reminders).toHaveLength(3);
  });

  it('shows nothing as saved when saving fails, and works again after', async () => {
    const app = setup();
    app.file.fail = true;
    await expect(app.store.createReminder({ content: '予定', scheduledAtText: '明日' })).rejects.toThrow('disk full');
    app.file.fail = false;
    expect(await app.store.listReminders()).toEqual([]);
  });

  it('never replaces a file it cannot read', async () => {
    const app = setup();
    app.file.json = '{"version":2,"reminders":[]}';
    await expect(app.store.createReminder({ content: '予定', scheduledAtText: '明日' })).rejects.toThrow('読み込めません');
    expect(app.file.json).toBe('{"version":2,"reminders":[]}');
  });

  it('makes valid random ids', () => {
    expect(createId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(createId()).not.toBe(createId());
  });
});
