pub mod backup;
pub mod bible;
pub mod catalog;
pub mod direction;
pub mod history;
pub mod publication;
pub mod rehearsal;

use serde::{Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

pub type EntityId = Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ItemKind {
    Song,
    CustomText,
    Image,
    Bible,
    Audio,
    Video,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Slide {
    pub id: EntityId,
    pub body: String,
    pub image_path: Option<String>,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub chords_body: String,
}

impl Slide {
    pub fn text(body: impl Into<String>) -> Self {
        Self {
            id: Uuid::new_v4(),
            body: body.into(),
            image_path: None,
            label: String::new(),
            chords_body: String::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Song {
    pub id: EntityId,
    pub title: String,
    pub author: String,
    pub slides: Vec<Slide>,
    pub chords: String,
    #[serde(default)]
    pub artist: String,
    #[serde(default)]
    pub key: String,
    #[serde(default)]
    pub bpm: Option<f64>,
    #[serde(default)]
    pub time_signature: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub source_id: Option<String>,
    #[serde(default)]
    pub source_format: Option<String>,
    #[serde(default)]
    pub source_metadata: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BibleModule {
    #[serde(default = "Uuid::new_v4")]
    pub id: EntityId,
    pub name: String,
    pub books: Vec<BibleBook>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BibleBook {
    pub name: String,
    pub chapters: Vec<BibleChapter>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BibleChapter {
    pub number: u16,
    pub verses: Vec<BibleVerse>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BibleVerse {
    pub number: u16,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
#[serde(rename_all = "camelCase")]
pub struct ServiceEntry {
    pub theme: Option<PresentationTheme>,
    pub id: EntityId,
    pub source_id: Option<EntityId>,
    pub kind: ItemKind,
    pub title: String,
    pub slides: Vec<Slide>,
    pub chords: String,
    pub notes: String,
    pub background_image: Option<String>,
    pub media_path: Option<String>,
    pub media_missing: bool,
    #[serde(default)]
    pub artist: String,
    #[serde(default)]
    pub key: String,
    #[serde(default)]
    pub bpm: Option<f64>,
    #[serde(default)]
    pub time_signature: String,
}

impl Default for ServiceEntry {
    fn default() -> Self {
        Self {
            theme: None,
            id: Uuid::new_v4(),
            source_id: None,
            kind: ItemKind::CustomText,
            title: String::new(),
            slides: Vec::new(),
            chords: String::new(),
            notes: String::new(),
            background_image: None,
            media_path: None,
            media_missing: false,
            artist: String::new(),
            key: String::new(),
            bpm: None,
            time_signature: String::new(),
        }
    }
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

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TextAlignment {
    Left,
    #[default]
    Center,
    Right,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
#[serde(rename_all = "camelCase")]
pub struct PresentationTheme {
    pub background_color: String,
    pub text_color: String,
    pub font_family: String,
    pub font_size_px: u16,
    #[serde(default)]
    pub auto_font_size: bool,
    pub alignment: TextAlignment,
    pub vertical_alignment: String,
    pub margin_percent: u8,
    pub bold: bool,
    pub italic: bool,
    pub line_height_percent: u16,
    pub shadow: bool,
}

impl Default for PresentationTheme {
    fn default() -> Self {
        Self {
            background_color: "#050609".into(),
            text_color: "#ffffff".into(),
            font_family: "Segoe UI".into(),
            font_size_px: 64,
            auto_font_size: false,
            alignment: TextAlignment::Center,
            vertical_alignment: "center".into(),
            margin_percent: 5,
            bold: true,
            italic: false,
            line_height_percent: 130,
            shadow: true,
        }
    }
}

impl PresentationTheme {
    pub fn validate(&self) -> Result<(), String> {
        let is_hex_color = |value: &str| {
            value.len() == 7
                && value.starts_with('#')
                && value[1..].bytes().all(|byte| byte.is_ascii_hexdigit())
        };
        if !is_hex_color(&self.background_color) || !is_hex_color(&self.text_color) {
            return Err("Los colores del tema deben tener formato #RRGGBB".into());
        }
        if self.font_family.trim().is_empty()
            || self.font_family.chars().count() > 120
            || self.font_family.chars().any(char::is_control)
        {
            return Err("El nombre de la fuente no es válido".into());
        }
        if !(24..=120).contains(&self.font_size_px) {
            return Err("El tamaño del texto debe estar entre 24 y 120 px".into());
        }
        if self.margin_percent > 20
            || !(100..=200).contains(&self.line_height_percent)
            || !["top", "center", "bottom"].contains(&self.vertical_alignment.as_str())
        {
            return Err("Margen, interlineado o alineación vertical no válidos".into());
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct StageSettings {
    pub theme: PresentationTheme,
    pub show_chords: bool,
    pub show_next: bool,
    pub show_notes: bool,
}

impl Default for StageSettings {
    fn default() -> Self {
        Self {
            theme: PresentationTheme {
                font_size_px: 44,
                background_color: "#15161b".into(),
                ..Default::default()
            },
            show_chords: true,
            show_next: true,
            show_notes: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlertMessage {
    pub id: EntityId,
    pub text: String,
    pub destination: AlertDestination,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectionRecord {
    pub timestamp_ms: u64,
    pub song_id: EntityId,
    pub title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Cursor {
    pub entry_id: EntityId,
    pub slide_index: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicLyricsHold {
    cursor: Cursor,
    slide_id: EntityId,
    label: String,
    body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
#[serde(rename_all = "camelCase")]
pub struct AppSnapshot {
    pub theme_presets: std::collections::BTreeMap<String, PresentationTheme>,
    pub stage_settings: StageSettings,
    pub version: u64,
    pub songs: Vec<Song>,
    pub service: Vec<ServiceEntry>,
    pub service_name: String,
    pub service_date: String,
    pub theme: PresentationTheme,
    pub projection_history: Vec<ProjectionRecord>,
    pub bible_modules: Vec<BibleModule>,
    pub preview: Option<Cursor>,
    pub live: Option<Cursor>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub public_lyrics_hold: Option<PublicLyricsHold>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_navigator: Option<direction::Navigator>,
    #[serde(skip_deserializing, skip_serializing_if = "Option::is_none")]
    pub bible_live: Option<ServiceEntry>,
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
    #[serde(default)]
    pub artist: String,
    #[serde(default)]
    pub key: String,
    #[serde(default)]
    pub bpm: Option<f64>,
    #[serde(default)]
    pub time_signature: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub source_id: Option<String>,
    #[serde(default)]
    pub source_format: Option<String>,
    #[serde(default)]
    pub source_metadata: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SongbookImportSummary {
    pub imported: usize,
    pub skipped: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
#[serde(rename_all = "camelCase")]
pub struct ServiceFile {
    pub format_version: u32,
    pub service_name: String,
    pub service_date: String,
    pub service: Vec<ServiceEntry>,
}

impl Default for ServiceFile {
    fn default() -> Self {
        Self {
            format_version: 1,
            service_name: String::new(),
            service_date: String::new(),
            service: Vec::new(),
        }
    }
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

/// Parses the JSON songbook export and converts it into Proyecta's song model.
/// Source-specific, non-empty metadata is kept separately for future use.
pub fn parse_songbook_json(bytes: &[u8]) -> Result<Vec<Song>, String> {
    let document: serde_json::Value = serde_json::from_slice(bytes)
        .map_err(|error| format!("El archivo no es un JSON válido: {error}"))?;
    let records = document
        .as_array()
        .or_else(|| document.get("songs").and_then(serde_json::Value::as_array))
        .ok_or_else(|| "El JSON debe contener una lista de canciones".to_owned())?;
    if records.is_empty() {
        return Err("El cancionero no contiene canciones".into());
    }

    let mut songs = Vec::with_capacity(records.len());
    for (record_index, record) in records.iter().enumerate() {
        let record_number = record_index + 1;
        let title = record
            .get("title")
            .and_then(serde_json::Value::as_str)
            .unwrap_or_default()
            .trim();
        if title.is_empty() {
            return Err(format!("La canción {record_number} no tiene título"));
        }

        let lyrics = record.get("lyrics").and_then(serde_json::Value::as_object);
        let mut slides = Vec::new();
        if let Some(paragraphs) = lyrics
            .and_then(|lyrics| lyrics.get("paragraphs"))
            .and_then(serde_json::Value::as_array)
        {
            let mut ordered: Vec<_> = paragraphs.iter().enumerate().collect();
            ordered.sort_by_key(|(index, paragraph)| {
                paragraph
                    .get("number")
                    .and_then(serde_json::Value::as_u64)
                    .unwrap_or(*index as u64 + 1)
            });
            for (_, paragraph) in ordered {
                let body = paragraph
                    .get("text")
                    .and_then(serde_json::Value::as_str)
                    .unwrap_or_default()
                    .trim_end();
                if body.trim().is_empty() {
                    continue;
                }
                let mut slide = Slide::text(body);
                slide.label = paragraph
                    .get("description")
                    .and_then(serde_json::Value::as_str)
                    .unwrap_or_default()
                    .trim()
                    .to_owned();
                let annotated = paragraph
                    .get("text_with_comment")
                    .and_then(serde_json::Value::as_str)
                    .unwrap_or_default();
                if !annotated.trim().is_empty() && annotated.trim() != body.trim() {
                    slide.chords_body = annotated.trim().to_owned();
                }
                slides.push(slide);
            }
        }
        if slides.is_empty() {
            let full_text = lyrics
                .and_then(|lyrics| lyrics.get("full_text"))
                .and_then(serde_json::Value::as_str)
                .unwrap_or_default();
            slides = split_lyrics(full_text);
        }
        if slides.is_empty() {
            return Err(format!(
                "La canción {record_number} («{title}») no contiene letra"
            ));
        }

        let mut source_metadata = record.clone();
        if let Some(fields) = source_metadata.as_object_mut() {
            for field in [
                "id", "title", "artist", "author", "note", "key", "bpm", "time_sig", "lyrics",
            ] {
                fields.remove(field);
            }
            if let Some(full_text_with_comment) = lyrics
                .and_then(|lyrics| lyrics.get("full_text_with_comment"))
                .and_then(serde_json::Value::as_str)
                .filter(|text| !text.trim().is_empty())
            {
                fields.insert(
                    "fullTextWithComment".into(),
                    serde_json::Value::String(full_text_with_comment.to_owned()),
                );
            }
            fields.retain(|_, value| match value {
                serde_json::Value::Null => false,
                serde_json::Value::String(text) => !text.trim().is_empty(),
                serde_json::Value::Array(items) => !items.is_empty(),
                serde_json::Value::Object(items) => !items.is_empty(),
                _ => true,
            });
        }
        let source_metadata = if source_metadata
            .as_object()
            .is_some_and(|fields| !fields.is_empty())
        {
            Some(source_metadata)
        } else {
            None
        };
        let source_id = record.get("id").and_then(|value| match value {
            serde_json::Value::String(value) => Some(value.clone()),
            serde_json::Value::Number(value) => Some(value.to_string()),
            _ => None,
        });
        let bpm = record
            .get("bpm")
            .and_then(serde_json::Value::as_f64)
            .filter(|value| *value > 0.0);

        songs.push(Song {
            id: Uuid::new_v4(),
            title: title.to_owned(),
            author: record
                .get("author")
                .and_then(serde_json::Value::as_str)
                .unwrap_or_default()
                .trim()
                .to_owned(),
            slides,
            chords: String::new(),
            artist: record
                .get("artist")
                .and_then(serde_json::Value::as_str)
                .unwrap_or_default()
                .trim()
                .to_owned(),
            key: record
                .get("key")
                .and_then(serde_json::Value::as_str)
                .unwrap_or_default()
                .trim()
                .to_owned(),
            bpm,
            time_signature: record
                .get("time_sig")
                .and_then(serde_json::Value::as_str)
                .unwrap_or_default()
                .trim()
                .to_owned(),
            notes: record
                .get("note")
                .and_then(serde_json::Value::as_str)
                .unwrap_or_default()
                .trim()
                .to_owned(),
            source_id,
            source_format: Some("songbook-json".into()),
            source_metadata,
        });
    }
    Ok(songs)
}

/// Merges active church official songs with local songs without mutating local storage.
pub fn merge_official_songs(mut local: Vec<Song>, official: Vec<Song>) -> Vec<Song> {
    for song in official {
        if let Some(existing) = local.iter_mut().find(|item| item.id == song.id) {
            *existing = song;
        } else {
            local.push(song);
        }
    }
    local
}

/// Canonical musical content invariant shared by native editors and sync validation.
pub fn validate_music_content(title: &str, slides: &[Slide]) -> Result<(), String> {
    if title.trim().is_empty() {
        return Err("El título de la canción es obligatorio".into());
    }
    if slides.iter().all(|slide| slide.body.trim().is_empty()) {
        return Err("La canción debe tener al menos una diapositiva con texto".into());
    }
    Ok(())
}

pub(crate) fn upsert_music_song(
    songs: &mut Vec<Song>,
    draft: SongDraft,
) -> Result<EntityId, String> {
    let title = draft.title.trim();
    validate_music_content(title, &draft.slides)?;

    let id = draft.id.unwrap_or_else(Uuid::new_v4);
    let song = Song {
        id,
        title: title.to_owned(),
        author: draft.author.trim().to_owned(),
        slides: draft.slides,
        chords: draft.chords,
        artist: draft.artist.trim().to_owned(),
        key: draft.key.trim().to_owned(),
        bpm: draft.bpm.filter(|value| value.is_finite() && *value > 0.0),
        time_signature: draft.time_signature.trim().to_owned(),
        notes: draft.notes.trim().to_owned(),
        source_id: draft.source_id,
        source_format: draft.source_format,
        source_metadata: draft.source_metadata,
    };
    if let Some(existing) = songs.iter_mut().find(|item| item.id == id) {
        *existing = song;
    } else {
        songs.push(song);
    }
    Ok(id)
}

impl AppSnapshot {
    pub fn import_songbook(&mut self, songs: Vec<Song>) -> SongbookImportSummary {
        let mut summary = SongbookImportSummary {
            imported: 0,
            skipped: 0,
        };
        for song in songs {
            let duplicate_source_id = song.source_id.as_ref().is_some_and(|source_id| {
                self.songs.iter().any(|existing| {
                    existing.source_format == song.source_format
                        && existing.source_id.as_ref() == Some(source_id)
                })
            });
            let normalized_title = song.title.trim().to_lowercase();
            let normalized_artist = song.artist.trim().to_lowercase();
            let duplicate_credit = self.songs.iter().any(|existing| {
                existing.title.trim().to_lowercase() == normalized_title
                    && existing.artist.trim().to_lowercase() == normalized_artist
            });
            if duplicate_source_id || duplicate_credit {
                summary.skipped += 1;
            } else {
                self.songs.push(song);
                summary.imported += 1;
            }
        }
        if summary.imported > 0 {
            self.bump_version();
        }
        summary
    }

    pub fn upsert_song(&mut self, draft: SongDraft) -> Result<EntityId, String> {
        let id = upsert_music_song(&mut self.songs, draft)?;
        self.bump_version();
        Ok(id)
    }

    pub fn add_song(&mut self, song_id: EntityId) -> Result<EntityId, String> {
        let song = self
            .songs
            .iter()
            .find(|song| song.id == song_id)
            .cloned()
            .ok_or_else(|| "No se encontró la canción".to_owned())?;
        Ok(self.add_song_record(&song))
    }

    pub fn add_song_record(&mut self, song: &Song) -> EntityId {
        let entry = ServiceEntry {
            theme: None,
            id: Uuid::new_v4(),
            source_id: Some(song.id),
            kind: ItemKind::Song,
            title: song.title.clone(),
            slides: song.slides.clone(),
            chords: song.chords.clone(),
            notes: song.notes.clone(),
            background_image: None,
            media_path: None,
            media_missing: false,
            artist: song.artist.clone(),
            key: song.key.clone(),
            bpm: song.bpm,
            time_signature: song.time_signature.clone(),
        };
        let id = entry.id;
        self.service.push(entry);
        self.preview = Some(Cursor {
            entry_id: id,
            slide_index: 0,
        });
        self.bump_version();
        id
    }

    pub fn add_custom_text(&mut self, title: String, body: String) -> Result<EntityId, String> {
        let title = title.trim().to_owned();
        let body = body.trim().to_owned();
        if title.is_empty() || body.is_empty() {
            return Err("Indica un título y el texto de la diapositiva".into());
        }
        let id = Uuid::new_v4();
        self.service.push(ServiceEntry {
            theme: None,
            id,
            source_id: None,
            kind: ItemKind::CustomText,
            title,
            slides: vec![Slide::text(body)],
            chords: String::new(),
            notes: String::new(),
            background_image: None,
            media_path: None,
            media_missing: false,
            artist: String::new(),
            key: String::new(),
            bpm: None,
            time_signature: String::new(),
        });
        self.preview = Some(Cursor {
            entry_id: id,
            slide_index: 0,
        });
        self.bump_version();
        Ok(id)
    }

    pub fn add_image_to_service(
        &mut self,
        title: String,
        data_uri: String,
    ) -> Result<EntityId, String> {
        let title = title.trim();
        if title.is_empty() || data_uri.trim().is_empty() {
            return Err("Selecciona una imagen válida".into());
        }
        let id = Uuid::new_v4();
        self.service.push(ServiceEntry {
            theme: None,
            id,
            source_id: None,
            kind: ItemKind::Image,
            title: title.to_owned(),
            slides: vec![Slide {
                id: Uuid::new_v4(),
                body: String::new(),
                image_path: Some(data_uri),
                label: String::new(),
                chords_body: String::new(),
            }],
            chords: String::new(),
            notes: String::new(),
            background_image: None,
            media_path: None,
            media_missing: false,
            artist: String::new(),
            key: String::new(),
            bpm: None,
            time_signature: String::new(),
        });
        self.preview = Some(Cursor {
            entry_id: id,
            slide_index: 0,
        });
        self.bump_version();
        Ok(id)
    }

    pub fn add_media_to_service(
        &mut self,
        title: String,
        media_path: String,
        kind: ItemKind,
    ) -> Result<EntityId, String> {
        if !matches!(kind, ItemKind::Audio | ItemKind::Video)
            || title.trim().is_empty()
            || media_path.trim().is_empty()
        {
            return Err("Selecciona un archivo de audio o vídeo válido".into());
        }
        let id = Uuid::new_v4();
        self.service.push(ServiceEntry {
            theme: None,
            id,
            source_id: None,
            kind,
            title: title.trim().to_owned(),
            slides: vec![Slide::text(title.trim())],
            chords: String::new(),
            notes: String::new(),
            background_image: None,
            media_path: Some(media_path),
            media_missing: false,
            artist: String::new(),
            key: String::new(),
            bpm: None,
            time_signature: String::new(),
        });
        self.preview = Some(Cursor {
            entry_id: id,
            slide_index: 0,
        });
        self.bump_version();
        Ok(id)
    }

    pub fn add_bible_module(&mut self, mut module: BibleModule) -> Result<EntityId, String> {
        module.name = module.name.trim().to_owned();
        if module.name.is_empty() || module.books.is_empty() {
            return Err("El módulo bíblico necesita nombre y libros".into());
        }
        if module.books.iter().any(|book| {
            book.name.trim().is_empty()
                || book.chapters.is_empty()
                || book.chapters.iter().any(|chapter| {
                    chapter.verses.is_empty()
                        || chapter
                            .verses
                            .iter()
                            .any(|verse| verse.text.trim().is_empty())
                })
        }) {
            return Err("El módulo contiene libros, capítulos o versículos vacíos".into());
        }
        let id = module.id;
        if let Some(existing) = self
            .bible_modules
            .iter_mut()
            .find(|existing| existing.id == id)
        {
            *existing = module;
        } else {
            self.bible_modules.push(module);
        }
        self.bump_version();
        Ok(id)
    }

    pub fn add_bible_passage(
        &mut self,
        module_id: EntityId,
        reference: &str,
    ) -> Result<EntityId, String> {
        let module = self
            .bible_modules
            .iter()
            .find(|module| module.id == module_id)
            .ok_or_else(|| "No se encontró el módulo bíblico".to_owned())?;
        let (title, slides) = Self::lookup_bible_passage_slides(module, reference)?;
        self.add_bible_slides(title, slides)
    }

    pub fn edit_service_slide(
        &mut self,
        entry_id: EntityId,
        slide_index: usize,
        label: String,
        body: String,
        update_library_song: bool,
    ) -> Result<(), String> {
        if body.trim().is_empty() {
            return Err("El texto de la diapositiva no puede estar vacío".into());
        }
        let label = label.trim().to_owned();
        let (kind, source_id, target_slide_id) =
            {
                let entry = self
                    .service
                    .iter_mut()
                    .find(|entry| entry.id == entry_id)
                    .ok_or_else(|| "No se encontró el elemento del servicio".to_owned())?;
                let slide = entry
                    .slides
                    .get_mut(slide_index)
                    .ok_or_else(|| "No se encontró la diapositiva".to_owned())?;
                if let Some(cursor) = self.live.as_ref().filter(|cursor| {
                    cursor.entry_id == entry_id && cursor.slide_index == slide_index
                }) {
                    self.public_lyrics_hold
                        .get_or_insert_with(|| PublicLyricsHold {
                            cursor: cursor.clone(),
                            slide_id: slide.id,
                            label: slide.label.clone(),
                            body: slide.body.clone(),
                        });
                }
                slide.label = label.clone();
                slide.body = body.clone();
                (entry.kind, entry.source_id, slide.id)
            };
        if update_library_song && kind == ItemKind::Song {
            if let Some(song_id) = source_id {
                if let Some(song) = self.songs.iter_mut().find(|song| song.id == song_id) {
                    let target_index = song
                        .slides
                        .iter()
                        .position(|slide| slide.id == target_slide_id)
                        .unwrap_or(slide_index);
                    if let Some(song_slide) = song.slides.get_mut(target_index) {
                        song_slide.label = label;
                        song_slide.body = body;
                    }
                }
            }
        }
        self.bump_version();
        Ok(())
    }

    pub fn project_bible(&mut self, title: String, slides: Vec<Slide>) -> Result<(), String> {
        let entry = Self::bible_entry(title, slides)?;
        self.public_lyrics_hold = None;
        self.live = Some(Cursor {
            entry_id: entry.id,
            slide_index: 0,
        });
        self.bible_live = Some(entry);
        self.bump_version();
        Ok(())
    }

    fn bible_entry(title: String, slides: Vec<Slide>) -> Result<ServiceEntry, String> {
        if slides.is_empty() {
            return Err("Selecciona al menos un versículo".into());
        }
        let id = Uuid::new_v4();
        Ok(ServiceEntry {
            theme: None,
            id,
            source_id: None,
            kind: ItemKind::Bible,
            title,
            slides,
            chords: String::new(),
            notes: String::new(),
            background_image: None,
            media_path: None,
            media_missing: false,
            artist: String::new(),
            key: String::new(),
            bpm: None,
            time_signature: String::new(),
        })
    }

    pub fn add_bible_slides(
        &mut self,
        title: String,
        slides: Vec<Slide>,
    ) -> Result<EntityId, String> {
        let entry = Self::bible_entry(title, slides)?;
        let id = entry.id;
        self.service.push(entry);
        self.preview = Some(Cursor {
            entry_id: id,
            slide_index: 0,
        });
        self.bump_version();
        Ok(id)
    }

    pub fn set_entry_background(
        &mut self,
        entry_id: EntityId,
        data_uri: Option<String>,
    ) -> Result<(), String> {
        if data_uri.as_ref().is_some_and(|uri| uri.trim().is_empty()) {
            return Err("El fondo debe apuntar a una imagen válida".into());
        }
        let entry = self
            .service
            .iter_mut()
            .find(|entry| entry.id == entry_id)
            .ok_or_else(|| "No se encontró el elemento del servicio".to_owned())?;
        entry.background_image = data_uri;
        self.bump_version();
        Ok(())
    }

    pub fn set_slide_image(
        &mut self,
        entry_id: EntityId,
        slide_index: usize,
        data_uri: Option<String>,
    ) -> Result<(), String> {
        if data_uri.as_ref().is_some_and(|uri| uri.trim().is_empty()) {
            return Err("El fondo debe apuntar a una imagen válida".into());
        }
        let entry = self
            .service
            .iter_mut()
            .find(|entry| entry.id == entry_id)
            .ok_or_else(|| "No se encontró el elemento del servicio".to_owned())?;
        let slide = entry
            .slides
            .get_mut(slide_index)
            .ok_or_else(|| "No se encontró la diapositiva".to_owned())?;
        slide.image_path = data_uri;
        self.bump_version();
        Ok(())
    }

    pub fn update_service_metadata(&mut self, name: String, date: String) -> Result<(), String> {
        let name = name.trim();
        if name.is_empty() {
            return Err("El servicio necesita un nombre".into());
        }
        self.service_name = name.to_owned();
        self.service_date = date.trim().to_owned();
        self.bump_version();
        Ok(())
    }

    pub fn set_theme(&mut self, theme: PresentationTheme) -> Result<(), String> {
        theme.validate()?;
        self.theme = theme;
        self.bump_version();
        Ok(())
    }

    pub fn apply_theme(
        &mut self,
        theme: PresentationTheme,
        entry_id: Option<EntityId>,
        preset_name: Option<String>,
    ) -> Result<(), String> {
        theme.validate()?;
        let name = preset_name.as_deref().map(str::trim);
        if name.is_some_and(|name| {
            name.is_empty() || name.chars().count() > 80 || name.chars().any(char::is_control)
        }) {
            return Err("El nombre del tema debe tener entre 1 y 80 caracteres".into());
        }
        if let Some(id) = entry_id {
            let entry = self
                .service
                .iter_mut()
                .find(|entry| entry.id == id)
                .ok_or("No se encontró el elemento del servicio")?;
            entry.theme = Some(theme.clone());
        } else {
            self.theme = theme.clone();
        }
        if let Some(name) = name {
            self.theme_presets.insert(name.to_owned(), theme);
        }
        self.bump_version();
        Ok(())
    }

    pub fn set_stage_settings(&mut self, settings: StageSettings) -> Result<(), String> {
        settings.theme.validate()?;
        self.stage_settings = settings;
        self.bump_version();
        Ok(())
    }

    pub fn move_service_entry(&mut self, entry_id: EntityId, delta: isize) -> Result<(), String> {
        let from = self
            .service
            .iter()
            .position(|entry| entry.id == entry_id)
            .ok_or_else(|| "No se encontró el elemento del servicio".to_owned())?;
        let to = (from as isize + delta).clamp(0, self.service.len().saturating_sub(1) as isize)
            as usize;
        if from != to {
            self.service.swap(from, to);
            self.bump_version();
        }
        Ok(())
    }

    pub fn remove_service_entry(&mut self, entry_id: EntityId) {
        self.service.retain(|entry| entry.id != entry_id);
        if self
            .preview
            .as_ref()
            .is_some_and(|cursor| cursor.entry_id == entry_id)
        {
            self.preview = None;
        }
        if self
            .live
            .as_ref()
            .is_some_and(|cursor| cursor.entry_id == entry_id)
        {
            self.live = None;
            self.public_lyrics_hold = None;
        }
        self.bump_version();
    }

    pub fn select_preview(&mut self, entry_id: EntityId, slide_index: usize) -> Result<(), String> {
        let entry = self
            .service
            .iter()
            .find(|entry| entry.id == entry_id)
            .ok_or_else(|| "No se encontró el elemento del servicio".to_owned())?;
        if slide_index >= entry.slides.len() {
            return Err("El número de diapositiva no es válido".into());
        }
        self.preview = Some(Cursor {
            entry_id,
            slide_index,
        });
        self.bump_version();
        Ok(())
    }

    pub fn project_slide(&mut self, entry_id: EntityId, slide_index: usize) -> Result<(), String> {
        self.navigate_live(entry_id, slide_index, true)
    }

    fn navigate_live(
        &mut self,
        entry_id: EntityId,
        slide_index: usize,
        operator: bool,
    ) -> Result<(), String> {
        let entry = self
            .service
            .iter()
            .find(|entry| entry.id == entry_id)
            .ok_or_else(|| "No se encontró el elemento del servicio".to_owned())?;
        if slide_index >= entry.slides.len() {
            return Err("El número de diapositiva no es válido".into());
        }
        let target = Cursor {
            entry_id,
            slide_index,
        };
        let previous_entry = self.live.as_ref().map(|cursor| cursor.entry_id);
        if operator {
            self.preview = Some(target.clone());
            self.blank_mode = BlankMode::None;
        }
        self.live = Some(target);
        self.public_lyrics_hold = None;
        self.last_navigator = Some(if operator {
            direction::Navigator::Operator
        } else {
            direction::Navigator::Director
        });
        self.bible_live = None;
        if previous_entry != Some(entry_id) {
            self.record_song_projection(entry_id);
        }
        self.bump_version();
        Ok(())
    }

    pub fn go_live(&mut self) -> Result<(), String> {
        let target = self.preview.clone();
        if target.is_none() {
            return Err("Selecciona una diapositiva en la vista previa".into());
        }
        let previous_entry = self.live.as_ref().map(|cursor| cursor.entry_id);
        self.live = target;
        self.public_lyrics_hold = None;
        self.last_navigator = Some(direction::Navigator::Operator);
        self.bible_live = None;
        let current_entry = self.live.as_ref().map(|cursor| cursor.entry_id);
        if previous_entry != current_entry {
            if let Some(entry_id) = current_entry {
                self.record_song_projection(entry_id);
            }
        }
        self.blank_mode = BlankMode::None;
        self.bump_version();
        Ok(())
    }

    pub fn set_blank_mode(&mut self, blank: bool) {
        let next_mode = if blank {
            BlankMode::Black
        } else {
            BlankMode::None
        };
        if self.blank_mode != next_mode {
            self.blank_mode = next_mode;
            self.bump_version();
        }
    }

    pub fn step_live(&mut self, delta: isize) {
        let Some(mut cursor) = self.live.clone() else {
            let selected = self
                .preview
                .as_ref()
                .filter(|preview| {
                    self.service.iter().any(|entry| {
                        entry.id == preview.entry_id && preview.slide_index < entry.slides.len()
                    })
                })
                .cloned();
            let initial = selected.or_else(|| {
                self.service
                    .iter()
                    .find(|entry| !entry.slides.is_empty())
                    .map(|entry| Cursor {
                        entry_id: entry.id,
                        slide_index: if delta < 0 { entry.slides.len() - 1 } else { 0 },
                    })
            });
            let Some(cursor) = initial else {
                return;
            };
            self.record_song_projection(cursor.entry_id);
            self.live = Some(cursor);
            self.public_lyrics_hold = None;
            self.last_navigator = Some(direction::Navigator::Operator);
            self.blank_mode = BlankMode::None;
            self.bump_version();
            return;
        };
        if let Some(entry) = self
            .bible_live
            .as_ref()
            .filter(|entry| entry.id == cursor.entry_id)
        {
            if let Some(index) = cursor
                .slide_index
                .checked_add_signed(delta)
                .filter(|index| *index < entry.slides.len())
            {
                cursor.slide_index = index;
                self.live = Some(cursor);
                self.last_navigator = Some(direction::Navigator::Operator);
                self.bump_version();
            }
            return;
        }
        let Some(entry_index) = self
            .service
            .iter()
            .position(|entry| entry.id == cursor.entry_id)
        else {
            self.live = None;
            self.public_lyrics_hold = None;
            return;
        };
        let entry = &self.service[entry_index];
        let previous_entry_id = cursor.entry_id;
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
            cursor.slide_index = if delta < 0 {
                entry.slides.len().saturating_sub(1)
            } else {
                0
            };
        }
        let entered_new_item = cursor.entry_id != previous_entry_id;
        let new_entry_id = cursor.entry_id;
        self.live = Some(cursor);
        if delta != 0 {
            self.public_lyrics_hold = None;
        }
        self.last_navigator = Some(direction::Navigator::Operator);
        if entered_new_item {
            self.record_song_projection(new_entry_id);
        }
        self.bump_version();
    }

    /// Apply the last emitted text to a copy prepared for the public output.
    pub fn keep_emitted_lyrics(&self, entry: &mut ServiceEntry) {
        let Some((hold, cursor)) = self.public_lyrics_hold.as_ref().zip(self.live.as_ref()) else {
            return;
        };
        if entry.id == cursor.entry_id
            && hold.cursor.entry_id == cursor.entry_id
            && hold.cursor.slide_index == cursor.slide_index
        {
            if let Some(slide) = entry
                .slides
                .get_mut(cursor.slide_index)
                .filter(|slide| slide.id == hold.slide_id)
            {
                slide.label.clone_from(&hold.label);
                slide.body.clone_from(&hold.body);
            }
        }
    }

    pub fn live_entry(&self) -> Option<&ServiceEntry> {
        let cursor = self.live.as_ref()?;
        if let Some(entry) = self
            .bible_live
            .as_ref()
            .filter(|entry| entry.id == cursor.entry_id)
        {
            return Some(entry);
        }
        self.service
            .iter()
            .find(|entry| entry.id == cursor.entry_id)
    }

    fn record_song_projection(&mut self, entry_id: EntityId) {
        let Some(entry) = self.service.iter().find(|entry| entry.id == entry_id) else {
            return;
        };
        if entry.kind != ItemKind::Song {
            return;
        }
        let Some(song_id) = entry.source_id else {
            return;
        };
        let timestamp_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis()
            .min(u64::MAX as u128) as u64;
        self.projection_history.push(ProjectionRecord {
            timestamp_ms,
            song_id,
            title: entry.title.clone(),
        });
        const HISTORY_LIMIT: usize = 10_000;
        if self.projection_history.len() > HISTORY_LIMIT {
            let excess = self.projection_history.len() - HISTORY_LIMIT;
            self.projection_history.drain(0..excess);
        }
    }

    pub fn lookup_bible_passage(
        module: &BibleModule,
        reference: &str,
    ) -> Result<(String, String), String> {
        let (title, slides) = Self::lookup_bible_passage_slides(module, reference)?;
        let joined = slides
            .into_iter()
            .map(|slide| slide.body)
            .collect::<Vec<_>>()
            .join("\n\n");
        Ok((title, joined))
    }

    fn lookup_bible_passage_slides(
        module: &BibleModule,
        reference: &str,
    ) -> Result<(String, Vec<Slide>), String> {
        let normalized = reference.trim().to_lowercase();
        let mut matched: Option<(&BibleBook, &str)> = None;
        for book in &module.books {
            let name = book.name.to_lowercase();
            if let Some(rest) = normalized.strip_prefix(&name) {
                if rest.starts_with(' ')
                    && matched.is_none_or(|(current, _)| name.len() > current.name.len())
                {
                    matched = Some((book, rest.trim()));
                }
            }
        }
        let (book, coordinates) =
            matched.ok_or_else(|| "No se reconoce el libro de la referencia".to_owned())?;
        let (chapter_str, verses_str) = coordinates
            .split_once(':')
            .ok_or_else(|| "Usa una referencia como «Juan 3:16» o «Juan 3:16-18»".to_owned())?;
        let chapter_number = chapter_str
            .trim()
            .parse::<u16>()
            .map_err(|_| "El capítulo no es válido".to_owned())?;
        let (start_str, end_str) = verses_str
            .trim()
            .split_once('-')
            .unwrap_or((verses_str.trim(), verses_str.trim()));
        let start = start_str
            .trim()
            .parse::<u16>()
            .map_err(|_| "El versículo no es válido".to_owned())?;
        let end = end_str
            .trim()
            .parse::<u16>()
            .map_err(|_| "El rango de versículos no es válido".to_owned())?;
        if start == 0 || end < start || end - start > 99 {
            return Err("El rango debe ser válido y no superar 100 versículos".into());
        }
        let chapter = book
            .chapters
            .iter()
            .find(|chapter| chapter.number == chapter_number)
            .ok_or_else(|| "El capítulo no existe en este módulo".to_owned())?;
        let mut slides = Vec::new();
        for number in start..=end {
            let verse = chapter
                .verses
                .iter()
                .find(|verse| verse.number == number)
                .ok_or_else(|| format!("El versículo {number} no existe en este módulo"))?;
            let mut slide = Slide::text(format!("{number}. {}", verse.text.trim()));
            slide.label = if module.name.trim().is_empty() {
                format!("{} {chapter_number}:{number}", book.name)
            } else {
                format!(
                    "{} {chapter_number}:{number} · {}",
                    book.name,
                    module.name.trim()
                )
            };
            slides.push(slide);
        }
        let title = format!(
            "{} {}:{}{}",
            book.name,
            chapter_number,
            start,
            if start == end {
                String::new()
            } else {
                format!("-{end}")
            }
        );
        Ok((title, slides))
    }

    fn bump_version(&mut self) {
        self.version = self.version.saturating_add(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn save_song(snapshot: &mut AppSnapshot, title: &str, lyrics: &str) -> EntityId {
        snapshot
            .upsert_song(SongDraft {
                id: None,
                title: title.to_owned(),
                author: "Prueba".to_owned(),
                slides: split_lyrics(lyrics),
                chords: String::new(),
                artist: String::new(),
                key: String::new(),
                bpm: None,
                time_signature: String::new(),
                notes: String::new(),
                source_id: None,
                source_format: None,
                source_metadata: None,
            })
            .expect("song should be valid")
    }

    fn add_song(snapshot: &mut AppSnapshot, song_id: EntityId) -> EntityId {
        snapshot.add_song(song_id).expect("song should be addable")
    }

    #[test]
    fn theme_presets_are_independent_and_invalid_updates_are_atomic() {
        let mut snapshot = AppSnapshot::default();
        let first = snapshot
            .add_custom_text("Uno".into(), "Primera línea".into())
            .unwrap();
        let second = snapshot
            .add_custom_text("Dos".into(), "Segunda línea".into())
            .unwrap();
        let theme = PresentationTheme {
            italic: true,
            margin_percent: 8,
            line_height_percent: 150,
            ..Default::default()
        };
        snapshot
            .apply_theme(theme.clone(), Some(first), Some("Canto".into()))
            .unwrap();
        snapshot
            .apply_theme(snapshot.theme_presets["Canto"].clone(), Some(second), None)
            .unwrap();
        snapshot
            .apply_theme(
                PresentationTheme::default(),
                Some(first),
                Some("Canto".into()),
            )
            .unwrap();
        assert_eq!(snapshot.service[1].theme.as_ref(), Some(&theme));
        assert_eq!(snapshot.theme, PresentationTheme::default());
        let before = serde_json::to_value(&snapshot).unwrap();
        assert!(snapshot
            .apply_theme(theme.clone(), Some(Uuid::new_v4()), Some("Otro".into()))
            .is_err());
        assert!(snapshot
            .apply_theme(theme.clone(), Some(first), Some(" ".into()))
            .is_err());
        let invalid = PresentationTheme {
            margin_percent: 21,
            ..theme.clone()
        };
        assert!(snapshot.apply_theme(invalid, None, None).is_err());
        assert_eq!(serde_json::to_value(&snapshot).unwrap(), before);
        let restored: AppSnapshot = serde_json::from_value(before).unwrap();
        assert_eq!(restored.service[1].theme.as_ref(), Some(&theme));
        assert!(restored.theme_presets.contains_key("Canto"));
        let legacy: PresentationTheme = serde_json::from_str(r##"{"backgroundColor":"#000000","textColor":"#ffffff","fontFamily":"Arial","fontSizePx":64,"alignment":"center"}"##).unwrap();
        assert_eq!(legacy.line_height_percent, 130);
        assert!(legacy.bold);
        assert_eq!(legacy.margin_percent, 5);
    }

    #[test]
    fn stage_settings_validate_without_changing_public_theme() {
        let mut snapshot = AppSnapshot::default();
        assert!(snapshot.stage_settings.show_chords);
        let settings = StageSettings {
            show_chords: false,
            show_notes: false,
            theme: PresentationTheme {
                font_size_px: 38,
                ..Default::default()
            },
            ..Default::default()
        };
        snapshot.set_stage_settings(settings.clone()).unwrap();
        assert_eq!(snapshot.theme, PresentationTheme::default());
        assert!(!snapshot.stage_settings.show_chords);
        let invalid = StageSettings {
            theme: PresentationTheme {
                line_height_percent: 99,
                ..Default::default()
            },
            ..settings
        };
        assert!(snapshot.set_stage_settings(invalid).is_err());
        assert_eq!(snapshot.stage_settings.theme.font_size_px, 38);
        let restored: AppSnapshot =
            serde_json::from_slice(&serde_json::to_vec(&snapshot).unwrap()).unwrap();
        assert!(!restored.stage_settings.show_notes);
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

        snapshot
            .select_preview(entry_id, 1)
            .expect("slide should exist");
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
        snapshot
            .select_preview(first_entry, 0)
            .expect("first slide should exist");
        snapshot.go_live().expect("preview should go live");

        snapshot.step_live(1);
        assert_eq!(
            snapshot.live.as_ref().map(|cursor| cursor.slide_index),
            Some(1)
        );
        snapshot.step_live(1);
        assert_eq!(
            snapshot.live.as_ref().map(|cursor| cursor.entry_id),
            Some(second_entry)
        );
        assert_eq!(
            snapshot.live.as_ref().map(|cursor| cursor.slide_index),
            Some(0)
        );
        snapshot.step_live(-1);
        assert_eq!(
            snapshot.live.as_ref().map(|cursor| cursor.entry_id),
            Some(first_entry)
        );
        assert_eq!(
            snapshot.live.as_ref().map(|cursor| cursor.slide_index),
            Some(1)
        );
        snapshot.step_live(-1);
        snapshot.step_live(-1);
        assert_eq!(
            snapshot.live.as_ref().map(|cursor| cursor.entry_id),
            Some(first_entry)
        );
        assert_eq!(
            snapshot.live.as_ref().map(|cursor| cursor.slide_index),
            Some(0)
        );
    }

    #[test]
    fn black_screen_preserves_live_position_and_can_be_restored() {
        let mut snapshot = AppSnapshot::default();
        let song_id = save_song(&mut snapshot, "Canción", "Primera\n\nSegunda");
        let entry_id = add_song(&mut snapshot, song_id);
        snapshot
            .select_preview(entry_id, 1)
            .expect("slide should exist");
        snapshot.go_live().expect("preview should go live");
        let version_before_blank = snapshot.version;

        snapshot.set_blank_mode(true);
        assert_eq!(snapshot.blank_mode, BlankMode::Black);
        assert_eq!(
            snapshot.live.as_ref().map(|cursor| cursor.slide_index),
            Some(1)
        );
        assert!(snapshot.version > version_before_blank);

        snapshot.set_blank_mode(false);
        assert_eq!(snapshot.blank_mode, BlankMode::None);
        assert_eq!(
            snapshot.live.as_ref().map(|cursor| cursor.slide_index),
            Some(1)
        );
    }

    #[test]
    fn saved_service_round_trips_with_private_notes() {
        let mut snapshot = AppSnapshot {
            service_name: "Reunión principal".into(),
            service_date: "2026-12-06".into(),
            ..AppSnapshot::default()
        };
        let song_id = save_song(&mut snapshot, "Canción", "Verso\n\nCoro");
        let entry_id = add_song(&mut snapshot, song_id);
        snapshot.service[0].notes = "Indicación privada".to_owned();
        let expected_title = snapshot.service[0].title.clone();
        let file = ServiceFile {
            format_version: 3,
            service_name: snapshot.service_name,
            service_date: snapshot.service_date,
            service: snapshot.service,
        };

        let json = serde_json::to_string(&file).expect("service should serialize");
        let restored: ServiceFile =
            serde_json::from_str(&json).expect("service should deserialize");

        assert_eq!(restored.format_version, 3);
        assert_eq!(restored.service_name, "Reunión principal");
        assert_eq!(restored.service_date, "2026-12-06");
        assert_eq!(restored.service.len(), 1);
        assert_eq!(restored.service[0].id, entry_id);
        assert_eq!(restored.service[0].title, expected_title);
        assert_eq!(restored.service[0].notes, "Indicación privada");
    }

    #[test]
    fn old_service_files_without_metadata_still_open() {
        let old_json = r#"{"formatVersion":1,"service":[]}"#;
        let restored: ServiceFile =
            serde_json::from_str(old_json).expect("old service should deserialize");
        assert_eq!(restored.format_version, 1);
        assert!(restored.service_name.is_empty());
        assert!(restored.service_date.is_empty());
    }

    #[test]
    fn presentation_theme_rejects_unsafe_colors_and_sizes() {
        let mut snapshot = AppSnapshot::default();
        let theme = PresentationTheme {
            background_color: "url(javascript:alert(1))".into(),
            ..PresentationTheme::default()
        };
        assert!(snapshot.set_theme(theme).is_err());

        let theme = PresentationTheme {
            font_size_px: 200,
            ..PresentationTheme::default()
        };
        assert!(snapshot.set_theme(theme).is_err());

        let mut legacy = serde_json::to_value(PresentationTheme::default()).unwrap();
        legacy.as_object_mut().unwrap().remove("autoFontSize");
        let mut theme: PresentationTheme = serde_json::from_value(legacy).unwrap();
        assert!(!theme.auto_font_size);
        theme.font_family = "Consolas".into();
        assert!(snapshot.set_theme(theme).is_ok());
    }

    #[test]
    fn history_counts_song_entries_not_individual_slides() {
        let mut snapshot = AppSnapshot::default();
        let first_song = save_song(&mut snapshot, "Primera", "A1\n\nA2");
        let second_song = save_song(&mut snapshot, "Segunda", "B1");
        let first_entry = add_song(&mut snapshot, first_song);
        let _second_entry = add_song(&mut snapshot, second_song);
        snapshot
            .select_preview(first_entry, 0)
            .expect("first slide should exist");
        snapshot.go_live().expect("preview should go live");
        assert_eq!(snapshot.projection_history.len(), 1);

        snapshot.step_live(1);
        assert_eq!(snapshot.projection_history.len(), 1);
        snapshot.step_live(1);
        assert_eq!(snapshot.projection_history.len(), 2);
        assert_eq!(snapshot.projection_history[1].song_id, second_song);
    }

    #[test]
    fn offline_bible_module_adds_verse_range_as_separate_slides() {
        let mut snapshot = AppSnapshot::default();
        let module_id = Uuid::new_v4();
        snapshot
            .add_bible_module(BibleModule {
                id: module_id,
                name: "Modulo de prueba".into(),
                books: vec![BibleBook {
                    name: "Juan".into(),
                    chapters: vec![BibleChapter {
                        number: 3,
                        verses: vec![
                            BibleVerse {
                                number: 16,
                                text: "Texto uno".into(),
                            },
                            BibleVerse {
                                number: 17,
                                text: "Texto dos".into(),
                            },
                        ],
                    }],
                }],
            })
            .expect("module should be accepted");

        let entry_id = snapshot
            .add_bible_passage(module_id, "Juan 3:16-17")
            .expect("verse range should resolve");
        let entry = snapshot
            .service
            .iter()
            .find(|entry| entry.id == entry_id)
            .unwrap();
        assert_eq!(entry.title, "Juan 3:16-17");
        assert_eq!(entry.kind, ItemKind::Bible);
        assert_eq!(entry.slides.len(), 2);
        assert_eq!(entry.slides[1].body, "17. Texto dos");
        assert_eq!(entry.slides[1].label, "Juan 3:17 · Modulo de prueba");
    }

    #[test]
    fn contextual_slide_edit_distinguishes_local_fix_from_official_library_song() {
        let mut snapshot = AppSnapshot::default();
        let song_id = save_song(&mut snapshot, "Canto", "Verso uno\n\nCoro uno");
        let first_entry = add_song(&mut snapshot, song_id);
        let second_entry = add_song(&mut snapshot, song_id);
        snapshot.select_preview(first_entry, 0).unwrap();
        snapshot.go_live().unwrap();

        snapshot
            .edit_service_slide(
                first_entry,
                0,
                "Estrofa".into(),
                "Verso corregido solo aquí".into(),
                false,
            )
            .unwrap();
        assert_eq!(
            snapshot.service[0].slides[0].body,
            "Verso corregido solo aquí"
        );
        assert_eq!(snapshot.service[0].slides[0].label, "Estrofa");
        assert_eq!(snapshot.service[1].slides[0].body, "Verso uno");
        assert_eq!(snapshot.songs[0].slides[0].body, "Verso uno");
        assert_eq!(snapshot.live.as_ref().unwrap().entry_id, first_entry);

        snapshot
            .edit_service_slide(
                second_entry,
                1,
                "Coro".into(),
                "Coro oficial actualizado".into(),
                true,
            )
            .unwrap();
        assert_eq!(
            snapshot.service[1].slides[1].body,
            "Coro oficial actualizado"
        );
        assert_eq!(snapshot.songs[0].slides[1].body, "Coro oficial actualizado");
        assert_eq!(snapshot.songs[0].slides[1].label, "Coro");
        assert_eq!(snapshot.service[0].slides[1].body, "Coro uno");
    }
}
