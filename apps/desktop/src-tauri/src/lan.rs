use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Read, Write},
    net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream},
    process::Command,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread::{self, JoinHandle},
    time::Duration,
};

use lumenstage_core::{
    direction::{DirectionSession, Navigation, Rejection},
    AlertDestination, AlertMessage, AppSnapshot,
};
use qrcode::{render::svg, QrCode};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use uuid::Uuid;

use super::{commit, AppStore};

const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_BODY_BYTES: usize = 64 * 1024;

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanInfo {
    pub running: bool,
    pub port: Option<u16>,
    pub control_urls: Vec<String>,
    pub stage_urls: Vec<String>,
    pub control_qr_svgs: Vec<String>,
    pub stage_qr_svgs: Vec<String>,
    pub director_urls: Vec<String>,
    pub director_qr_svgs: Vec<String>,
    pub director_stopped: bool,
}

pub struct LanServer {
    info: LanInfo,
    stop: Arc<AtomicBool>,
    worker: Option<JoinHandle<()>>,
    direction: Arc<Mutex<DirectionSession>>,
}

impl LanServer {
    fn shutdown(&mut self) {
        self.stop.store(true, Ordering::Release);
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

impl Drop for LanServer {
    fn drop(&mut self) {
        self.shutdown();
    }
}

#[derive(Debug)]
struct Request {
    method: String,
    target: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum RemoteAction {
    GoLive,
    StepLive {
        delta: isize,
    },
    SelectPreview {
        entry_id: Uuid,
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

pub fn start(app: AppHandle, store: &AppStore) -> Result<LanInfo, String> {
    let mut slot = store
        .lan_server
        .lock()
        .map_err(|_| "No se pudo acceder al servidor local".to_owned())?;
    if let Some(server) = slot.as_ref() {
        return Ok(server.info.clone());
    }

    let listener = TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], 0)))
        .map_err(|error| format!("No se pudo iniciar el control LAN: {error}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|error| error.to_string())?;
    let port = listener
        .local_addr()
        .map_err(|error| error.to_string())?
        .port();
    let control_key = Uuid::new_v4().simple().to_string();
    let stage_key = Uuid::new_v4().simple().to_string();
    let director_key = Uuid::new_v4().simple().to_string();
    let addresses = local_ipv4_addresses();
    let control_urls: Vec<String> = addresses
        .iter()
        .copied()
        .map(|ip| format!("http://{ip}:{port}/?role=remote&key={control_key}"))
        .collect();
    let director_urls: Vec<String> = addresses
        .iter()
        .map(|ip| format!("http://{ip}:{port}/?role=director&key={director_key}"))
        .collect();
    let director_qr_svgs = director_urls.iter().map(|url| qr_svg(url)).collect();
    let stage_urls: Vec<String> = addresses
        .into_iter()
        .map(|ip| format!("http://{ip}:{port}/?role=stage&key={stage_key}"))
        .collect();
    let control_qr_svgs: Vec<String> = control_urls.iter().map(|url| qr_svg(url)).collect();
    let stage_qr_svgs: Vec<String> = stage_urls.iter().map(|url| qr_svg(url)).collect();

    let stop = Arc::new(AtomicBool::new(false));
    let thread_stop = Arc::clone(&stop);
    let direction = Arc::new(Mutex::new(DirectionSession::default()));
    let worker_direction = Arc::clone(&direction);
    let worker = thread::Builder::new()
        .name("proyecta-lan".to_owned())
        .spawn(move || {
            while !thread_stop.load(Ordering::Acquire) {
                match listener.accept() {
                    Ok((stream, _peer)) => handle_connection(
                        stream,
                        &app,
                        &control_key,
                        &stage_key,
                        &director_key,
                        &worker_direction,
                    ),
                    Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(40))
                    }
                    Err(error) => {
                        eprintln!("Proyecta LAN server stopped accepting requests: {error}");
                        break;
                    }
                }
            }
        })
        .map_err(|error| format!("No se pudo crear el servidor LAN: {error}"))?;

    let info = LanInfo {
        running: true,
        port: Some(port),
        control_urls,
        stage_urls,
        control_qr_svgs,
        stage_qr_svgs,
        director_urls,
        director_qr_svgs,
        director_stopped: false,
    };
    *slot = Some(LanServer {
        info: info.clone(),
        stop,
        worker: Some(worker),
        direction,
    });
    Ok(info)
}

fn qr_svg(value: &str) -> String {
    match QrCode::new(value.as_bytes()) {
        Ok(code) => code.render::<svg::Color>().min_dimensions(240, 240).build(),
        Err(error) => {
            eprintln!("Could not create LAN connection QR code: {error}");
            String::new()
        }
    }
}

pub fn stop(store: &AppStore) -> Result<LanInfo, String> {
    let mut slot = store
        .lan_server
        .lock()
        .map_err(|_| "No se pudo acceder al servidor local".to_owned())?;
    if let Some(mut server) = slot.take() {
        let port = server.info.port;
        server.shutdown();
        return Ok(LanInfo {
            port,
            ..LanInfo::default()
        });
    }
    Ok(LanInfo::default())
}

pub fn status(store: &AppStore) -> Result<LanInfo, String> {
    let slot = store
        .lan_server
        .lock()
        .map_err(|_| "No se pudo acceder al servidor local".to_owned())?;
    Ok(slot
        .as_ref()
        .map(|server| server.info.clone())
        .unwrap_or_default())
}

pub fn director_stop(store: &AppStore, stopped: bool) -> Result<LanInfo, String> {
    let mut slot = store
        .lan_server
        .lock()
        .map_err(|_| "Servidor LAN bloqueado")?;
    let server = slot.as_mut().ok_or("Servidor LAN inactivo")?;
    server
        .direction
        .lock()
        .map_err(|_| "Dirección bloqueada")?
        .set_stopped(stopped);
    server.info.director_stopped = stopped;
    Ok(server.info.clone())
}
fn local_ipv4_addresses() -> Vec<Ipv4Addr> {
    let Ok(output) = Command::new("ipconfig").output() else {
        return Vec::new();
    };
    let text = String::from_utf8_lossy(&output.stdout);
    let mut addresses = Vec::new();
    for token in text.split(|character: char| !(character.is_ascii_digit() || character == '.')) {
        let Ok(address) = token.parse::<Ipv4Addr>() else {
            continue;
        };
        let octets = address.octets();
        let private = octets[0] == 10
            || (octets[0] == 172 && (16..=31).contains(&octets[1]))
            || (octets[0] == 192 && octets[1] == 168);
        if private && !addresses.contains(&address) {
            addresses.push(address);
        }
    }
    addresses
}

pub fn replace_director_session(store: &AppStore) {
    if let Ok(mut slot) = store.lan_server.lock() {
        if let Some(server) = slot.as_mut() {
            if let Ok(mut session) = server.direction.lock() {
                *session = DirectionSession::default();
                session.set_stopped(true);
                server.info.director_stopped = true;
            }
        }
    }
}
fn handle_connection(
    mut stream: TcpStream,
    app: &AppHandle,
    control_key: &str,
    stage_key: &str,
    director_key: &str,
    direction: &Mutex<DirectionSession>,
) {
    if let Err(error) = prepare_connection(&stream) {
        eprintln!("Could not configure LAN connection: {error}");
        return;
    }
    let request = match read_request(&mut stream) {
        Ok(request) => request,
        Err(message) => {
            write_response(
                &mut stream,
                400,
                "text/plain; charset=utf-8",
                message.as_bytes(),
            );
            return;
        }
    };
    let response = route(
        request,
        app,
        control_key,
        stage_key,
        director_key,
        direction,
    );
    write_response(&mut stream, response.0, response.1, &response.2);
}

fn prepare_connection(stream: &TcpStream) -> std::io::Result<()> {
    stream.set_nonblocking(false)?;
    stream.set_read_timeout(Some(Duration::from_secs(2)))?;
    stream.set_write_timeout(Some(Duration::from_secs(2)))
}

fn read_request(stream: &mut TcpStream) -> Result<Request, String> {
    let mut reader = BufReader::new(stream);
    let mut first_line = String::new();
    reader
        .read_line(&mut first_line)
        .map_err(|error| error.to_string())?;
    if first_line.len() > MAX_HEADER_BYTES {
        return Err("HTTP request line too long".to_owned());
    }
    let mut fields = first_line.split_whitespace();
    let method = fields
        .next()
        .ok_or_else(|| "Missing HTTP method".to_owned())?
        .to_owned();
    let target = fields
        .next()
        .ok_or_else(|| "Missing HTTP path".to_owned())?
        .to_owned();
    let mut headers = HashMap::new();
    let mut header_bytes = first_line.len();
    loop {
        let mut line = String::new();
        let read = reader
            .read_line(&mut line)
            .map_err(|error| error.to_string())?;
        header_bytes += read;
        if header_bytes > MAX_HEADER_BYTES {
            return Err("HTTP headers too large".to_owned());
        }
        if read == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            headers.insert(name.trim().to_ascii_lowercase(), value.trim().to_owned());
        }
    }
    let content_length = headers
        .get("content-length")
        .map(|length| length.parse::<usize>())
        .transpose()
        .map_err(|_| "Invalid Content-Length".to_owned())?
        .unwrap_or(0);
    if content_length > MAX_BODY_BYTES {
        return Err("HTTP body too large".to_owned());
    }
    let mut body = vec![0; content_length];
    reader
        .read_exact(&mut body)
        .map_err(|error| error.to_string())?;
    Ok(Request {
        method,
        target,
        headers,
        body,
    })
}

fn route(
    request: Request,
    app: &AppHandle,
    control_key: &str,
    stage_key: &str,
    director_key: &str,
    direction: &Mutex<DirectionSession>,
) -> (u16, &'static str, Vec<u8>) {
    if !origin_matches_host(&request) {
        return text_response(403, "Origin is not allowed");
    }
    let path = request.target.split('?').next().unwrap_or("/");
    let role = query_value(&request.target, "role").unwrap_or_default();
    let key = query_value(&request.target, "key").unwrap_or_default();
    let is_control = role == "remote" && key == control_key;
    let is_stage = role == "stage" && key == stage_key;
    let is_director = role == "director" && key == director_key;

    match (request.method.as_str(), path) {
        ("GET", "/") if is_director => {
            html_response(include_str!("../../web/director-remote.html"))
        }
        ("POST", "/api/director/session") if is_director => director_state(app, direction, true),
        ("GET", "/api/director/state") if is_director => director_state(app, direction, false),
        ("POST", "/api/director/action") if is_director => {
            if !request
                .headers
                .get("content-type")
                .is_some_and(|value| value.starts_with("application/json"))
            {
                return text_response(415, "Content-Type must be application/json");
            }
            match serde_json::from_slice::<Navigation>(&request.body) {
                Ok(order) => director_action(app, direction, order),
                Err(_) => text_response(400, "Orden de dirección no válida"),
            }
        }
        ("GET", "/") if is_control => html_response(include_str!("../../web/remote.html")),
        ("GET", "/") if is_stage => html_response(include_str!("../../web/stage-remote.html")),
        ("GET", "/api/state") if is_control || is_stage => match current_state(app, is_stage) {
            Ok(snapshot) => json_response(200, &snapshot),
            Err(error) => text_response(500, &error),
        },
        ("GET", "/api/songbook") if is_stage => {
            let store = app.state::<AppStore>();
            let response = match (store.snapshot.lock(), store.collaboration.lock()) {
                (Ok(snapshot), Ok(shared)) => {
                    let official = shared.official_songs().unwrap_or_default();
                    let songs =
                        lumenstage_core::merge_official_songs(snapshot.songs.clone(), official);
                    json_response(200, &portable_songbook(&songs))
                }
                _ => text_response(500, "No se pudo acceder al cancionero"),
            };
            response
        }
        ("POST", "/api/action") if is_control => {
            let content_type = request
                .headers
                .get("content-type")
                .map(String::as_str)
                .unwrap_or("");
            if !content_type.starts_with("application/json") {
                return text_response(415, "Content-Type must be application/json");
            }
            match serde_json::from_slice::<RemoteAction>(&request.body) {
                Ok(action) => match apply_action(app, action) {
                    Ok(snapshot) => json_response(200, &snapshot),
                    Err(error) => text_response(400, &error),
                },
                Err(error) => text_response(400, &format!("Invalid action: {error}")),
            }
        }
        ("GET", "/")
        | ("GET", "/api/state")
        | ("GET", "/api/songbook")
        | ("POST", "/api/action")
        | (_, "/api/director/session" | "/api/director/state" | "/api/director/action") => {
            text_response(403, "Invalid access key or role")
        }
        _ => text_response(404, "Not found"),
    }
}

fn director_state(
    app: &AppHandle,
    direction: &Mutex<DirectionSession>,
    connect: bool,
) -> (u16, &'static str, Vec<u8>) {
    let store = app.state::<AppStore>();
    let (Ok(mut direction), Ok(snapshot)) = (direction.lock(), store.snapshot.lock()) else {
        return text_response(500, "Estado de dirección bloqueado");
    };
    let epoch = if connect && !direction.stopped {
        Some(direction.reconnect())
    } else {
        None
    };
    json_response(
        200,
        &serde_json::json!({
            "sessionId":direction.id,"connectionEpoch":epoch,"revision":snapshot.version.to_string(),
        "stopped":direction.stopped,"lastActor":if snapshot.last_navigator==Some(lumenstage_core::direction::Navigator::Director){"director"}else{"operador"},
            "snapshot":state_for_role(snapshot.clone(),true),
        }),
    )
}

fn director_action(
    app: &AppHandle,
    direction: &Mutex<DirectionSession>,
    order: Navigation,
) -> (u16, &'static str, Vec<u8>) {
    let store = app.state::<AppStore>();
    let receipt = {
        let (Ok(mut direction), Ok(mut snapshot)) = (direction.lock(), store.snapshot.lock())
        else {
            return text_response(500, "Estado de dirección bloqueado");
        };
        match direction.navigate(&mut snapshot, order) {
            Ok(receipt) => receipt,
            Err(error) => {
                let code = match error {
                    Rejection::Stale => "stale",
                    Rejection::Inactive => "inactiveSession",
                    Rejection::Stopped => "stopped",
                    Rejection::ReusedId => "reusedId",
                    Rejection::InvalidTarget => "invalidTarget",
                };
                return json_response(
                    409,
                    &serde_json::json!({"code":code,"revision":snapshot.version.to_string()}),
                );
            }
        }
    };
    if !receipt.duplicate && commit(app, &store).is_err() {
        return text_response(500, "No se pudo publicar el estado actualizado");
    }
    json_response(200, &receipt)
}
fn portable_songbook(songs: &[lumenstage_core::Song]) -> serde_json::Value {
    let mut songs = songs.to_vec();
    for song in &mut songs {
        song.source_metadata = None;
        for slide in &mut song.slides {
            slide.image_path = None;
        }
    }
    serde_json::json!({"formatVersion": 1, "songs": songs})
}

fn origin_matches_host(request: &Request) -> bool {
    let Some(origin) = request.headers.get("origin") else {
        return true;
    };
    let Some(host) = request.headers.get("host") else {
        return false;
    };
    origin == &format!("http://{host}")
}

fn query_value(target: &str, name: &str) -> Option<String> {
    target.split_once('?')?.1.split('&').find_map(|pair| {
        let (key, value) = pair.split_once('=')?;
        (key == name).then(|| value.to_owned())
    })
}

fn current_state(app: &AppHandle, stage: bool) -> Result<AppSnapshot, String> {
    let store = app.state::<AppStore>();
    let snapshot = store
        .snapshot
        .lock()
        .map_err(|_| "App state lock poisoned".to_owned())?
        .clone();
    Ok(state_for_role(snapshot, stage))
}

fn state_for_role(mut snapshot: AppSnapshot, stage: bool) -> AppSnapshot {
    snapshot.songs.clear();
    snapshot.bible_modules.clear();
    snapshot.projection_history.clear();
    for entry in &mut snapshot.service {
        entry.background_image = None;
        entry.media_path = None;
        for slide in &mut entry.slides {
            slide.image_path = None;
        }
    }
    if stage {
        if snapshot
            .alert
            .as_ref()
            .is_some_and(|alert| alert.destination == AlertDestination::Projector)
        {
            snapshot.alert = None;
        }
    } else {
        snapshot.last_navigator = None;
        for entry in &mut snapshot.service {
            entry.notes.clear();
            entry.chords.clear();
            entry.key.clear();
            entry.bpm = None;
            entry.time_signature.clear();
            for slide in &mut entry.slides {
                slide.chords_body.clear();
            }
        }
        if snapshot
            .alert
            .as_ref()
            .is_some_and(|alert| alert.destination == AlertDestination::Stage)
        {
            snapshot.alert = None;
        }
    }
    snapshot
}

fn apply_action(app: &AppHandle, action: RemoteAction) -> Result<AppSnapshot, String> {
    let store = app.state::<AppStore>();
    {
        let mut snapshot = store
            .snapshot
            .lock()
            .map_err(|_| "App state lock poisoned".to_owned())?;
        match action {
            RemoteAction::GoLive => snapshot.go_live()?,
            RemoteAction::StepLive { delta } if delta == -1 || delta == 1 => {
                snapshot.step_live(delta)
            }
            RemoteAction::StepLive { .. } => return Err("Step delta must be -1 or 1".to_owned()),
            RemoteAction::SelectPreview {
                entry_id,
                slide_index,
            } => snapshot.select_preview(entry_id, slide_index)?,
            RemoteAction::SetBlank { blank } => snapshot.set_blank_mode(blank),
            RemoteAction::SendAlert { text, destination } => {
                let text = text.trim();
                if text.is_empty() {
                    return Err("Alert text cannot be empty".to_owned());
                }
                snapshot.alert = Some(AlertMessage {
                    id: Uuid::new_v4(),
                    text: text.to_owned(),
                    destination,
                });
                snapshot.version = snapshot.version.saturating_add(1);
            }
            RemoteAction::ClearAlert => {
                snapshot.alert = None;
                snapshot.version = snapshot.version.saturating_add(1);
            }
        }
    }
    commit(app, &store).map(|state| state_for_role(state, false))
}

fn json_response<T: Serialize>(status: u16, body: &T) -> (u16, &'static str, Vec<u8>) {
    match serde_json::to_vec(body) {
        Ok(bytes) => (status, "application/json; charset=utf-8", bytes),
        Err(error) => text_response(500, &error.to_string()),
    }
}

fn html_response(body: &'static str) -> (u16, &'static str, Vec<u8>) {
    (200, "text/html; charset=utf-8", body.as_bytes().to_vec())
}

fn text_response(status: u16, body: &str) -> (u16, &'static str, Vec<u8>) {
    (
        status,
        "text/plain; charset=utf-8",
        body.as_bytes().to_vec(),
    )
}

fn write_response(stream: &mut TcpStream, status: u16, content_type: &'static str, body: &[u8]) {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        403 => "Forbidden",
        404 => "Not Found",
        409 => "Conflict",
        415 => "Unsupported Media Type",
        _ => "Internal Server Error",
    };
    let headers = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(headers.as_bytes());
    let _ = stream.write_all(body);
}

#[cfg(test)]
mod tests {
    use super::*;
    use lumenstage_core::{split_lyrics, SongDraft};

    #[cfg(windows)]
    #[test]
    fn accepted_socket_waits_for_delayed_request() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let mut client = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        let (mut stream, _) = loop {
            match listener.accept() {
                Ok(connection) => break connection,
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => thread::yield_now(),
                Err(error) => panic!("accept: {error}"),
            }
        };
        let sender = thread::spawn(move || {
            thread::sleep(Duration::from_millis(100));
            client
                .write_all(b"GET / HTTP/1.1\r\nHost: localhost\r\n\r\n")
                .unwrap();
        });
        prepare_connection(&stream).unwrap();
        let request = read_request(&mut stream).expect("delayed request must be read");
        assert_eq!(request.method, "GET");
        sender.join().unwrap();
    }

    fn snapshot_with_private_note() -> AppSnapshot {
        let mut snapshot = AppSnapshot::default();
        let song_id = snapshot
            .upsert_song(SongDraft {
                id: None,
                title: "Prueba LAN".to_owned(),
                author: "Test".to_owned(),
                slides: split_lyrics("Verso"),
                chords: "Do".to_owned(),
                artist: String::new(),
                key: String::new(),
                bpm: None,
                time_signature: String::new(),
                notes: String::new(),
                source_id: None,
                source_format: None,
                source_metadata: None,
            })
            .expect("song should be valid");
        snapshot.add_song(song_id).expect("song should be addable");
        snapshot.service[0].notes = "Indicación privada".to_owned();
        snapshot
    }

    #[test]
    fn portable_songbook_excludes_paths_and_projection_state() {
        let mut snapshot = snapshot_with_private_note();
        let song = &mut snapshot.songs[0];
        song.notes = "Nota musical".into();
        song.source_metadata = Some(serde_json::json!({"path":"privado"}));
        song.slides[0].image_path = Some("privado.png".into());
        let id = song.id;
        let exported = portable_songbook(&snapshot.songs);
        assert!(exported.get("service").is_none());
        let mut restored = lumenstage_core::rehearsal::RehearsalLibrary::default();
        restored
            .import(&exported.to_string(), "proyecta.json")
            .unwrap();
        assert_eq!(restored.songs[0].id, id);
        assert_eq!(restored.songs[0].notes, "Nota musical");
        assert!(restored.songs[0].source_metadata.is_none());
        assert!(restored.songs[0].slides[0].image_path.is_none());
    }

    #[test]
    fn remote_state_does_not_contain_stage_notes_or_stage_only_alerts() {
        let mut snapshot = snapshot_with_private_note();
        snapshot.alert = Some(AlertMessage {
            id: Uuid::new_v4(),
            text: "Solo escenario".to_owned(),
            destination: AlertDestination::Stage,
        });

        let remote = state_for_role(snapshot, false);

        assert!(remote.service[0].notes.is_empty());
        assert!(remote.alert.is_none());
    }

    #[test]
    fn stage_state_keeps_private_notes_but_drops_projector_only_alerts() {
        let mut snapshot = snapshot_with_private_note();
        snapshot.alert = Some(AlertMessage {
            id: Uuid::new_v4(),
            text: "Solo proyector".to_owned(),
            destination: AlertDestination::Projector,
        });

        let stage = state_for_role(snapshot, true);

        assert_eq!(stage.service[0].notes, "Indicación privada");
        assert!(stage.alert.is_none());
    }

    #[test]
    fn lan_snapshots_exclude_library_history_and_large_local_images() {
        let mut snapshot = snapshot_with_private_note();
        snapshot.songs.push(lumenstage_core::Song {
            id: Uuid::new_v4(),
            title: "No se transmite".into(),
            author: String::new(),
            slides: Vec::new(),
            chords: String::new(),
            artist: String::new(),
            key: String::new(),
            bpm: None,
            time_signature: String::new(),
            notes: String::new(),
            source_id: None,
            source_format: None,
            source_metadata: None,
        });
        snapshot.service[0].background_image = Some("data:image/png;base64,private-image".into());
        snapshot.service[0].slides[0].image_path = Some("data:image/png;base64,slide-image".into());
        snapshot.service[0].media_path = Some("C:\\private\\video.mp4".into());

        let remote = state_for_role(snapshot, false);

        assert!(remote.songs.is_empty());
        assert!(remote.projection_history.is_empty());
        assert!(remote.service[0].background_image.is_none());
        assert!(remote.service[0].media_path.is_none());
        assert!(remote.service[0].slides[0].image_path.is_none());
    }
}
