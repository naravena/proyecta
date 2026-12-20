-- Distinguish designated enrollment from a profile chosen through a general link.
-- Unknown/existing sessions retain the conservative legacy restriction.
ALTER TABLE selected_profile_sessions ADD COLUMN individual INTEGER NOT NULL DEFAULT 0 CHECK(individual IN (0,1));
