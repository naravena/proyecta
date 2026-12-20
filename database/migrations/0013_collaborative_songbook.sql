-- No historical creator or line identity can be inferred from legacy revisions.
CREATE TABLE catalog_song_creators (
 workspace_id TEXT NOT NULL, song_id TEXT NOT NULL, user_id TEXT NOT NULL,
 PRIMARY KEY(workspace_id,song_id),
 FOREIGN KEY(workspace_id,song_id) REFERENCES songs(workspace_id,id) ON DELETE CASCADE,
 FOREIGN KEY(workspace_id,user_id) REFERENCES workspace_members(workspace_id,user_id)
) STRICT;
-- statement-breakpoint
CREATE TABLE song_structures (
 workspace_id TEXT NOT NULL, song_id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0),
 sections_json TEXT NOT NULL CHECK(json_valid(sections_json) AND json_type(sections_json)='array'),
 PRIMARY KEY(workspace_id,song_id,revision),
 FOREIGN KEY(workspace_id,song_id) REFERENCES songs(workspace_id,id)
) STRICT;
-- statement-breakpoint
CREATE TRIGGER song_structures_no_update BEFORE UPDATE ON song_structures
BEGIN SELECT RAISE(ABORT,'Immutable song structure'); END;
-- statement-breakpoint
CREATE TRIGGER song_structures_no_delete BEFORE DELETE ON song_structures
BEGIN SELECT RAISE(ABORT,'Immutable song structure'); END;
-- statement-breakpoint
CREATE TABLE song_arrangements (
 workspace_id TEXT NOT NULL, song_id TEXT NOT NULL, author_user_id TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0), structure_revision INTEGER NOT NULL,
 music_json TEXT NOT NULL CHECK(json_valid(music_json) AND json_type(music_json)='object'),
 source_author_id TEXT, source_revision INTEGER,
 PRIMARY KEY(workspace_id,song_id,author_user_id,revision),
 FOREIGN KEY(workspace_id,author_user_id) REFERENCES workspace_members(workspace_id,user_id),
 FOREIGN KEY(workspace_id,song_id,structure_revision) REFERENCES song_structures(workspace_id,song_id,revision),
 FOREIGN KEY(workspace_id,song_id,source_author_id,source_revision)
   REFERENCES song_arrangements(workspace_id,song_id,author_user_id,revision),
 CHECK((source_author_id IS NULL)=(source_revision IS NULL))
) STRICT;
-- statement-breakpoint
CREATE TRIGGER song_arrangements_no_update BEFORE UPDATE ON song_arrangements
BEGIN SELECT RAISE(ABORT,'Immutable song arrangement'); END;
-- statement-breakpoint
CREATE TRIGGER song_arrangements_no_delete BEFORE DELETE ON song_arrangements
BEGIN SELECT RAISE(ABORT,'Immutable song arrangement'); END;
-- statement-breakpoint
CREATE TABLE song_original_music (
 workspace_id TEXT NOT NULL, song_id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0),
 structure_revision INTEGER NOT NULL, music_json TEXT NOT NULL CHECK(json_valid(music_json) AND json_type(music_json)='object'),
 source_author_id TEXT, source_revision INTEGER,
 PRIMARY KEY(workspace_id,song_id,revision),
 FOREIGN KEY(workspace_id,song_id,structure_revision) REFERENCES song_structures(workspace_id,song_id,revision),
 FOREIGN KEY(workspace_id,song_id,source_author_id,source_revision)
   REFERENCES song_arrangements(workspace_id,song_id,author_user_id,revision),
 CHECK((source_author_id IS NULL)=(source_revision IS NULL))
) STRICT;
-- statement-breakpoint
CREATE TRIGGER song_original_music_no_update BEFORE UPDATE ON song_original_music
BEGIN SELECT RAISE(ABORT,'Immutable original music'); END;
-- statement-breakpoint
CREATE TRIGGER song_original_music_no_delete BEFORE DELETE ON song_original_music
BEGIN SELECT RAISE(ABORT,'Immutable original music'); END;
-- statement-breakpoint
CREATE TABLE song_arrangement_admin_grants (
 workspace_id TEXT NOT NULL, song_id TEXT NOT NULL, author_user_id TEXT NOT NULL,
 admin_user_id TEXT NOT NULL, granted INTEGER NOT NULL CHECK(granted IN (0,1)),
 version INTEGER NOT NULL CHECK(version>0),
 PRIMARY KEY(workspace_id,song_id,author_user_id,admin_user_id),
 FOREIGN KEY(workspace_id,song_id) REFERENCES songs(workspace_id,id) ON DELETE CASCADE,
 FOREIGN KEY(workspace_id,author_user_id) REFERENCES workspace_members(workspace_id,user_id),
 FOREIGN KEY(workspace_id,admin_user_id) REFERENCES workspace_members(workspace_id,user_id)
) STRICT;
-- statement-breakpoint
CREATE TABLE song_singer_keys (
 workspace_id TEXT NOT NULL, song_id TEXT NOT NULL, singer_id TEXT NOT NULL,
 target_key TEXT NOT NULL CHECK(length(trim(target_key)) BETWEEN 1 AND 32),
 version INTEGER NOT NULL CHECK(version>0), changed_by TEXT NOT NULL,
 PRIMARY KEY(workspace_id,song_id,singer_id),
 FOREIGN KEY(workspace_id,song_id) REFERENCES songs(workspace_id,id) ON DELETE CASCADE,
 FOREIGN KEY(workspace_id,singer_id) REFERENCES people(workspace_id,id),
 FOREIGN KEY(workspace_id,changed_by) REFERENCES workspace_members(workspace_id,user_id)
) STRICT;
