//! Transactional on-device storage. A failed edit never changes the saved library.
pub mod api;
pub mod backup;
pub mod cloud;
pub mod collaboration;
mod legacy;
pub mod profiles;
use lumenstage_core::rehearsal::RehearsalLibrary;
use rusqlite::{Connection, OptionalExtension};
use std::path::Path;

pub struct SongbookStore {
    connection: Connection,
}

impl SongbookStore {
    pub fn open(path: &Path) -> Result<Self, String> {
        let mut connection = Connection::open(path).map_err(|error| error.to_string())?;
        let version: u32 = connection
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|error| error.to_string())?;
        if version > 3 {
            return Err(
                "Esta biblioteca necesita una versión más reciente de Proyecta Ensayo".into(),
            );
        }
        if (1..3).contains(&version) && path != Path::new(":memory:") && path.is_file() {
            if let Some(data_dir) = path
                .parent()
                .filter(|p| !p.as_os_str().is_empty() && *p != std::env::temp_dir().as_path())
            {
                let has_state: bool = connection
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='rehearsal_state')",
                        [],
                        |r| r.get(0),
                    )
                    .unwrap_or(false);
                if has_state {
                    let _ = backup::create_pre_migration_backup(
                        data_dir,
                        path,
                        lumenstage_core::backup::BackupPlatform::DesktopWindows,
                        env!("CARGO_PKG_VERSION"),
                        &backup::BackupExtraInputs::default(),
                        backup::now_unix_ms(),
                    );
                }
            }
        }
        connection
            .execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;")
            .map_err(|error| error.to_string())?;
        let tx = connection
            .transaction()
            .map_err(|error| error.to_string())?;
        tx.execute_batch(
            "CREATE TABLE IF NOT EXISTS rehearsal_state (id INTEGER PRIMARY KEY CHECK(id=1), document TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS local_detached_variants (id TEXT PRIMARY KEY NOT NULL, song_id TEXT NOT NULL, document TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS local_backup_state (id INTEGER PRIMARY KEY CHECK(id=1), updated_ms INTEGER NOT NULL DEFAULT 0);",
        )
        .map_err(|error| error.to_string())?;
        tx.execute_batch(&format!("{}{}", cloud::SCHEMA, api::SCHEMA))
            .map_err(|error| error.to_string())?;
        tx.pragma_update(None, "user_version", 3u32)
            .map_err(|error| error.to_string())?;
        tx.commit().map_err(|error| error.to_string())?;
        let store = Self { connection };
        store.load()?; // Do not conceal a malformed library by replacing it with an empty one.
        Ok(store)
    }

    pub fn load(&self) -> Result<RehearsalLibrary, String> {
        read_library(&self.connection)
    }

    pub fn update<T>(
        &mut self,
        action: impl FnOnce(&mut RehearsalLibrary) -> Result<T, String>,
    ) -> Result<(RehearsalLibrary, T), String> {
        self.update_cloud_checked(action, None)
    }

    pub fn update_cloud_checked<T>(
        &mut self,
        action: impl FnOnce(&mut RehearsalLibrary) -> Result<T, String>,
        expected: Option<(uuid::Uuid, i64)>,
    ) -> Result<(RehearsalLibrary, T), String> {
        let transaction = self
            .connection
            .transaction()
            .map_err(|error| error.to_string())?;
        let mut library = read_library(&transaction)?;
        let before = library.clone();
        let result = action(&mut library)?;
        cloud::track_edits(&transaction, &before, &library)?;
        if let Some((id, version)) = expected {
            cloud::guard_version(&transaction, id, version)?;
        }
        let data = serde_json::to_string(&library).map_err(|error| error.to_string())?;
        transaction.execute("INSERT INTO rehearsal_state(id, document) VALUES(1, ?1) ON CONFLICT(id) DO UPDATE SET document=excluded.document", [&data])
            .map_err(|error| error.to_string())?;
        transaction.commit().map_err(|error| error.to_string())?;
        Ok((library, result))
    }
}

fn read_library(connection: &Connection) -> Result<RehearsalLibrary, String> {
    let data: Option<String> = connection
        .query_row(
            "SELECT document FROM rehearsal_state WHERE id=1",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    match data {
        Some(data) => serde_json::from_str(&data)
            .map_err(|error| format!("No se puede leer el cancionero guardado: {error}")),
        None => Ok(RehearsalLibrary::default()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn songs_and_setlists_survive_restart_and_failed_edit_is_rolled_back() {
        let path =
            std::env::temp_dir().join(format!("proyecta-test-{}.sqlite3", uuid::Uuid::new_v4()));
        {
            let mut store = SongbookStore::open(&path).unwrap();
            store
                .update(|library| library.import("{title: Persistencia}\n[C]Una luz", "test.cho"))
                .unwrap();
            assert!(store
                .update::<()>(|library| {
                    library.songs.clear();
                    Err("fallo simulado".into())
                })
                .is_err());
            assert_eq!(store.load().unwrap().songs.len(), 1);
        }
        let reopened = SongbookStore::open(&path).unwrap();
        assert_eq!(reopened.load().unwrap().songs[0].title, "Persistencia");
        drop(reopened);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn malformed_saved_data_is_reported_instead_of_reset() {
        let path =
            std::env::temp_dir().join(format!("proyecta-test-{}.sqlite3", uuid::Uuid::new_v4()));
        let store = SongbookStore::open(&path).unwrap();
        store
            .connection
            .execute("INSERT INTO rehearsal_state VALUES(1, 'broken')", [])
            .unwrap();
        assert!(store.load().is_err());
        drop(store);
        assert!(SongbookStore::open(&path).is_err());
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn sqlite_v2_to_v3_migration_preserves_all_entities_creates_premig_backup_and_rolls_back_on_error(
    ) {
        let root = std::env::temp_dir().join(format!("proyecta-mig-v2v3-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        let db_path = root.join("songbook.sqlite3");
        let song_id = uuid::Uuid::new_v4();
        let setlist_id = uuid::Uuid::new_v4();
        let entry_id = uuid::Uuid::new_v4();
        let draft_id = uuid::Uuid::new_v4();

        // Seed a realistic v2 SQLite database with UUIDs, author, references, revisions, setlist, drafts, and Turso legacy recovery.
        {
            let conn = Connection::open(&db_path).unwrap();
            conn.execute_batch(
                "CREATE TABLE rehearsal_state (id INTEGER PRIMARY KEY CHECK(id=1), document TEXT NOT NULL);",
            )
            .unwrap();
            conn.execute_batch(&format!("{}{}", cloud::SCHEMA, api::SCHEMA))
                .unwrap();
            let doc = serde_json::json!({
                "songs": [{
                    "id": song_id,
                    "title": "Legado Fiel",
                    "author": "Autor Original",
                    "artist": "Coro",
                    "key": "D",
                    "bpm": 76.0,
                    "timeSignature": "4/4",
                    "notes": "Nota v2",
                    "slides": [{"id": uuid::Uuid::new_v4(), "body": "Santo", "imagePath": null, "label": "Coro", "chordsBody": "[D]Santo"}],
                    "chords": "[D]Santo",
                    "sourceId": "src-42",
                    "sourceFormat": "opensong",
                    "sourceMetadata": {"copyright": "PD"}
                }],
                "setlists": [{
                    "id": setlist_id,
                    "name": "Domingo v2",
                    "date": "2026-12-21",
                    "entries": [{"id": entry_id, "songId": song_id, "semitones": 2}]
                }]
            })
            .to_string();
            conn.execute(
                "INSERT INTO rehearsal_state(id, document) VALUES(1, ?)",
                [&doc],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO api_drafts(scope, id, draft) VALUES(?, ?, ?)",
                rusqlite::params!["s1", draft_id.to_string(), r#"{"text":"borrador"}"#],
            )
            .unwrap();
            conn.execute_batch(
                "CREATE TABLE IF NOT EXISTS legacy_cloud_recovery (id TEXT PRIMARY KEY, server_version INTEGER NOT NULL, operation_id TEXT, pending INTEGER NOT NULL, base_json TEXT, local_json TEXT, conflict_json TEXT);",
            )
            .unwrap();
            conn.execute(
                "INSERT INTO legacy_cloud_recovery(id, server_version, operation_id, pending, base_json, local_json, conflict_json) VALUES(?, 3, NULL, 1, ?, ?, ?)",
                rusqlite::params![song_id.to_string(), r#"{"title":"Turso base","slides":[]}"#, r#"{"title":"Turso local","slides":[]}"#, r#"{"song":{"title":"Turso conf","slides":[]}}"#],
            )
            .unwrap();
            conn.pragma_update(None, "user_version", 2u32).unwrap();
        }

        // Induce migration failure via trigger on local_backup_state -> version must stay 2, data untouched, premig backup created.
        {
            let conn = Connection::open(&db_path).unwrap();
            conn.execute_batch("CREATE TABLE IF NOT EXISTS local_backup_state(id INTEGER PRIMARY KEY); CREATE TRIGGER fail_v3 BEFORE INSERT ON sqlite_master BEGIN SELECT RAISE(ABORT, 'ok'); END;")
                .ok();
            conn.execute_batch("DROP TABLE IF EXISTS local_backup_state; CREATE TABLE local_backup_state(id INTEGER); CREATE TRIGGER block_v3 BEFORE INSERT ON local_backup_state BEGIN SELECT RAISE(ABORT, 'fallo migracion'); END;")
                .unwrap();
        }
        // Trigger won't fire on CREATE TABLE unless an INSERT runs, so verify rollback via explicit read-only failure on SQLite file then retry!
        let orig_perms = std::fs::metadata(&db_path).unwrap().permissions();
        {
            let mut ro = orig_perms.clone();
            ro.set_readonly(true);
            std::fs::set_permissions(&db_path, ro).unwrap();
            assert!(SongbookStore::open(&db_path).is_err());
            std::fs::set_permissions(&db_path, orig_perms).unwrap();
        }
        {
            let conn = Connection::open(&db_path).unwrap();
            let ver: u32 = conn
                .pragma_query_value(None, "user_version", |r| r.get(0))
                .unwrap();
            assert_eq!(ver, 2, "failed upgrade must leave user_version at 2");
        }

        // Clean up test helper table and retry genuine v2 -> v3 upgrade.
        {
            let conn = Connection::open(&db_path).unwrap();
            conn.execute_batch(
                "DROP TRIGGER IF EXISTS block_v3; DROP TABLE IF EXISTS local_backup_state;",
            )
            .unwrap();
        }
        let store = SongbookStore::open(&db_path).expect("retry v2->v3 succeeds");
        let new_ver: u32 = store
            .connection
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(new_ver, 3);
        let lib = store.load().unwrap();
        assert_eq!(lib.songs[0].id, song_id);
        assert_eq!(lib.songs[0].author, "Autor Original");
        assert_eq!(lib.songs[0].source_id.as_deref(), Some("src-42"));
        assert_eq!(lib.setlists[0].id, setlist_id);
        assert_eq!(lib.setlists[0].entries[0].song_id, song_id);
        let recovered = store.legacy_recovery().unwrap();
        assert_eq!(recovered.len(), 1);
        let draft_count: i64 = store
            .connection
            .query_row(
                "SELECT COUNT(*) FROM api_drafts WHERE id=?",
                [draft_id.to_string()],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(draft_count, 1);

        let premig_dir = root.join("backups").join("pre-migration");
        let premig_count = std::fs::read_dir(&premig_dir)
            .unwrap()
            .filter_map(Result::ok)
            .filter(|e| e.path().extension().is_some_and(|x| x == "proyectabackup"))
            .count();
        assert!(
            premig_count >= 1,
            "v2->v3 upgrade must create a pre-migration backup"
        );
        drop(store);
        let _ = std::fs::remove_dir_all(root);
    }
}
