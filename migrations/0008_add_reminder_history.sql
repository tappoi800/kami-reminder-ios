CREATE TABLE IF NOT EXISTS reminder_history (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  content TEXT NOT NULL,
  scheduled_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed')),
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_reminder_history_user_scheduled
  ON reminder_history(user_id, scheduled_at DESC);

CREATE INDEX IF NOT EXISTS idx_reminder_history_user_retention
  ON reminder_history(user_id, completed_at, scheduled_at);

INSERT OR IGNORE INTO reminder_history (
  id,
  user_id,
  content,
  scheduled_at,
  status,
  completed_at,
  created_at,
  updated_at
)
SELECT
  id,
  user_id,
  content,
  scheduled_at,
  'scheduled',
  NULL,
  created_at,
  updated_at
FROM reminders
WHERE user_id IS NOT NULL;
