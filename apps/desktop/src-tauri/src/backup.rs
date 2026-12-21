//! Desktop Tauri commands and helpers for S7.5 backup, selective restore, and recovery.
use crate::displays::Displays;
use crate::persistence::{DesktopPersistence, PersistenceState};
use crate::{merged_snapshot, notify_snapshot, AppStore};
use lumenstage_core::backup::{
    inspect_backup_archive, BackupKind, BackupManifest, BackupPlatform, BackupPreferences,
    BackupService, DetachedVariant, RestoreApplyRequest, RestoreCategories, RestorePreview,
    DEFAULT_MEDIA_THRESHOLD_BYTES,
};
use lumenstage_core::Song;
use proyecta_songbook_store::backup::{
    apply_backup_archive_to_store, create_backup_to_file, list_available_local_backups,
    load_detached_variants, maybe_create_auto_daily_backup, now_unix_ms,
    preview_backup_archive_for_store, promote_detached_variant_in_store,
    recover_quarantine_and_restore_backup, recover_quarantine_and_start_fresh,
    relink_detached_variants_in_store, BackupCreateOptions, BackupCreateResult, BackupExtraInputs,
    BackupMediaSource, LocalBackupSummary, NativeCurrentState, NativeRestoreOutcome,
    NativeRestorePaths, StorageDiagnostic,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Emitter, State};
use uuid::Uuid;

fn infer_mime(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("mp3") => "audio/mpeg",
        Some("wav") => "audio/wav",
        Some("ogg") => "audio/ogg",
        Some("m4a") => "audio/mp4",
        Some("flac") => "audio/flac",
        Some("mp4") => "video/mp4",
        Some("webm") => "video/webm",
        _ => "application/octet-stream",
    }
}

fn collect_media_sources_from_service(
    assets_dir: &Path,
    entries: &[lumenstage_core::ServiceEntry],
) -> Vec<BackupMediaSource> {
    let mut seen_paths = BTreeSet::new();
    let mut sources = Vec::new();
    let mut push_path = |raw: &Option<String>| {
        let Some(p_str) = raw.as_deref() else {
            return;
        };
        if p_str.is_empty() || p_str.starts_with("data:") || p_str.starts_with("asset:") {
            return;
        }
        let disk_path = PathBuf::from(p_str);
        if !disk_path.is_file() {
            return;
        }
        let key = disk_path.to_string_lossy().to_ascii_lowercase();
        if !seen_paths.insert(key) {
            return;
        }
        let name = disk_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("recurso.bin")
            .to_string();
        let relative_path = disk_path
            .strip_prefix(assets_dir)
            .ok()
            .map(|r| r.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|| name.clone());
        sources.push(BackupMediaSource {
            id: Uuid::new_v4(),
            relative_path,
            mime: infer_mime(&disk_path).into(),
            disk_path,
            name,
        });
    };

    for entry in entries {
        push_path(&entry.background_image);
        push_path(&entry.media_path);
        for slide in &entry.slides {
            push_path(&slide.image_path);
        }
    }
    sources
}

pub(super) fn build_desktop_extras(
    store: &AppStore,
    displays: &Displays,
    ui_prefs: Option<Value>,
) -> Result<BackupExtraInputs, String> {
    let snapshot = store
        .snapshot
        .lock()
        .map_err(|_| "El estado de la app quedó bloqueado")?
        .clone();
    let media_sources = collect_media_sources_from_service(&store.assets_dir, &snapshot.service);
    let service = if snapshot.service.is_empty() && snapshot.service_name.is_empty() {
        None
    } else {
        Some(BackupService {
            service_name: snapshot.service_name,
            service_date: snapshot.service_date,
            entries: snapshot.service,
            theme: snapshot.theme,
        })
    };
    let display_profiles = displays.export_profiles();
    let preferences = if ui_prefs.is_some() || !display_profiles.is_empty() {
        Some(BackupPreferences {
            desktop_ui: ui_prefs,
            ensayo_ui: None,
            display_profiles,
        })
    } else {
        None
    };
    Ok(BackupExtraInputs {
        service,
        media_sources,
        preferences,
    })
}

pub(super) fn maybe_run_startup_auto_backup(
    data_dir: &Path,
    snapshot: &lumenstage_core::AppSnapshot,
    displays: &Displays,
) {
    let db_path = data_dir.join("songbook.sqlite3");
    let display_profiles = displays.export_profiles();
    let extras = BackupExtraInputs {
        service: (!snapshot.service.is_empty()).then(|| BackupService {
            service_name: snapshot.service_name.clone(),
            service_date: snapshot.service_date.clone(),
            entries: snapshot.service.clone(),
            theme: snapshot.theme.clone(),
        }),
        media_sources: Vec::new(),
        preferences: (!display_profiles.is_empty()).then_some(BackupPreferences {
            desktop_ui: None,
            ensayo_ui: None,
            display_profiles,
        }),
    };
    let _ = maybe_create_auto_daily_backup(
        data_dir,
        &db_path,
        BackupPlatform::DesktopWindows,
        env!("CARGO_PKG_VERSION"),
        &extras,
        now_unix_ms(),
    );
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopBackupCreateArgs {
    pub target_path: Option<String>,
    #[serde(default = "default_true")]
    pub include_service: bool,
    #[serde(default = "default_true")]
    pub include_media: bool,
    pub media_max_bytes: Option<u64>,
    #[serde(default = "default_true")]
    pub include_preferences: bool,
    pub password: Option<String>,
    pub ui_preferences: Option<Value>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopBackupPreviewArgs {
    pub path: String,
    pub password: Option<String>,
    #[serde(default)]
    pub categories: RestoreCategories,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopBackupRestoreArgs {
    pub path: String,
    pub password: Option<String>,
    #[serde(default)]
    pub request: RestoreApplyRequest,
    #[serde(default)]
    pub relocated_media: BTreeMap<Uuid, String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopRestoreResponse {
    pub outcome: NativeRestoreOutcome,
    pub snapshot: lumenstage_core::AppSnapshot,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopRecoveryResult {
    pub recovered: bool,
    pub quarantined_to: Option<String>,
    pub diagnostic: Option<StorageDiagnostic>,
    pub snapshot: lumenstage_core::AppSnapshot,
    pub restored_preferences: Option<BackupPreferences>,
}

fn read_backup_bytes(path: &str) -> Result<Vec<u8>, String> {
    fs::read(Path::new(path))
        .map_err(|e| format!("No se pudo leer el archivo de copia seleccionado: {e}"))
}

#[tauri::command]
pub fn backup_storage_status(
    store: State<'_, AppStore>,
) -> Result<Option<StorageDiagnostic>, String> {
    let persistence = store.persistence.lock().map_err(|_| "Almacén bloqueado")?;
    Ok(match &*persistence {
        PersistenceState::Ready(_) => None,
        PersistenceState::Damaged(diag) => Some((**diag).clone()),
    })
}

#[tauri::command]
pub fn backup_retry_open(
    app: AppHandle,
    store: State<'_, AppStore>,
) -> Result<DesktopRecoveryResult, String> {
    let data_file = store.data_dir.join("library.json");
    match DesktopPersistence::open_or_diagnose(&data_file) {
        Ok((new_pers, new_snap)) => {
            {
                let mut p = store.persistence.lock().map_err(|_| "Almacén bloqueado")?;
                *p = PersistenceState::Ready(new_pers);
            }
            {
                let mut s = store.snapshot.lock().map_err(|_| "Estado bloqueado")?;
                *s = new_snap;
                crate::mark_missing_media(&mut s);
            }
            let snapshot = merged_snapshot(&store)?;
            let _ = notify_snapshot(&app);
            Ok(DesktopRecoveryResult {
                recovered: true,
                quarantined_to: None,
                diagnostic: None,
                snapshot,
                restored_preferences: None,
            })
        }
        Err(diag) => {
            {
                let mut p = store.persistence.lock().map_err(|_| "Almacén bloqueado")?;
                *p = PersistenceState::Damaged(diag.clone());
            }
            let snapshot = merged_snapshot(&store)?;
            Ok(DesktopRecoveryResult {
                recovered: false,
                quarantined_to: None,
                diagnostic: Some(*diag),
                snapshot,
                restored_preferences: None,
            })
        }
    }
}

#[tauri::command]
pub fn backup_recover_fresh(
    app: AppHandle,
    store: State<'_, AppStore>,
) -> Result<DesktopRecoveryResult, String> {
    let data_file = store.data_dir.join("library.json");
    let db_path = store.data_dir.join("songbook.sqlite3");
    {
        let mut p = store.persistence.lock().map_err(|_| "Almacén bloqueado")?;
        // Release any active SQLite handle before quarantining on Windows.
        if let PersistenceState::Ready(_) = &*p {
            return Err("La biblioteca ya está operativa".into());
        }
        let _ = &mut *p;
    }
    let (_, quarantined) = recover_quarantine_and_start_fresh(
        &store.data_dir,
        &db_path,
        &[data_file.as_path()],
        now_unix_ms(),
    )?;
    let (new_pers, new_snap) =
        DesktopPersistence::open_or_diagnose(&data_file).map_err(|d| d.message)?;
    {
        let mut p = store.persistence.lock().map_err(|_| "Almacén bloqueado")?;
        *p = PersistenceState::Ready(new_pers);
    }
    {
        let mut s = store.snapshot.lock().map_err(|_| "Estado bloqueado")?;
        *s = new_snap;
    }
    let snapshot = merged_snapshot(&store)?;
    let _ = notify_snapshot(&app);
    Ok(DesktopRecoveryResult {
        recovered: true,
        quarantined_to: Some(quarantined.to_string_lossy().into_owned()),
        diagnostic: None,
        snapshot,
        restored_preferences: None,
    })
}

#[tauri::command]
pub fn backup_recover_from_file(
    app: AppHandle,
    store: State<'_, AppStore>,
    displays: State<'_, Displays>,
    args: DesktopBackupRestoreArgs,
) -> Result<DesktopRecoveryResult, String> {
    let bytes = read_backup_bytes(&args.path)?;
    let data_file = store.data_dir.join("library.json");
    let db_path = store.data_dir.join("songbook.sqlite3");
    let paths = NativeRestorePaths {
        data_dir: &store.data_dir,
        db_path: &db_path,
        assets_dir: &store.assets_dir,
    };
    let (outcome, quarantined) = recover_quarantine_and_restore_backup(
        paths,
        &[data_file.as_path()],
        &bytes,
        args.password.as_deref(),
        BackupPlatform::DesktopWindows,
        &args.request,
        now_unix_ms(),
    )?;
    let (mut new_pers, mut new_snap) =
        DesktopPersistence::open_or_diagnose(&data_file).map_err(|d| d.message)?;
    if let Some(svc) = &outcome.restored_service {
        new_snap.service = svc.entries.clone();
        new_snap.service_name = svc.service_name.clone();
        new_snap.service_date = svc.service_date.clone();
        new_snap.theme = svc.theme.clone();
        crate::mark_missing_media(&mut new_snap);
        new_pers.save(&new_snap)?;
    }
    if let Some(prefs) = &outcome.restored_preferences {
        if !prefs.display_profiles.is_empty() {
            displays.import_profiles(prefs.display_profiles.clone())?;
        }
    }
    {
        let mut p = store.persistence.lock().map_err(|_| "Almacén bloqueado")?;
        *p = PersistenceState::Ready(new_pers);
    }
    {
        let mut s = store.snapshot.lock().map_err(|_| "Estado bloqueado")?;
        *s = new_snap;
    }
    let snapshot = merged_snapshot(&store)?;
    let _ = notify_snapshot(&app);
    Ok(DesktopRecoveryResult {
        recovered: true,
        quarantined_to: Some(quarantined.to_string_lossy().into_owned()),
        diagnostic: None,
        snapshot,
        restored_preferences: outcome.restored_preferences,
    })
}

#[tauri::command]
pub fn backup_list_local(store: State<'_, AppStore>) -> Vec<LocalBackupSummary> {
    list_available_local_backups(&store.data_dir)
}

#[tauri::command]
pub fn backup_pick_save_path() -> Option<String> {
    rfd::FileDialog::new()
        .add_filter("Copia Proyecta", &["proyectabackup"])
        .set_file_name("proyecta-respaldo.proyectabackup")
        .save_file()
        .map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn backup_pick_open_path() -> Option<String> {
    rfd::FileDialog::new()
        .add_filter("Copia Proyecta", &["proyectabackup"])
        .pick_file()
        .map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn backup_pick_media_path() -> Option<String> {
    rfd::FileDialog::new()
        .add_filter(
            "Multimedia",
            &[
                "png", "jpg", "jpeg", "webp", "gif", "mp3", "wav", "ogg", "m4a", "flac", "mp4",
                "webm",
            ],
        )
        .pick_file()
        .map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn backup_create(
    app: AppHandle,
    store: State<'_, AppStore>,
    displays: State<'_, Displays>,
    args: DesktopBackupCreateArgs,
) -> Result<Option<BackupCreateResult>, String> {
    {
        let p = store.persistence.lock().map_err(|_| "Almacén bloqueado")?;
        let _ = p.ready()?;
    }
    let target = match args.target_path {
        Some(path) if !path.trim().is_empty() => PathBuf::from(path),
        _ => match backup_pick_save_path() {
            Some(path) => PathBuf::from(path),
            None => return Ok(None),
        },
    };
    store.backup_cancel.store(false, Ordering::SeqCst);
    let extras = build_desktop_extras(&store, &displays, args.ui_preferences)?;
    let options = BackupCreateOptions {
        platform: BackupPlatform::DesktopWindows,
        app_version: env!("CARGO_PKG_VERSION").into(),
        kind: BackupKind::Manual,
        include_service: args.include_service,
        include_media: args.include_media,
        media_max_bytes: args
            .media_max_bytes
            .unwrap_or(DEFAULT_MEDIA_THRESHOLD_BYTES),
        include_preferences: args.include_preferences,
        password: args.password.filter(|p| !p.is_empty()),
    };
    let db_path = store.data_dir.join("songbook.sqlite3");
    let res = create_backup_to_file(
        &store.data_dir,
        &db_path,
        &target,
        &options,
        &extras,
        &store.backup_cancel,
        &mut |progress| {
            let _ = app.emit("backup-progress", progress);
        },
    )?;
    Ok(Some(res))
}

#[tauri::command]
pub fn backup_cancel(store: State<'_, AppStore>) {
    store.backup_cancel.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub fn backup_inspect(path: String) -> Result<BackupManifest, String> {
    let bytes = read_backup_bytes(&path)?;
    inspect_backup_archive(&bytes)
}

#[tauri::command]
pub fn backup_preview(
    store: State<'_, AppStore>,
    displays: State<'_, Displays>,
    args: DesktopBackupPreviewArgs,
) -> Result<RestorePreview, String> {
    let bytes = read_backup_bytes(&args.path)?;
    let extras = build_desktop_extras(&store, &displays, None)?;
    let db_path = store.data_dir.join("songbook.sqlite3");
    let (_, preview) = preview_backup_archive_for_store(
        NativeRestorePaths {
            data_dir: &store.data_dir,
            db_path: &db_path,
            assets_dir: &store.assets_dir,
        },
        &bytes,
        args.password.as_deref(),
        BackupPlatform::DesktopWindows,
        &args.categories,
        &NativeCurrentState {
            service: extras.service,
            preferences: extras.preferences,
        },
    )?;
    Ok(preview)
}

#[tauri::command]
pub fn backup_restore(
    app: AppHandle,
    store: State<'_, AppStore>,
    displays: State<'_, Displays>,
    args: DesktopBackupRestoreArgs,
) -> Result<DesktopRestoreResponse, String> {
    let bytes = read_backup_bytes(&args.path)?;
    {
        let snap = store.snapshot.lock().map_err(|_| "Estado bloqueado")?;
        guard_live_projection_before_restore(snap.live.is_some(), &args.request)?;
    }
    let extras = build_desktop_extras(&store, &displays, None)?;
    let db_path = store.data_dir.join("songbook.sqlite3");
    let relocated: BTreeMap<Uuid, PathBuf> = args
        .relocated_media
        .into_iter()
        .map(|(k, v)| (k, PathBuf::from(v)))
        .collect();
    let outcome = apply_backup_archive_to_store(
        NativeRestorePaths {
            data_dir: &store.data_dir,
            db_path: &db_path,
            assets_dir: &store.assets_dir,
        },
        &bytes,
        args.password.as_deref(),
        BackupPlatform::DesktopWindows,
        &args.request,
        &relocated,
        &NativeCurrentState {
            service: extras.service,
            preferences: extras.preferences,
        },
    )?;

    let data_file = store.data_dir.join("library.json");
    let (mut new_pers, mut reloaded_snap) =
        DesktopPersistence::open_or_diagnose(&data_file).map_err(|d| d.message)?;
    if let Some(svc) = &outcome.restored_service {
        reloaded_snap.service = svc.entries.clone();
        reloaded_snap.service_name = svc.service_name.clone();
        reloaded_snap.service_date = svc.service_date.clone();
        reloaded_snap.theme = svc.theme.clone();
        reloaded_snap.preview = None;
        reloaded_snap.last_navigator = None;
        reloaded_snap.version = reloaded_snap.version.saturating_add(1);
        crate::mark_missing_media(&mut reloaded_snap);
        new_pers.clear_publication();
        new_pers.save(&reloaded_snap)?;
    } else {
        // Keep current active production state and only sync updated songs!
        let mut current = store.snapshot.lock().map_err(|_| "Estado bloqueado")?;
        current.songs = reloaded_snap.songs.clone();
        current.version = current.version.saturating_add(1);
        reloaded_snap = current.clone();
    }
    if let Some(prefs) = &outcome.restored_preferences {
        if !prefs.display_profiles.is_empty() {
            displays.import_profiles(prefs.display_profiles.clone())?;
        }
    }
    {
        let mut p = store.persistence.lock().map_err(|_| "Almacén bloqueado")?;
        *p = PersistenceState::Ready(new_pers);
    }
    {
        let mut s = store.snapshot.lock().map_err(|_| "Estado bloqueado")?;
        *s = reloaded_snap;
    }
    let snapshot = merged_snapshot(&store)?;
    let _ = notify_snapshot(&app);
    Ok(DesktopRestoreResponse { outcome, snapshot })
}

#[tauri::command]
pub fn backup_list_detached(store: State<'_, AppStore>) -> Result<Vec<DetachedVariant>, String> {
    let p = store.persistence.lock().map_err(|_| "Almacén bloqueado")?;
    let ready = p.ready()?;
    load_detached_variants(&ready.music)
}

#[tauri::command]
pub fn backup_promote_detached(
    app: AppHandle,
    store: State<'_, AppStore>,
    detached_id: Uuid,
) -> Result<Song, String> {
    let db_path = store.data_dir.join("songbook.sqlite3");
    let song = promote_detached_variant_in_store(&db_path, detached_id)?;
    let data_file = store.data_dir.join("library.json");
    let (new_pers, reloaded) =
        DesktopPersistence::open_or_diagnose(&data_file).map_err(|d| d.message)?;
    {
        let mut p = store.persistence.lock().map_err(|_| "Almacén bloqueado")?;
        *p = PersistenceState::Ready(new_pers);
    }
    {
        let mut s = store.snapshot.lock().map_err(|_| "Estado bloqueado")?;
        s.songs = reloaded.songs;
        s.version = s.version.saturating_add(1);
    }
    let _ = notify_snapshot(&app);
    Ok(song)
}

pub(crate) fn guard_live_projection_before_restore(
    live_active: bool,
    request: &RestoreApplyRequest,
) -> Result<(), String> {
    if request.categories.service && live_active {
        return Err("Hay una proyección en directo activa; detén o termina el directo antes de sustituir el servicio local".into());
    }
    Ok(())
}

#[tauri::command]
pub fn backup_relink_detached(store: State<'_, AppStore>) -> Result<Vec<DetachedVariant>, String> {
    let db_path = store.data_dir.join("songbook.sqlite3");
    relink_detached_variants_in_store(&store.data_dir, &db_path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use lumenstage_core::backup::{
        pack_backup_archive, BackupMetadataArgs, BackupPayload, FORMAT_VERSION,
    };
    use lumenstage_core::{AppSnapshot, ServiceEntry, Slide, Song};

    #[test]
    fn desktop_restore_during_live_projection_keeps_live_service_isolated_and_untouched() {
        let root = std::env::temp_dir().join(format!("proyecta-s75g-desk-{}", Uuid::new_v4()));
        let data_file = root.join("library.json");
        let db_path = root.join("songbook.sqlite3");
        let assets_dir = root.join("media");
        fs::create_dir_all(&assets_dir).unwrap();

        let (mut pers, mut snap) = DesktopPersistence::open_or_diagnose(&data_file).unwrap();
        let entry_id = snap
            .add_custom_text("En Directo".into(), "Texto proyectándose ahora".into())
            .unwrap();
        snap.select_preview(entry_id, 0).unwrap();
        snap.go_live().unwrap();
        pers.save(&snap).unwrap();
        let live_before = snap.live.clone();
        let service_before = snap.service.clone();
        drop(pers);

        let backup_song = Song {
            id: Uuid::new_v4(),
            title: "Nueva desde copia".into(),
            author: String::new(),
            artist: String::new(),
            key: "G".into(),
            bpm: None,
            time_signature: "4/4".into(),
            notes: String::new(),
            slides: vec![Slide::text("Letra restaurada")],
            chords: String::new(),
            source_id: None,
            source_format: None,
            source_metadata: None,
        };
        let bytes = pack_backup_archive(
            BackupMetadataArgs {
                backup_id: Uuid::new_v4(),
                app_version: "0.2.0".into(),
                created_at_ms: 1_766_300_600_000,
                created_at_iso: "2026-12-21T00:00:00Z".into(),
                source_platform: BackupPlatform::DesktopWindows,
                kind: BackupKind::Manual,
                platform_warnings: Vec::new(),
            },
            &BackupPayload {
                format_version: FORMAT_VERSION,
                songs: vec![backup_song.clone()],
                service: Some(BackupService {
                    service_name: "Otro Servicio".into(),
                    service_date: "2026-12-22".into(),
                    entries: vec![ServiceEntry::default()],
                    theme: lumenstage_core::PresentationTheme::default(),
                }),
                ..BackupPayload::default()
            },
            &[],
            None,
            None,
        )
        .unwrap();

        // Attempting to restore service during active live is explicitly denied.
        let req_with_service = RestoreApplyRequest::default();
        assert!(
            guard_live_projection_before_restore(snap.live.is_some(), &req_with_service).is_err()
        );

        // Library-only restore during live projection succeeds without altering live or active service.
        let req_library_only = RestoreApplyRequest {
            categories: RestoreCategories {
                service: false,
                media: false,
                ..RestoreCategories::default()
            },
            ..RestoreApplyRequest::default()
        };
        assert!(
            guard_live_projection_before_restore(snap.live.is_some(), &req_library_only).is_ok()
        );
        let outcome = apply_backup_archive_to_store(
            NativeRestorePaths {
                data_dir: &root,
                db_path: &db_path,
                assets_dir: &assets_dir,
            },
            &bytes,
            None,
            BackupPlatform::DesktopWindows,
            &req_library_only,
            &BTreeMap::new(),
            &NativeCurrentState::default(),
        )
        .unwrap();
        assert_eq!(outcome.outcome.songs_added, 1);
        assert!(outcome.restored_service.is_none());

        let (_, reopened_snap) = DesktopPersistence::open_or_diagnose(&data_file).unwrap();
        assert_eq!(
            serde_json::to_value(&reopened_snap.live).unwrap(),
            serde_json::to_value(&live_before).unwrap()
        );
        assert_eq!(reopened_snap.service, service_before);
        assert!(reopened_snap.songs.iter().any(|s| s.id == backup_song.id));
        let _ = AppSnapshot::default();
        let _ = fs::remove_dir_all(root);
    }
}
