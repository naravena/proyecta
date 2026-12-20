//! Ensayo native/Android backup, restore, and damaged DB recovery Tauri commands.
use crate::{merged_library, MobileStorageState, MobileStore, SharedStore};
use lumenstage_core::backup::{
    inspect_backup_archive, BackupKind, BackupManifest, BackupPlatform, BackupPreferences,
    DetachedVariant, RestoreApplyRequest, RestoreCategories, RestorePreview,
};
use lumenstage_core::rehearsal::RehearsalLibrary;
use lumenstage_core::Song;
use proyecta_songbook_store::backup::{
    apply_backup_archive_to_store, create_backup_bytes, list_available_local_backups,
    load_detached_variants, maybe_create_auto_daily_backup, now_unix_ms,
    preview_backup_archive_for_store, promote_detached_variant_in_store,
    recover_quarantine_and_restore_backup, recover_quarantine_and_start_fresh,
    relink_detached_variants_in_store, try_open_store_or_diagnose, BackupCreateOptions,
    BackupExtraInputs, LocalBackupSummary, NativeCurrentState, NativeRestoreOutcome,
    NativeRestorePaths, StorageDiagnostic,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Emitter, State};
use uuid::Uuid;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileBackupCreateArgs {
    #[serde(default = "default_true")]
    pub include_preferences: bool,
    pub password: Option<String>,
    pub ui_preferences: Option<Value>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileBackupBytesResult {
    pub bytes: Vec<u8>,
    pub manifest: BackupManifest,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileBackupPreviewArgs {
    pub bytes: Vec<u8>,
    pub password: Option<String>,
    #[serde(default)]
    pub categories: RestoreCategories,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileBackupRestoreArgs {
    pub bytes: Vec<u8>,
    pub password: Option<String>,
    #[serde(default)]
    pub request: RestoreApplyRequest,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileRestoreResult {
    pub outcome: NativeRestoreOutcome,
    pub library: RehearsalLibrary,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileRecoveryResult {
    pub recovered: bool,
    pub quarantined_to: Option<String>,
    pub diagnostic: Option<StorageDiagnostic>,
    pub library: Option<RehearsalLibrary>,
    pub restored_preferences: Option<BackupPreferences>,
}

fn resolve_local_backup_path(data_dir: &Path, file_name: &str) -> Result<PathBuf, String> {
    if file_name.is_empty()
        || file_name.contains('/')
        || file_name.contains('\\')
        || file_name.contains("..")
    {
        return Err("Nombre de copia local no válido".into());
    }
    for sub in ["auto", "pre-migration", ""] {
        let candidate = if sub.is_empty() {
            data_dir.join("backups").join(file_name)
        } else {
            data_dir.join("backups").join(sub).join(file_name)
        };
        if candidate.is_file() {
            return Ok(candidate);
        }
    }
    Err("No se encontró la copia de seguridad local indicada".into())
}

pub(super) fn maybe_run_mobile_startup_auto_backup(data_dir: &Path, db_path: &Path) {
    let _ = maybe_create_auto_daily_backup(
        data_dir,
        db_path,
        BackupPlatform::EnsayoAndroid,
        env!("CARGO_PKG_VERSION"),
        &BackupExtraInputs::default(),
        now_unix_ms(),
    );
}

#[tauri::command]
pub fn backup_storage_status(
    store: State<'_, MobileStore>,
) -> Result<Option<StorageDiagnostic>, String> {
    let guard = store.state.lock().map_err(|_| "Almacén bloqueado")?;
    Ok(match &*guard {
        MobileStorageState::Ready(_) => None,
        MobileStorageState::Damaged(diag) => Some((**diag).clone()),
    })
}

#[tauri::command]
pub fn backup_retry_open(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
) -> Result<MobileRecoveryResult, String> {
    let db_path = store.data_dir.join("songbook.sqlite3");
    match try_open_store_or_diagnose(&store.data_dir, &db_path) {
        Ok(mut db) => {
            db.retire_direct_transport()?;
            {
                let mut guard = store.state.lock().map_err(|_| "Almacén bloqueado")?;
                *guard = MobileStorageState::Ready(db);
            }
            let library = merged_library(&store, &shared)?;
            Ok(MobileRecoveryResult {
                recovered: true,
                quarantined_to: None,
                diagnostic: None,
                library: Some(library),
                restored_preferences: None,
            })
        }
        Err(diag) => {
            {
                let mut guard = store.state.lock().map_err(|_| "Almacén bloqueado")?;
                *guard = MobileStorageState::Damaged(diag.clone());
            }
            Ok(MobileRecoveryResult {
                recovered: false,
                quarantined_to: None,
                diagnostic: Some(*diag),
                library: None,
                restored_preferences: None,
            })
        }
    }
}

#[tauri::command]
pub fn backup_recover_fresh(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
) -> Result<MobileRecoveryResult, String> {
    let db_path = store.data_dir.join("songbook.sqlite3");
    {
        let guard = store.state.lock().map_err(|_| "Almacén bloqueado")?;
        if let MobileStorageState::Ready(_) = &*guard {
            return Err("La biblioteca ya está operativa".into());
        }
    }
    let (mut db, quarantined) =
        recover_quarantine_and_start_fresh(&store.data_dir, &db_path, &[], now_unix_ms())?;
    db.retire_direct_transport()?;
    {
        let mut guard = store.state.lock().map_err(|_| "Almacén bloqueado")?;
        *guard = MobileStorageState::Ready(db);
    }
    let library = merged_library(&store, &shared)?;
    Ok(MobileRecoveryResult {
        recovered: true,
        quarantined_to: Some(quarantined.to_string_lossy().into_owned()),
        diagnostic: None,
        library: Some(library),
        restored_preferences: None,
    })
}

#[tauri::command]
pub fn backup_recover_from_bytes(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
    args: MobileBackupRestoreArgs,
) -> Result<MobileRecoveryResult, String> {
    let db_path = store.data_dir.join("songbook.sqlite3");
    let assets_dir = store.data_dir.join("media");
    let paths = NativeRestorePaths {
        data_dir: &store.data_dir,
        db_path: &db_path,
        assets_dir: &assets_dir,
    };
    let (outcome, quarantined) = recover_quarantine_and_restore_backup(
        paths,
        &[],
        &args.bytes,
        args.password.as_deref(),
        BackupPlatform::EnsayoAndroid,
        &args.request,
        now_unix_ms(),
    )?;
    let mut db = try_open_store_or_diagnose(&store.data_dir, &db_path).map_err(|d| d.message)?;
    db.retire_direct_transport()?;
    {
        let mut guard = store.state.lock().map_err(|_| "Almacén bloqueado")?;
        *guard = MobileStorageState::Ready(db);
    }
    let library = merged_library(&store, &shared)?;
    Ok(MobileRecoveryResult {
        recovered: true,
        quarantined_to: Some(quarantined.to_string_lossy().into_owned()),
        diagnostic: None,
        library: Some(library),
        restored_preferences: outcome.restored_preferences,
    })
}

#[tauri::command]
pub fn backup_recover_from_local(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
    file_name: String,
    password: Option<String>,
    request: Option<RestoreApplyRequest>,
) -> Result<MobileRecoveryResult, String> {
    let path = resolve_local_backup_path(&store.data_dir, &file_name)?;
    let bytes =
        fs::read(&path).map_err(|e| format!("No se pudo leer la copia local {file_name}: {e}"))?;
    backup_recover_from_bytes(
        store,
        shared,
        MobileBackupRestoreArgs {
            bytes,
            password,
            request: request.unwrap_or_default(),
        },
    )
}

#[tauri::command]
pub fn backup_list_local(store: State<'_, MobileStore>) -> Vec<LocalBackupSummary> {
    list_available_local_backups(&store.data_dir)
}

#[tauri::command]
pub fn backup_read_local_bytes(
    store: State<'_, MobileStore>,
    file_name: String,
) -> Result<Vec<u8>, String> {
    let path = resolve_local_backup_path(&store.data_dir, &file_name)?;
    fs::read(&path).map_err(|e| format!("No se pudo leer la copia local {file_name}: {e}"))
}

#[tauri::command]
pub fn backup_create_bytes(
    app: AppHandle,
    store: State<'_, MobileStore>,
    args: MobileBackupCreateArgs,
) -> Result<MobileBackupBytesResult, String> {
    store.with_ready(|_| Ok(()))?;
    store.backup_cancel.store(false, Ordering::SeqCst);
    let db_path = store.data_dir.join("songbook.sqlite3");
    let extras = BackupExtraInputs {
        service: None,
        media_sources: Vec::new(),
        preferences: args
            .ui_preferences
            .filter(|_| args.include_preferences)
            .map(|ui| BackupPreferences {
                desktop_ui: None,
                ensayo_ui: Some(ui),
                display_profiles: BTreeMap::new(),
            }),
    };
    let options = BackupCreateOptions {
        platform: BackupPlatform::EnsayoAndroid,
        app_version: env!("CARGO_PKG_VERSION").into(),
        kind: BackupKind::Manual,
        include_service: false,
        include_media: false,
        media_max_bytes: 0,
        include_preferences: args.include_preferences,
        password: args.password.filter(|p| !p.is_empty()),
    };
    let (bytes, manifest) = create_backup_bytes(
        &store.data_dir,
        &db_path,
        &options,
        &extras,
        &store.backup_cancel,
        &mut |progress| {
            let _ = app.emit("backup-progress", progress);
        },
    )?;
    Ok(MobileBackupBytesResult { bytes, manifest })
}

#[tauri::command]
pub fn backup_cancel(store: State<'_, MobileStore>) {
    store.backup_cancel.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub fn backup_inspect_bytes(bytes: Vec<u8>) -> Result<BackupManifest, String> {
    inspect_backup_archive(&bytes)
}

#[tauri::command]
pub fn backup_preview_bytes(
    store: State<'_, MobileStore>,
    args: MobileBackupPreviewArgs,
) -> Result<RestorePreview, String> {
    let db_path = store.data_dir.join("songbook.sqlite3");
    let assets_dir = store.data_dir.join("media");
    let (_, preview) = preview_backup_archive_for_store(
        NativeRestorePaths {
            data_dir: &store.data_dir,
            db_path: &db_path,
            assets_dir: &assets_dir,
        },
        &args.bytes,
        args.password.as_deref(),
        BackupPlatform::EnsayoAndroid,
        &args.categories,
        &NativeCurrentState::default(),
    )?;
    Ok(preview)
}

#[tauri::command]
pub fn backup_restore_bytes(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
    args: MobileBackupRestoreArgs,
) -> Result<MobileRestoreResult, String> {
    let db_path = store.data_dir.join("songbook.sqlite3");
    let assets_dir = store.data_dir.join("media");
    let outcome = apply_backup_archive_to_store(
        NativeRestorePaths {
            data_dir: &store.data_dir,
            db_path: &db_path,
            assets_dir: &assets_dir,
        },
        &args.bytes,
        args.password.as_deref(),
        BackupPlatform::EnsayoAndroid,
        &args.request,
        &BTreeMap::new(),
        &NativeCurrentState::default(),
    )?;
    // Reload MobileStore connection so updated SQLite state is reflected cleanly.
    let reloaded = try_open_store_or_diagnose(&store.data_dir, &db_path).map_err(|d| d.message)?;
    {
        let mut guard = store.state.lock().map_err(|_| "Almacén bloqueado")?;
        *guard = MobileStorageState::Ready(reloaded);
    }
    let library = merged_library(&store, &shared)?;
    Ok(MobileRestoreResult { outcome, library })
}

#[tauri::command]
pub fn backup_list_detached(store: State<'_, MobileStore>) -> Result<Vec<DetachedVariant>, String> {
    store.with_ready(load_detached_variants)
}

#[tauri::command]
pub fn backup_promote_detached(
    store: State<'_, MobileStore>,
    shared: State<'_, SharedStore>,
    detached_id: Uuid,
) -> Result<(Song, RehearsalLibrary), String> {
    let db_path = store.data_dir.join("songbook.sqlite3");
    let song = promote_detached_variant_in_store(&db_path, detached_id)?;
    let reloaded = try_open_store_or_diagnose(&store.data_dir, &db_path).map_err(|d| d.message)?;
    {
        let mut guard = store.state.lock().map_err(|_| "Almacén bloqueado")?;
        *guard = MobileStorageState::Ready(reloaded);
    }
    let library = merged_library(&store, &shared)?;
    Ok((song, library))
}

#[tauri::command]
pub fn backup_relink_detached(
    store: State<'_, MobileStore>,
) -> Result<Vec<DetachedVariant>, String> {
    let db_path = store.data_dir.join("songbook.sqlite3");
    relink_detached_variants_in_store(&store.data_dir, &db_path)
}
