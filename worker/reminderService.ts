import { generateNotificationSchedules } from '../src/domain/notificationSchedule';
import { nowIso } from '../src/domain/time';
import type {
  NotificationTarget,
  Reminder,
  ReminderHistoryEntry,
  ReminderWithNotifications,
} from '../src/domain/types';
import { type ReminderInput, validateReminderInput } from '../src/domain/validation';
import { DEFAULT_REPOSITORY_USER_ID, type ReminderRepository } from './repository';

const HISTORY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const HISTORY_LIMIT = 100;

export class ReminderService {
  constructor(
    private readonly repository: ReminderRepository,
    private readonly createId: () => string = () => crypto.randomUUID(),
  ) {}

  async list(now = new Date(), userId = DEFAULT_REPOSITORY_USER_ID): Promise<Reminder[]> {
    const start = nowIso(now);
    await this.repository.listHistory(start, historyCutoff(now), HISTORY_LIMIT, userId);
    return this.repository.listReminders(start, userId);
  }

  async listHistory(now = new Date(), userId = DEFAULT_REPOSITORY_USER_ID): Promise<ReminderHistoryEntry[]> {
    return this.repository.listHistory(nowIso(now), historyCutoff(now), HISTORY_LIMIT, userId);
  }

  get(id: string, userId = DEFAULT_REPOSITORY_USER_ID): Promise<ReminderWithNotifications | null> {
    return this.repository.getReminder(id, userId);
  }

  getHistory(
    id: string,
    now = new Date(),
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<ReminderHistoryEntry | null> {
    return this.repository.getHistory(id, nowIso(now), historyCutoff(now), userId);
  }

  async resolveNotificationTarget(
    id: string,
    now = new Date(),
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<NotificationTarget | null> {
    const timestamp = nowIso(now);
    const reminder = await this.repository.getReminder(id, userId);
    if (reminder && reminder.scheduledAt >= timestamp) {
      return { kind: 'upcoming', path: `/reminders/${encodeURIComponent(id)}` };
    }
    const history = await this.repository.getHistory(id, timestamp, historyCutoff(now), userId);
    return history ? { kind: 'history', path: `/history/${encodeURIComponent(id)}` } : null;
  }

  async create(
    input: ReminderInput,
    now = new Date(),
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<ReminderWithNotifications> {
    const validated = validateReminderInput(input, now);
    const timestamp = nowIso(now);
    const reminder: Reminder = {
      id: this.createId(),
      ...validated,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const notifications = generateNotificationSchedules(reminder.id, reminder.scheduledAt, now, this.createId);
    await this.repository.createReminder(reminder, notifications, userId);
    return { ...reminder, notifications, remainingNotificationCount: notifications.length };
  }

  async update(
    id: string,
    input: ReminderInput,
    now = new Date(),
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<ReminderWithNotifications | null> {
    const existing = await this.repository.getReminder(id, userId);
    if (!existing) return null;
    const validated = validateReminderInput(input, now);
    const timestamp = nowIso(now);
    const reminder: Reminder = {
      id: existing.id,
      ...validated,
      createdAt: existing.createdAt,
      updatedAt: timestamp,
    };
    const changedTime = reminder.scheduledAt !== existing.scheduledAt;
    const schedules = changedTime
      ? generateNotificationSchedules(reminder.id, reminder.scheduledAt, now, this.createId)
      : null;
    await this.repository.updateReminder(reminder, schedules, timestamp, userId);
    if (schedules) return { ...reminder, notifications: schedules, remainingNotificationCount: schedules.length };
    const refreshed = await this.repository.getReminder(id, userId);
    return refreshed ?? { ...reminder, notifications: existing.notifications, remainingNotificationCount: existing.remainingNotificationCount };
  }

  complete(
    id: string,
    now = new Date(),
    userId = DEFAULT_REPOSITORY_USER_ID,
  ): Promise<{ found: boolean; stoppedCount: number }> {
    return this.repository.completeReminder(id, nowIso(now), userId);
  }

  remove(id: string, userId = DEFAULT_REPOSITORY_USER_ID): Promise<{ found: boolean; stoppedCount: number }> {
    return this.repository.removeReminder(id, userId);
  }
}

function historyCutoff(now: Date): string {
  return new Date(now.getTime() - HISTORY_RETENTION_MS).toISOString();
}
