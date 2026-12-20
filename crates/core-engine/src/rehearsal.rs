//! Offline rehearsal domain shared by the desktop and Android adapters.
use crate::{upsert_music_song, EntityId, Slide, Song, SongDraft};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use uuid::Uuid;

pub const MAX_IMPORT_BYTES: usize = 16 * 1024 * 1024;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct RehearsalLibrary {
    pub songs: Vec<Song>,
    pub setlists: Vec<Setlist>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Setlist {
    pub id: EntityId,
    pub name: String,
    pub date: String,
    pub entries: Vec<SetlistEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetlistEntry {
    pub id: EntityId,
    pub song_id: EntityId,
    pub semitones: i8,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSummary {
    pub imported: usize,
    pub skipped: usize,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditableSong {
    pub id: Option<EntityId>,
    pub title: String,
    pub author: String,
    pub artist: String,
    pub key: String,
    pub bpm: Option<f64>,
    pub time_signature: String,
    pub notes: String,
    pub chart: String,
    pub chords: String,
}

impl RehearsalLibrary {
    pub fn save_editable_song(&mut self, draft: EditableSong) -> Result<EntityId, String> {
        if draft.chart.len() > MAX_IMPORT_BYTES {
            return Err("La canción supera el límite de 16 MB".into());
        }
        let parsed = parse_chordpro(&draft.chart, "cancion.cho")?;
        let original = draft
            .id
            .and_then(|id| self.songs.iter().find(|song| song.id == id))
            .cloned();
        if draft.id.is_some() && original.is_none() {
            return Err("La canción ya no existe".into());
        }
        self.save_song(SongDraft {
            id: draft.id,
            title: draft.title,
            author: draft.author,
            artist: draft.artist,
            key: draft.key,
            bpm: draft.bpm,
            time_signature: draft.time_signature,
            notes: draft.notes,
            slides: parsed.slides,
            chords: draft.chords,
            source_id: original.as_ref().and_then(|song| song.source_id.clone()),
            source_format: original
                .as_ref()
                .and_then(|song| song.source_format.clone()),
            source_metadata: original.and_then(|song| song.source_metadata),
        })
    }

    pub fn save_song(&mut self, draft: SongDraft) -> Result<EntityId, String> {
        upsert_music_song(&mut self.songs, draft)
    }

    pub fn delete_song(&mut self, id: EntityId) -> Result<(), String> {
        if !self.songs.iter().any(|song| song.id == id) {
            return Err("La canción ya no existe".into());
        }
        self.songs.retain(|song| song.id != id);
        for setlist in &mut self.setlists {
            setlist.entries.retain(|entry| entry.song_id != id);
        }
        Ok(())
    }

    pub fn import(&mut self, content: &str, filename: &str) -> Result<ImportSummary, String> {
        if content.len() > MAX_IMPORT_BYTES {
            return Err("El archivo supera el límite de 16 MB".into());
        }
        let trimmed = content.trim_start_matches('\u{feff}').trim();
        let looks_json = filename.to_ascii_lowercase().ends_with(".json")
            || trimmed
                .strip_prefix('{')
                .is_some_and(|rest| rest.trim_start().starts_with('"'))
            || trimmed
                .strip_prefix('[')
                .is_some_and(|rest| rest.trim_start().starts_with(['{', ']']));
        let songs = if looks_json {
            let document: serde_json::Value = serde_json::from_str(trimmed)
                .map_err(|error| format!("JSON no válido: {error}"))?;
            let records = document
                .as_array()
                .or_else(|| document.get("songs").and_then(|songs| songs.as_array()))
                .ok_or("El JSON debe contener una lista de canciones")?;
            if records.is_empty() {
                return Ok(ImportSummary {
                    imported: 0,
                    skipped: 0,
                });
            }
            // Proyecta exports keep UUIDs, per-slide chords, original metadata and notes.
            if records.iter().all(|record| record.get("slides").is_some()) {
                serde_json::from_value::<Vec<Song>>(serde_json::Value::Array(records.clone()))
                    .map_err(|error| format!("Cancionero Proyecta no válido: {error}"))?
            } else {
                crate::parse_songbook_json(trimmed.as_bytes())?
            }
        } else {
            vec![parse_chordpro(trimmed, filename)?]
        };
        // Validate the entire batch before changing the library.
        for song in &songs {
            if song.title.trim().is_empty()
                || song.slides.iter().all(|slide| slide.body.trim().is_empty())
            {
                return Err(
                    "Cada canción debe tener título y letra; no se ha importado ninguna".into(),
                );
            }
        }
        let mut summary = ImportSummary {
            imported: 0,
            skipped: 0,
        };
        for mut song in songs {
            if self.songs.iter().any(|existing| {
                existing.id == song.id
                    || (existing.title.trim().to_lowercase() == song.title.trim().to_lowercase()
                        && existing.artist.trim().to_lowercase()
                            == song.artist.trim().to_lowercase())
            }) {
                summary.skipped += 1;
            } else {
                // A portable song never needs image paths or access to desktop files.
                for slide in &mut song.slides {
                    slide.image_path = None;
                }
                self.songs.push(song);
                summary.imported += 1;
            }
        }
        Ok(summary)
    }

    pub fn save_setlist(&mut self, mut setlist: Setlist) -> Result<(), String> {
        setlist.name = setlist.name.trim().to_owned();
        if setlist.name.is_empty() {
            return Err("El repertorio necesita un nombre".into());
        }
        let mut ids = HashSet::new();
        for entry in &setlist.entries {
            if !self.songs.iter().any(|song| song.id == entry.song_id) {
                return Err("Una canción del repertorio ya no existe".into());
            }
            if !(-12..=12).contains(&entry.semitones) {
                return Err("La transposición debe estar entre −12 y +12".into());
            }
            if !ids.insert(entry.id) {
                return Err("El repertorio contiene identificadores repetidos".into());
            }
        }
        if let Some(existing) = self.setlists.iter_mut().find(|item| item.id == setlist.id) {
            *existing = setlist;
        } else {
            self.setlists.push(setlist);
        }
        Ok(())
    }

    pub fn rehearsal_view(&self, id: EntityId, semitones: i8) -> Result<Song, String> {
        if !(-12..=12).contains(&semitones) {
            return Err("La transposición debe estar entre −12 y +12".into());
        }
        let mut song = self
            .songs
            .iter()
            .find(|song| song.id == id)
            .ok_or("No se encontró la canción")?
            .clone();
        let target_key = transpose_chord(&song.key, semitones, song.key.contains('b'))
            .unwrap_or_else(|| song.key.clone());
        let flats =
            target_key.contains('b') || ["F", "Dm", "Fa", "Rem"].contains(&target_key.as_str());
        song.key = transpose_chord(&song.key, semitones, flats).unwrap_or(song.key);
        song.chords = transpose_chart(&song.chords, semitones, flats);
        for slide in &mut song.slides {
            slide.chords_body = transpose_chart(&slide.chords_body, semitones, flats);
        }
        Ok(song)
    }
}

/// Transpose a detached published song while preserving its exact target spelling.
pub fn song_in_key(song: &Song, target: &str) -> Result<Song, String> {
    if song.key == target {
        return Ok(song.clone());
    }
    let (source_pitch, source_len, _) = note(&song.key).ok_or("Tonalidad original no válida")?;
    let (target_pitch, target_len, _) = note(target).ok_or("Tonalidad publicada no válida")?;
    if song.key[source_len..] != target[target_len..] || !valid_suffix(&song.key[source_len..]) {
        return Err("La tonalidad publicada cambia el modo musical".into());
    }
    let offset = (target_pitch - source_pitch).rem_euclid(12);
    let flats = target.contains(['b', '♭']) || matches!(target, "F" | "Dm" | "Fa" | "Rem");
    let mut result = song.clone();
    result.key = target.into();
    result.chords = transpose_chart(&result.chords, offset, flats);
    for slide in &mut result.slides {
        slide.chords_body = transpose_chart(&slide.chords_body, offset, flats);
    }
    Ok(result)
}

fn note(input: &str) -> Option<(i8, usize, bool)> {
    for (name, value) in [
        ("Sol", 7),
        ("Do", 0),
        ("Re", 2),
        ("Mi", 4),
        ("Fa", 5),
        ("La", 9),
        ("Si", 11),
        ("C", 0),
        ("D", 2),
        ("E", 4),
        ("F", 5),
        ("G", 7),
        ("A", 9),
        ("B", 11),
    ] {
        if let Some(rest) = input.strip_prefix(name) {
            let mut used = name.len();
            let mut pitch: i8 = value;
            for accidental in rest.chars().take(2) {
                match accidental {
                    '#' => pitch += 1,
                    'b' => pitch -= 1,
                    '♯' => pitch += 1,
                    '♭' => pitch -= 1,
                    _ => break,
                }
                used += accidental.len_utf8();
            }
            return Some((pitch.rem_euclid(12), used, name.len() > 1));
        }
    }
    None
}

fn valid_suffix(mut suffix: &str) -> bool {
    while !suffix.is_empty() {
        if let Some(rest) = [
            "maj", "min", "dim", "aug", "sus", "add", "omit", "alt", "no",
        ]
        .iter()
        .find_map(|token| suffix.strip_prefix(token))
        {
            suffix = rest;
        } else {
            let c = suffix.chars().next().unwrap();
            if c.is_ascii_digit() || "mM#b()+-°øΔ♭♯,".contains(c) {
                suffix = &suffix[c.len_utf8()..];
            } else {
                return false;
            }
        }
    }
    true
}

pub fn transpose_chord(chord: &str, semitones: i8, flats: bool) -> Option<String> {
    let (main, bass) = chord
        .split_once('/')
        .map_or((chord, None), |(main, bass)| (main, Some(bass)));
    let (pitch, used, solfege) = note(main)?;
    if !valid_suffix(&main[used..]) {
        return None;
    }
    let names = match (solfege, flats) {
        (false, false) => [
            "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
        ],
        (false, true) => [
            "C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B",
        ],
        (true, false) => [
            "Do", "Do#", "Re", "Re#", "Mi", "Fa", "Fa#", "Sol", "Sol#", "La", "La#", "Si",
        ],
        (true, true) => [
            "Do", "Reb", "Re", "Mib", "Mi", "Fa", "Solb", "Sol", "Lab", "La", "Sib", "Si",
        ],
    };
    let shifted = (i16::from(pitch) + i16::from(semitones)).rem_euclid(12) as usize;
    let mut output = format!("{}{}", names[shifted], &main[used..]);
    if let Some(bass) = bass {
        let (_, used, _) = note(bass)?;
        if used != bass.len() {
            return None;
        }
        output.push('/');
        output.push_str(&transpose_chord(bass, semitones, flats)?);
    }
    Some(output)
}

/// Bracketed chords and complete chord-only lines are transposed; prose is retained.
pub fn transpose_chart(chart: &str, semitones: i8, flats: bool) -> String {
    if semitones == 0 {
        return chart.to_owned();
    }
    chart
        .split('\n')
        .map(|line| {
            // Legacy songbooks mark chord rows with //; transpose their content
            // using the same parser, retaining the marker and all lyric rows.
            if let Some(content) = line.trim_start().strip_prefix("//") {
                let prefix_len = line.len() - content.len();
                return format!(
                    "{}{}",
                    &line[..prefix_len],
                    transpose_chart(content, semitones, flats)
                );
            }
            if line.contains('[') {
                let mut output = String::new();
                let mut rest = line;
                while let Some(start) = rest.find('[') {
                    output.push_str(&rest[..start]);
                    let Some(end) = rest[start + 1..].find(']') else {
                        output.push_str(&rest[start..]);
                        return output;
                    };
                    let end = start + 1 + end;
                    let token = &rest[start + 1..end];
                    output.push('[');
                    output.push_str(
                        &transpose_chord(token, semitones, flats)
                            .unwrap_or_else(|| token.to_owned()),
                    );
                    output.push(']');
                    rest = &rest[end + 1..];
                }
                output.push_str(rest);
                output
            } else if line.split_whitespace().next().is_some()
                && line
                    .split_whitespace()
                    .all(|token| transpose_chord(token, 0, flats).is_some())
            {
                let mut output = String::new();
                let mut token = String::new();
                for c in line.chars().chain(std::iter::once('\0')) {
                    if c.is_whitespace() || c == '\0' {
                        if !token.is_empty() {
                            output.push_str(&transpose_chord(&token, semitones, flats).unwrap());
                            token.clear();
                        }
                        if c != '\0' {
                            output.push(c);
                        }
                    } else {
                        token.push(c);
                    }
                }
                output
            } else {
                line.to_owned()
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
}

pub fn plain_lyrics(chart: &str) -> String {
    let mut output = String::new();
    let mut rest = chart;
    while let Some(start) = rest.find('[') {
        output.push_str(&rest[..start]);
        let Some(end) = rest[start + 1..].find(']') else {
            output.push_str(&rest[start..]);
            return output;
        };
        let end = start + 1 + end;
        if transpose_chord(&rest[start + 1..end], 0, false).is_none() {
            output.push_str(&rest[start..=end]);
        }
        rest = &rest[end + 1..];
    }
    output.push_str(rest);
    output
}

pub fn parse_chordpro(content: &str, filename: &str) -> Result<Song, String> {
    let mut song = Song {
        id: Uuid::new_v4(),
        title: filename
            .rsplit('.')
            .skip(1)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<Vec<_>>()
            .join("."),
        author: String::new(),
        artist: String::new(),
        key: String::new(),
        bpm: None,
        time_signature: String::new(),
        notes: String::new(),
        chords: String::new(),
        slides: Vec::new(),
        source_id: None,
        source_format: Some("chordpro".into()),
        source_metadata: None,
    };
    let mut lines = Vec::new();
    let mut label = String::new();
    fn flush(song: &mut Song, lines: &mut Vec<String>, label: &str) {
        if lines.is_empty() {
            return;
        }
        let chart = lines.join("\n");
        lines.clear();
        let body = plain_lyrics(&chart);
        if body.trim().is_empty() {
            return;
        }
        let mut slide = Slide::text(body);
        slide.label = label.to_owned();
        if chart != slide.body {
            slide.chords_body = chart;
        }
        song.slides.push(slide);
    }
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('#') {
            continue;
        }
        if let Some(directive) = trimmed
            .strip_prefix('{')
            .and_then(|line| line.strip_suffix('}'))
        {
            let (name, value) = directive
                .split_once(':')
                .map_or((directive.trim(), ""), |(name, value)| {
                    (name.trim(), value.trim())
                });
            match name {
                "title" | "t" => song.title = value.to_owned(),
                "artist" => song.artist = value.to_owned(),
                "composer" | "author" => song.author = value.to_owned(),
                "key" => song.key = value.to_owned(),
                "tempo" => {
                    song.bpm = value
                        .parse::<f64>()
                        .ok()
                        .filter(|value| value.is_finite() && *value > 0.0)
                }
                "time" => song.time_signature = value.to_owned(),
                "start_of_chorus" | "soc" | "start_of_verse" | "sov" => {
                    flush(&mut song, &mut lines, &label);
                    label = if value.is_empty() {
                        if name.contains("chorus") || name == "soc" {
                            "Estribillo"
                        } else {
                            "Verso"
                        }
                    } else {
                        value
                    }
                    .to_owned();
                }
                "end_of_chorus" | "eoc" | "end_of_verse" | "eov" => {
                    flush(&mut song, &mut lines, &label);
                    label.clear();
                }
                "comment" | "c" => {
                    if !song.notes.is_empty() {
                        song.notes.push('\n');
                    }
                    song.notes.push_str(value);
                }
                _ => {}
            }
        } else if trimmed.is_empty() {
            flush(&mut song, &mut lines, &label);
        } else {
            lines.push(line.to_owned());
        }
    }
    flush(&mut song, &mut lines, &label);
    if song.title.trim().is_empty() {
        return Err("Añade {title: Nombre} al archivo ChordPro".into());
    }
    if song.slides.is_empty() {
        return Err("El archivo no contiene letra".into());
    }
    Ok(song)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transposes_extended_chords_slash_bass_and_solfege_without_touching_prose() {
        assert_eq!(transpose_chord("D/F#", 2, false).as_deref(), Some("E/G#"));
        assert_eq!(
            transpose_chord("Bbmaj7/D", -2, true).as_deref(),
            Some("Abmaj7/C")
        );
        assert_eq!(
            transpose_chord("Solm7/Si", 2, false).as_deref(),
            Some("Lam7/Do#")
        );
        assert_eq!(
            transpose_chord("C(add9)", 12, false).as_deref(),
            Some("C(add9)")
        );
        assert_eq!(transpose_chord("Dios", 2, false), None);
        assert_eq!(transpose_chord("C/G/B", 2, false), None);
        assert_eq!(
            transpose_chart(
                "[Verso]\n[C]Luz [Am7]al caminar\nG   D/F#\nA Dios cantamos",
                2,
                false
            ),
            "[Verso]\n[D]Luz [Bm7]al caminar\nA   E/G#\nA Dios cantamos"
        );
        assert_eq!(transpose_chart("C♯m7 F♯", -2, false), "Bm7 E");
    }

    #[test]
    fn transpose_composition_and_inverse_preserve_normalized_chord_charts() {
        for (chart, flats) in [
            ("[Cmaj7/G]Luz [F#m7]al caminar\nA Dios cantamos", false),
            ("[Bbmaj7/F]Luz [Ebm7]al caminar\nA Dios cantamos", true),
        ] {
            for (first, second) in [(-12, 12), (-7, 3), (0, 0), (5, 7)] {
                let raised = transpose_chart(chart, first, flats);
                assert_eq!(
                    transpose_chart(&raised, second, flats),
                    transpose_chart(chart, first + second, flats),
                    "{chart}, {first} + {second}"
                );
                assert_eq!(transpose_chart(&raised, -first, flats), chart);
            }
        }
    }

    #[test]
    fn transposes_legacy_comment_chord_rows_without_touching_lyrics() {
        let chart = "//      B \n Al mirarte a Ti\n//        E        G#m           F# \n Quiero verte, conocer Tu voluntad\n// A Dios cantamos";
        let raised = transpose_chart(chart, 1, false);
        assert_eq!(raised, "//      C \n Al mirarte a Ti\n//        F        Am           G \n Quiero verte, conocer Tu voluntad\n// A Dios cantamos");
        assert_eq!(transpose_chart(&raised, -1, false), chart);
        assert_eq!(transpose_chart(chart, 0, false), chart);
    }

    #[test]
    fn imports_chordpro_and_preserves_original_when_rehearsing() {
        let chart = "{title: Luz de ensayo}\n{key: C}\n{soc}\n[C]Una luz [F]en el camino\n{eoc}";
        let mut library = RehearsalLibrary::default();
        assert_eq!(library.import(chart, "luz.cho").unwrap().imported, 1);
        let id = library.songs[0].id;
        assert_eq!(library.songs[0].slides[0].body, "Una luz en el camino");
        assert_eq!(library.rehearsal_view(id, 2).unwrap().key, "D");
        assert_eq!(
            library.rehearsal_view(id, 2).unwrap().slides[0].chords_body,
            "[D]Una luz [G]en el camino"
        );
        assert_eq!(library.songs[0].key, "C");
        assert!(library.rehearsal_view(id, 13).is_err());
        assert_eq!(library.import(chart, "luz.cho").unwrap().skipped, 1);
    }

    #[test]
    fn native_import_is_atomic_preserves_ids_and_removes_device_paths() {
        let song = parse_chordpro("{title: Ensayo}\n[C]Luz", "ensayo.cho").unwrap();
        let mut library = RehearsalLibrary::default();
        let invalid = Song {
            title: String::new(),
            ..song.clone()
        };
        let invalid_json = serde_json::to_string(&vec![song.clone(), invalid]).unwrap();
        assert!(library.import(&invalid_json, "library.json").is_err());
        assert!(library.songs.is_empty());
        let mut song = song;
        song.slides[0].image_path = Some("C:\\private.png".into());
        library
            .import(
                &serde_json::json!({"songs": [song.clone()]}).to_string(),
                "library.json",
            )
            .unwrap();
        assert_eq!(library.songs[0].id, song.id);
        assert!(library.songs[0].slides[0].image_path.is_none());
    }

    #[test]
    fn repeated_song_has_independent_setlist_keys_and_delete_cleans_references() {
        let mut library = RehearsalLibrary::default();
        library.import("{title: Luz}\n[C]Luz", "luz.cho").unwrap();
        let id = library.songs[0].id;
        library
            .save_setlist(Setlist {
                id: Uuid::new_v4(),
                name: "Viernes".into(),
                date: "2026-12-11".into(),
                entries: vec![
                    SetlistEntry {
                        id: Uuid::new_v4(),
                        song_id: id,
                        semitones: 0,
                    },
                    SetlistEntry {
                        id: Uuid::new_v4(),
                        song_id: id,
                        semitones: 2,
                    },
                ],
            })
            .unwrap();
        assert_eq!(library.setlists[0].entries.len(), 2);
        library.delete_song(id).unwrap();
        assert!(library.setlists[0].entries.is_empty());
    }
}
