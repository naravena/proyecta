-- Proyecta shared data. Apply through tools/turso; no seed data or credentials.
-- Each breakpoint separates one SQLite statement (including whole triggers).
CREATE TABLE workspaces (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT
) STRICT;
-- statement-breakpoint
CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;
-- statement-breakpoint
-- A musician does not need an app account. Persons belong to one workspace.
CREATE TABLE people (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT,
  PRIMARY KEY (workspace_id, id)
) STRICT;
-- statement-breakpoint
CREATE TABLE workspace_members (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  person_id TEXT,
  role TEXT NOT NULL CHECK (role IN ('admin','editor','viewer')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT,
  PRIMARY KEY (workspace_id, user_id),
  FOREIGN KEY (workspace_id, person_id) REFERENCES people(workspace_id, id)
) STRICT;
-- statement-breakpoint
-- current_revision and version differ: soft deletion also changes version.
CREATE TABLE songs (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  current_revision INTEGER NOT NULL CHECK (current_revision > 0),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT,
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, id, current_revision)
    REFERENCES song_revisions(workspace_id, song_id, revision)
    DEFERRABLE INITIALLY DEFERRED
) STRICT;
-- statement-breakpoint
-- One canonical Song JSON per revision preserves slides, labels and chord positions.
-- This is NOT a JSON blob of the complete library. API validates/sanitizes Song.
CREATE TABLE song_revisions (
  workspace_id TEXT NOT NULL,
  song_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  format_version INTEGER NOT NULL DEFAULT 1 CHECK (format_version = 1),
  song_json TEXT NOT NULL CHECK (json_valid(song_json)),
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (workspace_id, song_id, revision),
  FOREIGN KEY (workspace_id, song_id) REFERENCES songs(workspace_id, id),
  CHECK (coalesce(json_type(song_json), '') = 'object'),
  CHECK (coalesce(json_type(song_json,'$.id'), '') = 'text'
    AND json_extract(song_json,'$.id') = song_id),
  CHECK (coalesce(json_type(song_json,'$.title'), '') = 'text'
    AND length(trim(json_extract(song_json,'$.title'))) > 0),
  CHECK (coalesce(json_type(song_json,'$.slides'), '') = 'array')
) STRICT;
-- statement-breakpoint
CREATE TRIGGER song_revisions_no_update BEFORE UPDATE ON song_revisions
BEGIN SELECT RAISE(ABORT, 'Song revisions are immutable'); END;
-- statement-breakpoint
CREATE TRIGGER song_revisions_no_delete BEFORE DELETE ON song_revisions
BEGIN SELECT RAISE(ABORT, 'Song revisions are immutable'); END;
-- statement-breakpoint
CREATE INDEX song_revisions_title ON song_revisions(workspace_id, json_extract(song_json,'$.title'));
-- statement-breakpoint
CREATE TABLE events (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  kind TEXT NOT NULL CHECK (kind IN ('rehearsal','service','other')),
  starts_at TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Europe/Madrid',
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','completed','cancelled')),
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT,
  PRIMARY KEY (workspace_id, id)
) STRICT;
-- statement-breakpoint
CREATE INDEX events_date ON events(workspace_id, starts_at) WHERE deleted_at IS NULL;
-- statement-breakpoint
CREATE TABLE setlists (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  event_id TEXT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  scheduled_date TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT,
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, event_id) REFERENCES events(workspace_id, id)
) STRICT;
-- statement-breakpoint
CREATE TABLE setlist_items (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  setlist_id TEXT NOT NULL,
  song_id TEXT NOT NULL,
  pinned_revision INTEGER,
  position INTEGER NOT NULL CHECK (position >= 0),
  target_key TEXT CHECK (target_key IS NULL OR length(trim(target_key)) > 0),
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT,
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, setlist_id) REFERENCES setlists(workspace_id, id),
  FOREIGN KEY (workspace_id, song_id) REFERENCES songs(workspace_id, id),
  FOREIGN KEY (workspace_id, song_id, pinned_revision)
    REFERENCES song_revisions(workspace_id, song_id, revision)
) STRICT;
-- statement-breakpoint
CREATE UNIQUE INDEX setlist_items_order ON setlist_items(workspace_id, setlist_id, position)
  WHERE deleted_at IS NULL;
-- statement-breakpoint
CREATE INDEX setlist_items_song ON setlist_items(workspace_id, song_id);
-- statement-breakpoint
CREATE TABLE event_assignments (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  part TEXT NOT NULL CHECK (length(trim(part)) > 0),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT,
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, event_id) REFERENCES events(workspace_id, id),
  FOREIGN KEY (workspace_id, person_id) REFERENCES people(workspace_id, id)
) STRICT;
-- statement-breakpoint
CREATE UNIQUE INDEX event_assignments_part ON event_assignments(workspace_id, event_id, person_id, part)
  WHERE deleted_at IS NULL;
-- statement-breakpoint
-- Publish history by setting sealed_at after inserting ALL participants in a transaction.
-- Queries must exclude unsealed and voided records. Projection clicks are not performances.
CREATE TABLE performances (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_kind TEXT NOT NULL CHECK (event_kind IN ('rehearsal','service','other')),
  event_name_snapshot TEXT NOT NULL CHECK (length(trim(event_name_snapshot)) > 0),
  event_timezone TEXT NOT NULL DEFAULT 'Europe/Madrid',
  setlist_item_id TEXT,
  song_id TEXT NOT NULL,
  song_revision INTEGER NOT NULL,
  performed_key TEXT CHECK (performed_key IS NULL OR length(trim(performed_key)) > 0),
  performed_at TEXT NOT NULL,
  recorded_by TEXT REFERENCES users(id),
  sealed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, event_id) REFERENCES events(workspace_id, id),
  FOREIGN KEY (workspace_id, setlist_item_id) REFERENCES setlist_items(workspace_id, id),
  FOREIGN KEY (workspace_id, song_id, song_revision)
    REFERENCES song_revisions(workspace_id, song_id, revision)
) STRICT;
-- statement-breakpoint
CREATE TRIGGER performances_insert_unsealed BEFORE INSERT ON performances
WHEN NEW.sealed_at IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'Insert participants before sealing a performance'); END;
-- statement-breakpoint
CREATE TRIGGER performances_no_update_sealed BEFORE UPDATE ON performances
WHEN OLD.sealed_at IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'Sealed performance is immutable; void and record a correction'); END;
-- statement-breakpoint
CREATE TRIGGER performances_no_delete BEFORE DELETE ON performances
WHEN OLD.sealed_at IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'Void a performance instead of deleting history'); END;
-- statement-breakpoint
CREATE INDEX performances_date ON performances(workspace_id, performed_at) WHERE sealed_at IS NOT NULL;
-- statement-breakpoint
CREATE INDEX performances_song ON performances(workspace_id, song_id) WHERE sealed_at IS NOT NULL;
-- statement-breakpoint
CREATE TABLE performance_participants (
  workspace_id TEXT NOT NULL,
  performance_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  part TEXT NOT NULL CHECK (length(trim(part)) > 0),
  display_name_snapshot TEXT NOT NULL CHECK (length(trim(display_name_snapshot)) > 0),
  PRIMARY KEY (workspace_id, performance_id, person_id, part),
  FOREIGN KEY (workspace_id, performance_id) REFERENCES performances(workspace_id, id),
  FOREIGN KEY (workspace_id, person_id) REFERENCES people(workspace_id, id)
) STRICT;
-- statement-breakpoint
CREATE TRIGGER performance_participants_no_insert_sealed BEFORE INSERT ON performance_participants
WHEN (SELECT sealed_at FROM performances WHERE workspace_id=NEW.workspace_id AND id=NEW.performance_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'Sealed performance participants are immutable'); END;
-- statement-breakpoint
CREATE TRIGGER performance_participants_no_update_sealed BEFORE UPDATE ON performance_participants
WHEN (SELECT sealed_at FROM performances WHERE workspace_id=OLD.workspace_id AND id=OLD.performance_id) IS NOT NULL
  OR (SELECT sealed_at FROM performances WHERE workspace_id=NEW.workspace_id AND id=NEW.performance_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'Sealed performance participants are immutable'); END;
-- statement-breakpoint
CREATE TRIGGER performance_participants_no_delete_sealed BEFORE DELETE ON performance_participants
WHEN (SELECT sealed_at FROM performances WHERE workspace_id=OLD.workspace_id AND id=OLD.performance_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'Sealed performance participants are immutable'); END;
-- statement-breakpoint
CREATE TABLE performance_voids (
  workspace_id TEXT NOT NULL,
  performance_id TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  voided_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (workspace_id, performance_id),
  FOREIGN KEY (workspace_id, performance_id) REFERENCES performances(workspace_id, id)
) STRICT;
-- statement-breakpoint
CREATE TRIGGER performance_voids_no_update BEFORE UPDATE ON performance_voids
BEGIN SELECT RAISE(ABORT, 'History voids are immutable'); END;
-- statement-breakpoint
CREATE TRIGGER performance_voids_no_delete BEFORE DELETE ON performance_voids
BEGIN SELECT RAISE(ABORT, 'History voids are immutable'); END;
-- statement-breakpoint
-- API must atomically write an operation, its domain changes and the feed.
-- Reusing an operation ID requires checking the same actor and request hash.
CREATE TABLE sync_operations (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  result_json TEXT NOT NULL CHECK (json_valid(result_json)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, actor_user_id) REFERENCES workspace_members(workspace_id, user_id)
) STRICT;
-- statement-breakpoint
CREATE TABLE sync_changes (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN
    ('song','person','event','setlist','setlist_item','event_assignment','performance','performance_void','member')),
  entity_id TEXT NOT NULL,
  entity_version INTEGER NOT NULL CHECK (entity_version > 0),
  action TEXT NOT NULL CHECK (action IN ('upsert','delete')),
  document_json TEXT NOT NULL CHECK (json_valid(document_json)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (workspace_id, operation_id) REFERENCES sync_operations(workspace_id, id),
  UNIQUE (workspace_id, entity_type, entity_id, entity_version)
) STRICT;
-- statement-breakpoint
CREATE INDEX sync_changes_cursor ON sync_changes(workspace_id, sequence);
-- statement-breakpoint
CREATE TRIGGER sync_changes_no_update BEFORE UPDATE ON sync_changes
BEGIN SELECT RAISE(ABORT, 'Sync changes are append-only'); END;
-- statement-breakpoint
CREATE TRIGGER sync_changes_no_delete BEFORE DELETE ON sync_changes
BEGIN SELECT RAISE(ABORT, 'Sync changes are append-only'); END;
-- statement-breakpoint
CREATE TRIGGER sync_operations_no_update BEFORE UPDATE ON sync_operations
BEGIN SELECT RAISE(ABORT, 'Sync operations are immutable'); END;
-- statement-breakpoint
CREATE TRIGGER sync_operations_no_delete BEFORE DELETE ON sync_operations
BEGIN SELECT RAISE(ABORT, 'Sync operations are immutable'); END;
-- statement-breakpoint
CREATE VIEW performed_song_history AS
SELECT p.workspace_id, p.id AS performance_id, p.event_id, p.event_kind, p.event_name_snapshot, p.event_timezone,
  p.song_id, p.song_revision, json_extract(r.song_json,'$.title') AS title,
  p.performed_key, p.performed_at, p.setlist_item_id
FROM performances p
JOIN song_revisions r ON r.workspace_id=p.workspace_id AND r.song_id=p.song_id AND r.revision=p.song_revision
WHERE p.sealed_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM performance_voids v
    WHERE v.workspace_id=p.workspace_id AND v.performance_id=p.id);
