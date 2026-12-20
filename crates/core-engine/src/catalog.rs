//! Revision-relative musical anchors for the shared catalog.
use crate::{EntityId, Song};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricLine {
    pub id: EntityId,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricSection {
    pub id: EntityId,
    pub label: String,
    pub lines: Vec<LyricLine>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LineChords {
    pub line_id: EntityId,
    pub placements: Vec<ChordPlacement>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChordPlacement {
    pub offset: usize,
    pub symbol: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Arrangement {
    pub key: String,
    pub chords: Vec<LineChords>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArrangementReview {
    pub retained: Vec<LineChords>,
    pub needs_review: Vec<LineChords>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AnchorError {
    DuplicateLine,
    DuplicateChords,
    MissingBaseLine,
}

fn index_lines(lines: &[LyricLine]) -> Result<HashMap<EntityId, &str>, AnchorError> {
    let mut indexed = HashMap::with_capacity(lines.len());
    for line in lines {
        if indexed.insert(line.id, line.text.as_str()).is_some() {
            return Err(AnchorError::DuplicateLine);
        }
    }
    Ok(indexed)
}

/// Keep chord rows only on unchanged lyric lines. A matching UUID is not
/// sufficient after a text edit: offsets still refer to the previous text.
pub fn review_arrangement(
    base: &[LyricLine],
    current: &[LyricLine],
    chords: &[LineChords],
) -> Result<ArrangementReview, AnchorError> {
    let base = index_lines(base)?;
    let current = index_lines(current)?;
    let mut visited = HashSet::with_capacity(chords.len());
    let mut review = ArrangementReview {
        retained: Vec::new(),
        needs_review: Vec::new(),
    };
    for row in chords {
        if !visited.insert(row.line_id) {
            return Err(AnchorError::DuplicateChords);
        }
        let text = base.get(&row.line_id).ok_or(AnchorError::MissingBaseLine)?;
        let rows = if current.get(&row.line_id) == Some(text) {
            &mut review.retained
        } else {
            &mut review.needs_review
        };
        rows.push(row.clone());
    }
    Ok(review)
}

/// Compose a private reader view from a known structure, without mutating the
/// catalog song or any occurrence that already references it.
pub fn arrangement_view(
    song: &Song,
    sections: &[LyricSection],
    arrangement: &Arrangement,
) -> Result<Song, String> {
    let mut result = song.clone();
    result.key.clone_from(&arrangement.key);
    result.chords.clear();
    let mut rows: HashMap<_, _> = arrangement
        .chords
        .iter()
        .map(|row| (row.line_id, &row.placements))
        .collect();
    if rows.len() != arrangement.chords.len() || sections.len() != result.slides.len() {
        return Err("La variante no coincide con la estructura".into());
    }
    let mut visited = HashSet::new();
    for (slide, section) in result.slides.iter_mut().zip(sections) {
        if slide.id != section.id
            || slide.body
                != section
                    .lines
                    .iter()
                    .map(|line| line.text.as_str())
                    .collect::<Vec<_>>()
                    .join("\n")
        {
            return Err("La variante no coincide con la letra".into());
        }
        let mut chart = Vec::with_capacity(section.lines.len());
        for line in &section.lines {
            if !visited.insert(line.id) {
                return Err("Identificador de línea repetido".into());
            }
            let mut plain = line.text.chars();
            let mut text = String::new();
            let mut previous = 0;
            for placement in rows.remove(&line.id).into_iter().flatten() {
                if placement.offset < previous
                    || placement.offset > line.text.chars().count()
                    || placement.symbol.trim().is_empty()
                    || placement.symbol.contains(['[', ']', '\r', '\n'])
                {
                    return Err("Posición o acorde no válido".into());
                }
                text.extend(plain.by_ref().take(placement.offset - previous));
                text.push('[');
                text.push_str(&placement.symbol);
                text.push(']');
                previous = placement.offset;
            }
            text.extend(plain);
            chart.push(text);
        }
        slide.chords_body = chart.join("\n");
        if slide.chords_body == slide.body {
            slide.chords_body.clear();
        }
    }
    if !rows.is_empty() {
        return Err("La variante contiene líneas ajenas a esta revisión".into());
    }
    Ok(result)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogReader {
    pub song: Song,
    pub needs_review: Vec<LineChords>,
}

pub fn catalog_reader(
    song: &Song,
    current: &[LyricSection],
    base: &[LyricSection],
    mut music: Arrangement,
) -> Result<CatalogReader, String> {
    let lines = |sections: &[LyricSection]| {
        sections
            .iter()
            .flat_map(|section| section.lines.iter().cloned())
            .collect::<Vec<_>>()
    };
    let review = review_arrangement(&lines(base), &lines(current), &music.chords)
        .map_err(|_| "Anclajes de acordes no válidos")?;
    music.chords = review.retained;
    Ok(CatalogReader {
        song: arrangement_view(song, current, &music)?,
        needs_review: review.needs_review,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn arrangement_tracks_unchanged_lines_not_positions_or_duplicate_text() {
        let kept = Uuid::new_v4();
        let edited = Uuid::new_v4();
        let removed = Uuid::new_v4();
        let inserted = Uuid::new_v4();
        let line = |id, text: &str| LyricLine {
            id,
            text: text.into(),
        };
        let base = vec![
            line(kept, "Canto"),
            line(edited, "Verso"),
            line(removed, "Canto"),
        ];
        let next = vec![
            line(inserted, "Canto"),
            line(edited, "Verso nuevo"),
            line(kept, "Canto"),
        ];
        let chords_for = |line_id, symbol: &str| LineChords {
            line_id,
            placements: vec![ChordPlacement {
                offset: 1,
                symbol: symbol.into(),
            }],
        };
        let chords = vec![
            chords_for(removed, "D7/F#"),
            chords_for(edited, "G/B"),
            chords_for(kept, "Cmaj9/E"),
        ];
        let review = review_arrangement(&base, &next, &chords).unwrap();
        assert_eq!(review.retained, vec![chords[2].clone()]);
        assert_eq!(review.needs_review, chords[..2]);
        assert!(review_arrangement(&base, &next, &[chords[0].clone(), chords[0].clone()]).is_err());
        assert!(review_arrangement(&base, &next, &[chords_for(inserted, "D")]).is_err());
        let song =
            crate::rehearsal::parse_chordpro("{title: Original}\nÉsta es la letra", "test.cho")
                .unwrap();
        let sections = [LyricSection {
            id: song.slides[0].id,
            label: String::new(),
            lines: vec![line(kept, "Ésta es la letra")],
        }];
        let arranged = arrangement_view(
            &song,
            &sections,
            &Arrangement {
                key: "D".into(),
                chords: vec![chords[2].clone()],
            },
        )
        .unwrap();
        assert_eq!(arranged.slides[0].chords_body, "É[Cmaj9/E]sta es la letra");
        assert_eq!(arranged.slides[0].body, song.slides[0].body);
        assert!(song.slides[0].chords_body.is_empty());
    }
}
