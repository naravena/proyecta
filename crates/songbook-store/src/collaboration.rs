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
            return self.status();
        }
        vault.profiles.push(profile);
        if let Err(e) = vault.save() {
            vault.profiles.pop();
            return Err(e);
        }
        self.status()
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
        let profiles:Vec<_>=self.vault.as_ref().map(|v|v.profiles.iter().map(|p|json!({"id":p.id,"displayName":p.display_name,"workspaceId":p.workspace_id,"userId":p.user_id,"base":p.base,"bands":p.bands})).collect()).unwrap_or_default();
        let mut result = json!({"unlocked":self.vault.is_some(),"profiles":profiles,"active":null});
        if let Some((id, band, scope, path, (_, reports, task))) = &self.active {
            let store = SongbookStore::open(path)?;
            let state = match reports.borrow().clone() {
                Ok(true) if store.api_position(scope)?.1 => "Descargando cancionero".to_owned(),
                Ok(true) => "Sincronizado".to_owned(),
                Ok(false) => "Esperando sincronización".into(),
                Err(e) => e,
            };
            result["active"] = json!({"id":id,"bandId":band,"scope":format!("{id}:{scope}"),"connection":state,"stopped":task.is_finished(),"pending":store.api_pending(scope)?});
        }
        Ok(result)
    }
    pub fn documents(&self, kind: &str, after: &str) -> Result<Vec<Value>, String> {
        let (_, _, scope, path, _) = self.active.as_ref().ok_or(LOCKED)?;
        SongbookStore::open(path)?.read_api_documents(scope, kind, after, 100)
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
) -> Result<Profile, String> {
    let response = ApiClient::link(&base, &token, &name, &label)
        .await
        .map_err(|_| "No se pudo vincular el dispositivo; revisa invitación y conexión")?;
    let user_id = serde_json::from_value(response["userId"].clone())
        .map_err(|_| "Respuesta de identidad no válida")?;
    let workspace_id = serde_json::from_value(response["workspaceId"].clone())
        .map_err(|_| "Respuesta de iglesia no válida")?;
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
        display_name: name,
        session,
        bands: Vec::new(),
    })
}

fn default_foreground() -> bool {
    true
}
#[derive(serde::Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
pub enum Command {
    Unlock {
        phrase: String,
    },
    Lock,
    Status,
    Link {
        base: String,
        token: String,
        name: String,
        label: String,
    },
    Activate {
        id: Uuid,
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
        id: Uuid,
        replacement: Option<ApiOperation>,
        draft: Value,
    },
    Foreground {
        active: bool,
    },
    Reconnect,
    Bands {
        id: Uuid,
    },
    SaveDraft {
        scope: String,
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
        id: Option<Uuid>,
        original: Option<lumenstage_core::Song>,
    },
    Account {
        id: Uuid,
        operation: AccountCommand,
    },
}
#[derive(serde::Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum AccountCommand {
    Invitation { band: Option<Uuid> },
    CreateBand { name: String, operation: Uuid },
    RemoveBandMember { band: Uuid, user: Uuid },
    DeviceLink,
    Reinforce { password: String },
    Sessions,
    Revoke { device: Option<Uuid> },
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
                AccountCommand::RemoveBandMember { band, user } => {
                    client.remove_band_member(band, user).await
                }
                AccountCommand::DeviceLink => client.device_link().await,
                AccountCommand::Reinforce { password } => client.reinforce(password).await,
                AccountCommand::Sessions => client.sessions().await,
                AccountCommand::Revoke { device } => client.revoke(device).await,
            };
            result.map_err(|_| {
                "Operación no autorizada o sin conexión; los datos locales se conservan".into()
            })
        }
        Command::Link {
            base,
            token,
            name,
            label,
        } => {
            let generation = {
                let state = lock()?;
                if state.vault.is_none() {
                    return Err(LOCKED.into());
                }
                state.generation
            };
            let profile = link_profile(base, Zeroizing::new(token), name, label).await?;
            let mut state = lock()?;
            if state.generation != generation {
                return Err("El perfil cambió durante la vinculación".into());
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
                Command::Status => state.status(),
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
        reopened.add_profile(relinked).unwrap();
        assert_eq!(reopened.profile(ids[0]).unwrap().session, "b".repeat(64));
        reopened.activate_foreground(ids[0], None, false).unwrap();
        assert_eq!(
            reopened.status().unwrap()["active"]["pending"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        reopened.lock();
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
