-- Existing general invitations and device links keep their original interpretation.
ALTER TABLE invitations ADD COLUMN initial_enrollment INTEGER NOT NULL DEFAULT 0
  CHECK(initial_enrollment = 0 OR
        (initial_enrollment = 1 AND target_user_id IS NOT NULL AND band_id IS NULL));
