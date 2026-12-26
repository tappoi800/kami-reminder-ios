PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  display_name TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE user_identities (
  access_subject TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL COLLATE NOCASE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX user_identities_user_idx ON user_identities(user_id);
CREATE INDEX user_identities_email_idx ON user_identities(email);

CREATE TABLE app_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

ALTER TABLE reminders
  ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE CASCADE;

CREATE INDEX reminders_user_scheduled_at_idx
  ON reminders(user_id, scheduled_at);

ALTER TABLE push_subscriptions
  ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE CASCADE;

CREATE INDEX push_subscriptions_user_active_idx
  ON push_subscriptions(user_id, is_active, created_at);

ALTER TABLE idempotency_keys RENAME TO idempotency_keys_legacy;

CREATE TABLE idempotency_keys (
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(user_id, key)
);

INSERT INTO idempotency_keys (user_id, key, response_status, response_body, created_at)
SELECT NULL, key, response_status, response_body, created_at
FROM idempotency_keys_legacy;

-- 復旧用として旧テーブルを残す。新コードはidempotency_keysだけを使用する。
