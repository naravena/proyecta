//! Transactional on-device storage. A failed edit never changes the saved library.
pub mod cloud;
use lumenstage_core::rehearsal::RehearsalLibrary;
use rusqlite::{Connection, OptionalExtension};
use std::path::Path;

pub struct SongbookStore {
    connection: Connection,
}

impl SongbookStore {
    pub fn open(path: &Path) -> Result<Self, String> {
        let connection = Connection::open(path).map_err(|error| error.to_string())?;
        let version: u32 = connection
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|error| error.to_string())?;
        if version > 2 {
            return Err(
                "Esta biblioteca necesita una versión más reciente de Proyecta Ensayo".into(),
            );
        }
        connection.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
            CREATE TABLE IF NOT EXISTS rehearsal_state (id INTEGER PRIMARY KEY CHECK(id=1), document TEXT NOT NULL);
            PRAGMA user_version=2;").map_err(|error| error.to_string())?;
        connection
            .execute_batch(cloud::SCHEMA)
            .map_err(|error| error.to_string())?;
        let store = Self { connection };
        store.load()?; // Do not conceal a malformed library by replacing it with an empty one.
        Ok(store)
    }

    pub fn load(&self) -> Result<RehearsalLibrary, String> {
        let data: Option<String> = self
            .connection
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
        let data: Option<String> = transaction
            .query_row(
                "SELECT document FROM rehearsal_state WHERE id=1",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|error| error.to_string())?;
        let mut library = match data {
            Some(data) => serde_json::from_str(&data)
                .map_err(|error| format!("No se puede leer el cancionero guardado: {error}"))?,
            None => RehearsalLibrary::default(),
        };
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
}
