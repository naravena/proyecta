//! Native backup creation, automatic daily rotation, selective restore, and recovery helpers (S7.5-C..E).
use crate::{read_library, SongbookStore};
use chacha20poly1305::aead::rand_core::{OsRng, RngCore};
use lumenstage_core::backup::{
    apply_restore_to_state, build_restore_preview, pack_backup_archive,
    promote_detached_variant_to_song, relink_detached_variants, sanitize_media_filename,
    sha256_hex, unpack_backup_archive, validate_safe_relative_path, BackupEntropy, BackupKind,
    BackupManifest, BackupMediaRef, BackupMetadataArgs, BackupPayload, BackupPersonalVariant,
    BackupPlatform, BackupPreferences, BackupService, BackupSingerKey, DetachedVariant,
    LoadedBackup, LocalRestoreState, MediaAssetInput, RestoreApplyOutcome, RestoreApplyRequest,
    RestoreCategories, RestorePreview, DEFAULT_MEDIA_THRESHOLD_BYTES, FORMAT_VERSION,
};
use lumenstage_core::rehearsal::RehearsalLibrary;
use lumenstage_core::Song;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use uuid::Uuid;

pub const AUTO_DAILY_RETENTION: usize = 7;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupMediaSource {
    pub id: Uuid,
    pub relative_path: String,
    pub disk_path: PathBuf,
    pub name: String,
    pub mime: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupCreateOptions {
    pub platform: BackupPlatform,
    pub app_version: String,
    pub kind: BackupKind,
    pub include_service: bool,
    pub include_media: bool,
    pub media_max_bytes: u64,
    pub include_preferences: bool,
    pub password: Option<String>,
}

impl Default for BackupCreateOptions {
    fn default() -> Self {
        Self {
            platform: BackupPlatform::DesktopWindows,
            app_version: env!("CARGO_PKG_VERSION").into(),
            kind: BackupKind::Manual,
            include_service: true,
            include_media: true,
            media_max_bytes: DEFAULT_MEDIA_THRESHOLD_BYTES,
            include_preferences: true,
            password: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupProgress {
    pub stage: String,
    pub current: usize,
    pub total: usize,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupCreateResult {
    pub backup_id: Uuid,
    pub path: PathBuf,
    pub bytes_written: u64,
    pub manifest: BackupManifest,
    pub pruned_auto_files: usize,
}

#[derive(Debug, Clone, Default)]
pub struct BackupExtraInputs {
    pub service: Option<BackupService>,
    pub media_sources: Vec<BackupMediaSource>,
    pub preferences: Option<BackupPreferences>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AutoBackupState {
    last_date: String,
    last_fingerprint: String,
}

pub fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

pub fn format_utc_date_and_iso(ms: u64) -> (String, String) {
    let total_secs = (ms / 1000) as i64;
    let days_since_epoch = total_secs.div_euclid(86_400);
    let secs_of_day = total_secs.rem_euclid(86_400);
    let hour = secs_of_day / 3600;
    let minute = (secs_of_day % 3600) / 60;
    let second = secs_of_day % 60;

    // Howard Hinnant civil-from-days algorithm.
    let z = days_since_epoch + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };

    let date = format!("{year:04}-{m:02}-{d:02}");
    let iso = format!("{date}T{hour:02}:{minute:02}:{second:02}Z");
    (date, iso)
}

fn check_cancelled(cancel: &AtomicBool) -> Result<(), String> {
    if cancel.load(Ordering::Relaxed) {
        Err("Operación de respaldo cancelada por el usuario".into())
    } else {
        Ok(())
    }
}

pub fn load_detached_variants(store: &SongbookStore) -> Result<Vec<DetachedVariant>, String> {
    load_detached_variants_conn(&store.connection)
}

fn load_detached_variants_conn(conn: &Connection) -> Result<Vec<DetachedVariant>, String> {
    let exists: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='local_detached_variants')",
            [],
            |r| r.get(0),
        )
        .unwrap_or(false);
    if !exists {
        return Ok(Vec::new());
    }
    let mut stmt = conn
        .prepare("SELECT document FROM local_detached_variants ORDER BY song_id, id")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(|e| e.to_string())?;
    rows.map(|r| {
        let raw = r.map_err(|e| e.to_string())?;
        serde_json::from_str::<DetachedVariant>(&raw)
            .map_err(|e| format!("Variante desvinculada no válida: {e}"))
    })
    .collect()
}

fn table_exists(conn: &Connection, table: &str) -> bool {
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?)",
        [table],
        |r| r.get(0),
    )
    .unwrap_or(false)
}

fn scope_cache_hidden(conn: &Connection, scope: &str) -> bool {
    let has_rev = table_exists(conn, "api_revocation");
    let has_cur = table_exists(conn, "api_cursors");
    if !has_rev {
        return false;
    }
    let revoked: bool = conn
        .query_row("SELECT EXISTS(SELECT 1 FROM api_revocation)", [], |r| {
            r.get(0)
        })
        .unwrap_or(false);
    if !revoked {
        return false;
    }
    if !has_cur {
        return true;
    }
    let snap: i64 = conn
        .query_row(
            "SELECT COALESCE((SELECT snapshot FROM api_cursors WHERE scope=?), 1)",
            [scope],
            |r| r.get(0),
        )
        .unwrap_or(1);
    snap != 0
}

fn lookup_song_label(
    conn: &Connection,
    scope: &str,
    song_id: Uuid,
    local_songs: &BTreeMap<Uuid, &Song>,
) -> (String, String) {
    if let Some(song) = local_songs.get(&song_id) {
        return (song.title.clone(), song.key.clone());
    }
    if table_exists(conn, "api_cache") {
        if let Ok(Some(raw)) = conn
            .query_row(
                "SELECT document FROM api_cache WHERE scope=? AND kind='song' AND id=?",
                params![scope, song_id.to_string()],
                |r| r.get::<_, String>(0),
            )
            .optional()
        {
            if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                let title = v["document"]["song"]["title"]
                    .as_str()
                    .unwrap_or("")
                    .to_string();
                let key = v["document"]["song"]["key"]
                    .as_str()
                    .unwrap_or("")
                    .to_string();
                return (title, key);
            }
        }
    }
    (String::new(), String::new())
}

fn collect_personal_variants_from_api_dbs(
    data_dir: &Path,
    local_songs: &[Song],
) -> Result<(Vec<BackupPersonalVariant>, Vec<BackupSingerKey>), String> {
    let song_map: BTreeMap<Uuid, &Song> = local_songs.iter().map(|s| (s.id, s)).collect();
    let mut variants_by_song: BTreeMap<Uuid, BackupPersonalVariant> = BTreeMap::new();
    let mut keys_by_song: BTreeMap<Uuid, BackupSingerKey> = BTreeMap::new();

    let entries = match fs::read_dir(data_dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((Vec::new(), Vec::new())),
        Err(e) => return Err(format!("No se pudo leer el directorio local: {e}")),
    };
    let mut api_paths = Vec::new();
    for entry in entries.filter_map(Result::ok) {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with("api-") && name.ends_with(".sqlite3") && entry.path().is_file() {
            api_paths.push(entry.path());
        }
    }
    api_paths.sort();

    for path in api_paths {
        let conn = Connection::open(&path)
            .map_err(|e| format!("No se pudo leer {} para respaldo: {e}", path.display()))?;
        conn.busy_timeout(Duration::from_secs(3))
            .map_err(|e| e.to_string())?;
        conn.execute_batch("BEGIN;")
            .map_err(|e| format!("Error de instantánea SQLite: {e}"))?;

        if table_exists(&conn, "api_private_catalog") {
            let mut stmt = conn
                .prepare("SELECT scope, key, document FROM api_private_catalog ORDER BY scope, key")
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                    ))
                })
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            for (scope, key, raw) in rows {
                if scope_cache_hidden(&conn, &scope) {
                    continue;
                }
                let Some(scope_user_id) = scope.split(':').nth(2) else {
                    continue;
                };
                let Ok(doc) = serde_json::from_str::<Value>(&raw) else {
                    continue;
                };
                if let Some(song_str) = key.strip_prefix("variants:") {
                    let Ok(song_id) = Uuid::parse_str(song_str) else {
                        continue;
                    };
                    if let Some(own) = doc.get("own").filter(|v| !v.is_null()) {
                        let (title, base_key) =
                            lookup_song_label(&conn, &scope, song_id, &song_map);
                        let song_key = own["key"]
                            .as_str()
                            .filter(|s| !s.is_empty())
                            .map(str::to_string)
                            .unwrap_or(base_key);
                        variants_by_song
                            .entry(song_id)
                            .or_insert_with(|| BackupPersonalVariant {
                                song_id,
                                song_title: title,
                                song_key,
                                variant: Some(own.clone()),
                                base_revision: own.get("version").and_then(Value::as_u64),
                                local_edit_song: None,
                            });
                    }
                } else if let Some(rest) = key.strip_prefix("key:") {
                    let Some((song_str, singer_str)) = rest.split_once(':') else {
                        continue;
                    };
                    // Strictly export only this member's own singer key, never another singer's key.
                    if singer_str != scope_user_id {
                        continue;
                    }
                    let Ok(song_id) = Uuid::parse_str(song_str) else {
                        continue;
                    };
                    if let Some(singer_key) = doc
                        .get("key")
                        .and_then(Value::as_str)
                        .filter(|k| !k.is_empty())
                    {
                        keys_by_song
                            .entry(song_id)
                            .or_insert_with(|| BackupSingerKey {
                                song_id,
                                key: singer_key.to_string(),
                            });
                    }
                }
            }
        }

        if table_exists(&conn, "api_song_edits") {
            let mut stmt = conn
                .prepare("SELECT scope, song_id, song, base_revision FROM api_song_edits ORDER BY scope, song_id")
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, Option<u64>>(3)?,
                    ))
                })
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            for (scope, song_str, raw, base_rev) in rows {
                if scope_cache_hidden(&conn, &scope) {
                    continue;
                }
                let Ok(song_id) = Uuid::parse_str(&song_str) else {
                    continue;
                };
                let Ok(mut song) = serde_json::from_str::<Song>(&raw) else {
                    continue;
                };
                song.id = song_id;
                let entry =
                    variants_by_song
                        .entry(song_id)
                        .or_insert_with(|| BackupPersonalVariant {
                            song_id,
                            song_title: song.title.clone(),
                            song_key: song.key.clone(),
                            variant: None,
                            base_revision: base_rev,
                            local_edit_song: None,
                        });
                if entry.local_edit_song.is_none() {
                    entry.local_edit_song = Some(song);
                }
            }
        }

        let _ = conn.execute_batch("ROLLBACK;");
    }

    Ok((
        variants_by_song.into_values().collect(),
        keys_by_song.into_values().collect(),
    ))
}

fn sanitize_service_with_media(
    service: &BackupService,
    media_sources: &[BackupMediaSource],
) -> BackupService {
    let mut by_path: BTreeMap<String, Uuid> = BTreeMap::new();
    for src in media_sources {
        by_path.insert(
            src.disk_path
                .to_string_lossy()
                .replace('\\', "/")
                .to_ascii_lowercase(),
            src.id,
        );
    }
    let map_ref = |raw: &Option<String>| -> Option<String> {
        let value = raw.as_ref()?;
        let normalized = value.replace('\\', "/").to_ascii_lowercase();
        if let Some(id) = by_path.get(&normalized) {
            Some(format!("asset:{id}"))
        } else if value.starts_with("asset:") {
            Some(value.clone())
        } else {
            // Strip local filesystem directory prefixes when matching by basename or fallback.
            Path::new(value)
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
        }
    };
    let mut out = service.clone();
    for entry in &mut out.entries {
        entry.background_image = map_ref(&entry.background_image);
        entry.media_path = map_ref(&entry.media_path);
        for slide in &mut entry.slides {
            slide.image_path = map_ref(&slide.image_path);
        }
    }
    out
}

pub fn read_allowlisted_payload_from_store(
    data_dir: &Path,
    db_path: &Path,
    options: &BackupCreateOptions,
    extras: &BackupExtraInputs,
) -> Result<BackupPayload, String> {
    let conn = Connection::open(db_path)
        .map_err(|e| format!("No se pudo abrir la biblioteca para respaldo: {e}"))?;
    conn.busy_timeout(Duration::from_secs(5))
        .map_err(|e| e.to_string())?;
    conn.execute_batch("BEGIN;")
        .map_err(|e| format!("No se pudo iniciar la instantánea coherente: {e}"))?;
    let library = read_library(&conn)?;
    let detached_variants = load_detached_variants_conn(&conn)?;
    let _ = conn.execute_batch("END;");

    let (personal_variants, singer_keys) =
        collect_personal_variants_from_api_dbs(data_dir, &library.songs)?;

    let service = if options.include_service {
        extras
            .service
            .as_ref()
            .map(|s| sanitize_service_with_media(s, &extras.media_sources))
    } else {
        None
    };

    let preferences = if options.include_preferences {
        extras.preferences.clone()
    } else {
        None
    };

    Ok(BackupPayload {
        format_version: FORMAT_VERSION,
        songs: library.songs,
        setlists: library.setlists,
        personal_variants,
        detached_variants,
        singer_keys,
        service,
        preferences,
    })
}

fn collect_media_inputs(
    sources: &[BackupMediaSource],
    options: &BackupCreateOptions,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(BackupProgress),
) -> Result<Vec<MediaAssetInput>, String> {
    let mut seen_ids = BTreeSet::new();
    let mut out = Vec::new();
    let total = sources.len();
    for (idx, src) in sources.iter().enumerate() {
        check_cancelled(cancel)?;
        if !seen_ids.insert(src.id) {
            continue;
        }
        on_progress(BackupProgress {
            stage: "media".into(),
            current: idx + 1,
            total,
            detail: src.name.clone(),
        });
        let rel = if src.relative_path.is_empty() {
            sanitize_media_filename(&src.name)
        } else {
            src.relative_path.replace('\\', "/")
        };
        validate_safe_relative_path(&rel)?;
        let Ok(bytes) = fs::read(&src.disk_path) else {
            // Missing on disk: keep reference if deterministic? Without bytes we only have name unless readable.
            continue;
        };
        let size_bytes = bytes.len() as u64;
        let sha256 = sha256_hex(&bytes);
        let embedded = options.include_media && size_bytes <= options.media_max_bytes;
        let archive_path =
            embedded.then(|| format!("media/{}-{}", src.id, sanitize_media_filename(&src.name)));
        out.push(MediaAssetInput {
            meta: BackupMediaRef {
                id: src.id,
                sha256,
                name: src.name.clone(),
                relative_path: rel,
                mime: src.mime.clone(),
                size_bytes,
                embedded,
                archive_path,
            },
            bytes: embedded.then_some(bytes),
        });
    }
    Ok(out)
}

fn fresh_entropy() -> BackupEntropy {
    let mut salt = [0u8; 16];
    let mut seed = [0u8; 32];
    OsRng.fill_bytes(&mut salt);
    OsRng.fill_bytes(&mut seed);
    BackupEntropy { salt, seed }
}

fn write_bytes_atomic(target: &Path, bytes: &[u8], cancel: &AtomicBool) -> Result<(), String> {
    check_cancelled(cancel)?;
    let parent = target
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .ok_or("Ruta de copia sin directorio padre")?;
    fs::create_dir_all(parent)
        .map_err(|e| format!("No se pudo preparar la carpeta de copias: {e}"))?;
    let file_name = target
        .file_name()
        .ok_or("Nombre de archivo de copia inválido")?
        .to_string_lossy();
    let pending = parent.join(format!("{file_name}.pending-{}", Uuid::new_v4()));

    let write_res = (|| -> Result<(), String> {
        let mut file = fs::File::create(&pending)
            .map_err(|e| format!("No se pudo crear archivo temporal de copia: {e}"))?;
        for chunk in bytes.chunks(256 * 1024) {
            if cancel.load(Ordering::Relaxed) {
                return Err("Operación de respaldo cancelada por el usuario".into());
            }
            file.write_all(chunk)
                .map_err(|e| format!("Error al escribir copia de seguridad: {e}"))?;
        }
        file.sync_all()
            .map_err(|e| format!("No se pudo sincronizar la copia en disco: {e}"))?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&pending);
        return Err(err);
    }
    if cancel.load(Ordering::Relaxed) {
        let _ = fs::remove_file(&pending);
        return Err("Operación de respaldo cancelada por el usuario".into());
    }
    fs::rename(&pending, target).map_err(|e| {
        let _ = fs::remove_file(&pending);
        format!("No se pudo finalizar el archivo de copia: {e}")
    })?;
    Ok(())
}

struct BackupPaths<'a> {
    data_dir: &'a Path,
    db_path: &'a Path,
    target_path: &'a Path,
}

fn create_backup_at_ms(
    paths: BackupPaths<'_>,
    options: &BackupCreateOptions,
    extras: &BackupExtraInputs,
    now_ms: u64,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(BackupProgress),
) -> Result<BackupCreateResult, String> {
    let data_dir = paths.data_dir;
    let db_path = paths.db_path;
    let target_path = paths.target_path;
    check_cancelled(cancel)?;
    on_progress(BackupProgress {
        stage: "preparing".into(),
        current: 0,
        total: 4,
        detail: "Iniciando respaldo local".into(),
    });
    let payload = read_allowlisted_payload_from_store(data_dir, db_path, options, extras)?;
    check_cancelled(cancel)?;
    on_progress(BackupProgress {
        stage: "collecting".into(),
        current: 1,
        total: 4,
        detail: format!(
            "{} canciones, {} repertorios",
            payload.songs.len(),
            payload.setlists.len()
        ),
    });
    let media = collect_media_inputs(&extras.media_sources, options, cancel, on_progress)?;
    check_cancelled(cancel)?;

    on_progress(BackupProgress {
        stage: if options.password.is_some() {
            "encrypting".into()
        } else {
            "packing".into()
        },
        current: 2,
        total: 4,
        detail: "Empaquetando y verificando integridad".into(),
    });

    let backup_id = Uuid::new_v4();
    let (_, created_at_iso) = format_utc_date_and_iso(now_ms);
    let mut warnings = Vec::new();
    if options.platform != BackupPlatform::DesktopWindows && options.include_service {
        warnings.push("El servicio de proyección solo aplica a Desktop".into());
    }
    let archive_bytes = pack_backup_archive(
        BackupMetadataArgs {
            backup_id,
            app_version: options.app_version.clone(),
            created_at_ms: now_ms,
            created_at_iso,
            source_platform: options.platform,
            kind: options.kind,
            platform_warnings: warnings,
        },
        &payload,
        &media,
        options.password.as_deref(),
        Some(fresh_entropy()),
    )?;
    check_cancelled(cancel)?;

    on_progress(BackupProgress {
        stage: "writing".into(),
        current: 3,
        total: 4,
        detail: target_path.to_string_lossy().into_owned(),
    });
    if let Err(err) = write_bytes_atomic(target_path, &archive_bytes, cancel) {
        on_progress(BackupProgress {
            stage: if err.contains("cancel") {
                "cancelled".into()
            } else {
                "error".into()
            },
            current: 3,
            total: 4,
            detail: err.clone(),
        });
        return Err(err);
    }

    let manifest = lumenstage_core::backup::inspect_backup_archive(&archive_bytes)?;
    on_progress(BackupProgress {
        stage: "done".into(),
        current: 4,
        total: 4,
        detail: "Copia creada correctamente".into(),
    });

    Ok(BackupCreateResult {
        backup_id,
        path: target_path.to_path_buf(),
        bytes_written: archive_bytes.len() as u64,
        manifest,
        pruned_auto_files: 0,
    })
}

pub fn create_backup_bytes(
    data_dir: &Path,
    db_path: &Path,
    options: &BackupCreateOptions,
    extras: &BackupExtraInputs,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(BackupProgress),
) -> Result<(Vec<u8>, BackupManifest), String> {
    check_cancelled(cancel)?;
    on_progress(BackupProgress {
        stage: "collecting".into(),
        current: 1,
        total: 3,
        detail: "Recopilando biblioteca local".into(),
    });
    let payload = read_allowlisted_payload_from_store(data_dir, db_path, options, extras)?;
    let media = collect_media_inputs(&extras.media_sources, options, cancel, on_progress)?;
    check_cancelled(cancel)?;
    on_progress(BackupProgress {
        stage: if options.password.is_some() {
            "encrypting".into()
        } else {
            "packing".into()
        },
        current: 2,
        total: 3,
        detail: "Empaquetando copia portátil".into(),
    });
    let now_ms = now_unix_ms();
    let (_, created_at_iso) = format_utc_date_and_iso(now_ms);
    let mut warnings = Vec::new();
    if options.platform != BackupPlatform::DesktopWindows && options.include_service {
        warnings.push("El servicio de proyección solo aplica a Desktop".into());
    }
    let archive_bytes = pack_backup_archive(
        BackupMetadataArgs {
            backup_id: Uuid::new_v4(),
            app_version: options.app_version.clone(),
            created_at_ms: now_ms,
            created_at_iso,
            source_platform: options.platform,
            kind: options.kind,
            platform_warnings: warnings,
        },
        &payload,
        &media,
        options.password.as_deref(),
        Some(fresh_entropy()),
    )?;
    let manifest = lumenstage_core::backup::inspect_backup_archive(&archive_bytes)?;
    on_progress(BackupProgress {
        stage: "done".into(),
        current: 3,
        total: 3,
        detail: "Copia portátil lista".into(),
    });
    Ok((archive_bytes, manifest))
}

pub fn create_backup_to_file(
    data_dir: &Path,
    db_path: &Path,
    target_path: &Path,
    options: &BackupCreateOptions,
    extras: &BackupExtraInputs,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(BackupProgress),
) -> Result<BackupCreateResult, String> {
    create_backup_at_ms(
        BackupPaths {
            data_dir,
            db_path,
            target_path,
        },
        options,
        extras,
        now_unix_ms(),
        cancel,
        on_progress,
    )
}

fn rotate_auto_daily_files(auto_dir: &Path, keep: usize) -> Result<usize, String> {
    let entries = match fs::read_dir(auto_dir) {
        Ok(e) => e,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(0),
        Err(e) => return Err(e.to_string()),
    };
    let mut files: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.extension().is_some_and(|ext| ext == "proyectabackup")
                && p.file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.starts_with("auto-"))
        })
        .collect();
    files.sort();
    let mut pruned = 0usize;
    if files.len() > keep {
        for old in &files[..files.len() - keep] {
            if fs::remove_file(old).is_ok() {
                pruned += 1;
            }
        }
    }
    Ok(pruned)
}

pub fn maybe_create_auto_daily_backup(
    data_dir: &Path,
    db_path: &Path,
    platform: BackupPlatform,
    app_version: &str,
    extras: &BackupExtraInputs,
    now_ms: u64,
) -> Result<Option<BackupCreateResult>, String> {
    if !db_path.is_file() {
        return Ok(None);
    }
    let options = BackupCreateOptions {
        platform,
        app_version: app_version.to_string(),
        kind: BackupKind::AutoDaily,
        include_service: extras.service.is_some(),
        include_media: false, // Decision 2A: auto daily excludes heavy attachments
        media_max_bytes: 0,
        include_preferences: extras.preferences.is_some(),
        password: None,
    };
    let payload = read_allowlisted_payload_from_store(data_dir, db_path, &options, extras)?;
    let fingerprint = sha256_hex(
        &serde_json::to_vec(&payload).map_err(|e| format!("Error al calcular huella: {e}"))?,
    );
    let (today, _) = format_utc_date_and_iso(now_ms);
    let backups_root = data_dir.join("backups");
    let state_path = backups_root.join("auto-state.json");
    let prev_state: AutoBackupState = fs::read(&state_path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    if prev_state.last_date == today && prev_state.last_fingerprint == fingerprint {
        return Ok(None);
    }

    let auto_dir = backups_root.join("auto");
    fs::create_dir_all(&auto_dir).map_err(|e| e.to_string())?;
    let file_name = format!(
        "auto-{today}-{now_ms:016}-{}.proyectabackup",
        &Uuid::new_v4().to_string()[..8]
    );
    let target = auto_dir.join(file_name);
    let cancel = AtomicBool::new(false);
    let mut res = create_backup_at_ms(
        BackupPaths {
            data_dir,
            db_path,
            target_path: &target,
        },
        &options,
        extras,
        now_ms,
        &cancel,
        &mut |_| {},
    )?;
    res.pruned_auto_files = rotate_auto_daily_files(&auto_dir, AUTO_DAILY_RETENTION)?;
    let state_bytes = serde_json::to_vec_pretty(&AutoBackupState {
        last_date: today,
        last_fingerprint: fingerprint,
    })
    .map_err(|e| e.to_string())?;
    let _ = write_bytes_atomic(&state_path, &state_bytes, &cancel);
    Ok(Some(res))
}

pub fn create_pre_migration_backup(
    data_dir: &Path,
    db_path: &Path,
    platform: BackupPlatform,
    app_version: &str,
    extras: &BackupExtraInputs,
    now_ms: u64,
) -> Result<BackupCreateResult, String> {
    let (today, _) = format_utc_date_and_iso(now_ms);
    let premig_dir = data_dir.join("backups").join("pre-migration");
    fs::create_dir_all(&premig_dir).map_err(|e| e.to_string())?;
    let file_name = format!(
        "premig-{today}-{now_ms:016}-{}.proyectabackup",
        &Uuid::new_v4().to_string()[..8]
    );
    let target = premig_dir.join(file_name);
    let options = BackupCreateOptions {
        platform,
        app_version: app_version.to_string(),
        kind: BackupKind::PreMigration,
        include_service: extras.service.is_some(),
        include_media: false,
        media_max_bytes: 0,
        include_preferences: extras.preferences.is_some(),
        password: None,
    };
    let cancel = AtomicBool::new(false);
    create_backup_at_ms(
        BackupPaths {
            data_dir,
            db_path,
            target_path: &target,
        },
        &options,
        extras,
        now_ms,
        &cancel,
        &mut |_| {},
    )
}

#[derive(Debug, Clone)]
pub struct NativeRestorePaths<'a> {
    pub data_dir: &'a Path,
    pub db_path: &'a Path,
    pub assets_dir: &'a Path,
}

#[derive(Debug, Clone, Default)]
pub struct NativeCurrentState {
    pub service: Option<BackupService>,
    pub preferences: Option<BackupPreferences>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeRestoreOutcome {
    pub outcome: RestoreApplyOutcome,
    pub restored_service: Option<BackupService>,
    pub restored_preferences: Option<BackupPreferences>,
    pub missing_media_ids: Vec<Uuid>,
    pub written_media_paths: BTreeMap<Uuid, PathBuf>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActiveApiScope {
    pub db_path: PathBuf,
    pub scope: String,
    pub user_id: String,
}

fn collect_remote_song_ids_and_active_scopes(
    data_dir: &Path,
) -> Result<(BTreeSet<Uuid>, Vec<ActiveApiScope>), String> {
    let mut known_songs = BTreeSet::new();
    let mut active_scopes = Vec::new();
    let entries = match fs::read_dir(data_dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Ok((known_songs, active_scopes))
        }
        Err(e) => return Err(format!("No se pudo leer el directorio local: {e}")),
    };
    let mut api_paths = Vec::new();
    for entry in entries.filter_map(Result::ok) {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with("api-") && name.ends_with(".sqlite3") && entry.path().is_file() {
            api_paths.push(entry.path());
        }
    }
    api_paths.sort();

    for path in api_paths {
        let conn = Connection::open(&path)
            .map_err(|e| format!("No se pudo leer {} para restaurar: {e}", path.display()))?;
        conn.busy_timeout(Duration::from_secs(3))
            .map_err(|e| e.to_string())?;
        for table in ["api_cache", "api_snapshot"] {
            if !table_exists(&conn, table) {
                continue;
            }
            let sql = format!("SELECT scope, id, document FROM {table} WHERE kind='song'");
            let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                    ))
                })
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            for (scope, id_str, raw) in rows {
                if scope_cache_hidden(&conn, &scope) {
                    continue;
                }
                if let Some(user_id) = scope.split(':').nth(2) {
                    if !active_scopes
                        .iter()
                        .any(|s| s.db_path == path && s.scope == scope)
                    {
                        active_scopes.push(ActiveApiScope {
                            db_path: path.clone(),
                            scope: scope.clone(),
                            user_id: user_id.to_string(),
                        });
                    }
                }
                if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                    if v["document"]["deleted"] != true {
                        if let Ok(id) = Uuid::parse_str(&id_str) {
                            known_songs.insert(id);
                        }
                    }
                }
            }
        }
        if table_exists(&conn, "api_cursors") {
            let mut stmt = conn
                .prepare("SELECT scope FROM api_cursors")
                .map_err(|e| e.to_string())?;
            let scopes = stmt
                .query_map([], |r| r.get::<_, String>(0))
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            for scope in scopes {
                if !scope_cache_hidden(&conn, &scope) {
                    if let Some(user_id) = scope.split(':').nth(2).map(str::to_string) {
                        if !active_scopes
                            .iter()
                            .any(|s| s.db_path == path && s.scope == scope)
                        {
                            active_scopes.push(ActiveApiScope {
                                db_path: path.clone(),
                                scope,
                                user_id,
                            });
                        }
                    }
                }
            }
        }
    }
    Ok((known_songs, active_scopes))
}

fn scan_media_sha256_in_dir(assets_dir: &Path) -> BTreeMap<String, PathBuf> {
    let mut map = BTreeMap::new();
    let Ok(entries) = fs::read_dir(assets_dir) else {
        return map;
    };
    for entry in entries.filter_map(Result::ok) {
        let p = entry.path();
        if p.is_file() {
            if let Ok(bytes) = fs::read(&p) {
                map.entry(sha256_hex(&bytes)).or_insert(p);
            }
        }
    }
    map
}

pub fn load_local_restore_state(
    data_dir: &Path,
    db_path: &Path,
    current: &NativeCurrentState,
) -> Result<(LocalRestoreState, Vec<ActiveApiScope>), String> {
    let store = SongbookStore::open(db_path)?;
    let library = store.load()?;
    let detached_variants = load_detached_variants(&store)?;
    let (personal_variants, singer_keys) =
        collect_personal_variants_from_api_dbs(data_dir, &library.songs)?;
    let (known_base_song_ids, active_scopes) = collect_remote_song_ids_and_active_scopes(data_dir)?;
    let state = LocalRestoreState {
        songs: library.songs,
        setlists: library.setlists,
        personal_variants,
        detached_variants,
        singer_keys,
        known_base_song_ids,
        service: current.service.clone(),
        preferences: current.preferences.clone(),
    };
    Ok((state, active_scopes))
}

pub fn preview_backup_archive_for_store(
    paths: NativeRestorePaths<'_>,
    archive_bytes: &[u8],
    password: Option<&str>,
    target_platform: BackupPlatform,
    categories: &RestoreCategories,
    current: &NativeCurrentState,
) -> Result<(LoadedBackup, RestorePreview), String> {
    let loaded = unpack_backup_archive(archive_bytes, password)?;
    let (local_state, _) = load_local_restore_state(paths.data_dir, paths.db_path, current)?;
    let existing_sha_map = scan_media_sha256_in_dir(paths.assets_dir);
    let existing_shas: BTreeSet<String> = existing_sha_map.keys().cloned().collect();
    let preview = build_restore_preview(
        &local_state,
        &loaded,
        target_platform,
        categories,
        &existing_shas,
    );
    Ok((loaded, preview))
}

fn write_restored_variants_to_api_scope(
    active_scopes: &[ActiveApiScope],
    variants: &[BackupPersonalVariant],
    singer_keys: &[BackupSingerKey],
    known_base_song_ids: &BTreeSet<Uuid>,
) -> Result<(), String> {
    let Some(first) = active_scopes.first() else {
        return Ok(());
    };
    let api_path = &first.db_path;
    let scope = &first.scope;
    let user_id = &first.user_id;
    let mut conn = Connection::open(api_path).map_err(|e| {
        format!(
            "No se pudo abrir {} para restaurar variantes: {e}",
            api_path.display()
        )
    })?;
    conn.busy_timeout(Duration::from_secs(3))
        .map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    for v in variants {
        if !known_base_song_ids.contains(&v.song_id) {
            continue;
        }
        if let Some(own) = &v.variant {
            let key = format!("variants:{}", v.song_id);
            let doc = serde_json::json!({ "variants": [], "own": own, "next": null }).to_string();
            tx.execute(
                "INSERT INTO api_private_catalog(scope,key,document) VALUES(?,?,?) ON CONFLICT(scope,key) DO UPDATE SET document=excluded.document",
                params![scope, key, doc],
            )
            .map_err(|e| e.to_string())?;
        }
    }
    for k in singer_keys {
        if !known_base_song_ids.contains(&k.song_id) {
            continue;
        }
        let key = format!("key:{}:{}", k.song_id, user_id);
        let doc = serde_json::json!({ "key": k.key }).to_string();
        tx.execute(
            "INSERT INTO api_private_catalog(scope,key,document) VALUES(?,?,?) ON CONFLICT(scope,key) DO UPDATE SET document=excluded.document",
            params![scope, key, doc],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

fn rewrite_service_media_paths(
    service: &mut BackupService,
    resolved_paths: &BTreeMap<Uuid, PathBuf>,
    missing_ids: &BTreeSet<Uuid>,
) {
    let map_val = |val: &mut Option<String>| -> bool {
        let Some(current) = val.as_ref() else {
            return false;
        };
        let Some(id_str) = current.strip_prefix("asset:") else {
            return false;
        };
        let Ok(id) = Uuid::parse_str(id_str) else {
            return false;
        };
        if let Some(disk_path) = resolved_paths.get(&id) {
            *val = Some(disk_path.to_string_lossy().into_owned());
            false
        } else {
            missing_ids.contains(&id)
        }
    };
    for entry in &mut service.entries {
        let mut missing = map_val(&mut entry.background_image);
        missing |= map_val(&mut entry.media_path);
        for slide in &mut entry.slides {
            missing |= map_val(&mut slide.image_path);
        }
        entry.media_missing = missing;
    }
}

pub fn apply_backup_archive_to_store(
    paths: NativeRestorePaths<'_>,
    archive_bytes: &[u8],
    password: Option<&str>,
    target_platform: BackupPlatform,
    request: &RestoreApplyRequest,
    relocated_media: &BTreeMap<Uuid, PathBuf>,
    current: &NativeCurrentState,
) -> Result<NativeRestoreOutcome, String> {
    let loaded = unpack_backup_archive(archive_bytes, password)?;
    let (mut state, active_scopes) =
        load_local_restore_state(paths.data_dir, paths.db_path, current)?;

    let staging_dir = paths
        .assets_dir
        .join(format!(".restore-staging-{}", Uuid::new_v4()));
    let mut staged_files: Vec<(Uuid, PathBuf, PathBuf)> = Vec::new();
    let mut created_media = Vec::new();
    let mut library_committed = false;
    let mut resolved_media_paths: BTreeMap<Uuid, PathBuf> = BTreeMap::new();
    let mut missing_media_ids: BTreeSet<Uuid> = BTreeSet::new();

    let stage_result = (|| -> Result<NativeRestoreOutcome, String> {
        if request.categories.media && target_platform == BackupPlatform::DesktopWindows {
            let existing_by_sha = scan_media_sha256_in_dir(paths.assets_dir);
            for media_ref in &loaded.manifest.media {
                if let Some(relocated) = relocated_media.get(&media_ref.id) {
                    let bytes = fs::read(relocated).map_err(|e| {
                        format!(
                            "No se pudo leer el archivo relocalizado {}: {e}",
                            relocated.display()
                        )
                    })?;
                    if sha256_hex(&bytes) != media_ref.sha256 {
                        return Err(format!(
                            "El archivo seleccionado para {} no coincide con la huella SHA-256 original",
                            media_ref.name
                        ));
                    }
                    if let Some(existing) = existing_by_sha.get(&media_ref.sha256) {
                        resolved_media_paths.insert(media_ref.id, existing.clone());
                        continue;
                    }
                    fs::create_dir_all(&staging_dir).map_err(|e| e.to_string())?;
                    let safe_name = format!(
                        "{}-{}",
                        media_ref.id,
                        sanitize_media_filename(&media_ref.name)
                    );
                    let stage_path = staging_dir.join(&safe_name);
                    fs::write(&stage_path, &bytes).map_err(|e| e.to_string())?;
                    staged_files.push((
                        media_ref.id,
                        stage_path,
                        paths.assets_dir.join(&safe_name),
                    ));
                } else if let Some(existing) = existing_by_sha.get(&media_ref.sha256) {
                    resolved_media_paths.insert(media_ref.id, existing.clone());
                } else if media_ref.embedded {
                    let bytes = loaded
                        .media_bytes
                        .get(&media_ref.id)
                        .ok_or("Faltan bytes del recurso embebido")?;
                    fs::create_dir_all(&staging_dir).map_err(|e| e.to_string())?;
                    let safe_name = format!(
                        "{}-{}",
                        media_ref.id,
                        sanitize_media_filename(&media_ref.name)
                    );
                    let stage_path = staging_dir.join(&safe_name);
                    fs::write(&stage_path, bytes).map_err(|e| e.to_string())?;
                    staged_files.push((
                        media_ref.id,
                        stage_path,
                        paths.assets_dir.join(&safe_name),
                    ));
                } else {
                    missing_media_ids.insert(media_ref.id);
                }
            }
        }

        let outcome = apply_restore_to_state(
            &mut state,
            &loaded,
            target_platform,
            request,
            &mut Uuid::new_v4,
        )?;

        let mut store = SongbookStore::open(paths.db_path)?;
        let tx = store.connection.transaction().map_err(|e| e.to_string())?;
        let library = RehearsalLibrary {
            songs: state.songs.clone(),
            setlists: state.setlists.clone(),
        };
        let lib_json = serde_json::to_string(&library).map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO rehearsal_state(id, document) VALUES(1, ?1) ON CONFLICT(id) DO UPDATE SET document=excluded.document",
            [&lib_json],
        )
        .map_err(|e| format!("Error al restaurar canciones y repertorios: {e}"))?;
        tx.execute("DELETE FROM local_detached_variants", [])
            .map_err(|e| format!("Error al actualizar variantes desvinculadas: {e}"))?;
        for d in &state.detached_variants {
            let raw = serde_json::to_string(d).map_err(|e| e.to_string())?;
            tx.execute(
                "INSERT INTO local_detached_variants(id, song_id, document) VALUES(?,?,?)",
                params![d.id.to_string(), d.song_id.to_string(), raw],
            )
            .map_err(|e| format!("Error al guardar variante desvinculada: {e}"))?;
        }
        for (id, from, to) in &staged_files {
            let mut install = || -> std::io::Result<()> {
                let mut source = fs::File::open(from)?;
                let mut destination = fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(to)?;
                created_media.push(to.clone());
                std::io::copy(&mut source, &mut destination)?;
                destination.sync_all()
            };
            install().map_err(|e| format!("No se pudo instalar recurso restaurado: {e}"))?;
            resolved_media_paths.insert(*id, to.clone());
        }
        tx.commit()
            .map_err(|e| format!("Error al confirmar la restauración en SQLite: {e}"))?;
        library_committed = true;

        write_restored_variants_to_api_scope(
            &active_scopes,
            &state.personal_variants,
            &state.singer_keys,
            &state.known_base_song_ids,
        )?;

        let mut restored_service = if outcome.service_applied {
            state.service.clone()
        } else {
            None
        };
        if let Some(svc) = restored_service.as_mut() {
            rewrite_service_media_paths(svc, &resolved_media_paths, &missing_media_ids);
        }
        let restored_preferences = if outcome.preferences_applied {
            state.preferences.clone()
        } else {
            None
        };
        Ok(NativeRestoreOutcome {
            outcome,
            restored_service,
            restored_preferences,
            missing_media_ids: missing_media_ids.into_iter().collect(),
            written_media_paths: resolved_media_paths,
        })
    })();

    let _ = fs::remove_dir_all(&staging_dir);
    if let Err(mut err) = stage_result {
        if !library_committed {
            for path in created_media {
                if let Err(cleanup) = fs::remove_file(&path) {
                    err.push_str(&format!(
                        "; no se pudo retirar {}: {cleanup}",
                        path.display()
                    ));
                }
            }
        }
        return Err(err);
    }
    stage_result
}

pub fn relink_detached_variants_in_store(
    data_dir: &Path,
    db_path: &Path,
) -> Result<Vec<DetachedVariant>, String> {
    let (known_remote, active_scopes) = collect_remote_song_ids_and_active_scopes(data_dir)?;
    let mut store = SongbookStore::open(db_path)?;
    let library = store.load()?;
    let mut available = known_remote;
    for s in &library.songs {
        available.insert(s.id);
    }
    let mut detached = load_detached_variants(&store)?;
    if detached.is_empty() {
        return Ok(Vec::new());
    }
    let relinked = relink_detached_variants(&mut detached, &available);
    if relinked.is_empty() {
        return Ok(Vec::new());
    }

    let variants: Vec<BackupPersonalVariant> = relinked
        .iter()
        .filter(|d| d.variant.is_some() || d.local_edit_song.is_some())
        .map(|d| BackupPersonalVariant {
            song_id: d.song_id,
            song_title: d.song_title.clone(),
            song_key: d.song_key.clone(),
            variant: d.variant.clone(),
            base_revision: d.base_revision,
            local_edit_song: d.local_edit_song.clone(),
        })
        .collect();
    let singer_keys: Vec<BackupSingerKey> = relinked
        .iter()
        .filter_map(|d| {
            d.singer_key.as_ref().map(|k| BackupSingerKey {
                song_id: d.song_id,
                key: k.clone(),
            })
        })
        .collect();
    write_restored_variants_to_api_scope(&active_scopes, &variants, &singer_keys, &available)?;

    let tx = store.connection.transaction().map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM local_detached_variants", [])
        .map_err(|e| e.to_string())?;
    for item in &detached {
        let raw = serde_json::to_string(item).map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO local_detached_variants(id, song_id, document) VALUES(?,?,?)",
            params![item.id.to_string(), item.song_id.to_string(), raw],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(relinked)
}

pub fn promote_detached_variant_in_store(
    db_path: &Path,
    detached_id: Uuid,
) -> Result<Song, String> {
    let mut store = SongbookStore::open(db_path)?;
    let mut library = store.load()?;
    let mut detached = load_detached_variants(&store)?;
    let new_song = promote_detached_variant_to_song(
        &mut library.songs,
        &mut detached,
        detached_id,
        Uuid::new_v4(),
    )?;
    let tx = store.connection.transaction().map_err(|e| e.to_string())?;
    let lib_json = serde_json::to_string(&library).map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO rehearsal_state(id, document) VALUES(1, ?1) ON CONFLICT(id) DO UPDATE SET document=excluded.document",
        [&lib_json],
    )
    .map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM local_detached_variants", [])
        .map_err(|e| e.to_string())?;
    for item in &detached {
        let raw = serde_json::to_string(item).map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO local_detached_variants(id, song_id, document) VALUES(?,?,?)",
            params![item.id.to_string(), item.song_id.to_string(), raw],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(new_song)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum StorageFailureKind {
    Corrupt,
    PermissionDenied,
    NoSpace,
    Locked,
    IncompatibleVersion,
    IoError,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalBackupSummary {
    pub path: String,
    pub file_name: String,
    pub manifest: BackupManifest,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageDiagnostic {
    pub damaged: bool,
    pub fresh_install: bool,
    pub kind: Option<StorageFailureKind>,
    pub title: String,
    pub message: String,
    pub limits_notice: String,
    pub original_path: String,
    pub quarantined_to: Option<String>,
    pub can_restore_or_start_fresh: bool,
    pub available_backups: Vec<LocalBackupSummary>,
}

pub fn list_available_local_backups(data_dir: &Path) -> Vec<LocalBackupSummary> {
    let mut found = Vec::new();
    for sub in ["auto", "pre-migration", ""] {
        let dir = if sub.is_empty() {
            data_dir.join("backups")
        } else {
            data_dir.join("backups").join(sub)
        };
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.filter_map(Result::ok) {
            let p = entry.path();
            if p.is_file() && p.extension().is_some_and(|e| e == "proyectabackup") {
                if let Ok(bytes) = fs::read(&p) {
                    if let Ok(manifest) = lumenstage_core::backup::inspect_backup_archive(&bytes) {
                        found.push(LocalBackupSummary {
                            path: p.to_string_lossy().into_owned(),
                            file_name: entry.file_name().to_string_lossy().into_owned(),
                            manifest,
                        });
                    }
                }
            }
        }
    }
    found.sort_by_key(|a| std::cmp::Reverse(a.manifest.created_at_ms));
    found
}

pub fn classify_storage_failure(
    message: &str,
    io_kind: Option<std::io::ErrorKind>,
) -> StorageFailureKind {
    if let Some(kind) = io_kind {
        if kind == std::io::ErrorKind::PermissionDenied {
            return StorageFailureKind::PermissionDenied;
        }
        if kind == std::io::ErrorKind::StorageFull {
            return StorageFailureKind::NoSpace;
        }
    }
    let lower = message.to_ascii_lowercase();
    if lower.contains("versión más reciente") || lower.contains("version incompatible") {
        StorageFailureKind::IncompatibleVersion
    } else if lower.contains("locked")
        || lower.contains("busy")
        || lower.contains("bloquead")
        || lower.contains("en uso")
    {
        StorageFailureKind::Locked
    } else if lower.contains("readonly")
        || lower.contains("permission denied")
        || lower.contains("acceso denegado")
        || lower.contains("permiso")
        || lower.contains("solo lectura")
    {
        StorageFailureKind::PermissionDenied
    } else if lower.contains("disk full")
        || lower.contains("database or disk is full")
        || lower.contains("no space")
        || lower.contains("espacio insuficiente")
    {
        StorageFailureKind::NoSpace
    } else if lower.contains("not a database")
        || lower.contains("malformed")
        || lower.contains("corrupt")
        || lower.contains("dañad")
        || lower.contains("truncad")
        || lower.contains("no se puede leer")
        || lower.contains("json")
    {
        StorageFailureKind::Corrupt
    } else {
        StorageFailureKind::IoError
    }
}

fn validate_existing_sqlite_header_and_quick_check(
    db_path: &Path,
) -> Result<bool, (StorageFailureKind, String)> {
    let meta = match fs::metadata(db_path) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(e) => {
            return Err((
                classify_storage_failure(&e.to_string(), Some(e.kind())),
                e.to_string(),
            ))
        }
    };
    if !meta.is_file() {
        return Err((
            StorageFailureKind::IoError,
            "La ruta de la biblioteca existe pero no es un archivo válido".into(),
        ));
    }
    if meta.permissions().readonly() {
        return Err((
            StorageFailureKind::PermissionDenied,
            "El archivo de biblioteca tiene permiso de solo lectura; revisa los permisos de la carpeta".into(),
        ));
    }
    if meta.len() < 16 {
        return Err((
            StorageFailureKind::Corrupt,
            "La base local existe pero está vacía o truncada (posible cierre inesperado)".into(),
        ));
    }
    let header = fs::read(db_path).map_err(|e| {
        (
            classify_storage_failure(&e.to_string(), Some(e.kind())),
            e.to_string(),
        )
    })?;
    if !header.starts_with(b"SQLite format 3\0") {
        return Err((
            StorageFailureKind::Corrupt,
            "El archivo local no tiene cabecera SQLite válida; no se reemplazará automáticamente"
                .into(),
        ));
    }
    let conn = Connection::open(db_path).map_err(|e| {
        let msg = e.to_string();
        (classify_storage_failure(&msg, None), msg)
    })?;
    let _ = conn.busy_timeout(Duration::from_millis(50));
    let check: String = conn
        .query_row("PRAGMA quick_check(1)", [], |r| r.get(0))
        .map_err(|e| {
            let msg = e.to_string();
            (classify_storage_failure(&msg, None), msg)
        })?;
    if check != "ok" {
        return Err((
            StorageFailureKind::Corrupt,
            format!("Comprobación de integridad SQLite fallida: {check}"),
        ));
    }
    Ok(true)
}

fn build_diagnostic(
    data_dir: &Path,
    db_path: &Path,
    kind: StorageFailureKind,
    detail: &str,
) -> StorageDiagnostic {
    let (title, message, can_recover) = match kind {
        StorageFailureKind::Corrupt => (
            "La base de datos local está dañada",
            format!("No se pudo abrir tu biblioteca local sin riesgo ({detail}). El archivo original se conserva intacto."),
            true,
        ),
        StorageFailureKind::IncompatibleVersion => (
            "La base pertenece a una versión más reciente",
            format!("{detail}. El archivo original se conserva intacto."),
            true,
        ),
        StorageFailureKind::Locked => (
            "La base de datos está bloqueada por otro proceso",
            "Otro proceso o ventana de Proyecta mantiene abierto el archivo. Cierra la otra instancia y reintenta sin reemplazar datos.".into(),
            false,
        ),
        StorageFailureKind::PermissionDenied => (
            "Permisos insuficientes para abrir la biblioteca",
            format!("El sistema impidió leer o escribir en la biblioteca ({detail}). Comprueba los permisos de carpeta y reintenta."),
            false,
        ),
        StorageFailureKind::NoSpace => (
            "Sin espacio suficiente en el dispositivo",
            "Libera espacio en disco y reintenta abrir Proyecta. No se ha borrado ni reemplazado ningún dato.".into(),
            false,
        ),
        StorageFailureKind::IoError => (
            "Error de lectura al abrir el almacenamiento local",
            format!("No se pudo acceder al archivo de biblioteca ({detail}). El original se conserva intacto."),
            true,
        ),
    };
    StorageDiagnostic {
        damaged: true,
        fresh_install: false,
        kind: Some(kind),
        title: title.into(),
        message,
        limits_notice: "Límites de recuperación: el archivo original nunca se reemplaza automáticamente; al restaurar o iniciar un espacio separado se guardará intacto como `.corrupt-<marca>`. Restaurar una copia solo recupera contenido hasta la fecha de esa copia y no recupera sesiones ni caché compartida.".into(),
        original_path: db_path.to_string_lossy().into_owned(),
        quarantined_to: None,
        can_restore_or_start_fresh: can_recover,
        available_backups: list_available_local_backups(data_dir),
    }
}

pub fn try_open_store_or_diagnose(
    data_dir: &Path,
    db_path: &Path,
) -> Result<SongbookStore, Box<StorageDiagnostic>> {
    if let Err((kind, detail)) = validate_existing_sqlite_header_and_quick_check(db_path) {
        return Err(Box::new(build_diagnostic(data_dir, db_path, kind, &detail)));
    }
    match SongbookStore::open(db_path) {
        Ok(store) => Ok(store),
        Err(err) => {
            let kind = classify_storage_failure(&err, None);
            Err(Box::new(build_diagnostic(data_dir, db_path, kind, &err)))
        }
    }
}

pub fn quarantine_corrupt_files(
    data_dir: &Path,
    db_path: &Path,
    extra_paths: &[&Path],
    now_ms: u64,
) -> Result<PathBuf, String> {
    let quarantine_dir = data_dir.join("quarantine");
    fs::create_dir_all(&quarantine_dir)
        .map_err(|e| format!("No se pudo crear carpeta de cuarentena: {e}"))?;
    let mut moved_primary = None;
    let stamp = format!("corrupt-{now_ms}");

    let mut targets: Vec<PathBuf> = vec![
        db_path.to_path_buf(),
        PathBuf::from(format!("{}-wal", db_path.display())),
        PathBuf::from(format!("{}-shm", db_path.display())),
    ];
    for extra in extra_paths {
        targets.push(extra.to_path_buf());
    }

    for src in targets {
        if !src.exists() {
            continue;
        }
        let name = src
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("archivo");
        let dst = quarantine_dir.join(format!("{name}.{stamp}"));
        fs::rename(&src, &dst).map_err(|e| {
            format!(
                "No se pudo mover {} a cuarentena preservando original: {e}",
                src.display()
            )
        })?;
        if src == db_path {
            moved_primary = Some(dst);
        }
    }
    moved_primary.ok_or_else(|| "No existía archivo de base local para poner en cuarentena".into())
}

pub fn recover_quarantine_and_start_fresh(
    data_dir: &Path,
    db_path: &Path,
    extra_paths: &[&Path],
    now_ms: u64,
) -> Result<(SongbookStore, PathBuf), String> {
    let quarantined = quarantine_corrupt_files(data_dir, db_path, extra_paths, now_ms)?;
    let store = SongbookStore::open(db_path)?;
    Ok((store, quarantined))
}

pub fn recover_quarantine_and_restore_backup(
    paths: NativeRestorePaths<'_>,
    extra_paths: &[&Path],
    archive_bytes: &[u8],
    password: Option<&str>,
    target_platform: BackupPlatform,
    request: &RestoreApplyRequest,
    now_ms: u64,
) -> Result<(NativeRestoreOutcome, PathBuf), String> {
    // Verify backup validity and password BEFORE quarantining damaged files so failed attempts leave everything untouched.
    let _loaded = unpack_backup_archive(archive_bytes, password)?;
    let quarantined = quarantine_corrupt_files(paths.data_dir, paths.db_path, extra_paths, now_ms)?;
    let outcome = apply_backup_archive_to_store(
        paths,
        archive_bytes,
        password,
        target_platform,
        request,
        &BTreeMap::new(),
        &NativeCurrentState::default(),
    )?;
    Ok((outcome, quarantined))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::profiles::{Profile, Vault};
    use lumenstage_core::backup::unpack_backup_archive;
    use lumenstage_core::{PresentationTheme, ServiceEntry, Slide, Song};
    use serde_json::json;
    use std::fs;
    use std::sync::Arc;
    use zeroize::Zeroizing;

    fn seed_test_workspace(root: &Path) -> (PathBuf, Uuid, Uuid) {
        fs::create_dir_all(root).unwrap();
        let db_path = root.join("songbook.sqlite3");
        let mut store = SongbookStore::open(&db_path).unwrap();
        let (_, song_id) = store
            .update(|lib| {
                let s = lumenstage_core::rehearsal::parse_chordpro(
                    "{title: Sublime Gracia}\n{key: G}\n[G]Sublime gracia",
                    "sublime.cho",
                )?;
                let id = s.id;
                lib.songs.push(s);
                lib.setlists.push(lumenstage_core::rehearsal::Setlist {
                    id: Uuid::new_v4(),
                    name: "Domingo".into(),
                    date: "2026-12-21".into(),
                    entries: vec![lumenstage_core::rehearsal::SetlistEntry {
                        id: Uuid::new_v4(),
                        song_id: id,
                        semitones: 2,
                    }],
                });
                Ok(id)
            })
            .unwrap();

        let mut vault = Vault::open(
            &root.join("profiles.vault"),
            Zeroizing::new("ClaveLarga123!".into()),
        )
        .unwrap();
        let profile_id = Uuid::new_v4();
        let workspace_id = Uuid::new_v4();
        let user_id = Uuid::new_v4();
        let band_id = Uuid::new_v4();
        vault.profiles.push(Profile {
            id: profile_id,
            base: "https://api.example.test".into(),
            user_id,
            workspace_id,
            workspace_name: "Iglesia Test".into(),
            display_name: "Operador".into(),
            session: "SECRET_BEARER_SESSION_XYZ".into(),
            bands: vec![json!({ "id": band_id, "name": "Banda" })],
        });
        vault.save().unwrap();
        fs::write(root.join("profiles.device-key"), b"DEVICE_SECRET_KEY").unwrap();

        let api_path = root.join(format!("api-{profile_id}.sqlite3"));
        let api_store = SongbookStore::open(&api_path).unwrap();
        let scope = format!("{profile_id}:{workspace_id}:{user_id}:{band_id}");
        let remote_song_id = Uuid::new_v4();
        let other_singer_id = Uuid::new_v4();
        api_store
            .connection
            .execute(
                "INSERT INTO api_private_catalog(scope,key,document) VALUES(?,?,?)",
                rusqlite::params![
                    &scope,
                    format!("variants:{remote_song_id}"),
                    json!({
                        "own": { "key": "Bb", "capo": 3, "version": 4 },
                        "variants": [{ "author": "OtroMusicoSecreto", "key": "C" }]
                    })
                    .to_string()
                ],
            )
            .unwrap();
        api_store
            .connection
            .execute(
                "INSERT INTO api_private_catalog(scope,key,document) VALUES(?,?,?)",
                rusqlite::params![
                    &scope,
                    format!("key:{remote_song_id}:{user_id}"),
                    json!({ "key": "Bb" }).to_string()
                ],
            )
            .unwrap();
        api_store
            .connection
            .execute(
                "INSERT INTO api_private_catalog(scope,key,document) VALUES(?,?,?)",
                rusqlite::params![
                    &scope,
                    format!("key:{remote_song_id}:{other_singer_id}"),
                    json!({ "key": "E", "privateOther": "NO_EXPORTAR_AJENO" }).to_string()
                ],
            )
            .unwrap();
        api_store
            .connection
            .execute(
                "INSERT INTO api_cache(scope,kind,id,document) VALUES(?,?,?,?)",
                rusqlite::params![
                    &scope,
                    "song",
                    remote_song_id.to_string(),
                    json!({
                        "document": {
                            "version": 2,
                            "revision": 9,
                            "deleted": false,
                            "song": { "id": remote_song_id, "title": "Cancion De Iglesia Compartida" }
                        }
                    })
                    .to_string()
                ],
            )
            .unwrap();
        api_store
            .connection
            .execute(
                "INSERT INTO api_outbox(scope,id,operation,draft) VALUES(?,?,?,?)",
                rusqlite::params![
                    &scope,
                    Uuid::new_v4().to_string(),
                    json!({ "action": "song.sync" }).to_string(),
                    json!({ "secretOutbox": "NO_EXPORTAR_COLA" }).to_string()
                ],
            )
            .unwrap();
        (db_path, song_id, remote_song_id)
    }

    #[test]
    fn create_backup_exports_allowlist_under_concurrent_writes_and_excludes_secrets() {
        let root = std::env::temp_dir().join(format!("proyecta-s75c-{}", Uuid::new_v4()));
        let (db_path, local_song_id, remote_song_id) = seed_test_workspace(&root);
        let media_dir = root.join("media");
        fs::create_dir_all(&media_dir).unwrap();
        let small_img = media_dir.join("bg.png");
        let large_vid = media_dir.join("video.mp4");
        fs::write(&small_img, b"SMALL-BG-PNG-BYTES").unwrap();
        fs::write(&large_vid, vec![b'V'; 128]).unwrap();

        let service = BackupService {
            service_name: "Domingo Local".into(),
            service_date: "2026-12-21".into(),
            entries: vec![ServiceEntry {
                theme: None,
                id: Uuid::new_v4(),
                source_id: Some(local_song_id),
                kind: lumenstage_core::ItemKind::Image,
                title: "Fondo".into(),
                slides: vec![Slide::text("")],
                chords: String::new(),
                notes: "Nota privada operador".into(),
                background_image: Some(small_img.to_string_lossy().into_owned()),
                media_path: Some(large_vid.to_string_lossy().into_owned()),
                media_missing: false,
                artist: String::new(),
                key: String::new(),
                bpm: None,
                time_signature: String::new(),
            }],
            theme: PresentationTheme::default(),
        };
        let mut display_profiles = BTreeMap::new();
        display_profiles.insert("public".into(), json!({ "background": "#000000" }));
        let extras = BackupExtraInputs {
            service: Some(service),
            media_sources: vec![
                BackupMediaSource {
                    id: Uuid::new_v4(),
                    relative_path: "bg.png".into(),
                    disk_path: small_img,
                    name: "bg.png".into(),
                    mime: "image/png".into(),
                },
                BackupMediaSource {
                    id: Uuid::new_v4(),
                    relative_path: "video.mp4".into(),
                    disk_path: large_vid,
                    name: "video.mp4".into(),
                    mime: "video/mp4".into(),
                },
            ],
            preferences: Some(BackupPreferences {
                desktop_ui: Some(json!({ "fontScale": 115 })),
                ensayo_ui: None,
                display_profiles,
            }),
        };

        let db_for_thread = db_path.clone();
        let writer = std::thread::spawn(move || {
            let mut other = SongbookStore::open(&db_for_thread).unwrap();
            for i in 0..5 {
                let _ = other.update(|lib| {
                    lib.songs.push(Song {
                        id: Uuid::new_v4(),
                        title: format!("Concurrente {i}"),
                        author: String::new(),
                        artist: String::new(),
                        key: "C".into(),
                        bpm: None,
                        time_signature: "4/4".into(),
                        notes: String::new(),
                        slides: vec![Slide::text("Letra concurrente")],
                        chords: String::new(),
                        source_id: None,
                        source_format: None,
                        source_metadata: None,
                    });
                    Ok(())
                });
            }
        });

        let target = root.join("manual-backup.proyectabackup");
        let opts = BackupCreateOptions {
            media_max_bytes: 64,
            password: Some("RespaldoFuerte#9".into()),
            ..BackupCreateOptions::default()
        };
        let cancel = AtomicBool::new(false);
        let mut stages = Vec::new();
        let result = create_backup_to_file(
            &root,
            &db_path,
            &target,
            &opts,
            &extras,
            &cancel,
            &mut |p| stages.push(p.stage),
        )
        .expect("backup succeeds");
        writer.join().unwrap();

        assert!(target.is_file());
        assert!(stages.contains(&"done".to_string()));
        assert_eq!(result.manifest.contents.media_embedded, 1);
        assert_eq!(result.manifest.contents.media_referenced_only, 1);

        let raw_bytes = fs::read(&target).unwrap();
        let loaded = unpack_backup_archive(&raw_bytes, Some("RespaldoFuerte#9")).unwrap();
        let payload_str = serde_json::to_string(&loaded.payload).unwrap();
        assert!(!payload_str.contains("SECRET_BEARER_SESSION_XYZ"));
        assert!(!payload_str.contains("DEVICE_SECRET_KEY"));
        assert!(!payload_str.contains("OtroMusicoSecreto"));
        assert!(!payload_str.contains("NO_EXPORTAR_AJENO"));
        assert!(!payload_str.contains("NO_EXPORTAR_COLA"));
        assert!(loaded.payload.songs.iter().all(|s| s.id != remote_song_id));
        assert_eq!(loaded.payload.personal_variants.len(), 1);
        assert_eq!(loaded.payload.personal_variants[0].song_id, remote_song_id);
        assert_eq!(loaded.payload.singer_keys.len(), 1);
        assert_eq!(loaded.payload.singer_keys[0].key, "Bb");
        assert!(loaded.payload.service.is_some());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn auto_daily_backups_rotate_seven_and_cancel_or_failure_preserves_prior_file() {
        let root = std::env::temp_dir().join(format!("proyecta-s75c-rot-{}", Uuid::new_v4()));
        let (db_path, _, _) = seed_test_workspace(&root);
        let extras = BackupExtraInputs::default();

        let base_ms: u64 = 1_760_000_000_000;
        let day_ms: u64 = 86_400_000;
        for day in 0..9u64 {
            {
                let mut store = SongbookStore::open(&db_path).unwrap();
                store
                    .update(|lib| {
                        lib.songs[0].notes = format!("Dia {day}");
                        Ok(())
                    })
                    .unwrap();
            }
            let created = maybe_create_auto_daily_backup(
                &root,
                &db_path,
                BackupPlatform::DesktopWindows,
                "0.2.0",
                &extras,
                base_ms + day * day_ms,
            )
            .unwrap();
            assert!(
                created.is_some(),
                "day {day} changed so must create auto backup"
            );

            let repeat = maybe_create_auto_daily_backup(
                &root,
                &db_path,
                BackupPlatform::DesktopWindows,
                "0.2.0",
                &extras,
                base_ms + day * day_ms + 60_000,
            )
            .unwrap();
            assert!(repeat.is_none());
        }

        let auto_dir = root.join("backups").join("auto");
        let auto_files: Vec<_> = fs::read_dir(&auto_dir)
            .unwrap()
            .filter_map(Result::ok)
            .map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|e| e == "proyectabackup"))
            .collect();
        assert_eq!(auto_files.len(), AUTO_DAILY_RETENTION);

        let premig = create_pre_migration_backup(
            &root,
            &db_path,
            BackupPlatform::DesktopWindows,
            "0.2.0",
            &extras,
            base_ms + 10 * day_ms,
        )
        .unwrap();
        assert!(premig.path.is_file());

        let existing_target = root.join("preserve.proyectabackup");
        let cancel = Arc::new(AtomicBool::new(false));
        create_backup_to_file(
            &root,
            &db_path,
            &existing_target,
            &BackupCreateOptions::default(),
            &extras,
            &cancel,
            &mut |_| {},
        )
        .unwrap();
        let original_bytes = fs::read(&existing_target).unwrap();

        let cancel_mid = Arc::new(AtomicBool::new(true));
        let cancelled_err = create_backup_to_file(
            &root,
            &db_path,
            &existing_target,
            &BackupCreateOptions::default(),
            &extras,
            &cancel_mid,
            &mut |_| {},
        )
        .unwrap_err();
        assert!(
            cancelled_err.contains("cancel"),
            "expected cancel msg, got: {cancelled_err}"
        );
        assert_eq!(fs::read(&existing_target).unwrap(), original_bytes);
        let leftover_pending: Vec<_> = fs::read_dir(&root)
            .unwrap()
            .filter_map(Result::ok)
            .filter(|e| e.file_name().to_string_lossy().contains(".pending-"))
            .collect();
        assert!(leftover_pending.is_empty());
        let _ = cancel.load(Ordering::Relaxed);

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn detached_variants_restore_without_base_song_relink_on_sync_and_promote_explicitly() {
        let root_src = std::env::temp_dir().join(format!("proyecta-s75d-src-{}", Uuid::new_v4()));
        let (db_src, _, remote_song_id) = seed_test_workspace(&root_src);
        let backup_file = root_src.join("variants-only.proyectabackup");
        let cancel = AtomicBool::new(false);
        create_backup_to_file(
            &root_src,
            &db_src,
            &backup_file,
            &BackupCreateOptions::default(),
            &BackupExtraInputs::default(),
            &cancel,
            &mut |_| {},
        )
        .unwrap();
        let archive_bytes = fs::read(&backup_file).unwrap();

        let root_dst = std::env::temp_dir().join(format!("proyecta-s75d-dst-{}", Uuid::new_v4()));
        fs::create_dir_all(&root_dst).unwrap();
        let db_dst = root_dst.join("songbook.sqlite3");
        let assets_dst = root_dst.join("media");
        let paths = NativeRestorePaths {
            data_dir: &root_dst,
            db_path: &db_dst,
            assets_dir: &assets_dst,
        };
        let req = RestoreApplyRequest {
            categories: RestoreCategories::default(),
            resolutions: BTreeMap::new(),
            batch_resolution: None,
            now_ms: 1_766_300_100_000,
        };
        let first = apply_backup_archive_to_store(
            paths.clone(),
            &archive_bytes,
            None,
            BackupPlatform::DesktopWindows,
            &req,
            &BTreeMap::new(),
            &NativeCurrentState::default(),
        )
        .unwrap();
        assert_eq!(first.outcome.detached_added, 1);

        let second = apply_backup_archive_to_store(
            paths.clone(),
            &archive_bytes,
            None,
            BackupPlatform::DesktopWindows,
            &req,
            &BTreeMap::new(),
            &NativeCurrentState::default(),
        )
        .unwrap();
        assert_eq!(second.outcome.detached_added, 0);
        let store_dst = SongbookStore::open(&db_dst).unwrap();
        let detached_before = load_detached_variants(&store_dst).unwrap();
        assert_eq!(detached_before.len(), 1);
        let detached_id = detached_before[0].id;
        drop(store_dst);

        let promoted = promote_detached_variant_in_store(&db_dst, detached_id).unwrap();
        assert_ne!(promoted.id, remote_song_id);
        let store_after_promote = SongbookStore::open(&db_dst).unwrap();
        assert!(load_detached_variants(&store_after_promote)
            .unwrap()
            .is_empty());
        assert!(store_after_promote
            .load()
            .unwrap()
            .songs
            .iter()
            .any(|s| s.id == promoted.id));
        drop(store_after_promote);

        let _ = apply_backup_archive_to_store(
            paths,
            &archive_bytes,
            None,
            BackupPlatform::DesktopWindows,
            &req,
            &BTreeMap::new(),
            &NativeCurrentState::default(),
        )
        .unwrap();
        let api_profile = Uuid::new_v4();
        let user_id = Uuid::new_v4();
        let api_dst = root_dst.join(format!("api-{api_profile}.sqlite3"));
        let api_conn = SongbookStore::open(&api_dst).unwrap();
        let scope = format!("{api_profile}:{}:{}", Uuid::new_v4(), user_id);
        api_conn
            .connection
            .execute(
                "INSERT INTO api_cache(scope,kind,id,document) VALUES(?,?,?,?)",
                rusqlite::params![
                    &scope,
                    "song",
                    remote_song_id.to_string(),
                    json!({ "document": { "deleted": false, "song": { "id": remote_song_id, "title": "Sincronizada" } } }).to_string()
                ],
            )
            .unwrap();
        drop(api_conn);

        let relinked = relink_detached_variants_in_store(&root_dst, &db_dst).unwrap();
        assert_eq!(relinked.len(), 1);
        assert_eq!(relinked[0].song_id, remote_song_id);
        let store_relinked = SongbookStore::open(&db_dst).unwrap();
        assert!(load_detached_variants(&store_relinked).unwrap().is_empty());
        let (reloaded_variants, reloaded_keys) =
            collect_personal_variants_from_api_dbs(&root_dst, &[]).unwrap();
        assert_eq!(reloaded_variants.len(), 1);
        assert_eq!(reloaded_keys.len(), 1);
        assert_eq!(reloaded_keys[0].key, "Bb");

        let _ = fs::remove_dir_all(root_src);
        let _ = fs::remove_dir_all(root_dst);
    }

    #[test]
    fn transactional_restore_handles_media_relocation_rollback_and_zero_outbox_writes() {
        let root_src = std::env::temp_dir().join(format!("proyecta-s75d-txsrc-{}", Uuid::new_v4()));
        let (db_src, local_song_id, _) = seed_test_workspace(&root_src);
        let media_src_dir = root_src.join("media");
        fs::create_dir_all(&media_src_dir).unwrap();
        let img_src = media_src_dir.join("embebida.png");
        let video_src = media_src_dir.join("grande.mp4");
        fs::write(&img_src, b"EMBEDDED-PNG-BYTES").unwrap();
        fs::write(&video_src, vec![b'M'; 256]).unwrap();

        let img_id = Uuid::new_v4();
        let vid_id = Uuid::new_v4();
        let extras = BackupExtraInputs {
            service: Some(BackupService {
                service_name: "Servicio Con Medios".into(),
                service_date: "2026-12-21".into(),
                entries: vec![ServiceEntry {
                    theme: None,
                    id: Uuid::new_v4(),
                    source_id: Some(local_song_id),
                    kind: lumenstage_core::ItemKind::Video,
                    title: "Intro".into(),
                    slides: vec![Slide::text("")],
                    chords: String::new(),
                    notes: String::new(),
                    background_image: Some(img_src.to_string_lossy().into_owned()),
                    media_path: Some(video_src.to_string_lossy().into_owned()),
                    media_missing: false,
                    artist: String::new(),
                    key: String::new(),
                    bpm: None,
                    time_signature: String::new(),
                }],
                theme: PresentationTheme::default(),
            }),
            media_sources: vec![
                BackupMediaSource {
                    id: img_id,
                    relative_path: "embebida.png".into(),
                    disk_path: img_src,
                    name: "embebida.png".into(),
                    mime: "image/png".into(),
                },
                BackupMediaSource {
                    id: vid_id,
                    relative_path: "grande.mp4".into(),
                    disk_path: video_src.clone(),
                    name: "grande.mp4".into(),
                    mime: "video/mp4".into(),
                },
            ],
            preferences: None,
        };
        let archive_path = root_src.join("tx.proyectabackup");
        let cancel = AtomicBool::new(false);
        create_backup_to_file(
            &root_src,
            &db_src,
            &archive_path,
            &BackupCreateOptions {
                media_max_bytes: 64,
                ..BackupCreateOptions::default()
            },
            &extras,
            &cancel,
            &mut |_| {},
        )
        .unwrap();
        let archive_bytes = fs::read(&archive_path).unwrap();

        let root_dst = std::env::temp_dir().join(format!("proyecta-s75d-txdst-{}", Uuid::new_v4()));
        fs::create_dir_all(&root_dst).unwrap();
        let db_dst = root_dst.join("songbook.sqlite3");
        let assets_dst = root_dst.join("media");
        fs::create_dir_all(&assets_dst).unwrap();
        let api_dst = root_dst.join(format!("api-{}.sqlite3", Uuid::new_v4()));
        let _ = SongbookStore::open(&api_dst).unwrap();

        {
            let store_fail = SongbookStore::open(&db_dst).unwrap();
            store_fail
                .connection
                .execute_batch(
                    "CREATE TRIGGER fail_restore BEFORE INSERT ON rehearsal_state BEGIN SELECT RAISE(ABORT, 'disco simulado'); END;",
                )
                .unwrap();
        }
        let paths = NativeRestorePaths {
            data_dir: &root_dst,
            db_path: &db_dst,
            assets_dir: &assets_dst,
        };
        let mut relocated = BTreeMap::new();
        relocated.insert(vid_id, video_src);
        let req = RestoreApplyRequest::default();
        assert!(apply_backup_archive_to_store(
            paths.clone(),
            &archive_bytes,
            None,
            BackupPlatform::DesktopWindows,
            &req,
            &relocated,
            &NativeCurrentState::default(),
        )
        .is_err());
        assert_eq!(
            SongbookStore::open(&db_dst)
                .unwrap()
                .load()
                .unwrap()
                .songs
                .len(),
            0
        );
        assert_eq!(fs::read_dir(&assets_dst).unwrap().count(), 0);

        {
            let store_ok = SongbookStore::open(&db_dst).unwrap();
            store_ok
                .connection
                .execute_batch("DROP TRIGGER fail_restore;")
                .unwrap();
        }
        let occupied = assets_dst.join(format!("{vid_id}-grande.mp4"));
        fs::create_dir(&occupied).unwrap();
        let original = occupied.join("original.txt");
        fs::write(&original, b"preservar").unwrap();
        let error = apply_backup_archive_to_store(
            paths.clone(),
            &archive_bytes,
            None,
            BackupPlatform::DesktopWindows,
            &req,
            &relocated,
            &NativeCurrentState::default(),
        )
        .expect_err("debe fallar al instalar el medio con destino ocupado");
        assert!(error.contains("recurso restaurado"), "{error}");
        assert!(SongbookStore::open(&db_dst)
            .unwrap()
            .load()
            .unwrap()
            .songs
            .is_empty());
        assert_eq!(fs::read(&original).unwrap(), b"preservar");
        assert_eq!(fs::read_dir(&assets_dst).unwrap().count(), 1);
        fs::remove_file(original).unwrap();
        fs::remove_dir(occupied).unwrap();

        let res = apply_backup_archive_to_store(
            paths,
            &archive_bytes,
            None,
            BackupPlatform::DesktopWindows,
            &req,
            &relocated,
            &NativeCurrentState::default(),
        )
        .unwrap();
        assert!(res.written_media_paths.contains_key(&img_id));
        assert!(res.written_media_paths.contains_key(&vid_id));
        let svc = res.restored_service.unwrap();
        assert!(!svc.entries[0].media_missing);
        let api_check = SongbookStore::open(&api_dst).unwrap();
        let outbox_count: i64 = api_check
            .connection
            .query_row("SELECT COUNT(*) FROM api_outbox", [], |r| r.get(0))
            .unwrap();
        assert_eq!(outbox_count, 0);

        let _ = fs::remove_dir_all(root_src);
        let _ = fs::remove_dir_all(root_dst);
    }

    #[test]
    fn damaged_database_preserves_original_distinguishes_causes_and_recovers_without_silent_reset()
    {
        let root = std::env::temp_dir().join(format!("proyecta-s75e-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let db_path = root.join("songbook.sqlite3");
        let assets_dir = root.join("media");

        // 1. Fresh install vs existing 0-byte truncated file must NEVER be confused.
        let fresh = try_open_store_or_diagnose(&root, &db_path).expect("fresh open succeeds");
        drop(fresh);

        // Seed library + create a verified backup before simulating corruption.
        {
            let mut store = SongbookStore::open(&db_path).unwrap();
            store
                .update(|lib| lib.import("{title: Antes del daño}\n[C]Fiel", "antes.cho"))
                .unwrap();
        }
        let verified_backup = maybe_create_auto_daily_backup(
            &root,
            &db_path,
            BackupPlatform::DesktopWindows,
            "0.2.0",
            &BackupExtraInputs::default(),
            1_766_300_200_000,
        )
        .unwrap()
        .expect("auto backup created");
        let backup_bytes = fs::read(&verified_backup.path).unwrap();

        // 2. Test Locked distinction using another connection holding EXCLUSIVE lock.
        {
            let holder = Connection::open(&db_path).unwrap();
            holder.execute_batch("BEGIN EXCLUSIVE;").unwrap();
            let diag = try_open_store_or_diagnose(&root, &db_path).err().unwrap();
            assert_eq!(diag.kind, Some(StorageFailureKind::Locked));
            assert!(!diag.can_restore_or_start_fresh);
            holder.execute_batch("ROLLBACK;").unwrap();
        }

        // 3. Test PermissionDenied (read-only DB file).
        {
            let orig_perms = fs::metadata(&db_path).unwrap().permissions();
            let mut perms = orig_perms.clone();
            perms.set_readonly(true);
            fs::set_permissions(&db_path, perms).unwrap();
            let diag = try_open_store_or_diagnose(&root, &db_path).err().unwrap();
            assert_eq!(diag.kind, Some(StorageFailureKind::PermissionDenied));
            assert!(!diag.can_restore_or_start_fresh);
            fs::set_permissions(&db_path, orig_perms).unwrap();
        }

        // 4. Test IncompatibleVersion (user_version = 99).
        {
            let conn = Connection::open(&db_path).unwrap();
            conn.execute_batch("PRAGMA user_version = 99;").unwrap();
        }
        let ver_diag = try_open_store_or_diagnose(&root, &db_path).err().unwrap();
        assert_eq!(ver_diag.kind, Some(StorageFailureKind::IncompatibleVersion));

        // 5. Test Truncated 0-byte file vs Corrupt garbage bytes -> must NOT reset silently!
        fs::write(&db_path, b"").unwrap();
        let empty_diag = try_open_store_or_diagnose(&root, &db_path).err().unwrap();
        assert_eq!(empty_diag.kind, Some(StorageFailureKind::Corrupt));
        assert!(!empty_diag.fresh_install);

        let corrupt_payload = b"CORRUPTED-NON-SQLITE-HEADER-PAYLOAD";
        fs::write(&db_path, corrupt_payload).unwrap();
        let corrupt_diag = try_open_store_or_diagnose(&root, &db_path).err().unwrap();
        assert_eq!(corrupt_diag.kind, Some(StorageFailureKind::Corrupt));
        assert!(corrupt_diag.can_restore_or_start_fresh);
        assert_eq!(corrupt_diag.available_backups.len(), 1);
        assert_eq!(fs::read(&db_path).unwrap(), corrupt_payload);

        // 6. Failed restore with wrong password or bad bytes must NOT quarantine or replace DB.
        let paths = NativeRestorePaths {
            data_dir: &root,
            db_path: &db_path,
            assets_dir: &assets_dir,
        };
        assert!(recover_quarantine_and_restore_backup(
            paths.clone(),
            &[],
            b"BAD-ARCHIVE",
            None,
            BackupPlatform::DesktopWindows,
            &RestoreApplyRequest::default(),
            1_766_300_300_000,
        )
        .is_err());
        assert_eq!(fs::read(&db_path).unwrap(), corrupt_payload);

        // 7. Verified backup recovery quarantines original intact with .corrupt- timestamp and restores song!
        let (restored, quarantine_path) = recover_quarantine_and_restore_backup(
            paths,
            &[],
            &backup_bytes,
            None,
            BackupPlatform::DesktopWindows,
            &RestoreApplyRequest::default(),
            1_766_300_400_000,
        )
        .unwrap();
        assert_eq!(restored.outcome.songs_added, 1);
        assert_eq!(fs::read(&quarantine_path).unwrap(), corrupt_payload);
        let reopened =
            try_open_store_or_diagnose(&root, &db_path).expect("recovered opens cleanly");
        assert_eq!(reopened.load().unwrap().songs[0].title, "Antes del daño");
        drop(reopened);

        // 8. Start fresh space from damaged DB preserves original .corrupt- too.
        fs::write(&db_path, b"SECOND-CORRUPT").unwrap();
        let (fresh_store, second_quarantine) =
            recover_quarantine_and_start_fresh(&root, &db_path, &[], 1_766_300_500_000).unwrap();
        assert_eq!(fs::read(&second_quarantine).unwrap(), b"SECOND-CORRUPT");
        assert!(fresh_store.load().unwrap().songs.is_empty());
        drop(fresh_store);

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn restore_preserves_sync_independence_revocations_blocked_queues_and_never_reactivates_credentials(
    ) {
        let root_src = std::env::temp_dir().join(format!("proyecta-s75g-src-{}", Uuid::new_v4()));
        let (db_src, _, remote_song_id) = seed_test_workspace(&root_src);
        let backup_path = root_src.join("sync-indep.proyectabackup");
        let cancel = AtomicBool::new(false);
        create_backup_to_file(
            &root_src,
            &db_src,
            &backup_path,
            &BackupCreateOptions::default(),
            &BackupExtraInputs::default(),
            &cancel,
            &mut |_| {},
        )
        .unwrap();
        let archive_bytes = fs::read(&backup_path).unwrap();

        // Destination device has: revoked scope, blocked op in queue, empty/locked session vault, retired Turso credentials.
        let root_dst = std::env::temp_dir().join(format!("proyecta-s75g-dst-{}", Uuid::new_v4()));
        fs::create_dir_all(&root_dst).unwrap();
        let db_dst = root_dst.join("songbook.sqlite3");
        {
            let mut store = SongbookStore::open(&db_dst).unwrap();
            store
                .connection
                .execute_batch(
                    "INSERT INTO cloud_binding(id,url,workspace_id,device_id) VALUES(1,'https://turso.retired.test','ws-old','dev-old');
                     INSERT INTO cloud_config(id,token,write_enabled) VALUES(1,'OLD_TURSO_TOKEN',1);",
                )
                .unwrap();
            store.retire_direct_transport().unwrap();
        }

        let profile_id = Uuid::new_v4();
        let ws_id = Uuid::new_v4();
        let user_id = Uuid::new_v4();
        let band_id = Uuid::new_v4();
        let revoked_scope = format!("{profile_id}:{ws_id}:{user_id}:{band_id}");
        let api_dst = root_dst.join(format!("api-{profile_id}.sqlite3"));
        let blocked_op_id = Uuid::new_v4().to_string();
        {
            let api_store = SongbookStore::open(&api_dst).unwrap();
            api_store
                .connection
                .execute(
                    "INSERT INTO api_revocation(id,queued_through) VALUES(1, 5)",
                    [],
                )
                .unwrap();
            api_store
                .connection
                .execute(
                    "INSERT INTO api_cursors(scope,cursor,snapshot) VALUES(?,?,1)",
                    rusqlite::params![&revoked_scope, "cur-5"],
                )
                .unwrap();
            api_store
                .connection
                .execute(
                    "INSERT INTO api_outbox(scope,id,operation,draft) VALUES(?,?,?,?)",
                    rusqlite::params![
                        &revoked_scope,
                        &blocked_op_id,
                        r#"{"action":"song.sync"}"#,
                        r#"{"blocked":true}"#
                    ],
                )
                .unwrap();
            api_store
                .connection
                .execute(
                    "INSERT INTO api_blocked_operations(id) VALUES(?)",
                    [&blocked_op_id],
                )
                .unwrap();
        }
        let vault_path = root_dst.join("profiles.vault");
        {
            let mut v = Vault::open(&vault_path, Zeroizing::new("ClaveNueva123!".into())).unwrap();
            v.profiles.push(Profile {
                id: profile_id,
                base: "https://api.example.test".into(),
                user_id,
                workspace_id: ws_id,
                workspace_name: "Iglesia Revocada".into(),
                display_name: "Miembro".into(),
                session: "".into(),
                bands: Vec::new(),
            });
            v.save().unwrap();
        }
        let vault_before = fs::read(&vault_path).unwrap();

        let paths = NativeRestorePaths {
            data_dir: &root_dst,
            db_path: &db_dst,
            assets_dir: &root_dst.join("media"),
        };
        let outcome = apply_backup_archive_to_store(
            paths,
            &archive_bytes,
            None,
            BackupPlatform::DesktopWindows,
            &RestoreApplyRequest::default(),
            &BTreeMap::new(),
            &NativeCurrentState::default(),
        )
        .unwrap();
        assert_eq!(outcome.outcome.songs_added, 1);

        // 1. Vault & sessions must stay byte-identical (never restored or reactivated).
        assert_eq!(fs::read(&vault_path).unwrap(), vault_before);
        // 2. Revocation marker & blocked queue preserved intact; ZERO new outbox operations queued.
        let api_after = SongbookStore::open(&api_dst).unwrap();
        let outbox_ids: Vec<String> = {
            let mut st = api_after
                .connection
                .prepare("SELECT id FROM api_outbox")
                .unwrap();
            st.query_map([], |r| r.get(0))
                .unwrap()
                .map(|r| r.unwrap())
                .collect()
        };
        assert_eq!(outbox_ids, vec![blocked_op_id.clone()]);
        let blocked_cnt: i64 = api_after
            .connection
            .query_row(
                "SELECT COUNT(*) FROM api_blocked_operations WHERE id=?",
                [&blocked_op_id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(blocked_cnt, 1);
        let rev_cnt: i64 = api_after
            .connection
            .query_row("SELECT COUNT(*) FROM api_revocation", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rev_cnt, 1);
        // 3. Variant belonging to remote_song_id was NOT injected into the revoked scope.
        let priv_cnt: i64 = api_after
            .connection
            .query_row("SELECT COUNT(*) FROM api_private_catalog", [], |r| r.get(0))
            .unwrap();
        assert_eq!(priv_cnt, 0);
        // 4. Legacy retired Turso credential remains retired and inactive.
        let db_after = SongbookStore::open(&db_dst).unwrap();
        let retired: i64 = db_after
            .connection
            .query_row("SELECT COUNT(*) FROM legacy_cloud_retired", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(retired, 1);
        assert_eq!(load_detached_variants(&db_after).unwrap().len(), 1);
        assert_eq!(
            load_detached_variants(&db_after).unwrap()[0].song_id,
            remote_song_id
        );

        let _ = fs::remove_dir_all(root_src);
        let _ = fs::remove_dir_all(root_dst);
    }

    #[test]
    fn resilience_empty_repeated_no_space_reconnect_android_upgrade_and_external_media_errors() {
        let mk_dir = |tag: &str| {
            let p = std::env::temp_dir().join(format!("proyecta-{tag}-{}", Uuid::new_v4()));
            fs::create_dir_all(&p).unwrap();
            p
        };
        // 1. Empty library + repeated songs (distinct UUIDs, identical content) backup & restore.
        let empty_dir = mk_dir("s75i-empty");
        let empty_db = empty_dir.join("songbook.sqlite3");
        {
            let _store = SongbookStore::open(&empty_db).unwrap();
        }
        let empty_archive = empty_dir.join("empty.proyectabackup");
        let cancel = AtomicBool::new(false);
        let res_empty = create_backup_to_file(
            &empty_dir,
            &empty_db,
            &empty_archive,
            &BackupCreateOptions {
                platform: BackupPlatform::EnsayoAndroid,
                app_version: "0.2.1".into(),
                kind: BackupKind::Manual,
                include_service: false,
                include_media: false,
                media_max_bytes: DEFAULT_MEDIA_THRESHOLD_BYTES,
                include_preferences: false,
                password: None,
            },
            &BackupExtraInputs::default(),
            &cancel,
            &mut |_| {},
        )
        .unwrap();
        assert_eq!(res_empty.manifest.contents.songs, 0);

        let rep_dir = mk_dir("s75i-repeated");
        let rep_db = rep_dir.join("songbook.sqlite3");
        let (dup_id_a, dup_id_b) = (Uuid::new_v4(), Uuid::new_v4());
        {
            let mut store = SongbookStore::open(&rep_db).unwrap();
            let make = |id| Song {
                id,
                title: "Repetida Misma Letra".into(),
                author: "Autor".into(),
                artist: String::new(),
                key: "C".into(),
                bpm: Some(80.0),
                time_signature: "4/4".into(),
                notes: String::new(),
                slides: vec![Slide::text("Letra idéntica")],
                chords: String::new(),
                source_id: None,
                source_format: None,
                source_metadata: None,
            };
            store
                .update(|lib| {
                    lib.songs.push(make(dup_id_a));
                    lib.songs.push(make(dup_id_b));
                    Ok(())
                })
                .unwrap();
        }
        let rep_bytes = create_backup_bytes(
            &rep_dir,
            &rep_db,
            &BackupCreateOptions {
                platform: BackupPlatform::EnsayoAndroid,
                app_version: "0.2.1".into(),
                kind: BackupKind::Manual,
                include_service: false,
                include_media: false,
                media_max_bytes: DEFAULT_MEDIA_THRESHOLD_BYTES,
                include_preferences: false,
                password: None,
            },
            &BackupExtraInputs::default(),
            &cancel,
            &mut |_| {},
        )
        .unwrap()
        .0;
        let rep_restore_dir = mk_dir("s75i-rep-dst");
        let rep_restore_db = rep_restore_dir.join("songbook.sqlite3");
        {
            let _ = SongbookStore::open(&rep_restore_db).unwrap();
        }
        let rep_outcome = apply_backup_archive_to_store(
            NativeRestorePaths {
                data_dir: &rep_restore_dir,
                db_path: &rep_restore_db,
                assets_dir: &rep_restore_dir.join("media"),
            },
            &rep_bytes,
            None,
            BackupPlatform::EnsayoAndroid,
            &RestoreApplyRequest::default(),
            &BTreeMap::new(),
            &NativeCurrentState::default(),
        )
        .unwrap();
        assert_eq!(rep_outcome.outcome.songs_added, 2);
        let rep_loaded = SongbookStore::open(&rep_restore_db)
            .unwrap()
            .load()
            .unwrap();
        assert_eq!(rep_loaded.songs.len(), 2);

        // 2. Simulated NoSpace (StorageFull / SQLite ENOSPC) classification.
        let io_full =
            std::io::Error::new(std::io::ErrorKind::StorageFull, "No space left on device");
        assert_eq!(
            classify_storage_failure(&io_full.to_string(), Some(io_full.kind())),
            StorageFailureKind::NoSpace
        );
        assert_eq!(
            classify_storage_failure("database or disk is full (code 13)", None),
            StorageFailureKind::NoSpace
        );

        // 3. Reconnect after offline restore relinks detached personal variants.
        let remote_id = Uuid::new_v4();
        let recon_dir = mk_dir("s75i-reconnect");
        let recon_db = recon_dir.join("songbook.sqlite3");
        {
            let _ = SongbookStore::open(&recon_db).unwrap();
        }
        let det_payload = lumenstage_core::backup::BackupPayload {
            format_version: lumenstage_core::backup::FORMAT_VERSION,
            personal_variants: vec![BackupPersonalVariant {
                song_id: remote_id,
                song_title: "Oficial Iglesia".into(),
                song_key: "G".into(),
                variant: Some(json!({
                    "id": Uuid::new_v4(),
                    "key": "A",
                    "chords": "[A]Acorde personal",
                    "notes": "Tras reconectar",
                })),
                base_revision: Some(1),
                local_edit_song: None,
            }],
            ..lumenstage_core::backup::BackupPayload::default()
        };
        let det_bytes = lumenstage_core::backup::pack_backup_archive(
            lumenstage_core::backup::BackupMetadataArgs {
                backup_id: Uuid::new_v4(),
                app_version: "0.2.1".into(),
                created_at_ms: 1_766_300_700_000,
                created_at_iso: "2026-12-21T00:00:00Z".into(),
                source_platform: BackupPlatform::EnsayoAndroid,
                kind: BackupKind::Manual,
                platform_warnings: Vec::new(),
            },
            &det_payload,
            &[],
            None,
            None,
        )
        .unwrap();
        apply_backup_archive_to_store(
            NativeRestorePaths {
                data_dir: &recon_dir,
                db_path: &recon_db,
                assets_dir: &recon_dir.join("media"),
            },
            &det_bytes,
            None,
            BackupPlatform::EnsayoAndroid,
            &RestoreApplyRequest::default(),
            &BTreeMap::new(),
            &NativeCurrentState::default(),
        )
        .unwrap();
        assert_eq!(
            load_detached_variants(&SongbookStore::open(&recon_db).unwrap())
                .unwrap()
                .len(),
            1
        );
        // Simulate reconnecting church catalog containing `remote_id` in an active API profile DB.
        let profile_id = Uuid::new_v4();
        let ws_id = Uuid::new_v4();
        let user_id = "user-recon";
        let api_db = recon_dir.join(format!("api-{profile_id}.sqlite3"));
        {
            let api_store = SongbookStore::open(&api_db).unwrap();
            let scope = format!("{profile_id}:{ws_id}:{user_id}");
            api_store
                .connection
                .execute(
                    "INSERT INTO api_cache(scope,kind,id,document) VALUES(?,?,?,?)",
                    rusqlite::params![
                        &scope,
                        "song",
                        remote_id.to_string(),
                        json!({
                            "document": {
                                "version": 1,
                                "revision": 1,
                                "deleted": false,
                                "song": {
                                    "id": remote_id,
                                    "title": "Oficial Iglesia"
                                }
                            }
                        })
                        .to_string()
                    ],
                )
                .unwrap();
        }
        let relinked = relink_detached_variants_in_store(&recon_dir, &recon_db).unwrap();
        assert_eq!(relinked.len(), 1);
        assert!(
            load_detached_variants(&SongbookStore::open(&recon_db).unwrap())
                .unwrap()
                .is_empty()
        );

        // 4. Simulated external media read failure during restore preserves existing DB & media intact.
        let media_id = Uuid::new_v4();
        let media_bytes = b"media-ok-bytes";
        let ext_payload = lumenstage_core::backup::BackupPayload {
            format_version: lumenstage_core::backup::FORMAT_VERSION,
            service: Some(lumenstage_core::backup::BackupService {
                service_name: "Servicio Media".into(),
                service_date: "2026-12-21".into(),
                entries: vec![lumenstage_core::ServiceEntry {
                    theme: None,
                    id: Uuid::new_v4(),
                    source_id: None,
                    kind: lumenstage_core::ItemKind::Image,
                    title: "Fondo".into(),
                    slides: vec![Slide::text("")],
                    chords: String::new(),
                    notes: String::new(),
                    background_image: Some("fondo.png".into()),
                    media_path: None,
                    media_missing: false,
                    artist: String::new(),
                    key: String::new(),
                    bpm: None,
                    time_signature: String::new(),
                }],
                theme: lumenstage_core::PresentationTheme::default(),
            }),
            ..lumenstage_core::backup::BackupPayload::default()
        };
        let ext_archive = lumenstage_core::backup::pack_backup_archive(
            lumenstage_core::backup::BackupMetadataArgs {
                backup_id: Uuid::new_v4(),
                app_version: "0.2.0".into(),
                created_at_ms: 1_766_300_800_000,
                created_at_iso: "2026-12-21T00:00:00Z".into(),
                source_platform: BackupPlatform::DesktopWindows,
                kind: BackupKind::Manual,
                platform_warnings: Vec::new(),
            },
            &ext_payload,
            &[lumenstage_core::backup::MediaAssetInput {
                meta: lumenstage_core::backup::BackupMediaRef {
                    id: media_id,
                    sha256: lumenstage_core::backup::sha256_hex(media_bytes),
                    name: "fondo.png".into(),
                    relative_path: "fondo.png".into(),
                    mime: "image/png".into(),
                    size_bytes: media_bytes.len() as u64,
                    embedded: false,
                    archive_path: None,
                },
                bytes: None,
            }],
            None,
            None,
        )
        .unwrap();
        let bad_reloc = BTreeMap::from([(media_id, recon_dir.join("archivo-inexistente.png"))]);
        assert!(apply_backup_archive_to_store(
            NativeRestorePaths {
                data_dir: &recon_dir,
                db_path: &recon_db,
                assets_dir: &recon_dir.join("media"),
            },
            &ext_archive,
            None,
            BackupPlatform::DesktopWindows,
            &RestoreApplyRequest::default(),
            &bad_reloc,
            &NativeCurrentState::default(),
        )
        .is_err());

        for dir in [empty_dir, rep_dir, rep_restore_dir, recon_dir] {
            let _ = fs::remove_dir_all(dir);
        }
    }

    #[test]
    fn semantic_roundtrip_equivalence_preserves_full_library_relations_variants_service_and_prefs()
    {
        let src_dir = std::env::temp_dir().join(format!("proyecta-s75j-src-{}", Uuid::new_v4()));
        fs::create_dir_all(&src_dir).unwrap();
        let (db_src, local_song_id, remote_song_id) = seed_test_workspace(&src_dir);

        // Add second song + multi-occurrence setlist in source store.
        let song_two_id = Uuid::new_v4();
        let setlist_id = Uuid::new_v4();
        let occ1 = Uuid::new_v4();
        let occ2 = Uuid::new_v4();
        {
            let mut store = SongbookStore::open(&db_src).unwrap();
            store
                .update(|lib| {
                    lib.songs.push(Song {
                        id: song_two_id,
                        title: "Segunda Canción".into(),
                        author: "Autora".into(),
                        artist: "Grupo".into(),
                        key: "D".into(),
                        bpm: Some(92.5),
                        time_signature: "6/8".into(),
                        notes: "Nota de ensayo".into(),
                        slides: vec![Slide {
                            id: Uuid::new_v4(),
                            label: "Coro".into(),
                            body: "Canto nuevo".into(),
                            chords_body: "[D]Canto [G]nuevo".into(),
                            image_path: None,
                        }],
                        chords: "[D] [G] [A]".into(),
                        source_id: None,
                        source_format: None,
                        source_metadata: None,
                    });
                    lib.setlists.push(lumenstage_core::rehearsal::Setlist {
                        id: setlist_id,
                        name: "Culto Domingo".into(),
                        date: "2026-12-21".into(),
                        entries: vec![
                            lumenstage_core::rehearsal::SetlistEntry {
                                id: occ1,
                                song_id: local_song_id,
                                semitones: 0,
                            },
                            lumenstage_core::rehearsal::SetlistEntry {
                                id: occ2,
                                song_id: local_song_id,
                                semitones: 3,
                            },
                        ],
                    });
                    Ok(())
                })
                .unwrap();
        }

        let small_img = src_dir.join("bg.png");
        let large_vid = src_dir.join("video.mp4");
        fs::write(&small_img, b"ROUNDTRIP-PNG-BYTES").unwrap();
        fs::write(&large_vid, vec![0x5Au8; 512]).unwrap();
        let service = BackupService {
            service_name: "Servicio Completo".into(),
            service_date: "2026-12-21".into(),
            entries: vec![ServiceEntry {
                theme: None,
                id: Uuid::new_v4(),
                source_id: Some(local_song_id),
                kind: lumenstage_core::ItemKind::Image,
                title: "Fondo Principal".into(),
                slides: vec![Slide::text("")],
                chords: String::new(),
                notes: "Privado operador".into(),
                background_image: Some(small_img.to_string_lossy().into_owned()),
                media_path: Some(large_vid.to_string_lossy().into_owned()),
                media_missing: false,
                artist: String::new(),
                key: String::new(),
                bpm: None,
                time_signature: String::new(),
            }],
            theme: PresentationTheme::default(),
        };
        let mut display_profiles = BTreeMap::new();
        display_profiles.insert("public".into(), json!({ "background": "#101010" }));
        let extras = BackupExtraInputs {
            service: Some(service.clone()),
            media_sources: vec![
                BackupMediaSource {
                    id: Uuid::new_v4(),
                    disk_path: small_img.clone(),
                    relative_path: "bg.png".into(),
                    name: "bg.png".into(),
                    mime: "image/png".into(),
                },
                BackupMediaSource {
                    id: Uuid::new_v4(),
                    disk_path: large_vid.clone(),
                    relative_path: "video.mp4".into(),
                    name: "video.mp4".into(),
                    mime: "video/mp4".into(),
                },
            ],
            preferences: Some(BackupPreferences {
                desktop_ui: Some(json!({ "compactLibrary": true })),
                ensayo_ui: Some(json!({ "dark": true, "font": 24 })),
                display_profiles: display_profiles.clone(),
            }),
        };

        let archive_path = src_dir.join("roundtrip.proyectabackup");
        let cancel = AtomicBool::new(false);
        let created = create_backup_to_file(
            &src_dir,
            &db_src,
            &archive_path,
            &BackupCreateOptions {
                platform: BackupPlatform::DesktopWindows,
                app_version: "0.2.0".into(),
                kind: BackupKind::Manual,
                include_service: true,
                include_media: true,
                media_max_bytes: 200,
                include_preferences: true,
                password: Some("IdaYVuelta75!".into()),
            },
            &extras,
            &cancel,
            &mut |_| {},
        )
        .unwrap();
        let bytes = fs::read(&archive_path).unwrap();
        let missing_vid = created
            .manifest
            .media
            .iter()
            .find(|m| !m.embedded)
            .expect("large video kept by reference");

        // Destination 1: Clean Desktop workspace -> full semantic restore + relocated video.
        let dst_desk = std::env::temp_dir().join(format!("proyecta-s75j-desk-{}", Uuid::new_v4()));
        fs::create_dir_all(&dst_desk).unwrap();
        let db_desk = dst_desk.join("songbook.sqlite3");
        {
            let _ = SongbookStore::open(&db_desk).unwrap();
        }
        let desk_paths = NativeRestorePaths {
            data_dir: &dst_desk,
            db_path: &db_desk,
            assets_dir: &dst_desk.join("media"),
        };
        let relocated = BTreeMap::from([(missing_vid.id, large_vid.clone())]);
        let outcome = apply_backup_archive_to_store(
            desk_paths.clone(),
            &bytes,
            Some("IdaYVuelta75!"),
            BackupPlatform::DesktopWindows,
            &RestoreApplyRequest::default(),
            &relocated,
            &NativeCurrentState::default(),
        )
        .unwrap();

        let src_lib = SongbookStore::open(&db_src).unwrap().load().unwrap();
        let dst_lib = SongbookStore::open(&db_desk).unwrap().load().unwrap();
        assert_eq!(dst_lib.songs, src_lib.songs);
        assert_eq!(dst_lib.setlists, src_lib.setlists);
        let restored_svc = outcome
            .restored_service
            .as_ref()
            .expect("restored desktop service");
        assert_eq!(restored_svc.service_name, service.service_name);
        assert_eq!(restored_svc.service_date, service.service_date);
        assert_eq!(restored_svc.theme, service.theme);
        assert_eq!(restored_svc.entries.len(), 1);
        assert_eq!(restored_svc.entries[0].id, service.entries[0].id);
        assert_eq!(
            restored_svc.entries[0].source_id,
            service.entries[0].source_id
        );
        assert_eq!(restored_svc.entries[0].notes, service.entries[0].notes);
        assert_eq!(
            fs::read(restored_svc.entries[0].background_image.as_deref().unwrap()).unwrap(),
            b"ROUNDTRIP-PNG-BYTES"
        );
        assert_eq!(
            fs::read(restored_svc.entries[0].media_path.as_deref().unwrap()).unwrap(),
            vec![0x5Au8; 512]
        );
        let restored_prefs = outcome
            .restored_preferences
            .as_ref()
            .expect("restored desktop prefs");
        assert_eq!(
            restored_prefs.desktop_ui,
            extras.preferences.as_ref().unwrap().desktop_ui
        );
        assert_eq!(
            restored_prefs.display_profiles,
            extras.preferences.as_ref().unwrap().display_profiles
        );
        assert!(outcome.missing_media_ids.is_empty());
        assert_eq!(outcome.written_media_paths.len(), 2);
        // Re-restoring identically produces zero duplicates.
        let idempotent = apply_backup_archive_to_store(
            desk_paths,
            &bytes,
            Some("IdaYVuelta75!"),
            BackupPlatform::DesktopWindows,
            &RestoreApplyRequest::default(),
            &relocated,
            &NativeCurrentState::default(),
        )
        .unwrap();
        assert_eq!(idempotent.outcome.songs_added, 0);
        assert_eq!(idempotent.outcome.setlists_added, 0);

        // Destination 2: Clean Ensayo Android workspace -> songs/setlists/detached variants transfer cleanly with platform warnings.
        let dst_mob = std::env::temp_dir().join(format!("proyecta-s75j-mob-{}", Uuid::new_v4()));
        fs::create_dir_all(&dst_mob).unwrap();
        let db_mob = dst_mob.join("songbook.sqlite3");
        {
            let _ = SongbookStore::open(&db_mob).unwrap();
        }
        let mob_outcome = apply_backup_archive_to_store(
            NativeRestorePaths {
                data_dir: &dst_mob,
                db_path: &db_mob,
                assets_dir: &dst_mob.join("media"),
            },
            &bytes,
            Some("IdaYVuelta75!"),
            BackupPlatform::EnsayoAndroid,
            &RestoreApplyRequest::default(),
            &BTreeMap::new(),
            &NativeCurrentState::default(),
        )
        .unwrap();
        let mob_store = SongbookStore::open(&db_mob).unwrap();
        assert_eq!(mob_store.load().unwrap().songs, src_lib.songs);
        assert_eq!(mob_store.load().unwrap().setlists, src_lib.setlists);
        assert_eq!(
            load_detached_variants(&mob_store).unwrap()[0].song_id,
            remote_song_id
        );
        assert!(mob_outcome.restored_service.is_none());
        assert_eq!(
            mob_outcome.restored_preferences.as_ref().unwrap().ensayo_ui,
            extras.preferences.as_ref().unwrap().ensayo_ui
        );
        assert!(!mob_outcome.outcome.warnings.is_empty());

        for dir in [src_dir, dst_desk, dst_mob] {
            let _ = fs::remove_dir_all(dir);
        }
    }
}
