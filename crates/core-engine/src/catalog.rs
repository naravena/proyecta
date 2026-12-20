//! Revision-relative musical anchors for the shared catalog.
use crate::EntityId;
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
    pub body: String,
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
        let chords = vec![
            LineChords {
                line_id: removed,
                body: "D7/F#".into(),
            },
            LineChords {
                line_id: edited,
                body: "G/B".into(),
            },
            LineChords {
                line_id: kept,
                body: "Cmaj9/E".into(),
            },
        ];
        let review = review_arrangement(&base, &next, &chords).unwrap();
        assert_eq!(review.retained, vec![chords[2].clone()]);
        assert_eq!(review.needs_review, chords[..2]);
        assert!(review_arrangement(&base, &next, &[chords[0].clone(), chords[0].clone()]).is_err());
        assert!(review_arrangement(
            &base,
            &next,
            &[LineChords {
                line_id: inserted,
                body: "D".into()
            }]
        )
        .is_err());
    }
}
