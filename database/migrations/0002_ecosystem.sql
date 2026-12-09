-- Incremental architecture 1.1; no production seed or credentials.
CREATE TABLE workspace_owners (
 workspace_id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL,
 FOREIGN KEY(workspace_id,user_id) REFERENCES workspace_members(workspace_id,user_id)
) STRICT;
-- statement-breakpoint
CREATE TRIGGER owner_requires_admin BEFORE INSERT ON workspace_owners
 WHEN NOT EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=NEW.workspace_id AND user_id=NEW.user_id AND role='admin' AND deleted_at IS NULL)
 BEGIN SELECT RAISE(ABORT,'Owner must be active administrator'); END;
-- statement-breakpoint
CREATE TRIGGER members_protect_update BEFORE UPDATE ON workspace_members
 WHEN OLD.role='admin' AND OLD.deleted_at IS NULL AND (
 EXISTS(SELECT 1 FROM workspace_owners WHERE workspace_id=OLD.workspace_id AND user_id=OLD.user_id)
 OR NOT EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=OLD.workspace_id AND user_id<>OLD.user_id AND role='admin' AND deleted_at IS NULL))
 AND (NEW.role<>OLD.role OR NEW.deleted_at IS NOT NULL OR NEW.user_id<>OLD.user_id OR NEW.workspace_id<>OLD.workspace_id)
 BEGIN SELECT RAISE(ABORT,'Protected owner or last administrator'); END;
-- statement-breakpoint
CREATE TRIGGER members_protect_delete BEFORE DELETE ON workspace_members
 WHEN OLD.role='admin' AND OLD.deleted_at IS NULL AND (
 EXISTS(SELECT 1 FROM workspace_owners WHERE workspace_id=OLD.workspace_id AND user_id=OLD.user_id)
 OR NOT EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=OLD.workspace_id AND user_id<>OLD.user_id AND role='admin' AND deleted_at IS NULL))
 
 BEGIN SELECT RAISE(ABORT,'Protected owner or last administrator'); END;
-- statement-breakpoint
CREATE TABLE bands (
 workspace_id TEXT NOT NULL REFERENCES workspaces(id), id TEXT NOT NULL,
 name TEXT NOT NULL CHECK(length(trim(name))>0), version INTEGER NOT NULL DEFAULT 1 CHECK(version>0), deleted_at TEXT,
 PRIMARY KEY(workspace_id,id)
) STRICT;
-- statement-breakpoint
CREATE TABLE band_members (
 workspace_id TEXT NOT NULL, band_id TEXT NOT NULL, user_id TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('member','director')),
 protected INTEGER NOT NULL DEFAULT 0 CHECK(protected IN (0,1)),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0), deleted_at TEXT,
 PRIMARY KEY(workspace_id,band_id,user_id),
 FOREIGN KEY(workspace_id,band_id) REFERENCES bands(workspace_id,id),
 FOREIGN KEY(workspace_id,user_id) REFERENCES workspace_members(workspace_id,user_id),
 CHECK(role<>'director' OR protected=1)
) STRICT;
-- statement-breakpoint
CREATE TABLE devices (
 id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL REFERENCES users(id),
 label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 100), revoked_at INTEGER,
 UNIQUE(id,user_id)
) STRICT;
-- statement-breakpoint
CREATE TABLE sessions (
 token_hash TEXT PRIMARY KEY NOT NULL CHECK(length(token_hash)=64),
 workspace_id TEXT NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
 expires_at INTEGER NOT NULL, revoked_at INTEGER, reinforced_until INTEGER NOT NULL DEFAULT 0,
 FOREIGN KEY(workspace_id,user_id) REFERENCES workspace_members(workspace_id,user_id),
 FOREIGN KEY(device_id,user_id) REFERENCES devices(id,user_id)
) STRICT;
-- statement-breakpoint
CREATE INDEX sessions_identity ON sessions(workspace_id,user_id);
-- statement-breakpoint
CREATE TABLE admin_credentials (
 user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id), password_hash TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0)
) STRICT;
-- statement-breakpoint
CREATE TABLE passkeys (
 id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL REFERENCES users(id),
 public_key BLOB NOT NULL, counter INTEGER NOT NULL DEFAULT 0 CHECK(counter>=0),
 transports_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(transports_json)), revoked_at INTEGER
) STRICT;
-- statement-breakpoint
CREATE TABLE recovery_codes (
 user_id TEXT NOT NULL REFERENCES users(id), code_hash TEXT NOT NULL CHECK(length(code_hash)=64),
 consumed_at INTEGER, PRIMARY KEY(user_id,code_hash)
) STRICT;
-- statement-breakpoint
CREATE TABLE auth_challenges (
 id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL REFERENCES users(id),
 session_hash TEXT REFERENCES sessions(token_hash), purpose TEXT NOT NULL CHECK(purpose IN ('register','recover')),
 challenge TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL, consumed_at INTEGER
) STRICT;
-- statement-breakpoint
CREATE TABLE bootstrap_state (
 id INTEGER PRIMARY KEY CHECK(id=1), consumed_at INTEGER NOT NULL
) STRICT;
-- statement-breakpoint
CREATE TABLE auth_rate_limits (
 bucket_hash TEXT PRIMARY KEY NOT NULL CHECK(length(bucket_hash)=64),
 window_start INTEGER NOT NULL, attempts INTEGER NOT NULL CHECK(attempts>0)
) STRICT;
-- statement-breakpoint
CREATE TABLE invitations (
 token_hash TEXT PRIMARY KEY NOT NULL CHECK(length(token_hash)=64), workspace_id TEXT NOT NULL,
 band_id TEXT, created_by TEXT NOT NULL, expires_at INTEGER NOT NULL,
 consumed_at INTEGER, revoked_at INTEGER,
 FOREIGN KEY(workspace_id,created_by) REFERENCES workspace_members(workspace_id,user_id),
 FOREIGN KEY(workspace_id,band_id) REFERENCES bands(workspace_id,id)
) STRICT;
-- statement-breakpoint
CREATE TABLE song_proposals (
 workspace_id TEXT NOT NULL REFERENCES workspaces(id), id TEXT NOT NULL,
 song_id TEXT NOT NULL, base_revision INTEGER, author_user_id TEXT NOT NULL,
 song_json TEXT NOT NULL CHECK(json_valid(song_json) AND coalesce(json_type(song_json),'')='object' AND coalesce(json_extract(song_json,'$.id'),'')=song_id),
 created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,author_user_id) REFERENCES workspace_members(workspace_id,user_id),
 FOREIGN KEY(workspace_id,song_id,base_revision) REFERENCES song_revisions(workspace_id,song_id,revision)
) STRICT;
-- statement-breakpoint
CREATE TABLE proposal_decisions (
 workspace_id TEXT NOT NULL, proposal_id TEXT NOT NULL, actor_user_id TEXT NOT NULL,
 decision TEXT NOT NULL CHECK(decision IN ('approve','reject','return')),
 created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 PRIMARY KEY(workspace_id,proposal_id),
 FOREIGN KEY(workspace_id,proposal_id) REFERENCES song_proposals(workspace_id,id),
 FOREIGN KEY(workspace_id,actor_user_id) REFERENCES workspace_members(workspace_id,user_id)
) STRICT;
-- statement-breakpoint
CREATE TABLE band_setlists (
 workspace_id TEXT NOT NULL, setlist_id TEXT NOT NULL, band_id TEXT NOT NULL,
 PRIMARY KEY(workspace_id,setlist_id),
 FOREIGN KEY(workspace_id,setlist_id) REFERENCES setlists(workspace_id,id),
 FOREIGN KEY(workspace_id,band_id) REFERENCES bands(workspace_id,id)
) STRICT;
-- statement-breakpoint
CREATE TABLE setlist_revisions (
 workspace_id TEXT NOT NULL, setlist_id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0),
 name TEXT NOT NULL CHECK(length(trim(name))>0), created_by TEXT NOT NULL,
 PRIMARY KEY(workspace_id,setlist_id,revision),
 FOREIGN KEY(workspace_id,setlist_id) REFERENCES setlists(workspace_id,id),
 FOREIGN KEY(workspace_id,created_by) REFERENCES workspace_members(workspace_id,user_id)
) STRICT;
-- statement-breakpoint
CREATE TABLE setlist_revision_items (
 workspace_id TEXT NOT NULL, setlist_id TEXT NOT NULL, revision INTEGER NOT NULL,
 entry_id TEXT NOT NULL, position INTEGER NOT NULL CHECK(position>=0), song_id TEXT NOT NULL,
 pinned_revision INTEGER NOT NULL, target_key TEXT CHECK(target_key IS NULL OR length(trim(target_key))>0),
 PRIMARY KEY(workspace_id,setlist_id,revision,entry_id),
 UNIQUE(workspace_id,setlist_id,revision,position),
 FOREIGN KEY(workspace_id,setlist_id,revision) REFERENCES setlist_revisions(workspace_id,setlist_id,revision),
 FOREIGN KEY(workspace_id,song_id,pinned_revision) REFERENCES song_revisions(workspace_id,song_id,revision)
) STRICT;
-- statement-breakpoint
CREATE TABLE setlist_publications (
 workspace_id TEXT NOT NULL, setlist_id TEXT NOT NULL, revision INTEGER NOT NULL, published_by TEXT NOT NULL,
 published_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 PRIMARY KEY(workspace_id,setlist_id,revision),
 FOREIGN KEY(workspace_id,setlist_id,revision) REFERENCES setlist_revisions(workspace_id,setlist_id,revision),
 FOREIGN KEY(workspace_id,published_by) REFERENCES workspace_members(workspace_id,user_id)
) STRICT;
-- statement-breakpoint
CREATE TRIGGER published_items_sealed BEFORE INSERT ON setlist_revision_items
 WHEN EXISTS(SELECT 1 FROM setlist_publications WHERE workspace_id=NEW.workspace_id AND setlist_id=NEW.setlist_id AND revision=NEW.revision)
 BEGIN SELECT RAISE(ABORT,'Published revision is sealed'); END;
-- statement-breakpoint
CREATE TABLE audit_events (
 sequence INTEGER PRIMARY KEY AUTOINCREMENT, workspace_id TEXT NOT NULL, actor_user_id TEXT NOT NULL,
 operation_id TEXT, action TEXT NOT NULL, subject_id TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 FOREIGN KEY(workspace_id,actor_user_id) REFERENCES workspace_members(workspace_id,user_id),
 FOREIGN KEY(workspace_id,operation_id) REFERENCES sync_operations(workspace_id,id)
) STRICT;
-- statement-breakpoint
CREATE TRIGGER workspace_owners_no_update BEFORE UPDATE ON workspace_owners BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
-- statement-breakpoint
CREATE TRIGGER workspace_owners_no_delete BEFORE DELETE ON workspace_owners BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
-- statement-breakpoint
CREATE TRIGGER song_proposals_no_update BEFORE UPDATE ON song_proposals BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
-- statement-breakpoint
CREATE TRIGGER song_proposals_no_delete BEFORE DELETE ON song_proposals BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
-- statement-breakpoint
CREATE TRIGGER proposal_decisions_no_update BEFORE UPDATE ON proposal_decisions BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
-- statement-breakpoint
CREATE TRIGGER proposal_decisions_no_delete BEFORE DELETE ON proposal_decisions BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
-- statement-breakpoint
CREATE TRIGGER setlist_revisions_no_update BEFORE UPDATE ON setlist_revisions BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
-- statement-breakpoint
CREATE TRIGGER setlist_revisions_no_delete BEFORE DELETE ON setlist_revisions BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
-- statement-breakpoint
CREATE TRIGGER setlist_revision_items_no_update BEFORE UPDATE ON setlist_revision_items BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
-- statement-breakpoint
CREATE TRIGGER setlist_revision_items_no_delete BEFORE DELETE ON setlist_revision_items BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
-- statement-breakpoint
CREATE TRIGGER setlist_publications_no_update BEFORE UPDATE ON setlist_publications BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
-- statement-breakpoint
CREATE TRIGGER setlist_publications_no_delete BEFORE DELETE ON setlist_publications BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
-- statement-breakpoint
CREATE TRIGGER audit_events_no_update BEFORE UPDATE ON audit_events BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
-- statement-breakpoint
CREATE TRIGGER audit_events_no_delete BEFORE DELETE ON audit_events BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
-- statement-breakpoint
CREATE TRIGGER bootstrap_state_no_update BEFORE UPDATE ON bootstrap_state BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
-- statement-breakpoint
CREATE TRIGGER bootstrap_state_no_delete BEFORE DELETE ON bootstrap_state BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
-- statement-breakpoint
CREATE TABLE sync_changes_next (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN
    ('song','person','event','setlist','setlist_item','event_assignment','performance','performance_void','member','band','band_member','proposal','proposal_decision','setlist_publication')),
  entity_id TEXT NOT NULL,
  entity_version INTEGER NOT NULL CHECK (entity_version > 0),
  action TEXT NOT NULL CHECK (action IN ('upsert','delete')),
  document_json TEXT NOT NULL CHECK (json_valid(document_json)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (workspace_id, operation_id) REFERENCES sync_operations(workspace_id, id),
  UNIQUE (workspace_id, entity_type, entity_id, entity_version)
) STRICT;
-- statement-breakpoint
INSERT INTO sync_changes_next SELECT * FROM sync_changes;
-- statement-breakpoint
DROP TABLE sync_changes;
-- statement-breakpoint
ALTER TABLE sync_changes_next RENAME TO sync_changes;
-- statement-breakpoint
CREATE INDEX sync_changes_cursor ON sync_changes(workspace_id,sequence);
-- statement-breakpoint
CREATE TRIGGER sync_changes_no_update BEFORE UPDATE ON sync_changes BEGIN SELECT RAISE(ABORT,'Sync changes are append-only'); END;
-- statement-breakpoint
CREATE TRIGGER sync_changes_no_delete BEFORE DELETE ON sync_changes BEGIN SELECT RAISE(ABORT,'Sync changes are append-only'); END;
