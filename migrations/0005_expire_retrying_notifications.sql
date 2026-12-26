UPDATE notification_schedules
SET status = 'expired',
    next_attempt_at = NULL,
    claim_token = NULL,
    claimed_at = NULL,
    last_error = COALESCE(NULLIF(last_error, ''), '再送廃止により既存の失敗通知を終端化しました'),
    updated_at = strftime('%Y-%m-%dT%H:%M:00.000Z', 'now')
WHERE status = 'retrying';
