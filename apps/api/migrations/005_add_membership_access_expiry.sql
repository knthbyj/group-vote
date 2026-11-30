ALTER TABLE memberships
    ADD COLUMN access_expires_at timestamptz;

UPDATE memberships
SET access_expires_at = joined_at + interval '72 hours'
WHERE session_token_hash IS NOT NULL;

ALTER TABLE memberships
    ALTER COLUMN access_expires_at
    SET DEFAULT (statement_timestamp() + interval '72 hours');