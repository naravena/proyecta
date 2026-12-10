CREATE TABLE setlist_drafts (
 workspace_id TEXT NOT NULL, setlist_id TEXT NOT NULL, document_json TEXT NOT NULL CHECK(json_valid(document_json)),
 PRIMARY KEY(workspace_id,setlist_id), FOREIGN KEY(workspace_id,setlist_id) REFERENCES setlists(workspace_id,id)
) STRICT;
-- statement-breakpoint
CREATE TABLE band_events (
 workspace_id TEXT NOT NULL, event_id TEXT NOT NULL, band_id TEXT NOT NULL,
 PRIMARY KEY(workspace_id,event_id), FOREIGN KEY(workspace_id,event_id) REFERENCES events(workspace_id,id),
 FOREIGN KEY(workspace_id,band_id) REFERENCES bands(workspace_id,id)
) STRICT;
-- statement-breakpoint
CREATE TABLE performance_confirmations (
 workspace_id TEXT NOT NULL, performance_id TEXT NOT NULL, request_hash TEXT NOT NULL CHECK(length(request_hash)=64),
 PRIMARY KEY(workspace_id,performance_id), FOREIGN KEY(workspace_id,performance_id) REFERENCES performances(workspace_id,id)
) STRICT;
-- statement-breakpoint
CREATE TRIGGER performance_confirmations_no_update BEFORE UPDATE ON performance_confirmations BEGIN SELECT RAISE(ABORT,'Immutable confirmation'); END;
-- statement-breakpoint
CREATE TRIGGER performance_confirmations_no_delete BEFORE DELETE ON performance_confirmations BEGIN SELECT RAISE(ABORT,'Immutable confirmation'); END;
-- statement-breakpoint
CREATE TABLE setlist_revision_metadata (
 workspace_id TEXT NOT NULL, setlist_id TEXT NOT NULL, revision INTEGER NOT NULL, scheduled_date TEXT NOT NULL,event_id TEXT,source_version INTEGER NOT NULL CHECK(source_version>0),
 PRIMARY KEY(workspace_id,setlist_id,revision),
 FOREIGN KEY(workspace_id,setlist_id,revision) REFERENCES setlist_revisions(workspace_id,setlist_id,revision),
 FOREIGN KEY(workspace_id,event_id) REFERENCES events(workspace_id,id)
) STRICT;
-- statement-breakpoint
CREATE TRIGGER setlist_revision_metadata_no_update BEFORE UPDATE ON setlist_revision_metadata BEGIN SELECT RAISE(ABORT,'Immutable publication metadata'); END;
-- statement-breakpoint
CREATE TRIGGER setlist_revision_metadata_no_delete BEFORE DELETE ON setlist_revision_metadata BEGIN SELECT RAISE(ABORT,'Immutable publication metadata'); END;
