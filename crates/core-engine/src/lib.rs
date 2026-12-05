use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub type EntityId = Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ItemKind {
    Song,
    CustomText,
    Image,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Slide {
    pub id: EntityId,
    pub body: String,
    pub image_path: Option<String>,
}

impl Slide {
    pub fn text(body: impl Into<String>) -> Self {
        Self { id: Uuid::new_v4(), body: body.into(), image_path: None }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Song {
    pub id: EntityId,
    pub title: String,
    pub author: String,
    pub slides: Vec<Slide>,
    pub chords: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceEntry {
    pub id: EntityId,
    pub source_id: Option<EntityId>,
    pub kind: ItemKind,
    pub title: String,
    pub slides: Vec<Slide>,
    pub chords: String,
    pub notes: String,
    pub background_image: Option<String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BlankMode {
    #[default]
    None,
    Black,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AlertDestination {
    Projector,
    Stage,
    Both,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlertMessage {
    pub id: EntityId,
    pub text: String,
    pub destination: AlertDestination,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Cursor {
    pub entry_id: EntityId,
    pub slide_index: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AppSnapshot {
    pub version: u64,
    pub songs: Vec<Song>,
    pub service: Vec<ServiceEntry>,
    pub preview: Option<Cursor>,
    pub live: Option<Cursor>,
    pub blank_mode: BlankMode,
    pub alert: Option<AlertMessage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SongDraft {
    pub id: Option<EntityId>,
    pub title: String,
    pub author: String,
    pub slides: Vec<Slide>,
    pub chords: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceFile {
    pub format_version: u32,
    pub service: Vec<ServiceEntry>,
}

/// Splits lyrics on one or more blank lines while preserving line breaks
/// inside each slide. This is the canonical parser used by the desktop UI.
pub fn split_lyrics(text: &str) -> Vec<Slide> {
    let mut slides = Vec::new();
    let mut paragraph = Vec::new();

    for line in text.lines() {
        if line.trim().is_empty() {
            if !paragraph.is_empty() {
                slides.push(Slide::text(paragraph.join("\n")));
                paragraph.clear();
            }
        } else {
            paragraph.push(line.trim_end().to_owned());
        }
    }
    if !paragraph.is_empty() {
        slides.push(Slide::text(paragraph.join("\n")));
    }
    slides
}

impl AppSnapshot {
    pub fn upsert_song(&mut self, draft: SongDraft) -> Result<EntityId, String> {
        let title = draft.title.trim();
        if title.is_empty() {
            return Err("El título de la canción es obligatorio".into());
        }
        if draft.slides.iter().all(|slide| slide.body.trim().is_empty()) {
            return Err("La canción debe tener al menos una diapositiva con texto".into());
        }

        let id = draft.id.unwrap_or_else(Uuid::new_v4);
        let song = Song {
            id,
            title: title.to_owned(),
            author: draft.author.trim().to_owned(),
            slides: draft.slides,
            chords: draft.chords,
        };
        if let Some(existing) = self.songs.iter_mut().find(|item| item.id == id) {
            *existing = song;
        } else {
            self.songs.push(song);
        }
        self.bump_version();
        Ok(id)
    }

    pub fn add_song(&mut self, song_id: EntityId) -> Result<EntityId, String> {
        let song = self.songs.iter().find(|song| song.id == song_id)
            .ok_or_else(|| "No se encontró la canción".to_owned())?;
        let entry = ServiceEntry {
            id: Uuid::new_v4(),
            source_id: Some(song.id),
            kind: ItemKind::Song,
            title: song.title.clone(),
            slides: song.slides.clone(),
            chords: song.chords.clone(),
            notes: String::new(),
            background_image: None,
        };
        let id = entry.id;
        self.service.push(entry);
        self.preview = Some(Cursor { entry_id: id, slide_index: 0 });
        self.bump_version();
        Ok(id)
    }

    pub fn add_custom_text(&mut self, title: String, body: String) -> Result<EntityId, String> {
        let title = title.trim().to_owned();
        let body = body.trim().to_owned();
        if title.is_empty() || body.is_empty() {
            return Err("Indica un título y el texto de la diapositiva".into());
        }
        let id = Uuid::new_v4();
        self.service.push(ServiceEntry {
            id,
            source_id: None,
            kind: ItemKind::CustomText,
            title,
            slides: vec![Slide::text(body)],
            chords: String::new(),
            notes: String::new(),
            background_image: None,
        });
        self.preview = Some(Cursor { entry_id: id, slide_index: 0 });
        self.bump_version();
        Ok(id)
    }

    pub fn move_service_entry(&mut self, entry_id: EntityId, delta: isize) -> Result<(), String> {
        let from = self.service.iter().position(|entry| entry.id == entry_id)
            .ok_or_else(|| "No se encontró el elemento del servicio".to_owned())?;
        let to = (from as isize + delta).clamp(0, self.service.len().saturating_sub(1) as isize) as usize;
        if from != to {
            self.service.swap(from, to);
            self.bump_version();
        }
        Ok(())
    }

    pub fn remove_service_entry(&mut self, entry_id: EntityId) {
        self.service.retain(|entry| entry.id != entry_id);
        if self.preview.as_ref().is_some_and(|cursor| cursor.entry_id == entry_id) {
            self.preview = None;
        }
        if self.live.as_ref().is_some_and(|cursor| cursor.entry_id == entry_id) {
            self.live = None;
        }
        self.bump_version();
    }

    pub fn select_preview(&mut self, entry_id: EntityId, slide_index: usize) -> Result<(), String> {
        let entry = self.service.iter().find(|entry| entry.id == entry_id)
            .ok_or_else(|| "No se encontró el elemento del servicio".to_owned())?;
        if slide_index >= entry.slides.len() {
            return Err("El número de diapositiva no es válido".into());
        }
        self.preview = Some(Cursor { entry_id, slide_index });
        self.bump_version();
        Ok(())
    }

    pub fn go_live(&mut self) -> Result<(), String> {
        self.live = self.preview.clone();
        if self.live.is_none() {
            return Err("Selecciona una diapositiva en la vista previa".into());
        }
        self.blank_mode = BlankMode::None;
        self.bump_version();
        Ok(())
    }

    pub fn set_blank_mode(&mut self, blank: bool) {
        let next_mode = if blank { BlankMode::Black } else { BlankMode::None };
        if self.blank_mode != next_mode {
            self.blank_mode = next_mode;
            self.bump_version();
        }
    }

    pub fn step_live(&mut self, delta: isize) {
        let Some(mut cursor) = self.live.clone() else {
            let selected = self.preview.as_ref().filter(|preview| {
                self.service.iter().any(|entry| entry.id == preview.entry_id && preview.slide_index < entry.slides.len())
            }).cloned();
            let initial = selected.or_else(|| self.service.iter().find(|entry| !entry.slides.is_empty()).map(|entry| Cursor {
                entry_id: entry.id,
                slide_index: if delta < 0 { entry.slides.len() - 1 } else { 0 },
            }));
            let Some(cursor) = initial else { return; };
            self.live = Some(cursor);
            self.blank_mode = BlankMode::None;
            self.bump_version();
            return;
        };
        let Some(entry_index) = self.service.iter().position(|entry| entry.id == cursor.entry_id) else {
            self.live = None;
            return;
        };
        let entry = &self.service[entry_index];
        let next_slide = cursor.slide_index as isize + delta;
        if next_slide >= 0 && next_slide < entry.slides.len() as isize {
            cursor.slide_index = next_slide as usize;
        } else {
            let next_entry = entry_index as isize + delta.signum();
            if next_entry < 0 || next_entry >= self.service.len() as isize {
                return;
            }
            let entry = &self.service[next_entry as usize];
            cursor.entry_id = entry.id;
            cursor.slide_index = if delta < 0 { entry.slides.len().saturating_sub(1) } else { 0 };
        }
        self.live = Some(cursor);
        self.bump_version();
    }

    pub fn live_entry(&self) -> Option<&ServiceEntry> {
        let cursor = self.live.as_ref()?;
        self.service.iter().find(|entry| entry.id == cursor.entry_id)
    }

    fn bump_version(&mut self) { self.version = self.version.saturating_add(1); }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn save_song(snapshot: &mut AppSnapshot, title: &str, lyrics: &str) -> EntityId {
        snapshot.upsert_song(SongDraft {
            id: None,
            title: title.to_owned(),
            author: "Prueba".to_owned(),
            slides: split_lyrics(lyrics),
            chords: String::new(),
        }).expect("song should be valid")
    }

    fn add_song(snapshot: &mut AppSnapshot, song_id: EntityId) -> EntityId {
        snapshot.add_song(song_id).expect("song should be addable")
    }

    #[test]
    fn blank_paragraphs_split_lyrics_and_ignore_empty_edges() {
        let slides = split_lyrics("\nVerso 1\nsegunda línea\n\n\nEstribillo\n\n");

        assert_eq!(slides.len(), 2);
        assert_eq!(slides[0].body, "Verso 1\nsegunda línea");
        assert_eq!(slides[1].body, "Estribillo");
    }

    #[test]
    fn same_song_can_be_added_twice_as_distinct_service_entries() {
        let mut snapshot = AppSnapshot::default();
        let song_id = save_song(&mut snapshot, "Canción de prueba", "Verso\n\nEstribillo");

        let first = add_song(&mut snapshot, song_id);
        let second = add_song(&mut snapshot, song_id);

        assert_eq!(snapshot.service.len(), 2);
        assert_ne!(first, second);
        assert_eq!(snapshot.service[0].source_id, Some(song_id));
        assert_eq!(snapshot.service[1].source_id, Some(song_id));
    }

    #[test]
    fn preview_does_not_change_live_until_go_live() {
        let mut snapshot = AppSnapshot::default();
        let song_id = save_song(&mut snapshot, "Canción", "Primera\n\nSegunda");
        let entry_id = add_song(&mut snapshot, song_id);

        snapshot.select_preview(entry_id, 1).expect("slide should exist");
        assert!(snapshot.live.is_none());

        snapshot.go_live().expect("preview should go live");
        let live = snapshot.live.as_ref().expect("live cursor should exist");
        assert_eq!(live.entry_id, entry_id);
        assert_eq!(live.slide_index, 1);
    }

    #[test]
    fn live_navigation_crosses_entries_and_stops_at_service_edges() {
        let mut snapshot = AppSnapshot::default();
        let first_song = save_song(&mut snapshot, "Primera", "A1\n\nA2");
        let second_song = save_song(&mut snapshot, "Segunda", "B1\n\nB2");
        let first_entry = add_song(&mut snapshot, first_song);
        let second_entry = add_song(&mut snapshot, second_song);
        snapshot.select_preview(first_entry, 0).expect("first slide should exist");
        snapshot.go_live().expect("preview should go live");

        snapshot.step_live(1);
        assert_eq!(snapshot.live.as_ref().map(|cursor| cursor.slide_index), Some(1));
        snapshot.step_live(1);
        assert_eq!(snapshot.live.as_ref().map(|cursor| cursor.entry_id), Some(second_entry));
        assert_eq!(snapshot.live.as_ref().map(|cursor| cursor.slide_index), Some(0));
        snapshot.step_live(-1);
        assert_eq!(snapshot.live.as_ref().map(|cursor| cursor.entry_id), Some(first_entry));
        assert_eq!(snapshot.live.as_ref().map(|cursor| cursor.slide_index), Some(1));
        snapshot.step_live(-1);
        snapshot.step_live(-1);
        assert_eq!(snapshot.live.as_ref().map(|cursor| cursor.entry_id), Some(first_entry));
        assert_eq!(snapshot.live.as_ref().map(|cursor| cursor.slide_index), Some(0));
    }

    #[test]
    fn black_screen_preserves_live_position_and_can_be_restored() {
        let mut snapshot = AppSnapshot::default();
        let song_id = save_song(&mut snapshot, "Canción", "Primera\n\nSegunda");
        let entry_id = add_song(&mut snapshot, song_id);
        snapshot.select_preview(entry_id, 1).expect("slide should exist");
        snapshot.go_live().expect("preview should go live");
        let version_before_blank = snapshot.version;

        snapshot.set_blank_mode(true);
        assert_eq!(snapshot.blank_mode, BlankMode::Black);
        assert_eq!(snapshot.live.as_ref().map(|cursor| cursor.slide_index), Some(1));
        assert!(snapshot.version > version_before_blank);

        snapshot.set_blank_mode(false);
        assert_eq!(snapshot.blank_mode, BlankMode::None);
        assert_eq!(snapshot.live.as_ref().map(|cursor| cursor.slide_index), Some(1));
    }

    #[test]
    fn saved_service_round_trips_with_private_notes() {
        let mut snapshot = AppSnapshot::default();
        let song_id = save_song(&mut snapshot, "Canción", "Verso\n\nCoro");
        let entry_id = add_song(&mut snapshot, song_id);
        snapshot.service[0].notes = "Indicación privada".to_owned();
        let expected_title = snapshot.service[0].title.clone();
        let file = ServiceFile { format_version: 1, service: snapshot.service };

        let json = serde_json::to_string(&file).expect("service should serialize");
        let restored: ServiceFile = serde_json::from_str(&json).expect("service should deserialize");

        assert_eq!(restored.format_version, 1);
        assert_eq!(restored.service.len(), 1);
        assert_eq!(restored.service[0].id, entry_id);
        assert_eq!(restored.service[0].title, expected_title);
        assert_eq!(restored.service[0].notes, "Indicación privada");
    }
}
