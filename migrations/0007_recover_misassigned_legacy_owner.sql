PRAGMA foreign_keys = ON;

-- Recovery for the first production user-isolation rollout.
-- Only act when the database has exactly two app users, the recorded legacy
-- owner has reminders, and the newest user has none. This matches the failed
-- rollout pattern while avoiding any transfer after family onboarding.
INSERT OR IGNORE INTO app_state (key, value, updated_at)
SELECT
  'legacy_recovery_candidate_user_id',
  newest.id,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM users AS newest
WHERE newest.id = (
    SELECT id
    FROM users
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  )
  AND (SELECT COUNT(*) FROM users) = 2
  AND newest.id <> (
    SELECT value
    FROM app_state
    WHERE key = 'legacy_owner_user_id'
  )
  AND (
    SELECT COUNT(*)
    FROM reminders
    WHERE user_id = newest.id
  ) = 0
  AND (
    SELECT COUNT(*)
    FROM reminders
    WHERE user_id = (
      SELECT value
      FROM app_state
      WHERE key = 'legacy_owner_user_id'
    )
  ) > 0;

UPDATE reminders
SET user_id = (
  SELECT value
  FROM app_state
  WHERE key = 'legacy_recovery_candidate_user_id'
)
WHERE user_id = (
    SELECT value
    FROM app_state
    WHERE key = 'legacy_owner_user_id'
  )
  AND EXISTS (
    SELECT 1
    FROM app_state
    WHERE key = 'legacy_recovery_candidate_user_id'
  );

UPDATE push_subscriptions
SET user_id = (
  SELECT value
  FROM app_state
  WHERE key = 'legacy_recovery_candidate_user_id'
)
WHERE user_id = (
    SELECT value
    FROM app_state
    WHERE key = 'legacy_owner_user_id'
  )
  AND EXISTS (
    SELECT 1
    FROM app_state
    WHERE key = 'legacy_recovery_candidate_user_id'
  );

UPDATE idempotency_keys
SET user_id = (
  SELECT value
  FROM app_state
  WHERE key = 'legacy_recovery_candidate_user_id'
)
WHERE user_id = (
    SELECT value
    FROM app_state
    WHERE key = 'legacy_owner_user_id'
  )
  AND EXISTS (
    SELECT 1
    FROM app_state
    WHERE key = 'legacy_recovery_candidate_user_id'
  );

UPDATE app_state
SET
  value = (
    SELECT value
    FROM app_state
    WHERE key = 'legacy_recovery_candidate_user_id'
  ),
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE key = 'legacy_owner_user_id'
  AND EXISTS (
    SELECT 1
    FROM app_state
    WHERE key = 'legacy_recovery_candidate_user_id'
  );

INSERT OR REPLACE INTO app_state (key, value, updated_at)
SELECT
  'legacy_recovery_v1_completed',
  value,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM app_state
WHERE key = 'legacy_recovery_candidate_user_id';
