//! Direct, database-scoped Turso/libSQL connection. Credentials are runtime input.
use libsql::{params, Connection, Database};
use lumenstage_core::{rehearsal::RehearsalLibrary, Song};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

pub mod api;
pub mod reconciliation;

#[derive(Clone)]
pub struct CloudConfig {
    pub url: String,
    pub token: String,
    pub workspace_id: String,
    pub device_id: String,
    pub write_enabled: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudSong {
    pub id: Uuid,
    pub version: i64,
    pub revision: i64,
    pub deleted: bool,
    pub song: Option<Song>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SongOperation {
    pub operation_id: String,
    pub song_id: Uuid,
    pub expected_version: i64,
    pub song: Option<Song>,
}

#[derive(Debug)]
pub enum WriteResult {
    Applied(CloudSong),
    Conflict(Option<CloudSong>),
}

pub struct Cloud {
    db: Database,
    pub config: CloudConfig,
}

pub fn validate_url(input: &str) -> Result<String, String> {
    let input = input.trim().trim_end_matches('/');
    let host = input
        .strip_prefix("libsql://")
        .or_else(|| input.strip_prefix("https://"))
        .ok_or("Usa la URL libsql:// o https:// de tu base Turso")?;
    if !host.ends_with(".turso.io")
        || host.len() > 250
        || host
            .chars()
            .any(|c| !c.is_ascii_alphanumeric() && c != '-' && c != '.')
    {
        return Err("Usa una dirección de base de datos *.turso.io sin rutas ni parámetros".into());
    }
    Ok(format!("libsql://{host}"))
}

fn db_error(error: libsql::Error) -> String {
    let text = error.to_string().to_lowercase();
    if text.contains("401")
        || text.contains("403")
        || text.contains("jwt")
        || text.contains("auth")
        || text.contains("expired")
    {
        "Turso rechazó el acceso. Revisa el token, su caducidad y sus permisos.".into()
    } else if text.contains("no such table") {
        "La base todavía no tiene las tablas de Proyecta. Inicialízala desde GitHub.".into()
    } else {
        // Do not return SDK errors containing URLs, SQL or authentication headers.
        "No se pudo completar la conexión con Turso. Tus cambios siguen guardados en el dispositivo.".into()
    }
}

impl Cloud {
    pub async fn connect(mut config: CloudConfig) -> Result<Self, String> {
        config.url = validate_url(&config.url)?;
        config.token = config.token.trim().to_owned();
        if config.token.len() < 20 || config.token.chars().any(char::is_whitespace) {
            return Err("Pega el token de acceso de esta base de datos".into());
        }
        // Android has no conventional /etc/ssl/certs bundle. Use audited WebPKI
        // roots instead of silently disabling TLS certificate verification.
        let connector = hyper_rustls::HttpsConnectorBuilder::new()
            .with_webpki_roots()
            .https_only()
            .enable_http1()
            .build();
        let db = libsql::Builder::new_remote(config.url.clone(), config.token.clone())
            .connector(connector)
            .build()
            .await
            .map_err(db_error)?;
        let cloud = Self { db, config };
        cloud.select_workspace().await
    }

    async fn select_workspace(mut self) -> Result<Self, String> {
        let conn = self.db.connect().map_err(db_error)?;
        let mut rows = conn
            .query(
                "SELECT id FROM workspaces WHERE deleted_at IS NULL ORDER BY id",
                (),
            )
            .await
            .map_err(db_error)?;
        let mut ids = Vec::new();
        while let Some(row) = rows.next().await.map_err(db_error)? {
            ids.push(row.get::<String>(0).map_err(db_error)?);
        }
        if self.config.workspace_id.is_empty() {
            if ids.len() != 1 {
                return Err(
                    "La base debe tener un único grupo activo para seleccionarlo automáticamente"
                        .into(),
                );
            }
            self.config.workspace_id = ids.remove(0);
        } else if !ids.contains(&self.config.workspace_id) {
            return Err("El grupo indicado no existe o está eliminado".into());
        }
        Ok(self)
    }

    fn connection(&self) -> Result<Connection, String> {
        self.db.connect().map_err(db_error)
    }

    pub async fn songs(&self) -> Result<Vec<CloudSong>, String> {
        let conn = self.connection()?;
        let mut rows=conn.query("SELECT s.id,s.version,s.current_revision,s.deleted_at,r.song_json FROM songs s JOIN song_revisions r ON r.workspace_id=s.workspace_id AND r.song_id=s.id AND r.revision=s.current_revision WHERE s.workspace_id=? ORDER BY s.id",params![self.config.workspace_id.clone()]).await.map_err(db_error)?;
        let mut songs = Vec::new();
        while let Some(row) = rows.next().await.map_err(db_error)? {
            let id = row
                .get::<String>(0)
                .map_err(db_error)?
                .parse()
                .map_err(|_| "La base contiene una canción con identificador no válido")?;
            let deleted = row.get::<Option<String>>(3).map_err(db_error)?.is_some();
            let content = row.get::<String>(4).map_err(db_error)?;
            let mut library = RehearsalLibrary::default();
            library.import(&format!("[{}]", content), "cloud.json")?;
            let song = Some(library.songs.remove(0));
            songs.push(CloudSong {
                id,
                version: row.get(1).map_err(db_error)?,
                revision: row.get(2).map_err(db_error)?,
                deleted,
                song,
            });
        }
        Ok(songs)
    }

    async fn register_actor(&self) -> Result<(), String> {
        let conn = self.connection()?;
        let tx = conn
            .transaction_with_behavior(libsql::TransactionBehavior::Immediate)
            .await
            .map_err(db_error)?;
        tx.execute(
            "INSERT INTO users(id,display_name) VALUES (?,?) ON CONFLICT(id) DO NOTHING",
            params![
                self.config.device_id.clone(),
                format!(
                    "Proyecta Android {}",
                    self.config.device_id.chars().take(8).collect::<String>()
                )
            ],
        )
        .await
        .map_err(db_error)?;
        tx.execute("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES (?,?,'editor') ON CONFLICT(workspace_id,user_id) DO NOTHING",params![self.config.workspace_id.clone(),self.config.device_id.clone()]).await.map_err(db_error)?;
        tx.commit().await.map_err(db_error)
    }

    pub async fn push_song(&self, op: &SongOperation) -> Result<WriteResult, String> {
        if !self.config.write_enabled {
            return Err("La conexión está configurada como solo lectura".into());
        }
        if let Some(song) = &op.song {
            if song.id != op.song_id {
                return Err("Identificador de canción incoherente".into());
            }
            let mut check = RehearsalLibrary::default();
            check.import(
                &serde_json::to_string(&vec![song]).map_err(|_| "Canción no válida")?,
                "cloud.json",
            )?;
        }
        self.register_actor().await?;
        let hash = Sha256::digest(serde_json::to_vec(op).map_err(|_| "Cambio no válido")?)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>();
        let conn = self.connection()?;
        let tx = conn
            .transaction_with_behavior(libsql::TransactionBehavior::Immediate)
            .await
            .map_err(db_error)?;
        let mut old=tx.query("SELECT request_hash,result_json,actor_user_id FROM sync_operations WHERE workspace_id=? AND id=?",params![self.config.workspace_id.clone(),op.operation_id.clone()]).await.map_err(db_error)?;
        if let Some(row) = old.next().await.map_err(db_error)? {
            if row.get::<String>(0).map_err(db_error)? != hash
                || row.get::<String>(2).map_err(db_error)? != self.config.device_id
            {
                return Err("La operación ya existe con otro contenido".into());
            }
            let result = serde_json::from_str(&row.get::<String>(1).map_err(db_error)?)
                .map_err(|_| "Respuesta de sincronización no válida")?;
            tx.rollback().await.map_err(db_error)?;
            return Ok(WriteResult::Applied(result));
        }
        let mut rows=tx.query("SELECT version,current_revision,deleted_at FROM songs WHERE workspace_id=? AND id=?",params![self.config.workspace_id.clone(),op.song_id.to_string()]).await.map_err(db_error)?;
        let current = rows.next().await.map_err(db_error)?;
        let version = current
            .as_ref()
            .map(|r| r.get::<i64>(0))
            .transpose()
            .map_err(db_error)?
            .unwrap_or(0);
        let revision = current
            .as_ref()
            .map(|r| r.get::<i64>(1))
            .transpose()
            .map_err(db_error)?
            .unwrap_or(0);
        if version != op.expected_version {
            tx.rollback().await.map_err(db_error)?;
            let record = self.songs().await?.into_iter().find(|r| r.id == op.song_id);
            return Ok(WriteResult::Conflict(record));
        }
        let next = version + 1;
        let mut result = CloudSong {
            id: op.song_id,
            version: next,
            revision,
            deleted: op.song.is_none(),
            song: op.song.clone(),
        };
        if let Some(song) = &op.song {
            result.revision += 1;
            let mut portable = song.clone();
            for slide in &mut portable.slides {
                slide.image_path = None;
            }
            result.song = Some(portable.clone());
            if version == 0 {
                tx.execute(
                    "INSERT INTO songs(workspace_id,id,current_revision,version) VALUES (?,?,?,?)",
                    params![
                        self.config.workspace_id.clone(),
                        op.song_id.to_string(),
                        result.revision,
                        next
                    ],
                )
                .await
                .map_err(db_error)?;
            } else {
                tx.execute("UPDATE songs SET current_revision=?,version=?,deleted_at=NULL,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE workspace_id=? AND id=? AND version=?",params![result.revision,next,self.config.workspace_id.clone(),op.song_id.to_string(),version]).await.map_err(db_error)?;
            }
            tx.execute("INSERT INTO song_revisions(workspace_id,song_id,revision,song_json,created_by) VALUES (?,?,?,?,?)",params![self.config.workspace_id.clone(),op.song_id.to_string(),result.revision,serde_json::to_string(&portable).map_err(|_|"Canción no válida")?,self.config.device_id.clone()]).await.map_err(db_error)?;
        } else if version > 0 {
            tx.execute("UPDATE songs SET version=?,deleted_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE workspace_id=? AND id=? AND version=?",params![next,self.config.workspace_id.clone(),op.song_id.to_string(),version]).await.map_err(db_error)?;
        } else {
            // A never-published local song can be discarded without a cloud write.
            tx.rollback().await.map_err(db_error)?;
            return Ok(WriteResult::Applied(CloudSong {
                id: op.song_id,
                version: 0,
                revision: 0,
                deleted: true,
                song: None,
            }));
        }
        let payload = serde_json::to_string(&result).map_err(|_| "Cambio no válido")?;
        tx.execute("INSERT INTO sync_operations(workspace_id,id,actor_user_id,request_hash,result_json) VALUES (?,?,?,?,?)",params![self.config.workspace_id.clone(),op.operation_id.clone(),self.config.device_id.clone(),hash,payload.clone()]).await.map_err(db_error)?;
        tx.execute("INSERT INTO sync_changes(workspace_id,operation_id,entity_type,entity_id,entity_version,action,document_json) VALUES (?,?,'song',?,?,?,?)",params![self.config.workspace_id.clone(),op.operation_id.clone(),op.song_id.to_string(),next,if result.deleted{"delete"}else{"upsert"},payload]).await.map_err(db_error)?;
        tx.commit().await.map_err(db_error)?;
        Ok(WriteResult::Applied(result))
    }
}

pub fn equivalent(a: &Song, b: &Song) -> bool {
    fn value(song: &Song) -> serde_json::Value {
        let mut v = serde_json::to_value(song).unwrap();
        v.as_object_mut().unwrap().remove("id");
        for slide in v["slides"].as_array_mut().unwrap() {
            slide.as_object_mut().unwrap().remove("id");
            slide["imagePath"] = serde_json::Value::Null;
        }
        v
    }
    value(a) == value(b)
}

pub fn matching_remote(local: &Song, remote: &[CloudSong]) -> Option<Uuid> {
    remote
        .iter()
        .find(|r| r.id == local.id)
        .map(|r| r.id)
        .or_else(|| {
            remote.iter().find_map(|r| {
                let song = r.song.as_ref()?;
                let source = local.source_id.is_some()
                    && local.source_id == song.source_id
                    && local.source_format == song.source_format;
                let credit = local.title.trim().to_lowercase() == song.title.trim().to_lowercase()
                    && local.artist.trim().to_lowercase() == song.artist.trim().to_lowercase();
                (source || credit).then_some(r.id)
            })
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(feature = "local-tests")]
    use lumenstage_core::rehearsal::parse_chordpro;
    #[test]
    fn accepts_only_turso_urls_without_credentials_or_query_strings() {
        assert_eq!(
            validate_url("https://proyecta-dev-naravena.aws-eu-west-1.turso.io/").unwrap(),
            "libsql://proyecta-dev-naravena.aws-eu-west-1.turso.io"
        );
        for url in [
            "http://x.turso.io",
            "libsql://example.com",
            "libsql://user:pass@x.turso.io",
            "libsql://x.turso.io?token=secret",
            "libsql://x.turso.io/path",
        ] {
            assert!(validate_url(url).is_err());
        }
    }
    #[cfg(feature = "local-tests")]
    #[tokio::test]
    async fn two_clients_preserve_versions_retries_conflicts_and_history() {
        let file = std::env::temp_dir().join(format!("proyecta-cloud-{}.sqlite3", Uuid::new_v4()));
        let db = libsql::Builder::new_local(file.to_str().unwrap())
            .build()
            .await
            .unwrap();
        let conn = db.connect().unwrap();
        conn.execute_batch(include_str!(
            "../../../database/migrations/0001_initial.sql"
        ))
        .await
        .unwrap();
        conn.execute(
            "INSERT INTO workspaces(id,name) VALUES ('group','Ensayo')",
            (),
        )
        .await
        .unwrap();
        let cloud = Cloud {
            db,
            config: CloudConfig {
                url: "libsql://test.turso.io".into(),
                token: "test-only".into(),
                workspace_id: "group".into(),
                device_id: Uuid::new_v4().to_string(),
                write_enabled: true,
            },
        };
        let song = parse_chordpro("{title: Compartida}\n{key: C}\n[C]Una [G]luz", "a.cho").unwrap();
        let op = SongOperation {
            operation_id: Uuid::new_v4().to_string(),
            song_id: song.id,
            expected_version: 0,
            song: Some(song.clone()),
        };
        assert!(matches!(
            cloud.push_song(&op).await.unwrap(),
            WriteResult::Applied(CloudSong { version: 1, .. })
        ));
        assert!(matches!(
            cloud.push_song(&op).await.unwrap(),
            WriteResult::Applied(CloudSong { version: 1, .. })
        ));
        let mut edited = song.clone();
        edited.notes = "Edición del primer cliente".into();
        let update = SongOperation {
            operation_id: Uuid::new_v4().to_string(),
            song_id: song.id,
            expected_version: 1,
            song: Some(edited),
        };
        assert!(matches!(
            cloud.push_song(&update).await.unwrap(),
            WriteResult::Applied(CloudSong { version: 2, .. })
        ));
        let second_db = libsql::Builder::new_local(file.to_str().unwrap())
            .build()
            .await
            .unwrap();
        let mut second_config = cloud.config.clone();
        second_config.device_id = Uuid::new_v4().to_string();
        let second = Cloud {
            db: second_db,
            config: second_config,
        };
        let stale = SongOperation {
            operation_id: Uuid::new_v4().to_string(),
            song_id: song.id,
            expected_version: 1,
            song: Some(song.clone()),
        };
        assert!(matches!(
            second.push_song(&stale).await.unwrap(),
            WriteResult::Conflict(Some(CloudSong { version: 2, .. }))
        ));
        let reused = SongOperation {
            operation_id: update.operation_id.clone(),
            song_id: song.id,
            expected_version: 1,
            song: Some(song),
        };
        assert!(cloud.push_song(&reused).await.is_err());
        let delete = SongOperation {
            operation_id: Uuid::new_v4().to_string(),
            song_id: op.song_id,
            expected_version: 2,
            song: None,
        };
        assert!(matches!(
            cloud.push_song(&delete).await.unwrap(),
            WriteResult::Applied(CloudSong {
                version: 3,
                deleted: true,
                ..
            })
        ));
        assert!(matches!(
            cloud.push_song(&delete).await.unwrap(),
            WriteResult::Applied(CloudSong {
                version: 3,
                deleted: true,
                ..
            })
        ));
        let snapshot = cloud.songs().await.unwrap();
        assert_eq!(snapshot.len(), 1);
        assert!(snapshot[0].deleted);
        let mut rows = conn
            .query("SELECT count(*) FROM song_revisions", ())
            .await
            .unwrap();
        assert_eq!(
            rows.next().await.unwrap().unwrap().get::<i64>(0).unwrap(),
            2
        );
        let mut feed = conn
            .query("SELECT count(*) FROM sync_changes", ())
            .await
            .unwrap();
        assert_eq!(
            feed.next().await.unwrap().unwrap().get::<i64>(0).unwrap(),
            3
        );
        drop(second);
        drop(cloud);
        drop(conn);
        let _ = std::fs::remove_file(file);
    }
}
