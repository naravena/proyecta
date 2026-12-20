//! Test-only stdin/stdout adapter: browser smoke tests use the real Rust domain and SQLite.
use lumenstage_core::{
    rehearsal::{EditableSong, Setlist},
    EntityId,
};
use proyecta_songbook_store::SongbookStore;
use proyecta_turso_sync::{CloudConfig, CloudSong};
use serde_json::{json, Value};
use std::{
    io::{self, BufRead},
    path::Path,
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

fn command(store: &mut SongbookStore, request: Value) -> Result<Value, String> {
    let args = &request["args"];
    match request["command"].as_str().unwrap_or("") {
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
            store.resolve_cloud(id, args["keepLocal"].as_bool().ok_or("Missing choice")?)?;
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
                remote[0].song.as_mut().unwrap().notes = "Edición compartida de prueba".into();
            }
            store.merge_cloud(&remote)?;
            report(store, 0)
        }
        "get_mobile_library" => serde_json::to_value(store.load()?).map_err(|e| e.to_string()),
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
            let setlist: Setlist =
                serde_json::from_value(args["setlist"].clone()).map_err(|e| e.to_string())?;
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
fn main() {
    let path = std::env::args().nth(1).expect("test database path");
    let mut store = SongbookStore::open(Path::new(&path)).unwrap();
    for line in io::stdin().lock().lines() {
        let result = serde_json::from_str(&line.unwrap())
            .map_err(|e| e.to_string())
            .and_then(|request| command(&mut store, request));
        println!(
            "{}",
            match result {
                Ok(value) => json!({"result":value}),
                Err(error) => json!({"error":error}),
            }
        );
    }
}
