//! Explicit conversion only: downloading a publication cannot change a snapshot.
use crate::{EntityId, ItemKind, ServiceEntry, ServiceFile, Song};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublishedSetlist {
    pub setlist_id: EntityId,
    pub revision: u64,
    pub name: String,
    pub date: String,
    pub entries: Vec<PublishedEntry>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{rehearsal::parse_chordpro, AppSnapshot};
    use uuid::Uuid;

    fn publication() -> PublishedSetlist {
        let song = parse_chordpro("{title: Fijada}\n{key: C}\n[C]Letra", "song.cho").unwrap();
        PublishedSetlist {
            setlist_id: Uuid::new_v4(),
            revision: 1,
            name: "Servicio".into(),
            date: "".into(),
            entries: (0..2)
                .map(|position| PublishedEntry {
                    id: Uuid::new_v4(),
                    song_id: song.id,
                    revision: 3,
                    proposal_id: None,
                    position,
                    target_key: Some("D".into()),
                    song: song.clone(),
                })
                .collect(),
        }
    }

    #[test]
    fn conversion_pins_music_repeats_and_key_without_touching_live() {
        let mut published = publication();
        published.entries[0].song.notes = "PRIVATE".into();
        published.entries[0]
            .song
            .slides
            .push(crate::Slide::text("Coro fijado"));
        published.entries[1].song = published.entries[0].song.clone();
        published.entries[1].target_key = Some("E".into());
        let mut snapshot = AppSnapshot::default();
        snapshot.songs.push(published.entries[0].song.clone());
        let id = snapshot.add_song(snapshot.songs[0].id).unwrap();
        snapshot.select_preview(id, 0).unwrap();
        snapshot.go_live().unwrap();
        snapshot.set_blank_mode(true);
        let before = serde_json::to_value(&snapshot).unwrap();
        let file = published.service_file().unwrap();
        assert_eq!(file.service.len(), 2);
        assert_ne!(file.service[0].id, file.service[1].id);
        assert_eq!(file.service[0].key, "D");
        assert_eq!(file.service[1].key, "E");
        assert!(file.service[0].slides[0].chords_body.contains("[D]"));
        assert!(file.service[0].notes.is_empty());
        snapshot.songs[0].title = "Nueva biblioteca".into();
        assert_eq!(file.service[0].title, "Fijada");
        snapshot.songs[0] = published.entries[0].song.clone();
        assert_eq!(serde_json::to_value(snapshot).unwrap(), before);
        published.entries.reverse();
        assert_eq!(
            published.service_file().unwrap().service[0].id,
            file.service[0].id
        );
        let mut operator = AppSnapshot {
            service: file.service,
            ..Default::default()
        };
        operator.step_live(1);
        for (index, text, key) in [
            (0, "Letra", "D"),
            (0, "Coro fijado", "D"),
            (1, "Letra", "E"),
            (1, "Coro fijado", "E"),
        ] {
            let entry = operator.live_entry().unwrap();
            let cursor = operator.live.as_ref().unwrap();
            assert_eq!(entry.id, operator.service[index].id);
            assert_eq!(entry.key, key);
            assert_eq!(entry.slides[cursor.slide_index].body, text);
            operator.step_live(1);
        }
    }

    #[test]
    fn rejects_proposals_inconsistent_identity_order_revision_and_mode() {
        let original = publication();
        for case in 0..6 {
            let mut value = original.clone();
            match case {
                0 => value.entries[0].proposal_id = Some(Uuid::new_v4()),
                1 => value.entries[0].song_id = Uuid::new_v4(),
                2 => value.entries[0].position = 1,
                3 => value.entries[0].revision = 0,
                4 => value.entries[0].target_key = Some("Dm".into()),
                _ => value.entries[0].id = value.entries[1].id,
            }
            assert!(value.service_file().is_err(), "case {case}");
        }
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublishedEntry {
    pub id: EntityId,
    pub song_id: EntityId,
    pub revision: u64,
    pub proposal_id: Option<EntityId>,
    pub position: usize,
    pub target_key: Option<String>,
    pub song: Song,
}

impl PublishedSetlist {
    /// Build a detached, repeat-preserving service from embedded immutable music,
    /// never from the current library. Callers must retain this publication beside
    /// the service as its provenance and explicitly choose when to open it.
    pub fn service_file(&self) -> Result<ServiceFile, String> {
        if self.revision == 0 || self.entries.is_empty() || self.entries.len() > 50 {
            return Err("Publicación no válida".into());
        }
        let mut entries: Vec<_> = self.entries.iter().collect();
        entries.sort_by_key(|entry| entry.position);
        let mut seen = HashSet::new();
        let mut service = Vec::with_capacity(entries.len());
        for (position, entry) in entries.into_iter().enumerate() {
            if entry.position != position
                || !seen.insert(entry.id)
                || entry.revision == 0
                || entry.proposal_id.is_some()
                || entry.song_id != entry.song.id
            {
                return Err("Revisión publicada incoherente".into());
            }
            let mut song = entry.song.clone();
            if let Some(target) = &entry.target_key {
                song = crate::rehearsal::song_in_key(&song, target)?;
            }
            service.push(ServiceEntry {
                id: entry.id,
                source_id: Some(song.id),
                kind: ItemKind::Song,
                title: song.title,
                slides: song.slides,
                chords: song.chords,
                // Private library notes are not imported into a shared service.
                notes: String::new(),
                artist: song.artist,
                key: song.key,
                bpm: song.bpm,
                time_signature: song.time_signature,
                ..ServiceEntry::default()
            });
        }
        Ok(ServiceFile {
            service_name: self.name.clone(),
            service_date: self.date.clone(),
            service,
            ..ServiceFile::default()
        })
    }
}
