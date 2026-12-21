//! Durable opt-in API drafts/cache. Never applies remote changes to a live service.
use crate::SongbookStore;
use proyecta_turso_sync::api::{ApiClient, ApiFailure, ApiOperation, MAX_SYNC_REQUEST_BYTES};
use proyecta_turso_sync::reconciliation::{retry_delay, SyncGate, FOREGROUND_INTERVAL};
use rusqlite::{params, OptionalExtension};
use serde_json::Value;
use std::sync::Mutex;
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use uuid::Uuid;

pub(super) const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS api_outbox(sequence INTEGER PRIMARY KEY AUTOINCREMENT,scope TEXT NOT NULL,id TEXT NOT NULL UNIQUE,operation TEXT NOT NULL,draft TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS api_blocked_operations(id TEXT PRIMARY KEY NOT NULL);
CREATE TABLE IF NOT EXISTS api_revocation(id INTEGER PRIMARY KEY CHECK(id=1),queued_through INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS api_drafts(scope TEXT NOT NULL,id TEXT NOT NULL,draft TEXT NOT NULL,PRIMARY KEY(scope,id));
CREATE TABLE IF NOT EXISTS api_cache(scope TEXT NOT NULL,kind TEXT NOT NULL,id TEXT NOT NULL,document TEXT NOT NULL,PRIMARY KEY(scope,kind,id));
CREATE TABLE IF NOT EXISTS api_private_catalog(scope TEXT NOT NULL,key TEXT NOT NULL,document TEXT NOT NULL,PRIMARY KEY(scope,key));
CREATE TABLE IF NOT EXISTS api_snapshot(scope TEXT NOT NULL,kind TEXT NOT NULL,id TEXT NOT NULL,document TEXT NOT NULL,PRIMARY KEY(scope,kind,id));
CREATE TABLE IF NOT EXISTS api_cursors(scope TEXT PRIMARY KEY NOT NULL,cursor TEXT,snapshot INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS api_sync_times(scope TEXT PRIMARY KEY NOT NULL,completed_ms INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS api_song_edits(scope TEXT NOT NULL,song_id TEXT NOT NULL,song TEXT NOT NULL,base_version INTEGER NOT NULL,base_revision INTEGER,PRIMARY KEY(scope,song_id));
CREATE TABLE IF NOT EXISTS api_song_links(scope TEXT NOT NULL,song_id TEXT NOT NULL,version INTEGER NOT NULL,revision INTEGER NOT NULL,song TEXT NOT NULL,PRIMARY KEY(scope,song_id));
CREATE TABLE IF NOT EXISTS api_local_song_ids(scope TEXT NOT NULL,song_id TEXT NOT NULL,PRIMARY KEY(scope,song_id));
CREATE TABLE IF NOT EXISTS api_local_song_staged(scope TEXT NOT NULL,song_id TEXT NOT NULL,PRIMARY KEY(scope,song_id));
CREATE TABLE IF NOT EXISTS api_local_song_queued(scope TEXT NOT NULL,operation_id TEXT NOT NULL,PRIMARY KEY(scope,operation_id));
CREATE TABLE IF NOT EXISTS api_local_song_suppressed(scope TEXT NOT NULL,song_id TEXT NOT NULL,song TEXT NOT NULL,PRIMARY KEY(scope,song_id));
";
fn error(_: rusqlite::Error) -> String {
    "No se pudo persistir la sincronización; conserva los datos locales".into()
}
fn must_resolve_catalog_write(action: &str) -> bool {
    action.starts_with("catalog.") || matches!(action, "song.sync" | "setlist.singer-key")
}
fn must_quarantine_rejected_write(action: &str) -> bool {
    must_resolve_catalog_write(action)
        || matches!(action, "performance.confirm" | "performance.void")
}
const MAX_OPERATION_BYTES: usize = MAX_SYNC_REQUEST_BYTES - 256;

impl SongbookStore {
    pub(crate) fn private_catalog(&self, scope: &str, key: &str) -> Result<Option<Value>, String> {
        if self.api_cache_hidden(scope)? {
            return Ok(None);
        }
        let raw: Option<String> = self
            .connection
            .query_row(
                "SELECT document FROM api_private_catalog WHERE scope=? AND key=?",
                params![scope, key],
                |r| r.get(0),
            )
            .optional()
            .map_err(error)?;
        raw.map(|raw| serde_json::from_str(&raw).map_err(|_| "Cache privada dañada".into()))
            .transpose()
    }

    pub(crate) fn remember_private_catalog(
        &self,
        scope: &str,
        key: &str,
        value: &Value,
    ) -> Result<(), String> {
        self.connection.execute(
            "INSERT INTO api_private_catalog VALUES (?,?,?) ON CONFLICT(scope,key) DO UPDATE SET document=excluded.document",
            params![scope,key,value.to_string()],
        ).map_err(error)?;
        Ok(())
    }
    pub fn stage_seen_shared_song(
        &mut self,
        scope: &str,
        song: &Value,
        original: Option<&Value>,
    ) -> Result<bool, String> {
        proyecta_turso_sync::api::validate_song(song).map_err(|_| "Canción no válida")?;
        let id = song["id"].as_str().ok_or("Identificador no válido")?;
        let tx = self.connection.transaction().map_err(error)?;
        let edit: Option<String> = tx
            .query_row(
                "SELECT song FROM api_song_edits WHERE scope=? AND song_id=?",
                params![scope, id],
                |r| r.get(0),
            )
            .optional()
            .map_err(error)?;
        let cached: Option<String> = tx
            .query_row(
                "SELECT document FROM api_cache WHERE scope=? AND kind='song' AND id=?",
                params![scope, id],
                |r| r.get(0),
            )
            .optional()
            .map_err(error)?;
        if edit.is_none() && cached.is_none() {
            return Ok(false);
        }
        let (seen, version, revision) = if let Some(raw) = edit {
            let value: Value = serde_json::from_str(&raw).map_err(|_| "Edición no válida")?;
            (value, 0, None)
        } else {
            let value: Value = serde_json::from_str(cached.as_deref().ok_or("Caché no válida")?)
                .map_err(|_| "Caché no válida")?;
            let doc = &value["document"];
            if doc["deleted"] == true {
                return Err("La canción compartida fue eliminada; conserva tu edición y revisa el conflicto".into());
            }
            (
                doc["song"].clone(),
                doc["version"].as_u64().ok_or("Versión no válida")?,
                Some(doc["revision"].as_u64().ok_or("Revisión no válida")?),
            )
        };
        let seen_song: lumenstage_core::Song =
            serde_json::from_value(seen).map_err(|_| "Canción compartida no válida")?;
        let original_song: Option<lumenstage_core::Song> = original
            .cloned()
            .map(serde_json::from_value)
            .transpose()
            .map_err(|_| "Canción original no válida")?;
        if original_song.as_ref() != Some(&seen_song) {
            return Err("La canción compartida cambió mientras la editabas; conserva el texto y revisa la versión actual".into());
        }
        tx.execute("INSERT INTO api_song_edits(scope,song_id,song,base_version,base_revision) VALUES(?,?,?,?,?) ON CONFLICT(scope,song_id) DO UPDATE SET song=excluded.song",params![scope,id,song.to_string(),version,revision]).map_err(error)?;
        tx.commit().map_err(error)?;
        Ok(true)
    }
    pub fn save_shared_song_edit(
        &mut self,
        scope: &str,
        song_id: Uuid,
        song: &Value,
        base_version: u64,
        base_revision: Option<u64>,
    ) -> Result<(), String> {
        let encoded = serde_json::to_string(song).map_err(|_| "Canción no válida")?;
        if encoded.len() > MAX_OPERATION_BYTES {
            return Err("Canción demasiado grande".into());
        }
        self.connection.execute("INSERT INTO api_song_edits(scope,song_id,song,base_version,base_revision) VALUES(?,?,?,?,?) ON CONFLICT(scope,song_id) DO UPDATE SET song=excluded.song",params![scope,song_id.to_string(),encoded,base_version,base_revision]).map_err(error)?;
        Ok(())
    }
    pub fn shared_song_edits(&self, scope: &str) -> Result<Vec<Value>, String> {
        let mut query = self
            .connection
            .prepare("SELECT song FROM api_song_edits WHERE scope=? ORDER BY song_id")
            .map_err(error)?;
        let rows = query
            .query_map([scope], |r| r.get::<_, String>(0))
            .map_err(error)?;
        rows.map(|row| {
            serde_json::from_str(&row.map_err(error)?).map_err(|_| "Edición local no válida".into())
        })
        .collect()
    }
    pub fn queue_shared_song_edits(&mut self, scope: &str) -> Result<usize, String> {
        let tx = self.connection.transaction().map_err(error)?;
        let count = Self::queue_edits(&tx, scope)?;
        tx.commit().map_err(error)?;
        Ok(count)
    }
    pub fn queue_local_songbook(&mut self, scope: &str, songs: &[Value]) -> Result<usize, String> {
        let tx = self.connection.transaction().map_err(error)?;
        for song in songs {
            proyecta_turso_sync::api::validate_song(song).map_err(|_| "Canción local no válida")?;
            let id = song["id"].as_str().ok_or("Identificador no válido")?;
            let staged: bool = tx
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM api_song_edits WHERE scope=? AND song_id=?)",
                    params![scope, id],
                    |r| r.get(0),
                )
                .map_err(error)?;
            if staged {
                continue;
            }
            let suppressed: Option<String> = tx
                .query_row(
                    "SELECT song FROM api_local_song_suppressed WHERE scope=? AND song_id=?",
                    params![scope, id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(error)?;
            if let Some(raw) = suppressed {
                let old: Value =
                    serde_json::from_str(&raw).map_err(|_| "Registro local no válido")?;
                if old == *song {
                    continue;
                }
                tx.execute(
                    "DELETE FROM api_local_song_suppressed WHERE scope=? AND song_id=?",
                    params![scope, id],
                )
                .map_err(error)?;
            }
            let link: Option<(u64, u64, String)> = tx
                .query_row(
                    "SELECT version,revision,song FROM api_song_links WHERE scope=? AND song_id=?",
                    params![scope, id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()
                .map_err(error)?;
            let (version, revision) = if let Some((version, revision, raw)) = link {
                let previous: Value =
                    serde_json::from_str(&raw).map_err(|_| "Registro local no válido")?;
                if previous == *song {
                    continue;
                }
                (version, Some(revision))
            } else {
                let raw: Option<String> = tx
                    .query_row(
                        "SELECT document FROM api_cache WHERE scope=? AND kind='song' AND id=?",
                        params![scope, id],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(error)?;
                if let Some(raw) = raw {
                    let row: Value = serde_json::from_str(&raw).map_err(|_| "Caché no válida")?;
                    let doc = &row["document"];
                    let local: lumenstage_core::Song = serde_json::from_value(song.clone())
                        .map_err(|_| "Canción local no válida")?;
                    let remote: Option<lumenstage_core::Song> =
                        serde_json::from_value(doc["song"].clone()).ok();
                    if doc["deleted"] != true && remote.as_ref() == Some(&local) {
                        let version = doc["version"].as_u64().ok_or("Versión no válida")?;
                        let revision = doc["revision"].as_u64().ok_or("Revisión no válida")?;
                        tx.execute("INSERT INTO api_song_links(scope,song_id,version,revision,song) VALUES(?,?,?,?,?)",params![scope,id,version,revision,song.to_string()]).map_err(error)?;
                        tx.execute(
                            "INSERT OR IGNORE INTO api_local_song_ids(scope,song_id) VALUES(?,?)",
                            params![scope, id],
                        )
                        .map_err(error)?;
                        continue;
                    }
                    return Err("Una canción local coincide con una canción remota sin revisión de origen; revisa el conflicto".into());
                }
                (0, None)
            };
            let raw = serde_json::to_string(song).map_err(|_| "Canción no válida")?;
            tx.execute("INSERT INTO api_song_edits(scope,song_id,song,base_version,base_revision) VALUES(?,?,?,?,?)",params![scope,id,raw,version,revision]).map_err(error)?;
            tx.execute(
                "INSERT OR IGNORE INTO api_local_song_ids(scope,song_id) VALUES(?,?)",
                params![scope, id],
            )
            .map_err(error)?;
            tx.execute(
                "INSERT OR IGNORE INTO api_local_song_staged(scope,song_id) VALUES(?,?)",
                params![scope, id],
            )
            .map_err(error)?;
        }
        let count = Self::queue_edits(&tx, scope)?;
        tx.commit().map_err(error)?;
        Ok(count)
    }
    fn queue_edits(tx: &rusqlite::Transaction<'_>, scope: &str) -> Result<usize, String> {
        let mut stmt=tx.prepare("SELECT song_id,song,base_version,base_revision FROM api_song_edits WHERE scope=? ORDER BY song_id").map_err(error)?;
        let rows = stmt
            .query_map([scope], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, u64>(2)?,
                    r.get::<_, Option<u64>>(3)?,
                ))
            })
            .map_err(error)?;
        let edits = rows.collect::<Result<Vec<_>, _>>().map_err(error)?;
        drop(stmt);
        let mut count = 0;
        for (song_id, raw, version, revision) in edits {
            let exists:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM api_outbox WHERE scope=? AND json_extract(operation,'$.action')='song.sync' AND json_extract(operation,'$.entityId')=?)",params![scope,song_id],|r|r.get(0)).map_err(error)?;
            if exists {
                continue;
            }
            let song: Value = serde_json::from_str(&raw).map_err(|_| "Edición local no válida")?;
            let entity_id = Uuid::parse_str(&song_id).map_err(|_| "Identificador no válido")?;
            let op = ApiOperation {
                id: Uuid::new_v4(),
                action: "song.sync".into(),
                entity_id,
                base_version: version,
                document: serde_json::json!({"song":song,"baseRevision":revision}),
            };
            let encoded = serde_json::to_string(&op).map_err(|_| "Operación no válida")?;
            if encoded.len() > MAX_OPERATION_BYTES {
                return Err("Operación demasiado grande".into());
            }
            tx.execute(
                "INSERT INTO api_outbox(scope,id,operation,draft) VALUES(?,?,?,?)",
                params![scope, op.id.to_string(), encoded, raw],
            )
            .map_err(error)?;
            let local_staged:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM api_local_song_staged WHERE scope=? AND song_id=?)",params![scope,song_id],|r|r.get(0)).map_err(error)?;
            if local_staged {
                tx.execute(
                    "INSERT INTO api_local_song_queued(scope,operation_id) VALUES(?,?)",
                    params![scope, op.id.to_string()],
                )
                .map_err(error)?;
                tx.execute(
                    "DELETE FROM api_local_song_staged WHERE scope=? AND song_id=?",
                    params![scope, song_id],
                )
                .map_err(error)?;
            }
            tx.execute("INSERT INTO api_drafts(scope,id,draft) VALUES(?,?,?) ON CONFLICT(scope,id) DO NOTHING",params![scope,op.id.to_string(),raw]).map_err(error)?;
            count += 1;
        }
        Ok(count)
    }
    pub fn save_api_draft(&self, scope: &str, id: Uuid, draft: &Value) -> Result<(), String> {
        let encoded = draft.to_string();
        if encoded.len() > 65536 {
            return Err("Borrador demasiado grande".into());
        }
        self.connection.execute("INSERT INTO api_drafts(scope,id,draft) VALUES(?,?,?) ON CONFLICT(scope,id) DO UPDATE SET draft=excluded.draft",params![scope,id.to_string(),encoded]).map_err(error)?;
        Ok(())
    }
    pub fn api_drafts(&self, scope: &str, after: &str) -> Result<Vec<Value>, String> {
        let mut query = self
            .connection
            .prepare("SELECT id,draft FROM api_drafts WHERE scope=? AND id>? ORDER BY id LIMIT 100")
            .map_err(error)?;
        let rows = query
            .query_map([scope, after], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })
            .map_err(error)?;
        rows.map(|row| {
            let (id, raw) = row.map_err(error)?;
            let draft: Value = serde_json::from_str(&raw).map_err(|_| "Borrador no válido")?;
            Ok(serde_json::json!({"id":id,"draft":draft}))
        })
        .collect()
    }
    /// A draft and its exact immutable operation are committed together. Pending
    /// IDs/payloads cannot be replaced after a possibly lost remote response.
    pub fn queue_api(
        &mut self,
        scope: &str,
        operation: &ApiOperation,
        draft: &Value,
    ) -> Result<(), String> {
        let encoded = serde_json::to_string(operation).map_err(|_| "Operación no válida")?;
        if encoded.len() > MAX_OPERATION_BYTES {
            return Err("Operación demasiado grande".into());
        }
        let tx = self.connection.transaction().map_err(error)?;
        let prior: Option<(String, String)> = tx
            .query_row(
                "SELECT operation,scope FROM api_outbox WHERE id=?",
                [operation.id.to_string()],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(error)?;
        if let Some((prior, prior_scope)) = prior {
            if prior != encoded || prior_scope != scope {
                return Err("No se puede cambiar una operación pendiente".into());
            }
        } else {
            tx.execute(
                "INSERT INTO api_outbox(scope,id,operation,draft) VALUES(?,?,?,?)",
                params![scope, operation.id.to_string(), encoded, draft.to_string()],
            )
            .map_err(error)?;
        }
        tx.execute(
            "INSERT INTO api_drafts(scope,id,draft) VALUES(?,?,?) ON CONFLICT(scope,id) DO NOTHING",
            params![scope, operation.id.to_string(), draft.to_string()],
        )
        .map_err(error)?;
        tx.commit().map_err(error)
    }
    pub fn api_pending(&self, scope: &str) -> Result<Vec<ApiOperation>, String> {
        self.api_operations(scope, true)
    }

    fn api_operations(
        &self,
        scope: &str,
        include_quarantined: bool,
    ) -> Result<Vec<ApiOperation>, String> {
        let mut query = self
            .connection
            .prepare("SELECT operation FROM api_outbox o WHERE scope=? AND (? OR
                (sequence>COALESCE((SELECT queued_through FROM api_revocation WHERE id=1),0)
                 AND NOT EXISTS(SELECT 1 FROM api_blocked_operations b WHERE b.id=o.id))) ORDER BY sequence LIMIT 20")
            .map_err(error)?;
        let rows = query
            .query_map(params![scope, include_quarantined], |r| {
                r.get::<_, String>(0)
            })
            .map_err(error)?;
        let mut result = Vec::new();
        let mut bytes = 32;
        for row in rows {
            let raw = row.map_err(error)?;
            let operation: ApiOperation = serde_json::from_str(&raw).map_err(|_| "Cola dañada")?;
            let exclusive = matches!(
                operation.action.as_str(),
                "setlist.publish" | "performance.confirm" | "performance.void"
            ) || (!include_quarantined
                && must_resolve_catalog_write(&operation.action));
            if exclusive && !result.is_empty() {
                break;
            }
            if bytes + raw.len() + 1 > MAX_SYNC_REQUEST_BYTES {
                break;
            }
            bytes += raw.len() + 1;
            result.push(operation);
            if exclusive {
                break;
            }
        }
        Ok(result)
    }
    fn block_api_operation(&self, id: Uuid) -> Result<(), String> {
        self.connection
            .execute(
                "INSERT OR IGNORE INTO api_blocked_operations VALUES (?)",
                [id.to_string()],
            )
            .map_err(error)?;
        Ok(())
    }
    #[cfg(test)]
    fn acknowledge_api(&mut self, scope: &str, operations: &[ApiOperation]) -> Result<(), String> {
        let tx = self.connection.transaction().map_err(error)?;
        for op in operations {
            tx.execute(
                "DELETE FROM api_outbox WHERE scope=? AND id=?",
                params![scope, op.id.to_string()],
            )
            .map_err(error)?;
        }
        tx.commit().map_err(error)
    }
    fn acknowledge_api_results(
        &mut self,
        scope: &str,
        operations: &[ApiOperation],
        results: &[Value],
    ) -> Result<(), String> {
        if operations.len() != results.len() {
            return Err("Confirmación incompleta; conserva la cola".into());
        }
        for (op, result) in operations.iter().zip(results) {
            if result["entityId"].as_str() != Some(op.entity_id.to_string().as_str())
                || result["version"].as_u64().is_none()
                || (op.action == "song.sync" && result["revision"].as_u64().is_none())
            {
                return Err(
                    "Confirmación no corresponde a la cola; conserva los borradores".into(),
                );
            }
        }
        let tx = self.connection.transaction().map_err(error)?;
        for (op, result) in operations.iter().zip(results) {
            if op.action == "song.sync" {
                let local:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM api_local_song_ids WHERE scope=? AND song_id=?)",params![scope,op.entity_id.to_string()],|r|r.get(0)).map_err(error)?;
                if local {
                    let local_operation:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM api_local_song_queued WHERE scope=? AND operation_id=?)",params![scope,op.id.to_string()],|r|r.get(0)).map_err(error)?;
                    if local_operation {
                        tx.execute("INSERT INTO api_song_links(scope,song_id,version,revision,song) VALUES(?,?,?,?,?) ON CONFLICT(scope,song_id) DO UPDATE SET version=excluded.version,revision=excluded.revision,song=excluded.song",params![scope,op.entity_id.to_string(),result["version"].as_u64(),result["revision"].as_u64(),op.document["song"].to_string()]).map_err(error)?;
                        tx.execute(
                            "DELETE FROM api_local_song_queued WHERE scope=? AND operation_id=?",
                            params![scope, op.id.to_string()],
                        )
                        .map_err(error)?;
                    } else {
                        tx.execute("UPDATE api_song_links SET version=?,revision=? WHERE scope=? AND song_id=?",params![result["version"].as_u64(),result["revision"].as_u64(),scope,op.entity_id.to_string()]).map_err(error)?;
                    }
                }
                let raw: Option<String> = tx
                    .query_row(
                        "SELECT song FROM api_song_edits WHERE scope=? AND song_id=?",
                        params![scope, op.entity_id.to_string()],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(error)?;
                if let Some(raw) = raw {
                    let current: Value =
                        serde_json::from_str(&raw).map_err(|_| "Edición local no válida")?;
                    if current == op.document["song"] {
                        tx.execute(
                            "DELETE FROM api_song_edits WHERE scope=? AND song_id=?",
                            params![scope, op.entity_id.to_string()],
                        )
                        .map_err(error)?;
                    } else {
                        tx.execute("UPDATE api_song_edits SET base_version=?,base_revision=? WHERE scope=? AND song_id=?",params![result["version"].as_u64(),result["revision"].as_u64(),scope,op.entity_id.to_string()]).map_err(error)?;
                    }
                }
            }
            tx.execute(
                "DELETE FROM api_outbox WHERE scope=? AND id=?",
                params![scope, op.id.to_string()],
            )
            .map_err(error)?;
        }
        tx.commit().map_err(error)
    }
    pub fn read_api_documents(
        &self,
        scope: &str,
        kind: &str,
        after: &str,
        limit: usize,
    ) -> Result<Vec<Value>, String> {
        if !(1..=100).contains(&limit) {
            return Err("Límite de lectura no válido".into());
        }
        if self.api_cache_hidden(scope)? {
            return Ok(Vec::new());
        }
        let mut query=self.connection.prepare("SELECT document FROM api_cache WHERE scope=? AND kind=? AND id>? ORDER BY id LIMIT ?").map_err(error)?;
        let rows = query
            .query_map(params![scope, kind, after, limit], |row| {
                row.get::<_, String>(0)
            })
            .map_err(error)?;
        rows.map(|row| {
            serde_json::from_str(&row.map_err(error)?).map_err(|_| "Cache dañada".into())
        })
        .collect()
    }

    fn api_last_sync(&self, scope: &str) -> Result<Option<u64>, String> {
        self.connection
            .query_row(
                "SELECT completed_ms FROM api_sync_times WHERE scope=?",
                params![scope],
                |row| row.get(0),
            )
            .optional()
            .map_err(error)
    }

    fn set_api_last_sync(&self, scope: &str, time: u64) -> Result<(), String> {
        self.connection
            .execute(
                "INSERT INTO api_sync_times(scope,completed_ms) VALUES (?,?) ON CONFLICT(scope)
                 DO UPDATE SET completed_ms=MAX(completed_ms,excluded.completed_ms)",
                params![scope, time],
            )
            .map(|_| ())
            .map_err(error)
    }

    pub fn api_song_count(&self, scope: &str) -> Result<u64, String> {
        if self.api_cache_hidden(scope)? {
            return Ok(0);
        }
        self.connection
            .query_row(
                "SELECT COUNT(*) FROM api_cache WHERE scope=? AND kind='song'
                 AND COALESCE(json_extract(document,'$.document.deleted'),0)=0
                 AND json_type(document,'$.document.song')='object'",
                params![scope],
                |row| row.get(0),
            )
            .map_err(error)
    }

    pub fn quarantine_api_access(&mut self) -> Result<(), String> {
        let tx = self.connection.transaction().map_err(error)?;
        tx.execute("INSERT INTO api_revocation(id,queued_through) VALUES (1,COALESCE((SELECT MAX(sequence) FROM api_outbox),0))
            ON CONFLICT(id) DO UPDATE SET queued_through=MAX(queued_through,excluded.queued_through)",[]).map_err(error)?;
        tx.execute("UPDATE api_cursors SET snapshot=1,cursor=NULL", [])
            .map_err(error)?;
        tx.execute("DELETE FROM api_snapshot", []).map_err(error)?;
        tx.execute("DELETE FROM api_private_catalog", [])
            .map_err(error)?;
        tx.commit().map_err(error)
    }

    fn api_cache_hidden(&self, scope: &str) -> Result<bool, String> {
        self.connection.query_row(
            "SELECT EXISTS(SELECT 1 FROM api_revocation) AND COALESCE((SELECT snapshot FROM api_cursors WHERE scope=?),1)",
            [scope],|row| row.get(0),
        ).map_err(error)
    }

    pub fn api_snapshot_song_count(&self, scope: &str) -> Result<u64, String> {
        self.connection
            .query_row(
                "SELECT COUNT(*) FROM api_snapshot WHERE scope=? AND kind='song'
                 AND COALESCE(json_extract(document,'$.document.deleted'),0)=0
                 AND json_type(document,'$.document.song')='object'",
                params![scope],
                |row| row.get(0),
            )
            .map_err(error)
    }

    /// Explicit manual choice. Original drafts are never erased, including when
    /// selecting the remote version (replacement=None). Rebase uses a new UUID.
    pub fn resolve_api_pending(
        &mut self,
        scope: &str,
        old: Uuid,
        replacement: Option<(&ApiOperation, &Value)>,
    ) -> Result<(), String> {
        let encoded = replacement
            .map(|(op, draft)| {
                if op.id == old {
                    return Err("La resolución necesita otra operación UUID".to_owned());
                }
                let raw =
                    serde_json::to_string(op).map_err(|_| "Operación no válida".to_owned())?;
                if raw.len() > MAX_OPERATION_BYTES {
                    return Err("Operación demasiado grande".to_owned());
                }
                Ok((op.id.to_string(), raw, draft.to_string()))
            })
            .transpose()?;
        let tx = self.connection.transaction().map_err(error)?;
        let local_operation:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM api_local_song_queued WHERE scope=? AND operation_id=?)",params![scope,old.to_string()],|r|r.get(0)).map_err(error)?;
        if replacement.is_none() {
            let raw: Option<String> = tx
                .query_row(
                    "SELECT operation FROM api_outbox WHERE scope=? AND id=?",
                    params![scope, old.to_string()],
                    |r| r.get(0),
                )
                .optional()
                .map_err(error)?;
            if let Some(raw) = raw {
                let op: ApiOperation =
                    serde_json::from_str(&raw).map_err(|_| "Operación pendiente no válida")?;
                if op.action == "song.sync" {
                    if local_operation {
                        tx.execute("INSERT INTO api_local_song_suppressed(scope,song_id,song) VALUES(?,?,?) ON CONFLICT(scope,song_id) DO UPDATE SET song=excluded.song",params![scope,op.entity_id.to_string(),op.document["song"].to_string()]).map_err(error)?;
                    }
                    let edit: Option<String> = tx
                        .query_row(
                            "SELECT song FROM api_song_edits WHERE scope=? AND song_id=?",
                            params![scope, op.entity_id.to_string()],
                            |r| r.get(0),
                        )
                        .optional()
                        .map_err(error)?;
                    if let Some(edit) = edit {
                        let current: Value =
                            serde_json::from_str(&edit).map_err(|_| "Edición local no válida")?;
                        if current == op.document["song"] {
                            tx.execute(
                                "DELETE FROM api_song_edits WHERE scope=? AND song_id=?",
                                params![scope, op.entity_id.to_string()],
                            )
                            .map_err(error)?;
                        }
                    }
                }
            }
        }
        if local_operation {
            tx.execute(
                "DELETE FROM api_local_song_queued WHERE scope=? AND operation_id=?",
                params![scope, old.to_string()],
            )
            .map_err(error)?;
            if let Some((op, _)) = replacement {
                tx.execute(
                    "INSERT INTO api_local_song_queued(scope,operation_id) VALUES(?,?)",
                    params![scope, op.id.to_string()],
                )
                .map_err(error)?;
            }
        }
        if tx
            .execute(
                "DELETE FROM api_outbox WHERE scope=? AND id=?",
                params![scope, old.to_string()],
            )
            .map_err(error)?
            != 1
        {
            return Err("Operación pendiente no encontrada".into());
        }
        if let Some((id, raw, draft)) = encoded {
            tx.execute(
                "INSERT INTO api_outbox(scope,id,operation,draft) VALUES(?,?,?,?)",
                params![scope, id, raw, draft],
            )
            .map_err(error)?;
            tx.execute(
                "INSERT INTO api_drafts(scope,id,draft) VALUES(?,?,?)",
                params![scope, id, draft],
            )
            .map_err(error)?;
        }
        tx.execute(
            "DELETE FROM api_blocked_operations WHERE id=?",
            [old.to_string()],
        )
        .map_err(error)?;
        tx.commit().map_err(error)
    }

    pub fn api_position(&self, scope: &str) -> Result<(Option<String>, bool), String> {
        Ok(self
            .connection
            .query_row(
                "SELECT cursor,snapshot FROM api_cursors WHERE scope=?",
                [scope],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(error)?
            .unwrap_or((None, true)))
    }
    pub fn reset_api_snapshot(&mut self, scope: &str) -> Result<(), String> {
        let tx = self.connection.transaction().map_err(error)?;
        tx.execute("DELETE FROM api_snapshot WHERE scope=?", [scope])
            .map_err(error)?;
        tx.execute("DELETE FROM api_cursors WHERE scope=?", [scope])
            .map_err(error)?;
        tx.commit().map_err(error)
    }
    pub fn accept_api_page(
        &mut self,
        scope: &str,
        page: &Value,
        snapshot: bool,
    ) -> Result<(), String> {
        let documents = page["documents"]
            .as_array()
            .ok_or("Respuesta de sincronización no válida")?;
        let cursor = page["cursor"].as_str().ok_or("Cursor no válido")?;
        let complete = page["complete"].as_bool().ok_or("Página no válida")?;
        if documents.len() > 100 || cursor.len() > 4096 {
            return Err("Página excede límites".into());
        }
        let tx = self.connection.transaction().map_err(error)?;
        for doc in documents {
            let kind = doc["entityType"].as_str().ok_or("Entidad no válida")?;
            let id = doc["document"]["id"]
                .as_str()
                .or_else(|| doc["entityId"].as_str())
                .ok_or("Identificador no válido")?;
            let sql = if snapshot {
                "INSERT INTO api_snapshot(scope,kind,id,document) VALUES(?,?,?,?) ON CONFLICT(scope,kind,id) DO UPDATE SET document=excluded.document"
            } else {
                "INSERT INTO api_cache(scope,kind,id,document) VALUES(?,?,?,?) ON CONFLICT(scope,kind,id) DO UPDATE SET document=excluded.document"
            };
            // Tombstones stay in the cache; neither history nor local drafts are deleted.
            tx.execute(sql, params![scope, kind, id, doc.to_string()])
                .map_err(error)?;
        }
        if snapshot && complete {
            tx.execute("DELETE FROM api_cache WHERE scope=?", [scope])
                .map_err(error)?;
            tx.execute(
                "INSERT INTO api_cache SELECT * FROM api_snapshot WHERE scope=?",
                [scope],
            )
            .map_err(error)?;
            tx.execute("DELETE FROM api_snapshot WHERE scope=?", [scope])
                .map_err(error)?;
        }
        tx.execute("INSERT INTO api_cursors(scope,cursor,snapshot) VALUES(?,?,?) ON CONFLICT(scope) DO UPDATE SET cursor=excluded.cursor,snapshot=excluded.snapshot",params![scope,cursor,snapshot && !complete]).map_err(error)?;
        tx.commit().map_err(error)
    }
}

#[derive(Clone, Copy)]
pub enum SyncTrigger {
    Open,
    Save,
    Reconnect,
    ForegroundTick,
}
/// Lifecycle signals from native adapters. Save follows the local transaction;
/// reconnect/foreground never reuse authorization without a server check.
#[derive(Clone, Copy)]
pub enum SyncSignal {
    Save,
    Reconnect,
    Foreground(bool),
}

#[derive(Clone, Debug)]
pub struct SyncReport {
    pub phase: &'static str,
    pub message: String,
    pub last_sync_ms: Option<u64>,
    pub downloaded_songs: Option<u64>,
    pub total_songs: Option<u64>,
    pub needs_authentication: bool,
}

impl SyncReport {
    pub fn download_message(downloaded_songs: Option<u64>, total_songs: Option<u64>) -> String {
        match (downloaded_songs, total_songs) {
            (Some(downloaded), Some(total)) if total > 0 => {
                format!("Descargando cancionero: {downloaded} de {total} canciones")
            }
            _ => "Descargando cancionero y repertorios".into(),
        }
    }
}

enum CycleError {
    Reauthorize,
    Message(String),
}

impl From<String> for CycleError {
    fn from(message: String) -> Self {
        Self::Message(message)
    }
}

pub type ApiSyncTask = (
    tokio::sync::mpsc::Sender<SyncSignal>,
    tokio::sync::watch::Receiver<SyncReport>,
    tokio::task::JoinHandle<Result<(), String>>,
);

/// Adapter lifecycle: call Open/Save/Reconnect immediately and ForegroundTick
/// from the foreground timer. Suspended/background instances perform no traffic.
pub struct ApiSync {
    client: ApiClient,
    gate: SyncGate,
    schedule: Mutex<(Instant, u32)>,
    workspace: Uuid,
    user: Uuid,
    band: Option<Uuid>,
}
impl ApiSync {
    pub fn new(client: ApiClient, workspace: Uuid, user: Uuid, band: Option<Uuid>) -> Self {
        Self {
            client,
            gate: SyncGate::default(),
            schedule: Mutex::new((Instant::now(), 0)),
            workspace,
            user,
            band,
        }
    }
    /// Own connection: waiting for HTTPS must not hold an editor's store mutex.
    /// Dropping the sender stops the loop; aborting the task releases the gate.
    pub fn spawn(
        self: std::sync::Arc<Self>,
        path: std::path::PathBuf,
        foreground: bool,
    ) -> ApiSyncTask {
        let (sender, mut signals) = tokio::sync::mpsc::channel(16);
        let (status, reports) = tokio::sync::watch::channel(SyncReport {
            phase: "waiting",
            message: "Esperando sincronización".into(),
            last_sync_ms: None,
            downloaded_songs: None,
            total_songs: None,
            needs_authentication: false,
        });
        let task = tokio::spawn(async move {
            let mut store = SongbookStore::open(&path)?;
            let previous_sync = store.api_last_sync(&self.scope())?;
            status.send_modify(|current| current.last_sync_ms = previous_sync);
            let mut foreground = foreground;
            if self
                .report_cycle(&mut store, SyncTrigger::Open, foreground, &status)
                .await
            {
                return Ok(());
            }
            let mut timer = tokio::time::interval(FOREGROUND_INTERVAL);
            timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            loop {
                let trigger = tokio::select! {
                    biased;
                    signal=signals.recv()=>match signal {
                        None=>return Ok(()),
                        Some(SyncSignal::Save)=>SyncTrigger::Save,
                        Some(SyncSignal::Reconnect)=>SyncTrigger::Reconnect,
                        Some(SyncSignal::Foreground(active))=>{foreground=active;SyncTrigger::Open},
                    },
                    _=timer.tick()=>SyncTrigger::ForegroundTick,
                };
                if self
                    .report_cycle(&mut store, trigger, foreground, &status)
                    .await
                {
                    return Ok(());
                }
            }
        });
        (sender, reports, task)
    }

    pub fn scope(&self) -> String {
        format!(
            "{}:{}:{}",
            self.workspace,
            self.user,
            self.band.map(|v| v.to_string()).unwrap_or_default()
        )
    }
    async fn report_cycle(
        &self,
        store: &mut SongbookStore,
        trigger: SyncTrigger,
        foreground: bool,
        status: &tokio::sync::watch::Sender<SyncReport>,
    ) -> bool {
        let update = |phase,
                      message: &str,
                      downloaded_songs: Option<u64>,
                      total_songs: Option<u64>,
                      needs_authentication: bool| {
            status.send_modify(|current| {
                current.phase = phase;
                current.message = message.to_owned();
                current.downloaded_songs = downloaded_songs;
                current.total_songs = total_songs;
                current.needs_authentication = needs_authentication;
            });
        };
        match self.trigger(store, trigger, foreground, &update).await {
            Ok(None) if !foreground => {
                update(
                    "offline",
                    "Trabajo local sin sincronización en segundo plano",
                    None,
                    None,
                    false,
                );
                false
            }
            Ok(None) => false,
            Ok(Some((false, downloaded, total))) => {
                update(
                    "download",
                    &SyncReport::download_message(downloaded, total),
                    downloaded,
                    total,
                    false,
                );
                false
            }
            Ok(Some((true, downloaded, _total))) => {
                let timestamp = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .ok()
                    .and_then(|time| u64::try_from(time.as_millis()).ok());
                if let Some(time) = timestamp {
                    if let Err(error) = store.set_api_last_sync(&self.scope(), time) {
                        update("error", &error, None, None, false);
                        return false;
                    }
                }
                status.send_modify(|current| {
                    current.phase = "complete";
                    current.message = "Sincronizado".into();
                    current.last_sync_ms = timestamp;
                    current.downloaded_songs = downloaded;
                    current.total_songs = None;
                    current.needs_authentication = false;
                });
                false
            }
            Err(CycleError::Reauthorize) => {
                let message = store.quarantine_api_access().err().unwrap_or_else(|| {
                    "Sesión revocada o caducada; vuelve a iniciar sesión".into()
                });
                update("reauthorize", &message, None, None, true);
                true
            }
            Err(CycleError::Message(error)) => {
                update("error", &error, None, None, false);
                false
            }
        }
    }

    async fn trigger(
        &self,
        store: &mut SongbookStore,
        trigger: SyncTrigger,
        foreground: bool,
        update: &(impl Fn(&'static str, &str, Option<u64>, Option<u64>, bool) + Sync),
    ) -> Result<Option<(bool, Option<u64>, Option<u64>)>, CycleError> {
        if !foreground {
            return Ok(None);
        }
        let Some(_lease) = self.gate.try_start() else {
            return Ok(None);
        };
        {
            let schedule = self.schedule.lock().map_err(|_| {
                CycleError::Message("Estado de sincronización no disponible".into())
            })?;
            if Instant::now() < schedule.0
                && (schedule.1 > 0 || matches!(trigger, SyncTrigger::ForegroundTick))
            {
                return Ok(None);
            }
        }
        let result = self.cycle(store, update).await;
        let mut schedule = self
            .schedule
            .lock()
            .map_err(|_| CycleError::Message("Estado de sincronización no disponible".into()))?;
        if result.is_ok() {
            *schedule = (Instant::now() + FOREGROUND_INTERVAL, 0);
        } else {
            let attempt = schedule.1;
            schedule.1 = attempt.saturating_add(1);
            schedule.0 = Instant::now() + retry_delay(attempt, Uuid::new_v4().as_u128() as u64);
        }
        result.map(Some)
    }
    async fn cycle(
        &self,
        store: &mut SongbookStore,
        update: &(impl Fn(&'static str, &str, Option<u64>, Option<u64>, bool) + Sync),
    ) -> Result<(bool, Option<u64>, Option<u64>), CycleError> {
        let map_api_failure = |err: ApiFailure, download: bool| match err {
            ApiFailure::Reauthorize => CycleError::Reauthorize,
            _ if download => CycleError::Message(
                "Error al descargar el cancionero; se conserva la copia local".to_owned(),
            ),
            _ => CycleError::Message(
                "Sincronización pendiente; revisa conexión y autorización sin descartar borradores"
                    .to_owned(),
            ),
        };
        update("authentication", "Verificando sesión", None, None, false);
        let actor = self
            .client
            .profile()
            .await
            .map_err(|e| map_api_failure(e, false))?;
        if actor["userId"].as_str() != Some(self.user.to_string().as_str())
            || actor["workspaceId"].as_str() != Some(self.workspace.to_string().as_str())
        {
            return Err(CycleError::Message(
                "La sesión no corresponde a esta cola local".into(),
            ));
        }
        let scope = self.scope();
        let operations = store.api_operations(&scope, false)?;
        let mut conflict = false;
        let mut rejected: Option<ApiFailure> = None;
        if !operations.is_empty() {
            update("apply", "Enviando cambios locales", None, None, false);
            match self.client.push(&operations).await {
                Ok(result) => {
                    let results = result["results"].as_array().ok_or_else(|| {
                        CycleError::Message("Confirmación incompleta; conserva la cola".into())
                    })?;
                    if results.len() != operations.len() {
                        return Err(CycleError::Message(
                            "Confirmación incompleta; conserva la cola".into(),
                        ));
                    }
                    for (operation, result) in operations.iter().zip(results) {
                        if result["entityId"].as_str()
                            != Some(operation.entity_id.to_string().as_str())
                            || result["version"].as_u64().is_none()
                        {
                            return Err(CycleError::Message(
                                "Confirmación no corresponde a la cola; conserva los borradores"
                                    .into(),
                            ));
                        }
                    }
                    store.acknowledge_api_results(&scope, &operations, results)?;
                }
                Err(ApiFailure::Conflict) => {
                    if operations.len() == 1
                        && must_quarantine_rejected_write(&operations[0].action)
                    {
                        store.block_api_operation(operations[0].id)?;
                    }
                    conflict = true;
                }
                Err(
                    e @ (ApiFailure::Forbidden | ApiFailure::Response | ApiFailure::InvalidRequest),
                ) => {
                    if matches!(e, ApiFailure::Forbidden)
                        && operations.len() == 1
                        && must_quarantine_rejected_write(&operations[0].action)
                    {
                        store.block_api_operation(operations[0].id)?;
                    }
                    rejected = Some(e);
                }
                Err(e) => return Err(map_api_failure(e, false)),
            }
        }
        // A rejected write must not prevent downloading the remote state needed
        // for manual reconciliation. The original operation/draft remain intact.
        // Bounded cycle: persisted pages resume after interruption/reopening.
        let mut complete = false;
        let mut last_downloaded: Option<u64> = None;
        let mut last_total: Option<u64> = None;
        let max_pages = if store.api_position(&scope)?.1 {
            100
        } else {
            20
        };
        for _ in 0..max_pages {
            let (cursor, snapshot) = store.api_position(&scope)?;
            let message = SyncReport::download_message(last_downloaded, last_total);
            update("download", &message, last_downloaded, last_total, false);
            match self
                .client
                .pull(self.band, cursor.as_deref(), snapshot)
                .await
            {
                Ok(page) => {
                    let total_songs = page["totalSongs"].as_u64().filter(|&n| n > 0);
                    store.accept_api_page(&scope, &page, snapshot)?;
                    let page_complete = page["complete"] == true;
                    let downloaded = if snapshot {
                        if page_complete {
                            Some(store.api_song_count(&scope)?)
                        } else {
                            Some(store.api_snapshot_song_count(&scope)?)
                        }
                    } else {
                        None
                    };
                    last_downloaded = downloaded;
                    last_total = total_songs;
                    let msg = SyncReport::download_message(downloaded, total_songs);
                    update("download", &msg, downloaded, total_songs, false);
                    if page_complete {
                        complete = true;
                        break;
                    }
                }
                Err(ApiFailure::Conflict) => {
                    store.reset_api_snapshot(&scope)?;
                    return Err(CycleError::Message(
                        "Visibilidad o snapshot cambiado; recuperación pendiente".into(),
                    ));
                }
                Err(e) => return Err(map_api_failure(e, true)),
            }
        }
        if conflict {
            return Err(CycleError::Message("Conflicto pendiente de resolución manual; estado remoto descargado sin descartar el borrador".into()));
        }
        if let Some(reason) = rejected {
            return Err(CycleError::Message(match reason {
                ApiFailure::Forbidden => "Operación pendiente rechazada por permisos o refuerzo requerido; estado remoto actualizado y borrador conservado".into(),
                _ => "Operación pendiente rechazada por datos inválidos; revisa Pendientes sin perder el borrador".into(),
            }));
        }
        let available = if complete {
            Some(store.api_song_count(&scope)?)
        } else {
            last_downloaded
        };
        Ok((complete, available, last_total))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn background_lifecycle_stops_cleanly_without_network_or_credentials_activation() {
        let client = ApiClient::new("https://unused.invalid/v1", "a".repeat(64)).unwrap();
        let driver =
            std::sync::Arc::new(ApiSync::new(client, Uuid::new_v4(), Uuid::new_v4(), None));
        let (signals, mut reports, task) = driver.spawn(":memory:".into(), false);
        reports
            .wait_for(|report| report.phase == "offline")
            .await
            .unwrap();
        assert_eq!(reports.borrow().phase, "offline");
        assert_eq!(reports.borrow().last_sync_ms, None);
        signals.send(SyncSignal::Save).await.unwrap();
        signals.send(SyncSignal::Reconnect).await.unwrap();
        drop(signals);
        task.await.unwrap().unwrap();
    }

    #[test]
    fn manual_rebase_is_atomic_and_retains_original_draft() {
        let mut db = SongbookStore::open(std::path::Path::new(":memory:")).unwrap();
        let op = ApiOperation {
            id: Uuid::new_v4(),
            action: "song.propose".into(),
            entity_id: Uuid::new_v4(),
            base_version: 0,
            document: serde_json::json!({}),
        };
        db.queue_api("scope", &op, &serde_json::json!({"draft":"original"}))
            .unwrap();
        let replacement = ApiOperation {
            id: Uuid::new_v4(),
            base_version: 2,
            ..op.clone()
        };
        db.connection.execute_batch("CREATE TRIGGER reject_resolution BEFORE INSERT ON api_outbox BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;").unwrap();
        assert!(db
            .resolve_api_pending("scope", op.id, Some((&replacement, &serde_json::json!({}))))
            .is_err());
        assert_eq!(db.api_pending("scope").unwrap()[0].id, op.id);
        db.connection
            .execute_batch("DROP TRIGGER reject_resolution")
            .unwrap();
        db.resolve_api_pending(
            "scope",
            op.id,
            Some((&replacement, &serde_json::json!({"draft":"rebased"}))),
        )
        .unwrap();
        assert_eq!(db.api_pending("scope").unwrap()[0].id, replacement.id);
        db.resolve_api_pending("scope", replacement.id, None)
            .unwrap();
        assert!(db.api_pending("scope").unwrap().is_empty());
        assert_eq!(
            db.connection
                .query_row("SELECT count(*) FROM api_drafts", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            2
        );
    }

    #[test]
    fn revocation_quarantines_existing_operations_without_discarding_the_draft() {
        let mut db = SongbookStore::open(std::path::Path::new(":memory:")).unwrap();
        let op = ApiOperation {
            id: Uuid::new_v4(),
            action: "song.propose".into(),
            entity_id: Uuid::new_v4(),
            base_version: 0,
            document: serde_json::json!({}),
        };
        db.queue_api("scope", &op, &serde_json::json!({"draft":"recoverable"}))
            .unwrap();
        db.quarantine_api_access().unwrap();
        assert_eq!(db.api_pending("scope").unwrap()[0].id, op.id);
        assert!(db.api_operations("scope", false).unwrap().is_empty());
        let mut replacement = op.clone();
        replacement.id = Uuid::new_v4();
        db.resolve_api_pending(
            "scope",
            op.id,
            Some((&replacement, &serde_json::json!({"draft":"reviewed"}))),
        )
        .unwrap();
        assert_eq!(
            db.api_operations("scope", false).unwrap()[0].id,
            replacement.id
        );
        db.block_api_operation(replacement.id).unwrap();
        let unrelated = ApiOperation {
            id: Uuid::new_v4(),
            action: "catalog.variant.write".into(),
            ..replacement.clone()
        };
        db.queue_api(
            "scope",
            &unrelated,
            &serde_json::json!({"draft":"other variant"}),
        )
        .unwrap();
        assert_eq!(
            db.api_operations("scope", false).unwrap()[0].id,
            unrelated.id
        );
        assert!(db
            .api_pending("scope")
            .unwrap()
            .iter()
            .any(|op| op.id == replacement.id));
        db.resolve_api_pending("scope", replacement.id, None)
            .unwrap();
        assert!(db
            .api_drafts("scope", "")
            .unwrap()
            .iter()
            .any(|value| value["draft"]["draft"] == "reviewed"));
    }

    #[test]
    fn interrupted_snapshot_never_replaces_cache_or_pending_drafts() {
        let mut db = SongbookStore::open(std::path::Path::new(":memory:")).unwrap();
        let op = ApiOperation {
            id: Uuid::new_v4(),
            action: "song.propose".into(),
            entity_id: Uuid::new_v4(),
            base_version: 0,
            document: serde_json::json!({}),
        };
        db.queue_api("scope", &op, &serde_json::json!({"draft":"recoverable"}))
            .unwrap();
        let page = serde_json::json!({"cursor":"first","complete":false,"documents":[{"entityType":"song","document":{"id":"song"}}]});
        db.accept_api_page("scope", &page, true).unwrap();
        assert_eq!(
            db.api_position("scope").unwrap(),
            (Some("first".into()), true)
        );
        assert_eq!(
            db.connection
                .query_row("SELECT count(*) FROM api_cache", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            0
        );
        assert!(db
            .accept_api_page(
                "scope",
                &serde_json::json!({"cursor":"bad","complete":true,"documents":[{}]}),
                true
            )
            .is_err());
        assert_eq!(
            db.api_position("scope").unwrap().0.as_deref(),
            Some("first")
        );
        db.reset_api_snapshot("scope").unwrap();
        assert_eq!(db.api_pending("scope").unwrap()[0].id, op.id);
        assert!(db.api_pending("other").unwrap().is_empty());
        assert!(db.queue_api("other", &op, &serde_json::json!({})).is_err());
        db.accept_api_page("scope",&serde_json::json!({"cursor":"last","complete":true,"documents":[{"entityType":"song","document":{"id":"new"}}]}),true).unwrap();
        assert!(!db.api_position("scope").unwrap().1);
        assert_eq!(
            db.connection
                .query_row("SELECT count(*) FROM api_cache", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            1
        );
        db.acknowledge_api("scope", &[op]).unwrap();
        assert_eq!(
            db.connection
                .query_row("SELECT count(*) FROM api_drafts", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            1
        );
    }
}

#[cfg(test)]
mod product_batch_tests {
    use super::*;
    #[test]
    fn editing_seen_shared_song_stages_revision_and_rejects_stale_editor() {
        let mut db = SongbookStore::open(std::path::Path::new(":memory:")).unwrap();
        let id = Uuid::new_v4();
        let original = serde_json::json!({"id":id,"title":"Original","author":"","slides":[{"id":Uuid::new_v4(),"body":"Letra"}],"chords":""});
        db.accept_api_page("church",&serde_json::json!({"cursor":"c","complete":true,"documents":[{"entityType":"song","document":{"id":id,"version":4,"revision":3,"song":original}}]}),true).unwrap();
        let mut edited = original.clone();
        edited["title"] = serde_json::json!("Editada");
        let mut stale = original.clone();
        stale["title"] = serde_json::json!("Antigua");
        assert!(db
            .stage_seen_shared_song("church", &edited, Some(&stale))
            .is_err());
        assert!(db.shared_song_edits("church").unwrap().is_empty());
        assert!(db
            .stage_seen_shared_song("church", &edited, Some(&original))
            .unwrap());
        assert_eq!(
            db.shared_song_edits("church").unwrap(),
            vec![edited.clone()]
        );
        db.queue_shared_song_edits("church").unwrap();
        let op = db.api_pending("church").unwrap();
        assert_eq!(op[0].base_version, 4);
        assert_eq!(op[0].document["baseRevision"], 3);
    }
    #[test]
    fn local_songbook_sync_tracks_acknowledged_versions_without_duplicate_creates() {
        let mut db = SongbookStore::open(std::path::Path::new(":memory:")).unwrap();
        let id = Uuid::new_v4();
        let song = serde_json::json!({"id":id,"title":"Local","author":"","slides":[{"id":Uuid::new_v4(),"body":"Letra"}],"chords":""});
        assert_eq!(
            db.queue_local_songbook("church-a", std::slice::from_ref(&song))
                .unwrap(),
            1
        );
        let first = db.api_pending("church-a").unwrap();
        assert_eq!(first[0].base_version, 0);
        assert!(first[0].document["baseRevision"].is_null());
        db.acknowledge_api_results(
            "church-a",
            &first,
            &[serde_json::json!({"entityId":id,"version":1,"revision":1})],
        )
        .unwrap();
        assert_eq!(
            db.queue_local_songbook("church-a", std::slice::from_ref(&song))
                .unwrap(),
            0
        );
        let mut edited = song.clone();
        edited["title"] = serde_json::json!("Local editada");
        assert_eq!(
            db.queue_local_songbook("church-a", std::slice::from_ref(&edited))
                .unwrap(),
            1
        );
        let pending = db.api_pending("church-a").unwrap();
        assert_eq!(pending[0].base_version, 1);
        assert_eq!(pending[0].document["baseRevision"], 1);
        assert_eq!(
            db.queue_local_songbook("church-b", std::slice::from_ref(&song))
                .unwrap(),
            1
        );
        db.accept_api_page("church-c",&serde_json::json!({"cursor":"c","complete":true,"documents":[{"entityType":"song","document":{"id":id,"song":song}}]}),true).unwrap();
        let fresh = serde_json::json!({"id":Uuid::new_v4(),"title":"Otro","author":"","slides":[{"id":Uuid::new_v4(),"body":"Letra"}],"chords":""});
        assert!(db.queue_local_songbook("church-c", &[fresh, song]).is_err());
        assert!(db.api_pending("church-c").unwrap().is_empty());
    }
    #[test]
    fn identical_local_and_shared_song_is_not_a_conflict_or_upload() {
        let mut db = SongbookStore::open(std::path::Path::new(":memory:")).unwrap();
        let id = Uuid::new_v4();
        let song = serde_json::json!({"id":id,"title":"Igual","author":"","slides":[{"id":Uuid::new_v4(),"body":"Letra"}],"chords":""});
        db.accept_api_page("church",&serde_json::json!({"cursor":"c","complete":true,"documents":[{"entityType":"song","document":{"id":id,"version":1,"revision":1,"song":song}}]}),true).unwrap();
        assert_eq!(
            db.queue_local_songbook("church", std::slice::from_ref(&song))
                .unwrap(),
            0
        );
        assert!(db.api_pending("church").unwrap().is_empty());
    }
    #[test]
    fn shared_edit_does_not_reupload_an_unchanged_older_local_copy() {
        let mut db = SongbookStore::open(std::path::Path::new(":memory:")).unwrap();
        let id = Uuid::new_v4();
        let local = serde_json::json!({"id":id,"title":"Local","author":"","slides":[{"id":Uuid::new_v4(),"body":"Letra"}],"chords":""});
        db.queue_local_songbook("church", std::slice::from_ref(&local))
            .unwrap();
        let initial = db.api_pending("church").unwrap();
        db.acknowledge_api_results(
            "church",
            &initial,
            &[serde_json::json!({"entityId":id,"version":1,"revision":1})],
        )
        .unwrap();
        let mut shared = local.clone();
        shared["title"] = serde_json::json!("Editada en biblioteca compartida");
        db.save_shared_song_edit("church", id, &shared, 1, Some(1))
            .unwrap();
        db.queue_shared_song_edits("church").unwrap();
        let update = db.api_pending("church").unwrap();
        db.acknowledge_api_results(
            "church",
            &update,
            &[serde_json::json!({"entityId":id,"version":2,"revision":2})],
        )
        .unwrap();
        assert_eq!(
            db.queue_local_songbook("church", std::slice::from_ref(&local))
                .unwrap(),
            0
        );
    }
    #[test]
    fn rebasing_local_operation_preserves_identity_without_duplicate_upload() {
        let mut db = SongbookStore::open(std::path::Path::new(":memory:")).unwrap();
        let id = Uuid::new_v4();
        let local = serde_json::json!({"id":id,"title":"Local","author":"","slides":[{"id":Uuid::new_v4(),"body":"Letra"}],"chords":""});
        db.queue_local_songbook("church", std::slice::from_ref(&local))
            .unwrap();
        let first = db.api_pending("church").unwrap().remove(0);
        let replacement = ApiOperation {
            id: Uuid::new_v4(),
            base_version: 2,
            document: serde_json::json!({"song":local,"baseRevision":2}),
            ..first.clone()
        };
        db.resolve_api_pending(
            "church",
            first.id,
            Some((&replacement, &replacement.document)),
        )
        .unwrap();
        db.acknowledge_api_results(
            "church",
            std::slice::from_ref(&replacement),
            &[serde_json::json!({"entityId":id,"version":3,"revision":3})],
        )
        .unwrap();
        assert_eq!(
            db.queue_local_songbook("church", std::slice::from_ref(&local))
                .unwrap(),
            0
        );
    }
    #[test]
    fn choosing_remote_removes_active_overlay_but_preserves_recoverable_draft() {
        let mut db = SongbookStore::open(std::path::Path::new(":memory:")).unwrap();
        let id = Uuid::new_v4();
        let edit = serde_json::json!({"id":id,"title":"Borrador","author":"","slides":[{"id":Uuid::new_v4(),"body":"Letra"}],"chords":""});
        db.save_shared_song_edit("church", id, &edit, 1, Some(1))
            .unwrap();
        db.queue_shared_song_edits("church").unwrap();
        let op = db.api_pending("church").unwrap().remove(0);
        db.resolve_api_pending("church", op.id, None).unwrap();
        assert!(db.shared_song_edits("church").unwrap().is_empty());
        assert_eq!(db.api_drafts("church", "").unwrap().len(), 1);
    }
    #[test]
    fn choosing_remote_does_not_resend_same_local_song_on_next_sync() {
        let mut db = SongbookStore::open(std::path::Path::new(":memory:")).unwrap();
        let id = Uuid::new_v4();
        let local = serde_json::json!({"id":id,"title":"Local","author":"","slides":[{"id":Uuid::new_v4(),"body":"Letra"}],"chords":""});
        db.queue_local_songbook("church", std::slice::from_ref(&local))
            .unwrap();
        let op = db.api_pending("church").unwrap().remove(0);
        db.resolve_api_pending("church", op.id, None).unwrap();
        assert_eq!(
            db.queue_local_songbook("church", std::slice::from_ref(&local))
                .unwrap(),
            0
        );
        assert!(db.api_pending("church").unwrap().is_empty());
        assert_eq!(db.api_drafts("church", "").unwrap().len(), 1);
    }
    #[test]
    fn shared_song_edits_are_scoped_durable_and_only_queued_explicitly() {
        let mut db = SongbookStore::open(std::path::Path::new(":memory:")).unwrap();
        let song = Uuid::new_v4();
        let first = serde_json::json!({"id":song,"title":"Primera edición"});
        let second = serde_json::json!({"id":song,"title":"Edición posterior"});
        db.save_shared_song_edit("church-a", song, &first, 3, Some(2))
            .unwrap();
        assert!(db.api_pending("church-a").unwrap().is_empty());
        assert!(db.shared_song_edits("church-b").unwrap().is_empty());
        db.save_shared_song_edit("church-a", song, &second, 5, Some(4))
            .unwrap();
        let queued = db.queue_shared_song_edits("church-a").unwrap();
        assert_eq!(queued, 1);
        let pending = db.api_pending("church-a").unwrap();
        assert_eq!(pending[0].action, "song.sync");
        assert_eq!(pending[0].base_version, 3);
        assert_eq!(pending[0].document["baseRevision"], 2);
        assert_eq!(pending[0].document["song"], second);
        assert_eq!(db.queue_shared_song_edits("church-a").unwrap(), 0);
        assert!(db
            .acknowledge_api_results(
                "church-a",
                &pending,
                &[serde_json::json!({"entityId":song,"version":4})]
            )
            .is_err());
        assert_eq!(db.api_pending("church-a").unwrap().len(), 1);
        let newer = serde_json::json!({"id":song,"title":"Cambio durante envío"});
        db.save_shared_song_edit("church-a", song, &newer, 3, Some(2))
            .unwrap();
        db.acknowledge_api_results(
            "church-a",
            &pending,
            &[serde_json::json!({"entityId":song,"version":4,"revision":3})],
        )
        .unwrap();
        assert_eq!(
            db.shared_song_edits("church-a").unwrap(),
            vec![newer.clone()]
        );
        assert_eq!(db.queue_shared_song_edits("church-a").unwrap(), 1);
        let next = db.api_pending("church-a").unwrap();
        assert_eq!(next[0].base_version, 4);
        assert_eq!(next[0].document["baseRevision"], 3);
        db.acknowledge_api_results(
            "church-a",
            &next,
            &[serde_json::json!({"entityId":song,"version":5,"revision":4})],
        )
        .unwrap();
        assert!(db.shared_song_edits("church-a").unwrap().is_empty());
    }
    #[test]
    fn publications_and_confirmations_are_sent_alone_and_keep_other_pending_operations() {
        let mut db = SongbookStore::open(std::path::Path::new(":memory:")).unwrap();
        let make = |action: &str| ApiOperation {
            id: Uuid::new_v4(),
            entity_id: Uuid::new_v4(),
            action: action.into(),
            base_version: 0,
            document: serde_json::json!({}),
        };
        let first = make("song.propose");
        let publish = make("setlist.publish");
        let confirm = make("performance.confirm");
        for op in [&first, &publish, &confirm] {
            db.queue_api("scope", op, &serde_json::json!({})).unwrap();
        }
        assert_eq!(db.api_pending("scope").unwrap().len(), 1);
        db.acknowledge_api("scope", &[first]).unwrap();
        assert_eq!(db.api_pending("scope").unwrap()[0].id, publish.id);
        db.acknowledge_api("scope", &[publish]).unwrap();
        assert_eq!(db.api_pending("scope").unwrap()[0].id, confirm.id);
    }
    #[test]
    fn snapshot_progress_tracks_downloaded_songs_and_handles_missing_total() {
        let mut db = SongbookStore::open(std::path::Path::new(":memory:")).unwrap();
        let song1 = Uuid::new_v4();
        let song2 = Uuid::new_v4();
        let page1 = serde_json::json!({
            "cursor": "c1",
            "complete": false,
            "totalSongs": 2,
            "documents": [{
                "entityType": "song",
                "document": { "id": song1, "deleted": false, "song": { "id": song1, "title": "Uno" } }
            }, {
                "entityType": "song",
                "document": { "id": Uuid::new_v4(), "deleted": true, "song": { "id": Uuid::new_v4(), "title": "Borrada" } }
            }]
        });
        db.accept_api_page("scope", &page1, true).unwrap();
        assert_eq!(db.api_snapshot_song_count("scope").unwrap(), 1);
        assert_eq!(
            SyncReport::download_message(Some(1), page1["totalSongs"].as_u64()),
            "Descargando cancionero: 1 de 2 canciones"
        );
        let without_total = serde_json::json!({"cursor": "c2", "complete": false, "documents": []});
        assert_eq!(
            SyncReport::download_message(Some(1), without_total["totalSongs"].as_u64()),
            "Descargando cancionero y repertorios"
        );
        let page2 = serde_json::json!({
            "cursor": "c3",
            "complete": true,
            "totalSongs": 2,
            "documents": [{
                "entityType": "song",
                "document": { "id": song2, "deleted": false, "song": { "id": song2, "title": "Dos" } }
            }]
        });
        db.accept_api_page("scope", &page2, true).unwrap();
        assert_eq!(db.api_song_count("scope").unwrap(), 2);
        assert_eq!(db.api_snapshot_song_count("scope").unwrap(), 0);
    }
    #[test]
    fn interrupted_snapshot_preserves_existing_songbook_cache_for_offline_use() {
        let mut db = SongbookStore::open(std::path::Path::new(":memory:")).unwrap();
        let existing_id = Uuid::new_v4();
        let existing = serde_json::json!({
            "cursor": "done",
            "complete": true,
            "documents": [{
                "entityType": "song",
                "document": { "id": existing_id, "version": 1, "revision": 1, "deleted": false, "song": { "id": existing_id, "title": "Existente" } }
            }]
        });
        db.accept_api_page("scope", &existing, true).unwrap();
        assert_eq!(db.api_song_count("scope").unwrap(), 1);
        let partial = serde_json::json!({
            "cursor": "next-1",
            "complete": false,
            "documents": [{
                "entityType": "song",
                "document": { "id": Uuid::new_v4(), "version": 1, "revision": 1, "deleted": false, "song": { "id": Uuid::new_v4(), "title": "Parcial" } }
            }]
        });
        db.accept_api_page("scope", &partial, true).unwrap();
        assert_eq!(db.api_song_count("scope").unwrap(), 1);
        assert_eq!(
            db.read_api_documents("scope", "song", "", 10).unwrap()[0]["document"]["id"],
            existing_id.to_string()
        );
        db.reset_api_snapshot("scope").unwrap();
        assert_eq!(db.api_song_count("scope").unwrap(), 1);
    }

    #[test]
    fn offline_confirmations_and_voids_respect_quarantine_scope_isolation_and_backup_exclusion() {
        let dir = std::env::temp_dir().join(format!("proyecta-hist-s76g-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let db_path = dir.join("store.sqlite");
        let mut store = SongbookStore::open(&db_path).unwrap();

        let ws_a = Uuid::new_v4();
        let ws_b = Uuid::new_v4();
        let user_id = Uuid::new_v4();
        let band_a = Uuid::new_v4();
        let band_b = Uuid::new_v4();
        let scope_a = format!("{ws_a}:{user_id}:{band_a}");
        let scope_b = format!("{ws_a}:{user_id}:{band_b}");
        let scope_other_church = format!("{ws_b}:{user_id}:");

        // Cache performances per band and church; verify band switching & church isolation.
        let perf_a = Uuid::new_v4();
        let perf_b = Uuid::new_v4();
        store
            .accept_api_page(
                &scope_a,
                &serde_json::json!({
                    "cursor": "ca",
                    "complete": true,
                    "documents": [{
                        "entityType": "performance",
                        "document": { "id": perf_a, "bandId": band_a, "eventId": Uuid::new_v4(), "songId": Uuid::new_v4(), "revision": 1, "songTitle": "Canto Banda A", "performedAt": "2026-12-20T10:00:00Z" }
                    }]
                }),
                true,
            )
            .unwrap();
        store
            .accept_api_page(
                &scope_b,
                &serde_json::json!({
                    "cursor": "cb",
                    "complete": true,
                    "documents": [{
                        "entityType": "performance",
                        "document": { "id": perf_b, "bandId": band_b, "eventId": Uuid::new_v4(), "songId": Uuid::new_v4(), "revision": 1, "songTitle": "Canto Banda B", "performedAt": "2026-12-20T11:00:00Z" }
                    }]
                }),
                true,
            )
            .unwrap();

        let docs_a = store
            .read_api_documents(&scope_a, "performance", "", 50)
            .unwrap();
        let docs_b = store
            .read_api_documents(&scope_b, "performance", "", 50)
            .unwrap();
        let docs_other = store
            .read_api_documents(&scope_other_church, "performance", "", 50)
            .unwrap();
        assert_eq!(docs_a.len(), 1);
        assert_eq!(docs_a[0]["document"]["id"], perf_a.to_string());
        assert_eq!(docs_b.len(), 1);
        assert_eq!(docs_b[0]["document"]["id"], perf_b.to_string());
        assert!(docs_other.is_empty());

        // Queue offline confirmation & void -> outbox treats each exclusively in FIFO order.
        let void_op = ApiOperation {
            id: Uuid::new_v4(),
            action: "performance.void".into(),
            entity_id: perf_a,
            base_version: 1,
            document: serde_json::json!({"bandId": band_a, "eventId": Uuid::new_v4(), "reason": "Corrección offline"}),
        };
        let confirm_op = ApiOperation {
            id: Uuid::new_v4(),
            action: "performance.confirm".into(),
            entity_id: Uuid::new_v4(),
            base_version: 0,
            document: serde_json::json!({"bandId": band_a, "eventId": Uuid::new_v4(), "songId": Uuid::new_v4(), "revision": 1, "performedKey": "G", "performedAt": "2026-12-20T10:20:00Z", "participants": [], "supersedesPerformanceId": perf_a}),
        };
        store
            .queue_api(&scope_a, &void_op, &serde_json::json!({"kind": "void"}))
            .unwrap();
        store
            .queue_api(
                &scope_a,
                &confirm_op,
                &serde_json::json!({"kind": "confirm"}),
            )
            .unwrap();

        let first_batch = store.api_operations(&scope_a, false).unwrap();
        assert_eq!(first_batch.len(), 1);
        assert_eq!(first_batch[0].id, void_op.id);

        // Revocation / conflict quarantines pending history op without discarding draft or freezing subsequent operations.
        store.block_api_operation(void_op.id).unwrap();
        let next_batch = store.api_operations(&scope_a, false).unwrap();
        assert_eq!(next_batch.len(), 1);
        assert_eq!(next_batch[0].id, confirm_op.id);
        assert_eq!(store.api_pending(&scope_a).unwrap().len(), 1);
        assert_eq!(store.api_drafts(&scope_a, "").unwrap().len(), 2);

        // S7.5 local backup strictly excludes shared performances, performance_voids, pending confirmations and outbox.
        let local_song = lumenstage_core::rehearsal::EditableSong {
            id: None,
            title: "Canto Local Propio".into(),
            author: "".into(),
            artist: "".into(),
            key: "C".into(),
            bpm: None,
            time_signature: "".into(),
            notes: "".into(),
            chart: "[C]Local".into(),
            chords: "[C]Local".into(),
        };
        store
            .update(|lib| lib.save_editable_song(local_song))
            .unwrap();

        let payload = crate::backup::read_allowlisted_payload_from_store(
            &dir,
            &db_path,
            &crate::backup::BackupCreateOptions::default(),
            &crate::backup::BackupExtraInputs::default(),
        )
        .unwrap();
        let payload_json = serde_json::to_string(&payload).unwrap();
        assert!(payload_json.contains("Canto Local Propio"));
        assert!(!payload_json.contains("Canto Banda A"));
        assert!(!payload_json.contains("Corrección offline"));
        assert!(!payload_json.contains(&perf_a.to_string()));
        assert!(!payload_json.contains(&confirm_op.id.to_string()));

        // Revocation marker quarantines all existing pending confirmations so reconnect cannot auto-send them.
        store.quarantine_api_access().unwrap();
        assert!(store.api_operations(&scope_a, false).unwrap().is_empty());
        assert_eq!(store.api_pending(&scope_a).unwrap().len(), 1);
        assert_eq!(store.api_drafts(&scope_a, "").unwrap().len(), 2);
        assert!(store
            .read_api_documents(&scope_a, "performance", "", 50)
            .unwrap()
            .is_empty());

        drop(store);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
