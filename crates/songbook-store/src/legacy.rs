//! One-time, local Desktop import. Projection data never enters the musical database.
use super::{cloud, read_library, SongbookStore};
use lumenstage_core::rehearsal::RehearsalLibrary;
use rusqlite::{OptionalExtension, TransactionBehavior};
use std::{collections::HashSet, fs, io::Write, path::Path};

impl SongbookStore {
    /// Keep the original JSON and an immutable backup. Data and completion marker
    /// commit together; a failed/import-interrupted transaction can be retried.
    pub fn migrate_legacy_json(&mut self, source: &Path) -> Result<bool, String> {
        // Additive Desktop-only metadata, not a rewrite of any applied cloud migration.
        self.connection
            .execute_batch(
                "CREATE TABLE IF NOT EXISTS desktop_json_import (
            id INTEGER PRIMARY KEY CHECK(id=1), completed INTEGER NOT NULL CHECK(completed=1)
        )",
            )
            .map_err(|error| error.to_string())?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|error| error.to_string())?;
        let completed: Option<i32> = transaction
            .query_row(
                "SELECT completed FROM desktop_json_import WHERE id=1",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|error| error.to_string())?;
        if completed.is_some() {
            return Ok(false);
        }
        let bytes = match fs::read(source) {
            Ok(bytes) => Some(bytes),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
            Err(error) => return Err(format!("No se puede leer la biblioteca original: {error}")),
        };
        if let Some(bytes) = &bytes {
            let incoming: RehearsalLibrary = serde_json::from_slice(bytes)
                .map_err(|error| format!("Biblioteca JSON no válida; original intacto: {error}"))?;
            let ids: HashSet<_> = incoming.songs.iter().map(|song| song.id).collect();
            if ids.len() != incoming.songs.len() {
                return Err("La biblioteca tiene identificadores de canción repetidos".into());
            }
            let mut checked = RehearsalLibrary {
                songs: incoming.songs.clone(),
                setlists: Vec::new(),
            };
            let mut setlist_ids = HashSet::new();
            for setlist in &incoming.setlists {
                if !setlist_ids.insert(setlist.id) {
                    return Err(
                        "La biblioteca tiene identificadores de repertorio repetidos".into(),
                    );
                }
                checked.save_setlist(setlist.clone())?;
            }
            let before = read_library(&transaction)?;
            let encoded = serde_json::to_string(&incoming).map_err(|error| error.to_string())?;
            let existing = serde_json::to_string(&before).map_err(|error| error.to_string())?;
            if (!before.songs.is_empty() || !before.setlists.is_empty()) && existing != encoded {
                return Err("SQLite ya contiene otra biblioteca; no se sobrescribe. Conserva ambas copias para recuperar.".into());
            }
            let backup = source.with_extension("json.pre-sqlite.bak");
            match fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&backup)
            {
                Ok(mut file) => {
                    file.write_all(bytes)
                        .and_then(|()| file.sync_all())
                        .map_err(|error| {
                            format!("No se pudo completar el backup; no se importó: {error}")
                        })?;
                }
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                    if fs::read(&backup).map_err(|error| error.to_string())? != *bytes {
                        return Err("El backup existente difiere del JSON. No se sobrescribe ni se marca la migración como completa.".into());
                    }
                }
                Err(error) => return Err(format!("No se pudo crear el backup: {error}")),
            }
            cloud::track_edits(&transaction, &before, &incoming)?;
            transaction
                .execute(
                    "INSERT INTO rehearsal_state(id,document) VALUES(1,?1)
                ON CONFLICT(id) DO UPDATE SET document=excluded.document",
                    [&encoded],
                )
                .map_err(|error| error.to_string())?;
        }
        transaction
            .execute("INSERT INTO desktop_json_import VALUES(1,1)", [])
            .map_err(|error| error.to_string())?;
        transaction.commit().map_err(|error| error.to_string())?;
        Ok(bytes.is_some())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use lumenstage_core::rehearsal::{parse_chordpro, Setlist, SetlistEntry};
    use std::path::PathBuf;
    use uuid::Uuid;

    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!("proyecta-migration-{}", Uuid::new_v4()));
            fs::create_dir(&path).unwrap();
            Self(path)
        }
        fn json(&self) -> PathBuf {
            self.0.join("library.json")
        }
        fn db(&self) -> PathBuf {
            self.0.join("songbook.sqlite3")
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn document() -> Vec<u8> {
        let song = parse_chordpro("{title: Original}\n{key: C}\n[C]Letra", "original.cho").unwrap();
        serde_json::to_vec(&serde_json::json!({
            "songs": [song.clone()],
            "setlists": [Setlist { id: Uuid::new_v4(), name: "Ensayo".into(), date: "2026-12-09".into(), entries: vec![
                SetlistEntry { id: Uuid::new_v4(), song_id: song.id, semitones: 0 },
                SetlistEntry { id: Uuid::new_v4(), song_id: song.id, semitones: 2 }
            ] }],
            "service": [{"notes": "PRIVATE_PRODUCTION_SENTINEL"}], "live": null
        })).unwrap()
    }
    #[test]
    fn migration_preserves_ids_setlists_and_backup_without_importing_production() {
        let f = Fixture::new();
        let bytes = document();
        fs::write(f.json(), &bytes).unwrap();
        let mut db = SongbookStore::open(&f.db()).unwrap();
        assert!(db.migrate_legacy_json(&f.json()).unwrap());
        let music = serde_json::to_value(db.load().unwrap()).unwrap();
        let source: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(music["songs"], source["songs"]);
        assert_eq!(music["setlists"], source["setlists"]);
        assert!(!music.to_string().contains("PRIVATE_PRODUCTION_SENTINEL"));
        assert_eq!(
            fs::read(f.json().with_extension("json.pre-sqlite.bak")).unwrap(),
            bytes
        );
        assert_eq!(fs::read(f.json()).unwrap(), bytes);
        // Production-only JSON written later must never re-import/delete the music.
        fs::write(f.json(), b"{\"songs\":[]}").unwrap();
        drop(db);
        let mut reopened = SongbookStore::open(&f.db()).unwrap();
        assert!(!reopened.migrate_legacy_json(&f.json()).unwrap());
        assert_eq!(
            serde_json::to_value(reopened.load().unwrap()).unwrap(),
            music
        );
    }
    #[test]
    fn database_failure_rolls_back_marker_and_data_then_retry_uses_the_same_backup() {
        let f = Fixture::new();
        fs::write(f.json(), document()).unwrap();
        let mut db = SongbookStore::open(&f.db()).unwrap();
        db.connection
            .execute_batch(
                "CREATE TRIGGER fail_import BEFORE INSERT ON rehearsal_state
            BEGIN SELECT RAISE(ABORT,'simulated write failure'); END",
            )
            .unwrap();
        assert!(db.migrate_legacy_json(&f.json()).is_err());
        assert!(db.load().unwrap().songs.is_empty());
        assert_eq!(
            db.connection
                .query_row("SELECT count(*) FROM desktop_json_import", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            0
        );
        let backup = fs::read(f.json().with_extension("json.pre-sqlite.bak")).unwrap();
        db.connection
            .execute_batch("DROP TRIGGER fail_import")
            .unwrap();
        assert!(db.migrate_legacy_json(&f.json()).unwrap());
        assert_eq!(db.load().unwrap().songs.len(), 1);
        assert_eq!(
            fs::read(f.json().with_extension("json.pre-sqlite.bak")).unwrap(),
            backup
        );
    }
    #[test]
    fn fresh_install_is_marked_once_and_never_reimports_production_json() {
        let f = Fixture::new();
        let mut db = SongbookStore::open(&f.db()).unwrap();
        assert!(!db.migrate_legacy_json(&f.json()).unwrap());
        db.update(|library| library.import("{title: New}\n[C]New", "new.cho"))
            .unwrap();
        let id = db.load().unwrap().songs[0].id;
        fs::write(f.json(), b"{\"songs\":[]}").unwrap();
        assert!(!db.migrate_legacy_json(&f.json()).unwrap());
        assert_eq!(db.load().unwrap().songs[0].id, id);
    }
    #[test]
    fn duplicate_song_ids_are_rejected_without_backup_or_partial_import() {
        let f = Fixture::new();
        let mut input: serde_json::Value = serde_json::from_slice(&document()).unwrap();
        let duplicate = input["songs"][0].clone();
        input["songs"].as_array_mut().unwrap().push(duplicate);
        fs::write(f.json(), serde_json::to_vec(&input).unwrap()).unwrap();
        let mut db = SongbookStore::open(&f.db()).unwrap();
        assert!(db.migrate_legacy_json(&f.json()).is_err());
        assert!(db.load().unwrap().songs.is_empty());
        assert!(!f.json().with_extension("json.pre-sqlite.bak").exists());
    }
    #[test]
    fn malformed_json_is_not_replaced_and_can_be_repaired_before_retry() {
        let f = Fixture::new();
        fs::write(f.json(), b"broken").unwrap();
        let mut db = SongbookStore::open(&f.db()).unwrap();
        assert!(db.migrate_legacy_json(&f.json()).is_err());
        assert_eq!(fs::read(f.json()).unwrap(), b"broken");
        assert!(db.load().unwrap().songs.is_empty());
        fs::write(f.json(), document()).unwrap();
        assert!(db.migrate_legacy_json(&f.json()).unwrap());
    }
    #[test]
    fn different_backup_or_existing_database_is_never_overwritten() {
        let f = Fixture::new();
        fs::write(f.json(), document()).unwrap();
        let backup = f.json().with_extension("json.pre-sqlite.bak");
        fs::write(&backup, b"other backup").unwrap();
        let mut db = SongbookStore::open(&f.db()).unwrap();
        assert!(db.migrate_legacy_json(&f.json()).is_err());
        assert_eq!(fs::read(backup).unwrap(), b"other backup");
        db.update(|library| library.import("{title: Existing}\n[C]Existing", "existing.cho"))
            .unwrap();
        assert!(db.migrate_legacy_json(&f.json()).is_err());
        assert_eq!(db.load().unwrap().songs[0].title, "Existing");
    }
    #[test]
    fn backup_can_restore_the_pre_migration_library_and_corrupt_sqlite_is_not_reset() {
        let f = Fixture::new();
        fs::write(f.json(), document()).unwrap();
        let mut db = SongbookStore::open(&f.db()).unwrap();
        db.migrate_legacy_json(&f.json()).unwrap();
        let expected = serde_json::to_value(db.load().unwrap()).unwrap();
        let recovery = Fixture::new();
        fs::copy(
            f.json().with_extension("json.pre-sqlite.bak"),
            recovery.json(),
        )
        .unwrap();
        let mut restored = SongbookStore::open(&recovery.db()).unwrap();
        restored.migrate_legacy_json(&recovery.json()).unwrap();
        assert_eq!(
            serde_json::to_value(restored.load().unwrap()).unwrap(),
            expected
        );
        drop(restored);
        let damaged = recovery.0.join("corrupt.sqlite3");
        fs::write(&damaged, b"corrupt database sentinel").unwrap();
        assert!(SongbookStore::open(&damaged).is_err());
        assert_eq!(fs::read(damaged).unwrap(), b"corrupt database sentinel");
    }
}
