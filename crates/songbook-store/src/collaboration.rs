//! Native product adapter: isolated HTTPS store and durable per-profile credentials.
use crate::{
    api::{ApiSync, ApiSyncTask, SyncSignal},
    profiles::{Profile, Vault},
    SongbookStore,
};
use proyecta_turso_sync::api::{ApiClient, ApiOperation};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashSet},
    path::PathBuf,
    sync::Arc,
};
use uuid::Uuid;
use zeroize::Zeroizing;

const LOCKED: &str = "Desbloquea un perfil local";
pub struct Collaboration {
    root: PathBuf,
    vault: Option<Vault>,
    generation: u64,
    active: Option<(Uuid, Option<Uuid>, String, PathBuf, ApiSyncTask)>,
    revoked_profiles: HashSet<Uuid>,
    device_mode: bool,
}
impl Collaboration {
    pub fn has_active(&self) -> bool {
        self.active.is_some()
    }
    pub fn new(root: PathBuf) -> Self {
        Self {
            root,
            vault: None,
            active: None,
            generation: 0,
            revoked_profiles: HashSet::new(),
            device_mode: false,
        }
    }
    pub fn mark_session_revoked(&mut self, id: Uuid) {
        self.revoked_profiles.insert(id);
        if let Some((active_id, _, _, _, (_, _, task))) = &self.active {
            if *active_id == id {
                task.abort();
            }
        }
        let path = self.root.join(format!("api-{id}.sqlite3"));
        let _ = SongbookStore::open(&path).and_then(|mut store| store.quarantine_api_access());
    }
    pub fn unlock(&mut self, phrase: String) -> Result<Value, String> {
        self.lock();
        self.vault = Some(Vault::open(
            &self.root.join("profiles.vault"),
            Zeroizing::new(phrase),
        )?);
        self.status()
    }
    fn device_key(&self) -> Result<Zeroizing<String>, String> {
        use std::io::Write;
        let key_path = self.root.join("profiles.device-key");
        let phrase = match std::fs::read_to_string(&key_path) {
            Ok(value) => Zeroizing::new(value),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                let phrase = Zeroizing::new(Uuid::new_v4().simple().to_string());
                let mut options = std::fs::OpenOptions::new();
                options.write(true).create_new(true);
                #[cfg(unix)]
                {
                    use std::os::unix::fs::OpenOptionsExt;
                    options.mode(0o600);
                }
                let mut file = options
                    .open(&key_path)
                    .map_err(|_| "No se puede crear la protección privada del dispositivo")?;
                file.write_all(phrase.as_bytes())
                    .and_then(|()| file.sync_all())
                    .map_err(|_| "No se puede guardar la protección privada del dispositivo")?;
                phrase
            }
            Err(_) => return Err("No se puede leer la protección privada del dispositivo".into()),
        };
        if phrase.len() != 32 || !phrase.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(
                "La protección del dispositivo está dañada; conserva los archivos existentes"
                    .into(),
            );
        }
        Ok(phrase)
    }
    /// The caller must supply an application-private directory (Android sandbox).
    pub fn open_device_profiles(&mut self) -> Result<Value, String> {
        let destination = self.root.join("profiles.device-vault");
        let key_path = self.root.join("profiles.device-key");
        if !destination
            .try_exists()
            .map_err(|_| "No se puede comprobar el almacén del dispositivo")?
            && self
                .root
                .join("profiles.vault")
                .try_exists()
                .map_err(|_| "No se puede comprobar el almacén anterior")?
        {
            return Err(
                "Hay perfiles anteriores: desbloquéalos con su clave sin borrar el almacén".into(),
            );
        }
        if destination
            .try_exists()
            .map_err(|_| "No se puede comprobar el almacén del dispositivo")?
            && !key_path
                .try_exists()
                .map_err(|_| "No se puede comprobar la clave del dispositivo")?
        {
            return Err(
                "Falta la protección del dispositivo; conserva los archivos existentes".into(),
            );
        }
        let key = self.device_key()?;
        self.lock();
        self.vault = Some(Vault::open(&destination, key)?);
        self.device_mode = true;
        self.status()
    }
    pub fn migrate_device_profiles(&mut self, phrase: String) -> Result<Value, String> {
        let destination = self.root.join("profiles.device-vault");
        if destination
            .try_exists()
            .map_err(|_| "No se puede comprobar el almacén del dispositivo")?
        {
            return Err("Ya existe un almacén del dispositivo; no se ha sobrescrito".into());
        }
        if !self
            .root
            .join("profiles.vault")
            .try_exists()
            .map_err(|_| "No se puede comprobar el almacén anterior")?
        {
            return Err("No existe un almacén anterior para migrar".into());
        }
        let legacy = Vault::open(&self.root.join("profiles.vault"), Zeroizing::new(phrase))?;
        let key = self.device_key()?;
        let mut migrated = Vault::open(&destination, key)?;
        migrated.profiles = legacy.profiles.clone();
        migrated.save()?;
        self.lock();
        self.vault = Some(migrated);
        self.device_mode = true;
        self.status()
    }
    pub fn lock(&mut self) {
        self.generation = self.generation.wrapping_add(1);
        if let Some((_, _, _, _, (_, _, task))) = self.active.take() {
            task.abort();
        }
        self.revoked_profiles.clear();
        self.device_mode = false;
        self.vault = None;
    }
    pub fn lock_explicitly(&mut self) {
        if self.device_mode {
            let _ = self.mark_device_locked();
        }
        self.lock();
    }
    fn use_local_only(&mut self) -> Result<Value, String> {
        if self.device_mode {
            self.mark_device_locked()?;
        }
        self.generation = self.generation.wrapping_add(1);
        if let Some((_, _, _, _, (_, _, task))) = self.active.take() {
            task.abort();
        }
        self.status()
    }
    fn require_shared_edit(&self) -> Result<(), String> {
        if let Some((id, _, _, _, (_, reports, _))) = &self.active {
            if reports.borrow().needs_authentication || self.revoked_profiles.contains(id) {
                return Err(
                    "Sin acceso compartido: el borrador se conserva en solo lectura".into(),
                );
            }
        }
        Ok(())
    }
    pub fn profile(&self, id: Uuid) -> Result<Profile, String> {
        self.vault
            .as_ref()
            .and_then(|v| v.profiles.iter().find(|p| p.id == id))
            .cloned()
            .ok_or(LOCKED.into())
    }
    pub fn add_profile(&mut self, mut profile: Profile) -> Result<Value, String> {
        let vault = self.vault.as_mut().ok_or(LOCKED)?;
        if let Some(index) = vault.profiles.iter().position(|p| {
            p.base == profile.base
                && p.workspace_id == profile.workspace_id
                && p.user_id == profile.user_id
        }) {
            // Relinking after revocation replaces only the credential, never the
            // profile UUID, cache, outbox or drafts of the same identity/server.
            profile.id = vault.profiles[index].id;
            profile.bands = vault.profiles[index].bands.clone();
            let previous = std::mem::replace(&mut vault.profiles[index], profile);
            if let Err(error) = vault.save() {
                vault.profiles[index] = previous;
                return Err(error);
            }
            if let Some((id, _, _, _, (_, _, task))) = &self.active {
                if *id == vault.profiles[index].id {
                    task.abort();
                    self.active = None;
                }
            }
            let id = vault.profiles[index].id;
            self.revoked_profiles.remove(&id);
            return self.linked_profile_status(id);
        }
        let id = profile.id;
        vault.profiles.push(profile);
        if let Err(e) = vault.save() {
            vault.profiles.pop();
            return Err(e);
        }
        self.revoked_profiles.remove(&id);
        self.linked_profile_status(id)
    }
    fn linked_profile_status(&self, id: Uuid) -> Result<Value, String> {
        let mut status = self.status()?;
        status["linkedProfileId"] = json!(id);
        Ok(status)
    }

    pub fn activate(&mut self, id: Uuid, band: Option<Uuid>) -> Result<Value, String> {
        self.activate_foreground(id, band, true)
    }
    fn activate_foreground(
        &mut self,
        id: Uuid,
        band: Option<Uuid>,
        foreground: bool,
    ) -> Result<Value, String> {
        let profile = self.profile(id)?;
        if self.revoked_profiles.contains(&id) {
            return Err("Sesión caducada o revocada; vuelve a iniciar sesión".into());
        }
        if band.is_some_and(|id| {
            !profile
                .bands
                .iter()
                .any(|b| b["id"].as_str() == Some(id.to_string().as_str()))
        }) {
            return Err("Banda no disponible para este perfil".into());
        }
        let client = ApiClient::new(&profile.base, profile.session.clone())
            .map_err(|_| "Sesión no válida")?;
        let sync = Arc::new(ApiSync::new(
            client,
            profile.workspace_id,
            profile.user_id,
            band,
        ));
        // The profile UUID also separates servers, even with coincident subject IDs.
        let path = self.root.join(format!("api-{}.sqlite3", profile.id));
        SongbookStore::open(&path)?;
        if let Some((_, _, _, _, (_, _, task))) = self.active.take() {
            task.abort();
        }
        let scope = sync.scope();
        let task = sync.spawn(path.clone(), foreground);
        self.active = Some((id, band, scope, path, task));
        if self.device_mode {
            let _ = self.save_device_active_selection(id, band);
        }
        self.status()
    }
    fn device_active_path(&self) -> PathBuf {
        self.root.join("device-active.json")
    }
    fn write_device_active_payload(&self, payload: &Value) -> Result<(), String> {
        let bytes = serde_json::to_vec(payload)
            .map_err(|_| "No se pudo serializar la selección del dispositivo".to_owned())?;
        let temp = self.root.join("device-active.json.tmp");
        std::fs::write(&temp, &bytes)
            .map_err(|_| "No se pudo guardar la selección del dispositivo".to_owned())?;
        std::fs::rename(&temp, self.device_active_path())
            .map_err(|_| "No se pudo actualizar la selección del dispositivo".to_owned())?;
        Ok(())
    }
    fn save_device_active_selection(&self, id: Uuid, band: Option<Uuid>) -> Result<(), String> {
        // Persist only non-secret identifiers (profile and band UUIDs) for reopening offline cache.
        self.write_device_active_payload(&json!({"id": id, "band": band, "locked": false}))
    }
    fn mark_device_locked(&self) -> Result<(), String> {
        let mut payload = std::fs::read_to_string(self.device_active_path())
            .ok()
            .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
            .filter(|val| val.is_object())
            .unwrap_or_else(|| json!({}));
        payload["locked"] = json!(true);
        self.write_device_active_payload(&payload)
    }
    pub fn restore_device_profile(&mut self, foreground: bool) -> Result<Value, String> {
        if !self.device_mode || self.vault.is_none() || self.active.is_some() {
            return self.status();
        }
        let Ok(raw) = std::fs::read_to_string(self.device_active_path()) else {
            return self.status();
        };
        let Ok(parsed) = serde_json::from_str::<Value>(&raw) else {
            return self.status();
        };
        if parsed["locked"].as_bool() == Some(true) {
            return self.status();
        }
        let Some(id) = parsed["id"].as_str().and_then(|v| Uuid::parse_str(v).ok()) else {
            return self.status();
        };
        let band = parsed["band"]
            .as_str()
            .and_then(|v| Uuid::parse_str(v).ok());
        if self.profile(id).is_err() || self.revoked_profiles.contains(&id) {
            return self.status();
        }
        match self.activate_foreground(id, band, foreground) {
            Ok(status) => Ok(status),
            Err(_) if band.is_some() => self
                .activate_foreground(id, None, foreground)
                .or_else(|_| self.status()),
            Err(_) => self.status(),
        }
    }
    pub fn signal(&self, signal: SyncSignal) {
        if let Some((_, _, _, _, (sender, _, _))) = &self.active {
            let _ = sender.try_send(signal);
        }
    }
    pub fn status(&self) -> Result<Value, String> {
        let active_revoked = self
            .active
            .as_ref()
            .and_then(|(aid, _, _, _, (_, reports, _))| {
                reports.borrow().needs_authentication.then_some(*aid)
            });
        let profiles:Vec<_>=self.vault.as_ref().map(|v|v.profiles.iter().map(|p|{
            let needs_auth = self.revoked_profiles.contains(&p.id) || active_revoked == Some(p.id);
            json!({"id":p.id,"displayName":p.display_name,"workspaceId":p.workspace_id,"workspaceName":p.workspace_name,"userId":p.user_id,"base":p.base,"bands":p.bands,"needsAuthentication":needs_auth})
        }).collect()).unwrap_or_default();
        let mut result = json!({"unlocked":self.vault.is_some(),"profiles":profiles,"active":null});
        if let Some((id, band, scope, path, (_, reports, task))) = &self.active {
            let store = SongbookStore::open(path)?;
            let report = reports.borrow().clone();
            let revoked = report.needs_authentication || self.revoked_profiles.contains(id);
            let phase = if revoked { "reauthorize" } else { report.phase };
            let connection = if revoked {
                "Sesión revocada o caducada; vuelve a iniciar sesión".to_owned()
            } else {
                report.message
            };
            result["active"] = json!({
                "id": id, "bandId": band, "scope": format!("{id}:{scope}"),
                "connection": connection, "phase": phase, "lastSyncMs": report.last_sync_ms,
                "downloadedSongs": report.downloaded_songs, "totalSongs": report.total_songs,
                "needsAuthentication": revoked,
                "availableSongs": store.api_song_count(scope)?,
                "stopped": revoked || task.is_finished(), "pending": store.api_pending(scope)?
            });
        }
        Ok(result)
    }
    pub fn documents(&self, kind: &str, after: &str) -> Result<Vec<Value>, String> {
        let (_, _, scope, path, _) = self.active.as_ref().ok_or(LOCKED)?;
        SongbookStore::open(path)?.read_api_documents(scope, kind, after, 100)
    }
    /// Active church's non-deleted official songs from local cache (works offline).
    pub fn official_songs(&self) -> Result<Vec<lumenstage_core::Song>, String> {
        let Some((_, _, scope, path, _)) = &self.active else {
            return Ok(Vec::new());
        };
        let store = SongbookStore::open(path)?;
        let mut songs = Vec::new();
        let mut after = String::new();
        loop {
            let rows = store.read_api_documents(scope, "song", &after, 100)?;
            let count = rows.len();
            for row in &rows {
                let doc = &row["document"];
                if doc["deleted"] != true {
                    if let Ok(song) =
                        serde_json::from_value::<lumenstage_core::Song>(doc["song"].clone())
                    {
                        songs.push(song);
                    }
                }
            }
            if count < 100 {
                break;
            }
            let Some(next) = rows.last().and_then(|row| row["document"]["id"].as_str()) else {
                break;
            };
            after = next.to_owned();
        }
        for value in store.shared_song_edits(scope)? {
            let edit = serde_json::from_value::<lumenstage_core::Song>(value)
                .map_err(|_| "Edición local no válida")?;
            if let Some(existing) = songs.iter_mut().find(|song| song.id == edit.id) {
                *existing = edit;
            } else {
                songs.push(edit);
            }
        }
        Ok(songs)
    }
    pub fn queue(&self, operation: &ApiOperation, draft: &Value) -> Result<(), String> {
        self.require_shared_edit()?;
        let (_, band, scope, path, _) = self.active.as_ref().ok_or(LOCKED)?;
        // Church-level actions carry no band. Band operations cannot target a
        // different scope than the one the operator is editing.
        if (operation.action.starts_with("setlist.")
            || operation.action.starts_with("event.")
            || operation.action.starts_with("performance."))
            && (band.is_none()
                || operation.document["bandId"].as_str() != band.map(|b| b.to_string()).as_deref())
        {
            return Err("Selecciona la banda de esta operación".into());
        }
        SongbookStore::open(path)?.queue_api(scope, operation, draft)?;
        self.signal(SyncSignal::Save);
        Ok(())
    }
    pub fn sync_local_songbook(
        &self,
        songs: &[lumenstage_core::Song],
        expected_scope: Option<&str>,
    ) -> Result<Value, String> {
        self.require_shared_edit()?;
        let (profile, _, scope, path, _) = self.active.as_ref().ok_or(LOCKED)?;
        if expected_scope.is_some_and(|expected| expected != format!("{profile}:{scope}")) {
            return Err("La iglesia activa cambió; revisa el destino antes de sincronizar".into());
        }
        let mut store = SongbookStore::open(path)?;
        if store.api_position(scope)?.1 {
            return Err("Primero descarga el cancionero de esta iglesia".into());
        }
        let songs = songs
            .iter()
            .map(serde_json::to_value)
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| "Cancionero no válido")?;
        let queued = store.queue_local_songbook(scope, &songs)?;
        self.signal(SyncSignal::Reconnect);
        Ok(json!({"queued":queued}))
    }
    pub fn stage_seen_song(
        &self,
        song: &lumenstage_core::Song,
        original: Option<&lumenstage_core::Song>,
        expected_scope: Option<&str>,
    ) -> Result<bool, String> {
        let Some((profile, _, scope, path, _)) = self.active.as_ref() else {
            if expected_scope.is_some_and(|s| s != "local") {
                return Err("La iglesia activa cambió mientras editabas; conserva el texto y vuelve a abrir la canción".into());
            }
            return Ok(false);
        };
        self.require_shared_edit()?;
        if expected_scope.is_some_and(|s| s != format!("{profile}:{scope}")) {
            return Err("La iglesia activa cambió mientras editabas; conserva el texto y vuelve a abrir la canción".into());
        }
        let mut store = SongbookStore::open(path)?;
        let song = serde_json::to_value(song).map_err(|_| "Canción no válida")?;
        let original = original
            .map(serde_json::to_value)
            .transpose()
            .map_err(|_| "Canción original no válida")?;
        store.stage_seen_shared_song(scope, &song, original.as_ref())
    }
    pub fn resolve(
        &self,
        id: Uuid,
        replacement: Option<(&ApiOperation, &Value)>,
    ) -> Result<(), String> {
        self.require_shared_edit()?;
        let (_, _, scope, path, _) = self.active.as_ref().ok_or(LOCKED)?;
        SongbookStore::open(path)?.resolve_api_pending(scope, id, replacement)?;
        self.signal(SyncSignal::Save);
        Ok(())
    }
}
impl Drop for Collaboration {
    fn drop(&mut self) {
        self.lock();
    }
}

pub async fn link_profile(
    base: String,
    token: Zeroizing<String>,
    name: String,
    label: String,
    existing_session: Option<String>,
    profile_id: Option<Uuid>,
) -> Result<Profile, String> {
    let response = ApiClient::link_with_session(
        &base,
        &token,
        &name,
        &label,
        existing_session.as_deref(),
        profile_id,
    )
    .await
    .map_err(|e| match e {
        proyecta_turso_sync::api::ApiFailure::Conflict => {
            "Esta identidad ya pertenece a esa iglesia o grupo".to_owned()
        }
        _ => "No se pudo vincular el dispositivo; revisa invitación y conexión".to_owned(),
    })?;
    profile_from_auth(base, name, response)
}

fn profile_from_auth(base: String, name: String, response: Value) -> Result<Profile, String> {
    let user_id = serde_json::from_value(response["userId"].clone())
        .map_err(|_| "Respuesta de identidad no válida")?;
    let workspace_id = serde_json::from_value(response["workspaceId"].clone())
        .map_err(|_| "Respuesta de iglesia no válida")?;
    let workspace_name = response["workspaceName"]
        .as_str()
        .unwrap_or_default()
        .to_owned();
    let session = response["session"]
        .as_str()
        .ok_or("Sesión no válida")?
        .to_owned();
    // Persist the accepted session before any additional network request: a
    // disconnect after consuming the invitation must not lose the credential.
    ApiClient::new(&base, session.clone()).map_err(|_| "Sesión no válida")?;
    Ok(Profile {
        id: Uuid::new_v4(),
        base,
        user_id,
        workspace_id,
        workspace_name,
        display_name: response["displayName"]
            .as_str()
            .map(str::to_owned)
            .unwrap_or(name),
        session,
        bands: Vec::new(),
    })
}

fn default_foreground() -> bool {
    true
}
fn parse_required_uuid<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Uuid, D::Error> {
    let raw: String = serde::Deserialize::deserialize(d)?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(serde::de::Error::custom(
            "Selecciona un perfil o elemento válido antes de ejecutar la acción",
        ));
    }
    Uuid::parse_str(trimmed).map_err(|_| serde::de::Error::custom("Identificador UUID no válido"))
}
fn parse_optional_uuid<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Uuid>, D::Error> {
    let opt: Option<String> = serde::Deserialize::deserialize(d)?;
    match opt.as_deref().map(str::trim) {
        None | Some("") => Ok(None),
        Some(raw) => Uuid::parse_str(raw)
            .map(Some)
            .map_err(|_| serde::de::Error::custom("Identificador UUID no válido")),
    }
}
#[derive(serde::Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
pub enum Command {
    Unlock {
        phrase: String,
    },
    Lock,
    LocalOnly,
    Status,
    SyncStatus,
    Link {
        base: String,
        token: String,
        name: String,
        label: String,
        #[serde(
            default,
            rename = "existingProfileId",
            deserialize_with = "parse_optional_uuid"
        )]
        existing_profile_id: Option<Uuid>,
        #[serde(
            default,
            rename = "profileId",
            deserialize_with = "parse_optional_uuid"
        )]
        profile_id: Option<Uuid>,
    },
    InvitationProfiles {
        base: String,
        token: String,
    },
    CreateWorkspace {
        base: String,
        token: String,
        #[serde(rename = "workspaceName")]
        workspace_name: String,
        name: String,
        password: String,
    },
    AdminLogin {
        base: String,
        #[serde(rename = "workspaceName")]
        workspace_name: String,
        #[serde(default, rename = "displayName")]
        display_name: Option<String>,
        password: String,
        label: String,
    },
    AccountLogin {
        id: Uuid,
        password: String,
        label: String,
    },
    RecoverAdminCode {
        base: String,
        #[serde(rename = "userId", deserialize_with = "parse_required_uuid")]
        user_id: Uuid,
        code: String,
        password: String,
    },
    RecoverTemporary {
        base: String,
        #[serde(rename = "userId", deserialize_with = "parse_required_uuid")]
        user_id: Uuid,
        #[serde(rename = "workspaceId", deserialize_with = "parse_required_uuid")]
        workspace_id: Uuid,
        #[serde(rename = "temporaryPassword")]
        temporary_password: String,
        password: String,
    },
    OpenDeviceProfiles,
    MigrateDeviceProfiles {
        phrase: String,
    },
    Activate {
        #[serde(deserialize_with = "parse_required_uuid")]
        id: Uuid,
        #[serde(default, deserialize_with = "parse_optional_uuid")]
        band: Option<Uuid>,
        #[serde(default = "default_foreground")]
        foreground: bool,
    },
    Documents {
        kind: String,
        after: String,
    },
    Catalog {
        scope: String,
        song: Uuid,
        query: CatalogQuery,
    },
    Queue {
        scope: String,
        operation: ApiOperation,
        draft: Value,
    },
    Resolve {
        scope: String,
        #[serde(deserialize_with = "parse_required_uuid")]
        id: Uuid,
        replacement: Option<ApiOperation>,
        draft: Value,
    },
    Foreground {
        active: bool,
    },
    Reconnect,
    Bands {
        #[serde(deserialize_with = "parse_required_uuid")]
        id: Uuid,
    },
    SaveDraft {
        scope: String,
        #[serde(deserialize_with = "parse_required_uuid")]
        id: Uuid,
        draft: Value,
    },
    StageSong {
        scope: String,
        song: lumenstage_core::Song,
        #[serde(rename = "baseVersion")]
        base_version: u64,
        #[serde(rename = "baseRevision")]
        base_revision: Option<u64>,
    },
    SyncLocalSongbook {
        #[serde(default)]
        scope: Option<String>,
    },
    Drafts {
        after: String,
    },
    PersonalView {
        song: lumenstage_core::Song,
        semitones: i8,
        #[serde(rename = "targetKey")]
        target_key: Option<String>,
    },
    VariantView {
        song: lumenstage_core::Song,
        sections: Vec<lumenstage_core::catalog::LyricSection>,
        #[serde(rename = "baseSections")]
        base_sections: Vec<lumenstage_core::catalog::LyricSection>,
        music: lumenstage_core::catalog::Arrangement,
    },
    PrepareSong {
        chart: String,
        title: String,
        key: String,
        #[serde(default, deserialize_with = "parse_optional_uuid")]
        id: Option<Uuid>,
        original: Option<lumenstage_core::Song>,
    },
    HistoryQuery {
        records: Vec<lumenstage_core::history::ConfirmedPerformance>,
        #[serde(default)]
        filter: lumenstage_core::history::HistoryFilter,
    },
    HistoryStats {
        records: Vec<lumenstage_core::history::ConfirmedPerformance>,
        #[serde(default)]
        catalog: Vec<lumenstage_core::history::CatalogSongSummary>,
        #[serde(default)]
        planned: Vec<lumenstage_core::history::PlannedSetlistAppearance>,
        #[serde(default)]
        filter: lumenstage_core::history::HistoryFilter,
        #[serde(default, rename = "referenceLocalDate")]
        reference_local_date: Option<String>,
    },
    HistoryRemote {
        #[serde(default)]
        query: BTreeMap<String, Value>,
    },
    Account {
        #[serde(deserialize_with = "parse_required_uuid")]
        id: Uuid,
        operation: AccountCommand,
    },
    Qr {
        text: String,
    },
}
#[derive(serde::Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum AccountCommand {
    OfferSuccession {
        #[serde(deserialize_with = "parse_required_uuid")]
        user: Uuid,
    },
    AcceptSuccession {
        token: String,
        password: String,
    },
    InviteMember {
        #[serde(deserialize_with = "parse_required_uuid")]
        user: Uuid,
    },
    RevokeInvitation {
        invitation: String,
    },
    CreateBand {
        name: String,
        #[serde(deserialize_with = "parse_required_uuid")]
        operation: Uuid,
    },
    Members,
    CreateMember {
        name: String,
        #[serde(deserialize_with = "parse_required_uuid")]
        operation: Uuid,
    },
    AddBandMember {
        #[serde(deserialize_with = "parse_required_uuid")]
        band: Uuid,
        #[serde(deserialize_with = "parse_required_uuid")]
        user: Uuid,
    },
    SetBandMemberRole {
        #[serde(deserialize_with = "parse_required_uuid")]
        band: Uuid,
        #[serde(deserialize_with = "parse_required_uuid")]
        user: Uuid,
        role: String,
        #[serde(rename = "expectedVersion")]
        expected_version: u64,
    },
    SetMemberRole {
        #[serde(deserialize_with = "parse_required_uuid")]
        user: Uuid,
        role: String,
        #[serde(rename = "expectedVersion")]
        expected_version: u64,
    },
    UpdateMember {
        #[serde(deserialize_with = "parse_required_uuid")]
        user: Uuid,
        #[serde(default, rename = "displayName")]
        display_name: Option<String>,
        #[serde(default)]
        role: Option<String>,
        #[serde(rename = "expectedVersion")]
        expected_version: u64,
    },
    DeleteMember {
        #[serde(deserialize_with = "parse_required_uuid")]
        user: Uuid,
    },
    RemoveBandMember {
        #[serde(deserialize_with = "parse_required_uuid")]
        band: Uuid,
        #[serde(deserialize_with = "parse_required_uuid")]
        user: Uuid,
    },
    DeviceLink,
    Reinforce {
        password: String,
    },
    Profile,
    ChangePassword {
        password: String,
    },
    RecoveryCodes,
    Sessions,
    Revoke {
        #[serde(default, deserialize_with = "parse_optional_uuid")]
        device: Option<Uuid>,
    },
}
#[derive(serde::Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum CatalogQuery {
    Song,
    Variants { after: Option<Uuid> },
    SingerKey { singer: Uuid },
}

pub async fn dispatch(
    state: &std::sync::Mutex<Collaboration>,
    command: Command,
) -> Result<Value, String> {
    let lock = || {
        state
            .lock()
            .map_err(|_| "Almacén colaborativo bloqueado".to_owned())
    };
    // HTTPS never holds the editor/store mutex.
    match command {
        Command::Catalog { scope, song, query } => {
            use proyecta_turso_sync::api::ApiFailure;
            let (id, path, generation, profile, cache_scope) = {
                let state = lock()?;
                state.require_shared_edit()?;
                let (id, _, active_scope, path, _) = state.active.as_ref().ok_or(LOCKED)?;
                if format!("{id}:{active_scope}") != scope {
                    return Err("El perfil o banda cambió".into());
                }
                (
                    *id,
                    path.clone(),
                    state.generation,
                    state.profile(*id)?,
                    active_scope.clone(),
                )
            };
            let api = ApiClient::new(&profile.base, profile.session.clone())
                .map_err(|_| "Sesión no válida")?;
            let (cache_key, result) = match query {
                CatalogQuery::Song => (Some(format!("song:{song}")), api.catalog_song(song).await),
                CatalogQuery::Variants { after } => (
                    after.is_none().then(|| format!("variants:{song}")),
                    api.catalog_variants(song, after).await,
                ),
                CatalogQuery::SingerKey { singer } => (
                    (singer == profile.user_id).then(|| format!("key:{song}:{singer}")),
                    api.singer_key(song, singer).await,
                ),
            };
            let mut state = lock()?;
            if state.generation != generation {
                return Err("El perfil o banda cambió".into());
            }
            if matches!(result, Err(ApiFailure::Reauthorize)) {
                state.mark_session_revoked(id);
                return Err("Sesión caducada o revocada; vuelve a iniciar sesión".into());
            }
            state.require_shared_edit()?;
            let store = SongbookStore::open(&path)?;
            match result {
                Ok(mut data) => {
                    if let Some(key) = cache_key {
                        let mut local = data.clone();
                        if local["variants"].is_array() {
                            local["variants"] = json!([]);
                            local["next"] = Value::Null;
                        }
                        store.remember_private_catalog(&cache_scope, &key, &local)?;
                    }
                    data["offline"] = Value::Bool(false);
                    Ok(data)
                }
                Err(ApiFailure::Retry | ApiFailure::Network) => {
                    let mut data = cache_key
                        .and_then(|key| store.private_catalog(&cache_scope, &key).ok().flatten())
                        .ok_or("Sin conexión y sin copia disponible del cancionero")?;
                    data["offline"] = Value::Bool(true);
                    Ok(data)
                }
                Err(_) => Err("No se pudo consultar el cancionero compartido".into()),
            }
        }
        Command::Account { id, operation } => {
            let profile = {
                let state = lock()?;
                if state.revoked_profiles.contains(&id) {
                    return Err("Sesión caducada o revocada; vuelve a iniciar sesión".into());
                }
                state.profile(id)?
            };
            let client = ApiClient::new(&profile.base, profile.session.clone())
                .map_err(|_| "Sesión no válida")?;
            let result = match operation {
                AccountCommand::InviteMember { user } => client.invite_member(user).await,
                AccountCommand::OfferSuccession { user } => client.offer_succession(user).await,
                AccountCommand::AcceptSuccession { token, password } => {
                    let token = Zeroizing::new(token);
                    let password = Zeroizing::new(password);
                    let result = client.accept_succession(&token, &password).await;
                    if result.is_ok() {
                        if let Ok(mut state) = lock() {
                            state.mark_session_revoked(id);
                        }
                    }
                    result
                }
                AccountCommand::RevokeInvitation { invitation } => {
                    client.revoke_invitation(&invitation).await
                }
                AccountCommand::CreateBand { name, operation } => {
                    client.create_band(name, operation).await
                }
                AccountCommand::Members => client.members().await,
                AccountCommand::CreateMember { name, operation } => {
                    client.create_member(&name, operation).await
                }
                AccountCommand::AddBandMember { band, user } => {
                    client.add_band_member(band, user).await
                }
                AccountCommand::SetBandMemberRole {
                    band,
                    user,
                    role,
                    expected_version,
                } => {
                    client
                        .set_band_member_role(band, user, &role, expected_version)
                        .await
                }
                AccountCommand::SetMemberRole {
                    user,
                    role,
                    expected_version,
                } => client.set_member_role(user, &role, expected_version).await,
                AccountCommand::UpdateMember {
                    user,
                    display_name,
                    role,
                    expected_version,
                } => {
                    client
                        .update_member(
                            user,
                            display_name.as_deref(),
                            role.as_deref(),
                            expected_version,
                        )
                        .await
                }
                AccountCommand::DeleteMember { user } => client.delete_member(user).await,
                AccountCommand::RemoveBandMember { band, user } => {
                    client.remove_band_member(band, user).await
                }
                AccountCommand::DeviceLink => client.device_link().await,
                AccountCommand::Reinforce { password } => client.reinforce(password).await,
                AccountCommand::Profile => client.profile().await,
                AccountCommand::ChangePassword { password } => {
                    let password = Zeroizing::new(password);
                    client.change_admin_password(&password).await
                }
                AccountCommand::RecoveryCodes => client.recovery_codes().await,
                AccountCommand::Sessions => client.sessions().await,
                AccountCommand::Revoke { device } => client.revoke(device).await,
            };
            result.map_err(|e| match e {
                proyecta_turso_sync::api::ApiFailure::Reauthorize => {
                    if let Ok(mut state) = lock() {
                        state.mark_session_revoked(id);
                    }
                    "Sesión caducada o revocada; vuelve a iniciar sesión".into()
                }
                proyecta_turso_sync::api::ApiFailure::Forbidden => {
                    "Requiere permiso suficiente o reforzar sesión administrativa (5 min)".into()
                }
                proyecta_turso_sync::api::ApiFailure::Conflict => {
                    "Conflicto de versión o estado; actualiza la vista e inténtalo de nuevo".into()
                }
                _ => "Sin conexión o error de servidor; los datos locales se conservan".into(),
            })
        }
        Command::RecoverTemporary {
            base,
            user_id,
            workspace_id,
            temporary_password,
            password,
        } => {
            let temporary_password = Zeroizing::new(temporary_password);
            let password = Zeroizing::new(password);
            ApiClient::recover_temporary(&base, user_id, workspace_id, &temporary_password, &password)
                .await.map_err(|_| "No se completó la recuperación. Comprueba los datos, la conexión o vuelve a intentarlo más tarde".into())
        }
        Command::RecoverAdminCode {
            base,
            user_id,
            code,
            password,
        } => {
            let code = Zeroizing::new(code);
            let password = Zeroizing::new(password);
            ApiClient::recover_admin_code(&base, user_id, &code, &password)
                .await
                .map_err(|error| match error {
                    proyecta_turso_sync::api::ApiFailure::Reauthorize => "El código o la identidad no son válidos, o el código ya se usó".into(),
                    _ => "No se completó la recuperación. Comprueba los datos, la conexión o vuelve a intentarlo más tarde".into(),
                })
        }
        Command::InvitationProfiles { base, token } => {
            ApiClient::invitation_profiles(&base, &token)
                .await
                .map_err(|_| "No se pudieron consultar perfiles; revisa la invitación".into())
        }
        Command::Link {
            base,
            token,
            name,
            label,
            existing_profile_id,
            profile_id,
        } => {
            let (generation, existing_session) = {
                let state = lock()?;
                if state.vault.is_none() {
                    return Err(LOCKED.into());
                }
                let session = match existing_profile_id {
                    Some(id) => Some(state.profile(id)?.session.clone()),
                    None => None,
                };
                (state.generation, session)
            };
            let profile = link_profile(
                base,
                Zeroizing::new(token),
                name,
                label,
                existing_session,
                profile_id,
            )
            .await?;
            let mut state = lock()?;
            if state.generation != generation {
                return Err("El perfil cambió durante la vinculación".into());
            }
            state.add_profile(profile)
        }
        Command::CreateWorkspace {
            base,
            token,
            workspace_name,
            name,
            password,
        } => {
            let generation = {
                let state = lock()?;
                if state.vault.is_none() {
                    return Err(LOCKED.into());
                }
                state.generation
            };
            let response =
                ApiClient::create_workspace(&base, &token, &workspace_name, &name, &password)
                    .await
                    .map_err(|e| {
                        match e {
                proyecta_turso_sync::api::ApiFailure::Reauthorize
                | proyecta_turso_sync::api::ApiFailure::Forbidden => {
                    "Autorización de plataforma no válida para crear iglesia".to_owned()
                }
                proyecta_turso_sync::api::ApiFailure::InvalidRequest => {
                    "Revisa la URL, el nombre de iglesia y la contraseña (mínimo 15 caracteres)"
                        .to_owned()
                }
                _ => "No se pudo crear la iglesia; revisa conexión".to_owned(),
            }
                    })?;
            let profile = profile_from_auth(base, name, response)?;
            let mut state = lock()?;
            if state.generation != generation {
                return Err("El perfil cambió durante la creación".into());
            }
            state.add_profile(profile)
        }
        Command::AccountLogin {
            id,
            password,
            label,
        } => {
            let (generation, profile) = {
                let state = lock()?;
                (state.generation, state.profile(id)?)
            };
            let password = Zeroizing::new(password);
            let response = ApiClient::account_login(
                &profile.base,
                profile.workspace_id,
                profile.user_id,
                &password,
                &label,
            )
            .await
            .map_err(|_| "No se pudo iniciar sesión; revisa la contraseña y la conexión")?;
            let profile =
                profile_from_auth(profile.base.clone(), profile.display_name.clone(), response)?;
            let mut state = lock()?;
            if state.generation != generation {
                return Err("El perfil cambió durante el inicio de sesión".into());
            }
            state.add_profile(profile)
        }
        Command::AdminLogin {
            base,
            workspace_name,
            display_name,
            password,
            label,
        } => {
            let generation = {
                let state = lock()?;
                if state.vault.is_none() {
                    return Err(LOCKED.into());
                }
                state.generation
            };
            let response = ApiClient::admin_login(
                &base,
                &workspace_name,
                display_name.as_deref(),
                &password,
                &label,
            )
            .await
            .map_err(|e| match e {
                proyecta_turso_sync::api::ApiFailure::Reauthorize
                | proyecta_turso_sync::api::ApiFailure::Forbidden => {
                    "Iglesia o contraseña no válidas".to_owned()
                }
                proyecta_turso_sync::api::ApiFailure::Retry => {
                    "Demasiados intentos; espera unos minutos".to_owned()
                }
                proyecta_turso_sync::api::ApiFailure::InvalidRequest => {
                    "Revisa la URL, el nombre de iglesia y la contraseña".to_owned()
                }
                _ => "No se pudo iniciar sesión; revisa conexión".to_owned(),
            })?;
            let resolved_name = response["displayName"]
                .as_str()
                .map(str::to_owned)
                .or(display_name)
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(workspace_name);
            let profile = profile_from_auth(base, resolved_name, response)?;
            let mut state = lock()?;
            if state.generation != generation {
                return Err("El perfil cambió durante el acceso".into());
            }
            state.add_profile(profile)
        }
        Command::HistoryRemote { query } => {
            let (active_id, profile, generation) = {
                let state = lock()?;
                let active_id = state.active.as_ref().map(|a| a.0).ok_or(LOCKED)?;
                if state.revoked_profiles.contains(&active_id) {
                    return Err("Sesión caducada o revocada; vuelve a iniciar sesión".into());
                }
                (active_id, state.profile(active_id)?, state.generation)
            };
            let client = ApiClient::new(&profile.base, profile.session.clone())
                .map_err(|_| "Sesión no válida")?;
            let pairs_owned: Vec<(String, String)> = query
                .into_iter()
                .filter_map(|(k, v)| match v {
                    Value::String(s) if !s.trim().is_empty() => Some((k, s)),
                    Value::Number(n) => Some((k, n.to_string())),
                    _ => None,
                })
                .collect();
            let pair_refs: Vec<(&str, &str)> = pairs_owned
                .iter()
                .map(|(k, v)| (k.as_str(), v.as_str()))
                .collect();
            client.history(&pair_refs).await.map_err(|e| match e {
                proyecta_turso_sync::api::ApiFailure::Reauthorize => {
                    if let Ok(mut state) = lock() {
                        if state.generation == generation {
                            state.mark_session_revoked(active_id);
                        }
                    }
                    "Sesión caducada o revocada; vuelve a iniciar sesión".to_owned()
                }
                proyecta_turso_sync::api::ApiFailure::Forbidden => {
                    "Sin autorización para consultar ese alcance del historial".to_owned()
                }
                _ => "Sin conexión al historial remoto; se conserva la caché local".to_owned(),
            })
        }
        Command::Bands { id } => {
            let (profile, generation) = {
                let state = lock()?;
                if state.revoked_profiles.contains(&id) {
                    return Err("Sesión caducada o revocada; vuelve a iniciar sesión".into());
                }
                (state.profile(id)?, state.generation)
            };
            let client = ApiClient::new(&profile.base, profile.session.clone())
                .map_err(|_| "Sesión no válida")?;
            let bands = client.bands().await.map_err(|e| {
                if matches!(e, proyecta_turso_sync::api::ApiFailure::Reauthorize) {
                    if let Ok(mut state) = lock() {
                        state.mark_session_revoked(id);
                    }
                    "Sesión caducada o revocada; vuelve a iniciar sesión".to_owned()
                } else {
                    "Revisa conexión o autorización; se conserva la caché".to_owned()
                }
            })?["bands"]
                .as_array()
                .ok_or("Bandas no válidas")?
                .clone();
            let workspace_name = if profile.workspace_name.is_empty() {
                client
                    .profile()
                    .await
                    .ok()
                    .and_then(|p| p["workspaceName"].as_str().map(str::to_owned))
            } else {
                None
            };
            let mut state = lock()?;
            if state.generation != generation {
                return Err("El perfil cambió".into());
            }
            let vault = state.vault.as_mut().ok_or(LOCKED)?;
            let target = vault
                .profiles
                .iter_mut()
                .find(|p| p.id == id)
                .ok_or(LOCKED)?;
            target.bands = bands;
            if let Some(name) = workspace_name {
                target.workspace_name = name;
            }
            vault.save()?;
            state.status()
        }
        other => {
            let mut state = lock()?;
            match other {
                Command::OpenDeviceProfiles | Command::MigrateDeviceProfiles { .. } => {
                    Err("Protección disponible solo en el dispositivo móvil".into())
                }
                Command::Unlock { phrase } => state.unlock(phrase),
                Command::Lock => {
                    state.lock_explicitly();
                    state.status()
                }
                Command::LocalOnly => state.use_local_only(),
                Command::Status | Command::SyncStatus => state.status(),
                Command::SaveDraft { scope, id, draft } => {
                    state.require_shared_edit()?;
                    let (_, _, current_scope, path, _) = state.active.as_ref().ok_or(LOCKED)?;
                    if scope
                        != format!("{}:{current_scope}", state.active.as_ref().ok_or(LOCKED)?.0)
                    {
                        return Err("El perfil o banda cambió; no se guardó en otro ámbito".into());
                    }
                    SongbookStore::open(path)?.save_api_draft(current_scope, id, &draft)?;
                    Ok(Value::Null)
                }
                Command::StageSong {
                    scope,
                    song,
                    base_version,
                    base_revision,
                } => {
                    state.require_shared_edit()?;
                    let (profile, _, current_scope, path, _) =
                        state.active.as_ref().ok_or(LOCKED)?;
                    if scope != format!("{profile}:{current_scope}") {
                        return Err("El perfil o banda cambió; no se guardó en otro ámbito".into());
                    }
                    if (base_version == 0) != base_revision.is_none() {
                        return Err("Revisión de origen no válida".into());
                    }
                    let value = serde_json::to_value(&song).map_err(|_| "Canción no válida")?;
                    proyecta_turso_sync::api::validate_song(&value)
                        .map_err(|_| "Canción no válida")?;
                    SongbookStore::open(path)?.save_shared_song_edit(
                        current_scope,
                        song.id,
                        &value,
                        base_version,
                        base_revision,
                    )?;
                    Ok(Value::Null)
                }
                Command::SyncLocalSongbook {
                    scope: expected_scope,
                } => {
                    if let Some(expected) = expected_scope.as_deref() {
                        let (profile, _, scope, _, _) = state.active.as_ref().ok_or(LOCKED)?;
                        if expected != format!("{profile}:{scope}") {
                            return Err(
                                "La iglesia activa cambió; revisa el destino antes de sincronizar"
                                    .into(),
                            );
                        }
                    }
                    let (_, _, scope, path, _) = state.active.as_ref().ok_or(LOCKED)?;
                    let mut store = SongbookStore::open(path)?;
                    if store.api_position(scope)?.1 {
                        return Err("Primero descarga el cancionero de esta iglesia".into());
                    }
                    let queued = store.queue_shared_song_edits(scope)?;
                    state.signal(SyncSignal::Reconnect);
                    Ok(json!({"queued":queued}))
                }
                Command::Drafts { after } => {
                    let (_, _, scope, path, _) = state.active.as_ref().ok_or(LOCKED)?;
                    serde_json::to_value(SongbookStore::open(path)?.api_drafts(scope, &after)?)
                        .map_err(|_| "Borradores no disponibles".into())
                }
                Command::PrepareSong {
                    chart,
                    title,
                    key,
                    id,
                    original,
                } => {
                    if chart.len() > 15000 {
                        return Err("Canción demasiado grande".into());
                    }
                    let parsed =
                        lumenstage_core::rehearsal::parse_chordpro(&chart, "propuesta.cho")?;
                    let mut song = if let Some(mut song) = original {
                        if id.is_some_and(|id| id != song.id) {
                            return Err("La edición no corresponde a esta canción".into());
                        }
                        song.slides = parsed.slides;
                        song.chords = if song.chords.is_empty() {
                            parsed.chords
                        } else {
                            chart
                        };
                        song
                    } else {
                        parsed
                    };
                    song.title = title;
                    song.key = key;
                    if let Some(id) = id {
                        song.id = id;
                    }
                    let value = serde_json::to_value(song).map_err(|_| "Canción no válida")?;
                    proyecta_turso_sync::api::validate_song(&value)
                        .map_err(|_| "Canción no válida")?;
                    Ok(value)
                }
                Command::VariantView {
                    song,
                    sections,
                    base_sections,
                    music,
                } => serde_json::to_value(lumenstage_core::catalog::catalog_reader(
                    &song,
                    &sections,
                    &base_sections,
                    music,
                )?)
                .map_err(|_| "No se pudo preparar la variante".into()),
                Command::PersonalView {
                    song,
                    semitones,
                    target_key,
                } => {
                    let song = if let Some(target) = target_key {
                        lumenstage_core::rehearsal::song_in_key(&song, &target)?
                    } else {
                        song
                    };
                    let id = song.id;
                    let library = lumenstage_core::rehearsal::RehearsalLibrary {
                        songs: vec![song],
                        setlists: vec![],
                    };
                    serde_json::to_value(library.rehearsal_view(id, semitones)?)
                        .map_err(|_| "Lectura no disponible".into())
                }
                Command::Activate {
                    id,
                    band,
                    foreground,
                } => state.activate_foreground(id, band, foreground),
                Command::Documents { kind, after } => {
                    serde_json::to_value(state.documents(&kind, &after)?)
                        .map_err(|_| "Documentos no disponibles".into())
                }
                Command::Queue {
                    scope,
                    operation,
                    draft,
                } => {
                    if state
                        .active
                        .as_ref()
                        .map(|a| format!("{}:{}", a.0, a.2))
                        .as_ref()
                        != Some(&scope)
                    {
                        return Err(
                            "El perfil o banda cambió; conserva el borrador original".into()
                        );
                    }
                    state.queue(&operation, &draft)?;
                    state.status()
                }
                Command::Resolve {
                    scope,
                    id,
                    replacement,
                    draft,
                } => {
                    if state
                        .active
                        .as_ref()
                        .map(|a| format!("{}:{}", a.0, a.2))
                        .as_ref()
                        != Some(&scope)
                    {
                        return Err("El perfil o banda cambió".into());
                    }
                    state.resolve(id, replacement.as_ref().map(|op| (op, &draft)))?;
                    state.status()
                }
                Command::Foreground { active } => {
                    state.signal(SyncSignal::Foreground(active));
                    Ok(Value::Null)
                }
                Command::Reconnect => {
                    if let Some((active_id, _, _, _, (_, reports, _))) = &state.active {
                        if reports.borrow().needs_authentication
                            || state.revoked_profiles.contains(active_id)
                        {
                            return Err(
                                "Sesión caducada o revocada; vuelve a iniciar sesión".into()
                            );
                        }
                    }
                    state.signal(SyncSignal::Reconnect);
                    state.status()
                }
                Command::HistoryQuery { records, filter } => {
                    serde_json::to_value(lumenstage_core::history::query_confirmed_history(
                        &records, &filter,
                    ))
                    .map_err(|_| "No se pudo consultar el historial".into())
                }
                Command::HistoryStats {
                    records,
                    catalog,
                    planned,
                    filter,
                    reference_local_date,
                } => serde_json::to_value(lumenstage_core::history::compute_history_statistics(
                    &records,
                    &catalog,
                    &planned,
                    &filter,
                    reference_local_date
                        .as_deref()
                        .filter(|d| !d.trim().is_empty()),
                ))
                .map_err(|_| "No se pudieron calcular las estadísticas".into()),
                Command::Qr { text } => {
                    let svg = qrcode::QrCode::new(text.as_bytes())
                        .map_err(|_| "No se pudo generar el código QR".to_owned())?
                        .render::<qrcode::render::svg::Color>()
                        .min_dimensions(180, 180)
                        .build();
                    Ok(json!({ "svg": svg }))
                }
                _ => unreachable!(),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn selected_profile_commands_require_uuid_and_idempotency() {
        use super::{AccountCommand, Command};
        let valid = serde_json::json!({"action":"link","base":"https://api.example/v1","token":"token","name":"John","label":"PC","profileId":"a35dff07-88ee-45a3-b7ef-02a208c1c151"});
        assert!(matches!(
            serde_json::from_value::<Command>(valid.clone()),
            Ok(Command::Link {
                profile_id: Some(_),
                ..
            })
        ));
        let mut invalid = valid;
        invalid["profileId"] = serde_json::json!("not-a-uuid");
        assert!(serde_json::from_value::<Command>(invalid).is_err());
        assert!(serde_json::from_value::<AccountCommand>(
            serde_json::json!({"kind":"createMember","name":"John"})
        )
        .is_err());
        assert!(serde_json::from_value::<AccountCommand>(serde_json::json!({"kind":"createMember","name":"John","operation":"a35dff07-88ee-45a3-b7ef-02a208c1c151"})).is_ok());
        assert!(serde_json::from_value::<AccountCommand>(serde_json::json!({"kind":"updateMember","user":"a35dff07-88ee-45a3-b7ef-02a208c1c151","displayName":"John Editado","role":"editor","expectedVersion":1})).is_ok());
        assert!(serde_json::from_value::<AccountCommand>(
            serde_json::json!({"kind":"deleteMember","user":"a35dff07-88ee-45a3-b7ef-02a208c1c151"})
        )
        .is_ok());
        assert!(serde_json::from_value::<AccountCommand>(
            serde_json::json!({"kind":"deleteMember","user":"not-a-uuid"})
        )
        .is_err());
    }
    use super::*;
    #[test]
    fn device_profiles_open_without_phrase_and_preserve_existing_vaults() {
        let root = std::env::temp_dir().join(format!("device-profiles-{}", Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let id = Uuid::new_v4();
        let mut state = Collaboration::new(root.clone());
        state.open_device_profiles().unwrap();
        state
            .add_profile(Profile {
                id,
                base: "https://synthetic.invalid/v1".into(),
                user_id: Uuid::new_v4(),
                workspace_id: Uuid::new_v4(),
                workspace_name: "Synthetic".into(),
                display_name: "Synthetic".into(),
                session: "a".repeat(64),
                bands: vec![],
            })
            .unwrap();
        let key = std::fs::read(root.join("profiles.device-key")).unwrap();
        assert!(!key.windows(64).any(|w| w == "a".repeat(64).as_bytes()));
        state.lock();
        drop(state);
        let mut reopened = Collaboration::new(root.clone());
        reopened.open_device_profiles().unwrap();
        assert_eq!(reopened.profile(id).unwrap().id, id);
        reopened.lock();
        drop(reopened);
        let prior = std::fs::read(root.join("profiles.device-vault")).unwrap();
        std::fs::remove_file(root.join("profiles.device-key")).unwrap();
        let mut orphan = Collaboration::new(root.clone());
        assert!(orphan.open_device_profiles().is_err());
        assert_eq!(
            std::fs::read(root.join("profiles.device-vault")).unwrap(),
            prior
        );
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn migrating_device_profiles_keeps_original_vault_and_reopens_without_old_phrase() {
        let root = std::env::temp_dir().join(format!("device-migrate-{}", Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let mut state = Collaboration::new(root.clone());
        let id = Uuid::new_v4();
        let phrase = "synthetic legacy phrase";
        state.unlock(phrase.into()).unwrap();
        state
            .add_profile(Profile {
                id,
                base: "https://synthetic.invalid/v1".into(),
                user_id: Uuid::new_v4(),
                workspace_id: Uuid::new_v4(),
                workspace_name: "Synthetic".into(),
                display_name: "Synthetic".into(),
                session: "a".repeat(64),
                bands: vec![],
            })
            .unwrap();
        state.lock();
        let original = std::fs::read(root.join("profiles.vault")).unwrap();
        assert!(state
            .migrate_device_profiles("incorrect phrase for test".into())
            .is_err());
        assert!(!root.join("profiles.device-vault").exists());
        state.migrate_device_profiles(phrase.into()).unwrap();
        assert_eq!(state.profile(id).unwrap().id, id);
        assert_eq!(
            std::fs::read(root.join("profiles.vault")).unwrap(),
            original
        );
        state.lock();
        drop(state);
        let mut reopened = Collaboration::new(root.clone());
        reopened.open_device_profiles().unwrap();
        assert_eq!(reopened.profile(id).unwrap().id, id);
        assert_eq!(
            std::fs::read(root.join("profiles.vault")).unwrap(),
            original
        );
        drop(reopened);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[tokio::test]
    async fn staged_song_command_queues_explicitly_without_network_and_survives_restart() {
        let root = std::env::temp_dir().join(format!("collaboration-staged-{}", Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let mut state = Collaboration::new(root.clone());
        let phrase = "synthetic local unlock phrase";
        state.unlock(phrase.into()).unwrap();
        let profile_id = Uuid::new_v4();
        state
            .add_profile(Profile {
                id: profile_id,
                base: "https://synthetic.invalid/v1".into(),
                user_id: Uuid::new_v4(),
                workspace_id: Uuid::new_v4(),
                workspace_name: "Synthetic".into(),
                display_name: "Synthetic".into(),
                session: "a".repeat(64),
                bands: vec![],
            })
            .unwrap();
        state.activate_foreground(profile_id, None, false).unwrap();
        let (_, _, scope, path, _) = state.active.as_ref().unwrap();
        SongbookStore::open(path)
            .unwrap()
            .accept_api_page(
                scope,
                &json!({"cursor":"c","complete":true,"documents":[]}),
                true,
            )
            .unwrap();
        let scope = state.status().unwrap()["active"]["scope"]
            .as_str()
            .unwrap()
            .to_owned();
        let song:lumenstage_core::Song=serde_json::from_value(json!({"id":Uuid::new_v4(),"title":"Synthetic","author":"","slides":[{"id":Uuid::new_v4(),"body":"Text"}],"chords":""})).unwrap();
        let mutex = std::sync::Mutex::new(state);
        assert!(mutex
            .lock()
            .unwrap()
            .sync_local_songbook(&[], Some("otra-iglesia"))
            .is_err());
        assert!(mutex
            .lock()
            .unwrap()
            .stage_seen_song(&song, Some(&song), Some("otra-iglesia"))
            .is_err());
        dispatch(
            &mutex,
            Command::StageSong {
                scope,
                song: song.clone(),
                base_version: 0,
                base_revision: None,
            },
        )
        .await
        .unwrap();
        assert!(mutex.lock().unwrap().status().unwrap()["active"]["pending"]
            .as_array()
            .unwrap()
            .is_empty());
        assert_eq!(
            dispatch(&mutex, Command::SyncLocalSongbook { scope: None })
                .await
                .unwrap()["queued"],
            1
        );
        mutex.lock().unwrap().lock();
        drop(mutex);
        tokio::task::yield_now().await;
        let mut reopened = Collaboration::new(root.clone());
        reopened.unlock(phrase.into()).unwrap();
        reopened
            .activate_foreground(profile_id, None, false)
            .unwrap();
        let pending = reopened.status().unwrap();
        assert_eq!(pending["active"]["pending"][0]["action"], "song.sync");
        assert_eq!(reopened.official_songs().unwrap()[0].id, song.id);
        reopened.lock();
        drop(reopened);
        tokio::task::yield_now().await;
        std::fs::remove_dir_all(root).unwrap();
    }
    #[tokio::test]
    async fn switching_profiles_rejects_stale_saves_and_preserves_isolated_pending_drafts_after_restart(
    ) {
        let root = std::env::temp_dir().join(format!("collaboration-{}", Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let mut state = Collaboration::new(root.clone());
        let phrase = "synthetic local unlock phrase";
        state.unlock(phrase.into()).unwrap();
        let mut ids = Vec::new();
        for _ in 0..2 {
            let profile = Profile {
                id: Uuid::new_v4(),
                base: "https://unused.invalid/v1".into(),
                user_id: Uuid::new_v4(),
                workspace_id: Uuid::new_v4(),
                workspace_name: "Synthetic".into(),
                display_name: "Synthetic".into(),
                session: "a".repeat(64),
                bands: vec![],
            };
            ids.push(profile.id);
            state.add_profile(profile).unwrap();
        }
        state.activate_foreground(ids[0], None, false).unwrap();
        let first_scope = state.status().unwrap()["active"]["scope"]
            .as_str()
            .unwrap()
            .to_owned();
        let op = ApiOperation {
            id: Uuid::new_v4(),
            entity_id: Uuid::new_v4(),
            action: "song.propose".into(),
            base_version: 0,
            document: json!({"synthetic":true}),
        };
        state.queue(&op, &json!({"title":"draft A"})).unwrap();
        let encoded = state.status().unwrap().to_string();
        assert!(!encoded.contains(&"a".repeat(64)));
        state.activate_foreground(ids[1], None, false).unwrap();
        assert!(state.status().unwrap()["active"]["pending"]
            .as_array()
            .unwrap()
            .is_empty());
        let mutex = std::sync::Mutex::new(state);
        assert!(dispatch(
            &mutex,
            Command::Queue {
                scope: first_scope,
                operation: op,
                draft: json!({})
            }
        )
        .await
        .is_err());
        {
            mutex.lock().unwrap().lock();
        }
        tokio::task::yield_now().await;
        let mut reopened = Collaboration::new(root.clone());
        reopened.unlock(phrase.into()).unwrap();
        reopened.activate_foreground(ids[0], None, false).unwrap();
        assert_eq!(
            reopened.status().unwrap()["active"]["pending"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert_eq!(reopened.documents("song", "").unwrap().len(), 0);
        let old_scope = reopened.status().unwrap()["active"]["scope"].clone();
        let mut other_server = reopened.profile(ids[0]).unwrap();
        other_server.id = Uuid::new_v4();
        other_server.base = "https://other.invalid/v1".into();
        let other_id = other_server.id;
        reopened.add_profile(other_server).unwrap();
        reopened.activate_foreground(other_id, None, false).unwrap();
        assert_ne!(reopened.status().unwrap()["active"]["scope"], old_scope);
        assert!(reopened.status().unwrap()["active"]["pending"]
            .as_array()
            .unwrap()
            .is_empty());
        reopened.activate_foreground(ids[0], None, false).unwrap();
        let mut relinked = reopened.profile(ids[0]).unwrap();
        relinked.id = Uuid::new_v4();
        relinked.session = "b".repeat(64);
        let linked = reopened.add_profile(relinked).unwrap();
        assert_eq!(linked["linkedProfileId"], json!(ids[0]));
        assert_eq!(reopened.profile(ids[0]).unwrap().session, "b".repeat(64));
        reopened.activate_foreground(ids[0], None, false).unwrap();
        assert_eq!(
            reopened.status().unwrap()["active"]["pending"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        // Empty UUID strings must yield actionable errors instead of low-level length errors.
        let empty_id: Result<Command, _> = serde_json::from_value(json!({
            "action": "activate",
            "id": "",
            "band": ""
        }));
        assert!(empty_id.is_err());
        let empty_opt: Command = serde_json::from_value(json!({
            "action": "activate",
            "id": ids[0],
            "band": ""
        }))
        .unwrap();
        assert!(matches!(empty_opt, Command::Activate { band: None, .. }));

        // Verify multi-church official_songs() cache isolation and merge with local songs.
        let song_a = lumenstage_core::rehearsal::parse_chordpro(
            "{title: Canto Iglesia A}\n{key: G}\n[G]Hola",
            "a.cho",
        )
        .unwrap();
        let song_b = lumenstage_core::rehearsal::parse_chordpro(
            "{title: Canto Iglesia B}\n{key: D}\n[D]Hola",
            "b.cho",
        )
        .unwrap();
        let local_song = lumenstage_core::rehearsal::parse_chordpro(
            "{title: Canto Local}\n{key: C}\n[C]Local",
            "local.cho",
        )
        .unwrap();
        reopened.activate_foreground(ids[0], None, false).unwrap();
        let scope_a = format!(
            "{}:{}:",
            reopened.profile(ids[0]).unwrap().workspace_id,
            reopened.profile(ids[0]).unwrap().user_id
        );
        SongbookStore::open(&root.join(format!("api-{}.sqlite3", ids[0])))
            .unwrap()
            .accept_api_page(
                &scope_a,
                &json!({
                    "documents": [{
                        "entityType": "song",
                        "document": { "id": song_a.id, "version": 1, "revision": 1, "deleted": false, "song": song_a }
                    }],
                    "cursor": "c1",
                    "complete": true
                }),
                true,
            )
            .unwrap();
        reopened.activate_foreground(ids[1], None, false).unwrap();
        let scope_b = format!(
            "{}:{}:",
            reopened.profile(ids[1]).unwrap().workspace_id,
            reopened.profile(ids[1]).unwrap().user_id
        );
        SongbookStore::open(&root.join(format!("api-{}.sqlite3", ids[1])))
            .unwrap()
            .accept_api_page(
                &scope_b,
                &json!({
                    "documents": [{
                        "entityType": "song",
                        "document": { "id": song_b.id, "version": 1, "revision": 1, "deleted": false, "song": song_b }
                    }],
                    "cursor": "c2",
                    "complete": true
                }),
                true,
            )
            .unwrap();
        assert_eq!(reopened.official_songs().unwrap(), vec![song_b.clone()]);
        reopened.activate_foreground(ids[0], None, false).unwrap();
        assert_eq!(reopened.official_songs().unwrap(), vec![song_a.clone()]);
        let merged = lumenstage_core::merge_official_songs(
            vec![local_song.clone()],
            reopened.official_songs().unwrap(),
        );
        assert_eq!(merged, vec![local_song, song_a]);
        reopened.lock();
        assert!(reopened.official_songs().unwrap().is_empty());
        tokio::task::yield_now().await;
        drop(mutex);
        drop(reopened);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[tokio::test]
    async fn revoked_session_stops_sync_and_requires_relogin_preserving_local_data() {
        let root = std::env::temp_dir().join(format!("collaboration-revoked-{}", Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let mut state = Collaboration::new(root.clone());
        let phrase = "synthetic local unlock phrase";
        state.unlock(phrase.into()).unwrap();
        let profile_id = Uuid::new_v4();
        let user_id = Uuid::new_v4();
        let workspace_id = Uuid::new_v4();
        state
            .add_profile(Profile {
                id: profile_id,
                base: "https://synthetic.invalid/v1".into(),
                user_id,
                workspace_id,
                workspace_name: "Iglesia".into(),
                display_name: "Admin".into(),
                session: "a".repeat(64),
                bands: vec![],
            })
            .unwrap();
        state.activate_foreground(profile_id, None, false).unwrap();
        let (_, _, scope, path, _) = state.active.as_ref().unwrap();
        let revoked_cache_path = path.clone();
        let song = lumenstage_core::rehearsal::parse_chordpro(
            "{title: Guardada}\n{key: C}\n[C]Texto",
            "saved.cho",
        )
        .unwrap();
        SongbookStore::open(path)
            .unwrap()
            .accept_api_page(
                scope,
                &json!({"cursor":"c1","complete":true,"documents":[{"entityType":"song","document":{"id":song.id,"version":1,"revision":1,"deleted":false,"song":song}}]}),
                true,
            )
            .unwrap();
        state.mark_session_revoked(profile_id);
        let status = state.status().unwrap();
        assert_eq!(status["profiles"][0]["needsAuthentication"], true);
        assert_eq!(status["active"]["needsAuthentication"], true);
        assert_eq!(status["active"]["phase"], "reauthorize");
        assert_eq!(status["active"]["stopped"], true);
        assert!(state.official_songs().unwrap().is_empty());
        assert_eq!(
            SongbookStore::open(&revoked_cache_path)
                .unwrap()
                .connection
                .query_row(
                    "SELECT count(*) FROM api_cache WHERE kind='song'",
                    [],
                    |row| row.get::<_, i64>(0),
                )
                .unwrap(),
            1
        );
        let mutex = std::sync::Mutex::new(state);
        assert!(dispatch(
            &mutex,
            Command::Account {
                id: profile_id,
                operation: AccountCommand::Members,
            }
        )
        .await
        .is_err());
        assert!(mutex
            .lock()
            .unwrap()
            .activate_foreground(profile_id, None, false)
            .is_err());
        let mut relinked = mutex.lock().unwrap().profile(profile_id).unwrap();
        relinked.id = Uuid::new_v4();
        relinked.session = "b".repeat(64);
        mutex.lock().unwrap().add_profile(relinked).unwrap();
        let restored = mutex.lock().unwrap().status().unwrap();
        assert_eq!(restored["profiles"][0]["needsAuthentication"], false);
        assert_eq!(mutex.lock().unwrap().official_songs().unwrap().len(), 0);
        mutex
            .lock()
            .unwrap()
            .activate_foreground(profile_id, None, false)
            .unwrap();
        assert!(mutex.lock().unwrap().official_songs().unwrap().is_empty());
        mutex.lock().unwrap().lock();
        drop(mutex);
        tokio::task::yield_now().await;
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[cfg(test)]
mod editing_metadata_tests {
    use super::*;
    #[tokio::test]
    async fn proposal_edits_preserve_existing_metadata_and_legacy_chart_without_mutating_source() {
        let mut original = lumenstage_core::rehearsal::parse_chordpro(
            "{title: Original}\n{key: C}\n[C]Letra",
            "source.cho",
        )
        .unwrap();
        original.author = "Autor".into();
        original.artist = "Artista".into();
        original.bpm = Some(92.0);
        original.time_signature = "6/8".into();
        original.notes = "Notas privadas".into();
        original.source_metadata = Some(json!({"preserve":true}));
        original.chords = "[C]Letra".into();
        let source = serde_json::to_value(&original).unwrap();
        let state = std::sync::Mutex::new(Collaboration::new(std::path::PathBuf::new()));
        let edited = dispatch(
            &state,
            Command::PrepareSong {
                chart: "[D]Nueva letra".into(),
                title: "Editada".into(),
                key: "D".into(),
                id: Some(original.id),
                original: Some(original.clone()),
            },
        )
        .await
        .unwrap();
        for field in [
            "id",
            "author",
            "artist",
            "bpm",
            "timeSignature",
            "notes",
            "sourceMetadata",
        ] {
            assert_eq!(edited[field], source[field]);
        }
        assert_eq!(edited["chords"], "[D]Nueva letra");
        assert_eq!(edited["title"], "Editada");
        assert_eq!(serde_json::to_value(original).unwrap(), source);
    }
    #[tokio::test]
    async fn device_profiles_restore_last_active_profile_without_exposing_secrets() {
        let root = std::env::temp_dir().join(format!("device-restore-{}", Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let id = Uuid::new_v4();
        let song_id = Uuid::new_v4();
        let workspace_id = Uuid::new_v4();
        let user_id = Uuid::new_v4();
        let session_secret = "b".repeat(64);
        {
            let mut state = Collaboration::new(root.clone());
            state.open_device_profiles().unwrap();
            state
                .add_profile(Profile {
                    id,
                    base: "https://synthetic.invalid/v1".into(),
                    user_id,
                    workspace_id,
                    workspace_name: "Atelier".into(),
                    display_name: "Músico".into(),
                    session: session_secret.clone(),
                    bands: vec![],
                })
                .unwrap();
            state.activate_foreground(id, None, false).unwrap();
            let (_, _, scope, path, _) = state.active.as_ref().unwrap();
            SongbookStore::open(path)
                .unwrap()
                .accept_api_page(
                    scope,
                    &json!({
                        "cursor": "c1",
                        "complete": true,
                        "documents": [{
                            "entityType": "song",
                            "document": {
                                "id": song_id,
                                "version": 1,
                                "revision": 1,
                                "deleted": false,
                                "song": {
                                    "id": song_id,
                                    "title": "Canto Atelier",
                                    "author": "",
                                    "slides": [{"id": Uuid::new_v4(), "body": "Coro"}],
                                    "chords": "[C]Coro"
                                }
                            }
                        }]
                    }),
                    true,
                )
                .unwrap();
            assert_eq!(state.official_songs().unwrap().len(), 1);
        }
        let active_file = std::fs::read_to_string(root.join("device-active.json")).unwrap();
        assert!(!active_file.contains(&session_secret));

        let mut reopened = Collaboration::new(root.clone());
        reopened.open_device_profiles().unwrap();
        let status = reopened.restore_device_profile(false).unwrap();
        assert_eq!(status["active"]["id"], json!(id));
        let songs = reopened.official_songs().unwrap();
        assert_eq!(songs.len(), 1);
        assert_eq!(songs[0].title, "Canto Atelier");
        reopened.lock();
        drop(reopened);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[tokio::test]
    async fn device_profiles_respect_explicit_user_lock_across_restart() {
        let root = std::env::temp_dir().join(format!("device-lock-{}", Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let id = Uuid::new_v4();
        let workspace_id = Uuid::new_v4();
        let user_id = Uuid::new_v4();
        {
            let mut state = Collaboration::new(root.clone());
            state.open_device_profiles().unwrap();
            state
                .add_profile(Profile {
                    id,
                    base: "https://synthetic.invalid/v1".into(),
                    user_id,
                    workspace_id,
                    workspace_name: "Atelier".into(),
                    display_name: "Músico".into(),
                    session: "c".repeat(64),
                    bands: vec![],
                })
                .unwrap();
            state.activate_foreground(id, None, false).unwrap();
            state.lock_explicitly();
        }

        let mut reopened = Collaboration::new(root.clone());
        reopened.open_device_profiles().unwrap();
        let status = reopened.restore_device_profile(false).unwrap();
        assert!(status["active"].is_null());

        let status = reopened.activate_foreground(id, None, false).unwrap();
        assert_eq!(status["active"]["id"], json!(id));

        let mut after_unlock = Collaboration::new(root.clone());
        after_unlock.open_device_profiles().unwrap();
        let restored = after_unlock.restore_device_profile(false).unwrap();
        assert_eq!(restored["active"]["id"], json!(id));
        after_unlock.lock();
        drop(after_unlock);
        std::fs::remove_dir_all(root).unwrap();
    }
}
