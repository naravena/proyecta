use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use lumenstage_core::bible::{self, Integrity, Translation};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{path::Path, time::Duration};

const SCHEMA: &str = "
CREATE TABLE translations(id TEXT PRIMARY KEY, work TEXT NOT NULL, title TEXT NOT NULL,
 language TEXT NOT NULL, version TEXT NOT NULL, source TEXT NOT NULL, rights TEXT NOT NULL,
 integrity TEXT NOT NULL);
CREATE TABLE books(translation TEXT REFERENCES translations(id) ON DELETE CASCADE,
 id TEXT NOT NULL, name TEXT NOT NULL, position INTEGER NOT NULL,
 PRIMARY KEY(translation,id));
CREATE TABLE verses(translation TEXT NOT NULL, book TEXT NOT NULL, chapter INTEGER NOT NULL,
 number INTEGER NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL,
 FOREIGN KEY(translation,book) REFERENCES books(translation,id) ON DELETE CASCADE,
 UNIQUE(translation,id), UNIQUE(translation,book,chapter,number));
CREATE VIRTUAL TABLE verse_search USING fts5(body, content='verses', content_rowid='rowid',
 tokenize='unicode61 remove_diacritics 2');
CREATE TRIGGER verses_insert AFTER INSERT ON verses BEGIN
 INSERT INTO verse_search(rowid,body) VALUES(new.rowid,new.body); END;
CREATE TRIGGER verses_delete AFTER DELETE ON verses BEGIN
 INSERT INTO verse_search(verse_search,rowid,body) VALUES('delete',old.rowid,old.body); END;
CREATE TABLE history(translation TEXT REFERENCES translations(id) ON DELETE CASCADE,
 label TEXT NOT NULL, verses TEXT NOT NULL, PRIMARY KEY(translation,verses));
PRAGMA user_version=1;";

pub struct BibleStore(Connection);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Edition {
    pub id: String,
    pub work: String,
    pub title: String,
    pub language: String,
    pub version: String,
    pub source: String,
    pub rights: String,
    pub integrity: Integrity,
}

#[derive(Debug, Serialize)]
pub struct Book {
    id: String,
    name: String,
    chapters: Vec<u16>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Verse {
    pub id: String,
    pub book: String,
    pub book_id: String,
    pub chapter: u16,
    pub number: u16,
    pub text: String,
}

#[derive(Debug, Serialize)]
pub struct History {
    translation: String,
    label: String,
    verses: Vec<String>,
}

fn error(e: impl std::fmt::Display) -> String {
    format!("Biblioteca bíblica local: {e}")
}

fn verse(row: &Row<'_>) -> rusqlite::Result<Verse> {
    Ok(Verse {
        id: row.get(0)?,
        book: row.get(1)?,
        chapter: row.get(2)?,
        number: row.get(3)?,
        text: row.get(4)?,
        book_id: row.get(5)?,
    })
}

impl BibleStore {
    pub fn open(path: &Path) -> Result<Self, String> {
        let mut db = Connection::open(path).map_err(error)?;
        db.busy_timeout(Duration::from_secs(3)).map_err(error)?;
        db.pragma_update(None, "foreign_keys", true)
            .map_err(error)?;
        let version: u16 = db
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .map_err(error)?;
        match version {
            0 => {
                let tx = db
                    .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
                    .map_err(error)?;
                let version: u16 = tx
                    .pragma_query_value(None, "user_version", |r| r.get(0))
                    .map_err(error)?;
                match version {
                    0 => tx.execute_batch(SCHEMA).map_err(error)?,
                    1 => {}
                    _ => return Err("Base bíblica de una versión posterior".into()),
                }
                tx.commit().map_err(error)?;
            }
            1 => {}
            _ => return Err("Base bíblica de una versión posterior".into()),
        }
        Ok(Self(db))
    }

    pub fn import(&mut self, bytes: &[u8]) -> Result<String, String> {
        let (translation, report) = bible::parse(bytes)?;
        let id = URL_SAFE_NO_PAD.encode(Sha256::digest(
            serde_json::to_vec(&translation).map_err(error)?,
        ));
        self.insert(&id, &translation, &report)?;
        Ok(id)
    }

    fn insert(&mut self, id: &str, data: &Translation, report: &Integrity) -> Result<(), String> {
        let (title, language, version, source, rights) = data.metadata();
        let tx = self.0.transaction().map_err(error)?;
        let added = tx
            .execute(
                "INSERT INTO translations VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
                params![
                    id,
                    data.work.value,
                    title,
                    language,
                    version,
                    source,
                    rights,
                    serde_json::to_string(report).map_err(error)?
                ],
            )
            .map_err(error)?;
        if added != 0 {
            let mut add_book = tx
                .prepare("INSERT INTO books VALUES(?,?,?,?)")
                .map_err(error)?;
            let mut add_verse = tx
                .prepare("INSERT INTO verses VALUES(?,?,?,?,?,?)")
                .map_err(error)?;
            for (position, book) in data.books.iter().enumerate() {
                add_book
                    .execute(params![id, book.id.value, book.name.value, position])
                    .map_err(error)?;
                for chapter in &book.chapters {
                    for verse in &chapter.verses {
                        add_verse
                            .execute(params![
                                id,
                                book.id.value,
                                chapter.number,
                                verse.number,
                                verse.id.value,
                                verse.text
                            ])
                            .map_err(error)?;
                    }
                }
            }
        }
        tx.commit().map_err(error)
    }

    pub fn editions(&self) -> Result<Vec<Edition>, String> {
        let mut stmt = self
            .0
            .prepare("SELECT * FROM translations ORDER BY title,id")
            .map_err(error)?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                    r.get::<_, String>(7)?,
                ))
            })
            .map_err(error)?;
        rows.map(|row| {
            let (id, work, title, language, version, source, rights, report) =
                row.map_err(error)?;
            Ok(Edition {
                id,
                work,
                title,
                language,
                version,
                source,
                rights,
                integrity: serde_json::from_str(&report).map_err(error)?,
            })
        })
        .collect()
    }

    pub fn delete(&self, id: &str) -> Result<(), String> {
        self.0
            .execute("DELETE FROM translations WHERE id=?", [id])
            .map_err(error)?;
        Ok(())
    }

    pub fn books(&self, id: &str) -> Result<Vec<Book>, String> {
        let mut stmt = self.0.prepare(
            "SELECT b.id,b.name,v.chapter FROM books b JOIN verses v ON v.translation=b.translation AND v.book=b.id
             WHERE b.translation=? GROUP BY b.id,v.chapter ORDER BY b.position,v.chapter"
        ).map_err(error)?;
        let rows = stmt
            .query_map([id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, u16>(2)?,
                ))
            })
            .map_err(error)?;
        let mut result: Vec<Book> = Vec::new();
        for row in rows {
            let (id, name, chapter) = row.map_err(error)?;
            if let Some(last) = result.last_mut().filter(|last| last.id == id) {
                last.chapters.push(chapter);
            } else {
                result.push(Book {
                    id,
                    name,
                    chapters: vec![chapter],
                });
            }
        }
        Ok(result)
    }

    pub fn chapter(
        &self,
        id: &str,
        book: &str,
        chapter: u16,
        range: Option<(u16, u16)>,
    ) -> Result<Vec<Verse>, String> {
        let (first, last) = range.unwrap_or((1, u16::MAX));
        let mut stmt = self.0.prepare(
            "SELECT v.id,b.name,v.chapter,v.number,v.body,v.book FROM verses v JOIN books b ON b.translation=v.translation AND b.id=v.book
             WHERE v.translation=? AND v.book=? AND v.chapter=? AND v.number BETWEEN ? AND ? ORDER BY v.number"
        ).map_err(error)?;
        let rows = stmt
            .query_map(params![id, book, chapter, first, last], verse)
            .map_err(error)?;
        let result = rows.collect::<Result<Vec<_>, _>>().map_err(error)?;
        if range.is_some() && result.len() != usize::from(last - first) + 1 {
            return Err("La traducción no contiene todos los versículos del rango".into());
        }
        Ok(result)
    }

    pub fn search(&self, id: &str, text: &str) -> Result<Vec<Verse>, String> {
        if text.chars().count() > 200 {
            return Err("Búsqueda demasiado larga".into());
        }
        if let Some(reference) = bible::reference(text) {
            let books = self.books(id)?;
            let book = books
                .iter()
                .find(|book| bible::book_matches(reference.book, &book.id, &book.name))
                .ok_or("Libro no disponible en esta traducción")?;
            if !book.chapters.contains(&reference.chapter) {
                return Err("Capítulo ausente en esta traducción".into());
            }
            return self.chapter(id, &book.id, reference.chapter, reference.verses);
        }
        let query = text
            .split(|c: char| !c.is_alphanumeric())
            .filter(|word| !word.is_empty())
            .map(|word| format!("\"{word}\""))
            .collect::<Vec<_>>()
            .join(" AND ");
        if query.is_empty() {
            return Ok(Vec::new());
        }
        let mut stmt=self.0.prepare(
            "SELECT v.id,b.name,v.chapter,v.number,v.body,v.book FROM verse_search
             JOIN verses v ON v.rowid=verse_search.rowid JOIN books b ON b.translation=v.translation AND b.id=v.book
             WHERE verse_search MATCH ? AND v.translation=? ORDER BY rank,b.position,v.chapter,v.number LIMIT 100"
        ).map_err(error)?;
        let rows = stmt.query_map(params![query, id], verse).map_err(error)?;
        rows.collect::<Result<_, _>>().map_err(error)
    }

    pub fn selection(
        &self,
        translation: &str,
        ids: &[String],
    ) -> Result<(String, Vec<Verse>), String> {
        if ids.is_empty() || ids.len() > 200 {
            return Err("Selecciona entre 1 y 200 versículos".into());
        }
        let work: String = self
            .0
            .query_row(
                "SELECT work FROM translations WHERE id=?",
                [translation],
                |r| r.get(0),
            )
            .map_err(error)?;
        let mut stmt=self.0.prepare(
            "SELECT v.id,b.name,v.chapter,v.number,v.body,v.book FROM verses v JOIN books b ON b.translation=v.translation AND b.id=v.book
             WHERE v.translation=? AND v.id=?"
        ).map_err(error)?;
        let mut result = Vec::new();
        let mut seen = std::collections::BTreeSet::new();
        for id in ids {
            if !seen.insert(id) {
                continue;
            }
            let current = stmt
                .query_row(params![translation, id], verse)
                .optional()
                .map_err(error)?
                .ok_or("Un versículo ya no está disponible")?;
            result.push(current);
        }
        Ok((work, result))
    }

    pub fn neighbor(
        &self,
        translation: &str,
        id: &str,
        forward: bool,
    ) -> Result<Option<Verse>, String> {
        let (comparison, order) = if forward { (">", "ASC") } else { ("<", "DESC") };
        self.0.query_row(
            &format!("SELECT v.id,b.name,v.chapter,v.number,v.body,v.book
                FROM verses current JOIN books origin ON origin.translation=current.translation AND origin.id=current.book
                JOIN verses v ON v.translation=current.translation
                JOIN books b ON b.translation=v.translation AND b.id=v.book
                WHERE current.translation=? AND current.id=?
                AND (b.position,v.chapter,v.number) {comparison} (origin.position,current.chapter,current.number)
                ORDER BY b.position {order}, v.chapter {order}, v.number {order} LIMIT 1"),
            params![translation, id], verse
        ).optional().map_err(error)
    }

    pub fn compare(&self, translation: &str, ids: &[String]) -> Result<Vec<Verse>, String> {
        if ids.len() > 200 {
            return Err("Selecciona hasta 200 versículos".into());
        }
        let mut stmt=self.0.prepare(
            "SELECT v.id,b.name,v.chapter,v.number,v.body,v.book FROM verses v JOIN books b ON b.translation=v.translation AND b.id=v.book
             WHERE v.translation=? AND v.id=?"
        ).map_err(error)?;
        let mut result = Vec::new();
        for id in ids {
            if let Some(item) = stmt
                .query_row(params![translation, id], verse)
                .optional()
                .map_err(error)?
            {
                result.push(item);
            }
        }
        Ok(result)
    }

    pub fn remember(&self, translation: &str, label: &str, ids: &[String]) -> Result<(), String> {
        let tx = self.0.unchecked_transaction().map_err(error)?;
        let ids = serde_json::to_string(ids).map_err(error)?;
        tx.execute(
            "INSERT OR REPLACE INTO history VALUES(?,?,?)",
            params![translation, label, ids],
        )
        .map_err(error)?;
        tx.execute("DELETE FROM history WHERE rowid NOT IN (SELECT rowid FROM history ORDER BY rowid DESC LIMIT 20)",[]).map_err(error)?;
        tx.commit().map_err(error)
    }

    pub fn history(&self) -> Result<Vec<History>, String> {
        let mut stmt = self
            .0
            .prepare("SELECT translation,label,verses FROM history ORDER BY rowid DESC")
            .map_err(error)?;
        let rows = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get::<_, String>(2)?)))
            .map_err(error)?;
        rows.map(|row| {
            let (translation, label, ids) = row.map_err(error)?;
            Ok(History {
                translation,
                label,
                verses: serde_json::from_str(&ids).map_err(error)?,
            })
        })
        .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture(text: &str) -> Vec<u8> {
        serde_json::to_vec(&serde_json::json!({"osis":[{"osisText":[{
            "osisRefWork":{"_value":"Ficticia"},
            "header":[{"work":[{"title":[{"_text":"Traducción ficticia"}],"language":[{"_text":"es"}]}]}],
            "div":[{"name":{"_value":"Juan"},"osisID":{"_value":"John"},"chapter":[{"cnumber":3,
                "verse":[
                    {"osisID":{"_value":"John.3.1"},"vnumber":1,"_text":text},
                    {"osisID":{"_value":"John.3.2"},"vnumber":2,"_text":"Segundo texto"}
                ]
            }]}]
        }]}]})).unwrap()
    }

    #[test]
    fn bible_import_and_search_survive_reopen() {
        let file =
            std::env::temp_dir().join(format!("proyecta-bible-{}.sqlite3", uuid::Uuid::new_v4()));
        let literal = "  Árbol y canción.\n  Otra línea.  ";
        let bytes = fixture(literal);
        let (id, second) = {
            let mut store = BibleStore::open(&file).unwrap();
            let id = store.import(&bytes).unwrap();
            assert_eq!(store.import(&bytes).unwrap(), id);
            let pretty = serde_json::to_vec_pretty(
                &serde_json::from_slice::<serde_json::Value>(&bytes).unwrap(),
            )
            .unwrap();
            assert_eq!(store.import(&pretty).unwrap(), id);
            assert_eq!(store.editions().unwrap().len(), 1);
            let second = store
                .import(&fixture("Árbol en la otra traducción."))
                .unwrap();
            store
                .remember(&id, "Juan 3:1", &["John.3.1".into()])
                .unwrap();
            (id, second)
        };
        let store = BibleStore::open(&file).unwrap();
        let editions = store.editions().unwrap();
        assert_eq!(editions.len(), 2);
        assert_eq!(editions[0].integrity.verses, 2);
        assert!(!editions[0].integrity.missing_chapters.is_empty());
        assert_eq!(store.search(&id, "ARBOL cancion").unwrap()[0].text, literal);
        assert_eq!(store.search(&id, "Jn 3:1-2").unwrap().len(), 2);
        assert!(store.search(&id, "Juan 3:2-3").is_err());
        assert_eq!(
            store
                .compare(&second, &["John.3.1".into(), "John.3.3".into()])
                .unwrap()
                .len(),
            1
        );
        assert_eq!(store.history().unwrap().len(), 1);
        store.delete(&id).unwrap();
        assert!(store.search(&id, "arbol").unwrap().is_empty());
        assert!(store.history().unwrap().is_empty());
        assert_eq!(store.search(&second, "arbol").unwrap().len(), 1);
        drop(store);
        std::fs::remove_file(file).unwrap();
    }

    #[test]
    fn bible_order_crosses_gaps_chapters_and_books_without_renumbering() {
        let mut store = BibleStore::open(Path::new(":memory:")).unwrap();
        let mut json: serde_json::Value = serde_json::from_slice(&fixture("Primero")).unwrap();
        let books = json["osis"][0]["osisText"][0]["div"]
            .as_array_mut()
            .unwrap();
        books[0]["chapter"][0]["verse"][1] = serde_json::json!({
            "osisID":{"_value":"John.3.8"}, "vnumber":8,"_text":"Hueco dentro del capítulo"
        });
        books[0]["chapter"].as_array_mut().unwrap().push(serde_json::json!({
            "cnumber":5,"verse":[{"osisID":{"_value":"John.5.4"},"vnumber":4,"_text":"Otro capítulo"}]
        }));
        books.push(serde_json::json!({"name":{"_value":"Hechos"},"osisID":{"_value":"Acts"},
            "chapter":[{"cnumber":2,"verse":[{"osisID":{"_value":"Acts.2.9"},"vnumber":9,"_text":"Otro libro"}]}]
        }));
        let id = store.import(&serde_json::to_vec(&json).unwrap()).unwrap();
        let order = ["John.3.1", "John.3.8", "John.5.4", "Acts.2.9"];
        for pair in order.windows(2) {
            assert_eq!(
                store.neighbor(&id, pair[0], true).unwrap().unwrap().id,
                pair[1]
            );
            assert_eq!(
                store.neighbor(&id, pair[1], false).unwrap().unwrap().id,
                pair[0]
            );
        }
        assert!(store.neighbor(&id, order[0], false).unwrap().is_none());
        assert!(store.neighbor(&id, order[3], true).unwrap().is_none());
        assert!(store.neighbor(&id, "John.3.2", true).unwrap().is_none());
    }

    #[test]
    fn bible_bad_input_does_not_change_storage() {
        let mut store = BibleStore::open(Path::new(":memory:")).unwrap();
        let previous = store.import(&fixture("Edición previa")).unwrap();
        assert!(store.import(b"{\"osis\": [").is_err());
        let mut json: serde_json::Value = serde_json::from_slice(&fixture("Texto")).unwrap();
        let verses = json["osis"][0]["osisText"][0]["div"][0]["chapter"][0]["verse"]
            .as_array_mut()
            .unwrap();
        verses.push(verses[0].clone());
        assert!(store.import(&serde_json::to_vec(&json).unwrap()).is_err());
        json["osis"][0]["osisText"][0]["div"][0]["chapter"][0]["verse"] = serde_json::json!([]);
        assert!(store.import(&serde_json::to_vec(&json).unwrap()).is_err());
        assert_eq!(store.editions().unwrap().len(), 1);
        assert_eq!(
            store.search(&previous, "Juan 3:1").unwrap()[0].text,
            "Edición previa"
        );
    }

    #[test]
    fn bible_interrupted_import_rolls_back_edition_and_search_index() {
        let mut store = BibleStore::open(Path::new(":memory:")).unwrap();
        let previous = store.import(&fixture("Edición previa")).unwrap();
        store
            .0
            .execute_batch(
                "CREATE TEMP TRIGGER fail_second_verse BEFORE INSERT ON verses
             WHEN NEW.number = 2 BEGIN SELECT RAISE(ABORT, 'interrupción sintética'); END;",
            )
            .unwrap();

        let incoming = fixture("Nueva edición");
        assert!(store
            .import(&incoming)
            .unwrap_err()
            .contains("interrupción sintética"));
        assert_eq!(store.editions().unwrap().len(), 1);
        assert_eq!(
            store.search(&previous, "Juan 3:1").unwrap()[0].text,
            "Edición previa"
        );
        let rows: (usize, usize, usize) = store
            .0
            .query_row(
                "SELECT (SELECT count(*) FROM books), (SELECT count(*) FROM verses),
                    (SELECT count(*) FROM verse_search WHERE verse_search MATCH 'nueva')",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(rows, (1, 2, 0));

        store
            .0
            .execute_batch("DROP TRIGGER fail_second_verse")
            .unwrap();
        let id = store.import(&incoming).unwrap();
        assert_ne!(id, previous);
        assert_eq!(store.import(&incoming).unwrap(), id);
        assert_eq!(store.search(&id, "nueva edición").unwrap().len(), 1);
    }

    #[test]
    #[ignore = "Requires a user-provided local OSIS file; never run in CI"]
    fn bible_audit_owner_ntv() {
        let bytes = std::fs::read(std::env::var_os("PROYECTA_NTV_PATH").unwrap()).unwrap();
        let mut store = BibleStore::open(Path::new(":memory:")).unwrap();
        let id = store.import(&bytes).unwrap();
        assert_eq!(store.import(&bytes).unwrap(), id);
        let report = &store.editions().unwrap()[0].integrity;
        assert_eq!(
            (report.books, report.chapters, report.verses),
            (66, 1040, 28760)
        );
        assert_eq!(report.missing_chapters.len(), 149);
        assert!(report.missing_chapters.contains(&"Ps.150".into()));
        assert_eq!(store.search(&id, "Sal 1").unwrap().len(), 176);
        assert!(store.search(&id, "Sal 2").is_err());
    }
}
