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
