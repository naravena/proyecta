use std::{fs, path::PathBuf, sync::Mutex};

mod lan;

use lumenstage_core::{
    AlertDestination, AlertMessage, AppSnapshot, EntityId, ServiceFile, SongDraft,
};
use serde::Deserialize;
use tauri::{
    webview::WebviewWindowBuilder,
    AppHandle, Emitter, Manager, RunEvent, State, WebviewUrl,
};
use uuid::Uuid;

struct AppStore {
    snapshot: Mutex<AppSnapshot>,
    data_file: PathBuf,
    lan_server: Mutex<Option<lan::LanServer>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CustomTextDraft {
    title: String,
    body: String,
}

fn persist_snapshot(store: &AppStore) -> Result<AppSnapshot, String> {
    let snapshot = store.snapshot.lock().map_err(|_| "El estado de la app quedó bloqueado".to_owned())?.clone();
    let data = serde_json::to_vec_pretty(&snapshot).map_err(|error| error.to_string())?;
    fs::write(&store.data_file, data).map_err(|error| format!("No se pudieron guardar los datos: {error}"))?;
    Ok(snapshot)
}

fn commit(app: &AppHandle, store: &AppStore) -> Result<AppSnapshot, String> {
    let snapshot = persist_snapshot(store)?;
    app.emit("engine-state", snapshot.clone()).map_err(|error| error.to_string())?;
    Ok(snapshot)
}

#[tauri::command]
fn get_snapshot(store: State<'_, AppStore>) -> Result<AppSnapshot, String> {
    store.snapshot.lock().map(|state| state.clone()).map_err(|_| "El estado de la app quedó bloqueado".to_owned())
}

#[tauri::command]
fn split_lyrics(text: String) -> Vec<lumenstage_core::Slide> {
    lumenstage_core::split_lyrics(&text)
}

#[tauri::command]
fn save_song(app: AppHandle, store: State<'_, AppStore>, draft: SongDraft) -> Result<AppSnapshot, String> {
    store.snapshot.lock().map_err(|_| "El estado de la app quedó bloqueado".to_owned())?.upsert_song(draft)?;
    commit(&app, &store)
}

#[tauri::command]
fn add_demo_song(app: AppHandle, store: State<'_, AppStore>) -> Result<AppSnapshot, String> {
    let mut snapshot = store.snapshot.lock().map_err(|_| "State lock poisoned".to_owned())?;
    let exists = snapshot.songs.iter().any(|song| song.title == "Cuando amanece" && (song.author == "LumenStage Demo" || song.author == "Proyecta Demo"));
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
        })?;
    }
    drop(snapshot);
    commit(&app, &store)
}

#[tauri::command]
fn delete_song(app: AppHandle, store: State<'_, AppStore>, id: EntityId) -> Result<AppSnapshot, String> {
    let mut snapshot = store.snapshot.lock().map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
    snapshot.songs.retain(|song| song.id != id);
    snapshot.version = snapshot.version.saturating_add(1);
    drop(snapshot);
    commit(&app, &store)
}

#[tauri::command]
fn create_service(app: AppHandle, store: State<'_, AppStore>) -> Result<AppSnapshot, String> {
    {
        let mut snapshot = store.snapshot.lock().map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
        snapshot.service.clear();
        snapshot.preview = None;
        snapshot.live = None;
        snapshot.alert = None;
        snapshot.version = snapshot.version.saturating_add(1);
    }
    commit(&app, &store)
}

#[tauri::command]
fn add_song_to_service(app: AppHandle, store: State<'_, AppStore>, id: EntityId) -> Result<AppSnapshot, String> {
    store.snapshot.lock().map_err(|_| "El estado de la app quedó bloqueado".to_owned())?.add_song(id)?;
    commit(&app, &store)
}

#[tauri::command]
fn add_custom_text(app: AppHandle, store: State<'_, AppStore>, draft: CustomTextDraft) -> Result<AppSnapshot, String> {
    store.snapshot.lock().map_err(|_| "El estado de la app quedó bloqueado".to_owned())?.add_custom_text(draft.title, draft.body)?;
    commit(&app, &store)
}

#[tauri::command]
fn move_service_entry(app: AppHandle, store: State<'_, AppStore>, id: EntityId, delta: isize) -> Result<AppSnapshot, String> {
    store.snapshot.lock().map_err(|_| "El estado de la app quedó bloqueado".to_owned())?.move_service_entry(id, delta)?;
    commit(&app, &store)
}

#[tauri::command]
fn remove_service_entry(app: AppHandle, store: State<'_, AppStore>, id: EntityId) -> Result<AppSnapshot, String> {
    store.snapshot.lock().map_err(|_| "El estado de la app quedó bloqueado".to_owned())?.remove_service_entry(id);
    commit(&app, &store)
}

#[tauri::command]
fn update_service_notes(app: AppHandle, store: State<'_, AppStore>, id: EntityId, notes: String) -> Result<AppSnapshot, String> {
    {
        let mut snapshot = store.snapshot.lock().map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
        let entry = snapshot.service.iter_mut().find(|entry| entry.id == id).ok_or_else(|| "No se encontró el elemento".to_owned())?;
        entry.notes = notes;
        snapshot.version = snapshot.version.saturating_add(1);
    }
    commit(&app, &store)
}

#[tauri::command]
fn select_preview(app: AppHandle, store: State<'_, AppStore>, id: EntityId, slide_index: usize) -> Result<AppSnapshot, String> {
    store.snapshot.lock().map_err(|_| "El estado de la app quedó bloqueado".to_owned())?.select_preview(id, slide_index)?;
    commit(&app, &store)
}

#[tauri::command]
fn go_live(app: AppHandle, store: State<'_, AppStore>) -> Result<AppSnapshot, String> {
    store.snapshot.lock().map_err(|_| "El estado de la app quedó bloqueado".to_owned())?.go_live()?;
    commit(&app, &store)
}

#[tauri::command]
fn step_live(app: AppHandle, store: State<'_, AppStore>, delta: isize) -> Result<AppSnapshot, String> {
    store.snapshot.lock().map_err(|_| "El estado de la app quedó bloqueado".to_owned())?.step_live(delta);
    commit(&app, &store)
}

#[tauri::command]
fn set_blank(app: AppHandle, store: State<'_, AppStore>, blank: bool) -> Result<AppSnapshot, String> {
    {
        let mut snapshot = store.snapshot.lock().map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
        snapshot.set_blank_mode(blank);
    }
    commit(&app, &store)
}

#[tauri::command]
fn send_alert(app: AppHandle, store: State<'_, AppStore>, text: String, destination: AlertDestination) -> Result<AppSnapshot, String> {
    let message = text.trim();
    if message.is_empty() { return Err("Escribe el aviso antes de enviarlo".into()); }
    {
        let mut snapshot = store.snapshot.lock().map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
        snapshot.alert = Some(AlertMessage { id: Uuid::new_v4(), text: message.to_owned(), destination });
        snapshot.version = snapshot.version.saturating_add(1);
    }
    commit(&app, &store)
}

#[tauri::command]
fn clear_alert(app: AppHandle, store: State<'_, AppStore>) -> Result<AppSnapshot, String> {
    {
        let mut snapshot = store.snapshot.lock().map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
        snapshot.alert = None;
        snapshot.version = snapshot.version.saturating_add(1);
    }
    commit(&app, &store)
}

#[tauri::command]
fn save_service_as(store: State<'_, AppStore>) -> Result<Option<String>, String> {
    let Some(path) = rfd::FileDialog::new().add_filter("Servicio Proyecta", &["lumen"]).set_file_name("servicio.lumen").save_file() else { return Ok(None); };
    let snapshot = store.snapshot.lock().map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
    let file = ServiceFile { format_version: 1, service: snapshot.service.clone() };
    let bytes = serde_json::to_vec_pretty(&file).map_err(|error| error.to_string())?;
    fs::write(&path, bytes).map_err(|error| error.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
fn open_service_dialog(app: AppHandle, store: State<'_, AppStore>) -> Result<Option<AppSnapshot>, String> {
    let Some(path) = rfd::FileDialog::new().add_filter("Servicio Proyecta", &["lumen", "json"]).pick_file() else { return Ok(None); };
    let bytes = fs::read(path).map_err(|error| error.to_string())?;
    let file: ServiceFile = serde_json::from_slice(&bytes).map_err(|error| format!("El archivo no es un servicio Proyecta válido: {error}"))?;
    {
        let mut snapshot = store.snapshot.lock().map_err(|_| "El estado de la app quedó bloqueado".to_owned())?;
        snapshot.service = file.service;
        snapshot.preview = None;
        snapshot.live = None;
        snapshot.alert = None;
        snapshot.version = snapshot.version.saturating_add(1);
    }
    commit(&app, &store).map(Some)
}

#[tauri::command]
async fn open_projector(app: AppHandle) -> Result<(), String> {
    if app.get_webview_window("projector").is_some() { return Ok(()); }
    let monitors = app.available_monitors().map_err(|error| error.to_string())?;
    let primary = app.primary_monitor().map_err(|error| error.to_string())?;
    let monitor = monitors.iter().find(|candidate| primary.as_ref().is_some_and(|p| p.position() != candidate.position()))
        .or_else(|| monitors.first()).ok_or_else(|| "Windows no detectó ningún monitor".to_owned())?;
    let position = monitor.position();
    let size = monitor.size();
    let scale = monitor.scale_factor();
    let has_second = primary.as_ref().is_some_and(|p| p.position() != monitor.position());
    let builder = WebviewWindowBuilder::new(&app, "projector", WebviewUrl::App("index.html".into()))
        .title("Proyecta — Proyección")
        .decorations(false)
        .position(position.x as f64 / scale, position.y as f64 / scale)
        .inner_size(size.width as f64 / scale, size.height as f64 / scale)
        .fullscreen(has_second);
    builder.build().map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
fn close_projector(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("projector") {
        window.close().map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn open_stage_window(app: AppHandle) -> Result<(), String> {
    if app.get_webview_window("stage").is_some() { return Ok(()); }
    WebviewWindowBuilder::new(&app, "stage", WebviewUrl::App("index.html".into()))
        .title("Proyecta — Escenario")
        .inner_size(1180.0, 760.0)
        .build()
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
fn start_lan(app: AppHandle, store: State<'_, AppStore>) -> Result<lan::LanInfo, String> {
    lan::start(app, &store)
}

#[tauri::command]
fn stop_lan(store: State<'_, AppStore>) -> Result<lan::LanInfo, String> {
    lan::stop(&store)
}

#[tauri::command]
fn get_lan_status(store: State<'_, AppStore>) -> Result<lan::LanInfo, String> {
    lan::status(&store)
}

pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            fs::create_dir_all(&data_dir)?;
            let data_file = data_dir.join("library.json");
            let snapshot = fs::read(&data_file)
                .ok()
                .and_then(|bytes| serde_json::from_slice::<AppSnapshot>(&bytes).ok())
                .unwrap_or_default();
            app.manage(AppStore { snapshot: Mutex::new(snapshot), data_file, lan_server: Mutex::new(None) });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_snapshot, split_lyrics, save_song, add_demo_song, delete_song,
            create_service, add_song_to_service, add_custom_text,
            move_service_entry, remove_service_entry, update_service_notes,
            select_preview, go_live, step_live, set_blank, send_alert, clear_alert,
            save_service_as, open_service_dialog, open_projector, close_projector, open_stage_window,
            start_lan, stop_lan, get_lan_status
        ])
        .build(tauri::generate_context!())
        .expect("No se pudo iniciar Proyecta");
    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Some(store) = handle.try_state::<AppStore>() {
                let _ = lan::stop(&store);
            }
        }
    });
}
