use std::{
    fs,
    path::{Path, PathBuf},
    sync::{atomic::AtomicBool, Arc, Mutex},
};

mod backup;
mod bible_store;
mod capture;
#[cfg(windows)]
mod display_identity;
mod displays;
mod lan;
mod media;
mod persistence;
#[cfg(windows)]
mod windows_vault;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use capture::{capture_display, capture_stop};
use displays::{
    change_displays, close_output, display_panel, open_radar, radar_jump, radar_rescue,
};
use lumenstage_core::{
    AlertDestination, AlertMessage, AppSnapshot, BibleModule, EntityId, PresentationTheme,
    ServiceFile, SongDraft, StageSettings,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WindowEvent};
use uuid::Uuid;

struct AppStore {
    snapshot: Mutex<AppSnapshot>,
    persistence: Mutex<persistence::PersistenceState>,
    data_dir: PathBuf,
    assets_dir: PathBuf,
    bible_path: PathBuf,
    reading: Mutex<Option<BibleReading>>,
    media: Mutex<media::Transport>,
    lan_server: Mutex<Option<lan::LanServer>>,
    collaboration: Mutex<proyecta_songbook_store::collaboration::Collaboration>,
    last_shared_songs: Mutex<Vec<lumenstage_core::Song>>,
    backup_cancel: Arc<AtomicBool>,
}

pub(crate) fn mark_missing_media(snapshot: &mut AppSnapshot) {
    for entry in &mut snapshot.service {
        entry.media_missing = entry
            .media_path
            .as_ref()
            .is_some_and(|path| !Path::new(path).is_file());
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CustomTextDraft {
    title: String,
    body: String,
}

#[derive(Debug)]
struct ImageAsset {
    name: String,
    path: String,
}

#[derive(Debug)]
struct MediaAsset {
    name: String,
    path: String,
    kind: lumenstage_core::ItemKind,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SongbookImportResult {
    snapshot: AppSnapshot,
    imported: usize,
    skipped: usize,
}

fn image_mime(extension: &str, bytes: &[u8]) -> Option<&'static str> {
    match extension {
        "png" if bytes.starts_with(b"\x89PNG\r\n\x1a\n") => Some("image/png"),
        "jpg" | "jpeg" if bytes.starts_with(&[0xff, 0xd8, 0xff]) => Some("image/jpeg"),
        "webp" if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" => {
            Some("image/webp")
        }
        "gif" if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") => Some("image/gif"),
        _ => None,
    }
}

fn choose_image_asset(assets_dir: &Path) -> Result<Option<ImageAsset>, String> {
    let Some(path) = rfd::FileDialog::new()
        .add_filter("Imágenes", &["png", "jpg", "jpeg", "webp", "gif"])
        .pick_file()
    else {
        return Ok(None);
    };

    const MAX_IMAGE_BYTES: u64 = 8 * 1024 * 1024;
    let metadata =
        fs::metadata(&path).map_err(|error| format!("No se pudo leer la imagen: {error}"))?;
    if metadata.len() > MAX_IMAGE_BYTES {
        return Err("La imagen supera el límite de 8 MB".into());
    }
    let bytes = fs::read(&path).map_err(|error| format!("No se pudo abrir la imagen: {error}"))?;
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if image_mime(&extension, &bytes).is_none() {
        return Err(
            "El archivo no coincide con un formato de imagen PNG, JPEG, WebP o GIF válido".into(),
        );
    }
    let name = path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("imagen")
        .to_owned();
    fs::create_dir_all(assets_dir).map_err(|error| error.to_string())?;
    let destination = assets_dir.join(format!("{}.{}", Uuid::new_v4(), extension));
    fs::write(&destination, bytes)
        .map_err(|error| format!("No se pudo copiar la imagen: {error}"))?;
    Ok(Some(ImageAsset {
        name,
        path: destination.to_string_lossy().into_owned(),
    }))
}

fn copy_media_asset_from_path(assets_dir: &Path, path: &Path) -> Result<MediaAsset, String> {
    const MAX_MEDIA_BYTES: u64 = 2 * 1024 * 1024 * 1024;
    let metadata = fs::metadata(path).map_err(|error| error.to_string())?;
    if !metadata.is_file() {
        return Err("La ruta no corresponde a un archivo disponible".into());
    }
    if metadata.len() > MAX_MEDIA_BYTES {
        return Err("El archivo de audio o vídeo supera el límite de 2 GB".into());
    }
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let kind = match extension.as_str() {
        "mp3" | "wav" | "ogg" | "m4a" | "flac" => lumenstage_core::ItemKind::Audio,
        "mp4" | "webm" => lumenstage_core::ItemKind::Video,
        _ => return Err("Formato no compatible. Usa MP3, WAV, OGG, M4A, FLAC, MP4 o WebM".into()),
    };
    fs::create_dir_all(assets_dir).map_err(|error| error.to_string())?;
    let destination = assets_dir.join(format!("{}.{}", Uuid::new_v4(), extension));
    fs::copy(path, &destination)
        .map_err(|error| format!("No se pudo copiar el archivo: {error}"))?;
    let name = path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("medio")
        .to_owned();
    Ok(MediaAsset {
        name,
        path: destination.to_string_lossy().into_owned(),
        kind,
    })
}

fn choose_media_asset(assets_dir: &Path) -> Result<Option<MediaAsset>, String> {
    let Some(path) = rfd::FileDialog::new()
        .add_filter(
            "Audio y vídeo",
            &["mp3", "wav", "ogg", "m4a", "flac", "mp4", "webm"],
        )
        .pick_file()
    else {
        return Ok(None);
    };
    copy_media_asset_from_path(assets_dir, &path).map(Some)
}

fn refresh_entry_media_availability(entry: &mut lumenstage_core::ServiceEntry) {
    if matches!(
        entry.kind,
        lumenstage_core::ItemKind::Audio | lumenstage_core::ItemKind::Video
    ) {
        entry.media_missing = entry
            .media_path
            .as_ref()
            .is_none_or(|path| !Path::new(path).is_file());
    }
}

fn data_url_for_asset(value: &str) -> Result<String, String> {
    if value.starts_with("data:image/") {
        return Ok(value.to_owned());
    }
    let path = Path::new(value);
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let bytes = fs::read(path)
        .map_err(|error| format!("No se encuentra una imagen del servicio: {error}"))?;
    if bytes.len() > 8 * 1024 * 1024 {
        return Err("Una imagen del servicio supera el límite de 8 MB".into());
    }
    let mime = image_mime(&extension, &bytes)
        .ok_or_else(|| "El servicio contiene una imagen dañada o no compatible".to_owned())?;
    Ok(format!("data:{mime};base64,{}", BASE64.encode(bytes)))
}

fn make_service_portable(
    service: &[lumenstage_core::ServiceEntry],
) -> Result<Vec<lumenstage_core::ServiceEntry>, String> {
    let mut portable = service.to_vec();
    for entry in &mut portable {
        if let Some(background) = entry.background_image.as_mut() {
            *background = data_url_for_asset(background)?;
        }
        for slide in &mut entry.slides {
            if let Some(image) = slide.image_path.as_mut() {
                *image = data_url_for_asset(image)?;
            }
        }
    }
    Ok(portable)
}

fn materialize_service_assets(
    assets_dir: &Path,
    service: &mut [lumenstage_core::ServiceEntry],
) -> Result<(), String> {
    fs::create_dir_all(assets_dir).map_err(|error| error.to_string())?;
    for entry in service {
        if let Some(background) = entry.background_image.as_mut() {
            *background = materialize_image(assets_dir, background)?;
        }
        for slide in &mut entry.slides {
            if let Some(image) = slide.image_path.as_mut() {
                *image = materialize_image(assets_dir, image)?;
            }
        }
    }
    Ok(())
}

fn materialize_image(assets_dir: &Path, value: &str) -> Result<String, String> {
    let Some((header, encoded)) = value.split_once(',') else {
        if Path::new(value).is_file() {
            return Ok(value.to_owned());
        }
        return Err("El servicio hace referencia a una imagen que no está disponible".into());
    };
    let extension = match header.split(';').next().unwrap_or_default() {
        "data:image/png" => "png",
        "data:image/jpeg" => "jpg",
        "data:image/webp" => "webp",
        "data:image/gif" => "gif",
        _ => return Err("El servicio contiene una imagen incrustada no compatible".into()),
    };
    let bytes = BASE64
        .decode(encoded)
        .map_err(|_| "La imagen incrustada está dañada".to_owned())?;
    if bytes.len() > 8 * 1024 * 1024 {
        return Err("La imagen incrustada supera el límite de 8 MB".into());
    }
    if image_mime(extension, &bytes).is_none() {
        return Err("La imagen incrustada está dañada o no coincide con su formato".into());
    }
    let destination = assets_dir.join(format!("{}.{}", Uuid::new_v4(), extension));
    fs::write(&destination, bytes).map_err(|error| error.to_string())?;
    Ok(destination.to_string_lossy().into_owned())
}

fn choose_bible_module() -> Result<Option<Vec<u8>>, String> {
    let Some(path) = rfd::FileDialog::new()
        .add_filter(
            "Traducción bíblica (OSIS JSON o módulo Proyecta)",
            &["json"],
        )
        .pick_file()
    else {
        return Ok(None);
    };
    const MAX_MODULE_BYTES: u64 = 64 * 1024 * 1024;
    let metadata = fs::metadata(&path).map_err(|error| error.to_string())?;
    if metadata.len() > MAX_MODULE_BYTES {
        return Err("El módulo supera el límite de 64 MB".into());
    }
    let bytes = fs::read(path).map_err(|error| error.to_string())?;
    if bytes.len() as u64 > MAX_MODULE_BYTES {
        return Err("El módulo supera el límite de 64 MB".into());
    }
    Ok(Some(bytes))
}

fn choose_songbook_file() -> Result<Option<Vec<u8>>, String> {
    let Some(path) = rfd::FileDialog::new()
        .add_filter("Cancionero JSON", &["json"])
        .pick_file()
    else {
        return Ok(None);
    };
    const MAX_SONGBOOK_BYTES: u64 = 32 * 1024 * 1024;
    let metadata = fs::metadata(&path).map_err(|error| error.to_string())?;
    if metadata.len() > MAX_SONGBOOK_BYTES {
        return Err("El cancionero supera el límite de 32 MB".into());
    }
    fs::read(path)
        .map(Some)
        .map_err(|error| format!("No se pudo leer el cancionero: {error}"))
}

fn persist_snapshot(store: &AppStore) -> Result<AppSnapshot, String> {
    let snapshot = store
        .snapshot
        .lock()
        .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
    store
        .persistence
        .lock()
        .map_err(|_| "El almacén musical quedó bloqueado".to_owned())?
        .ready_mut()?
        .save(&snapshot)?;
    Ok(snapshot.clone())
}

fn merged_snapshot(store: &AppStore) -> Result<AppSnapshot, String> {
    let mut snapshot = store
        .snapshot
        .lock()
        .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?
        .clone();
    let official = store
        .collaboration
        .lock()
        .map_err(|_| "Almacén bloqueado".to_owned())?
        .official_songs()?;
    snapshot.songs = lumenstage_core::merge_official_songs(snapshot.songs, official);
    Ok(snapshot)
}

fn output_snapshot(snapshot: &AppSnapshot, public: bool) -> AppSnapshot {
    let index = snapshot.live.as_ref().and_then(|cursor| {
        snapshot
            .service
            .iter()
            .position(|entry| entry.id == cursor.entry_id)
    });
    let mut service = Vec::new();
    if let Some(index) = index {
        service.extend(snapshot.service.iter().skip(index).take(2).cloned());
        if !public
            && service
                .get(1)
                .is_none_or(|entry| entry.kind != lumenstage_core::ItemKind::Song)
        {
            service.extend(
                snapshot
                    .service
                    .iter()
                    .skip(index + 2)
                    .find(|entry| entry.kind == lumenstage_core::ItemKind::Song)
                    .cloned(),
            );
        }
    }
    let mut output = AppSnapshot {
        version: snapshot.version,
        theme: snapshot.theme.clone(),
        stage_settings: if public {
            StageSettings::default()
        } else {
            snapshot.stage_settings.clone()
        },
        live: snapshot.live.clone(),
        bible_live: snapshot.bible_live.clone(),
        blank_mode: if public {
            snapshot.blank_mode
        } else {
            Default::default()
        },
        alert: snapshot
            .alert
            .clone()
            .filter(|alert| match alert.destination {
                AlertDestination::Both => true,
                AlertDestination::Projector => public,
                AlertDestination::Stage => !public,
            }),
        service,
        ..Default::default()
    };
    if public {
        for entry in output
            .service
            .iter_mut()
            .chain(output.bible_live.iter_mut())
        {
            snapshot.keep_emitted_lyrics(entry);
            entry.notes.clear();
            entry.chords.clear();
            entry.key.clear();
            entry.artist.clear();
            entry.bpm = None;
            entry.time_signature.clear();
            if entry.media_missing {
                entry.media_path = None;
            }
            entry.media_missing = false;
            for slide in &mut entry.slides {
                slide.chords_body.clear();
            }
        }
    } else {
        for entry in output
            .service
            .iter_mut()
            .chain(output.bible_live.iter_mut())
        {
            entry.media_path = None;
            entry.media_missing = false;
        }
    }
    output
}

fn notify_snapshot(app: &AppHandle) -> Result<(), String> {
    // Tauri wildcard listeners can receive targeted events. Notify only;
    // each window reads through IPC, authorized using its actual label.
    app.emit("engine-state", ())
        .map_err(|error| error.to_string())
}

fn commit(app: &AppHandle, store: &AppStore) -> Result<AppSnapshot, String> {
    let _ = persist_snapshot(store)?;
    if let Ok(shared) = store.collaboration.lock() {
        shared.signal(proyecta_songbook_store::api::SyncSignal::Save);
    }
    let snapshot = merged_snapshot(store)?;
    notify_snapshot(app)?;
    Ok(snapshot)
}

#[tauri::command]
fn get_snapshot(
    window: tauri::WebviewWindow,
    store: State<'_, AppStore>,
) -> Result<AppSnapshot, String> {
    if window.label() == "radar" {
        return Err("El radar no accede al estado de producción".into());
    }
    if window.label() == "main" {
        return merged_snapshot(&store);
    }
    let snapshot = store.snapshot.lock().map_err(|_| "Estado bloqueado")?;
    Ok(output_snapshot(
        &snapshot,
        window.label().starts_with("projector"),
    ))
}

#[derive(Serialize)]
struct OutputFrame {
    snapshot: AppSnapshot,
    profile: Option<displays::Profile>,
    black: bool,
}

#[tauri::command]
fn get_output_frame(
    app: AppHandle,
    window: tauri::WebviewWindow,
    store: State<'_, AppStore>,
) -> Result<OutputFrame, String> {
    let (profile, black) = displays::output_settings(&app, window.label());
    Ok(OutputFrame {
        snapshot: get_snapshot(window, store)?,
        profile,
        black,
    })
}

#[tauri::command]
fn get_installed_fonts() -> Vec<String> {
    #[cfg(windows)]
    {
        use std::{collections::BTreeMap, ptr::null_mut};
        use windows_sys::Win32::{
            Foundation::LPARAM,
            Graphics::Gdi::{
                EnumFontFamiliesExW, GetDC, ReleaseDC, DEFAULT_CHARSET, LOGFONTW, TEXTMETRICW,
            },
        };

        unsafe extern "system" fn collect(
            font: *const LOGFONTW,
            _: *const TEXTMETRICW,
            _: u32,
            data: LPARAM,
        ) -> i32 {
            // GDI calls back synchronously while both the font and map are valid.
            let name = unsafe { &(*font).lfFaceName };
            let length = name
                .iter()
                .position(|&unit| unit == 0)
                .unwrap_or(name.len());
            let name = String::from_utf16_lossy(&name[..length]);
            if !name.is_empty() && !name.starts_with('@') {
                let fonts = unsafe { &mut *(data as *mut BTreeMap<String, String>) };
                fonts.entry(name.to_lowercase()).or_insert(name);
            }
            1
        }

        let mut fonts = BTreeMap::<String, String>::new();
        let screen = unsafe { GetDC(null_mut()) };
        if !screen.is_null() {
            let query = LOGFONTW {
                lfCharSet: DEFAULT_CHARSET,
                ..Default::default()
            };
            unsafe {
                EnumFontFamiliesExW(
                    screen,
                    &query,
                    Some(collect),
                    &mut fonts as *mut _ as LPARAM,
                    0,
                );
                ReleaseDC(null_mut(), screen);
            }
        }
        if !fonts.is_empty() {
            return fonts.into_values().collect();
        }
    }

    vec!["Arial".into(), "Segoe UI".into()]
}

#[tauri::command]
fn split_lyrics(text: String) -> Vec<lumenstage_core::Slide> {
    lumenstage_core::split_lyrics(&text)
}

#[tauri::command]
fn save_song(
    app: AppHandle,
    store: State<'_, AppStore>,
    draft: SongDraft,
    original: Option<lumenstage_core::Song>,
    expected_scope: Option<String>,
) -> Result<AppSnapshot, String> {
    if original.is_some() {
        let mut draft_snapshot = AppSnapshot::default();
        let id = draft_snapshot.upsert_song(draft.clone())?;
        let song = draft_snapshot
            .songs
            .iter()
            .find(|s| s.id == id)
            .ok_or("Canción no válida")?;
        let staged = store
            .collaboration
            .lock()
            .map_err(|_| "Almacén bloqueado")?
            .stage_seen_song(song, original.as_ref(), expected_scope.as_deref())?;
        if staged {
            notify_snapshot(&app)?;
            return merged_snapshot(&store);
        }
    }
    store
        .snapshot
        .lock()
        .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?
        .upsert_song(draft)?;
    commit(&app, &store)
}

#[tauri::command]
fn add_demo_song(app: AppHandle, store: State<'_, AppStore>) -> Result<AppSnapshot, String> {
    let mut snapshot = store
        .snapshot
        .lock()
        .map_err(|_| "State lock poisoned".to_owned())?;
    let exists = snapshot.songs.iter().any(|song| {
        song.title == "Cuando amanece"
            && (song.author == "LumenStage Demo" || song.author == "Proyecta Demo")
    });
    if !exists {
        let lyrics = r#"[Verso 1]
Cuando la noche cubre el camino
y cuesta encontrar por dónde seguir,
tu voz permanece cerca y tranquila,
como una luz que vuelve a encenderse en mí.

[Preestribillo]
Aunque mis pasos sean pequeños,
aunque no pueda ver el final,
camino confiando en tu promesa:
tu mano no me soltará.

[Estribillo]
Cuando amanece, renace la esperanza;
cuando me llamas, puedo volver.
Sobre la piedra florece la vida,
y en tu presencia aprendo a creer.

[Verso 2]
Si el viento sacude las puertas de casa
y el miedo pregunta qué va a suceder,
recuerdo las veces que abriste caminos
donde mis ojos no podían ver.

[Preestribillo]
Aunque mis pasos sean pequeños,
aunque no pueda ver el final,
camino confiando en tu promesa:
tu mano no me soltará.

[Estribillo]
Cuando amanece, renace la esperanza;
cuando me llamas, puedo volver.
Sobre la piedra florece la vida,
y en tu presencia aprendo a creer.

[Puente]
No hay valle profundo que apague tu voz,
ni noche tan larga que venza tu amor.
En medio del ruido escucho tu paz;
si tú vas delante, puedo avanzar.

[Estribillo final]
Cuando amanece, renace la esperanza;
cuando me llamas, puedo volver.
Sobre la piedra florece la vida,
y en tu presencia aprendo a creer.

[Final]
Y en tu presencia aprendo a creer."#;
        snapshot.upsert_song(SongDraft {
            id: None,
            title: "Cuando amanece".to_owned(),
            author: "Proyecta Demo".to_owned(),
            slides: lumenstage_core::split_lyrics(lyrics),
            chords: "Intro: G - D - Em - C\n\nVersos: G - D - Em - C\nPreestribillo: Am - Em - C - D\nEstribillo: G - D - Em - C\nPuente: Em - C - G - D\nFinal: G - D - C - G".to_owned(),
            artist: String::new(), key: String::new(), bpm: None, time_signature: String::new(),
            notes: String::new(), source_id: None, source_format: None, source_metadata: None,
        })?;
    }
    drop(snapshot);
    commit(&app, &store)
}

#[tauri::command]
fn delete_song(
    app: AppHandle,
    store: State<'_, AppStore>,
    id: EntityId,
) -> Result<AppSnapshot, String> {
    let mut snapshot = store
        .snapshot
        .lock()
        .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
    snapshot.songs.retain(|song| song.id != id);
    snapshot.version = snapshot.version.saturating_add(1);
    drop(snapshot);
    commit(&app, &store)
}

#[tauri::command]
fn create_service(app: AppHandle, store: State<'_, AppStore>) -> Result<AppSnapshot, String> {
    store
        .persistence
        .lock()
        .map_err(|_| "Almacén bloqueado")?
        .ready_mut()?
        .clear_publication();
    {
        let mut snapshot = store
            .snapshot
            .lock()
            .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
        snapshot.service.clear();
        snapshot.service_name = "Servicio nuevo".into();
        snapshot.service_date.clear();
        snapshot.preview = None;
        snapshot.live = None;
        snapshot.public_lyrics_hold = None;
        snapshot.last_navigator = None;
        snapshot.bible_live = None;
        snapshot.alert = None;
        snapshot.version = snapshot.version.saturating_add(1);
    }
    lan::replace_director_session(&store);
    commit(&app, &store)
}

#[tauri::command]
fn add_song_to_service(
    app: AppHandle,
    store: State<'_, AppStore>,
    id: EntityId,
) -> Result<AppSnapshot, String> {
    let mut snapshot = store
        .snapshot
        .lock()
        .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
    if snapshot.add_song(id).is_err() {
        let official = store
            .collaboration
            .lock()
            .map_err(|_| "Almacén bloqueado".to_owned())?
            .official_songs()?;
        let song = official
            .into_iter()
            .find(|song| song.id == id)
            .ok_or_else(|| "No se encontró la canción".to_owned())?;
        snapshot.add_song_record(&song);
    }
    drop(snapshot);
    commit(&app, &store)
}

#[tauri::command]
fn add_custom_text(
    app: AppHandle,
    store: State<'_, AppStore>,
    draft: CustomTextDraft,
) -> Result<AppSnapshot, String> {
    store
        .snapshot
        .lock()
        .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?
        .add_custom_text(draft.title, draft.body)?;
    commit(&app, &store)
}

#[tauri::command]
fn add_image_to_service(
    app: AppHandle,
    store: State<'_, AppStore>,
) -> Result<Option<AppSnapshot>, String> {
    let Some(image) = choose_image_asset(&store.assets_dir)? else {
        return Ok(None);
    };
    store
        .snapshot
        .lock()
        .map_err(|_| "State lock poisoned".to_owned())?
        .add_image_to_service(image.name, image.path)?;
    commit(&app, &store).map(Some)
}

#[tauri::command]
fn add_media_to_service(
    app: AppHandle,
    store: State<'_, AppStore>,
) -> Result<Option<AppSnapshot>, String> {
    let Some(media) = choose_media_asset(&store.assets_dir)? else {
        return Ok(None);
    };
    store
        .snapshot
        .lock()
        .map_err(|_| "State lock poisoned".to_owned())?
        .add_media_to_service(media.name, media.path, media.kind)?;
    commit(&app, &store).map(Some)
}

#[tauri::command]
fn import_bible_module(
    app: AppHandle,
    window: tauri::WebviewWindow,
    store: State<'_, AppStore>,
) -> Result<Option<serde_json::Value>, String> {
    if window.label() != "main" {
        return Err("Biblioteca bíblica privada".into());
    }
    let Some(bytes) = choose_bible_module()? else {
        return Ok(None);
    };
    if let Ok(module) = serde_json::from_slice::<BibleModule>(&bytes) {
        store
            .snapshot
            .lock()
            .map_err(|_| "Estado bloqueado")?
            .add_bible_module(module)?;
        return commit(&app, &store).and_then(|state| {
            serde_json::to_value(state)
                .map(Some)
                .map_err(|e| e.to_string())
        });
    }
    let id = bible_store::BibleStore::open(&store.bible_path)?.import(&bytes)?;
    Ok(Some(serde_json::json!({"translation":id})))
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
enum BibleRequest {
    Editions,
    Books {
        id: String,
    },
    Chapter {
        id: String,
        book: String,
        chapter: u16,
    },
    Search {
        id: String,
        text: String,
    },
    Selection {
        id: String,
        verses: Vec<String>,
    },
    Compare {
        id: String,
        verses: Vec<String>,
    },
    Delete {
        id: String,
    },
    Neighbor {
        id: String,
        verse: String,
        forward: bool,
    },
    History,
}

#[tauri::command]
fn bible_query(
    window: tauri::WebviewWindow,
    store: State<'_, AppStore>,
    request: BibleRequest,
) -> Result<serde_json::Value, String> {
    if window.label() != "main" {
        return Err("Biblioteca bíblica privada".into());
    }
    let db = bible_store::BibleStore::open(&store.bible_path)?;
    let response = match request {
        BibleRequest::Editions => serde_json::to_value(db.editions()?),
        BibleRequest::Books { id } => serde_json::to_value(db.books(&id)?),
        BibleRequest::Chapter { id, book, chapter } => {
            serde_json::to_value(db.chapter(&id, &book, chapter, None)?)
        }
        BibleRequest::Search { id, text } => serde_json::to_value(db.search(&id, &text)?),
        BibleRequest::Selection { id, verses } => {
            serde_json::to_value(db.selection(&id, &verses)?.1)
        }
        BibleRequest::Compare { id, verses } => serde_json::to_value(db.compare(&id, &verses)?),
        BibleRequest::Delete { id } => {
            db.delete(&id)?;
            Ok(serde_json::Value::Null)
        }
        BibleRequest::Neighbor { id, verse, forward } => {
            serde_json::to_value(db.neighbor(&id, &verse, forward)?)
        }
        BibleRequest::History => serde_json::to_value(db.history()?),
    };
    response.map_err(|e| e.to_string())
}

#[tauri::command]
fn add_bible_selection(
    app: AppHandle,
    window: tauri::WebviewWindow,
    store: State<'_, AppStore>,
    translation: String,
    verses: Vec<String>,
    project: bool,
) -> Result<AppSnapshot, String> {
    if window.label() != "main" {
        return Err("Biblioteca bíblica privada".into());
    }
    let db = bible_store::BibleStore::open(&store.bible_path)?;
    let (version, selected) = db.selection(&translation, &verses)?;
    let label =
        |v: &bible_store::Verse| format!("{} {}:{} · {version}", v.book, v.chapter, v.number);
    let title = label(&selected[0]);
    let slides = selected
        .iter()
        .flat_map(|v| lumenstage_core::bible::verse_slides(&label(v), &v.text))
        .collect();
    db.remember(&translation, &title, &verses)?;
    {
        let mut state = store.snapshot.lock().map_err(|_| "Estado bloqueado")?;
        if project {
            state.project_bible(title, slides)?;
            *store.reading.lock().map_err(|_| "Lectura bloqueada")? = None;
        } else {
            state.add_bible_slides(title, slides)?;
        }
    }
    commit(&app, &store)
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct BibleReading {
    entry: EntityId,
    translation: String,
    verse: String,
    range: Vec<String>,
    reference: String,
}

#[tauri::command]
fn bible_reading(
    app: AppHandle,
    store: State<'_, AppStore>,
    translation: Option<String>,
    verses: Option<Vec<String>>,
    delta: Option<i8>,
    stop: Option<bool>,
) -> Result<Option<BibleReading>, String> {
    let mut snapshot = store.snapshot.lock().map_err(|_| "Estado bloqueado")?;
    let mut active = store.reading.lock().map_err(|_| "Lectura bloqueada")?;
    if stop == Some(true) {
        *active = None;
        return Ok(None);
    }
    let current = active.as_ref().filter(|reading| {
        snapshot
            .live
            .as_ref()
            .is_some_and(|cursor| cursor.entry_id == reading.entry)
    });
    if translation.is_none() && delta.is_none() {
        return Ok(current.cloned());
    }

    let db = bible_store::BibleStore::open(&store.bible_path)?;
    let (translation, verse, range) = match (translation, verses, delta) {
        (Some(translation), Some(verses), None) => {
            db.selection(&translation, &verses)?;
            (
                translation,
                verses[0].clone(),
                if verses.len() > 1 { verses } else { Vec::new() },
            )
        }
        (None, None, Some(delta @ (-1 | 1))) => {
            let Some(current) = current else {
                return Ok(None);
            };
            let next = if current.range.is_empty() {
                db.neighbor(&current.translation, &current.verse, delta > 0)?
                    .map(|verse| verse.id)
            } else {
                current
                    .range
                    .iter()
                    .position(|id| id == &current.verse)
                    .and_then(|index| index.checked_add_signed(isize::from(delta)))
                    .and_then(|index| current.range.get(index))
                    .cloned()
            };
            let Some(next) = next else {
                return Ok(Some(current.clone()));
            };
            (current.translation.clone(), next, current.range.clone())
        }
        _ => return Err("Acción de lectura no válida".into()),
    };
    let (version, selected) = db.selection(&translation, std::slice::from_ref(&verse))?;
    let item = &selected[0];
    let reference = format!("{} {}:{} · {version}", item.book, item.chapter, item.number);
    if delta.is_none() {
        let selection = if range.is_empty() {
            std::slice::from_ref(&verse)
        } else {
            &range
        };
        db.remember(&translation, &reference, selection)?;
    }
    snapshot.project_bible(
        reference.clone(),
        lumenstage_core::bible::verse_slides(&reference, &item.text),
    )?;
    let reading = BibleReading {
        entry: snapshot
            .live
            .as_ref()
            .expect("project_bible sets the live cursor")
            .entry_id,
        translation,
        verse,
        range,
        reference,
    };
    *active = Some(reading.clone());
    drop(active);
    drop(snapshot);
    notify_snapshot(&app)?;
    Ok(Some(reading))
}

#[tauri::command]
fn import_songbook_json(
    app: AppHandle,
    store: State<'_, AppStore>,
) -> Result<Option<SongbookImportResult>, String> {
    let Some(bytes) = choose_songbook_file()? else {
        return Ok(None);
    };
    let songs = lumenstage_core::parse_songbook_json(&bytes)?;
    let summary = store
        .snapshot
        .lock()
        .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?
        .import_songbook(songs);
    let snapshot = commit(&app, &store)?;
    Ok(Some(SongbookImportResult {
        snapshot,
        imported: summary.imported,
        skipped: summary.skipped,
    }))
}

#[tauri::command]
fn add_bible_passage(
    app: AppHandle,
    store: State<'_, AppStore>,
    module_id: EntityId,
    reference: String,
) -> Result<AppSnapshot, String> {
    store
        .snapshot
        .lock()
        .map_err(|_| "State lock poisoned".to_owned())?
        .add_bible_passage(module_id, &reference)?;
    commit(&app, &store)
}

#[tauri::command]
fn set_service_background(
    app: AppHandle,
    store: State<'_, AppStore>,
    id: EntityId,
) -> Result<Option<AppSnapshot>, String> {
    let Some(image) = choose_image_asset(&store.assets_dir)? else {
        return Ok(None);
    };
    store
        .snapshot
        .lock()
        .map_err(|_| "State lock poisoned".to_owned())?
        .set_entry_background(id, Some(image.path))?;
    commit(&app, &store).map(Some)
}

#[tauri::command]
fn clear_service_background(
    app: AppHandle,
    store: State<'_, AppStore>,
    id: EntityId,
) -> Result<AppSnapshot, String> {
    store
        .snapshot
        .lock()
        .map_err(|_| "State lock poisoned".to_owned())?
        .set_entry_background(id, None)?;
    commit(&app, &store)
}

#[tauri::command]
fn set_slide_background(
    app: AppHandle,
    store: State<'_, AppStore>,
    id: EntityId,
    slide_index: usize,
) -> Result<Option<AppSnapshot>, String> {
    let Some(image) = choose_image_asset(&store.assets_dir)? else {
        return Ok(None);
    };
    store
        .snapshot
        .lock()
        .map_err(|_| "State lock poisoned".to_owned())?
        .set_slide_image(id, slide_index, Some(image.path))?;
    commit(&app, &store).map(Some)
}

#[tauri::command]
fn clear_slide_background(
    app: AppHandle,
    store: State<'_, AppStore>,
    id: EntityId,
    slide_index: usize,
) -> Result<AppSnapshot, String> {
    store
        .snapshot
        .lock()
        .map_err(|_| "State lock poisoned".to_owned())?
        .set_slide_image(id, slide_index, None)?;
    commit(&app, &store)
}

#[tauri::command]
fn update_service_metadata(
    app: AppHandle,
    store: State<'_, AppStore>,
    name: String,
    date: String,
) -> Result<AppSnapshot, String> {
    store
        .snapshot
        .lock()
        .map_err(|_| "State lock poisoned".to_owned())?
        .update_service_metadata(name, date)?;
    commit(&app, &store)
}

#[tauri::command]
fn update_presentation_theme(
    app: AppHandle,
    store: State<'_, AppStore>,
    theme: PresentationTheme,
    entry_id: Option<EntityId>,
    preset_name: Option<String>,
) -> Result<AppSnapshot, String> {
    store
        .snapshot
        .lock()
        .map_err(|_| "State lock poisoned".to_owned())?
        .apply_theme(theme, entry_id, preset_name)?;
    commit(&app, &store)
}

#[tauri::command]
fn update_stage_settings(
    app: AppHandle,
    store: State<'_, AppStore>,
    settings: StageSettings,
) -> Result<AppSnapshot, String> {
    store
        .snapshot
        .lock()
        .map_err(|_| "State lock poisoned".to_owned())?
        .set_stage_settings(settings)?;
    commit(&app, &store)
}

#[tauri::command]
fn move_service_entry(
    app: AppHandle,
    store: State<'_, AppStore>,
    id: EntityId,
    delta: isize,
) -> Result<AppSnapshot, String> {
    store
        .snapshot
        .lock()
        .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?
        .move_service_entry(id, delta)?;
    commit(&app, &store)
}

#[tauri::command]
fn remove_service_entry(
    app: AppHandle,
    store: State<'_, AppStore>,
    id: EntityId,
) -> Result<AppSnapshot, String> {
    store
        .snapshot
        .lock()
        .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?
        .remove_service_entry(id);
    commit(&app, &store)
}

#[tauri::command]
fn update_service_notes(
    app: AppHandle,
    store: State<'_, AppStore>,
    id: EntityId,
    notes: String,
) -> Result<AppSnapshot, String> {
    {
        let mut snapshot = store
            .snapshot
            .lock()
            .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
        let entry = snapshot
            .service
            .iter_mut()
            .find(|entry| entry.id == id)
            .ok_or_else(|| "No se encontró el elemento".to_owned())?;
        entry.notes = notes;
        snapshot.version = snapshot.version.saturating_add(1);
    }
    commit(&app, &store)
}

#[tauri::command]
fn edit_service_slide(
    app: AppHandle,
    store: State<'_, AppStore>,
    id: EntityId,
    slide_index: usize,
    label: String,
    body: String,
    update_library_song: bool,
) -> Result<AppSnapshot, String> {
    store
        .snapshot
        .lock()
        .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?
        .edit_service_slide(id, slide_index, label, body, update_library_song)?;
    commit(&app, &store)
}

#[tauri::command]
fn select_preview(
    app: AppHandle,
    store: State<'_, AppStore>,
    id: EntityId,
    slide_index: usize,
) -> Result<AppSnapshot, String> {
    {
        let mut snapshot = store
            .snapshot
            .lock()
            .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
        if let Some(entry) = snapshot.service.iter_mut().find(|entry| entry.id == id) {
            refresh_entry_media_availability(entry);
        }
        snapshot.select_preview(id, slide_index)?;
    }
    commit(&app, &store)
}

#[tauri::command]
async fn project_slide(
    app: AppHandle,
    store: State<'_, AppStore>,
    id: EntityId,
    slide_index: usize,
) -> Result<AppSnapshot, String> {
    {
        let mut snapshot = store
            .snapshot
            .lock()
            .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
        if let Some(entry) = snapshot.service.iter_mut().find(|entry| entry.id == id) {
            refresh_entry_media_availability(entry);
        }
        snapshot.project_slide(id, slide_index)?;
    }
    let snapshot = commit(&app, &store)?;
    displays::open_public_for_projection(&app).await?;
    Ok(snapshot)
}

#[tauri::command]
async fn go_live(app: AppHandle, store: State<'_, AppStore>) -> Result<AppSnapshot, String> {
    {
        let mut snapshot = store.snapshot.lock().map_err(|_| "Estado bloqueado")?;
        if let Some(preview_id) = snapshot.preview.as_ref().map(|cursor| cursor.entry_id) {
            if let Some(entry) = snapshot
                .service
                .iter_mut()
                .find(|entry| entry.id == preview_id)
            {
                refresh_entry_media_availability(entry);
            }
        }
        let blank = snapshot.blank_mode;
        snapshot.go_live()?;
        snapshot.blank_mode = blank;
    }
    let snapshot = commit(&app, &store)?;
    displays::open_public_for_projection(&app).await?;
    Ok(snapshot)
}

fn retry_media_in_snapshot(snapshot: &mut AppSnapshot, id: EntityId) -> Result<bool, String> {
    let entry = snapshot
        .service
        .iter_mut()
        .find(|entry| entry.id == id)
        .ok_or_else(|| "No se encontró el elemento multimedia".to_owned())?;
    refresh_entry_media_availability(entry);
    let available = !entry.media_missing;
    snapshot.version = snapshot.version.saturating_add(1);
    Ok(available)
}

fn relocate_media_in_snapshot(
    snapshot: &mut AppSnapshot,
    id: EntityId,
    asset: MediaAsset,
) -> Result<(), String> {
    let entry = snapshot
        .service
        .iter_mut()
        .find(|entry| entry.id == id)
        .ok_or_else(|| "No se encontró el elemento multimedia".to_owned())?;
    entry.kind = asset.kind;
    entry.media_path = Some(asset.path);
    entry.media_missing = false;
    snapshot.version = snapshot.version.saturating_add(1);
    Ok(())
}

fn next_available_cursor(
    snapshot: &AppSnapshot,
    omitted_id: EntityId,
) -> Option<lumenstage_core::Cursor> {
    let index = snapshot
        .service
        .iter()
        .position(|entry| entry.id == omitted_id)?;
    let candidates = snapshot
        .service
        .iter()
        .skip(index + 1)
        .chain(snapshot.service.iter().take(index));
    candidates
        .into_iter()
        .find(|entry| !entry.media_missing && !entry.slides.is_empty())
        .map(|entry| lumenstage_core::Cursor {
            entry_id: entry.id,
            slide_index: 0,
        })
}

fn omit_media_in_snapshot(snapshot: &mut AppSnapshot, id: EntityId) -> Result<(), String> {
    let entry = snapshot
        .service
        .iter_mut()
        .find(|entry| entry.id == id)
        .ok_or_else(|| "No se encontró el elemento multimedia".to_owned())?;
    entry.media_missing = true;
    let next = next_available_cursor(snapshot, id);
    if snapshot
        .preview
        .as_ref()
        .is_some_and(|cursor| cursor.entry_id == id)
    {
        if let Some(cursor) = next.clone() {
            snapshot.preview = Some(cursor);
        }
    }
    if snapshot
        .live
        .as_ref()
        .is_some_and(|cursor| cursor.entry_id == id)
    {
        if let Some(cursor) = next {
            snapshot.live = Some(cursor);
            snapshot.public_lyrics_hold = None;
        }
    }
    snapshot.version = snapshot.version.saturating_add(1);
    Ok(())
}

#[tauri::command]
fn retry_media(
    app: AppHandle,
    window: tauri::WebviewWindow,
    store: State<'_, AppStore>,
    id: EntityId,
) -> Result<AppSnapshot, String> {
    if window.label() != "main" {
        return Err("Operación exclusiva del operador".into());
    }
    let available = {
        let mut snapshot = store
            .snapshot
            .lock()
            .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
        retry_media_in_snapshot(&mut snapshot, id)?
    };
    if available {
        if let Ok(mut transport) = store.media.lock() {
            transport.clear_failed(id);
        }
    }
    commit(&app, &store)
}

#[tauri::command]
fn relocate_media(
    app: AppHandle,
    window: tauri::WebviewWindow,
    store: State<'_, AppStore>,
    id: EntityId,
    path: Option<String>,
) -> Result<Option<AppSnapshot>, String> {
    if window.label() != "main" {
        return Err("Operación exclusiva del operador".into());
    }
    let asset = match path {
        Some(custom) => copy_media_asset_from_path(&store.assets_dir, Path::new(&custom))?,
        None => {
            let Some(chosen) = choose_media_asset(&store.assets_dir)? else {
                return Ok(None);
            };
            chosen
        }
    };
    {
        let mut snapshot = store
            .snapshot
            .lock()
            .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
        relocate_media_in_snapshot(&mut snapshot, id, asset)?;
    }
    if let Ok(mut transport) = store.media.lock() {
        transport.clear_failed(id);
    }
    commit(&app, &store).map(Some)
}

#[tauri::command]
fn omit_media(
    app: AppHandle,
    window: tauri::WebviewWindow,
    store: State<'_, AppStore>,
    id: EntityId,
) -> Result<AppSnapshot, String> {
    if window.label() != "main" {
        return Err("Operación exclusiva del operador".into());
    }
    {
        let mut snapshot = store
            .snapshot
            .lock()
            .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
        omit_media_in_snapshot(&mut snapshot, id)?;
    }
    if let Ok(mut transport) = store.media.lock() {
        transport.clear_entry(id);
    }
    commit(&app, &store)
}

#[tauri::command]
fn step_live(
    app: AppHandle,
    store: State<'_, AppStore>,
    delta: isize,
    window: tauri::WebviewWindow,
) -> Result<AppSnapshot, String> {
    store
        .snapshot
        .lock()
        .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?
        .step_live(delta);
    let snapshot = commit(&app, &store)?;
    Ok(if window.label() == "main" {
        snapshot
    } else {
        output_snapshot(&snapshot, true)
    })
}

#[tauri::command]
fn set_blank(
    app: AppHandle,
    store: State<'_, AppStore>,
    blank: bool,
) -> Result<AppSnapshot, String> {
    {
        let mut snapshot = store
            .snapshot
            .lock()
            .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
        snapshot.set_blank_mode(blank);
    }
    commit(&app, &store)
}

#[tauri::command]
fn send_alert(
    app: AppHandle,
    store: State<'_, AppStore>,
    text: String,
    destination: AlertDestination,
) -> Result<AppSnapshot, String> {
    let message = text.trim();
    if message.is_empty() {
        return Err("Escribe el aviso antes de enviarlo".into());
    }
    {
        let mut snapshot = store
            .snapshot
            .lock()
            .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
        snapshot.alert = Some(AlertMessage {
            id: Uuid::new_v4(),
            text: message.to_owned(),
            destination,
        });
        snapshot.version = snapshot.version.saturating_add(1);
    }
    commit(&app, &store)
}

#[tauri::command]
fn clear_alert(app: AppHandle, store: State<'_, AppStore>) -> Result<AppSnapshot, String> {
    {
        let mut snapshot = store
            .snapshot
            .lock()
            .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
        snapshot.alert = None;
        snapshot.version = snapshot.version.saturating_add(1);
    }
    commit(&app, &store)
}

#[tauri::command]
fn save_service_as(store: State<'_, AppStore>) -> Result<Option<String>, String> {
    let Some(path) = rfd::FileDialog::new()
        .add_filter("Servicio Proyecta", &["lumen"])
        .set_file_name("servicio.lumen")
        .save_file()
    else {
        return Ok(None);
    };
    let snapshot = store
        .snapshot
        .lock()
        .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
    let portable_service = make_service_portable(&snapshot.service)?;
    let file = ServiceFile {
        format_version: 3,
        service_name: snapshot.service_name.clone(),
        service_date: snapshot.service_date.clone(),
        service: portable_service,
    };
    let bytes = serde_json::to_vec_pretty(&file).map_err(|error| error.to_string())?;
    fs::write(&path, bytes).map_err(|error| error.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
fn open_service_dialog(
    app: AppHandle,
    store: State<'_, AppStore>,
) -> Result<Option<AppSnapshot>, String> {
    let Some(path) = rfd::FileDialog::new()
        .add_filter("Servicio Proyecta", &["lumen", "json"])
        .pick_file()
    else {
        return Ok(None);
    };
    let bytes = fs::read(path).map_err(|error| error.to_string())?;
    let mut file: ServiceFile = serde_json::from_slice(&bytes)
        .map_err(|error| format!("El archivo no es un servicio Proyecta válido: {error}"))?;
    materialize_service_assets(&store.assets_dir, &mut file.service)?;
    store
        .persistence
        .lock()
        .map_err(|_| "Almacén bloqueado")?
        .ready_mut()?
        .clear_publication();
    for entry in &mut file.service {
        entry.media_missing = entry
            .media_path
            .as_ref()
            .is_some_and(|path| !Path::new(path).is_file());
    }
    {
        let mut snapshot = store
            .snapshot
            .lock()
            .map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
        snapshot.service = file.service;
        snapshot.service_name = file.service_name;
        snapshot.service_date = file.service_date;
        snapshot.preview = None;
        snapshot.live = None;
        snapshot.public_lyrics_hold = None;
        snapshot.last_navigator = None;
        snapshot.bible_live = None;
        snapshot.alert = None;
        snapshot.version = snapshot.version.saturating_add(1);
    }
    lan::replace_director_session(&store);
    commit(&app, &store).map(Some)
}

#[tauri::command]
async fn toggle_projector(app: AppHandle, close: Option<bool>) -> Result<bool, String> {
    let legacy = app.get_webview_window("projector");
    let close = close.unwrap_or_default() || legacy.is_some();
    let configured = displays::toggle_type(&app, displays::Role::Public, close).await?;
    if let Some(window) = legacy {
        let _ = window.hide();
        window.destroy().map_err(|error| error.to_string())?;
        let _ = app.emit("projector-state", false);
    }
    if let Some(open) = configured {
        return Ok(open && !close);
    }
    if close {
        return Ok(false);
    }
    displays::legacy_projector(&app)?;
    let _ = app.emit("projector-state", true);
    Ok(true)
}

#[tauri::command]
async fn open_stage_window(app: AppHandle) -> Result<(), String> {
    if displays::toggle_type(&app, displays::Role::Stage, false)
        .await?
        .is_some()
    {
        return Ok(());
    }
    displays::legacy_stage(&app)
}

#[tauri::command]
fn start_lan(
    app: AppHandle,
    window: tauri::WebviewWindow,
    store: State<'_, AppStore>,
) -> Result<lan::LanInfo, String> {
    if window.label() != "main" {
        return Err("Operación exclusiva del operador".into());
    }
    lan::start(app, &store)
}

#[tauri::command]
fn stop_lan(
    window: tauri::WebviewWindow,
    store: State<'_, AppStore>,
) -> Result<lan::LanInfo, String> {
    if window.label() != "main" {
        return Err("Operación exclusiva del operador".into());
    }
    lan::stop(&store)
}

#[tauri::command]
fn set_director_stopped(
    window: tauri::WebviewWindow,
    store: State<'_, AppStore>,
    stopped: bool,
) -> Result<lan::LanInfo, String> {
    if window.label() != "main" {
        return Err("Solo el operador puede cambiar el mando de dirección".into());
    }
    lan::director_stop(&store, stopped)
}

#[tauri::command]
fn get_lan_status(
    window: tauri::WebviewWindow,
    store: State<'_, AppStore>,
) -> Result<lan::LanInfo, String> {
    if window.label() != "main" {
        return Err("Operación exclusiva del operador".into());
    }
    lan::status(&store)
}

#[tauri::command]
async fn shared_action(
    window: tauri::WebviewWindow,
    app: AppHandle,
    store: State<'_, AppStore>,
    request: proyecta_songbook_store::collaboration::Command,
) -> Result<serde_json::Value, String> {
    if window.label() != "main" {
        return Err("Operación exclusiva del operador".into());
    }
    if let proyecta_songbook_store::collaboration::Command::SyncLocalSongbook { scope } = &request {
        let songs = store
            .snapshot
            .lock()
            .map_err(|_| "Estado bloqueado")?
            .songs
            .clone();
        return store
            .collaboration
            .lock()
            .map_err(|_| "Almacén bloqueado")?
            .sync_local_songbook(&songs, scope.as_deref());
    }
    let status = matches!(
        &request,
        proyecta_songbook_store::collaboration::Command::Status
    );
    let refresh_library = matches!(
        &request,
        proyecta_songbook_store::collaboration::Command::Status
            | proyecta_songbook_store::collaboration::Command::SyncStatus
            | proyecta_songbook_store::collaboration::Command::Activate { .. }
            | proyecta_songbook_store::collaboration::Command::Lock
            | proyecta_songbook_store::collaboration::Command::Reconnect
    );
    let mut result =
        proyecta_songbook_store::collaboration::dispatch(&store.collaboration, request).await?;
    if refresh_library {
        let official = store
            .collaboration
            .lock()
            .map_err(|_| "Almacén bloqueado")?
            .official_songs()?;
        let changed = {
            let mut last = store
                .last_shared_songs
                .lock()
                .map_err(|_| "Almacén bloqueado")?;
            if *last != official {
                *last = official;
                true
            } else {
                false
            }
        };
        if changed {
            let _ = proyecta_songbook_store::backup::relink_detached_variants_in_store(
                &store.data_dir,
                &store.data_dir.join("songbook.sqlite3"),
            );
            let _ = notify_snapshot(&app);
        }
    }
    if status {
        if let Some(pinned) = store
            .persistence
            .lock()
            .map_err(|_| "Almacén bloqueado")?
            .ready()
            .ok()
            .and_then(|p| p.pinned_publication())
        {
            let shared = store
                .collaboration
                .lock()
                .map_err(|_| "Almacén bloqueado")?;
            let mut after = String::new();
            let mut newer = false;
            while let Ok(rows) = shared.documents("setlist_publication", &after) {
                newer |= rows.iter().any(|row| {
                    row["document"]["setlistId"] == pinned["setlistId"]
                        && row["document"]["revision"].as_u64() > pinned["revision"].as_u64()
                });
                if rows.len() < 100 {
                    break;
                }
                after = rows
                    .last()
                    .and_then(|row| row["document"]["id"].as_str())
                    .ok_or("Publicación no válida")?
                    .into();
            }
            result["newPublicationAvailable"] = serde_json::json!(newer);
        }
    }
    Ok(result)
}

#[tauri::command]
fn open_shared_publication(
    window: tauri::WebviewWindow,
    app: AppHandle,
    store: State<'_, AppStore>,
    id: String,
) -> Result<AppSnapshot, String> {
    if window.label() != "main" {
        return Err("Operación exclusiva del operador".into());
    }
    let shared = store
        .collaboration
        .lock()
        .map_err(|_| "Almacén bloqueado")?;
    let mut after = String::new();
    let publication = loop {
        let rows = shared.documents("setlist_publication", &after)?;
        if let Some(row) = rows
            .iter()
            .find(|row| row["document"]["id"].as_str() == Some(&id))
        {
            break row["document"].clone();
        }
        if rows.len() < 100 {
            return Err("Publicación no disponible en este perfil y banda".into());
        }
        after = rows
            .last()
            .and_then(|row| row["document"]["id"].as_str())
            .ok_or("Publicación no válida")?
            .into();
    };
    let pinned: lumenstage_core::publication::PublishedSetlist =
        serde_json::from_value(publication.clone()).map_err(|_| "Publicación no válida")?;
    let file = pinned.service_file()?;
    drop(shared);
    {
        let mut snapshot = store.snapshot.lock().map_err(|_| "Estado bloqueado")?;
        if snapshot.live.is_some() {
            return Err("El directo está activo. Crea o abre un servicio local antes de sustituirlo explícitamente".into());
        }
        let previous = snapshot.clone();
        snapshot.service = file.service;
        snapshot.service_name = file.service_name;
        snapshot.service_date = file.service_date;
        snapshot.preview = None;
        snapshot.last_navigator = None;
        snapshot.version = snapshot.version.saturating_add(1);
        if let Err(error) = store
            .persistence
            .lock()
            .map_err(|_| "Almacén bloqueado")?
            .ready_mut()?
            .save_publication(&snapshot, publication)
        {
            *snapshot = previous;
            return Err(error);
        }
    }
    lan::replace_director_session(&store);
    let snapshot = merged_snapshot(&store)?;
    notify_snapshot(&app)?;
    Ok(snapshot)
}

#[cfg(debug_assertions)]
fn data_dir_override(value: Option<std::ffi::OsString>) -> Option<PathBuf> {
    value.filter(|entry| !entry.is_empty()).map(PathBuf::from)
}

fn resolve_data_dir(app: &tauri::App) -> tauri::Result<PathBuf> {
    #[cfg(debug_assertions)]
    if let Some(custom) = data_dir_override(std::env::var_os("PROYECTA_DATA_DIR")) {
        return Ok(custom);
    }
    app.path().app_data_dir()
}

pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let data_dir = resolve_data_dir(app)?;
            fs::create_dir_all(&data_dir)?;
            let assets_dir = data_dir.join("media");
            fs::create_dir_all(&assets_dir)?;
            app.asset_protocol_scope()
                .allow_directory(&assets_dir, true)?;
            let data_file = data_dir.join("library.json");
            let displays_state = displays::Displays::open(data_dir.join("displays.json"))
                .map_err(std::io::Error::other)?;
            let (persistence_state, mut snapshot) =
                match persistence::DesktopPersistence::open_or_diagnose(&data_file) {
                    Ok((persistence, snapshot)) => {
                        backup::maybe_run_startup_auto_backup(
                            &data_dir,
                            &snapshot,
                            &displays_state,
                        );
                        (persistence::PersistenceState::Ready(persistence), snapshot)
                    }
                    Err(diag) => (
                        persistence::PersistenceState::Damaged(diag),
                        AppSnapshot::default(),
                    ),
                };
            mark_missing_media(&mut snapshot);
            app.manage(displays_state);
            app.manage(AppStore {
                snapshot: Mutex::new(snapshot),
                persistence: Mutex::new(persistence_state),
                data_dir: data_dir.clone(),
                assets_dir,
                bible_path: data_dir.join("bible.sqlite3"),
                reading: Mutex::new(None),
                media: Mutex::default(),
                lan_server: Mutex::new(None),
                collaboration: Mutex::new(
                    proyecta_songbook_store::collaboration::Collaboration::new(data_dir.clone()),
                ),
                last_shared_songs: Mutex::new(Vec::new()),
                backup_cancel: Arc::new(AtomicBool::new(false)),
            });
            displays::watch(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if matches!(
                event,
                WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed
            ) {
                if window.label() == "main" {
                    window.app_handle().exit(0);
                } else {
                    displays::mark_closed(window.app_handle(), window.label());
                }
            }
        })
        .invoke_handler({
            let handler: fn(tauri::ipc::Invoke<tauri::Wry>) -> bool = tauri::generate_handler![
                shared_action,
                #[cfg(windows)]
                windows_vault::windows_vault,
                open_shared_publication,
                get_snapshot,
                display_panel,
                change_displays,
                open_radar,
                capture_display,
                capture_stop,
                radar_jump,
                radar_rescue,
                close_output,
                get_output_frame,
                media::media_status,
                media::control_media,
                media::report_media,
                retry_media,
                relocate_media,
                omit_media,
                get_installed_fonts,
                split_lyrics,
                save_song,
                add_demo_song,
                delete_song,
                create_service,
                add_song_to_service,
                add_custom_text,
                add_image_to_service,
                set_service_background,
                clear_service_background,
                add_media_to_service,
                import_bible_module,
                bible_query,
                add_bible_selection,
                bible_reading,
                import_songbook_json,
                add_bible_passage,
                set_slide_background,
                clear_slide_background,
                update_service_metadata,
                update_presentation_theme,
                update_stage_settings,
                move_service_entry,
                remove_service_entry,
                update_service_notes,
                edit_service_slide,
                select_preview,
                project_slide,
                go_live,
                step_live,
                set_blank,
                send_alert,
                clear_alert,
                save_service_as,
                open_service_dialog,
                toggle_projector,
                open_stage_window,
                start_lan,
                stop_lan,
                set_director_stopped,
                get_lan_status,
                backup::backup_storage_status,
                backup::backup_retry_open,
                backup::backup_recover_fresh,
                backup::backup_recover_from_file,
                backup::backup_list_local,
                backup::backup_pick_save_path,
                backup::backup_pick_open_path,
                backup::backup_pick_media_path,
                backup::backup_create,
                backup::backup_cancel,
                backup::backup_inspect,
                backup::backup_preview,
                backup::backup_restore,
                backup::backup_list_detached,
                backup::backup_promote_detached,
                backup::backup_relink_detached
            ];
            move |invoke: tauri::ipc::Invoke<tauri::Wry>| {
                let label = invoke.message.webview_ref().label();
                let command = invoke.message.command();
                let public = label.starts_with("projector");
                let output = public || label.starts_with("stage");
                let allowed = label == "main"
                    || (output
                        && matches!(
                            command,
                            "get_snapshot" | "get_output_frame" | "close_output"
                        ))
                    || (public && matches!(command, "step_live" | "media_status" | "report_media"))
                    || (label == "radar"
                        && matches!(
                            command,
                            "display_panel"
                                | "capture_display"
                                | "capture_stop"
                                | "radar_jump"
                                | "radar_rescue"
                        ));
                if allowed {
                    handler(invoke)
                } else {
                    invoke
                        .resolver
                        .reject("La salida no tiene acceso a esta operación");
                    true
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("No se pudo iniciar Proyecta");
    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Some(store) = handle.try_state::<AppStore>() {
                if let Ok(mut shared) = store.collaboration.lock() {
                    shared.lock();
                }
                let _ = lan::stop(&store);
            }
            capture::shutdown();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use lumenstage_core::{ItemKind, ServiceEntry, Slide};

    #[test]
    fn saving_live_lyrics_keeps_public_text_until_explicit_projection() {
        let mut state = AppSnapshot::default();
        let song = state.import_songbook(vec![]); // Fixture below uses the ordinary draft path.
        assert_eq!(song, state.import_songbook(vec![]));
        let mut slide = Slide::text("Letra original");
        slide.label = "Verso".into();
        slide.chords_body = "[C]Letra original".into();
        let id = state.add_bible_slides("Texto".into(), vec![slide]).unwrap();
        state.service[0].key = "C".into();
        state.go_live().unwrap();

        for text in ["Primer cambio", "Letra corregida"] {
            state
                .edit_service_slide(id, 0, "Estrofa".into(), text.into(), false)
                .unwrap();
            let public = output_snapshot(&state, true);
            assert_eq!(public.service[0].slides[0].body, "Letra original");
            assert_eq!(public.service[0].slides[0].label, "Verso");
        }
        state.set_blank_mode(true);
        assert_eq!(
            output_snapshot(&state, true).blank_mode,
            lumenstage_core::BlankMode::Black
        );
        state.set_blank_mode(false);
        state = serde_json::from_slice(&serde_json::to_vec(&state).unwrap()).unwrap();
        assert_eq!(
            output_snapshot(&state, true).service[0].slides[0].body,
            "Letra original"
        );
        assert_eq!(state.service[0].key, "C");
        assert_eq!(state.service[0].slides[0].chords_body, "[C]Letra original");
        state.project_slide(id, 0).unwrap();
        assert_eq!(
            output_snapshot(&state, true).service[0].slides[0].body,
            "Letra corregida"
        );
    }

    #[test]
    fn public_snapshot_never_serializes_stage_fields_and_stage_ignores_global_black() {
        let mut state = AppSnapshot::default();
        state
            .add_bible_slides("Texto".into(), vec![Slide::text("Letra pública")])
            .unwrap();
        state.service[0].notes = "NOTA_PRIVADA".into();
        state.service[0].key = "TONO_PRIVADO".into();
        state.service[0].slides[0].chords_body = "ACORDES_PRIVADOS".into();
        state.go_live().unwrap();
        state.set_blank_mode(true);
        state.alert = Some(AlertMessage {
            id: Uuid::new_v4(),
            text: "AVISO_PRIVADO".into(),
            destination: AlertDestination::Stage,
        });
        let public = output_snapshot(&state, true);
        let stage = output_snapshot(&state, false);
        assert_eq!(
            public.live.as_ref().unwrap().entry_id,
            stage.live.as_ref().unwrap().entry_id
        );
        assert_eq!(public.blank_mode, lumenstage_core::BlankMode::Black);
        assert_eq!(stage.blank_mode, lumenstage_core::BlankMode::None);
        assert!(serde_json::to_string(&public)
            .unwrap()
            .contains("Letra pública"));
        assert!(!serde_json::to_string(&public).unwrap().contains("PRIVAD"));
        assert!(serde_json::to_string(&stage)
            .unwrap()
            .contains("AVISO_PRIVADO"));
    }

    #[test]
    fn service_images_are_embedded_on_export_and_materialized_on_open() {
        let root = std::env::temp_dir().join(format!("proyecta-assets-test-{}", Uuid::new_v4()));
        let assets = root.join("source");
        let imported = root.join("imported");
        fs::create_dir_all(&assets).expect("source folder should be created");
        let source = assets.join("test.png");
        let image_bytes = b"\x89PNG\r\n\x1a\nimage fixture";
        fs::write(&source, image_bytes).expect("fixture should be written");

        let service = vec![ServiceEntry {
            theme: None,
            id: Uuid::new_v4(),
            source_id: None,
            kind: ItemKind::Image,
            title: "test.png".into(),
            slides: vec![Slide {
                id: Uuid::new_v4(),
                body: String::new(),
                image_path: Some(source.to_string_lossy().into_owned()),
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
        }];
        let portable = make_service_portable(&service).expect("service should embed its image");
        assert!(portable[0].slides[0]
            .image_path
            .as_deref()
            .unwrap()
            .starts_with("data:image/png;base64,"));

        let mut imported_service = portable;
        materialize_service_assets(&imported, &mut imported_service)
            .expect("service should materialize its image");
        let restored = Path::new(imported_service[0].slides[0].image_path.as_deref().unwrap());
        assert_eq!(
            fs::read(restored).expect("restored image should exist"),
            image_bytes
        );

        fs::remove_file(restored).expect("restored file should be removed");
        fs::remove_dir(&imported).expect("import folder should be empty");
        fs::remove_file(&source).expect("source file should be removed");
        fs::remove_dir(&assets).expect("source folder should be empty");
        fs::remove_dir(&root).expect("test folder should be empty");
    }

    #[cfg(debug_assertions)]
    #[test]
    fn data_dir_override_ignores_empty_values_and_keeps_custom_path() {
        assert_eq!(data_dir_override(None), None);
        assert_eq!(data_dir_override(Some("".into())), None);
        assert_eq!(
            data_dir_override(Some("C:\\temp\\proyecta-e2e".into())),
            Some(PathBuf::from("C:\\temp\\proyecta-e2e"))
        );
    }

    #[test]
    fn missing_media_state_recovers_via_retry_relocate_omit_without_leaking_to_public() {
        let root = std::env::temp_dir().join(format!("proyecta-missing-media-{}", Uuid::new_v4()));
        let assets = root.join("assets");
        fs::create_dir_all(&assets).unwrap();
        let moved_file = root.join("moved-clip.mp4");
        let relocated_file = root.join("relocated-clip.mp4");
        fs::write(&relocated_file, b"mp4-synthetic-replacement").unwrap();

        let mut snapshot = AppSnapshot::default();
        let song_id = snapshot
            .add_custom_text("Canto inicial".into(), "Letra visible".into())
            .unwrap();
        let missing_id = snapshot
            .add_media_to_service(
                "clip-movido.mp4".into(),
                moved_file.to_string_lossy().into_owned(),
                ItemKind::Video,
            )
            .unwrap();
        let prepared_id = snapshot
            .add_custom_text("Canto final".into(), "Segunda letra".into())
            .unwrap();

        snapshot.project_slide(song_id, 0).unwrap();
        snapshot.set_blank_mode(true);
        snapshot.select_preview(missing_id, 0).unwrap();

        // File is missing / inaccessible: retry detects it without losing service, live, preview or black.
        assert!(!retry_media_in_snapshot(&mut snapshot, missing_id).unwrap());
        assert!(snapshot.service[1].media_missing);
        assert_eq!(snapshot.service.len(), 3);
        assert_eq!(snapshot.live.as_ref().unwrap().entry_id, song_id);
        assert_eq!(snapshot.blank_mode, lumenstage_core::BlankMode::Black);

        // Public and stage outputs never leak mediaMissing or missing media_path.
        let public = output_snapshot(&snapshot, true);
        let public_json = serde_json::to_string(&public).unwrap();
        assert!(!public_json.contains("moved-clip.mp4"));
        assert!(!public_json.contains("\"mediaMissing\":true"));

        // Relocate with invalid/inaccessible path fails cleanly without losing state.
        assert!(copy_media_asset_from_path(&assets, &root.join("no-existe.mp4")).is_err());
        assert_eq!(snapshot.service.len(), 3);
        assert_eq!(snapshot.blank_mode, lumenstage_core::BlankMode::Black);

        // Relocate with valid file copies it into assets_dir and clears media_missing.
        let asset = copy_media_asset_from_path(&assets, &relocated_file).unwrap();
        relocate_media_in_snapshot(&mut snapshot, missing_id, asset).unwrap();
        assert!(!snapshot.service[1].media_missing);
        assert_eq!(snapshot.live.as_ref().unwrap().entry_id, song_id);
        assert_eq!(snapshot.blank_mode, lumenstage_core::BlankMode::Black);

        // Restore moved file on disk, mark missing, and verify retry succeeds.
        fs::write(&moved_file, b"restored-clip").unwrap();
        snapshot.service[1].media_path = Some(moved_file.to_string_lossy().into_owned());
        snapshot.service[1].media_missing = true;
        assert!(retry_media_in_snapshot(&mut snapshot, missing_id).unwrap());
        assert!(!snapshot.service[1].media_missing);

        // Omit advances preview past missing entry while keeping service, live, and blackout intact.
        snapshot.select_preview(missing_id, 0).unwrap();
        omit_media_in_snapshot(&mut snapshot, missing_id).unwrap();
        assert!(snapshot.service[1].media_missing);
        assert_eq!(snapshot.service.len(), 3);
        assert_eq!(snapshot.preview.as_ref().unwrap().entry_id, prepared_id);
        assert_eq!(snapshot.live.as_ref().unwrap().entry_id, song_id);
        assert_eq!(snapshot.blank_mode, lumenstage_core::BlankMode::Black);

        fs::remove_dir_all(&root).unwrap();
    }
}
