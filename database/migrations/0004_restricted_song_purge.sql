-- Restricted unreferenced purge; immutable revisions remain protected otherwise.
CREATE TABLE song_purge_guard (
 workspace_id TEXT NOT NULL, song_id TEXT NOT NULL, operation_id TEXT NOT NULL,
 PRIMARY KEY(workspace_id,song_id),
 FOREIGN KEY(workspace_id,operation_id) REFERENCES sync_operations(workspace_id,id)
) STRICT;
-- statement-breakpoint
DROP TRIGGER song_revisions_no_delete;
-- statement-breakpoint
CREATE TRIGGER song_revisions_no_delete BEFORE DELETE ON song_revisions
 WHEN NOT EXISTS(SELECT 1 FROM song_purge_guard WHERE workspace_id=OLD.workspace_id AND song_id=OLD.song_id)
 BEGIN SELECT RAISE(ABORT,'Song revisions are immutable'); END;
