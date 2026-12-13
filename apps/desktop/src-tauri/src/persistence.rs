//! Music commits in SQLite; the existing JSON path holds production state only.
use lumenstage_core::{AppSnapshot, Song};
use proyecta_songbook_store::SongbookStore;
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use uuid::Uuid;

pub(super) struct DesktopPersistence {
    music: SongbookStore,
    data_file: PathBuf,
    last_music: Vec<Song>,
    publication: Option<serde_json::Value>,
}

impl DesktopPersistence {
    pub(super) fn pinned_publication(&self) -> Option<serde_json::Value> {
        self.publication.clone()
    }
    pub(super) fn clear_publication(&mut self) {
        self.publication = None;
    }
    pub(super) fn open(data_file: &Path) -> Result<(Self, AppSnapshot), String> {
        let publication = fs::read(data_file)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
            .and_then(|value| value.get("sharedPublication").cloned());
        let mut snapshot = match fs::read(data_file) {
            Ok(bytes) => serde_json::from_slice::<AppSnapshot>(&bytes).map_err(|error| {
                format!("Estado JSON no válido; conserva el archivo y su backup: {error}")
            })?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => AppSnapshot::default(),
            Err(error) => return Err(format!("No se puede leer el estado de producción: {error}")),
        };
        let mut music = SongbookStore::open(&data_file.with_file_name("songbook.sqlite3"))?;
        music.migrate_legacy_json(data_file)?;
        snapshot.songs = music.load()?.songs;
        Ok((
            Self {
                music,
                data_file: data_file.to_owned(),
                last_music: snapshot.songs.clone(),
                publication,
            },
            snapshot,
        ))
    }

    pub(super) fn save(&mut self, snapshot: &AppSnapshot) -> Result<(), String> {
        let mut production = snapshot.clone();
        production.songs.clear();
        if let Some(entry) = production.bible_live.take() {
            if production
                .live
                .as_ref()
                .is_some_and(|cursor| cursor.entry_id == entry.id)
            {
                production.live = None;
            }
        }
        let mut document = serde_json::to_value(&production).map_err(|error| error.to_string())?;
        if let Some(publication) = &self.publication {
            document["sharedPublication"] = publication.clone();
        }
        let bytes = serde_json::to_vec_pretty(&document).map_err(|error| error.to_string())?;
        // A crash cannot truncate the last committed projection file. Preserve failed
        // pending files for explicit recovery; never apply them automatically to live.
        let pending = self
            .data_file
            .with_extension(format!("json.{}.pending", Uuid::new_v4()));
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&pending)
            .map_err(|error| format!("No se pudo preparar el estado de producción: {error}"))?;
        file.write_all(&bytes)
            .and_then(|()| file.sync_all())
            .map_err(|error| {
                format!(
                    "Estado pendiente conservado en {}: {error}",
                    pending.display()
                )
            })?;
        drop(file);
        if self.last_music != snapshot.songs {
            self.music
                .update(|library| {
                    // A projection-only save must not overwrite edits from another
                    // connection; a stale musical edit fails instead of losing them.
                    if library.songs != self.last_music {
                        return Err("La biblioteca cambió en otra conexión; reabre antes de editar. Los cambios guardados no se sobrescribieron.".into());
                    }
                    let removed: Vec<_> = library
                        .songs
                        .iter()
                        .filter(|song| !snapshot.songs.iter().any(|current| current.id == song.id))
                        .map(|song| song.id)
                        .collect();
                    for id in removed {
                        library.delete_song(id)?;
                    }
                    library.songs = snapshot.songs.clone();
                    Ok(())
                })
                .map_err(|error| {
                    format!(
                        "{error}; estado pendiente conservado en {}",
                        pending.display()
                    )
                })?;
            self.last_music = snapshot.songs.clone();
        }
        // The two states intentionally have independent commits: a musical edit
        // cannot replace an active service. Retry is safe if the final rename fails.
        fs::rename(&pending, &self.data_file).map_err(|error| {
            format!(
                "No se pudo confirmar producción; música guardada, pendiente en {}: {error}",
                pending.display()
            )
        })?;
        Ok(())
    }

    pub(super) fn save_publication(
        &mut self,
        snapshot: &AppSnapshot,
        publication: serde_json::Value,
    ) -> Result<(), String> {
        let previous = self.publication.replace(publication);
        if let Err(error) = self.save(snapshot) {
            self.publication = previous;
            return Err(error);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use lumenstage_core::rehearsal::parse_chordpro;

    #[test]
    fn music_changes_survive_restart_without_changing_live_preview_or_private_service_data() {
        let root = std::env::temp_dir().join(format!("proyecta-persistence-{}", Uuid::new_v4()));
        fs::create_dir(&root).unwrap();
        let path = root.join("library.json");
        let song = parse_chordpro("{title: Original}\n{key: C}\n[C]Letra", "original.cho").unwrap();
        let mut snapshot = AppSnapshot {
            songs: vec![song],
            ..AppSnapshot::default()
        };
        let entry = snapshot.add_song(snapshot.songs[0].id).unwrap();
        snapshot.service[0].notes = "PRIVATE_STAGE_SENTINEL".into();
        snapshot.select_preview(entry, 0).unwrap();
        snapshot.go_live().unwrap();
        snapshot.set_blank_mode(true);
        let original = serde_json::to_vec(&snapshot).unwrap();
        fs::write(&path, &original).unwrap();
        let (mut disk, mut loaded) = DesktopPersistence::open(&path).unwrap();
        let stable = serde_json::to_value(&loaded).unwrap();
        loaded.songs[0].title = "Edición musical".into();
        loaded.songs[0].key = "D".into();
        disk.save(&loaded).unwrap();
        let production: serde_json::Value =
            serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(production["songs"], serde_json::json!([]));
        let mut expected = stable;
        expected["songs"] = serde_json::json!([]);
        assert_eq!(production, expected);
        assert!(!serde_json::to_string(&disk.music.load().unwrap())
            .unwrap()
            .contains("PRIVATE_STAGE_SENTINEL"));
        assert_eq!(
            fs::read(path.with_extension("json.pre-sqlite.bak")).unwrap(),
            original
        );
        drop(disk);
        let (mut reopened, restored) = DesktopPersistence::open(&path).unwrap();
        assert_eq!(restored.songs[0].title, "Edición musical");
        assert_eq!(restored.service[0].title, "Original");
        reopened.save(&restored).unwrap();
        drop(reopened);
        // Malformed production must not silently reset an otherwise valid music DB.
        fs::write(&path, b"corrupt production").unwrap();
        assert!(DesktopPersistence::open(&path).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"corrupt production");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn failed_production_commit_keeps_a_recoverable_pending_file_and_can_be_retried() {
        let root = std::env::temp_dir().join(format!("proyecta-persistence-{}", Uuid::new_v4()));
        fs::create_dir(&root).unwrap();
        let path = root.join("library.json");
        let (mut disk, mut snapshot) = DesktopPersistence::open(&path).unwrap();
        snapshot
            .songs
            .push(parse_chordpro("{title: Saved music}\n[C]Text", "new.cho").unwrap());
        // A directory cannot be replaced by an atomic file rename on Windows/Linux.
        fs::create_dir(&path).unwrap();
        let error = disk.save(&snapshot).unwrap_err();
        assert!(error.contains("pendiente"));
        assert_eq!(disk.music.load().unwrap().songs.len(), 1);
        let pending: Vec<_> = fs::read_dir(&root)
            .unwrap()
            .filter_map(Result::ok)
            .map(|entry| entry.path())
            .filter(|p| p.extension().is_some_and(|ext| ext == "pending"))
            .collect();
        assert_eq!(pending.len(), 1);
        serde_json::from_slice::<AppSnapshot>(&fs::read(&pending[0]).unwrap()).unwrap();
        fs::remove_dir(&path).unwrap();
        disk.save(&snapshot).unwrap();
        assert!(pending[0].is_file());
        drop(disk);
        let (reopened, restored) = DesktopPersistence::open(&path).unwrap();
        assert_eq!(restored.songs.len(), 1);
        drop(reopened);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn another_connection_cannot_be_overwritten_by_navigation_or_a_stale_music_edit() {
        let root = std::env::temp_dir().join(format!("proyecta-persistence-{}", Uuid::new_v4()));
        fs::create_dir(&root).unwrap();
        let path = root.join("library.json");
        let (mut first, mut a) = DesktopPersistence::open(&path).unwrap();
        let (mut second, mut b) = DesktopPersistence::open(&path).unwrap();
        a.songs
            .push(parse_chordpro("{title: First}\n[C]Saved", "first.cho").unwrap());
        first.save(&a).unwrap();
        b.service_name = "Local production".into();
        second.save(&b).unwrap();
        assert_eq!(second.music.load().unwrap().songs[0].title, "First");
        assert!(b.songs.is_empty()); // No implicit library/live refresh.
        b.songs
            .push(parse_chordpro("{title: Stale}\n[D]Draft", "stale.cho").unwrap());
        assert!(second.save(&b).is_err());
        assert_eq!(second.music.load().unwrap().songs[0].title, "First");
        drop(first);
        drop(second);
        fs::remove_dir_all(root).unwrap();
    }
}

#[cfg(test)]
mod publication_persistence_tests {
    use super::*;
    #[test]
    fn publication_provenance_and_stable_production_survive_save_restart_and_other_connections() {
        let root = std::env::temp_dir().join(format!("desktop-shared-{}", Uuid::new_v4()));
        fs::create_dir(&root).unwrap();
        let path = root.join("library.json");
        let (mut disk, mut state) = DesktopPersistence::open(&path).unwrap();
        let id = state
            .add_custom_text("Servicio fijado".into(), "Texto estable".into())
            .unwrap();
        state.select_preview(id, 0).unwrap();
        state.go_live().unwrap();
        state.set_blank_mode(true);
        let publication = serde_json::json!({"setlistId":Uuid::new_v4(),"revision":2,"entries":[]});
        disk.save_publication(&state, publication.clone()).unwrap();
        let (mut other, mut separate) = DesktopPersistence::open(&path).unwrap();
        separate.songs.push(
            lumenstage_core::rehearsal::parse_chordpro("{title: Remota}\n[C]Nueva", "new.cho")
                .unwrap(),
        );
        other.save(&separate).unwrap();
        disk.save(&state).unwrap();
        let (reopened, loaded) = DesktopPersistence::open(&path).unwrap();
        assert_eq!(reopened.pinned_publication(), Some(publication));
        assert_eq!(
            serde_json::to_value(&loaded.service).unwrap(),
            serde_json::to_value(&state.service).unwrap()
        );
        assert_eq!(
            serde_json::to_value(&loaded.live).unwrap(),
            serde_json::to_value(&state.live).unwrap()
        );
        assert_eq!(
            serde_json::to_value(&loaded.preview).unwrap(),
            serde_json::to_value(&state.preview).unwrap()
        );
        assert_eq!(loaded.blank_mode, state.blank_mode);
        drop(reopened);
        drop(other);
        drop(disk);
        fs::remove_dir_all(root).unwrap();
    }
}
