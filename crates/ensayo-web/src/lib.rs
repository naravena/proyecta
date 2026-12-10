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
