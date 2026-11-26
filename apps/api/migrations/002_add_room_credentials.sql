ALTER TABLE rooms
    ADD COLUMN invite_code text UNIQUE;

ALTER TABLE memberships
    ADD COLUMN session_token_hash text UNIQUE;