//! Test-only stdin/stdout adapter: browser smoke tests use the real Rust domain and SQLite.
use lumenstage_core::{
    backup::{
        inspect_backup_archive, BackupKind, BackupPlatform, BackupPreferences, RestoreApplyRequest,
        RestoreCategories,
    },
    rehearsal::{EditableSong, Setlist},
    EntityId,
};
use proyecta_songbook_store::{
    backup::{
        apply_backup_archive_to_store, create_backup_bytes, list_available_local_backups,
        load_detached_variants, now_unix_ms, preview_backup_archive_for_store,
        promote_detached_variant_in_store, recover_quarantine_and_restore_backup,
        recover_quarantine_and_start_fresh, relink_detached_variants_in_store,
        try_open_store_or_diagnose, BackupCreateOptions, BackupExtraInputs, NativeCurrentState,
        NativeRestorePaths, StorageDiagnostic,
    },
    SongbookStore,
};
use proyecta_turso_sync::{CloudConfig, CloudSong};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    io::{self, BufRead},
    path::{Path, PathBuf},
    sync::atomic::AtomicBool,
};

fn report(store: &SongbookStore, sent: usize) -> Result<Value, String> {
    Ok(
        json!({"library":store.load()?,"status":store.cloud_status()?,"sent":sent,"received":store.load()?.songs.len()}),
    )
}

// Test-only local snapshots. No network, group data or nonempty token is used.
fn snapshot(store: &SongbookStore) -> Result<Vec<CloudSong>, String> {
    let status = store.cloud_status()?;
    Ok(store
        .load()?
        .songs
        .into_iter()
        .map(|song| CloudSong {
            id: song.id,
            version: *status.versions.get(&song.id.to_string()).unwrap_or(&1),
            revision: 1,
            deleted: false,
            song: Some(song),
        })
        .collect())
}

fn command(
    store: &mut Option<SongbookStore>,
    db_path: &Path,
    initial_diag: &mut Option<StorageDiagnostic>,
    request: Value,
) -> Result<Value, String> {
    let args = &request["args"];
    let data_dir = db_path.parent().unwrap_or_else(|| Path::new("."));
    let assets_dir = data_dir.join("media");
    let _ = std::fs::create_dir_all(&assets_dir);
    let cmd = request["command"].as_str().unwrap_or("");
    match cmd {
        "backup_storage_status" => {
            if store.is_some() {
                Ok(Value::Null)
            } else {
                serde_json::to_value(initial_diag.clone()).map_err(|e| e.to_string())
            }
        }
        "backup_list_local" => {
            serde_json::to_value(list_available_local_backups(data_dir)).map_err(|e| e.to_string())
        }
        "backup_cancel" => Ok(Value::Null),
        "backup_inspect_bytes" => {
            let bytes: Vec<u8> =
                serde_json::from_value(args["bytes"].clone()).map_err(|e| e.to_string())?;
            serde_json::to_value(inspect_backup_archive(&bytes)?).map_err(|e| e.to_string())
        }
        "backup_create_bytes" => {
            let req = &args["args"];
            let pass = req["password"]
                .as_str()
                .filter(|p| !p.is_empty())
                .map(|s| s.to_string());
            let include_prefs = req["includePreferences"].as_bool().unwrap_or(true);
            let ui_prefs = if req["uiPreferences"].is_null() || !include_prefs {
                None
            } else {
                Some(BackupPreferences {
                    desktop_ui: None,
                    ensayo_ui: Some(req["uiPreferences"].clone()),
                    display_profiles: BTreeMap::new(),
                })
            };
            let _ = store.as_ref().ok_or("Base no inicializada")?;
            let extra = BackupExtraInputs {
                service: None,
                media_sources: Vec::new(),
                preferences: ui_prefs,
            };
            let options = BackupCreateOptions {
                platform: BackupPlatform::EnsayoAndroid,
                app_version: env!("CARGO_PKG_VERSION").into(),
                kind: BackupKind::Manual,
                include_service: false,
                include_media: false,
                media_max_bytes: 0,
                include_preferences: include_prefs,
                password: pass,
            };
            let cancel = AtomicBool::new(false);
            let (bytes, manifest) =
                create_backup_bytes(data_dir, db_path, &options, &extra, &cancel, &mut |_| {})?;
            serde_json::to_value(json!({"bytes": bytes, "manifest": manifest}))
                .map_err(|e| e.to_string())
        }
        "backup_preview_bytes" => {
            let req = &args["args"];
            let bytes: Vec<u8> =
                serde_json::from_value(req["bytes"].clone()).map_err(|e| e.to_string())?;
            let password = req["password"].as_str();
            let categories: RestoreCategories = if req["categories"].is_null() {
                RestoreCategories::default()
            } else {
                serde_json::from_value(req["categories"].clone()).map_err(|e| e.to_string())?
            };
            let (_, preview) = preview_backup_archive_for_store(
                NativeRestorePaths {
                    data_dir,
                    db_path,
                    assets_dir: &assets_dir,
                },
                &bytes,
                password,
                BackupPlatform::EnsayoAndroid,
                &categories,
                &NativeCurrentState::default(),
            )?;
            serde_json::to_value(preview).map_err(|e| e.to_string())
        }
        "backup_restore_bytes" => {
            let req = &args["args"];
            let bytes: Vec<u8> =
                serde_json::from_value(req["bytes"].clone()).map_err(|e| e.to_string())?;
            let password = req["password"].as_str();
            let restore_req: RestoreApplyRequest = if req["request"].is_null() {
                RestoreApplyRequest::default()
            } else {
                serde_json::from_value(req["request"].clone()).map_err(|e| e.to_string())?
            };
            let outcome = apply_backup_archive_to_store(
                NativeRestorePaths {
                    data_dir,
                    db_path,
                    assets_dir: &assets_dir,
                },
                &bytes,
                password,
                BackupPlatform::EnsayoAndroid,
                &restore_req,
                &BTreeMap::new(),
                &NativeCurrentState::default(),
            )?;
            let reopened = SongbookStore::open(db_path)?;
            let lib = reopened.load()?;
            *store = Some(reopened);
            serde_json::to_value(json!({"outcome": outcome, "library": lib}))
                .map_err(|e| e.to_string())
        }
        "backup_recover_fresh" => {
            let (fresh, quarantined) =
                recover_quarantine_and_start_fresh(data_dir, db_path, &[], now_unix_ms())?;
            let lib = fresh.load()?;
            *store = Some(fresh);
            *initial_diag = None;
            serde_json::to_value(json!({
                "recovered": true,
                "quarantinedTo": quarantined.to_string_lossy(),
                "library": lib,
            }))
            .map_err(|e| e.to_string())
        }
        "backup_recover_from_bytes" => {
            let req = &args["args"];
            let bytes: Vec<u8> =
                serde_json::from_value(req["bytes"].clone()).map_err(|e| e.to_string())?;
            let password = req["password"].as_str();
            let restore_req: RestoreApplyRequest = if req["request"].is_null() {
                RestoreApplyRequest::default()
            } else {
                serde_json::from_value(req["request"].clone()).map_err(|e| e.to_string())?
            };
            let (outcome, quarantined) = recover_quarantine_and_restore_backup(
                NativeRestorePaths {
                    data_dir,
                    db_path,
                    assets_dir: &assets_dir,
                },
                &[],
                &bytes,
                password,
                BackupPlatform::EnsayoAndroid,
                &restore_req,
                now_unix_ms(),
            )?;
            let reopened = SongbookStore::open(db_path)?;
            let lib = reopened.load()?;
            *store = Some(reopened);
            *initial_diag = None;
            serde_json::to_value(json!({
                "recovered": true,
                "quarantinedTo": quarantined.to_string_lossy(),
                "library": lib,
                "restoredPreferences": outcome.restored_preferences,
            }))
            .map_err(|e| e.to_string())
        }
        "backup_list_detached" => {
            let s = store.as_ref().ok_or("Base no inicializada")?;
            serde_json::to_value(load_detached_variants(s)?).map_err(|e| e.to_string())
        }
        "backup_promote_detached" => {
            let detached_id: EntityId =
                serde_json::from_value(args["detachedId"].clone()).map_err(|e| e.to_string())?;
            let song = promote_detached_variant_in_store(db_path, detached_id)?;
            let reopened = SongbookStore::open(db_path)?;
            let lib = reopened.load()?;
            *store = Some(reopened);
            serde_json::to_value((song, lib)).map_err(|e| e.to_string())
        }
        "backup_relink_detached" => {
            serde_json::to_value(relink_detached_variants_in_store(data_dir, db_path)?)
                .map_err(|e| e.to_string())
        }
        _ => {
            let store = store.as_mut().ok_or_else(|| {
                initial_diag
                    .as_ref()
                    .map(|d| d.message.clone())
                    .unwrap_or_else(|| "Base dañada".into())
            })?;
            match cmd {
                "get_legacy_recovery" => {
                    // Test launches can seed the old database before simulating an update.
                    if !store.cloud_status()?.conflicts.is_empty() {
                        store.retire_direct_transport()?;
                        serde_json::to_value(store.legacy_recovery()?).map_err(|e| e.to_string())
                    } else {
                        Ok(json!([]))
                    }
                }
                "get_cloud_status" => {
                    serde_json::to_value(store.cloud_status()?).map_err(|e| e.to_string())
                }
                "connect_cloud" => {
                    let mut config = store.candidate_cloud(
                        args["url"].as_str().unwrap_or_default().into(),
                        args["token"].as_str().unwrap_or_default().into(),
                        args["writeEnabled"].as_bool().unwrap_or(false),
                    )?;
                    config.workspace_id = store.cloud_status()?.workspace_id;
                    store.accept_cloud(&config, &snapshot(store)?)?;
                    report(store, 0)
                }
                "sync_cloud" => {
                    let mut sent = 0;
                    if args["push"].as_bool().unwrap_or(false)
                        && store
                            .cloud_config()?
                            .is_some_and(|config| config.write_enabled)
                    {
                        for op in store.pending_songs()? {
                            store.acknowledge_cloud(
                                &op,
                                &CloudSong {
                                    id: op.song_id,
                                    version: op.expected_version + 1,
                                    revision: 1,
                                    deleted: op.song.is_none(),
                                    song: op.song.clone(),
                                },
                            )?;
                            sent += 1;
                        }
                    }
                    report(store, sent)
                }
                "disconnect_cloud" => {
                    store.disconnect_cloud()?;
                    report(store, 0)
                }
                "resolve_cloud_conflict" => {
                    let id: EntityId =
                        serde_json::from_value(args["id"].clone()).map_err(|e| e.to_string())?;
                    store
                        .resolve_cloud(id, args["keepLocal"].as_bool().ok_or("Missing choice")?)?;
                    report(store, 0)
                }
                "test_seed_cloud_conflict" => {
                    let mut remote = snapshot(store)?;
                    if remote.is_empty() {
                        return Err("The fixture needs a local song".into());
                    }
                    for record in &mut remote {
                        record.version = 1;
                    }
                    store.accept_cloud(
                        &CloudConfig {
                            url: "libsql://test.turso.io".into(),
                            token: String::new(),
                            workspace_id: "local-test".into(),
                            device_id: uuid::Uuid::new_v4().to_string(),
                            write_enabled: true,
                        },
                        &remote,
                    )?;
                    let id = remote[0].id;
                    store.update(|library| {
                        library
                            .songs
                            .iter_mut()
                            .find(|song| song.id == id)
                            .unwrap()
                            .notes
                            .push_str(" · edición local de prueba");
                        Ok(())
                    })?;
                    remote[0].version = 2;
                    if args["remoteDeleted"].as_bool().unwrap_or(false) {
                        remote[0].deleted = true;
                        remote[0].song = None;
                    } else {
                        remote[0].song.as_mut().unwrap().notes =
                            "Edición compartida de prueba".into();
                    }
                    store.merge_cloud(&remote)?;
                    report(store, 0)
                }
                "get_mobile_library" => {
                    serde_json::to_value(store.load()?).map_err(|e| e.to_string())
                }
                "import_mobile_songs" => {
                    let (library, summary) = store.update(|library| {
                        library.import(
                            args["content"].as_str().unwrap_or(""),
                            args["filename"].as_str().unwrap_or(""),
                        )
                    })?;
                    Ok(json!({"library":library,"summary":summary}))
                }
                "save_mobile_song" => {
                    let draft: EditableSong =
                        serde_json::from_value(args["draft"].clone()).map_err(|e| e.to_string())?;
                    let id = draft.id;
                    let (library, _) = store.update_cloud_checked(
                        |library| library.save_editable_song(draft),
                        id.zip(args["baseCloudVersion"].as_i64()),
                    )?;
                    Ok(json!(library))
                }
                "mobile_rehearsal_view" => {
                    let id: EntityId =
                        serde_json::from_value(args["id"].clone()).map_err(|e| e.to_string())?;
                    Ok(json!(store.load()?.rehearsal_view(
                        id,
                        args["semitones"].as_i64().unwrap_or(0) as i8
                    )?))
                }
                "save_mobile_setlist" => {
                    let setlist: Setlist = serde_json::from_value(args["setlist"].clone())
                        .map_err(|e| e.to_string())?;
                    let (library, _) = store.update(|library| library.save_setlist(setlist))?;
                    Ok(json!(library))
                }
                "delete_mobile_song" | "delete_mobile_setlist" => {
                    let id: EntityId =
                        serde_json::from_value(args["id"].clone()).map_err(|e| e.to_string())?;
                    let (library, _) = store.update(|library| {
                        if request["command"] == "delete_mobile_song" {
                            library.delete_song(id)?;
                        } else {
                            library.setlists.retain(|setlist| setlist.id != id);
                        }
                        Ok(())
                    })?;
                    Ok(json!(library))
                }
                "export_mobile_library" => Ok(json!(
                    json!({"formatVersion":1,"songs":store.load()?.songs}).to_string()
                )),
                _ => Err("Unsupported test command".into()),
            }
        }
    }
}
fn main() {
    let arg = std::env::args().nth(1).expect("test database path");
    let db_path = PathBuf::from(arg);
    let data_dir = db_path.parent().unwrap_or_else(|| Path::new("."));
    let (mut store, mut diag) = match try_open_store_or_diagnose(data_dir, &db_path) {
        Ok(s) => (Some(s), None),
        Err(d) => (None, Some(*d)),
    };
    for line in io::stdin().lock().lines() {
        let result = serde_json::from_str(&line.unwrap())
            .map_err(|e| e.to_string())
            .and_then(|request| command(&mut store, &db_path, &mut diag, request));
        println!(
            "{}",
            match result {
                Ok(value) => json!({"result":value}),
                Err(error) => json!({"error":error}),
            }
        );
    }
}
