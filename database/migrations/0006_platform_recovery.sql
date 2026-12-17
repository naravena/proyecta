-- Separate platform audit is not scoped to membership of the target church.
CREATE TABLE platform_audit (
 sequence INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT NOT NULL, workspace_id TEXT, subject_id TEXT,
 created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;
-- statement-breakpoint
CREATE TRIGGER platform_audit_no_update BEFORE UPDATE ON platform_audit BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
-- statement-breakpoint
CREATE TRIGGER platform_audit_no_delete BEFORE DELETE ON platform_audit BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
-- statement-breakpoint
CREATE TABLE temporary_credentials (
 user_id TEXT PRIMARY KEY NOT NULL REFERENCES admin_credentials(user_id), workspace_id TEXT NOT NULL REFERENCES workspaces(id),
 expires_at INTEGER NOT NULL, credential_version INTEGER NOT NULL
) STRICT;
-- statement-breakpoint
CREATE TABLE platform_reset_operations (
 id TEXT PRIMARY KEY NOT NULL, workspace_id TEXT NOT NULL, user_id TEXT NOT NULL
) STRICT;
