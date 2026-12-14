//! Native product adapter: isolated HTTPS store and durable per-profile credentials.
use crate::{
    api::{ApiSync, ApiSyncTask, SyncSignal},
    profiles::{Profile, Vault},
    SongbookStore,
};
use proyecta_turso_sync::api::{ApiClient, ApiOperation};
use serde_json::{json, Value};
use std::{path::PathBuf, sync::Arc};
use uuid::Uuid;
use zeroize::Zeroizing;

const LOCKED: &str = "Desbloquea un perfil local";
pub struct Collaboration {
    root: PathBuf,
    vault: Option<Vault>,
    generation: u64,
    active: Option<(Uuid, Option<Uuid>, String, PathBuf, ApiSyncTask)>,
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
        }
    }
    pub fn unlock(&mut self, phrase: String) -> Result<Value, String> {
        self.lock();
        self.vault = Some(Vault::open(
            &self.root.join("profiles.vault"),
            Zeroizing::new(phrase),
        )?);
        self.status()
    }
    pub fn lock(&mut self) {
        self.generation = self.generation.wrapping_add(1);
        if let Some((_, _, _, _, (_, _, task))) = self.active.take() {
            task.abort();
        }
        self.vault = None;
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
            return self.linked_profile_status(id);
        }
        let id = profile.id;
        vault.profiles.push(profile);
        if let Err(e) = vault.save() {
            vault.profiles.pop();
            return Err(e);
        }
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
        self.status()
    }
    pub fn signal(&self, signal: SyncSignal) {
        if let Some((_, _, _, _, (sender, _, _))) = &self.active {
            let _ = sender.try_send(signal);
        }
    }
    pub fn status(&self) -> Result<Value, String> {
        let profiles:Vec<_>=self.vault.as_ref().map(|v|v.profiles.iter().map(|p|json!({"id":p.id,"displayName":p.display_name,"workspaceId":p.workspace_id,"workspaceName":p.workspace_name,"userId":p.user_id,"base":p.base,"bands":p.bands})).collect()).unwrap_or_default();
        let mut result = json!({"unlocked":self.vault.is_some(),"profiles":profiles,"active":null});
        if let Some((id, band, scope, path, (_, reports, task))) = &self.active {
            let store = SongbookStore::open(path)?;
            let report = reports.borrow().clone();
            result["active"] = json!({
                "id": id, "bandId": band, "scope": format!("{id}:{scope}"),
                "connection": report.message, "phase": report.phase, "lastSyncMs": report.last_sync_ms,
                "availableSongs": store.api_song_count(scope)?,
                "stopped": task.is_finished(), "pending": store.api_pending(scope)?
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
        Ok(songs)
    }
    pub fn queue(&self, operation: &ApiOperation, draft: &Value) -> Result<(), String> {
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
    pub fn resolve(
        &self,
        id: Uuid,
        replacement: Option<(&ApiOperation, &Value)>,
    ) -> Result<(), String> {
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
) -> Result<Profile, String> {
    let response =
        ApiClient::link_with_session(&base, &token, &name, &label, existing_session.as_deref())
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
        display_name: name,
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
    RecoverAdminCode {
        base: String,
        #[serde(rename = "userId", deserialize_with = "parse_required_uuid")]
        user_id: Uuid,
        code: String,
        password: String,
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
    Drafts {
        after: String,
    },
    PersonalView {
        song: lumenstage_core::Song,
        semitones: i8,
        #[serde(rename = "targetKey")]
        target_key: Option<String>,
    },
    PrepareSong {
        chart: String,
        title: String,
        key: String,
        #[serde(default, deserialize_with = "parse_optional_uuid")]
        id: Option<Uuid>,
        original: Option<lumenstage_core::Song>,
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
    Invitation {
        #[serde(default, deserialize_with = "parse_optional_uuid")]
        band: Option<Uuid>,
    },
    CreateBand {
        name: String,
        #[serde(deserialize_with = "parse_required_uuid")]
        operation: Uuid,
    },
    Members,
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
        Command::Account { id, operation } => {
            let profile = { lock()?.profile(id)? };
            let client = ApiClient::new(&profile.base, profile.session.clone())
                .map_err(|_| "Sesión no válida")?;
            let result = match operation {
                AccountCommand::Invitation { band } => client.invitation(band).await,
                AccountCommand::CreateBand { name, operation } => {
                    client.create_band(name, operation).await
                }
                AccountCommand::Members => client.members().await,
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
                    "Sesión caducada o credenciales incorrectas; vuelve a vincular o verificar"
                        .into()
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
        Command::Link {
            base,
            token,
            name,
            label,
            existing_profile_id,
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
            let profile =
                link_profile(base, Zeroizing::new(token), name, label, existing_session).await?;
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
        Command::Bands { id } => {
            let (profile, generation) = {
                let state = lock()?;
                (state.profile(id)?, state.generation)
            };
            let client = ApiClient::new(&profile.base, profile.session.clone())
                .map_err(|_| "Sesión no válida")?;
            let bands = client
                .bands()
                .await
                .map_err(|_| "Revisa conexión o autorización; se conserva la caché")?["bands"]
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
                Command::Unlock { phrase } => state.unlock(phrase),
                Command::Lock => {
                    state.lock();
                    state.status()
                }
                Command::Status | Command::SyncStatus => state.status(),
                Command::SaveDraft { scope, id, draft } => {
                    let (_, _, current_scope, path, _) = state.active.as_ref().ok_or(LOCKED)?;
                    if scope
                        != format!("{}:{current_scope}", state.active.as_ref().ok_or(LOCKED)?.0)
                    {
                        return Err("El perfil o banda cambió; no se guardó en otro ámbito".into());
                    }
                    SongbookStore::open(path)?.save_api_draft(current_scope, id, &draft)?;
                    Ok(Value::Null)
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
                    state.signal(SyncSignal::Reconnect);
                    state.status()
                }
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
    use super::*;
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
}
