ALTER TABLE notification_schedules ADD COLUMN claim_token TEXT;
ALTER TABLE notification_schedules ADD COLUMN claimed_at TEXT;
CREATE INDEX notification_claim_idx ON notification_schedules(claim_token);

