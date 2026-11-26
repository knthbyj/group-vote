CREATE TABLE rooms (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    question text NOT NULL
        CHECK (char_length(btrim(question)) BETWEEN 1 AND 200),
    participant_limit integer NOT NULL CHECK (participant_limit >= 2),
    nominations_close_at timestamptz NOT NULL,
    voting_closes_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (nominations_close_at > created_at),
    CHECK (voting_closes_at > nominations_close_at)
);

CREATE TABLE memberships (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    display_name text NOT NULL
        CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 60),
    role text NOT NULL CHECK (role IN ('host', 'guest')),
    joined_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX memberships_room_id_idx ON memberships (room_id);

CREATE UNIQUE INDEX memberships_one_host_per_room_idx
    ON memberships (room_id) WHERE role = 'host';
