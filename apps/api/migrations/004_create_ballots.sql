CREATE TABLE ballots (
    membership_id uuid PRIMARY KEY
        REFERENCES memberships(id) ON DELETE CASCADE,
    nomination_id uuid NOT NULL
        REFERENCES nominations(id) ON DELETE CASCADE,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ballots_nomination_id_idx ON ballots (nomination_id);