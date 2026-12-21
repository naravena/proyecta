-- S7.6 additive history metadata preserving existing tables and triggers from 0001..0016 intact.
CREATE TABLE event_details (
  workspace_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  extended_kind TEXT NOT NULL CHECK (extended_kind IN ('rehearsal', 'service', 'meeting', 'other')),
  director_user_id TEXT REFERENCES users(id),
  director_display_name TEXT,
  setlist_id TEXT,
  PRIMARY KEY (workspace_id, event_id),
  FOREIGN KEY (workspace_id, event_id) REFERENCES events(workspace_id, id),
  FOREIGN KEY (workspace_id, setlist_id) REFERENCES setlists(workspace_id, id)
) STRICT;
-- statement-breakpoint
CREATE TABLE performance_details (
  workspace_id TEXT NOT NULL,
  performance_id TEXT NOT NULL,
  extended_event_kind TEXT NOT NULL CHECK (extended_event_kind IN ('rehearsal', 'service', 'meeting', 'other')),
  song_title_snapshot TEXT NOT NULL CHECK (length(trim(song_title_snapshot)) > 0),
  setlist_id TEXT,
  setlist_revision INTEGER CHECK (setlist_revision IS NULL OR setlist_revision > 0),
  setlist_entry_id TEXT,
  improvised INTEGER NOT NULL DEFAULT 1 CHECK (improvised IN (0, 1)),
  planned_key TEXT CHECK (planned_key IS NULL OR length(trim(planned_key)) > 0),
  key_changes_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(key_changes_json) AND json_type(key_changes_json) = 'array'),
  director_user_id TEXT REFERENCES users(id),
  director_display_name TEXT,
  supersedes_performance_id TEXT,
  PRIMARY KEY (workspace_id, performance_id),
  FOREIGN KEY (workspace_id, performance_id) REFERENCES performances(workspace_id, id),
  FOREIGN KEY (workspace_id, setlist_id) REFERENCES setlists(workspace_id, id),
  FOREIGN KEY (workspace_id, supersedes_performance_id) REFERENCES performances(workspace_id, id)
) STRICT;
-- statement-breakpoint
CREATE TRIGGER performance_details_no_update BEFORE UPDATE ON performance_details
BEGIN SELECT RAISE(ABORT, 'Immutable performance detail snapshot'); END;
-- statement-breakpoint
CREATE TRIGGER performance_details_no_delete BEFORE DELETE ON performance_details
BEGIN SELECT RAISE(ABORT, 'Immutable performance detail snapshot'); END;
-- statement-breakpoint
CREATE INDEX performance_details_setlist ON performance_details(workspace_id, setlist_id, setlist_entry_id);
-- statement-breakpoint
CREATE INDEX performance_details_supersedes ON performance_details(workspace_id, supersedes_performance_id);
