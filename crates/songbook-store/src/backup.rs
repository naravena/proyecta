//! Native backup creation, automatic daily rotation, selective restore, and recovery helpers (S7.5-C..E).
use crate::{read_library, SongbookStore};
use chacha20poly1305::aead::rand_core::{OsRng, RngCore};
use lumenstage_core::backup::{
    pack_backup_archive, sanitize_media_filename, sha256_hex, validate_safe_relative_path,
    BackupEntropy, BackupKind, BackupManifest, BackupMediaRef, BackupMetadataArgs, BackupPayload,
    BackupPersonalVariant, BackupPlatform, BackupPreferences, BackupService, BackupSingerKey,
    DetachedVariant, MediaAssetInput, DEFAULT_MEDIA_THRESHOLD_BYTES, FORMAT_VERSION,
};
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
}
