import { buildNotificationContent } from '../domain/notificationContent';
import { generateNotificationSchedules, isTimeSensitive } from '../domain/notificationSchedule';
import { nowIso } from '../domain/time';
import type { NotificationKind, NotificationSchedule, Reminder, ReminderHistoryEntry, ReminderWithNotifications } from '../domain/types';
import { type ReminderInput, validateReminderInput } from '../domain/validation';
import type { NativeBridge } from './bridge';
import { createId as randomId } from './id';

const DATA_VERSION = 1;
const HISTORY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const HISTORY_LIMIT = 100;
const GONE = 'この予定は完了済みまたは削除済みです';

/** Read by ios/KamiReminder/ReminderData.swift too: change both together. */
interface StoredNotification {
  id: string;
  kind: NotificationKind;
  scheduledAt: string;
  title: string;
  body: string;
  timeSensitive: boolean;
}

interface StoredReminder extends Reminder {
  completedAt: string | null;
  notifications: StoredNotification[];
}

interface StoredData {
  version: number;
  notificationsEnabled: boolean;
  reminders: StoredReminder[];
}

export class ReminderStore {
  private data: StoredData | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly bridge: () => NativeBridge,
    private readonly now: () => Date = () => new Date(),
    private readonly createId: () => string = randomId,
  ) {}

  listReminders(): Promise<Reminder[]> {
    return this.run(async () => {
      const data = await this.pruned();
      const now = nowIso(this.now());
      return data.reminders
        .filter((item) => !item.completedAt && item.scheduledAt >= now)
        .sort((left, right) => left.scheduledAt.localeCompare(right.scheduledAt))
        .map(toReminder);
    });
  }

  listHistory(): Promise<ReminderHistoryEntry[]> {
    return this.run(async () => history((await this.pruned()).reminders, this.now()).map(toHistory));
  }

  getReminder(id: string): Promise<ReminderWithNotifications> {
    return this.run(async () => {
      const item = (await this.load()).reminders.find((reminder) => reminder.id === id && !reminder.completedAt);
      if (!item) throw new Error(GONE);
      return this.withNotifications(item);
    });
  }

  getHistory(id: string): Promise<ReminderHistoryEntry> {
    return this.run(async () => {
      const item = history((await this.pruned()).reminders, this.now()).find((reminder) => reminder.id === id);
      if (!item) throw new Error('この予定履歴は削除済みまたは保存期間を過ぎています');
      return toHistory(item);
    });
  }

  /** The page for a tapped notification: the reminder, or its history once its time has passed. */
  getNotificationPath(id: string): Promise<string | null> {
    return this.run(async () => {
      const data = await this.pruned();
      const item = data.reminders.find((reminder) => reminder.id === id);
      if (!item) return null;
      const upcoming = !item.completedAt && item.scheduledAt >= nowIso(this.now());
      return `/${upcoming ? 'reminders' : 'history'}/${encodeURIComponent(id)}`;
    });
  }

  createReminder(input: ReminderInput): Promise<ReminderWithNotifications> {
    return this.run(async () => {
      const now = this.now();
      const validated = validateReminderInput(input, now);
      const timestamp = nowIso(now);
      const reminder: Reminder = { id: this.createId(), ...validated, createdAt: timestamp, updatedAt: timestamp };
      const item: StoredReminder = { ...reminder, completedAt: null, notifications: this.schedule(reminder, now) };
      const data = await this.load();
      await this.save({ ...data, reminders: [...data.reminders, item] });
      return this.withNotifications(item);
    });
  }

  updateReminder(id: string, input: ReminderInput): Promise<ReminderWithNotifications> {
    return this.run(async () => {
      const data = await this.load();
      const existing = data.reminders.find((reminder) => reminder.id === id && !reminder.completedAt);
      if (!existing) throw new Error(GONE);
      const now = this.now();
      const validated = validateReminderInput(input, now);
      const reminder: Reminder = { id, ...validated, createdAt: existing.createdAt, updatedAt: nowIso(now) };
      const notifications = reminder.scheduledAt === existing.scheduledAt
        ? describe(reminder, existing.notifications)
        : this.schedule(reminder, now);
      const updated: StoredReminder = { ...reminder, completedAt: null, notifications };
      await this.save({ ...data, reminders: data.reminders.map((item) => item.id === id ? updated : item) });
      return this.withNotifications(updated);
    });
  }

  completeReminder(id: string): Promise<{ stoppedCount: number }> {
    return this.run(async () => {
      const data = await this.load();
      const existing = data.reminders.find((reminder) => reminder.id === id && !reminder.completedAt);
      if (!existing) throw new Error(GONE);
      const timestamp = nowIso(this.now());
      const completed: StoredReminder = { ...existing, completedAt: timestamp, updatedAt: timestamp, notifications: [] };
      await this.save({ ...data, reminders: data.reminders.map((item) => item.id === id ? completed : item) });
      return { stoppedCount: this.remaining(existing).length };
    });
  }

  deleteReminder(id: string): Promise<{ stoppedCount: number }> {
    return this.run(async () => {
      const data = await this.load();
      const existing = data.reminders.find((reminder) => reminder.id === id);
      if (!existing) throw new Error(GONE);
      await this.save({ ...data, reminders: data.reminders.filter((item) => item.id !== id) });
      return { stoppedCount: this.remaining(existing).length };
    });
  }

  notificationsEnabled(): Promise<boolean> {
    return this.run(async () => (await this.load()).notificationsEnabled);
  }

  setNotificationsEnabled(notificationsEnabled: boolean): Promise<void> {
    return this.run(async () => this.save({ ...await this.load(), notificationsEnabled }));
  }

  /** One at a time, so that two changes never start from the same data. */
  private run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async load(): Promise<StoredData> {
    if (this.data) return this.data;
    const json = await this.bridge().load();
    if (json === null) {
      this.data = { version: DATA_VERSION, notificationsEnabled: true, reminders: [] };
      return this.data;
    }
    const data = parse(json);
    // Reminders saved by an earlier version of the app get the texts of this one.
    const renewed = {
      ...data,
      reminders: data.reminders.map((item) => ({ ...item, notifications: describe(item, item.notifications) })),
    };
    if (JSON.stringify(renewed) !== json) await this.save(renewed);
    this.data = renewed;
    return renewed;
  }

  /** The data in memory changes only after it is saved. */
  private async save(data: StoredData): Promise<void> {
    await this.bridge().save(JSON.stringify(data));
    this.data = data;
  }

  /** The data without history older than 30 days or past the newest 100. */
  private async pruned(): Promise<StoredData> {
    const data = await this.load();
    const now = this.now();
    const kept = new Set(history(data.reminders, now).map((item) => item.id));
    const reminders = data.reminders.filter((item) => !isPast(item, nowIso(now)) || kept.has(item.id));
    if (reminders.length === data.reminders.length) return data;
    const next = { ...data, reminders };
    await this.save(next);
    return next;
  }

  private schedule(reminder: Reminder, now: Date): StoredNotification[] {
    return describe(reminder, generateNotificationSchedules(reminder.id, reminder.scheduledAt, now, this.createId));
  }

  private remaining(item: StoredReminder): StoredNotification[] {
    const now = this.now().toISOString();
    return item.completedAt ? [] : item.notifications.filter((notification) => notification.scheduledAt > now);
  }

  private withNotifications(item: StoredReminder): ReminderWithNotifications {
    const notifications = this.remaining(item)
      .map(({ id, kind, scheduledAt }) => ({ id, reminderId: item.id, kind, scheduledAt }));
    return { ...toReminder(item), notifications, remainingNotificationCount: notifications.length };
  }
}

/** Each notification with what it shows and how it arrives. */
function describe(
  reminder: Reminder,
  items: Array<Pick<NotificationSchedule, 'id' | 'kind' | 'scheduledAt'>>,
): StoredNotification[] {
  return items.map(({ id, kind, scheduledAt }) => ({
    id,
    kind,
    scheduledAt,
    ...buildNotificationContent(reminder, kind),
    timeSensitive: isTimeSensitive({ kind, scheduledAt }, items, reminder.scheduledAt),
  }));
}

function parse(json: string): StoredData {
  // A file that cannot be read is an error, never an empty list: saving would then lose it.
  const data = JSON.parse(json) as StoredData;
  if (data.version !== DATA_VERSION || !Array.isArray(data.reminders)) throw new Error('保存された予定を読み込めませんでした');
  return data;
}

function isPast(item: StoredReminder, now: string): boolean {
  return Boolean(item.completedAt) || item.scheduledAt < now;
}

function history(reminders: StoredReminder[], now: Date): StoredReminder[] {
  const cutoff = new Date(now.getTime() - HISTORY_RETENTION_MS).toISOString();
  return reminders
    .filter((item) => isPast(item, nowIso(now)) && (item.completedAt ?? item.scheduledAt) >= cutoff)
    .sort((left, right) => right.scheduledAt.localeCompare(left.scheduledAt) || right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, HISTORY_LIMIT);
}

function toReminder({ id, content, scheduledAt, createdAt, updatedAt }: StoredReminder): Reminder {
  return { id, content, scheduledAt, createdAt, updatedAt };
}

function toHistory(item: StoredReminder): ReminderHistoryEntry {
  return { ...toReminder(item), status: item.completedAt ? 'completed' : 'elapsed', completedAt: item.completedAt };
}
