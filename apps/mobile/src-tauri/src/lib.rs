use lumenstage_core::{
    rehearsal::{EditableSong, ImportSummary, RehearsalLibrary, Setlist, MAX_IMPORT_BYTES},
    EntityId, Song,
};
use proyecta_songbook_store::SongbookStore;
use serde::Serialize;
use std::{net::IpAddr, sync::Mutex, time::Duration};
use tauri::{Manager, State};

struct MobileStore(Mutex<SongbookStore>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportedLibrary {
    library: RehearsalLibrary,
    summary: ImportSummary,
}

#[tauri::command]
fn get_mobile_library(store: State<'_, MobileStore>) -> Result<RehearsalLibrary, String> {
    store
        .0
        .lock()
        .map_err(|_| "No se pudo abrir la biblioteca")?
        .load()
}

#[tauri::command]
fn save_mobile_song(
    store: State<'_, MobileStore>,
    draft: EditableSong,
) -> Result<RehearsalLibrary, String> {
    store
        .0
        .lock()
        .map_err(|_| "No se pudo abrir la biblioteca")?
        .update(|library| library.save_editable_song(draft))
        .map(|(library, _)| library)
}

#[tauri::command]
fn delete_mobile_song(
    store: State<'_, MobileStore>,
    id: EntityId,
) -> Result<RehearsalLibrary, String> {
    store
        .0
        .lock()
        .map_err(|_| "No se pudo abrir la biblioteca")?
        .update(|library| library.delete_song(id))
        .map(|(library, _)| library)
}

#[tauri::command]
fn import_mobile_songs(
    store: State<'_, MobileStore>,
    content: String,
    filename: String,
) -> Result<ImportedLibrary, String> {
    let (library, summary) = store
        .0
        .lock()
        .map_err(|_| "No se pudo abrir la biblioteca")?
        .update(|library| library.import(&content, &filename))?;
    Ok(ImportedLibrary { library, summary })
}

#[tauri::command]
fn export_mobile_library(store: State<'_, MobileStore>) -> Result<String, String> {
    let library = store
        .0
        .lock()
        .map_err(|_| "No se pudo abrir la biblioteca")?
        .load()?;
    serde_json::to_string_pretty(&serde_json::json!({"formatVersion": 1, "songs": library.songs}))
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn save_mobile_setlist(
    store: State<'_, MobileStore>,
    setlist: Setlist,
) -> Result<RehearsalLibrary, String> {
    store
        .0
        .lock()
        .map_err(|_| "No se pudo abrir la biblioteca")?
        .update(|library| library.save_setlist(setlist))
        .map(|(library, _)| library)
}

#[tauri::command]
fn delete_mobile_setlist(
    store: State<'_, MobileStore>,
    id: EntityId,
) -> Result<RehearsalLibrary, String> {
    store
        .0
        .lock()
        .map_err(|_| "No se pudo abrir la biblioteca")?
        .update(|library| {
            library.setlists.retain(|setlist| setlist.id != id);
            Ok(())
        })
        .map(|(library, _)| library)
}

#[tauri::command]
fn mobile_rehearsal_view(
    store: State<'_, MobileStore>,
    id: EntityId,
    semitones: i8,
) -> Result<Song, String> {
    store
        .0
        .lock()
        .map_err(|_| "No se pudo abrir la biblioteca")?
        .load()?
        .rehearsal_view(id, semitones)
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
    import_mobile_songs(store, content, "proyecta.json".into())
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
            app.manage(MobileStore(Mutex::new(store)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_mobile_library, save_mobile_song, delete_mobile_song,
            import_mobile_songs, export_mobile_library, save_mobile_setlist, delete_mobile_setlist,
            mobile_rehearsal_view, download_mobile_songbook])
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
