CREATE TABLE performance_singers (
 workspace_id TEXT NOT NULL, performance_id TEXT NOT NULL, person_id TEXT NOT NULL,
 PRIMARY KEY(workspace_id,performance_id,person_id),
 FOREIGN KEY(workspace_id,performance_id) REFERENCES performances(workspace_id,id),
 FOREIGN KEY(workspace_id,person_id) REFERENCES people(workspace_id,id)
) STRICT;
-- statement-breakpoint
CREATE TRIGGER performance_singers_validate BEFORE INSERT ON performance_singers
WHEN NOT EXISTS (
 SELECT 1 FROM performances p JOIN performance_participants x
   ON x.workspace_id=p.workspace_id AND x.performance_id=p.id
 WHERE p.workspace_id=NEW.workspace_id AND p.id=NEW.performance_id
   AND p.sealed_at IS NULL AND x.person_id=NEW.person_id
)
BEGIN SELECT RAISE(ABORT,'Singer must participate in an unsealed performance'); END;
-- statement-breakpoint
CREATE TRIGGER performance_singers_no_update BEFORE UPDATE ON performance_singers
BEGIN SELECT RAISE(ABORT,'Immutable performance singer'); END;
-- statement-breakpoint
CREATE TRIGGER performance_singers_no_delete BEFORE DELETE ON performance_singers
BEGIN SELECT RAISE(ABORT,'Immutable performance singer'); END;
