PRAGMA defer_foreign_keys = true;

CREATE TABLE notification_schedules_v2 (
  id TEXT PRIMARY KEY,
  reminder_id TEXT NOT NULL REFERENCES reminders(id) ON DELETE CASCADE,
  scheduled_at TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'retrying', 'sent', 'cancelled', 'expired')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT,
  sent_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  claim_token TEXT,
  claimed_at TEXT
);

INSERT INTO notification_schedules_v2
SELECT id, reminder_id, scheduled_at, kind, status, attempt_count, next_attempt_at,
       sent_at, last_error, created_at, updated_at, claim_token, claimed_at
FROM notification_schedules;

DROP TABLE notification_schedules;
ALTER TABLE notification_schedules_v2 RENAME TO notification_schedules;

CREATE INDEX notification_due_idx
  ON notification_schedules(status, next_attempt_at, scheduled_at);
CREATE INDEX notification_reminder_idx
  ON notification_schedules(reminder_id, scheduled_at);
CREATE INDEX notification_claim_idx ON notification_schedules(claim_token);
CREATE UNIQUE INDEX notification_active_time_unique
  ON notification_schedules(reminder_id, scheduled_at)
  WHERE status IN ('pending', 'retrying');

