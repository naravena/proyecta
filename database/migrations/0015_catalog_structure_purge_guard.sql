-- Leave the existing exceptional purge available for unreferenced songs.
-- Immutable arrangements and originals still protect their structure revisions.
DROP TRIGGER song_structures_no_delete;
-- statement-breakpoint
CREATE TRIGGER song_structures_no_delete BEFORE DELETE ON song_structures
WHEN NOT EXISTS (
 SELECT 1 FROM song_purge_guard g WHERE g.workspace_id=OLD.workspace_id AND g.song_id=OLD.song_id
)
BEGIN SELECT RAISE(ABORT,'Immutable song structure'); END;
