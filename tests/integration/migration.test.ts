import { DatabaseSync } from 'node:sqlite';
import initialMigration from '../../migrations/0001_initial.sql?raw';
import claimMigration from '../../migrations/0002_delivery_claim.sql?raw';
import activeScheduleMigration from '../../migrations/0003_active_schedule_uniqueness.sql?raw';
import contentMigration from '../../migrations/0004_reminder_content.sql?raw';
import expireRetryingMigration from '../../migrations/0005_expire_retrying_notifications.sql?raw';
import { describe, expect, it } from 'vitest';

describe('reminder content migration', () => {
  it('preserves title-only, description-only, and combined legacy content', () => {
    const database = new DatabaseSync(':memory:');
    database.exec(`
      CREATE TABLE reminders (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        scheduled_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO reminders VALUES
        ('title', '通院', '', '', '', ''),
        ('description', '', '診察券', '', '', ''),
        ('both', '通院', '診察券', '', '', '');
    `);
    database.exec(contentMigration);
    const rows = database.prepare('SELECT id, content FROM reminders ORDER BY id').all();
    expect(rows).toEqual([
      { id: 'both', content: '通院\n診察券' },
      { id: 'description', content: '診察券' },
      { id: 'title', content: '通院' },
    ]);
    database.close();
  });

  it('keeps same-time schedules distinct across reminders and deduplicates only within one reminder', () => {
    const database = new DatabaseSync(':memory:');
    database.exec(initialMigration);
    database.exec(claimMigration);
    database.exec(activeScheduleMigration);
    database.exec(`
      INSERT INTO reminders VALUES
        ('r1', '同じ予定', '', '2026-07-12T02:00:00.000Z', '', ''),
        ('r2', '同じ予定', '', '2026-07-12T02:00:00.000Z', '', '');
      INSERT INTO notification_schedules
        (id, reminder_id, scheduled_at, kind, status, created_at, updated_at)
      VALUES
        ('n1', 'r1', '2026-07-12T01:00:00.000Z', 'hour_1', 'pending', '', ''),
        ('n2', 'r2', '2026-07-12T01:00:00.000Z', 'hour_1', 'pending', '', ''),
        ('old-r1', 'r1', '2026-07-12T01:00:00.000Z', 'hour_1', 'cancelled', '', '');
    `);
    expect(() => database.exec(`
      INSERT INTO notification_schedules
        (id, reminder_id, scheduled_at, kind, status, created_at, updated_at)
      VALUES ('duplicate-r1', 'r1', '2026-07-12T01:00:00.000Z', 'hour_1', 'pending', '', '');
    `)).toThrow(/UNIQUE constraint failed/);
    expect(database.prepare(`
      SELECT reminder_id, COUNT(*) AS count
      FROM notification_schedules
      WHERE status IN ('pending', 'retrying')
      GROUP BY reminder_id
      ORDER BY reminder_id
    `).all()).toEqual([
      { reminder_id: 'r1', count: 1 },
      { reminder_id: 'r2', count: 1 },
    ]);
    database.close();
  });

  it('expires existing retrying notifications without losing their errors', () => {
    const database = new DatabaseSync(':memory:');
    database.exec(initialMigration);
    database.exec(claimMigration);
    database.exec(activeScheduleMigration);
    database.exec(`
      INSERT INTO reminders VALUES ('r1', '予定', '', '2026-07-12T02:00:00.000Z', '', '');
      INSERT INTO notification_schedules
        (id, reminder_id, scheduled_at, kind, status, attempt_count, next_attempt_at,
         last_error, created_at, updated_at, claim_token, claimed_at)
      VALUES
        ('with-error', 'r1', '2026-07-12T01:00:00.000Z', 'hour_1', 'retrying', 1,
         '2026-07-12T01:05:00.000Z', 'Push API HTTP 503', '', '', 'old-claim', '2026-07-12T01:00:00.000Z'),
        ('without-error', 'r1', '2026-07-12T01:10:00.000Z', 'minutes_30', 'retrying', 2,
         '2026-07-12T01:15:00.000Z', NULL, '', '', NULL, NULL);
    `);
    database.exec(expireRetryingMigration);
    expect(database.prepare(`
      SELECT id, status, attempt_count, next_attempt_at, last_error, claim_token, claimed_at
      FROM notification_schedules
      ORDER BY id
    `).all()).toEqual([
      {
        id: 'with-error', status: 'expired', attempt_count: 1, next_attempt_at: null,
        last_error: 'Push API HTTP 503', claim_token: null, claimed_at: null,
      },
      {
        id: 'without-error', status: 'expired', attempt_count: 2, next_attempt_at: null,
        last_error: '再送廃止により既存の失敗通知を終端化しました', claim_token: null, claimed_at: null,
      },
    ]);
    database.close();
  });
});
