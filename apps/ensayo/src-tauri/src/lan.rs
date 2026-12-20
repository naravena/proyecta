use lumenstage_core::{
    AlertDestination, AlertMessage, AppSnapshot, BlankMode, Cursor, EntityId, ItemKind,
    PresentationTheme,
};
use reqwest::Url;
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, net::IpAddr, sync::Mutex, time::Duration};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LanRole {
    Remote,
    Stage,
    Director,
}

impl LanRole {
    pub fn as_query(self) -> &'static str {
        match self {
            Self::Remote => "remote",
            Self::Stage => "stage",
            Self::Director => "director",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ParsedLanLink {
    pub role: LanRole,
    pub base_url: String,
    pub key: String,
    pub host_label: String,
}

impl ParsedLanLink {
    fn director_url(&self, path: &str) -> Result<Url, String> {
        if self.role != LanRole::Director {
            return Err("Se necesita un enlace de dirección musical".into());
        }
        let mut url = Url::parse(&self.base_url).map_err(|_| "Dirección LAN no válida")?;
        url.set_path(path);
        url.query_pairs_mut()
            .append_pair("role", "director")
            .append_pair("key", &self.key);
        Ok(url)
    }

    pub fn state_url(&self) -> Result<Url, String> {
        let mut url =
            Url::parse(&self.base_url).map_err(|_| "Dirección LAN no válida".to_owned())?;
        url.set_path("/api/state");
        url.query_pairs_mut()
            .append_pair("role", self.role.as_query())
            .append_pair("key", &self.key);
        Ok(url)
    }

    pub fn action_url(&self) -> Result<Url, String> {
        if self.role != LanRole::Remote {
            return Err("El enlace conectado es de solo lectura (Escenario); escanea el QR de Control para operar Proyecta".into());
        }
        let mut url =
            Url::parse(&self.base_url).map_err(|_| "Dirección LAN no válida".to_owned())?;
        url.set_path("/api/action");
        url.query_pairs_mut()
            .append_pair("role", "remote")
            .append_pair("key", &self.key);
        Ok(url)
    }

    pub fn songbook_url(&self) -> Result<Url, String> {
        if self.role != LanRole::Stage {
            return Err("Usa el enlace de Escenario de la misma red local (role=stage), no el de control remoto".into());
        }
        let mut url =
            Url::parse(&self.base_url).map_err(|_| "Dirección LAN no válida".to_owned())?;
        url.set_path("/api/songbook");
        url.query_pairs_mut()
            .append_pair("role", "stage")
            .append_pair("key", &self.key);
        Ok(url)
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanLinkSummary {
    pub role: LanRole,
    pub host_label: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanSessionStatus {
    pub connected: bool,
    pub role: LanRole,
    pub host_label: String,
    pub service_name: String,
    pub service_date: String,
    pub entry_count: usize,
    pub has_live: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteSlideSummary {
    pub id: EntityId,
    pub label: String,
    pub body: String,
    pub chords_body: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteServiceEntry {
    pub id: EntityId,
    pub kind: ItemKind,
    pub title: String,
    pub key: String,
    pub slides: Vec<RemoteSlideSummary>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanRemoteSnapshot {
    pub host_label: String,
    pub version: u64,
    pub revision: String,
    pub last_navigator: Option<lumenstage_core::direction::Navigator>,
    pub director_ready: Option<bool>,
    pub service_name: String,
    pub service_date: String,
    pub blank_mode: BlankMode,
    pub alert: Option<AlertMessage>,
    pub live: Option<Cursor>,
    pub preview: Option<Cursor>,
    pub service: Vec<RemoteServiceEntry>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewerOutputDescriptor {
    pub id: String,
    pub label: String,
    pub description: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewerServiceEntry {
    pub id: EntityId,
    pub kind: ItemKind,
    pub title: String,
    pub key: String,
    pub chords: String,
    pub notes: String,
    pub slides: Vec<RemoteSlideSummary>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanViewerSnapshot {
    pub host_label: String,
    pub role: LanRole,
    pub version: u64,
    pub service_name: String,
    pub service_date: String,
    pub blank_mode: BlankMode,
    pub theme: PresentationTheme,
    pub alert: Option<AlertMessage>,
    pub live: Option<Cursor>,
    pub outputs: Vec<ViewerOutputDescriptor>,
    pub service: Vec<ViewerServiceEntry>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum RemoteControlCommand {
    GoLive,
    StepLive {
        delta: isize,
    },
    SelectPreview {
        entry_id: EntityId,
        slide_index: usize,
    },
    SendEntryLive {
        entry_id: EntityId,
        slide_index: usize,
    },
    DirectorMusic {
        chart: Option<String>,
        target_key: Option<String>,
    },
    DirectorFutureOrder {
        slide_ids: Vec<EntityId>,
    },
    SetBlank {
        blank: bool,
    },
    SendAlert {
        text: String,
        destination: AlertDestination,
    },
    ClearAlert,
}

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum DesktopRemoteAction {
    GoLive,
    StepLive {
        delta: isize,
    },
    SelectPreview {
        entry_id: EntityId,
        slide_index: usize,
    },
    SetBlank {
        blank: bool,
    },
    SendAlert {
        text: String,
        destination: AlertDestination,
    },
    ClearAlert,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectorState {
    pub session_id: EntityId,
    pub connection_epoch: Option<EntityId>,
    pub revision: String,
    pub stopped: bool,
    pub snapshot: AppSnapshot,
}

pub struct LanSessionStore(
    pub Mutex<Option<(ParsedLanLink, LanSessionStatus)>>,
    pub Mutex<Option<DirectorState>>,
);

impl Default for LanSessionStore {
    fn default() -> Self {
        Self(Mutex::new(None), Mutex::new(None))
    }
}

fn is_local_ip(host: &str) -> bool {
    let Ok(ip) = host.trim_matches(['[', ']']).parse::<IpAddr>() else {
        return false;
    };
    match ip {
        IpAddr::V4(ip) => ip.is_private() || ip.is_loopback() || ip.is_link_local(),
        IpAddr::V6(ip) => ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local(),
    }
}

pub fn parse_lan_link(input: &str) -> Result<ParsedLanLink, String> {
    let mut url = Url::parse(input.trim())
        .map_err(|_| "Pega o escanea un enlace válido de Proyecta en tu red local".to_owned())?;
    let host = url.host_str().unwrap_or_default().to_owned();
    let local = is_local_ip(&host);
    let query: HashMap<_, _> = url.query_pairs().into_owned().collect();
    let role = match query.get("role").map(String::as_str) {
        Some("remote") => Some(LanRole::Remote),
        Some("stage") => Some(LanRole::Stage),
        Some("director") => Some(LanRole::Director),
        _ => None,
    };
    let key = query
        .get("key")
        .filter(|value| value.len() == 32 && value.chars().all(|c| c.is_ascii_hexdigit()))
        .cloned();

    if url.scheme() != "http" || !local || !url.username().is_empty() || url.password().is_some() {
        return Err(
            "Solo se aceptan enlaces HTTP directos en tu red local (sin usuario ni contraseña)"
                .into(),
        );
    }
    let Some(role) = role else {
        return Err(
            "El enlace debe ser de Control (role=remote) o Escenario/Proyección (role=stage)"
                .into(),
        );
    };
    let Some(key) = key else {
        return Err("El enlace no contiene una clave de sesión válida de Proyecta".into());
    };

    let host_label = match url.port() {
        Some(port) => format!("{host}:{port}"),
        None => host,
    };
    url.set_path("");
    url.set_query(None);
    url.set_fragment(None);

    Ok(ParsedLanLink {
        role,
        base_url: url.to_string().trim_end_matches('/').to_owned(),
        key,
        host_label,
    })
}

pub fn parse_stage_songbook_url(input: &str) -> Result<Url, String> {
    let parsed = parse_lan_link(input).map_err(|_| {
        "Usa el enlace de Escenario de la misma red local (role=stage), no el de control remoto"
            .to_owned()
    })?;
    parsed.songbook_url()
}

pub fn lan_http_client(timeout_secs: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(timeout_secs))
        .build()
        .map_err(|_| "No se pudo preparar la conexión local".to_owned())
}

fn parse_snapshot_bytes(bytes: &[u8]) -> Result<AppSnapshot, String> {
    if bytes.len() > 2 * 1024 * 1024 {
        return Err("La respuesta de estado LAN supera el límite permitido".into());
    }
    serde_json::from_slice::<AppSnapshot>(bytes)
        .map_err(|_| "El PC devolvió una respuesta de estado no válida".into())
}

// Only fixed categories may leave the process; response bodies are untrusted.
fn classify_lan_bad_request(body: &[u8]) -> &'static str {
    match body {
        b"Missing HTTP method" => "missing_method",
        b"Missing HTTP path" => "missing_path",
        b"HTTP request line too long" => "request_line_too_long",
        b"HTTP headers too large" => "headers_too_large",
        b"Invalid Content-Length" => "invalid_content_length",
        b"HTTP body too large" => "body_too_large",
        _ if body.windows(5).any(|part| part == b"10060") => "io_timeout_10060",
        _ if body.windows(5).any(|part| part == b"10035") => "io_would_block_10035",
        _ if body.windows(5).any(|part| part == b"10054") => "io_reset_10054",
        _ => "other",
    }
}

pub async fn fetch_lan_snapshot(link: &ParsedLanLink) -> Result<AppSnapshot, String> {
    if link.role == LanRole::Director {
        return Ok(fetch_director(link, false).await?.snapshot);
    }
    let client = lan_http_client(6)?;
    const MAX_WOULD_BLOCK_RETRIES: usize = 3;
    for attempt in 0..=MAX_WOULD_BLOCK_RETRIES {
        let mut response = client
            .get(link.state_url()?)
            .send()
            .await
            .map_err(|error| {
                // Never format reqwest errors: they can contain the secret URL.
                let (category, message) = if error.is_timeout() {
                    ("timeout", "Se agotó el tiempo de espera del estado LAN")
                } else if error.is_connect() {
                    (
                        "connect",
                        "No se pudo establecer la conexión TCP con Proyecta en la red local",
                    )
                } else {
                    (
                        "transport",
                        "No se pudo completar la petición de estado LAN",
                    )
                };
                eprintln!("PROYECTA_LAN_STATE {category}");
                message.to_owned()
            })?;
        let status = response.status().as_u16();
        if !response.status().is_success() {
            if status == 400 {
                let mut body = Vec::new();
                while let Ok(Some(chunk)) = response.chunk().await {
                    if body.len() + chunk.len() > 256 {
                        break;
                    }
                    body.extend_from_slice(&chunk);
                }
                let category = classify_lan_bad_request(&body);
                eprintln!("PROYECTA_LAN_STATE http_400_{category}");
                // Windows may return WSAEWOULDBLOCK while its nonblocking listener
                // reads a just-accepted connection. Repeat only this idempotent GET,
                // at most three times, and never retry control commands or authentication failures.
                if attempt < MAX_WOULD_BLOCK_RETRIES && category == "io_would_block_10035" {
                    tokio::time::sleep(Duration::from_millis(40)).await;
                    continue;
                }
            } else {
                eprintln!("PROYECTA_LAN_STATE http_{status}");
            }
            return Err(match status {
                403 => "El enlace ha caducado o no corresponde al rol indicado. Escanea de nuevo el QR del PC",
                404 => "Actualiza Proyecta en el PC para usar esta función en red local",
                _ => "El PC no respondió un estado válido de Proyecta",
            }.into());
        }
        let bytes = response.bytes().await.map_err(|_| {
            eprintln!("PROYECTA_LAN_STATE response_body");
            "Se interrumpió la lectura del estado de Proyecta".to_owned()
        })?;
        return parse_snapshot_bytes(&bytes).inspect_err(|_| {
            eprintln!("PROYECTA_LAN_STATE invalid_snapshot");
        });
    }
    unreachable!("bounded LAN state retry returns on its final attempt")
}

pub async fn fetch_director(link: &ParsedLanLink, connect: bool) -> Result<DirectorState, String> {
    let client = lan_http_client(6)?;
    let response = if connect {
        client.post(link.director_url("/api/director/session")?)
    } else {
        client.get(link.director_url("/api/director/state")?)
    };
    let mut response = response
        .send()
        .await
        .map_err(|_| "Se perdió la conexión de dirección LAN")?;
    if response.status().as_u16() == 403 {
        return Err("El enlace de dirección ha caducado o no corresponde al rol indicado".into());
    }
    if !response.status().is_success() {
        return Err("La sesión de dirección no está disponible".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Se perdió la conexión de dirección LAN")?
    {
        if bytes.len() + chunk.len() > 4 * 1024 * 1024 {
            return Err("Estado de dirección demasiado grande".into());
        }
        bytes.extend(chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| "Estado de dirección no válido".into())
}

pub async fn navigate_director(
    link: &ParsedLanLink,
    state: &DirectorState,
    command: RemoteControlCommand,
    revision: &str,
) -> Result<(), String> {
    use lumenstage_core::direction::{Change, Navigation};
    let epoch = state
        .connection_epoch
        .ok_or("Vuelve a conectar el mando de dirección")?;
    if state.stopped || state.revision != revision {
        return Err("El directo cambió; revisa la posición".into());
    }
    let active = || {
        state
            .snapshot
            .live
            .clone()
            .ok_or("No hay diapositiva en directo")
    };
    let (target, change) = match command {
        RemoteControlCommand::SendEntryLive {
            entry_id,
            slide_index,
        } => (
            Cursor {
                entry_id,
                slide_index,
            },
            Change::Navigate,
        ),
        RemoteControlCommand::StepLive { delta } if matches!(delta, -1 | 1) => {
            let mut view = state.snapshot.clone();
            view.step_live(delta);
            (
                view.live.ok_or("No hay diapositiva en directo")?,
                Change::Navigate,
            )
        }
        RemoteControlCommand::DirectorMusic { chart, target_key } => {
            (active()?, Change::Music { chart, target_key })
        }
        RemoteControlCommand::DirectorFutureOrder { slide_ids } => {
            (active()?, Change::FutureOrder { slide_ids })
        }
        _ => return Err("El mando de dirección solo admite navegación".into()),
    };
    let order = Navigation {
        session_id: state.session_id,
        connection_epoch: epoch,
        command_id: uuid::Uuid::new_v4(),
        expected_revision: revision.to_owned(),
        entry_id: target.entry_id,
        slide_index: target.slide_index,
        change,
    };
    let mut response = lan_http_client(6)?
        .post(link.director_url("/api/director/action")?)
        .header("Content-Type", "application/json")
        .body(serde_json::to_vec(&order).map_err(|_| "Orden de dirección no válida")?)
        .send()
        .await
        .map_err(|_| "Se perdió la conexión de dirección LAN")?;
    if response.status().as_u16() == 409 {
        let body = response
            .chunk()
            .await
            .ok()
            .flatten()
            .filter(|part| part.len() <= 1024);
        let code = body.and_then(|part| serde_json::from_slice::<serde_json::Value>(&part).ok());
        return Err(
            match code.as_ref().and_then(|value| value["code"].as_str()) {
                Some("stale") => "El directo cambió; revisa la posición",
                Some("invalidTarget") => "La edición no es válida para la diapositiva actual",
                _ => "Vuelve a conectar el mando de dirección",
            }
            .into(),
        );
    }
    if response.status().as_u16() == 403 {
        return Err("El enlace de dirección ha caducado o no corresponde al rol indicado".into());
    }
    response
        .error_for_status()
        .map_err(|_| "La sesión de dirección no está disponible")?;
    Ok(())
}

async fn post_desktop_action(
    client: &reqwest::Client,
    action_url: Url,
    action: &DesktopRemoteAction,
) -> Result<AppSnapshot, String> {
    let body =
        serde_json::to_vec(action).map_err(|_| "No se pudo preparar la orden LAN".to_owned())?;
    let response = client
        .post(action_url)
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(body)
        .send()
        .await
        .map_err(|_| {
            "No se pudo enviar la orden al PC. Revisa la conexión Wi-Fi y LAN de Proyecta"
                .to_owned()
        })?;
    let status = response.status();
    let bytes = response
        .bytes()
        .await
        .map_err(|_| "Se interrumpió la respuesta de Proyecta".to_owned())?;
    if !status.is_success() {
        return Err(match status.as_u16() {
            403 => "El enlace de Control ha caducado o es de solo lectura. Escanea de nuevo el QR de Control".into(),
            400 => String::from_utf8(bytes.to_vec())
                .ok()
                .filter(|msg| !msg.trim().is_empty())
                .unwrap_or_else(|| "La orden de control no es válida en este momento".into()),
            _ => "El PC no pudo aplicar la orden de control".into(),
        });
    }
    parse_snapshot_bytes(&bytes)
}

pub async fn execute_remote_command(
    link: &ParsedLanLink,
    command: RemoteControlCommand,
) -> Result<AppSnapshot, String> {
    let action_url = link.action_url()?;
    let client = lan_http_client(6)?;
    match command {
        RemoteControlCommand::DirectorMusic { .. }
        | RemoteControlCommand::DirectorFutureOrder { .. } => {
            Err("Se necesita el enlace de Dirección musical".into())
        }
        RemoteControlCommand::GoLive => {
            post_desktop_action(&client, action_url, &DesktopRemoteAction::GoLive).await
        }
        RemoteControlCommand::StepLive { delta } => {
            if delta != -1 && delta != 1 {
                return Err("El paso de diapositiva debe ser -1 o 1".into());
            }
            post_desktop_action(
                &client,
                action_url,
                &DesktopRemoteAction::StepLive { delta },
            )
            .await
        }
        RemoteControlCommand::SelectPreview {
            entry_id,
            slide_index,
        } => {
            post_desktop_action(
                &client,
                action_url,
                &DesktopRemoteAction::SelectPreview {
                    entry_id,
                    slide_index,
                },
            )
            .await
        }
        RemoteControlCommand::SendEntryLive {
            entry_id,
            slide_index,
        } => {
            post_desktop_action(
                &client,
                action_url.clone(),
                &DesktopRemoteAction::SelectPreview {
                    entry_id,
                    slide_index,
                },
            )
            .await?;
            post_desktop_action(&client, action_url, &DesktopRemoteAction::GoLive).await
        }
        RemoteControlCommand::SetBlank { blank } => {
            post_desktop_action(
                &client,
                action_url,
                &DesktopRemoteAction::SetBlank { blank },
            )
            .await
        }
        RemoteControlCommand::SendAlert { text, destination } => {
            let trimmed = text.trim().to_owned();
            if trimmed.is_empty() {
                return Err("Escribe un mensaje antes de enviar el aviso".into());
            }
            if trimmed.chars().count() > 180 {
                return Err("El aviso no puede superar 180 caracteres".into());
            }
            post_desktop_action(
                &client,
                action_url,
                &DesktopRemoteAction::SendAlert {
                    text: trimmed,
                    destination,
                },
            )
            .await
        }
        RemoteControlCommand::ClearAlert => {
            post_desktop_action(&client, action_url, &DesktopRemoteAction::ClearAlert).await
        }
    }
}

pub fn summary_from_snapshot(link: &ParsedLanLink, snapshot: &AppSnapshot) -> LanSessionStatus {
    LanSessionStatus {
        connected: true,
        role: link.role,
        host_label: link.host_label.clone(),
        service_name: snapshot.service_name.clone(),
        service_date: snapshot.service_date.clone(),
        entry_count: snapshot.service.len(),
        has_live: snapshot.live.is_some(),
    }
}

pub fn remote_snapshot_from(link: &ParsedLanLink, snapshot: AppSnapshot) -> LanRemoteSnapshot {
    LanRemoteSnapshot {
        host_label: link.host_label.clone(),
        version: snapshot.version,
        revision: snapshot.version.to_string(),
        last_navigator: snapshot.last_navigator,
        director_ready: None,
        service_name: snapshot.service_name,
        service_date: snapshot.service_date,
        blank_mode: snapshot.blank_mode,
        alert: snapshot.alert,
        live: snapshot.live,
        preview: snapshot.preview,
        service: snapshot
            .service
            .into_iter()
            .map(|entry| RemoteServiceEntry {
                id: entry.id,
                kind: entry.kind,
                title: entry.title,
                key: entry.key,
                slides: entry
                    .slides
                    .into_iter()
                    .map(|slide| RemoteSlideSummary {
                        id: slide.id,
                        label: slide.label,
                        body: slide.body,
                        chords_body: slide.chords_body,
                    })
                    .collect(),
            })
            .collect(),
    }
}

pub fn viewer_snapshot_from(link: &ParsedLanLink, snapshot: AppSnapshot) -> LanViewerSnapshot {
    let is_stage = link.role == LanRole::Stage;
    LanViewerSnapshot {
        host_label: link.host_label.clone(),
        role: link.role,
        version: snapshot.version,
        service_name: snapshot.service_name,
        service_date: snapshot.service_date,
        blank_mode: snapshot.blank_mode,
        theme: snapshot.theme,
        alert: snapshot.alert,
        live: snapshot.live,
        outputs: vec![
            ViewerOutputDescriptor {
                id: "projector".into(),
                label: "Principal".into(),
                description: "Proyección del auditorio".into(),
            },
            ViewerOutputDescriptor {
                id: "stage".into(),
                label: "Escenario".into(),
                description: "Retorno con acordes y siguiente diapositiva".into(),
            },
        ],
        service: snapshot
            .service
            .into_iter()
            .map(|entry| ViewerServiceEntry {
                id: entry.id,
                kind: entry.kind,
                title: entry.title,
                key: entry.key,
                chords: entry.chords,
                notes: if is_stage { entry.notes } else { String::new() },
                slides: entry
                    .slides
                    .into_iter()
                    .map(|slide| RemoteSlideSummary {
                        id: slide.id,
                        label: slide.label,
                        body: slide.body,
                        chords_body: slide.chords_body,
                    })
                    .collect(),
            })
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn director_uses_distinct_route_and_sends_the_observed_revision() {
        let (url, server) = serve_once("200 OK", b"{}".to_vec());
        let link = parse_lan_link(&url.replace("role=remote", "role=director")).unwrap();
        let entry_id = EntityId::new_v4();
        let state = DirectorState {
            session_id: EntityId::new_v4(),
            connection_epoch: Some(EntityId::new_v4()),
            revision: "9007199254740993".into(),
            stopped: false,
            snapshot: AppSnapshot::default(),
        };
        assert!(link.action_url().is_err());
        tauri::async_runtime::block_on(navigate_director(
            &link,
            &state,
            RemoteControlCommand::SendEntryLive {
                entry_id,
                slide_index: 2,
            },
            &state.revision,
        ))
        .unwrap();
        let request = server.join().unwrap();
        assert!(request.starts_with("POST /api/director/action?role=director&key="));
        let (_, body) = request.split_once("\r\n\r\n").unwrap();
        let order: lumenstage_core::direction::Navigation = serde_json::from_str(body).unwrap();
        assert_eq!(order.entry_id, entry_id);
        assert_eq!(order.expected_revision, state.revision);
        assert_eq!(Some(order.connection_epoch), state.connection_epoch);
    }

    #[test]
    fn director_lost_response_and_expired_link_never_replay_or_silently_reconnect() {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let key = "0123456789abcdef0123456789abcdef";
        let link = parse_lan_link(&format!("http://{addr}/?role=director&key={key}")).unwrap();
        let entry_id = EntityId::new_v4();
        let state = DirectorState {
            session_id: EntityId::new_v4(),
            connection_epoch: Some(EntityId::new_v4()),
            revision: "42".into(),
            stopped: false,
            snapshot: AppSnapshot::default(),
        };

        let server = std::thread::spawn(move || {
            // 1) First request drops connection without replying (lost response).
            let (mut s1, _) = listener.accept().unwrap();
            let mut buf = [0; 2048];
            let _ = s1.read(&mut buf);
            drop(s1);
            // 2) Second request simulates expired key returning 403.
            let (mut s2, _) = listener.accept().unwrap();
            let _ = s2.read(&mut buf);
            write!(
                s2,
                "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
            )
            .unwrap();
        });

        let lost_err = tauri::async_runtime::block_on(navigate_director(
            &link,
            &state,
            RemoteControlCommand::SendEntryLive {
                entry_id,
                slide_index: 1,
            },
            &state.revision,
        ))
        .unwrap_err();
        assert!(lost_err.contains("Se perdió la conexión"), "{lost_err}");

        let expired_err = tauri::async_runtime::block_on(fetch_director(&link, true)).unwrap_err();
        assert!(expired_err.contains("caducado"), "{expired_err}");
        server.join().unwrap();
    }

    // A real loopback HTTP listener exercises reqwest and the production LAN protocol.
    fn serve_once(status: &str, body: Vec<u8>) -> (String, std::thread::JoinHandle<String>) {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let status = status.to_owned();
        let handle = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            let mut request = Vec::new();
            let mut buf = [0; 4096];
            loop {
                let n = stream.read(&mut buf).unwrap();
                assert!(n > 0);
                request.extend_from_slice(&buf[..n]);
                if let Some(end) = request.windows(4).position(|w| w == b"\r\n\r\n") {
                    let headers = String::from_utf8_lossy(&request[..end]);
                    let len = headers
                        .lines()
                        .find_map(|line| {
                            let (name, value) = line.split_once(':')?;
                            name.eq_ignore_ascii_case("content-length")
                                .then(|| value.trim().parse::<usize>().unwrap())
                        })
                        .unwrap_or(0);
                    if request.len() >= end + 4 + len {
                        break;
                    }
                }
            }
            write!(
                stream,
                "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            )
            .unwrap();
            stream.write_all(&body).unwrap();
            String::from_utf8(request).unwrap()
        });
        (
            format!("http://{address}/?role=remote&key=0123456789abcdef0123456789abcdef"),
            handle,
        )
    }

    #[test]
    fn real_http_state_and_action_use_expected_contract() {
        let body = serde_json::to_vec(&AppSnapshot::default()).unwrap();
        let (url, server) = serve_once("200 OK", body.clone());
        let link = parse_lan_link(&url).unwrap();
        tauri::async_runtime::block_on(fetch_lan_snapshot(&link)).unwrap();
        let request = server.join().unwrap();
        assert!(request.starts_with(
            "GET /api/state?role=remote&key=0123456789abcdef0123456789abcdef HTTP/1.1\r\n"
        ));

        let (url, server) = serve_once("200 OK", body);
        let link = parse_lan_link(&url).unwrap();
        tauri::async_runtime::block_on(execute_remote_command(
            &link,
            RemoteControlCommand::StepLive { delta: 1 },
        ))
        .unwrap();
        let request = server.join().unwrap();
        assert!(request.starts_with(
            "POST /api/action?role=remote&key=0123456789abcdef0123456789abcdef HTTP/1.1\r\n"
        ));
        let payload = request.split_once("\r\n\r\n").unwrap().1;
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(payload).unwrap(),
            serde_json::json!({"type":"step_live","delta":1})
        );
    }

    #[test]
    fn stage_and_invalid_control_commands_never_reach_network() {
        use std::net::TcpListener;
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let addr = listener.local_addr().unwrap();
        let key = "0123456789abcdef0123456789abcdef";
        let stage = parse_lan_link(&format!("http://{addr}/?role=stage&key={key}")).unwrap();
        let remote = parse_lan_link(&format!("http://{addr}/?role=remote&key={key}")).unwrap();
        let error = tauri::async_runtime::block_on(execute_remote_command(
            &stage,
            RemoteControlCommand::GoLive,
        ))
        .unwrap_err();
        assert!(error.contains("solo lectura"));
        let error = tauri::async_runtime::block_on(execute_remote_command(
            &remote,
            RemoteControlCommand::StepLive { delta: 2 },
        ))
        .unwrap_err();
        assert!(error.contains("-1 o 1"));
        let error = tauri::async_runtime::block_on(execute_remote_command(
            &remote,
            RemoteControlCommand::SendAlert {
                text: "a".repeat(181),
                destination: AlertDestination::Projector,
            },
        ))
        .unwrap_err();
        assert!(error.contains("180"));
        assert_eq!(
            listener.accept().unwrap_err().kind(),
            std::io::ErrorKind::WouldBlock
        );
    }

    #[cfg(windows)]
    #[test]
    fn accepted_windows_socket_inherits_nonblocking_mode() {
        use std::{
            io::Read,
            net::{TcpListener, TcpStream},
            thread,
            time::Instant,
        };
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let client = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        let deadline = Instant::now() + Duration::from_secs(2);
        let mut accepted = loop {
            match listener.accept() {
                Ok((stream, _)) => break stream,
                Err(error)
                    if error.kind() == std::io::ErrorKind::WouldBlock
                        && Instant::now() < deadline =>
                {
                    thread::yield_now()
                }
                Err(error) => panic!("accept: {error}"),
            }
        };
        accepted
            .set_read_timeout(Some(Duration::from_secs(1)))
            .unwrap();
        let mut first = [0; 1];
        let error = accepted.read(&mut first).unwrap_err();
        assert_eq!(
            error.raw_os_error(),
            Some(10035),
            "la lectura del socket heredado debe revelar WSAEWOULDBLOCK"
        );
        drop(client);
    }

    #[test]
    fn read_only_state_recovers_from_repeated_windows_would_block() {
        use std::{
            io::{Read, Write},
            net::TcpListener,
            thread,
            time::Instant,
        };
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let addr = listener.local_addr().unwrap();
        let server = thread::spawn(move || {
            let deadline = Instant::now() + Duration::from_secs(3);
            let mut requests = 0;
            while requests < 4 && Instant::now() < deadline {
                let (mut stream, _) = match listener.accept() {
                    Ok(pair) => pair,
                    Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::yield_now();
                        continue;
                    }
                    Err(error) => panic!("listener: {error}"),
                };
                stream.set_nonblocking(false).unwrap();
                stream
                    .set_read_timeout(Some(Duration::from_secs(2)))
                    .unwrap();
                let mut request = [0; 4096];
                let count = stream.read(&mut request).unwrap();
                assert!(String::from_utf8_lossy(&request[..count]).starts_with("GET /api/state?"));
                let (status, body) = if requests < 3 {
                    (
                        "400 Bad Request",
                        b"operation would block (os error 10035)".to_vec(),
                    )
                } else {
                    (
                        "200 OK",
                        serde_json::to_vec(&AppSnapshot::default()).unwrap(),
                    )
                };
                write!(
                    stream,
                    "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                )
                .unwrap();
                stream.write_all(&body).unwrap();
                requests += 1;
            }
            requests
        });
        let link = parse_lan_link(&format!(
            "http://{addr}/?role=stage&key=0123456789abcdef0123456789abcdef"
        ))
        .unwrap();
        let result = tauri::async_runtime::block_on(fetch_lan_snapshot(&link));
        let requests = server.join().unwrap();
        assert!(
            result.is_ok(),
            "una carrera transitoria no debe interrumpir la lectura"
        );
        assert_eq!(requests, 4);
    }

    #[test]
    fn state_does_not_retry_other_400_or_authorization_failure() {
        for (status, body, expected) in [
            (
                "400 Bad Request",
                b"Invalid Content-Length".as_slice(),
                "estado válido",
            ),
            ("403 Forbidden", b"denied".as_slice(), "caducado"),
        ] {
            let (url, server) = serve_once(status, body.to_vec());
            let link = parse_lan_link(&url).unwrap();
            let error = tauri::async_runtime::block_on(fetch_lan_snapshot(&link)).unwrap_err();
            assert!(error.contains(expected), "{error}");
            assert!(server.join().unwrap().starts_with("GET /api/state?"));
        }
    }

    #[test]
    fn bad_request_diagnostic_never_exposes_untrusted_response() {
        assert_eq!(
            classify_lan_bad_request(b"Missing HTTP method"),
            "missing_method"
        );
        assert_eq!(
            classify_lan_bad_request(b"HTTP headers too large"),
            "headers_too_large"
        );
        assert_eq!(
            classify_lan_bad_request(b"secret=0123456789abcdef0123456789abcdef"),
            "other"
        );
    }

    #[test]
    fn lan_state_distinguishes_invalid_response_from_connection_failure() {
        let (url, server) = serve_once("200 OK", b"not-json".to_vec());
        let link = parse_lan_link(&url).unwrap();
        let error = tauri::async_runtime::block_on(fetch_lan_snapshot(&link)).unwrap_err();
        assert!(error.contains("respuesta de estado no válida"));
        server.join().unwrap();

        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        drop(listener);
        let link = parse_lan_link(&format!(
            "http://{addr}/?role=stage&key=0123456789abcdef0123456789abcdef"
        ))
        .unwrap();
        let error = tauri::async_runtime::block_on(fetch_lan_snapshot(&link)).unwrap_err();
        assert!(
            error.contains("conexión TCP"),
            "el error no identifica el tipo de fallo: {error}"
        );
        assert!(!error.contains(&link.key));
    }

    #[test]
    fn expired_remote_link_is_rejected_by_real_http() {
        let (url, server) = serve_once("403 Forbidden", Vec::new());
        let link = parse_lan_link(&url).unwrap();
        let error = tauri::async_runtime::block_on(execute_remote_command(
            &link,
            RemoteControlCommand::GoLive,
        ))
        .unwrap_err();
        assert!(error.contains("caducado"));
        assert!(server.join().unwrap().starts_with("POST /api/action?"));
    }

    #[test]
    fn parses_remote_and_stage_local_links_and_blocks_unsafe_origins() {
        let key = "0123456789abcdef0123456789abcdef";

        let remote =
            parse_lan_link(&format!("http://192.168.1.3:8080/?role=remote&key={key}")).unwrap();
        assert_eq!(remote.role, LanRole::Remote);
        assert_eq!(remote.host_label, "192.168.1.3:8080");
        assert_eq!(remote.state_url().unwrap().path(), "/api/state");
        assert_eq!(remote.action_url().unwrap().path(), "/api/action");
        assert!(remote.songbook_url().is_err());

        let stage =
            parse_lan_link(&format!("http://10.0.0.5:51234/?role=stage&key={key}")).unwrap();
        assert_eq!(stage.role, LanRole::Stage);
        assert_eq!(stage.songbook_url().unwrap().path(), "/api/songbook");
        assert!(stage.action_url().is_err());

        let serialized = serde_json::to_string(&LanLinkSummary {
            role: stage.role,
            host_label: stage.host_label.clone(),
        })
        .unwrap();
        assert!(!serialized.contains(key));

        for bad in [
            format!("https://192.168.1.3/?role=remote&key={key}"),
            format!("http://example.com/?role=remote&key={key}"),
            format!("http://8.8.8.8/?role=stage&key={key}"),
            format!("http://user@192.168.1.3/?role=stage&key={key}"),
            format!("http://192.168.1.3/?role=admin&key={key}"),
            "http://192.168.1.3/?role=remote&key=short".to_string(),
        ] {
            assert!(parse_lan_link(&bad).is_err(), "expected error for {bad}");
        }
    }

    #[test]
    fn desktop_remote_actions_match_windows_lan_contract() {
        let step = serde_json::to_value(&DesktopRemoteAction::StepLive { delta: 1 }).unwrap();
        assert_eq!(step, serde_json::json!({ "type": "step_live", "delta": 1 }));

        let blank = serde_json::to_value(&DesktopRemoteAction::SetBlank { blank: true }).unwrap();
        assert_eq!(
            blank,
            serde_json::json!({ "type": "set_blank", "blank": true })
        );

        let alert = serde_json::to_value(&DesktopRemoteAction::SendAlert {
            text: "Silencio".into(),
            destination: AlertDestination::Projector,
        })
        .unwrap();
        assert_eq!(
            alert,
            serde_json::json!({ "type": "send_alert", "text": "Silencio", "destination": "projector" })
        );
    }

    #[test]
    fn viewer_snapshot_exposes_outputs_and_respects_stage_vs_remote_notes() {
        let key = "0123456789abcdef0123456789abcdef";
        let stage =
            parse_lan_link(&format!("http://192.168.1.3:8080/?role=stage&key={key}")).unwrap();
        let remote =
            parse_lan_link(&format!("http://192.168.1.3:8080/?role=remote&key={key}")).unwrap();

        let mut snapshot = AppSnapshot::default();
        snapshot.service.push(lumenstage_core::ServiceEntry {
            title: "Canto".into(),
            notes: "Repetir coro".into(),
            ..Default::default()
        });

        let stage_view = viewer_snapshot_from(&stage, snapshot.clone());
        assert_eq!(stage_view.outputs.len(), 2);
        assert_eq!(stage_view.outputs[0].id, "projector");
        assert_eq!(stage_view.outputs[1].id, "stage");
        assert_eq!(stage_view.service[0].notes, "Repetir coro");

        let remote_view = viewer_snapshot_from(&remote, snapshot);
        assert!(remote_view.service[0].notes.is_empty());

        let serialized = serde_json::to_string(&stage_view).unwrap();
        assert!(!serialized.contains(key));
    }
}
