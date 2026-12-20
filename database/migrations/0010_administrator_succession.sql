-- Existing churches retain their legacy membership and immutable owner.
ALTER TABLE workspaces ADD COLUMN identity_model TEXT NOT NULL DEFAULT 'legacy'
  CHECK(identity_model IN ('legacy','single_admin'));
-- statement-breakpoint
DROP TRIGGER workspace_owners_no_update;
-- statement-breakpoint
CREATE TRIGGER workspace_owners_no_update BEFORE UPDATE ON workspace_owners
 WHEN NEW.workspace_id<>OLD.workspace_id
   OR (SELECT identity_model FROM workspaces WHERE id=OLD.workspace_id)<>'single_admin'
   OR NOT EXISTS(SELECT 1 FROM workspace_members
     WHERE workspace_id=OLD.workspace_id AND user_id=NEW.user_id AND deleted_at IS NULL)
 BEGIN SELECT RAISE(ABORT,'Owner cannot be changed'); END;
-- statement-breakpoint
CREATE TRIGGER single_admin_promote_guard BEFORE UPDATE OF role ON workspace_members
 WHEN NEW.role='admin' AND OLD.role<>'admin'
   AND (SELECT identity_model FROM workspaces WHERE id=NEW.workspace_id)='single_admin'
   AND NOT EXISTS(SELECT 1 FROM workspace_owners
     WHERE workspace_id=NEW.workspace_id AND user_id=NEW.user_id)
 BEGIN SELECT RAISE(ABORT,'Single administrator requires succession'); END;
-- statement-breakpoint
CREATE TRIGGER single_admin_insert_guard BEFORE INSERT ON workspace_members
 WHEN NEW.role='admin'
   AND (SELECT identity_model FROM workspaces WHERE id=NEW.workspace_id)='single_admin'
   AND EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=NEW.workspace_id AND role='admin' AND deleted_at IS NULL)
 BEGIN SELECT RAISE(ABORT,'Single administrator already exists'); END;
-- statement-breakpoint
CREATE TRIGGER single_admin_owner_transfer AFTER UPDATE OF user_id ON workspace_owners
 WHEN OLD.user_id<>NEW.user_id
 BEGIN
   UPDATE workspace_members SET role='admin',version=version+1
     WHERE workspace_id=NEW.workspace_id AND user_id=NEW.user_id;
   UPDATE workspace_members SET role='viewer',version=version+1
     WHERE workspace_id=OLD.workspace_id AND user_id=OLD.user_id;
   UPDATE band_members SET role='member',protected=0,version=version+1
     WHERE workspace_id=OLD.workspace_id AND user_id=OLD.user_id AND deleted_at IS NULL AND role='director';
 END;
-- statement-breakpoint
CREATE TABLE administrator_transfers (
 workspace_id TEXT PRIMARY KEY NOT NULL REFERENCES workspaces(id),
 previous_user_id TEXT NOT NULL, successor_user_id TEXT NOT NULL,
 token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash)=64),
 source_session_hash TEXT REFERENCES sessions(token_hash),
 expires_at INTEGER NOT NULL, consumed_at INTEGER,
 CHECK(previous_user_id<>successor_user_id),
 FOREIGN KEY(workspace_id,previous_user_id) REFERENCES workspace_members(workspace_id,user_id),
 FOREIGN KEY(workspace_id,successor_user_id) REFERENCES workspace_members(workspace_id,user_id)
) STRICT;
