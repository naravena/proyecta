use lumenstage_core::{
    rehearsal::{EditableSong, ImportSummary, RehearsalLibrary, Setlist, MAX_IMPORT_BYTES},
    EntityId, Song,
};
use proyecta_songbook_store::{cloud::CloudStatus, SongbookStore};
use proyecta_turso_sync::{Cloud, WriteResult};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::{net::IpAddr, sync::Mutex, time::Duration};
use tauri::{Manager, State};

struct MobileStore(Mutex<SongbookStore>, AtomicBool);
struct SharedStore(Mutex<proyecta_songbook_store::collaboration::Collaboration>);
struct SyncGuard<'a>(&'a AtomicBool);
impl Drop for SyncGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}
fn start_sync(store: &MobileStore) -> Result<SyncGuard<'_>, String> {
    store
        .1
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .map_err(|_| "Ya hay una sincronización en curso")?;
    Ok(SyncGuard(&store.1))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CloudReport {
    library: RehearsalLibrary,
    status: CloudStatus,
    sent: usize,
    received: usize,
}
fn cloud_report(store: &MobileStore, sent: usize, received: usize) -> Result<CloudReport, String> {
    let db = store
        .0
        .lock()
        .map_err(|_| "No se pudo abrir la biblioteca")?;
    Ok(CloudReport {
        library: db.load()?,
        status: db.cloud_status()?,
        sent,
        received,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportedLibrary {
    library: RehearsalLibrary,
    summary: ImportSummary,
}

fn merged_library(store: &MobileStore, shared: &SharedStore) -> Result<RehearsalLibrary, String> {
    let mut library = store
        .0
        .lock()
        .map_err(|_| "No se pudo abrir la biblioteca")?
        .load()?;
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
    base_cloud_version: Option<i64>,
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
    let id = draft.id;
    {
        let mut db = store
            .0
            .lock()
            .map_err(|_| "No se pudo abrir la biblioteca")?;
        db.update_cloud_checked(
            |library| library.save_editable_song(draft),
            id.zip(base_cloud_version),
        )?;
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
        store
            .0
            .lock()
            .map_err(|_| "No se pudo abrir la biblioteca")?
            .update(|library| library.delete_song(id))?;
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
            .0
            .lock()
            .map_err(|_| "No se pudo abrir la biblioteca")?
            .update(|library| library.import(&content, &filename))?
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
        let mut db = store
            .0
            .lock()
            .map_err(|_| "No se pudo abrir la biblioteca")?;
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
        store
            .0
            .lock()
            .map_err(|_| "No se pudo abrir la biblioteca")?
            .update(|library| {
                library.setlists.retain(|setlist| setlist.id != id);
                Ok(())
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
fn get_cloud_status(store: State<'_, MobileStore>) -> Result<CloudStatus, String> {
    store
        .0
        .lock()
        .map_err(|_| "No se pudo abrir la biblioteca")?
        .cloud_status()
}

#[tauri::command]
async fn connect_cloud(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
    url: String,
    token: String,
    write_enabled: bool,
) -> Result<CloudReport, String> {
    let _guard = start_sync(&store)?;
    if write_enabled
        && shared
            .0
            .lock()
            .map_err(|_| "Almacén bloqueado")?
            .has_active()
    {
        return Err(
            "Bloquea primero el perfil HTTPS; los transportes no escriben simultáneamente".into(),
        );
    }
    let config = store
        .0
        .lock()
        .map_err(|_| "No se pudo abrir la biblioteca")?
        .candidate_cloud(url, token, write_enabled)?;
    tokio::time::timeout(Duration::from_secs(30), async {
        let cloud = Cloud::connect(config).await?;
        let remote = cloud.songs().await?;
        store
            .0
            .lock()
            .map_err(|_| "No se pudo abrir la biblioteca")?
            .accept_cloud(&cloud.config, &remote)?;
        cloud_report(&store, 0, remote.len())
    })
    .await
    .map_err(|_| {
        "Turso no respondió a tiempo. Se conservan las canciones del dispositivo.".to_owned()
    })?
}

#[tauri::command]
async fn sync_cloud(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
    push: bool,
) -> Result<CloudReport, String> {
    let _guard = start_sync(&store)?;
    if push
        && shared
            .0
            .lock()
            .map_err(|_| "Almacén bloqueado")?
            .has_active()
    {
        return Err(
            "El transporte heredado no puede enviar mientras hay un perfil HTTPS activo".into(),
        );
    }
    let config = store
        .0
        .lock()
        .map_err(|_| "No se pudo abrir la biblioteca")?
        .cloud_config()?
        .ok_or("Configura primero la conexión con Turso")?;
    tokio::time::timeout(Duration::from_secs(45), async {
        let cloud = Cloud::connect(config).await?;
        let mut sent = 0;
        if push && cloud.config.write_enabled {
            let pending = store
                .0
                .lock()
                .map_err(|_| "No se pudo abrir la biblioteca")?
                .pending_songs()?;
            for op in pending.into_iter().take(20) {
                match cloud.push_song(&op).await? {
                    WriteResult::Applied(record) => {
                        store
                            .0
                            .lock()
                            .map_err(|_| "No se pudo abrir la biblioteca")?
                            .acknowledge_cloud(&op, &record)?;
                        sent += 1;
                    }
                    WriteResult::Conflict(record) => store
                        .0
                        .lock()
                        .map_err(|_| "No se pudo abrir la biblioteca")?
                        .mark_cloud_conflict(op.song_id, record.as_ref())?,
                }
            }
        }
        let remote = cloud.songs().await?;
        store
            .0
            .lock()
            .map_err(|_| "No se pudo abrir la biblioteca")?
            .merge_cloud(&remote)?;
        cloud_report(&store, sent, remote.len())
    })
    .await
    .map_err(|_| {
        "La sincronización tardó demasiado. Los cambios pendientes se conservan para reintentar."
            .to_owned()
    })?
}

#[tauri::command]
fn disconnect_cloud(store: State<'_, MobileStore>) -> Result<CloudReport, String> {
    let _guard = start_sync(&store)?;
    store
        .0
        .lock()
        .map_err(|_| "No se pudo abrir la biblioteca")?
        .disconnect_cloud()?;
    cloud_report(&store, 0, 0)
}

#[tauri::command]
fn resolve_cloud_conflict(
    store: State<'_, MobileStore>,
    id: EntityId,
    keep_local: bool,
) -> Result<CloudReport, String> {
    let _guard = start_sync(&store)?;
    store
        .0
        .lock()
        .map_err(|_| "No se pudo abrir la biblioteca")?
        .resolve_cloud(id, keep_local)?;
    cloud_report(&store, 0, 0)
}

fn songbook_url(input: &str) -> Result<reqwest::Url, String> {
    let mut url =
        reqwest::Url::parse(input.trim()).map_err(|_| "Pega el enlace de Escenario de Proyecta")?;
    let ip = url
        .host_str()
        .and_then(|host| host.trim_matches(['[', ']']).parse::<IpAddr>().ok());
    let local = match ip {
        Some(IpAddr::V4(ip)) => ip.is_private() || ip.is_loopback() || ip.is_link_local(),
        Some(IpAddr::V6(ip)) => {
            ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local()
        }
        None => false,
    };
    let query: std::collections::HashMap<_, _> = url.query_pairs().into_owned().collect();
    let valid_key = query
        .get("key")
        .is_some_and(|key| key.len() == 32 && key.chars().all(|c| c.is_ascii_hexdigit()));
    if url.scheme() != "http"
        || !local
        || !url.username().is_empty()
        || url.password().is_some()
        || query.get("role").map(String::as_str) != Some("stage")
        || !valid_key
    {
        return Err("Usa el enlace de Escenario de la misma red local (role=stage), no el de control remoto".into());
    }
    url.set_path("/api/songbook");
    url.set_fragment(None);
    Ok(url)
}

#[tauri::command]
async fn download_mobile_songbook(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
    url: String,
) -> Result<ImportedLibrary, String> {
    let url = songbook_url(&url)?;
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|_| "No se pudo preparar la conexión local")?;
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
    let content = String::from_utf8(bytes).map_err(|_| "El PC no devolvió un cancionero válido")?;
    import_mobile_songs(store, shared, content, "proyecta.json".into())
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
            return shared
                .0
                .lock()
                .map_err(|_| "Almacén bloqueado")?
                .open_device_profiles();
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
        let songs = store
            .0
            .lock()
            .map_err(|_| "Biblioteca bloqueada")?
            .load()?
            .songs;
        return shared
            .0
            .lock()
            .map_err(|_| "Almacén bloqueado")?
            .sync_local_songbook(&songs, scope.as_deref());
    }
    // Same gate as legacy network requests: activation cannot race an old push.
    let activation = matches!(
        &request,
        proyecta_songbook_store::collaboration::Command::Activate { .. }
    );
    let _guard = if activation {
        Some(start_sync(&store)?)
    } else {
        None
    };
    if activation
        && store
            .0
            .lock()
            .map_err(|_| "Biblioteca bloqueada")?
            .cloud_status()?
            .write_enabled
    {
        return Err("Desactiva explícitamente los envíos Turso heredados antes de abrir un perfil HTTPS. Sus datos y credenciales se conservan".into());
    }
    proyecta_songbook_store::collaboration::dispatch(&shared.0, request).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let directory = app.path().app_data_dir()?;
            std::fs::create_dir_all(&directory)?;
            let store = SongbookStore::open(&directory.join("songbook.sqlite3")).map_err(std::io::Error::other)?;
            app.manage(MobileStore(Mutex::new(store),AtomicBool::new(false)));
            app.manage(SharedStore(Mutex::new(proyecta_songbook_store::collaboration::Collaboration::new(directory))));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![shared_action, get_mobile_library, save_mobile_song, delete_mobile_song,
            import_mobile_songs, export_mobile_library, save_mobile_setlist, delete_mobile_setlist,
            mobile_rehearsal_view, download_mobile_songbook, get_cloud_status, connect_cloud, sync_cloud, disconnect_cloud, resolve_cloud_conflict])
        .run(tauri::generate_context!())
        .expect("No se pudo iniciar Proyecta Ensayo; conserva los datos de la aplicación para recuperarlos");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lan_download_only_accepts_local_stage_links() {
        let key = "0123456789abcdef0123456789abcdef";
        assert_eq!(
            songbook_url(&format!("http://192.168.1.3:8080/?role=stage&key={key}"))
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
            assert!(songbook_url(&format!("{host}/?role=stage&key={key}")).is_err());
        }
        assert!(songbook_url(&format!("http://192.168.1.3/?role=remote&key={key}")).is_err());
    }
}
