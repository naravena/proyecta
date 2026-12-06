//! Test-only stdin/stdout adapter: browser smoke tests use the real Rust domain and SQLite.
use lumenstage_core::{
    rehearsal::{EditableSong, Setlist},
    EntityId,
};
use proyecta_songbook_store::SongbookStore;
use serde_json::{json, Value};
use std::{
    io::{self, BufRead},
    path::Path,
};

fn command(store: &mut SongbookStore, request: Value) -> Result<Value, String> {
    let args = &request["args"];
    match request["command"].as_str().unwrap_or("") {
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
            let (library, _) = store.update(|library| library.save_editable_song(draft))?;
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
