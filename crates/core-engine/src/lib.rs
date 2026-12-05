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
