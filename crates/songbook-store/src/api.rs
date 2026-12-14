//! Durable opt-in API drafts/cache. Never applies remote changes to a live service.
use crate::SongbookStore;
use proyecta_turso_sync::api::{ApiClient, ApiFailure, ApiOperation};
use proyecta_turso_sync::reconciliation::{retry_delay, SyncGate, FOREGROUND_INTERVAL};
use rusqlite::{params, OptionalExtension};
use serde_json::Value;
use std::sync::Mutex;
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use uuid::Uuid;

pub(super) const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS api_outbox(sequence INTEGER PRIMARY KEY AUTOINCREMENT,scope TEXT NOT NULL,id TEXT NOT NULL UNIQUE,operation TEXT NOT NULL,draft TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS api_drafts(scope TEXT NOT NULL,id TEXT NOT NULL,draft TEXT NOT NULL,PRIMARY KEY(scope,id));
CREATE TABLE IF NOT EXISTS api_cache(scope TEXT NOT NULL,kind TEXT NOT NULL,id TEXT NOT NULL,document TEXT NOT NULL,PRIMARY KEY(scope,kind,id));
CREATE TABLE IF NOT EXISTS api_snapshot(scope TEXT NOT NULL,kind TEXT NOT NULL,id TEXT NOT NULL,document TEXT NOT NULL,PRIMARY KEY(scope,kind,id));
CREATE TABLE IF NOT EXISTS api_cursors(scope TEXT PRIMARY KEY NOT NULL,cursor TEXT,snapshot INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS api_sync_times(scope TEXT PRIMARY KEY NOT NULL,completed_ms INTEGER NOT NULL);
";
fn error(_: rusqlite::Error) -> String {
    "No se pudo persistir la sincronización; conserva los datos locales".into()
}

impl SongbookStore {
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
        if encoded.len() > 15000 {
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
        let mut query = self
            .connection
            .prepare("SELECT operation FROM api_outbox WHERE scope=? ORDER BY sequence LIMIT 20")
            .map_err(error)?;
        let rows = query
            .query_map([scope], |r| r.get::<_, String>(0))
            .map_err(error)?;
        let mut result = Vec::new();
        let mut bytes = 32;
        for row in rows {
            let raw = row.map_err(error)?;
            let operation: ApiOperation = serde_json::from_str(&raw).map_err(|_| "Cola dañada")?;
            let exclusive = matches!(
                operation.action.as_str(),
                "setlist.publish" | "performance.confirm"
            );
            if exclusive && !result.is_empty() {
                break;
            }
            if bytes + raw.len() > 16000 {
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
                if raw.len() > 15000 {
                    return Err("Operación demasiado grande".to_owned());
                }
                Ok((op.id.to_string(), raw, draft.to_string()))
            })
            .transpose()?;
        let tx = self.connection.transaction().map_err(error)?;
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
        });
        let task = tokio::spawn(async move {
            let mut store = SongbookStore::open(&path)?;
            let previous_sync = store.api_last_sync(&self.scope())?;
            status.send_modify(|current| current.last_sync_ms = previous_sync);
            let mut foreground = foreground;
            self.report_cycle(&mut store, SyncTrigger::Open, foreground, &status)
                .await;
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
                self.report_cycle(&mut store, trigger, foreground, &status)
                    .await;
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
    ) {
        let update = |phase, message: &str| {
            status.send_modify(|current| {
                current.phase = phase;
                current.message = message.to_owned();
            });
        };
        match self.trigger(store, trigger, foreground, &update).await {
            Ok(None) if !foreground => update(
                "offline",
                "Trabajo local sin sincronización en segundo plano",
            ),
            Ok(None) => {}
            Ok(Some(false)) => update("download", "Descargando cancionero y repertorios"),
            Ok(Some(true)) => {
                let timestamp = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .ok()
                    .and_then(|time| u64::try_from(time.as_millis()).ok());
                if let Some(time) = timestamp {
                    if let Err(error) = store.set_api_last_sync(&self.scope(), time) {
                        update("error", &error);
                        return;
                    }
                }
                status.send_modify(|current| {
                    current.phase = "complete";
                    current.message = "Sincronizado".into();
                    current.last_sync_ms = timestamp;
                });
            }
            Err(error) => update("error", &error),
        }
    }

    async fn trigger(
        &self,
        store: &mut SongbookStore,
        trigger: SyncTrigger,
        foreground: bool,
        update: &(impl Fn(&'static str, &str) + Sync),
    ) -> Result<Option<bool>, String> {
        if !foreground {
            return Ok(None);
        }
        let Some(_lease) = self.gate.try_start() else {
            return Ok(None);
        };
        {
            let schedule = self
                .schedule
                .lock()
                .map_err(|_| "Estado de sincronización no disponible")?;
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
            .map_err(|_| "Estado de sincronización no disponible")?;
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
        update: &(impl Fn(&'static str, &str) + Sync),
    ) -> Result<bool, String> {
        let failure = |_: ApiFailure| {
            "Sincronización pendiente; revisa conexión y autorización sin descartar borradores"
                .to_owned()
        };
        update("authentication", "Verificando sesión");
        let actor = self.client.profile().await.map_err(failure)?;
        if actor["userId"].as_str() != Some(self.user.to_string().as_str())
            || actor["workspaceId"].as_str() != Some(self.workspace.to_string().as_str())
        {
            return Err("La sesión no corresponde a esta cola local".into());
        }
        let scope = self.scope();
        let operations = store.api_pending(&scope)?;
        let mut conflict = false;
        let mut rejected: Option<ApiFailure> = None;
        if !operations.is_empty() {
            update("apply", "Enviando cambios locales");
            match self.client.push(&operations).await {
                Ok(result) => {
                    let results = result["results"]
                        .as_array()
                        .ok_or("Confirmación incompleta; conserva la cola")?;
                    if results.len() != operations.len() {
                        return Err("Confirmación incompleta; conserva la cola".into());
                    }
                    for (operation, result) in operations.iter().zip(results) {
                        if result["entityId"].as_str()
                            != Some(operation.entity_id.to_string().as_str())
                            || result["version"].as_u64().is_none()
                        {
                            return Err(
                                "Confirmación no corresponde a la cola; conserva los borradores"
                                    .into(),
                            );
                        }
                    }
                    store.acknowledge_api(&scope, &operations)?;
                }
                Err(ApiFailure::Conflict) => conflict = true,
                Err(
                    e @ (ApiFailure::Forbidden | ApiFailure::Response | ApiFailure::InvalidRequest),
                ) => {
                    rejected = Some(e);
                }
                Err(e) => return Err(failure(e)),
            }
        }
        // A rejected write must not prevent downloading the remote state needed
        // for manual reconciliation. The original operation/draft remain intact.
        // Bounded cycle: persisted pages resume after interruption/reopening.
        let mut complete = false;
        for _ in 0..2 {
            let (cursor, snapshot) = store.api_position(&scope)?;
            update("download", "Descargando cancionero y repertorios");
            match self
                .client
                .pull(self.band, cursor.as_deref(), snapshot)
                .await
            {
                Ok(page) => {
                    update("apply", "Aplicando página a la biblioteca local");
                    store.accept_api_page(&scope, &page, snapshot)?;
                    if page["complete"] == true {
                        complete = true;
                        break;
                    }
                }
                Err(ApiFailure::Conflict) => {
                    store.reset_api_snapshot(&scope)?;
                    return Err("Visibilidad o snapshot cambiado; recuperación pendiente".into());
                }
                Err(e) => return Err(failure(e)),
            }
        }
        if conflict {
            return Err("Conflicto pendiente de resolución manual; estado remoto descargado sin descartar el borrador".into());
        }
        if let Some(reason) = rejected {
            return Err(match reason {
                ApiFailure::Forbidden => "Operación pendiente rechazada por permisos o refuerzo requerido; estado remoto actualizado y borrador conservado".into(),
                _ => "Operación pendiente rechazada por datos inválidos; revisa Pendientes sin perder el borrador".into(),
            });
        }
        Ok(complete)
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
}
