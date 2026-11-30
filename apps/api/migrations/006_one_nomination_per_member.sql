ALTER TABLE nominations
    ADD CONSTRAINT nominations_one_per_membership UNIQUE (membership_id);