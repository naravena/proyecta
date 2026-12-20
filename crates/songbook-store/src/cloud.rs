//! Sync metadata is kept beside the existing cancionero, never in song exports.
use super::SongbookStore;
use lumenstage_core::{rehearsal::RehearsalLibrary, Song};
use proyecta_turso_sync::{equivalent, matching_remote, CloudConfig, CloudSong, SongOperation};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::{
    collections::{HashMap, HashSet},
    time::{SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;

pub(super) const SCHEMA:&str="
CREATE TABLE IF NOT EXISTS cloud_binding(id INTEGER PRIMARY KEY CHECK(id=1),url TEXT NOT NULL,workspace_id TEXT NOT NULL,device_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS cloud_config(id INTEGER PRIMARY KEY CHECK(id=1),token TEXT NOT NULL,write_enabled INTEGER NOT NULL,last_sync INTEGER);
CREATE TABLE IF NOT EXISTS cloud_songs(id TEXT PRIMARY KEY NOT NULL,server_version INTEGER NOT NULL DEFAULT 0,base_json TEXT,dirty INTEGER NOT NULL DEFAULT 0,operation_id TEXT,conflict_json TEXT);
";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudStatus {
    pub configured: bool,
    pub url: String,
    pub workspace_id: String,
    pub write_enabled: bool,
    pub pending: usize,
    pub conflicts: Vec<ConflictSummary>,
    pub last_sync: Option<i64>,
    pub versions: HashMap<String, i64>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictSummary {
    pub id: Uuid,
    pub title: String,
    pub remote_deleted: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LegacyRecoveryEntry {
    pub id: String,
    pub server_version: i64,
    pub operation_id: Option<String>,
    pub pending: bool,
    pub base: Option<String>,
    pub local: Option<String>,
    pub conflict: Option<String>,
}

impl SongbookStore {
    /// Archive pending direct-transport work before local edits can replace it.
    /// Do not delete the old tables, alter credentials, or enqueue HTTPS work.
    pub fn retire_direct_transport(&mut self) -> Result<(), String> {
        let tx = self.connection.transaction().map_err(error)?;
        tx.execute_batch(
            "CREATE TABLE IF NOT EXISTS legacy_cloud_recovery (
               id TEXT PRIMARY KEY, server_version INTEGER NOT NULL, operation_id TEXT,
               pending INTEGER NOT NULL, base_json TEXT, local_json TEXT, conflict_json TEXT
             );
             CREATE TABLE IF NOT EXISTS legacy_cloud_retired (id INTEGER PRIMARY KEY CHECK(id=1));",
        )
        .map_err(error)?;
        if tx
            .execute("INSERT OR IGNORE INTO legacy_cloud_retired VALUES (1)", [])
            .map_err(error)?
            == 1
        {
            tx.execute(
                "INSERT INTO legacy_cloud_recovery
                 SELECT c.id,c.server_version,c.operation_id,c.dirty,c.base_json,
                   (SELECT j.value FROM rehearsal_state s,json_each(s.document,'$.songs') j
                    WHERE json_extract(j.value,'$.id')=c.id),
                   c.conflict_json FROM cloud_songs c WHERE c.dirty<>0 OR c.conflict_json IS NOT NULL",
                [],
            )
            .map_err(error)?;
        }
        tx.commit().map_err(error)
    }

    pub fn legacy_recovery(&self) -> Result<Vec<LegacyRecoveryEntry>, String> {
        let mut query = self
            .connection
            .prepare(
                "SELECT id,server_version,operation_id,pending,base_json,local_json,conflict_json
             FROM legacy_cloud_recovery ORDER BY id",
            )
            .map_err(error)?;
        let entries = query
            .query_map([], |r| {
                Ok(LegacyRecoveryEntry {
                    id: r.get(0)?,
                    server_version: r.get(1)?,
                    operation_id: r.get(2)?,
                    pending: r.get(3)?,
                    base: r.get(4)?,
                    local: r.get(5)?,
                    conflict: r.get(6)?,
                })
            })
            .map_err(error)?;
        entries.collect::<Result<Vec<_>, _>>().map_err(error)
    }
}
#[derive(Clone)]
struct Meta {
    version: i64,
    base: Option<Song>,
    dirty: bool,
    operation: Option<String>,
    conflict: Option<CloudSong>,
}
fn error(e: rusqlite::Error) -> String {
    format!("No se pudieron guardar los datos de sincronización: {e}")
}
fn encode<T: serde::Serialize>(v: &T) -> Result<String, String> {
    serde_json::to_string(v).map_err(|_| "Datos de sincronización no válidos".into())
}
fn metadata(conn: &Connection) -> Result<HashMap<Uuid, Meta>, String> {
    let mut statement = conn
        .prepare(
            "SELECT id,server_version,base_json,dirty,operation_id,conflict_json FROM cloud_songs",
        )
        .map_err(error)?;
    let rows = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, bool>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, Option<String>>(5)?,
            ))
        })
        .map_err(error)?;
    let mut result = HashMap::new();
    for row in rows {
        let (id, version, base, dirty, operation, conflict) = row.map_err(error)?;
        result.insert(
            id.parse()
                .map_err(|_| "Identificador de sincronización no válido")?,
            Meta {
                version,
                base: base
                    .map(|s| serde_json::from_str(&s))
                    .transpose()
                    .map_err(|_| "Copia de sincronización dañada")?,
                dirty,
                operation,
                conflict: conflict
                    .map(|s| serde_json::from_str(&s))
                    .transpose()
                    .map_err(|_| "Conflicto guardado no válido")?,
            },
        );
    }
    Ok(result)
}
fn library(conn: &Connection) -> Result<RehearsalLibrary, String> {
    let value: Option<String> = conn
        .query_row("SELECT document FROM rehearsal_state WHERE id=1", [], |r| {
            r.get(0)
        })
        .optional()
        .map_err(error)?;
    value
        .map(|s| serde_json::from_str(&s).map_err(|_| "Cancionero guardado no válido".into()))
        .unwrap_or(Ok(RehearsalLibrary::default()))
}
fn save_library(conn: &Connection, data: &RehearsalLibrary) -> Result<(), String> {
    conn.execute("INSERT INTO rehearsal_state(id,document) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET document=excluded.document",[encode(data)?]).map_err(error)?;
    Ok(())
}
fn apply_song(data: &mut RehearsalLibrary, id: Uuid, song: Option<Song>) {
    if let Some(song) = song {
        if let Some(item) = data.songs.iter_mut().find(|s| s.id == id) {
            *item = song;
        } else {
            data.songs.push(song);
        }
    } else {
        data.songs.retain(|s| s.id != id);
        for setlist in &mut data.setlists {
            setlist.entries.retain(|e| e.song_id != id);
        }
    }
}
fn clean(conn: &Connection, record: &CloudSong) -> Result<(), String> {
    let base = if record.deleted {
        None
    } else {
        record.song.as_ref().map(encode).transpose()?
    };
    conn.execute("INSERT INTO cloud_songs(id,server_version,base_json,dirty) VALUES(?,?,?,0) ON CONFLICT(id) DO UPDATE SET server_version=excluded.server_version,base_json=excluded.base_json,dirty=0,operation_id=NULL,conflict_json=NULL",params![record.id.to_string(),record.version,base]).map_err(error)?;
    Ok(())
}

pub(super) fn guard_version(conn: &Connection, id: Uuid, expected: i64) -> Result<(), String> {
    if let Some(record) = metadata(conn)?.get(&id) {
        if record.version != expected {
            let remote = CloudSong {
                id,
                version: record.version,
                revision: 0,
                deleted: record.base.is_none(),
                song: record.base.clone(),
            };
            conn.execute(
                "UPDATE cloud_songs SET conflict_json=? WHERE id=?",
                params![encode(&remote)?, id.to_string()],
            )
            .map_err(error)?;
        }
    }
    Ok(())
}

pub(super) fn track_edits(
    conn: &Connection,
    before: &RehearsalLibrary,
    after: &RehearsalLibrary,
) -> Result<(), String> {
    let configured: i64 = conn
        .query_row(
            "SELECT count(*) FROM cloud_binding
             WHERE NOT EXISTS (SELECT 1 FROM sqlite_master WHERE name='legacy_cloud_retired')",
            [],
            |r| r.get(0),
        )
        .map_err(error)?;
    if configured == 0 {
        return Ok(());
    }
    let ids: HashSet<_> = before
        .songs
        .iter()
        .chain(after.songs.iter())
        .map(|s| s.id)
        .collect();
    let meta = metadata(conn)?;
    for id in ids {
        let old = before.songs.iter().find(|s| s.id == id);
        let new = after.songs.iter().find(|s| s.id == id);
        if old.map(encode).transpose()? == new.map(encode).transpose()? {
            continue;
        }
        if new.is_none()
            && meta
                .get(&id)
                .is_none_or(|m| m.version == 0 && m.base.is_none())
        {
            conn.execute("DELETE FROM cloud_songs WHERE id=?", [id.to_string()])
                .map_err(error)?;
            continue;
        }
        conn.execute("INSERT INTO cloud_songs(id,dirty,operation_id) VALUES(?,1,?) ON CONFLICT(id) DO UPDATE SET dirty=1,operation_id=excluded.operation_id",params![id.to_string(),Uuid::new_v4().to_string()]).map_err(error)?;
    }
    Ok(())
}

impl SongbookStore {
    pub fn cloud_config(&self) -> Result<Option<CloudConfig>, String> {
        self.connection.query_row("SELECT b.url,c.token,b.workspace_id,b.device_id,c.write_enabled FROM cloud_binding b JOIN cloud_config c ON c.id=b.id WHERE b.id=1",[],|r|Ok(CloudConfig{url:r.get(0)?,token:r.get(1)?,workspace_id:r.get(2)?,device_id:r.get(3)?,write_enabled:r.get(4)?})).optional().map_err(error)
    }
    pub fn candidate_cloud(
        &self,
        url: String,
        token: String,
        write_enabled: bool,
    ) -> Result<CloudConfig, String> {
        let previous = self.cloud_config()?;
        let saved_device: Option<String> = self
            .connection
            .query_row("SELECT device_id FROM cloud_binding WHERE id=1", [], |r| {
                r.get(0)
            })
            .optional()
            .map_err(error)?;
        let url = proyecta_turso_sync::validate_url(&url)?;
        if token.trim().is_empty() && previous.as_ref().is_some_and(|c| c.url != url) {
            return Err(
                "Pega el token de la nueva base; no se reutilizará el de otra dirección".into(),
            );
        }
        let token = if token.trim().is_empty() {
            previous
                .as_ref()
                .map(|c| c.token.clone())
                .unwrap_or_default()
        } else {
            token
        };
        Ok(CloudConfig {
            url,
            token,
            workspace_id: String::new(),
            device_id: saved_device.unwrap_or_else(|| Uuid::new_v4().to_string()),
            write_enabled,
        })
    }
    pub fn accept_cloud(
        &mut self,
        config: &CloudConfig,
        remote: &[CloudSong],
    ) -> Result<(), String> {
        let tx = self.connection.transaction().map_err(error)?;
        let old: Option<(String, String)> = tx
            .query_row(
                "SELECT url,workspace_id FROM cloud_binding WHERE id=1",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(error)?;
        if let Some((url, workspace)) = old {
            if url != config.url || workspace != config.workspace_id {
                return Err("Este cancionero ya está vinculado a otra fuente. Exporta las canciones antes de usar otra base.".into());
            }
        }
        tx.execute("INSERT INTO cloud_binding(id,url,workspace_id,device_id) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET device_id=excluded.device_id",params![config.url,config.workspace_id,config.device_id]).map_err(error)?;
        tx.execute("INSERT INTO cloud_config(id,token,write_enabled) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET token=excluded.token,write_enabled=excluded.write_enabled",params![config.token,config.write_enabled]).map_err(error)?;
        tx.commit().map_err(error)?;
        self.merge_cloud(remote)
    }
    pub fn disconnect_cloud(&mut self) -> Result<(), String> {
        self.connection
            .execute("DELETE FROM cloud_config", [])
            .map_err(error)?;
        Ok(())
    }
    pub fn cloud_status(&self) -> Result<CloudStatus, String> {
        let config = self.cloud_config()?;
        let data = self.load()?;
        let meta = metadata(&self.connection)?;
        let conflicts = meta
            .iter()
            .filter_map(|(id, m)| {
                let remote = m.conflict.as_ref()?;
                let title = data
                    .songs
                    .iter()
                    .find(|s| s.id == *id)
                    .map(|s| s.title.clone())
                    .or_else(|| remote.song.as_ref().map(|s| s.title.clone()))
                    .unwrap_or_else(|| "Canción eliminada".into());
                Some(ConflictSummary {
                    id: *id,
                    title,
                    remote_deleted: remote.deleted,
                })
            })
            .collect();
        let last_sync: Option<i64> = self
            .connection
            .query_row("SELECT last_sync FROM cloud_config WHERE id=1", [], |r| {
                r.get(0)
            })
            .optional()
            .map_err(error)?
            .flatten();
        Ok(CloudStatus {
            configured: config.is_some(),
            url: config.as_ref().map(|c| c.url.clone()).unwrap_or_default(),
            workspace_id: config
                .as_ref()
                .map(|c| c.workspace_id.clone())
                .unwrap_or_default(),
            write_enabled: config.as_ref().is_some_and(|c| c.write_enabled),
            pending: meta.values().filter(|m| m.dirty).count(),
            conflicts,
            last_sync,
            versions: meta
                .iter()
                .map(|(id, m)| (id.to_string(), m.version))
                .collect(),
        })
    }
    pub fn guard_edited_version(&mut self, id: Uuid, expected: i64) -> Result<(), String> {
        guard_version(&self.connection, id, expected)
    }
    pub fn pending_songs(&self) -> Result<Vec<SongOperation>, String> {
        let data = self.load()?;
        let mut result = Vec::new();
        for (id, m) in metadata(&self.connection)? {
            if m.dirty && m.conflict.is_none() {
                result.push(SongOperation {
                    operation_id: m.operation.ok_or("Cambio pendiente sin identificador")?,
                    song_id: id,
                    expected_version: m.version,
                    song: data.songs.iter().find(|s| s.id == id).cloned(),
                });
            }
        }
        Ok(result)
    }
    pub fn acknowledge_cloud(
        &mut self,
        op: &SongOperation,
        record: &CloudSong,
    ) -> Result<(), String> {
        let tx = self.connection.transaction().map_err(error)?;
        let mut data = library(&tx)?;
        let meta = metadata(&tx)?;
        if let Some(current) = meta.get(&op.song_id) {
            if current.operation.as_ref() == Some(&op.operation_id) {
                apply_song(
                    &mut data,
                    record.id,
                    if record.deleted {
                        None
                    } else {
                        record.song.clone()
                    },
                );
                clean(&tx, record)?;
            } else {
                let base = if record.deleted {
                    None
                } else {
                    record.song.as_ref().map(encode).transpose()?
                };
                tx.execute(
                    "UPDATE cloud_songs SET server_version=?,base_json=? WHERE id=?",
                    params![record.version, base, op.song_id.to_string()],
                )
                .map_err(error)?;
            }
        }
        save_library(&tx, &data)?;
        tx.commit().map_err(error)
    }
    pub fn mark_cloud_conflict(
        &mut self,
        id: Uuid,
        remote: Option<&CloudSong>,
    ) -> Result<(), String> {
        let deleted = CloudSong {
            id,
            version: 0,
            revision: 0,
            deleted: true,
            song: None,
        };
        self.connection
            .execute(
                "UPDATE cloud_songs SET conflict_json=? WHERE id=?",
                params![encode(remote.unwrap_or(&deleted))?, id.to_string()],
            )
            .map_err(error)?;
        Ok(())
    }
    pub fn merge_cloud(&mut self, remote: &[CloudSong]) -> Result<(), String> {
        let tx = self.connection.transaction().map_err(error)?;
        let mut data = library(&tx)?;
        let mut meta = metadata(&tx)?;
        // Reconcile legacy Songbook UUIDs with the central identity without losing
        // setlist references. The stable original source ID is checked first.
        let mut existing: HashSet<_> = data.songs.iter().map(|s| s.id).collect();
        for song in &mut data.songs {
            if !meta.contains_key(&song.id) {
                if let Some(id) = matching_remote(song, remote) {
                    if id != song.id && !existing.contains(&id) {
                        let old = song.id;
                        existing.insert(id);
                        song.id = id;
                        for list in &mut data.setlists {
                            for entry in &mut list.entries {
                                if entry.song_id == old {
                                    entry.song_id = id;
                                }
                            }
                        }
                    }
                }
            }
        }
        for local in &data.songs {
            if !meta.contains_key(&local.id) {
                let found = remote.iter().find(|r| r.id == local.id);
                if let Some(r) = found {
                    let same = !r.deleted && r.song.as_ref().is_some_and(|s| equivalent(local, s));
                    if same {
                        clean(&tx, r)?;
                    } else {
                        tx.execute("INSERT INTO cloud_songs(id,server_version,base_json,dirty,operation_id,conflict_json) VALUES(?,?,?,1,?,?)",params![local.id.to_string(),r.version,r.song.as_ref().map(encode).transpose()?,Uuid::new_v4().to_string(),encode(r)?]).map_err(error)?;
                    }
                } else {
                    tx.execute(
                        "INSERT INTO cloud_songs(id,dirty,operation_id) VALUES(?,1,?)",
                        params![local.id.to_string(), Uuid::new_v4().to_string()],
                    )
                    .map_err(error)?;
                }
            }
        }
        meta = metadata(&tx)?;
        for record in remote {
            if let Some(m) = meta.get(&record.id) {
                if m.dirty {
                    let local = data.songs.iter().find(|s| s.id == record.id);
                    let same = if record.deleted {
                        local.is_none()
                    } else {
                        local
                            .zip(record.song.as_ref())
                            .is_some_and(|(a, b)| equivalent(a, b))
                    };
                    if same {
                        apply_song(
                            &mut data,
                            record.id,
                            if record.deleted {
                                None
                            } else {
                                record.song.clone()
                            },
                        );
                        clean(&tx, record)?;
                    } else if m.version != record.version || m.conflict.is_some() {
                        if record.version > m.version && m.conflict.is_none() {
                            if let Ok(Some(merged)) =
                                proyecta_turso_sync::reconciliation::merge_song(
                                    m.base.as_ref(),
                                    local,
                                    record.song.as_ref().filter(|_| !record.deleted),
                                )
                            {
                                // Rebase and replace the pending operation atomically with
                                // the merged library. A new payload needs a new operation UUID.
                                tx.execute(
                                    "UPDATE cloud_songs SET server_version=?,base_json=?,operation_id=?,conflict_json=NULL,dirty=1 WHERE id=?",
                                    params![record.version, record.song.as_ref().map(encode).transpose()?, Uuid::new_v4().to_string(), record.id.to_string()],
                                ).map_err(error)?;
                                apply_song(&mut data, record.id, Some(merged));
                                continue;
                            }
                        }
                        tx.execute(
                            "UPDATE cloud_songs SET conflict_json=? WHERE id=?",
                            params![encode(record)?, record.id.to_string()],
                        )
                        .map_err(error)?;
                    }
                    continue;
                }
            }
            apply_song(
                &mut data,
                record.id,
                if record.deleted {
                    None
                } else {
                    record.song.clone()
                },
            );
            clean(&tx, record)?;
        }
        save_library(&tx, &data)?;
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as i64;
        tx.execute("UPDATE cloud_config SET last_sync=? WHERE id=1", [now])
            .map_err(error)?;
        tx.commit().map_err(error)
    }
    pub fn resolve_cloud(&mut self, id: Uuid, keep_local: bool) -> Result<(), String> {
        let tx = self.connection.transaction().map_err(error)?;
        let mut data = library(&tx)?;
        let meta = metadata(&tx)?;
        let record = meta
            .get(&id)
            .and_then(|m| m.conflict.as_ref())
            .ok_or("Ya no hay un conflicto para esta canción")?;
        if keep_local {
            tx.execute("UPDATE cloud_songs SET server_version=?,base_json=?,operation_id=?,conflict_json=NULL,dirty=1 WHERE id=?",params![record.version,if record.deleted{None}else{record.song.as_ref().map(encode).transpose()?},Uuid::new_v4().to_string(),id.to_string()]).map_err(error)?;
        } else {
            apply_song(
                &mut data,
                id,
                if record.deleted {
                    None
                } else {
                    record.song.clone()
                },
            );
            clean(&tx, record)?;
        }
        save_library(&tx, &data)?;
        tx.commit().map_err(error)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use lumenstage_core::rehearsal::{parse_chordpro, Setlist, SetlistEntry};
    fn config() -> CloudConfig {
        CloudConfig {
            url: "libsql://test.turso.io".into(),
            token: "not-a-real-token-123456789".into(),
            workspace_id: "group".into(),
            device_id: Uuid::new_v4().to_string(),
            write_enabled: true,
        }
    }
    fn store() -> SongbookStore {
        SongbookStore::open(std::path::Path::new(":memory:")).unwrap()
    }
    fn remote() -> CloudSong {
        let song = parse_chordpro("{title: Test}\n{key: C}\n[C]Una [G]luz", "a.cho").unwrap();
        CloudSong {
            id: song.id,
            version: 1,
            revision: 1,
            deleted: false,
            song: Some(song),
        }
    }

    #[test]
    fn retired_transport_preserves_legacy_changes_and_credentials_without_requeueing() {
        let mut db = store();
        let config = config();
        let mut base = remote();
        let mut deleted = remote();
        deleted.song.as_mut().unwrap().title = "Otro título".into();
        db.accept_cloud(&config, &[base.clone(), deleted.clone()])
            .unwrap();
        db.update(|library| {
            library
                .songs
                .iter_mut()
                .find(|song| song.id == base.id)
                .unwrap()
                .notes = "Borrador original".into();
            library.delete_song(deleted.id)
        })
        .unwrap();
        base.version = 2;
        base.song.as_mut().unwrap().notes = "Diferencia remota".into();
        db.merge_cloud(&[base.clone(), deleted.clone()]).unwrap();
        let valid = db.load().unwrap();
        db.connection
            .execute("UPDATE rehearsal_state SET document='not json'", [])
            .unwrap();
        assert!(db.retire_direct_transport().is_err());
        assert_eq!(
            db.connection
                .query_row(
                    "SELECT count(*) FROM sqlite_master WHERE name='legacy_cloud_retired'",
                    [],
                    |r| r.get::<_, i64>(0),
                )
                .unwrap(),
            0
        );
        save_library(&db.connection, &valid).unwrap();
        db.retire_direct_transport().unwrap();
        let frozen = db.legacy_recovery().unwrap();
        let local = frozen
            .iter()
            .find(|entry| entry.id == base.id.to_string())
            .unwrap();
        assert!(local.local.as_ref().unwrap().contains("Borrador original"));
        assert!(local
            .conflict
            .as_ref()
            .unwrap()
            .contains("Diferencia remota"));
        let removal = frozen
            .iter()
            .find(|entry| entry.id == deleted.id.to_string())
            .unwrap();
        assert!(
            removal.local.is_none()
                && removal.base.is_some()
                && removal.pending
                && removal.operation_id.is_some()
        );
        db.update(|library| {
            library.songs[0].notes = "Cambio después de actualizar".into();
            Ok(())
        })
        .unwrap();
        db.retire_direct_transport().unwrap();
        let serialized = serde_json::to_string(&db.legacy_recovery().unwrap()).unwrap();
        assert_eq!(serialized, serde_json::to_string(&frozen).unwrap());
        assert!(!serialized.contains(&config.token));
        assert_eq!(db.cloud_config().unwrap().unwrap().token, config.token);
        assert_eq!(
            db.load().unwrap().songs[0].notes,
            "Cambio después de actualizar"
        );
    }
    #[test]
    fn reconciles_original_ids_and_setlist_references_without_uploading_duplicates() {
        let mut db = store();
        let r = remote();
        let mut local = r.song.clone().unwrap();
        local.id = Uuid::new_v4();
        local.slides[0].id = Uuid::new_v4();
        let old = local.id;
        db.update(|l| {
            l.songs.push(local);
            l.save_setlist(Setlist {
                id: Uuid::new_v4(),
                name: "Viernes".into(),
                date: "".into(),
                entries: vec![SetlistEntry {
                    id: Uuid::new_v4(),
                    song_id: old,
                    semitones: 2,
                }],
            })
        })
        .unwrap();
        db.accept_cloud(&config(), std::slice::from_ref(&r))
            .unwrap();
        assert_eq!(db.load().unwrap().songs[0].id, r.id);
        assert_eq!(db.load().unwrap().setlists[0].entries[0].song_id, r.id);
        assert!(db.pending_songs().unwrap().is_empty());
        assert!(!serde_json::to_string(&db.cloud_status().unwrap())
            .unwrap()
            .contains(&config().token));
    }
    #[test]
    fn offline_edits_survive_pull_and_require_explicit_conflict_resolution() {
        let mut db = store();
        let r = remote();
        db.accept_cloud(&config(), std::slice::from_ref(&r))
            .unwrap();
        db.update(|l| {
            l.songs[0].notes = "Mi edición".into();
            Ok(())
        })
        .unwrap();
        let mut newer = r.clone();
        newer.version = 2;
        newer.song.as_mut().unwrap().notes = "Edición del grupo".into();
        db.merge_cloud(&[newer.clone()]).unwrap();
        assert_eq!(db.load().unwrap().songs[0].notes, "Mi edición");
        assert_eq!(db.cloud_status().unwrap().conflicts.len(), 1);
        assert!(db.pending_songs().unwrap().is_empty());
        db.resolve_cloud(r.id, true).unwrap();
        assert_eq!(db.pending_songs().unwrap()[0].expected_version, 2);
        let op = db.pending_songs().unwrap().remove(0);
        let saved = CloudSong {
            id: r.id,
            version: 3,
            revision: 3,
            deleted: false,
            song: op.song.clone(),
        };
        db.acknowledge_cloud(&op, &saved).unwrap();
        assert_eq!(db.cloud_status().unwrap().pending, 0);
        assert_eq!(db.load().unwrap().songs[0].notes, "Mi edición");
    }
    #[test]
    fn late_acknowledgement_never_discards_a_newer_local_edit() {
        let mut db = store();
        let r = remote();
        db.accept_cloud(&config(), std::slice::from_ref(&r))
            .unwrap();
        db.update(|l| {
            l.songs[0].notes = "Primera".into();
            Ok(())
        })
        .unwrap();
        let op = db.pending_songs().unwrap().remove(0);
        db.update(|l| {
            l.songs[0].notes = "Segunda".into();
            Ok(())
        })
        .unwrap();
        db.acknowledge_cloud(
            &op,
            &CloudSong {
                id: r.id,
                version: 2,
                revision: 2,
                deleted: false,
                song: op.song.clone(),
            },
        )
        .unwrap();
        assert_eq!(db.load().unwrap().songs[0].notes, "Segunda");
        let next = db.pending_songs().unwrap().remove(0);
        assert_eq!(next.expected_version, 2);
        assert_ne!(next.operation_id, op.operation_id);
    }
    #[test]
    fn cloud_delete_does_not_silently_discard_an_offline_edit() {
        let mut db = store();
        let r = remote();
        db.accept_cloud(&config(), std::slice::from_ref(&r))
            .unwrap();
        db.update(|l| {
            l.songs[0].notes = "Conservar".into();
            Ok(())
        })
        .unwrap();
        let mut deleted = r.clone();
        deleted.version = 2;
        deleted.deleted = true;
        db.merge_cloud(&[deleted]).unwrap();
        assert_eq!(db.load().unwrap().songs.len(), 1);
        db.resolve_cloud(r.id, false).unwrap();
        assert!(db.load().unwrap().songs.is_empty());
    }
    #[test]
    fn offline_queue_survives_reopening_with_the_same_operation() {
        let dir = std::env::temp_dir().join(format!("proyecta-queue-{}", Uuid::new_v4()));
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("songbook.sqlite3");
        let operation;
        {
            let mut db = SongbookStore::open(&path).unwrap();
            db.accept_cloud(&config(), &[remote()]).unwrap();
            db.update(|library| {
                library.songs[0].notes = "Edición sin conexión".into();
                Ok(())
            })
            .unwrap();
            operation = db.pending_songs().unwrap().remove(0);
        }
        {
            let db = SongbookStore::open(&path).unwrap();
            let pending = db.pending_songs().unwrap();
            assert_eq!(pending.len(), 1);
            assert_eq!(pending[0].operation_id, operation.operation_id);
            assert_eq!(pending[0].expected_version, operation.expected_version);
            assert_eq!(db.load().unwrap().songs[0].notes, "Edición sin conexión");
        }
        std::fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn disconnect_keeps_songs_and_forgets_the_token() {
        let mut db = store();
        db.accept_cloud(&config(), &[remote()]).unwrap();
        db.disconnect_cloud().unwrap();
        assert!(db.cloud_config().unwrap().is_none());
        assert_eq!(db.load().unwrap().songs.len(), 1);
        db.update(|l| {
            l.songs[0].notes = "Offline".into();
            Ok(())
        })
        .unwrap();
        assert_eq!(db.cloud_status().unwrap().pending, 1);
    }
    #[test]
    fn compatible_pull_rebases_pending_atomically_and_survives_replay() {
        let mut db = store();
        let r = remote();
        db.accept_cloud(&config(), std::slice::from_ref(&r))
            .unwrap();
        db.update(|l| {
            l.songs[0].title = "Local title".into();
            Ok(())
        })
        .unwrap();
        let original = db.pending_songs().unwrap().remove(0).operation_id;
        let mut newer = r.clone();
        newer.version = 2;
        newer.song.as_mut().unwrap().notes = "Remote note".into();
        db.connection.execute_batch("CREATE TRIGGER reject_rebase BEFORE UPDATE ON cloud_songs WHEN NEW.server_version=2 BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;").unwrap();
        assert!(db.merge_cloud(std::slice::from_ref(&newer)).is_err());
        assert_eq!(
            db.load().unwrap().songs[0].notes,
            r.song.as_ref().unwrap().notes
        );
        assert_eq!(db.pending_songs().unwrap()[0].operation_id, original);
        db.connection
            .execute_batch("DROP TRIGGER reject_rebase")
            .unwrap();
        db.merge_cloud(std::slice::from_ref(&newer)).unwrap();
        let pending = db.pending_songs().unwrap().remove(0);
        assert_eq!(pending.expected_version, 2);
        assert_ne!(pending.operation_id, original);
        let merged = pending.song.as_ref().unwrap();
        assert_eq!(merged.title, "Local title");
        assert_eq!(merged.notes, "Remote note");
        assert_eq!(merged.id, r.id);
        db.merge_cloud(&[newer]).unwrap();
        assert_eq!(
            db.pending_songs().unwrap()[0].operation_id,
            pending.operation_id
        );
        assert!(db.cloud_status().unwrap().conflicts.is_empty());
    }
    #[test]
    fn stale_open_editor_becomes_a_conflict_if_a_background_pull_advanced_the_version() {
        let mut db = store();
        let r = remote();
        db.accept_cloud(&config(), std::slice::from_ref(&r))
            .unwrap();
        let mut newer = r.clone();
        newer.version = 2;
        newer.song.as_mut().unwrap().notes = "Del grupo".into();
        db.merge_cloud(&[newer]).unwrap();
        db.update(|l| {
            l.songs[0].notes = "Formulario anterior".into();
            Ok(())
        })
        .unwrap();
        db.guard_edited_version(r.id, 1).unwrap();
        assert_eq!(db.cloud_status().unwrap().conflicts.len(), 1);
        assert!(db.pending_songs().unwrap().is_empty());
    }
}
