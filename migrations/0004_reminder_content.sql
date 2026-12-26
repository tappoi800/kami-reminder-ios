ALTER TABLE reminders ADD COLUMN content TEXT NOT NULL DEFAULT '';

UPDATE reminders
SET content = CASE
  WHEN length(trim(title)) > 0 AND length(trim(description)) > 0
    THEN title || char(10) || description
  WHEN length(trim(title)) > 0
    THEN title
  WHEN length(trim(description)) > 0
    THEN description
  ELSE '予定'
END;
