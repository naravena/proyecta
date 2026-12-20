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
        tx.commit()
            .map_err(|e| format!("Error al confirmar la restauración en SQLite: {e}"))?;

        write_restored_variants_to_api_scope(
            &active_scopes,
            &state.personal_variants,
            &state.singer_keys,
            &state.known_base_song_ids,
        )?;

        if !staged_files.is_empty() {
            fs::create_dir_all(paths.assets_dir).map_err(|e| e.to_string())?;
            for (id, from, to) in &staged_files {
                fs::rename(from, to)
                    .map_err(|e| format!("No se pudo mover recurso restaurado: {e}"))?;
                resolved_media_paths.insert(*id, to.clone());
            }
        }
        let _ = fs::remove_dir_all(&staging_dir);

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

    if let Err(err) = stage_result {
        let _ = fs::remove_dir_all(&staging_dir);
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
}
