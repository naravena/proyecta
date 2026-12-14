//! Local Bible import. The source identifiers and text are never normalized.
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

const BOOKS: &str = "Gen Exod Lev Num Deut Josh Judg Ruth 1Sam 2Sam 1Kgs 2Kgs 1Chr 2Chr Ezra Neh Esth Job Ps Prov Eccl Song Isa Jer Lam Ezek Dan Hos Joel Amos Obad Jonah Mic Nah Hab Zeph Hag Zech Mal Matt Mark Luke John Acts Rom 1Cor 2Cor Gal Eph Phil Col 1Thess 2Thess 1Tim 2Tim Titus Phlm Heb Jas 1Pet 2Pet 1John 2John 3John Jude Rev";
const CHAPTERS: [u16; 66] = [
    50, 40, 27, 36, 34, 24, 21, 4, 31, 24, 22, 25, 29, 36, 10, 13, 10, 42, 150, 31, 12, 8, 66, 52,
    5, 48, 12, 14, 3, 9, 1, 4, 7, 3, 3, 3, 2, 14, 4, 28, 16, 24, 21, 28, 16, 16, 13, 6, 6, 4, 4, 5,
    3, 6, 4, 3, 1, 13, 5, 5, 3, 5, 1, 1, 1, 22,
];
const SPANISH: &str = "Gn Ex Lv Nm Dt Jos Jue Rt 1S 2S 1R 2R 1Cr 2Cr Esd Neh Est Job Sal Pr Ec Cnt Is Jer Lm Ez Dn Os Jl Am Abd Jon Mi Nah Hab Sof Hag Zac Mal Mt Mc Lc Jn Hch Ro 1Co 2Co Gá Ef Fil Col 1Ts 2Ts 1Ti 2Ti Tit Flm Heb Stg 1P 2P 1Jn 2Jn 3Jn Jud Ap";

#[derive(Debug, Serialize, Deserialize)]
struct Document {
    osis: Vec<Root>,
}
#[derive(Debug, Serialize, Deserialize)]
struct Root {
    #[serde(rename = "osisText")]
    texts: Vec<Translation>,
}
#[derive(Debug, Serialize, Deserialize)]
pub struct Translation {
    #[serde(rename = "osisRefWork")]
    pub work: Value,
    header: Vec<Header>,
    #[serde(rename = "div")]
    pub books: Vec<Book>,
}
#[derive(Debug, Serialize, Deserialize)]
struct Header {
    work: Vec<Metadata>,
}
#[derive(Debug, Default, Serialize, Deserialize)]
pub struct Metadata {
    #[serde(default)]
    title: Vec<Body>,
    #[serde(default)]
    language: Vec<Body>,
    #[serde(default)]
    date: Vec<Body>,
    #[serde(default)]
    source: Vec<Body>,
    #[serde(default)]
    rights: Vec<Body>,
}
#[derive(Debug, Serialize, Deserialize)]
struct Body {
    #[serde(rename = "_text")]
    text: String,
}
#[derive(Debug, Serialize, Deserialize)]
pub struct Value {
    #[serde(rename = "_value")]
    pub value: String,
}
#[derive(Debug, Serialize, Deserialize)]
pub struct Book {
    pub name: Value,
    #[serde(rename = "osisID")]
    pub id: Value,
    #[serde(rename = "chapter")]
    pub chapters: Vec<Chapter>,
}
#[derive(Debug, Serialize, Deserialize)]
pub struct Chapter {
    #[serde(rename = "cnumber")]
    pub number: u16,
    #[serde(rename = "verse")]
    pub verses: Vec<Verse>,
}
#[derive(Debug, Serialize, Deserialize)]
pub struct Verse {
    #[serde(rename = "osisID")]
    pub id: Value,
    #[serde(rename = "vnumber")]
    pub number: u16,
    #[serde(rename = "_text")]
    pub text: String,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Integrity {
    pub books: usize,
    pub chapters: usize,
    pub verses: usize,
    pub missing_chapters: Vec<String>,
    pub verse_gaps: Vec<String>,
}

impl Translation {
    pub fn metadata(&self) -> (&str, &str, &str, &str, &str) {
        let m = &self.header[0].work[0];
        let title = first(&m.title);
        (
            if title.trim().is_empty() {
                &self.work.value
            } else {
                title
            },
            first(&m.language),
            first(&m.date),
            first(&m.source),
            first(&m.rights),
        )
    }
}

fn first(values: &[Body]) -> &str {
    values.first().map_or("", |v| v.text.as_str())
}

pub fn parse(bytes: &[u8]) -> Result<(Translation, Integrity), String> {
    let doc: Document = serde_json::from_slice(
        bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(bytes),
    )
    .map_err(|e| {
        format!(
            "OSIS JSON inválido (línea {}, columna {})",
            e.line(),
            e.column()
        )
    })?;
    let [root]: [Root; 1] = doc
        .osis
        .try_into()
        .map_err(|_| "Se esperaba un elemento osis")?;
    let [translation]: [Translation; 1] = root
        .texts
        .try_into()
        .map_err(|_| "Se esperaba una traducción por archivo")?;
    if translation.work.value.trim().is_empty()
        || translation.header.len() != 1
        || translation.header[0].work.len() != 1
        || translation.books.is_empty()
    {
        return Err("OSIS requiere identificación, metadatos y libros".into());
    }
    let mut report = Integrity::default();
    let mut books = BTreeSet::new();
    for book in &translation.books {
        let id = book.id.value.as_str();
        if id.is_empty()
            || book.name.value.trim().is_empty()
            || book.chapters.is_empty()
            || !books.insert(id)
        {
            return Err(format!("Libro inválido o duplicado: {id}"));
        }
        let mut chapters = BTreeSet::new();
        for chapter in &book.chapters {
            if chapter.number == 0 || !chapters.insert(chapter.number) || chapter.verses.is_empty()
            {
                return Err(format!(
                    "Capítulo inválido o duplicado: {id}.{}",
                    chapter.number
                ));
            }
            let mut numbers = BTreeSet::new();
            for verse in &chapter.verses {
                if verse.number == 0
                    || !numbers.insert(verse.number)
                    || verse.text.trim().is_empty()
                    || verse.id.value != format!("{id}.{}.{}", chapter.number, verse.number)
                {
                    return Err(format!(
                        "Versículo inválido o duplicado en {id}.{}",
                        chapter.number
                    ));
                }
            }
            if numbers.len() != usize::from(*numbers.last().unwrap_or(&0)) {
                report.verse_gaps.push(format!("{id}.{}", chapter.number));
            }
            report.verses += chapter.verses.len();
        }
        let maximum = BOOKS
            .split_ascii_whitespace()
            .position(|code| code == id)
            .map_or(0, |index| CHAPTERS[index])
            .max(*chapters.last().unwrap_or(&0));
        report.missing_chapters.extend(
            (1..=maximum)
                .filter(|n| !chapters.contains(n))
                .map(|n| format!("{id}.{n}")),
        );
        report.chapters += book.chapters.len();
    }
    for (id, count) in BOOKS.split_ascii_whitespace().zip(CHAPTERS) {
        if !books.contains(id) {
            report
                .missing_chapters
                .extend((1..=count).map(|n| format!("{id}.{n}")));
        }
    }
    report.books = books.len();
    Ok((translation, report))
}

pub fn normalized(text: &str) -> String {
    text.to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .map(|c| match c {
            'á' => 'a',
            'é' => 'e',
            'í' => 'i',
            'ó' => 'o',
            'ú' | 'ü' => 'u',
            _ => c,
        })
        .collect()
}

pub fn book_matches(query: &str, id: &str, name: &str) -> bool {
    let query = normalized(query);
    !query.is_empty()
        && (query == normalized(id)
            || query == normalized(name)
            || BOOKS
                .split_ascii_whitespace()
                .zip(SPANISH.split_ascii_whitespace())
                .any(|(code, alias)| code == id && normalized(alias) == query))
}

pub struct Reference<'a> {
    pub book: &'a str,
    pub chapter: u16,
    pub verses: Option<(u16, u16)>,
}

pub fn reference(text: &str) -> Option<Reference<'_>> {
    let split = text.trim().rfind(char::is_whitespace)?;
    let (book, numbers) = text.trim().split_at(split);
    let (chapter, verses) = numbers
        .trim()
        .split_once(':')
        .unwrap_or((numbers.trim(), ""));
    let chapter = chapter.parse().ok().filter(|n| *n > 0)?;
    let verses = if verses.is_empty() {
        None
    } else {
        let (first, last) = verses.split_once('-').unwrap_or((verses, verses));
        let first = first.parse().ok().filter(|n| *n > 0)?;
        let last = last.parse().ok().filter(|n| *n >= first)?;
        Some((first, last))
    };
    Some(Reference {
        book: book.trim(),
        chapter,
        verses,
    })
}

/// Split `"Book C:V · Translation"` into reference and optional translation without mutating text.
pub fn split_reference_translation(label: &str) -> (&str, Option<&str>) {
    let trimmed = label.trim();
    if let Some((reference, translation)) = trimmed.split_once(" · ") {
        let reference = reference.trim();
        let translation = translation.trim();
        if !reference.is_empty() && !translation.is_empty() {
            return (reference, Some(translation));
        }
    }
    (trimmed, None)
}

/// Remove only an exact legacy `\n\n{reference}` footer from saved Bible slides without trimming genuine verse content.
pub fn clean_legacy_body<'a>(body: &'a str, label: &str, entry_title: &str) -> &'a str {
    for candidate in [label.trim(), entry_title.trim()] {
        if candidate.is_empty() {
            continue;
        }
        if let Some(prefix) = body.strip_suffix(candidate) {
            if let Some(clean) = prefix.strip_suffix("\n\n") {
                return clean;
            }
        }
    }
    body
}

/// Keep every character while bounding a slide. A long word can span slides.
pub fn verse_slides(reference: &str, mut text: &str) -> Vec<crate::Slide> {
    let mut slides = Vec::new();
    while !text.is_empty() {
        let end = text.char_indices().nth(220).map_or(text.len(), |(end, _)| {
            text[..end]
                .char_indices()
                .rev()
                .find(|(i, c)| *i >= end / 2 && c.is_whitespace())
                .map_or(end, |(i, c)| i + c.len_utf8())
        });
        let (part, rest) = text.split_at(end);
        let mut slide = crate::Slide::text(part);
        slide.label = reference.into();
        slides.push(slide);
        text = rest;
    }
    slides
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spontaneous_bible_live_preserves_preview_and_black_and_bounds_fragments() {
        let mut state = crate::AppSnapshot::default();
        let preview = state
            .add_bible_slides("Prepared".into(), verse_slides("Prepared", "Later"))
            .unwrap();
        state.set_blank_mode(true);
        let text = "Árbol ".repeat(150);
        let parts = verse_slides("Juan 3:1", &text);
        state
            .project_bible("Juan 3:1".into(), parts.clone())
            .unwrap();
        assert_eq!(state.service.len(), 1);
        assert_eq!(state.preview.as_ref().unwrap().entry_id, preview);
        assert_eq!(state.live_entry().unwrap().slides, parts);
        for _ in 0..parts.len() {
            state.step_live(1);
        }
        assert_eq!(state.live.as_ref().unwrap().slide_index, parts.len() - 1);
        assert_eq!(state.blank_mode, crate::BlankMode::Black);
        state.go_live().unwrap();
        assert!(state.bible_live.is_none());
        assert_eq!(state.live_entry().unwrap().id, preview);
    }

    #[test]
    fn bible_projection_splits_without_truncating_or_replacing_live() {
        let text = "Árbol. ".repeat(120);
        let reference = "Juan 3:1 · Ficticia";
        let slides = verse_slides(reference, &text);
        assert!(slides.len() > 1);
        assert!(slides
            .iter()
            .all(|slide| slide.label == reference && !slide.body.contains(reference)));
        let reconstructed: String = slides.iter().map(|slide| slide.body.as_str()).collect();
        assert_eq!(reconstructed, text);
        assert_eq!(
            split_reference_translation(reference),
            ("Juan 3:1", Some("Ficticia"))
        );
        assert_eq!(
            clean_legacy_body(
                "Texto guardado\n\nJuan 3:1 · Ficticia",
                reference,
                reference
            ),
            "Texto guardado"
        );
        assert_eq!(
            clean_legacy_body("Texto legítimo Juan 3:1 · Ficticia", reference, reference),
            "Texto legítimo Juan 3:1 · Ficticia"
        );
        let mut state = crate::AppSnapshot::default();
        let first = state.add_bible_slides(reference.into(), slides).unwrap();
        state.go_live().unwrap();
        let live = state.live.as_ref().map(|c| (c.entry_id, c.slide_index));
        let second = state
            .add_bible_slides(
                "Otra referencia".into(),
                verse_slides("Otra referencia", "Texto"),
            )
            .unwrap();
        assert_eq!(
            state.live.as_ref().map(|c| (c.entry_id, c.slide_index)),
            live
        );
        assert_eq!(state.live.as_ref().unwrap().entry_id, first);
        assert_eq!(state.preview.as_ref().unwrap().entry_id, second);
        state.step_live(1);
        assert_eq!(state.live.as_ref().unwrap().slide_index, 1);
    }
}
