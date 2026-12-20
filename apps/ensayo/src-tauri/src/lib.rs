#[cfg(not(mobile))]
use tauri_plugin_barcode_scanner as _;

mod backup;
mod lan;

use lan::{
    execute_remote_command, fetch_director, fetch_lan_snapshot, lan_http_client, navigate_director,
    parse_lan_link, parse_stage_songbook_url, remote_snapshot_from, summary_from_snapshot,
    viewer_snapshot_from, LanLinkSummary, LanRemoteSnapshot, LanRole, LanSessionStatus,
    LanSessionStore, LanViewerSnapshot, ParsedLanLink, RemoteControlCommand,
};
use lumenstage_core::{
    rehearsal::{EditableSong, ImportSummary, RehearsalLibrary, Setlist, MAX_IMPORT_BYTES},
    EntityId, Song,
};
use proyecta_songbook_store::{
    backup::{try_open_store_or_diagnose, StorageDiagnostic},
    cloud::LegacyRecoveryEntry,
    SongbookStore,
};

use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{Manager, State};

pub(crate) enum MobileStorageState {
    Ready(SongbookStore),
    Damaged(Box<StorageDiagnostic>),
}

struct MobileStore {
    state: Mutex<MobileStorageState>,
    syncing: AtomicBool,
    data_dir: PathBuf,
    backup_cancel: Arc<AtomicBool>,
}

impl MobileStore {
    fn with_ready<R>(
        &self,
        f: impl FnOnce(&SongbookStore) -> Result<R, String>,
    ) -> Result<R, String> {
        let guard = self
            .state
            .lock()
            .map_err(|_| "No se pudo abrir la biblioteca")?;
        match &*guard {
            MobileStorageState::Ready(db) => f(db),
            MobileStorageState::Damaged(diag) => Err(format!(
                "Almacenamiento en recuperación ({}): {}",
                diag.title, diag.message
            )),
        }
    }

    fn with_ready_mut<R>(
        &self,
        f: impl FnOnce(&mut SongbookStore) -> Result<R, String>,
    ) -> Result<R, String> {
        let mut guard = self
            .state
            .lock()
            .map_err(|_| "No se pudo abrir la biblioteca")?;
        match &mut *guard {
            MobileStorageState::Ready(db) => f(db),
            MobileStorageState::Damaged(diag) => Err(format!(
                "Almacenamiento en recuperación ({}): {}",
                diag.title, diag.message
            )),
        }
    }
}

struct SharedStore(Mutex<proyecta_songbook_store::collaboration::Collaboration>);
struct SyncGuard<'a>(&'a AtomicBool);
impl Drop for SyncGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}
fn start_sync(store: &MobileStore) -> Result<SyncGuard<'_>, String> {
    store
        .syncing
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .map_err(|_| "Ya hay una sincronización en curso")?;
    Ok(SyncGuard(&store.syncing))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportedLibrary {
    library: RehearsalLibrary,
    summary: ImportSummary,
}

fn merged_library(store: &MobileStore, shared: &SharedStore) -> Result<RehearsalLibrary, String> {
    let mut library = store.with_ready(|db| db.load())?;
    let official = shared
        .0
        .lock()
        .map_err(|_| "Almacén bloqueado")?
        .official_songs()?;
    library.songs = lumenstage_core::merge_official_songs(library.songs, official);
    Ok(library)
}

#[tauri::command]
fn get_mobile_library(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
) -> Result<RehearsalLibrary, String> {
    merged_library(&store, &shared)
}

#[tauri::command]
fn save_mobile_song(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
    draft: EditableSong,

    original: Option<Song>,
    expected_scope: Option<String>,
) -> Result<RehearsalLibrary, String> {
    if let Some(ref seen) = original {
        let mut library = RehearsalLibrary {
            songs: vec![seen.clone()],
            setlists: vec![],
        };
        let id = library.save_editable_song(draft.clone())?;
        let song = library
            .songs
            .iter()
            .find(|song| song.id == id)
            .ok_or("Canción no válida")?;
        let staged = shared
            .0
            .lock()
            .map_err(|_| "Almacén bloqueado")?
            .stage_seen_song(song, Some(seen), expected_scope.as_deref())?;
        if staged {
            return merged_library(&store, &shared);
        }
    }

    {
        store.with_ready_mut(|db| db.update(|library| library.save_editable_song(draft)))?;
    }
    merged_library(&store, &shared)
}

#[tauri::command]
fn delete_mobile_song(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
    id: EntityId,
) -> Result<RehearsalLibrary, String> {
    {
        store.with_ready_mut(|db| db.update(|library| library.delete_song(id)))?;
    }
    merged_library(&store, &shared)
}

#[tauri::command]
fn import_mobile_songs(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
    content: String,
    filename: String,
) -> Result<ImportedLibrary, String> {
    let summary = {
        store
            .with_ready_mut(|db| db.update(|library| library.import(&content, &filename)))?
            .1
    };
    let library = merged_library(&store, &shared)?;
    Ok(ImportedLibrary { library, summary })
}

#[tauri::command]
fn export_mobile_library(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
) -> Result<String, String> {
    let library = merged_library(&store, &shared)?;
    serde_json::to_string_pretty(&serde_json::json!({"formatVersion": 1, "songs": library.songs}))
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn save_mobile_setlist(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
    setlist: Setlist,
) -> Result<RehearsalLibrary, String> {
    let official = shared
        .0
        .lock()
        .map_err(|_| "Almacén bloqueado")?
        .official_songs()?;
    {
        store.with_ready_mut(|db| {
            db.update(|library| {
                let mut check = RehearsalLibrary {
                    songs: lumenstage_core::merge_official_songs(
                        library.songs.clone(),
                        official.clone(),
                    ),
                    setlists: library.setlists.clone(),
                };
                check.save_setlist(setlist)?;
                library.setlists = check.setlists;
                Ok(())
            })
        })?;
    }
    merged_library(&store, &shared)
}

#[tauri::command]
fn delete_mobile_setlist(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
    id: EntityId,
) -> Result<RehearsalLibrary, String> {
    {
        store.with_ready_mut(|db| {
            db.update(|library| {
                library.setlists.retain(|setlist| setlist.id != id);
                Ok(())
            })
        })?;
    }
    merged_library(&store, &shared)
}

#[tauri::command]
fn mobile_rehearsal_view(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
    id: EntityId,
    semitones: i8,
) -> Result<Song, String> {
    merged_library(&store, &shared)?.rehearsal_view(id, semitones)
}

#[tauri::command]
fn get_legacy_recovery(store: State<'_, MobileStore>) -> Result<Vec<LegacyRecoveryEntry>, String> {
    store.with_ready(|db| db.legacy_recovery())
}

async fn fetch_songbook(url: reqwest::Url) -> Result<String, String> {
    let client = lan_http_client(12)?;
    let mut response = client.get(url).send().await.map_err(|_| "No se pudo conectar. Abre Proyecta y activa LAN en el PC; ambos dispositivos deben estar en la misma red")?;
    if !response.status().is_success() {
        return Err(match response.status().as_u16() {
            403 => "El enlace ha caducado. Copia de nuevo el enlace de Escenario del PC",
            404 => "Actualiza Proyecta en el PC: esta versión todavía no comparte el cancionero",
            _ => "El PC no pudo enviar el cancionero",
        }
        .into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Se interrumpió la descarga; no se ha importado nada")?
    {
        if bytes.len() + chunk.len() > MAX_IMPORT_BYTES {
            return Err("El cancionero supera el límite de 16 MB".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    String::from_utf8(bytes).map_err(|_| "El PC no devolvió un cancionero válido".into())
}

#[tauri::command]
async fn download_mobile_songbook(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
    url: String,
) -> Result<ImportedLibrary, String> {
    let url = parse_stage_songbook_url(&url)?;
    let content = fetch_songbook(url).await?;
    import_mobile_songs(store, shared, content, "proyecta.json".into())
}

#[tauri::command]
fn inspect_lan_link(url: String) -> Result<LanLinkSummary, String> {
    let parsed = parse_lan_link(&url)?;
    Ok(LanLinkSummary {
        role: parsed.role,
        host_label: parsed.host_label,
    })
}

#[tauri::command]
async fn connect_lan_session(
    lan: State<'_, LanSessionStore>,
    url: String,
) -> Result<LanSessionStatus, String> {
    let parsed = parse_lan_link(&url)?;
    let director = if parsed.role == LanRole::Director {
        Some(fetch_director(&parsed, true).await?)
    } else {
        None
    };
    let snapshot = if let Some(current) = director.as_ref() {
        current.snapshot.clone()
    } else {
        fetch_lan_snapshot(&parsed).await?
    };
    let status = summary_from_snapshot(&parsed, &snapshot);
    let mut guard = lan
        .0
        .lock()
        .map_err(|_| "No se pudo guardar la sesión LAN".to_owned())?;
    *guard = Some((parsed, status.clone()));
    *lan.1.lock().map_err(|_| "Dirección bloqueada")? = director;
    Ok(status)
}

#[tauri::command]
fn get_lan_session(lan: State<'_, LanSessionStore>) -> Result<Option<LanSessionStatus>, String> {
    let guard = lan
        .0
        .lock()
        .map_err(|_| "No se pudo consultar la sesión LAN".to_owned())?;
    Ok(guard.as_ref().map(|(_, status)| status.clone()))
}

#[tauri::command]
fn disconnect_lan_session(lan: State<'_, LanSessionStore>) -> Result<(), String> {
    let mut guard = lan
        .0
        .lock()
        .map_err(|_| "No se pudo cerrar la sesión LAN".to_owned())?;
    *guard = None;
    *lan.1.lock().map_err(|_| "Dirección bloqueada")? = None;
    Ok(())
}

#[tauri::command]
async fn download_from_lan_session(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
    lan: State<'_, LanSessionStore>,
) -> Result<ImportedLibrary, String> {
    let songbook_url = {
        let guard = lan
            .0
            .lock()
            .map_err(|_| "No se pudo consultar la sesión LAN".to_owned())?;
        let (parsed, _): &(ParsedLanLink, LanSessionStatus) = guard
            .as_ref()
            .ok_or_else(|| "No hay ninguna sesión LAN conectada".to_owned())?;
        parsed.songbook_url()?
    };
    let content = fetch_songbook(songbook_url).await?;
    import_mobile_songs(store, shared, content, "proyecta.json".into())
}

fn require_remote_link(lan: &State<'_, LanSessionStore>) -> Result<ParsedLanLink, String> {
    let guard = lan
        .0
        .lock()
        .map_err(|_| "No se pudo consultar la sesión LAN".to_owned())?;
    let (parsed, _) = guard
        .as_ref()
        .ok_or_else(|| "No hay ninguna sesión de control conectada".to_owned())?;
    if parsed.role == LanRole::Stage {
        return Err("El enlace conectado es de solo lectura (Escenario); escanea el QR de Control para operar Proyecta".into());
    }
    Ok(parsed.clone())
}

fn update_lan_summary(
    lan: &State<'_, LanSessionStore>,
    parsed: &ParsedLanLink,
    snapshot: &lumenstage_core::AppSnapshot,
) {
    if let Ok(mut guard) = lan.0.lock() {
        if let Some((current, status)) = guard.as_mut() {
            if current == parsed {
                *status = summary_from_snapshot(parsed, snapshot);
            }
        }
    }
}

#[tauri::command]
async fn get_lan_remote_state(
    lan: State<'_, LanSessionStore>,
) -> Result<LanRemoteSnapshot, String> {
    let parsed = require_remote_link(&lan)?;
    let snapshot = if parsed.role == LanRole::Director {
        let fetched = fetch_director(&parsed, false).await;
        if require_remote_link(&lan)? != parsed {
            return Err("La sesión LAN cambió".into());
        }
        let mut local = lan.1.lock().map_err(|_| "Dirección bloqueada")?;
        match fetched {
            Ok(mut current) => {
                if !current.stopped {
                    current.connection_epoch = local
                        .as_ref()
                        .filter(|old| old.session_id == current.session_id)
                        .and_then(|old| old.connection_epoch);
                }
                let snapshot = current.snapshot.clone();
                *local = Some(current);
                snapshot
            }
            Err(error) => {
                *local = None;
                return Err(error);
            }
        }
    } else {
        fetch_lan_snapshot(&parsed).await?
    };
    update_lan_summary(&lan, &parsed, &snapshot);
    let mut view = remote_snapshot_from(&parsed, snapshot);
    if parsed.role == LanRole::Director {
        view.director_ready = Some(
            lan.1
                .lock()
                .map_err(|_| "Dirección bloqueada")?
                .as_ref()
                .is_some_and(|state| !state.stopped && state.connection_epoch.is_some()),
        );
    }
    Ok(view)
}

#[tauri::command]
async fn reconnect_lan_director(
    lan: State<'_, LanSessionStore>,
) -> Result<LanRemoteSnapshot, String> {
    let parsed = require_remote_link(&lan)?;
    let current = fetch_director(&parsed, true).await?;
    if require_remote_link(&lan)? != parsed {
        return Err("La sesión LAN cambió".into());
    }
    let mut view = remote_snapshot_from(&parsed, current.snapshot.clone());
    view.director_ready = Some(!current.stopped && current.connection_epoch.is_some());
    *lan.1.lock().map_err(|_| "Dirección bloqueada")? = Some(current);
    Ok(view)
}

#[tauri::command]
async fn send_lan_control(
    lan: State<'_, LanSessionStore>,
    command: RemoteControlCommand,
    expected_revision: Option<String>,
) -> Result<LanRemoteSnapshot, String> {
    let parsed = require_remote_link(&lan)?;
    if parsed.role == LanRole::Director {
        let state = lan
            .1
            .lock()
            .map_err(|_| "Dirección bloqueada")?
            .clone()
            .ok_or("Vuelve a conectar el mando de dirección")?;
        let revision = expected_revision.ok_or("Falta la revisión de la orden")?;
        if let Err(error) = navigate_director(&parsed, &state, command, &revision).await {
            if require_remote_link(&lan)? == parsed
                && matches!(
                    error.as_str(),
                    "Se perdió la conexión de dirección LAN"
                        | "Vuelve a conectar el mando de dirección"
                )
            {
                *lan.1.lock().map_err(|_| "Dirección bloqueada")? = None;
            }
            return Err(error);
        }
        return get_lan_remote_state(lan).await;
    }
    let snapshot = execute_remote_command(&parsed, command).await?;
    update_lan_summary(&lan, &parsed, &snapshot);
    Ok(remote_snapshot_from(&parsed, snapshot))
}

#[tauri::command]
async fn get_lan_viewer_state(
    lan: State<'_, LanSessionStore>,
) -> Result<LanViewerSnapshot, String> {
    let parsed = {
        let guard = lan
            .0
            .lock()
            .map_err(|_| "No se pudo consultar la sesión LAN".to_owned())?;
        let (parsed, _) = guard
            .as_ref()
            .ok_or_else(|| "No hay ninguna sesión de proyección conectada".to_owned())?;
        parsed.clone()
    };
    let snapshot = fetch_lan_snapshot(&parsed).await?;
    update_lan_summary(&lan, &parsed, &snapshot);
    Ok(viewer_snapshot_from(&parsed, snapshot))
}

#[tauri::command]
async fn shared_action(
    window: tauri::WebviewWindow,
    shared: State<'_, SharedStore>,
    store: State<'_, MobileStore>,
    request: proyecta_songbook_store::collaboration::Command,
) -> Result<serde_json::Value, String> {
    if window.label() != "main" {
        return Err("Perfil privado del dispositivo".into());
    }
    let request = match request {
        proyecta_songbook_store::collaboration::Command::OpenDeviceProfiles => {
            let mut collab = shared.0.lock().map_err(|_| "Almacén bloqueado")?;
            collab.open_device_profiles()?;
            return collab.restore_device_profile(true);
        }
        proyecta_songbook_store::collaboration::Command::MigrateDeviceProfiles { phrase } => {
            return shared
                .0
                .lock()
                .map_err(|_| "Almacén bloqueado")?
                .migrate_device_profiles(phrase);
        }
        other => other,
    };
    if let proyecta_songbook_store::collaboration::Command::SyncLocalSongbook { scope } = &request {
        let _guard = start_sync(&store)?;
        let songs = store.with_ready(|db| db.load())?.songs;
        return shared
            .0
            .lock()
            .map_err(|_| "Almacén bloqueado")?
            .sync_local_songbook(&songs, scope.as_deref());
    }
    let result = proyecta_songbook_store::collaboration::dispatch(&shared.0, request).await?;
    let _ = proyecta_songbook_store::backup::relink_detached_variants_in_store(
        &store.data_dir,
        &store.data_dir.join("songbook.sqlite3"),
    );
    Ok(result)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init());
    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_barcode_scanner::init());
    builder
        .setup(|app| {
            let directory = app.path().app_data_dir()?;
            std::fs::create_dir_all(&directory)?;
            let db_path = directory.join("songbook.sqlite3");
            let storage_state = match try_open_store_or_diagnose(&directory, &db_path) {
                Ok(mut store) => {
                    store.retire_direct_transport().map_err(std::io::Error::other)?;
                    backup::maybe_run_mobile_startup_auto_backup(&directory, &db_path);
                    MobileStorageState::Ready(store)
                }
                Err(diag) => MobileStorageState::Damaged(diag),
            };
            app.manage(MobileStore {
                state: Mutex::new(storage_state),
                syncing: AtomicBool::new(false),
                data_dir: directory.clone(),
                backup_cancel: Arc::new(AtomicBool::new(false)),
            });
            app.manage(SharedStore(Mutex::new(proyecta_songbook_store::collaboration::Collaboration::new(directory))));
            app.manage(LanSessionStore::default());
            let window = app.config().app.windows.iter().find(|window| window.label == "main")
                .ok_or_else(|| std::io::Error::other("Falta la configuración de la ventana principal"))?;
            tauri::WebviewWindowBuilder::from_config(app, window)?.build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![shared_action, get_mobile_library, save_mobile_song, delete_mobile_song,
            import_mobile_songs, export_mobile_library, save_mobile_setlist, delete_mobile_setlist,
            mobile_rehearsal_view, download_mobile_songbook, inspect_lan_link, connect_lan_session,
            get_lan_session, disconnect_lan_session, download_from_lan_session, get_lan_remote_state,
            send_lan_control, reconnect_lan_director, get_lan_viewer_state, get_legacy_recovery,
            backup::backup_storage_status, backup::backup_retry_open, backup::backup_recover_fresh,
            backup::backup_recover_from_bytes, backup::backup_recover_from_local,
            backup::backup_list_local, backup::backup_read_local_bytes, backup::backup_create_bytes,
            backup::backup_cancel, backup::backup_inspect_bytes, backup::backup_preview_bytes,
            backup::backup_restore_bytes, backup::backup_list_detached,
            backup::backup_promote_detached, backup::backup_relink_detached])
        .run(tauri::generate_context!())
        .expect("No se pudo iniciar Proyecta Ensayo; conserva los datos de la aplicación para recuperarlos");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn songbook_download_enforces_streaming_size_limit() {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::thread;

        for size in [MAX_IMPORT_BYTES, MAX_IMPORT_BYTES + 1] {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let addr = listener.local_addr().unwrap();
            let server = thread::spawn(move || {
                let (mut stream, _) = listener.accept().unwrap();
                let mut request = [0; 4096];
                let _ = stream.read(&mut request).unwrap();
                write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nContent-Length: {size}\r\nConnection: close\r\n\r\n"
                )
                .unwrap();
                let chunk = [b'a'; 8192];
                let mut remaining = size;
                while remaining > 0 {
                    let len = remaining.min(chunk.len());
                    if stream.write_all(&chunk[..len]).is_err() {
                        break;
                    }
                    remaining -= len;
                }
            });
            let result = tauri::async_runtime::block_on(fetch_songbook(
                format!("http://{addr}/api/songbook").parse().unwrap(),
            ));
            server.join().unwrap();
            if size == MAX_IMPORT_BYTES {
                assert_eq!(result.unwrap().len(), MAX_IMPORT_BYTES);
            } else {
                assert_eq!(
                    result.unwrap_err(),
                    "El cancionero supera el límite de 16 MB"
                );
            }
        }
    }

    #[test]
    fn lan_download_only_accepts_local_stage_links() {
        let key = "0123456789abcdef0123456789abcdef";
        assert_eq!(
            parse_stage_songbook_url(&format!("http://192.168.1.3:8080/?role=stage&key={key}"))
                .unwrap()
                .path(),
            "/api/songbook"
        );
        for host in [
            "https://192.168.1.3",
            "http://example.com",
            "http://8.8.8.8",
            "http://user@192.168.1.3",
        ] {
            assert!(parse_stage_songbook_url(&format!("{host}/?role=stage&key={key}")).is_err());
        }
        assert!(
            parse_stage_songbook_url(&format!("http://192.168.1.3/?role=remote&key={key}"))
                .is_err()
        );
    }
}
