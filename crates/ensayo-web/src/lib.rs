//! Browser adapter only: all musical rules remain in the shared domain.
use lumenstage_core::rehearsal::{EditableSong, RehearsalLibrary, Setlist};
use serde_json::{json, Value};
use wasm_bindgen::prelude::*;

fn dispatch(input: &str) -> Result<Value, String> {
    let request: Value = serde_json::from_str(input).map_err(|e| e.to_string())?;
    let mut library: RehearsalLibrary =
        serde_json::from_value(request["library"].clone()).map_err(|e| e.to_string())?;
    let args = &request["args"];
    let decode = |key: &str| args.get(key).cloned().ok_or_else(|| format!("Falta {key}"));
    let result = match request["command"].as_str().unwrap_or_default() {
        "variant_view" => {
            let song = serde_json::from_value(decode("song")?).map_err(|e| e.to_string())?;
            let sections: Vec<_> =
                serde_json::from_value(decode("sections")?).map_err(|e| e.to_string())?;
            let base: Vec<_> =
                serde_json::from_value(decode("baseSections")?).map_err(|e| e.to_string())?;
            let music = serde_json::from_value(decode("music")?).map_err(|e| e.to_string())?;
            json!(lumenstage_core::catalog::catalog_reader(
                &song, &sections, &base, music
            )?)
        }
        "personal_view" => {
            let mut song: lumenstage_core::Song =
                serde_json::from_value(decode("song")?).map_err(|e| e.to_string())?;
            if let Some(target) = args["targetKey"].as_str() {
                song = lumenstage_core::rehearsal::song_in_key(&song, target)?;
            }
            let id = song.id;
            library.songs = vec![song];
            json!(library.rehearsal_view(
                id,
                serde_json::from_value(decode("semitones")?).map_err(|e| e.to_string())?
            )?)
        }
        "prepare_song" => {
            let chart = args["chart"].as_str().ok_or("Falta contenido")?;
            if chart.len() > 15000 {
                return Err("Canción demasiado grande".into());
            }
            let parsed = lumenstage_core::rehearsal::parse_chordpro(chart, "propuesta.cho")?;
            let mut song = if args["original"].is_object() {
                let mut original: lumenstage_core::Song =
                    serde_json::from_value(args["original"].clone()).map_err(|e| e.to_string())?;
                if args["id"]
                    .as_str()
                    .is_some_and(|id| id != original.id.to_string())
                {
                    return Err("La edición no corresponde a esta canción".into());
                }
                original.slides = parsed.slides;
                original.chords = if original.chords.is_empty() {
                    parsed.chords
                } else {
                    chart.into()
                };
                original
            } else {
                parsed
            };
            song.title = args["title"].as_str().ok_or("Falta título")?.into();
            song.key = args["key"].as_str().ok_or("Falta tonalidad")?.into();
            if song.title.trim().is_empty() || song.slides.iter().all(|s| s.body.trim().is_empty())
            {
                return Err("La canción necesita título y letra".into());
            }
            if !args["id"].is_null() {
                song.id = serde_json::from_value(args["id"].clone()).map_err(|e| e.to_string())?;
            }
            json!(song)
        }
        "save_mobile_song" => {
            let draft: EditableSong =
                serde_json::from_value(decode("draft")?).map_err(|e| e.to_string())?;
            library.save_editable_song(draft)?;
            json!(library)
        }
        "delete_mobile_song" => {
            library
                .delete_song(serde_json::from_value(decode("id")?).map_err(|e| e.to_string())?)?;
            json!(library)
        }
        "save_mobile_setlist" => {
            let setlist: Setlist =
                serde_json::from_value(decode("setlist")?).map_err(|e| e.to_string())?;
            library.save_setlist(setlist)?;
            json!(library)
        }
        "delete_mobile_setlist" => {
            let id =
                serde_json::from_value::<uuid::Uuid>(decode("id")?).map_err(|e| e.to_string())?;
            library.setlists.retain(|s| s.id != id);
            json!(library)
        }
        "import_mobile_songs" => {
            let summary = library.import(
                args["content"].as_str().ok_or("Falta contenido")?,
                args["filename"].as_str().ok_or("Falta nombre")?,
            )?;
            json!({"library":library,"summary":summary})
        }
        "mobile_rehearsal_view" => json!(library.rehearsal_view(
            serde_json::from_value(decode("id")?).map_err(|e| e.to_string())?,
            serde_json::from_value(decode("semitones")?).map_err(|e| e.to_string())?,
        )?),
        "export_mobile_library" => json!(serde_json::to_string_pretty(
            &json!({"formatVersion":1,"songs":library.songs})
        )
        .map_err(|e| e.to_string())?),
        _ => return Err("Comando musical no disponible".into()),
    };
    Ok(json!({"library":library,"result":result}))
}

#[wasm_bindgen]
pub fn execute(input: &str) -> String {
    match dispatch(input) {
        Ok(value) => value.to_string(),
        Err(error) => json!({"error":error}).to_string(),
    }
}

#[wasm_bindgen]
pub fn invitation_qr(text: &str) -> Result<String, JsError> {
    let code = qrcode::QrCode::new(text.as_bytes())
        .map_err(|_| JsError::new("El vínculo no cabe en un código QR"))?;
    Ok(code.render::<qrcode::render::svg::Color>().build())
}

#[wasm_bindgen]
pub fn backup_pack(
    request_json: &str,
    password: Option<String>,
    salt: Option<Vec<u8>>,
    seed: Option<Vec<u8>>,
) -> Result<Vec<u8>, JsError> {
    let parsed: Value =
        serde_json::from_str(request_json).map_err(|e| JsError::new(&e.to_string()))?;
    let backup_id: uuid::Uuid = serde_json::from_value(parsed["backupId"].clone())
        .map_err(|e| JsError::new(&e.to_string()))?;
    let app_version = parsed["appVersion"]
        .as_str()
        .unwrap_or(env!("CARGO_PKG_VERSION"))
        .to_string();
    let created_at_ms = parsed["createdAtMs"].as_u64().unwrap_or(0);
    let created_at_iso = parsed["createdAtIso"]
        .as_str()
        .unwrap_or("1970-01-01T00:00:00Z")
        .to_string();
    let platform_warnings: Vec<String> =
        serde_json::from_value(parsed["platformWarnings"].clone()).unwrap_or_default();
    let payload: lumenstage_core::backup::BackupPayload =
        serde_json::from_value(parsed["payload"].clone())
            .map_err(|e| JsError::new(&e.to_string()))?;
    let entropy = match (salt, seed) {
        (Some(s), Some(r)) if s.len() == 16 && r.len() == 32 => {
            let mut sb = [0u8; 16];
            let mut rb = [0u8; 32];
            sb.copy_from_slice(&s);
            rb.copy_from_slice(&r);
            Some(lumenstage_core::backup::BackupEntropy { salt: sb, seed: rb })
        }
        (None, None) => None,
        _ => return Err(JsError::new("Entropía criptográfica inválida")),
    };
    lumenstage_core::backup::pack_backup_archive(
        lumenstage_core::backup::BackupMetadataArgs {
            backup_id,
            app_version,
            created_at_ms,
            created_at_iso,
            source_platform: lumenstage_core::backup::BackupPlatform::EnsayoPwa,
            kind: lumenstage_core::backup::BackupKind::Manual,
            platform_warnings,
        },
        &payload,
        &[],
        password.as_deref().filter(|p| !p.is_empty()),
        entropy,
    )
    .map_err(|e| JsError::new(&e))
}

#[wasm_bindgen]
pub fn backup_inspect(archive: &[u8]) -> Result<String, JsError> {
    let manifest =
        lumenstage_core::backup::inspect_backup_archive(archive).map_err(|e| JsError::new(&e))?;
    serde_json::to_string(&manifest).map_err(|e| JsError::new(&e.to_string()))
}

#[wasm_bindgen]
pub fn backup_preview(
    local_json: &str,
    archive: &[u8],
    password: Option<String>,
    categories_json: &str,
) -> Result<String, JsError> {
    let local: lumenstage_core::backup::LocalRestoreState =
        serde_json::from_str(local_json).map_err(|e| JsError::new(&e.to_string()))?;
    let categories: lumenstage_core::backup::RestoreCategories =
        serde_json::from_str(categories_json).map_err(|e| JsError::new(&e.to_string()))?;
    let loaded = lumenstage_core::backup::unpack_backup_archive(
        archive,
        password.as_deref().filter(|p| !p.is_empty()),
    )
    .map_err(|e| JsError::new(&e))?;
    let preview = lumenstage_core::backup::build_restore_preview(
        &local,
        &loaded,
        lumenstage_core::backup::BackupPlatform::EnsayoPwa,
        &categories,
        &std::collections::BTreeSet::new(),
    );
    serde_json::to_string(&preview).map_err(|e| JsError::new(&e.to_string()))
}

#[wasm_bindgen]
pub fn backup_apply(
    local_json: &str,
    archive: &[u8],
    password: Option<String>,
    request_json: &str,
) -> Result<String, JsError> {
    let mut local: lumenstage_core::backup::LocalRestoreState =
        serde_json::from_str(local_json).map_err(|e| JsError::new(&e.to_string()))?;
    let request: lumenstage_core::backup::RestoreApplyRequest =
        serde_json::from_str(request_json).map_err(|e| JsError::new(&e.to_string()))?;
    let loaded = lumenstage_core::backup::unpack_backup_archive(
        archive,
        password.as_deref().filter(|p| !p.is_empty()),
    )
    .map_err(|e| JsError::new(&e))?;
    let outcome = lumenstage_core::backup::apply_restore_to_state(
        &mut local,
        &loaded,
        lumenstage_core::backup::BackupPlatform::EnsayoPwa,
        &request,
        &mut uuid::Uuid::new_v4,
    )
    .map_err(|e| JsError::new(&e))?;
    Ok(json!({ "state": local, "outcome": outcome }).to_string())
}

#[wasm_bindgen]
pub fn backup_promote_detached(local_json: &str, detached_id: &str) -> Result<String, JsError> {
    let mut local: lumenstage_core::backup::LocalRestoreState =
        serde_json::from_str(local_json).map_err(|e| JsError::new(&e.to_string()))?;
    let id = uuid::Uuid::parse_str(detached_id).map_err(|_| JsError::new("ID inválido"))?;
    let song = lumenstage_core::backup::promote_detached_variant_to_song(
        &mut local.songs,
        &mut local.detached_variants,
        id,
        uuid::Uuid::new_v4(),
    )
    .map_err(|e| JsError::new(&e))?;
    Ok(json!({ "state": local, "promotedSong": song }).to_string())
}

#[wasm_bindgen]
pub fn backup_relink_detached(
    local_json: &str,
    available_ids_json: &str,
) -> Result<String, JsError> {
    let mut local: lumenstage_core::backup::LocalRestoreState =
        serde_json::from_str(local_json).map_err(|e| JsError::new(&e.to_string()))?;
    let ids: std::collections::BTreeSet<uuid::Uuid> =
        serde_json::from_str(available_ids_json).map_err(|e| JsError::new(&e.to_string()))?;
    let relinked =
        lumenstage_core::backup::relink_detached_variants(&mut local.detached_variants, &ids);
    Ok(json!({ "state": local, "relinked": relinked }).to_string())
}

#[wasm_bindgen]
pub fn history_normalize_part(raw: &str) -> String {
    lumenstage_core::history::normalize_instrument_part(raw)
}

#[wasm_bindgen]
pub fn history_query(records_json: &str, filter_json: &str) -> Result<String, JsError> {
    let records: Vec<lumenstage_core::history::ConfirmedPerformance> =
        serde_json::from_str(records_json).map_err(|e| JsError::new(&e.to_string()))?;
    let filter: lumenstage_core::history::HistoryFilter = if filter_json.trim().is_empty() {
        Default::default()
    } else {
        serde_json::from_str(filter_json).map_err(|e| JsError::new(&e.to_string()))?
    };
    let page = lumenstage_core::history::query_confirmed_history(&records, &filter);
    serde_json::to_string(&page).map_err(|e| JsError::new(&e.to_string()))
}

#[wasm_bindgen]
pub fn history_stats(
    records_json: &str,
    catalog_json: &str,
    planned_json: &str,
    filter_json: &str,
    reference_local_date: Option<String>,
) -> Result<String, JsError> {
    let records: Vec<lumenstage_core::history::ConfirmedPerformance> =
        serde_json::from_str(records_json).map_err(|e| JsError::new(&e.to_string()))?;
    let catalog: Vec<lumenstage_core::history::CatalogSongSummary> =
        serde_json::from_str(catalog_json).map_err(|e| JsError::new(&e.to_string()))?;
    let planned: Vec<lumenstage_core::history::PlannedSetlistAppearance> =
        serde_json::from_str(planned_json).map_err(|e| JsError::new(&e.to_string()))?;
    let filter: lumenstage_core::history::HistoryFilter = if filter_json.trim().is_empty() {
        Default::default()
    } else {
        serde_json::from_str(filter_json).map_err(|e| JsError::new(&e.to_string()))?
    };
    let stats = lumenstage_core::history::compute_history_statistics(
        &records,
        &catalog,
        &planned,
        &filter,
        reference_local_date
            .as_deref()
            .filter(|d| !d.trim().is_empty()),
    );
    serde_json::to_string(&stats).map_err(|e| JsError::new(&e.to_string()))
}
