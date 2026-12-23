use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::Write,
    path::PathBuf,
    sync::Mutex,
    time::Duration,
};

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
use uuid::Uuid;

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Display {
    id: Option<String>,
    name: String,
    pub(super) x: i32,
    pub(super) y: i32,
    pub(super) width: u32,
    pub(super) height: u32,
    scale: f64,
    duplicated: bool,
    rotation: Option<u16>,
    pub(super) refresh_hz: Option<f64>,
    recoverable: bool,
}

impl Display {
    fn contains(&self, x: i32, y: i32) -> bool {
        let dx = i64::from(x) - i64::from(self.x);
        let dy = i64::from(y) - i64::from(self.y);
        (0..i64::from(self.width)).contains(&dx) && (0..i64::from(self.height)).contains(&dy)
    }

    fn center(&self) -> PhysicalPosition<i32> {
        PhysicalPosition::new(
            self.x.saturating_add((self.width / 2) as i32),
            self.y.saturating_add((self.height / 2) as i32),
        )
    }
}

pub(super) fn topology(app: &AppHandle) -> Result<Vec<Display>, String> {
    #[cfg(windows)]
    let targets = super::display_identity::targets_by_source();
    let mut displays: Vec<_> = app
        .available_monitors()
        .map_err(|error| error.to_string())?
        .into_iter()
        .map(|monitor| {
            let PhysicalPosition { x, y } = *monitor.position();
            let PhysicalSize { width, height } = *monitor.size();
            #[cfg(windows)]
            let (id, name, duplicated, rotation, refresh_hz, recoverable) = {
                use super::display_identity as native;
                let source = native::source_at(
                    x.saturating_add((width / 2) as i32),
                    y.saturating_add((height / 2) as i32),
                );
                let fallback_hz = source
                    .as_deref()
                    .and_then(native::refresh_hz)
                    .map(f64::from);
                match source
                    .as_ref()
                    .and_then(|source| targets.get(source))
                    .map(Vec::as_slice)
                {
                    Some([target]) => (
                        target.id.clone(),
                        target.name.clone(),
                        false,
                        Some(target.rotation),
                        target.refresh_hz.or(fallback_hz),
                        target.recoverable,
                    ),
                    Some(targets) if targets.len() > 1 => {
                        (None, String::new(), true, None, fallback_hz, false)
                    }
                    _ => (None, String::new(), false, None, fallback_hz, false),
                }
            };
            #[cfg(not(windows))]
            let (id, name, duplicated, rotation, refresh_hz, recoverable) =
                (None, String::new(), false, None, None, false);
            Display {
                id,
                name: if name.is_empty() {
                    monitor.name().cloned().unwrap_or_else(|| "Pantalla".into())
                } else {
                    name
                },
                x,
                y,
                width,
                height,
                scale: monitor.scale_factor(),
                duplicated,
                rotation,
                refresh_hz,
                recoverable,
            }
        })
        .collect();
    displays.sort_by_key(|display| (display.x, display.y, display.id.clone()));
    deduplicate_topology(&mut displays);
    Ok(displays)
}

fn deduplicate_topology(displays: &mut [Display]) {
    let mut counts = BTreeMap::new();
    for display in displays.iter() {
        if let Some(id) = &display.id {
            *counts.entry(id.clone()).or_insert(0) += 1;
        }
    }
    for display in displays.iter_mut() {
        if display.id.as_ref().is_some_and(|id| counts[id] > 1) {
            display.id = None;
            display.duplicated = true;
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Role {
    Public,
    Stage,
    Operator,
}

impl Role {
    fn prefix(self) -> &'static str {
        match self {
            Self::Public => "projector",
            Self::Stage => "stage",
            Self::Operator => "main",
        }
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Assignment {
    slot: Uuid,
    name: String,
    role: Role,
    profile: String,
    #[serde(default = "default_auto_open")]
    auto_open: bool,
}

fn default_auto_open() -> bool {
    true
}

impl Assignment {
    fn label(&self) -> String {
        format!("{}-{}", self.role.prefix(), self.slot)
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Profile {
    #[serde(default)] // Existing profiles keep their explicitly configured style.
    use_theme: bool,
    name: String,
    fields: Vec<String>,
    font: String,
    size: u16,
    foreground: String,
    background: String,
    margin: u8,
    align: String,
}

fn profiles() -> BTreeMap<String, Profile> {
    [
        ("public", "Público", &["current", "reference", "alert"][..]),
        (
            "musicians",
            "Músicos",
            &["current", "chords", "next", "clock", "alert"],
        ),
        (
            "singers",
            "Cantantes",
            &["current", "next", "reference", "alert"],
        ),
        (
            "director",
            "Director",
            &[
                "current",
                "next",
                "song",
                "chords",
                "notes",
                "alert",
                "clock",
                "reference",
            ],
        ),
    ]
    .into_iter()
    .map(|(id, name, fields)| {
        (
            id.into(),
            Profile {
                use_theme: true,
                name: name.into(),
                fields: fields.iter().map(|field| (*field).into()).collect(),
                font: "Segoe UI".into(),
                size: 44,
                foreground: "#ffffff".into(),
                background: "#11141a".into(),
                margin: 4,
                align: "center".into(),
            },
        )
    })
    .collect()
}

impl Profile {
    fn valid(&self) -> bool {
        let color = |value: &str| {
            value.len() == 7
                && value.starts_with('#')
                && value.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
        };
        let fields = [
            "current",
            "next",
            "song",
            "chords",
            "notes",
            "alert",
            "clock",
            "reference",
        ];
        !self.name.trim().is_empty()
            && self.name.chars().count() <= 80
            && self.fields.len() <= fields.len()
            && self
                .fields
                .iter()
                .all(|field| fields.contains(&field.as_str()))
            && self.fields.iter().collect::<BTreeSet<_>>().len() == self.fields.len()
            && ["left", "center", "right"].contains(&self.align.as_str())
            && ["Segoe UI", "Arial", "Georgia", "Verdana", "Tahoma"].contains(&self.font.as_str())
            && (16..=120).contains(&self.size)
            && self.margin <= 20
            && color(&self.foreground)
            && color(&self.background)
    }
}

#[derive(Clone, Deserialize, Serialize)]
struct Preferences {
    assignments: BTreeMap<String, Assignment>,
    profiles: BTreeMap<String, Profile>,
    #[serde(default = "default_rescue_key")]
    rescue_key: u8,
}

fn default_rescue_key() -> u8 {
    32
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            assignments: BTreeMap::new(),
            profiles: profiles(),
            rescue_key: default_rescue_key(),
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
struct OutputState {
    enabled: bool,
    hidden: bool,
    black: bool,
}

#[derive(Clone, Default)]
struct Runtime {
    active: BTreeMap<Uuid, OutputState>,
    placed: BTreeMap<String, Display>,
    public_open: bool,
    error: Option<String>,
    hotkey_conflict: bool,
}

pub(super) struct Displays {
    path: PathBuf,
    preferences: Mutex<Preferences>,
    runtime: Mutex<Runtime>,
    reconcile: tokio::sync::Mutex<()>,
}

impl Displays {
    pub(super) fn open(path: PathBuf) -> Result<Self, String> {
        let preferences = match fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|error| format!("Preferencias de pantallas no válidas: {error}"))?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Preferences::default(),
            Err(error) => return Err(error.to_string()),
        };
        Ok(Self {
            path,
            preferences: Mutex::new(preferences),
            runtime: Mutex::new(Runtime::default()),
            reconcile: Default::default(),
        })
    }

    fn update(
        &self,
        change: impl FnOnce(&mut Preferences) -> Result<(), String>,
    ) -> Result<(), String> {
        let mut current = self
            .preferences
            .lock()
            .map_err(|_| "Preferencias bloqueadas")?;
        let mut next = current.clone();
        change(&mut next)?;
        let bytes = serde_json::to_vec_pretty(&next).map_err(|error| error.to_string())?;
        let pending = self
            .path
            .with_extension(format!("{}.pending", Uuid::new_v4()));
        let mut file = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&pending)
            .map_err(|error| error.to_string())?;
        file.write_all(&bytes)
            .and_then(|()| file.sync_all())
            .map_err(|error| error.to_string())?;
        drop(file);
        fs::rename(pending, &self.path).map_err(|error| error.to_string())?;
        *current = next;
        Ok(())
    }

    pub(super) fn export_profiles(&self) -> BTreeMap<String, serde_json::Value> {
        self.preferences
            .lock()
            .map(|p| {
                p.profiles
                    .iter()
                    .filter_map(|(k, v)| serde_json::to_value(v).ok().map(|val| (k.clone(), val)))
                    .collect()
            })
            .unwrap_or_default()
    }

    pub(super) fn import_profiles(
        &self,
        profiles: BTreeMap<String, serde_json::Value>,
    ) -> Result<(), String> {
        let mut parsed = Vec::with_capacity(profiles.len());
        for (id, raw) in profiles {
            let profile: Profile = serde_json::from_value(raw)
                .map_err(|_| format!("Perfil de pantalla inválido: {id}"))?;
            if !profile.valid() {
                return Err(format!("Perfil de pantalla fuera de rango: {id}"));
            }
            parsed.push((id, profile));
        }
        self.update(|prefs| {
            for (id, profile) in parsed {
                prefs.profiles.insert(id, profile);
            }
            Ok(())
        })
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct DisplayPanel {
    monitors: Vec<Display>,
    assignments: BTreeMap<String, Assignment>,
    profiles: BTreeMap<String, Profile>,
    active: BTreeMap<Uuid, OutputState>,
    error: Option<String>,
    cursor: Option<(i32, i32)>,
    rescue_key: u8,
    hotkey_conflict: bool,
    projection_active: bool,
    capture_workers: usize,
    public_projection_active: bool,
}

#[cfg(windows)]
fn cursor_position() -> Option<(i32, i32)> {
    use windows_sys::Win32::{Foundation::POINT, UI::WindowsAndMessaging::GetCursorPos};
    let mut point = POINT::default();
    (unsafe { GetCursorPos(&mut point) } != 0).then_some((point.x, point.y))
}

#[cfg(not(windows))]
fn cursor_position() -> Option<(i32, i32)> {
    None
}

fn unique<'a>(monitors: &'a [Display], id: &str) -> Option<&'a Display> {
    let mut matches = monitors
        .iter()
        .filter(|display| !display.duplicated && display.id.as_deref() == Some(id));
    let first = matches.next()?;
    matches.next().is_none().then_some(first)
}

#[tauri::command]
pub(super) fn display_panel(
    window: WebviewWindow,
    app: AppHandle,
    store: State<'_, Displays>,
) -> Result<DisplayPanel, String> {
    if !matches!(window.label(), "main" | "radar") {
        return Err("Panel exclusivo del operador".into());
    }
    let monitors = topology(&app)?;
    let preferences = store
        .preferences
        .lock()
        .map_err(|_| "Preferencias bloqueadas")?;
    let runtime = store.runtime.lock().map_err(|_| "Salidas bloqueadas")?;
    Ok(DisplayPanel {
        monitors,
        assignments: preferences.assignments.clone(),
        profiles: preferences.profiles.clone(),
        active: runtime.active.clone(),
        error: runtime.error.clone(),
        cursor: cursor_position(),
        rescue_key: preferences.rescue_key,
        hotkey_conflict: runtime.hotkey_conflict,
        public_projection_active: projector_is_open(&app),
        projection_active: runtime.public_open
            || app
                .get_webview_window("stage")
                .is_some_and(|window| window.is_visible().unwrap_or(false)),
        capture_workers: super::capture::active_worker_count(),
    })
}

#[tauri::command]
pub(super) fn radar_jump(app: AppHandle, x: i32, y: i32) -> Result<(), String> {
    let monitors = topology(&app)?;
    jump(
        monitors
            .iter()
            .find(|display| display.x == x && display.y == y)
            .ok_or("La pantalla ya no está disponible")?,
    )
}

#[tauri::command]
pub(super) fn radar_rescue(app: AppHandle, store: State<'_, Displays>) -> Result<(), String> {
    let monitors = topology(&app)?;
    let display = operator_target(&app, &monitors, &store).ok_or("No hay pantallas disponibles")?;
    jump(display)?;
    move_operator(&app, display)
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub(super) enum DisplayAction {
    Assign {
        id: String,
        role: Option<Role>,
        profile: Option<String>,
    },
    Profile {
        id: Option<String>,
        profile: Profile,
    },
    AutoOpen {
        id: String,
        enabled: bool,
    },
    Output {
        id: Option<String>,
        role: Option<Role>,
        control: Control,
    },
    Hotkey {
        key: u8,
    },
    Identify,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Control {
    Open,
    Close,
    Hide,
    Show,
    Black,
    Restore,
}

#[tauri::command]
pub(super) async fn change_displays(
    app: AppHandle,
    store: State<'_, Displays>,
    request: DisplayAction,
) -> Result<(), String> {
    let _guard = store.reconcile.lock().await;
    let monitors = topology(&app)?;
    match request {
        DisplayAction::Assign { id, role, profile } => {
            if let Some(role) = role {
                let display =
                    unique(&monitors, &id).ok_or("La identidad de la pantalla no es inequívoca")?;
                store.update(|prefs| {
                    let profile = profile.unwrap_or_else(|| {
                        if role == Role::Stage {
                            "director".into()
                        } else {
                            "public".into()
                        }
                    });
                    if !prefs.profiles.contains_key(&profile) {
                        return Err("Perfil no disponible".into());
                    }
                    if role == Role::Operator {
                        prefs
                            .assignments
                            .retain(|_, assignment| assignment.role != Role::Operator);
                    }
                    let previous = prefs.assignments.get(&id).filter(|old| old.role == role);
                    let slot = previous.map_or_else(Uuid::new_v4, |old| old.slot);
                    let auto_open = previous.is_none_or(|old| old.auto_open);
                    prefs.assignments.insert(
                        id.clone(),
                        Assignment {
                            slot,
                            name: display.name.clone(),
                            role,
                            profile,
                            auto_open,
                        },
                    );
                    Ok(())
                })?;
                if role == Role::Operator {
                    move_operator(&app, display)?;
                }
            } else {
                store.update(|prefs| {
                    prefs.assignments.remove(&id);
                    Ok(())
                })?;
            }
        }
        DisplayAction::AutoOpen { id, enabled } => {
            store.update(|prefs| {
                let assignment = prefs
                    .assignments
                    .get_mut(&id)
                    .filter(|assignment| assignment.role == Role::Public)
                    .ok_or("La pantalla no es una salida pública")?;
                assignment.auto_open = enabled;
                Ok(())
            })?;
        }
        DisplayAction::Profile { id, profile } => {
            if !profile.valid() {
                return Err("El perfil contiene valores no válidos".into());
            }
            store.update(|prefs| {
                let id = id.unwrap_or_else(|| Uuid::new_v4().to_string());
                prefs.profiles.insert(id, profile);
                Ok(())
            })?;
        }
        DisplayAction::Output { id, role, control } => {
            let prefs = store
                .preferences
                .lock()
                .map_err(|_| "Preferencias bloqueadas")?;
            let mut runtime = store.runtime.lock().map_err(|_| "Salidas bloqueadas")?;
            if matches!(control, Control::Open) && role == Some(Role::Operator) {
                return Err("El operador no es una salida".into());
            }
            for (key, assignment) in &prefs.assignments {
                if assignment.role == Role::Operator
                    || id.as_ref().is_some_and(|id| id != key)
                    || role.is_some_and(|role| role != assignment.role)
                {
                    continue;
                }
                let state = runtime.active.entry(assignment.slot).or_default();
                match control {
                    Control::Open => {
                        state.enabled = true;
                        state.hidden = false;
                    }
                    Control::Close => state.enabled = false,
                    Control::Hide => state.hidden = true,
                    Control::Show => state.hidden = false,
                    Control::Black => state.black = true,
                    Control::Restore => state.black = false,
                }
            }
        }
        DisplayAction::Hotkey { key } => {
            if key != 0 && key != 32 && !key.is_ascii_uppercase() {
                return Err("Tecla de rescate no válida".into());
            }
            store.update(|prefs| {
                prefs.rescue_key = key;
                Ok(())
            })?;
        }
        DisplayAction::Identify => identify(&app, &monitors)?,
    }
    reconcile(&app, &store, &monitors);
    super::notify_snapshot(&app)
}

#[cfg(windows)]
fn jump(display: &Display) -> Result<(), String> {
    let center = display.center();
    if unsafe { windows_sys::Win32::UI::WindowsAndMessaging::SetCursorPos(center.x, center.y) } == 0
    {
        return Err("Windows no permitió mover el cursor".into());
    }
    Ok(())
}

#[cfg(not(windows))]
fn jump(_: &Display) -> Result<(), String> {
    Err("Radar disponible en Windows".into())
}

fn move_operator(app: &AppHandle, display: &Display) -> Result<(), String> {
    let main = app
        .get_webview_window("main")
        .ok_or("No se encontró el operador")?;
    main.unmaximize()
        .and_then(|()| main.set_position(PhysicalPosition::new(display.x, display.y)))
        .and_then(|()| main.maximize())
        .and_then(|()| main.show())
        .and_then(|()| main.set_focus())
        .map_err(|error| error.to_string())
}

fn operator_target<'a>(
    app: &AppHandle,
    monitors: &'a [Display],
    store: &Displays,
) -> Option<&'a Display> {
    if let Ok(prefs) = store.preferences.lock() {
        if let Some(display) = prefs
            .assignments
            .iter()
            .filter(|(_, assignment)| assignment.role == Role::Operator)
            .find_map(|(id, _)| unique(monitors, id))
        {
            return Some(display);
        }
    }
    main_display(app, monitors).or_else(|| monitors.first())
}

fn main_display<'a>(app: &AppHandle, monitors: &'a [Display]) -> Option<&'a Display> {
    let window = app.get_webview_window("main")?;
    let origin = window.outer_position().ok()?;
    let size = window.outer_size().ok()?;
    let x = origin.x.saturating_add((size.width / 2) as i32);
    let y = origin.y.saturating_add((size.height / 2) as i32);
    monitors.iter().find(|display| display.contains(x, y))
}

fn identify(app: &AppHandle, monitors: &[Display]) -> Result<(), String> {
    for (index, display) in monitors.iter().enumerate() {
        let label = format!("identify-{}", Uuid::new_v4());
        let window = WebviewWindowBuilder::new(
            app,
            label,
            WebviewUrl::App(format!("identify.html?n={}", index + 1).into()),
        )
        .visible(false)
        .focused(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .inner_size(140., 100.)
        .build()
        .map_err(|error| error.to_string())?;
        let p = display.center();
        window
            .set_position(PhysicalPosition::new(p.x - 60, p.y - 40))
            .and_then(|()| window.show())
            .map_err(|error| error.to_string())?;
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_secs(2)).await;
            let _ = window.destroy();
        });
    }
    Ok(())
}

#[cfg(windows)]
fn guard_private_window(window: &WebviewWindow, display: &Display) -> Result<(), String> {
    use windows_sys::Win32::{
        Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM},
        UI::{
            Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
            WindowsAndMessaging::{
                GetWindowRect, ShowWindow, SWP_HIDEWINDOW, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW,
                SW_HIDE, WINDOWPOS, WM_DISPLAYCHANGE, WM_NCDESTROY, WM_WINDOWPOSCHANGING,
            },
        },
    };

    const GUARD_ID: usize = 1;
    unsafe extern "system" fn guard(
        hwnd: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _: usize,
        data: usize,
    ) -> LRESULT {
        if message == WM_NCDESTROY {
            unsafe {
                RemoveWindowSubclass(hwnd, Some(guard), GUARD_ID);
                drop(Box::from_raw(data as *mut Display));
            }
        } else if message == WM_DISPLAYCHANGE {
            // Suppress the native surface before Windows rehomes windows.
            unsafe {
                ShowWindow(hwnd, SW_HIDE);
            }
        } else if message == WM_WINDOWPOSCHANGING && lparam != 0 {
            let display = unsafe { &*(data as *const Display) };
            let pos = unsafe { &mut *(lparam as *mut WINDOWPOS) };
            let mut current = RECT::default();
            let known = unsafe { GetWindowRect(hwnd, &mut current) } != 0;
            let (x, y) = if pos.flags & SWP_NOMOVE == 0 {
                (pos.x, pos.y)
            } else {
                (current.left, current.top)
            };
            let (width, height) = if pos.flags & SWP_NOSIZE == 0 {
                (pos.cx, pos.cy)
            } else {
                (current.right - current.left, current.bottom - current.top)
            };
            // DWM may report an invisible resize border on a decorated legacy window.
            if !known
                || !display.contains(x, y)
                || !display.contains(
                    x.saturating_add(width.saturating_sub(1)),
                    y.saturating_add(height.saturating_sub(1)),
                )
            {
                pos.flags = (pos.flags & !SWP_SHOWWINDOW) | SWP_HIDEWINDOW;
            }
        }
        unsafe { DefSubclassProc(hwnd, message, wparam, lparam) }
    }

    let target = display.clone();
    let window_ref = window.clone();
    let (send, receive) = std::sync::mpsc::sync_channel(1);
    window
        .run_on_main_thread(move || {
            let result = window_ref
                .hwnd()
                .map_err(|error| error.to_string())
                .and_then(|hwnd| {
                    let data = Box::into_raw(Box::new(target));
                    if unsafe { SetWindowSubclass(hwnd.0, Some(guard), GUARD_ID, data as usize) }
                        == 0
                    {
                        unsafe {
                            drop(Box::from_raw(data));
                        }
                        Err("No se pudo proteger la salida privada".into())
                    } else {
                        Ok(())
                    }
                });
            let _ = send.send(result);
        })
        .map_err(|error| error.to_string())?;
    receive
        .recv_timeout(Duration::from_secs(2))
        .map_err(|error| error.to_string())?
}

#[cfg(not(windows))]
fn guard_private_window(_: &WebviewWindow, _: &Display) -> Result<(), String> {
    Err("Protección de pantalla privada disponible en Windows".into())
}

pub(super) fn legacy_projector(app: &AppHandle) -> Result<(), String> {
    let monitors = topology(app)?;
    let display = main_display(app, &monitors)
        .filter(|display| !display.duplicated)
        .ok_or("El monitor del operador no es independiente; usa Extender o asigna una pantalla")?;
    open_output(app, "projector", display, false)
}

pub(super) fn legacy_stage(app: &AppHandle) -> Result<(), String> {
    let monitors = topology(app)?;
    let display = main_display(app, &monitors)
        .filter(|display| !display.duplicated)
        .ok_or("No hay una pantalla independiente para el escenario")?;
    if let Some(window) = app.get_webview_window("stage") {
        if window.is_visible().unwrap_or(false) {
            return window.set_focus().map_err(|error| error.to_string());
        }
        window.destroy().map_err(|error| error.to_string())?;
    }
    let width = display.width.saturating_sub(80).min(1180);
    let height = display.height.saturating_sub(100).min(760);
    let window = WebviewWindowBuilder::new(app, "stage", WebviewUrl::App("index.html".into()))
        .title("Proyecta — Escenario")
        .visible(false)
        .build()
        .map_err(|error| error.to_string())?;
    let result = window
        .set_position(PhysicalPosition::new(display.x + 30, display.y + 35))
        .and_then(|()| window.set_size(PhysicalSize::new(width, height)))
        .map_err(|error| error.to_string())
        .and_then(|()| guard_private_window(&window, display))
        .and_then(|()| window.show().map_err(|error| error.to_string()));
    if result.is_err() {
        let _ = window.destroy();
    }
    result
}

fn open_output(
    app: &AppHandle,
    label: &str,
    display: &Display,
    hidden: bool,
) -> Result<(), String> {
    let window = WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
        .title("Proyecta — Salida")
        .visible(false)
        .focused(false)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .skip_taskbar(true)
        .always_on_top(label != "projector")
        .build()
        .map_err(|error| error.to_string())?;
    let position = PhysicalPosition::new(display.x, display.y);
    let size = PhysicalSize::new(display.width, display.height);
    let result = window
        .set_position(position)
        .and_then(|()| window.set_size(size))
        .and_then(|()| window.set_position(position))
        .and_then(|()| window.set_size(size));
    if let Err(error) = result {
        let _ = window.destroy();
        return Err(error.to_string());
    }
    if label.starts_with("stage-") {
        if let Err(error) = guard_private_window(&window, display) {
            let _ = window.destroy();
            return Err(error);
        }
    }
    if window.outer_position().ok() != Some(position) {
        let _ = window.destroy();
        return Err("Windows no colocó la salida en el monitor asignado".into());
    }
    if label.contains('-') {
        let guard = window.clone();
        window.on_window_event(move |event| {
            if matches!(event, WindowEvent::Moved(point) if *point != position)
                || matches!(event, WindowEvent::ScaleFactorChanged { .. })
            {
                let _ = guard.hide();
            }
        });
    }
    if !hidden {
        if let Err(error) = window.show() {
            let _ = window.destroy();
            return Err(error.to_string());
        }
    }
    Ok(())
}

fn desired_outputs<'a>(
    preferences: &Preferences,
    active: &BTreeMap<Uuid, OutputState>,
    monitors: &'a [Display],
    operator: Option<&Display>,
) -> BTreeMap<String, (&'a Display, OutputState)> {
    preferences
        .assignments
        .iter()
        .filter_map(|(id, assignment)| {
            let state = active.get(&assignment.slot)?;
            let display = unique(monitors, id)?;
            (state.enabled && assignment.role != Role::Operator && operator != Some(display))
                .then(|| (assignment.label(), (display, *state)))
        })
        .collect()
}

fn arm_public_outputs(
    preferences: &Preferences,
    active: &mut BTreeMap<Uuid, OutputState>,
    monitors: &[Display],
    operator: Option<&Display>,
) {
    for (id, assignment) in &preferences.assignments {
        if assignment.role != Role::Public || !assignment.auto_open {
            continue;
        }
        let Some(display) = unique(monitors, id) else {
            continue;
        };
        if !display.recoverable || operator == Some(display) {
            continue;
        }
        let state = active.entry(assignment.slot).or_default();
        if !state.hidden {
            state.enabled = true;
        }
    }
}

pub(super) async fn open_public_for_projection(app: &AppHandle) -> Result<(), String> {
    let store = app.state::<Displays>();
    let _guard = store.reconcile.lock().await;
    {
        let prefs = store
            .preferences
            .lock()
            .map_err(|_| "Preferencias bloqueadas")?;
        if !prefs
            .assignments
            .values()
            .any(|assignment| assignment.role == Role::Public && assignment.auto_open)
        {
            return Ok(());
        }
    }
    let monitors = topology(app)?;
    let operator = main_display(app, &monitors);
    {
        let prefs = store
            .preferences
            .lock()
            .map_err(|_| "Preferencias bloqueadas")?;
        let mut runtime = store.runtime.lock().map_err(|_| "Salidas bloqueadas")?;
        arm_public_outputs(&prefs, &mut runtime.active, &monitors, operator);
    }
    reconcile(app, &store, &monitors);
    Ok(())
}

fn reconcile(app: &AppHandle, store: &Displays, monitors: &[Display]) {
    let Ok(preferences) = store.preferences.lock().map(|prefs| prefs.clone()) else {
        return;
    };
    let Ok(mut runtime) = store.runtime.lock().map(|state| state.clone()) else {
        return;
    };
    let current_operator = main_display(app, monitors);
    let preferred_operator = preferences
        .assignments
        .iter()
        .filter(|(_, assignment)| assignment.role == Role::Operator)
        .find_map(|(id, _)| unique(monitors, id));
    if let Some(target) = preferred_operator.or_else(|| {
        current_operator
            .is_none()
            .then(|| monitors.first())
            .flatten()
    }) {
        if current_operator != Some(target) {
            // Clear any surface occupying the rescue monitor before placing the operator.
            for (label, display) in &runtime.placed {
                if display == target {
                    if let Some(window) = app.get_webview_window(label) {
                        let _ = window.hide();
                    }
                }
            }
            let _ = move_operator(app, target);
        }
    }
    let operator = main_display(app, monitors);
    let (disarmed, desired) = step_outputs_for_topology(
        &preferences,
        &mut runtime.active,
        &runtime.placed,
        monitors,
        operator,
    );
    let remove: Vec<_> = runtime
        .placed
        .iter()
        .filter(|(label, display)| {
            desired
                .get(*label)
                .is_none_or(|(target, _)| *target != *display)
                || app.get_webview_window(label).is_none()
        })
        .map(|(label, _)| label.clone())
        .collect();
    for label in remove {
        if let Some(window) = app.get_webview_window(&label) {
            let _ = window.hide();
            if window.destroy().is_err() {
                continue;
            }
        }
        runtime.placed.remove(&label);
    }
    runtime.error = None;
    for (label, (display, state)) in desired {
        if let Some(window) = app.get_webview_window(&label) {
            // A window moved by Windows remains hidden; recreate only at its verified target.
            let position = PhysicalPosition::new(display.x, display.y);
            if window.outer_position().ok() != Some(position) {
                let _ = window.hide();
                let _ = window.destroy();
                runtime.placed.remove(&label);
                continue;
            }
            let _ = if state.hidden {
                window.hide()
            } else if window.is_visible().unwrap_or(false) {
                Ok(())
            } else {
                window.show()
            };
        } else if let Err(error) = open_output(app, &label, display, state.hidden) {
            runtime.error = Some(format!("{}: {error}", display.name));
        } else {
            runtime.placed.insert(label, display.clone());
        }
    }
    runtime.public_open = projector_is_open(app);
    if let Ok(mut state) = store.runtime.lock() {
        let changed = state.public_open != runtime.public_open;
        let open = runtime.public_open;
        runtime.hotkey_conflict = state.hotkey_conflict;
        runtime.active = std::mem::take(&mut state.active);
        for slot in disarmed {
            if let Some(state) = runtime.active.get_mut(&slot) {
                state.enabled = false;
            }
        }
        runtime.active.retain(|slot, _| {
            preferences
                .assignments
                .values()
                .any(|assignment| &assignment.slot == slot)
        });
        *state = runtime;
        if changed {
            let _ = app.emit_to("main", "projector-state", open);
        }
    }
}

fn projector_is_open(app: &AppHandle) -> bool {
    app.webview_windows().iter().any(|(label, window)| {
        (label == "projector" || label.starts_with("projector-"))
            && window.is_visible().unwrap_or(false)
    })
}

pub(super) async fn toggle_type(
    app: &AppHandle,
    role: Role,
    close: bool,
) -> Result<Option<bool>, String> {
    let store = app.state::<Displays>();
    let _guard = store.reconcile.lock().await;
    let monitors = topology(app)?;
    let open = {
        let prefs = store
            .preferences
            .lock()
            .map_err(|_| "Preferencias bloqueadas")?;
        let slots: Vec<_> = prefs
            .assignments
            .values()
            .filter(|a| a.role == role)
            .map(|a| a.slot)
            .collect();
        if slots.is_empty() {
            return Ok(None);
        }
        let mut runtime = store.runtime.lock().map_err(|_| "Salidas bloqueadas")?;
        let open = !close && (role == Role::Stage || !projector_is_open(app));
        for slot in slots {
            let state = runtime.active.entry(slot).or_default();
            state.enabled = open;
            if open {
                state.hidden = false;
            }
        }
        open
    };
    reconcile(app, &store, &monitors);
    Ok(Some(if role == Role::Public {
        projector_is_open(app)
    } else {
        open
    }))
}

#[cfg(windows)]
fn rescue_hotkey(app: AppHandle) {
    use windows_sys::Win32::UI::{
        Input::KeyboardAndMouse::{
            RegisterHotKey, UnregisterHotKey, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT,
        },
        WindowsAndMessaging::{PeekMessageW, MSG, PM_REMOVE, WM_HOTKEY},
    };
    std::thread::spawn(move || {
        let mut current = 0;
        while let Some(store) = app.try_state::<Displays>() {
            if app.get_webview_window("main").is_none() {
                break;
            }
            let desired = store
                .preferences
                .lock()
                .map(|prefs| prefs.rescue_key)
                .unwrap_or_default();
            if desired != current {
                if current != 0 {
                    unsafe {
                        UnregisterHotKey(std::ptr::null_mut(), 1);
                    }
                }
                current = desired;
                let registered = desired == 0
                    || unsafe {
                        RegisterHotKey(
                            std::ptr::null_mut(),
                            1,
                            MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT,
                            u32::from(desired),
                        )
                    } != 0;
                if let Ok(mut runtime) = store.runtime.lock() {
                    runtime.hotkey_conflict = !registered;
                }
            }
            let mut message = MSG::default();
            while unsafe {
                PeekMessageW(
                    &mut message,
                    std::ptr::null_mut(),
                    WM_HOTKEY,
                    WM_HOTKEY,
                    PM_REMOVE,
                )
            } != 0
            {
                if let Ok(monitors) = topology(&app) {
                    if let Some(display) = operator_target(&app, &monitors, &store) {
                        let _ = jump(display);
                        let _ = move_operator(&app, display);
                    }
                }
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        if current != 0 {
            unsafe {
                UnregisterHotKey(std::ptr::null_mut(), 1);
            }
        }
    });
}

pub(super) fn mark_closed(app: &AppHandle, label: &str) {
    if !label.starts_with("projector-") && !label.starts_with("stage-") {
        return;
    }
    let Some(slot) = label
        .split_once('-')
        .and_then(|(_, slot)| Uuid::parse_str(slot).ok())
    else {
        return;
    };
    let store = app.state::<Displays>();
    let Ok(mut runtime) = store.runtime.lock() else {
        return;
    };
    runtime.active.entry(slot).or_default().enabled = false;
}

pub(super) fn watch(app: AppHandle) {
    #[cfg(windows)]
    rescue_hotkey(app.clone());
    tauri::async_runtime::spawn(async move {
        loop {
            let store = app.state::<Displays>();
            let _guard = store.reconcile.lock().await;
            match topology(&app) {
                Ok(monitors) => reconcile(&app, &store, &monitors),
                Err(_) => {
                    for (label, window) in app.webview_windows() {
                        if label.starts_with("projector-") || label.starts_with("stage-") {
                            let _ = window.hide();
                        }
                    }
                }
            }
            drop(_guard);
            tokio::time::sleep(Duration::from_millis(450)).await;
        }
    });
}

fn step_outputs_for_topology<'a>(
    preferences: &Preferences,
    active: &mut BTreeMap<Uuid, OutputState>,
    placed: &BTreeMap<String, Display>,
    monitors: &'a [Display],
    operator: Option<&Display>,
) -> (Vec<Uuid>, BTreeMap<String, (&'a Display, OutputState)>) {
    // A PnP connector path is adequate for an explicit placement, but a
    // different unit with the same model can occupy it after unplugging.
    let disarmed: Vec<_> = preferences
        .assignments
        .iter()
        .filter_map(|(id, assignment)| {
            let previous = placed.get(&assignment.label())?;
            (!previous.recoverable && unique(monitors, id).is_none()).then_some(assignment.slot)
        })
        .collect();
    for slot in &disarmed {
        if let Some(state) = active.get_mut(slot) {
            state.enabled = false;
        }
    }
    let desired = desired_outputs(preferences, active, monitors, operator);
    (disarmed, desired)
}

pub(super) fn output_settings(app: &AppHandle, label: &str) -> (Option<Profile>, bool) {
    let Some(store) = app.try_state::<Displays>() else {
        return (None, false);
    };
    let Ok(prefs) = store.preferences.lock() else {
        return (None, false);
    };
    let Some(assignment) = prefs
        .assignments
        .values()
        .find(|assignment| assignment.label() == label)
    else {
        return (None, label.contains('-'));
    };
    let mut profile = prefs.profiles.get(&assignment.profile).cloned();
    if assignment.role == Role::Public {
        if let Some(profile) = &mut profile {
            sanitize_public_profile(profile);
        }
    }
    let black = store
        .runtime
        .lock()
        .ok()
        .and_then(|state| state.active.get(&assignment.slot).copied())
        .is_none_or(|state| state.black || !state.enabled);
    (profile, black)
}

fn sanitize_public_profile(profile: &mut Profile) {
    profile.fields.retain(|field| {
        ["current", "next", "reference", "alert", "clock"].contains(&field.as_str())
    });
}

#[tauri::command]
pub(super) async fn open_radar(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("radar") {
        return window.set_focus().map_err(|error| error.to_string());
    }
    WebviewWindowBuilder::new(&app, "radar", WebviewUrl::App("radar.html".into()))
        .title("Proyecta — Monitorización local")
        .always_on_top(true)
        .inner_size(820., 650.)
        .min_inner_size(380., 360.)
        .build()
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub(super) async fn close_output(
    app: AppHandle,
    window: WebviewWindow,
    store: State<'_, Displays>,
) -> Result<(), String> {
    let _guard = store.reconcile.lock().await;
    let label = window.label();
    if let Some(slot) = label
        .split_once('-')
        .and_then(|(_, slot)| Uuid::parse_str(slot).ok())
    {
        store
            .runtime
            .lock()
            .map_err(|_| "Salidas bloqueadas")?
            .active
            .entry(slot)
            .or_default()
            .enabled = false;
    }
    window
        .hide()
        .and_then(|()| window.destroy())
        .map_err(|error| error.to_string())?;
    if label == "projector" {
        let _ = app.emit("projector-state", false);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn display(index: i32) -> Display {
        Display {
            id: Some(index.to_string()),
            name: format!("Pantalla {index}"),
            x: (index - 2) * 1920,
            y: -120,
            width: 1920,
            height: 1080,
            scale: if index % 2 == 0 { 1.5 } else { 1.0 },
            duplicated: false,
            rotation: Some(0),
            refresh_hz: Some(60.0),
            recoverable: true,
        }
    }

    #[test]
    fn topology_plans_many_outputs_and_recovers_only_unique_targets() {
        for count in [1, 4, 48] {
            let mut monitors: Vec<_> = (0..count).map(display).collect();
            let operator = monitors[0].clone();
            let mut prefs = Preferences::default();
            let mut active = BTreeMap::new();
            for index in 1..count {
                let slot = Uuid::new_v4();
                prefs.assignments.insert(
                    index.to_string(),
                    Assignment {
                        slot,
                        name: format!("Pantalla {index}"),
                        role: if index % 2 == 0 {
                            Role::Stage
                        } else {
                            Role::Public
                        },
                        profile: if index % 2 == 0 { "director" } else { "public" }.into(),
                        auto_open: true,
                    },
                );
                active.insert(
                    slot,
                    OutputState {
                        enabled: true,
                        hidden: index == 2,
                        black: index == 1,
                    },
                );
            }
            assert!(
                desired_outputs(&prefs, &BTreeMap::new(), &monitors, Some(&operator)).is_empty()
            );
            let expected = desired_outputs(&prefs, &active, &monitors, Some(&operator))
                .into_iter()
                .map(|(label, (display, state))| (label, (display.clone(), state)))
                .collect::<BTreeMap<_, _>>();
            assert_eq!(expected.len(), count as usize - 1);
            monitors.reverse();
            if count > 1 {
                let unplugged = monitors.remove(0);
                assert_eq!(
                    desired_outputs(&prefs, &active, &monitors, Some(&operator)).len(),
                    count as usize - 2
                );
                monitors.extend([unplugged.clone(), unplugged]);
                assert_eq!(
                    desired_outputs(&prefs, &active, &monitors, Some(&operator)).len(),
                    count as usize - 2
                );
                monitors.pop();
            }
            let recovered = desired_outputs(&prefs, &active, &monitors, Some(&operator));
            assert_eq!(recovered.len(), expected.len());
            for (label, (display, state)) in recovered {
                assert_eq!((display.clone(), state), expected[&label]);
            }
        }
        let display = display(0);
        let point = display.center();
        assert_eq!(point, PhysicalPosition::new(-2880, 420));
        assert!(display.contains(point.x, point.y));
        assert!(!display.contains(display.x + display.width as i32, display.y));
    }

    #[test]
    fn automatically_arms_only_public_identifiable_enabled_visible_outputs() {
        let mut prefs = Preferences::default();
        let mut monitors: Vec<_> = (0..8).map(display).collect();
        monitors[2].recoverable = false;
        monitors[6].duplicated = true;
        let mut active = BTreeMap::new();
        let mut slots = Vec::new();
        for index in 0..8 {
            let slot = Uuid::new_v4();
            slots.push(slot);
            prefs.assignments.insert(
                index.to_string(),
                Assignment {
                    slot,
                    name: format!("Pantalla {index}"),
                    role: if index == 3 {
                        Role::Stage
                    } else {
                        Role::Public
                    },
                    profile: "public".into(),
                    auto_open: index != 4,
                },
            );
        }
        active.insert(
            slots[1],
            OutputState {
                black: true,
                ..Default::default()
            },
        );
        active.insert(
            slots[5],
            OutputState {
                hidden: true,
                ..Default::default()
            },
        );
        monitors.pop();
        arm_public_outputs(&prefs, &mut active, &monitors, Some(&monitors[0]));
        assert_eq!(
            active
                .iter()
                .filter(|(_, state)| state.enabled)
                .map(|(slot, _)| *slot)
                .collect::<Vec<_>>(),
            [slots[1]],
        );
        assert!(active[&slots[1]].black);
        assert!(active[&slots[5]].hidden);
    }

    #[test]
    fn assignments_and_independent_profiles_survive_reopen_without_arming() {
        let path = std::env::temp_dir().join(format!("proyecta-displays-{}.json", Uuid::new_v4()));
        let manager = Displays::open(path.clone()).unwrap();
        let slot = Uuid::new_v4();
        manager
            .update(|prefs| {
                let mut profile = prefs.profiles["director"].clone();
                profile.background = "#221148".into();
                assert!(profile.valid());
                prefs.profiles.insert("custom".into(), profile);
                prefs.assignments.insert(
                    "pnp-a".into(),
                    Assignment {
                        slot,
                        name: "Escenario".into(),
                        role: Role::Stage,
                        profile: "custom".into(),
                        auto_open: false,
                    },
                );
                Ok(())
            })
            .unwrap();
        drop(manager);
        let mut legacy: serde_json::Value =
            serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        legacy["profiles"]["custom"]
            .as_object_mut()
            .unwrap()
            .remove("useTheme");
        fs::write(&path, serde_json::to_vec(&legacy).unwrap()).unwrap();
        let manager = Displays::open(path.clone()).unwrap();
        let prefs = manager.preferences.lock().unwrap();
        assert_eq!(prefs.assignments["pnp-a"].slot, slot);
        assert!(!prefs.profiles["custom"].use_theme);
        assert_eq!(prefs.profiles["custom"].background, "#221148");
        assert_ne!(prefs.profiles["director"].background, "#221148");
        assert!(manager.runtime.lock().unwrap().active.is_empty());
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn simulated_topology_transitions_preserve_identity_and_never_promote_stage_to_public() {
        let mut prefs = Preferences::default();
        let pub_slot = Uuid::new_v4();
        let pnp_slot = Uuid::new_v4();
        let stage_slot = Uuid::new_v4();
        let closed_slot = Uuid::new_v4();
        prefs.assignments.insert(
            "edid:pub-1".into(),
            Assignment {
                slot: pub_slot,
                name: "Proyector".into(),
                role: Role::Public,
                profile: "director".into(),
                auto_open: true,
            },
        );
        prefs.assignments.insert(
            "pnp:conn-2".into(),
            Assignment {
                slot: pnp_slot,
                name: "Secundario sin serie".into(),
                role: Role::Public,
                profile: "public".into(),
                auto_open: true,
            },
        );
        prefs.assignments.insert(
            "edid:stage-1".into(),
            Assignment {
                slot: stage_slot,
                name: "Escenario".into(),
                role: Role::Stage,
                profile: "director".into(),
                auto_open: true,
            },
        );
        prefs.assignments.insert(
            "edid:closed-1".into(),
            Assignment {
                slot: closed_slot,
                name: "Cerrada".into(),
                role: Role::Public,
                profile: "public".into(),
                auto_open: false,
            },
        );

        let mut d_op = display(0);
        d_op.id = Some("edid:op".into());
        let mut d_pub = display(1);
        d_pub.id = Some("edid:pub-1".into());
        let mut d_pnp = display(2);
        d_pnp.id = Some("pnp:conn-2".into());
        d_pnp.recoverable = false;
        let mut d_stage = display(3);
        d_stage.id = Some("edid:stage-1".into());
        let mut d_closed = display(4);
        d_closed.id = Some("edid:closed-1".into());

        let mut active = BTreeMap::from([
            (
                pub_slot,
                OutputState {
                    enabled: true,
                    hidden: false,
                    black: true,
                },
            ),
            (
                pnp_slot,
                OutputState {
                    enabled: true,
                    hidden: false,
                    black: false,
                },
            ),
            (
                stage_slot,
                OutputState {
                    enabled: true,
                    hidden: false,
                    black: false,
                },
            ),
            (
                closed_slot,
                OutputState {
                    enabled: false,
                    hidden: false,
                    black: false,
                },
            ),
        ]);
        let placed = BTreeMap::from([
            (format!("projector-{pub_slot}"), d_pub.clone()),
            (format!("projector-{pnp_slot}"), d_pnp.clone()),
            (format!("stage-{stage_slot}"), d_stage.clone()),
        ]);

        // 1) HDMI unplug of both public screens + stage stays active on its own screen.
        let mut monitors_unplugged = vec![d_op.clone(), d_stage.clone(), d_closed.clone()];
        let (disarmed, desired) = step_outputs_for_topology(
            &prefs,
            &mut active,
            &placed,
            &monitors_unplugged,
            Some(&d_op),
        );
        assert_eq!(disarmed, vec![pnp_slot]);
        assert!(!desired.contains_key(&format!("projector-{pub_slot}")));
        assert!(!desired.contains_key(&format!("projector-{pnp_slot}")));
        assert!(!desired.contains_key(&format!("projector-{closed_slot}")));
        assert!(desired.contains_key(&format!("stage-{stage_slot}")));
        assert!(!active[&pnp_slot].enabled);
        assert!(active[&pub_slot].enabled);

        // 2) Windows suspend/resume: empty topology clears outputs without moving or disarming recoverable screens.
        let (_, while_suspended) =
            step_outputs_for_topology(&prefs, &mut active, &placed, &[], None);
        assert!(while_suspended.is_empty());

        // 3) Replug reordered with mixed DPI (1.75) and negative coords: only enabled recoverable outputs reappear.
        d_pub.scale = 1.75;
        d_pub.x = -3840;
        let mut resumed = vec![d_stage.clone(), d_pub.clone(), d_pnp.clone(), d_op.clone()];
        deduplicate_topology(&mut resumed);
        let (_, desired_resumed) =
            step_outputs_for_topology(&prefs, &mut active, &placed, &resumed, Some(&d_op));
        assert_eq!(
            desired_resumed.get(&format!("projector-{pub_slot}")),
            Some(&(
                &d_pub,
                OutputState {
                    enabled: true,
                    hidden: false,
                    black: true
                }
            ))
        );
        assert!(!desired_resumed.contains_key(&format!("projector-{pnp_slot}")));

        // 4) Identical / duplicated monitors with same EDID: deduplicate_topology strips both IDs, suppressing output.
        let mut dup = vec![d_op.clone(), d_pub.clone(), d_pub.clone()];
        deduplicate_topology(&mut dup);
        assert!(dup[1].id.is_none() && dup[1].duplicated);
        assert!(dup[2].id.is_none() && dup[2].duplicated);
        let (_, desired_dup) =
            step_outputs_for_topology(&prefs, &mut active, &placed, &dup, Some(&d_op));
        assert!(!desired_dup.contains_key(&format!("projector-{pub_slot}")));

        // 5) Primary display change puts operator onto d_pub: output is suppressed, never moved elsewhere.
        let (_, desired_op_moved) =
            step_outputs_for_topology(&prefs, &mut active, &placed, &resumed, Some(&d_pub));
        assert!(!desired_op_moved.contains_key(&format!("projector-{pub_slot}")));

        // 6) Public profile sanitization strips chords, notes, and song even when assigned "director".
        let mut public_profile = prefs.profiles["director"].clone();
        sanitize_public_profile(&mut public_profile);
        assert!(!public_profile
            .fields
            .iter()
            .any(|f| f == "chords" || f == "notes" || f == "song"));

        // 7) Auto-arming public outputs never touches Stage or closed/unrecoverable monitors.
        let mut arm_state = BTreeMap::new();
        monitors_unplugged.push(d_pub.clone());
        monitors_unplugged.push(d_pnp.clone());
        arm_public_outputs(&prefs, &mut arm_state, &monitors_unplugged, Some(&d_op));
        assert_eq!(
            arm_state.keys().copied().collect::<Vec<_>>(),
            vec![pub_slot]
        );
    }
}
