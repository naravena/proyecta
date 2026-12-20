use std::{
    collections::HashMap,
    sync::{Arc, Condvar, Mutex, OnceLock},
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};

use tauri::{ipc::Response, AppHandle};

use super::displays;

const PACKET_MAGIC: &[u8; 4] = b"PCAP";
const PACKET_VERSION: u8 = 1;
const PACKET_HEADER_LEN: usize = 36;
const BACKEND_DXGI: u8 = 1;
const BACKEND_GDI: u8 = 2;
const FLAG_HAS_FRAME: u8 = 1;
const WORKER_IDLE_TIMEOUT: Duration = Duration::from_secs(3);
const POLL_WAIT_TIMEOUT: Duration = Duration::from_millis(35);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct CaptureConfig {
    pub limit: u32,
    pub quality: u8,
    pub target_fps: u32,
}

impl CaptureConfig {
    fn normalized(resolution: u32, quality: Option<u8>, fps: Option<u32>) -> Self {
        Self {
            limit: resolution.clamp(120, 1280),
            quality: quality.unwrap_or(78).clamp(30, 95),
            target_fps: fps.unwrap_or(60).clamp(1, 240),
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct MonitorTarget {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    refresh_hz: Option<u32>,
}

struct WorkerShared {
    state: Mutex<WorkerState>,
    frame_cv: Condvar,
    wake_cv: Condvar,
}

struct WorkerState {
    target: MonitorTarget,
    device_name: String,
    config: CaptureConfig,
    seq: u64,
    packet: Vec<u8>,
    last_poll_at: Instant,
    stop: bool,
    last_error: Option<String>,
}

struct WorkerHandle {
    shared: Arc<WorkerShared>,
    join: Mutex<Option<JoinHandle<()>>>,
}

impl WorkerHandle {
    fn request_stop(&self) {
        if let Ok(mut state) = self.shared.state.lock() {
            state.stop = true;
            self.shared.wake_cv.notify_all();
            self.shared.frame_cv.notify_all();
        }
    }

    fn join(&self) {
        if let Ok(mut guard) = self.join.lock() {
            if let Some(handle) = guard.take() {
                let _ = handle.join();
            }
        }
    }
}

type WorkerMap = Mutex<HashMap<(i32, i32), Arc<WorkerHandle>>>;

static WORKERS: OnceLock<WorkerMap> = OnceLock::new();

fn registry() -> &'static WorkerMap {
    WORKERS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn reduced_size(width: u32, height: u32, limit: u32) -> (u32, u32) {
    let largest = width.max(height).max(1);
    let scale = limit.min(largest);
    let resize =
        |value: u32| ((u64::from(value) * u64::from(scale) / u64::from(largest)) as u32).max(1);
    (resize(width), resize(height))
}

#[allow(dead_code)]
pub(super) fn recommended_fps(
    monitor_count: usize,
    refresh_hz: Option<u32>,
    exclusive: bool,
) -> u32 {
    let cap = refresh_hz.unwrap_or(60).clamp(24, 240);
    let active = if exclusive { 1 } else { monitor_count.max(1) };
    let target = match active {
        1 | 2 => cap.min(60),
        3..=4 => cap.min(30),
        _ => cap.min(15),
    };
    target.max(1)
}

#[allow(clippy::too_many_arguments)]
fn encode_packet(
    backend: u8,
    has_frame: bool,
    quality: u8,
    seq: u64,
    width: u32,
    height: u32,
    capture_us: u32,
    scale_us: u32,
    encode_us: u32,
    jpeg: &[u8],
) -> Vec<u8> {
    let mut out = Vec::with_capacity(PACKET_HEADER_LEN + jpeg.len());
    out.extend_from_slice(PACKET_MAGIC);
    out.push(PACKET_VERSION);
    out.push(backend);
    out.push(if has_frame { FLAG_HAS_FRAME } else { 0 });
    out.push(quality);
    out.extend_from_slice(&seq.to_le_bytes());
    out.extend_from_slice(&width.to_le_bytes());
    out.extend_from_slice(&height.to_le_bytes());
    out.extend_from_slice(&capture_us.to_le_bytes());
    out.extend_from_slice(&scale_us.to_le_bytes());
    out.extend_from_slice(&encode_us.to_le_bytes());
    if has_frame {
        out.extend_from_slice(jpeg);
    }
    out
}

#[tauri::command]
pub(super) async fn capture_display(
    window: tauri::WebviewWindow,
    x: i32,
    y: i32,
    resolution: u32,
    quality: Option<u8>,
    fps: Option<u32>,
    last_seq: Option<u64>,
) -> Result<Response, String> {
    if !matches!(window.label(), "main" | "radar") {
        return Err("Captura exclusiva del operador".into());
    }
    let app = tauri::Manager::app_handle(&window).clone();
    let config = CaptureConfig::normalized(resolution, quality, fps);
    tauri::async_runtime::spawn_blocking(move || {
        capture_frame_sync(&app, x, y, config, last_seq.unwrap_or(0)).map(Response::new)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn stop_workers(x: Option<i32>, y: Option<i32>) {
    let handles: Vec<Arc<WorkerHandle>> = {
        let Ok(mut map) = registry().lock() else {
            return;
        };
        match (x, y) {
            (Some(mx), Some(my)) => map.remove(&(mx, my)).into_iter().collect(),
            _ => map.drain().map(|(_, handle)| handle).collect(),
        }
    };
    for handle in &handles {
        handle.request_stop();
    }
    for handle in &handles {
        handle.join();
    }
}

#[tauri::command]
pub(super) fn capture_stop(window: tauri::WebviewWindow, x: Option<i32>, y: Option<i32>) {
    if !matches!(window.label(), "main" | "radar") {
        return;
    }
    stop_workers(x, y);
}

pub(super) fn shutdown() {
    stop_workers(None, None);
}

pub(super) fn active_worker_count() -> usize {
    registry().lock().map_or(0, |map| map.len())
}

#[cfg(not(windows))]
fn capture_frame_sync(
    _: &AppHandle,
    _: i32,
    _: i32,
    _: CaptureConfig,
    _: u64,
) -> Result<Vec<u8>, String> {
    Err("Captura disponible en Windows".into())
}

#[cfg(windows)]
fn resolve_target(app: &AppHandle, x: i32, y: i32) -> Result<(MonitorTarget, String), String> {
    let monitors = displays::topology(app)?;
    let display = monitors
        .iter()
        .find(|display| display.x == x && display.y == y)
        .ok_or("Pantalla desconectada")?;
    let cx = display.x.saturating_add((display.width / 2) as i32);
    let cy = display.y.saturating_add((display.height / 2) as i32);
    let device_name = super::display_identity::source_at(cx, cy).unwrap_or_default();
    Ok((
        MonitorTarget {
            x: display.x,
            y: display.y,
            width: display.width,
            height: display.height,
            refresh_hz: display.refresh_hz.map(|hz| hz.round() as u32),
        },
        device_name,
    ))
}

#[cfg(windows)]
fn get_or_spawn_worker(
    app: &AppHandle,
    x: i32,
    y: i32,
    config: CaptureConfig,
) -> Result<Arc<WorkerHandle>, String> {
    if let Ok(map) = registry().lock() {
        if let Some(existing) = map.get(&(x, y)) {
            if let Ok(mut state) = existing.shared.state.lock() {
                if !state.stop {
                    state.config = config;
                    state.last_poll_at = Instant::now();
                    existing.shared.wake_cv.notify_one();
                    return Ok(Arc::clone(existing));
                }
            }
        }
    }

    let (target, device_name) = resolve_target(app, x, y)?;
    let shared = Arc::new(WorkerShared {
        state: Mutex::new(WorkerState {
            target,
            device_name,
            config,
            seq: 0,
            packet: Vec::new(),
            last_poll_at: Instant::now(),
            stop: false,
            last_error: None,
        }),
        frame_cv: Condvar::new(),
        wake_cv: Condvar::new(),
    });
    let worker_shared = Arc::clone(&shared);
    let key = (x, y);
    let handle = Arc::new(WorkerHandle {
        shared: Arc::clone(&shared),
        join: Mutex::new(None),
    });
    let worker_ref = Arc::downgrade(&handle);

    let thread_handle = thread::Builder::new()
        .name(format!("proyecta-cap-{x}-{y}"))
        .spawn(move || {
            windows_backend::run_worker(key, worker_shared);
            if let Some(strong) = worker_ref.upgrade() {
                if let Ok(mut map) = registry().lock() {
                    if let Some(current) = map.get(&key) {
                        if Arc::ptr_eq(current, &strong) {
                            map.remove(&key);
                        }
                    }
                }
            }
        })
        .map_err(|error| format!("No se pudo iniciar la captura: {error}"))?;

    if let Ok(mut guard) = handle.join.lock() {
        *guard = Some(thread_handle);
    }

    let replaced = {
        let Ok(mut map) = registry().lock() else {
            handle.request_stop();
            return Err("Registro de captura bloqueado".into());
        };
        map.insert(key, Arc::clone(&handle))
    };
    if let Some(old) = replaced {
        old.request_stop();
    }
    Ok(handle)
}

#[cfg(windows)]
fn capture_frame_sync(
    app: &AppHandle,
    x: i32,
    y: i32,
    config: CaptureConfig,
    last_seq: u64,
) -> Result<Vec<u8>, String> {
    let worker = get_or_spawn_worker(app, x, y, config)?;
    let mut state = worker
        .shared
        .state
        .lock()
        .map_err(|_| "Estado de captura bloqueado".to_owned())?;
    state.config = config;
    state.last_poll_at = Instant::now();
    worker.shared.wake_cv.notify_one();

    if state.seq == last_seq && !state.stop && state.last_error.is_none() {
        let wait = Duration::from_millis((1000 / config.target_fps.max(1)).clamp(8, 35) as u64)
            .min(POLL_WAIT_TIMEOUT);
        let (next_state, _) = worker
            .shared
            .frame_cv
            .wait_timeout_while(state, wait, |s| {
                s.seq == last_seq && !s.stop && s.last_error.is_none()
            })
            .map_err(|_| "Estado de captura bloqueado".to_owned())?;
        state = next_state;
    }

    if let Some(ref error) = state.last_error {
        return Err(error.clone());
    }
    if state.seq > last_seq && !state.packet.is_empty() {
        return Ok(state.packet.clone());
    }
    if state.seq > 0 {
        let (w, h) = reduced_size(state.target.width, state.target.height, config.limit);
        return Ok(encode_packet(
            BACKEND_DXGI,
            false,
            config.quality,
            state.seq,
            w,
            h,
            0,
            0,
            0,
            &[],
        ));
    }
    if state.stop {
        return Err("Captura detenida".into());
    }
    Ok(encode_packet(
        BACKEND_DXGI,
        false,
        config.quality,
        0,
        0,
        0,
        0,
        0,
        0,
        &[],
    ))
}

#[cfg(windows)]
mod windows_backend {
    use std::ffi::c_void;
    use std::ptr::null_mut;
    use std::sync::Arc;
    use std::time::{Duration, Instant};

    use windows::core::{Interface, BOOL, BSTR};
    use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_UNKNOWN;
    use windows::Win32::Graphics::Direct3D11::{
        D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D, ID3D11VideoContext,
        ID3D11VideoDevice, ID3D11VideoProcessor, ID3D11VideoProcessorEnumerator,
        ID3D11VideoProcessorInputView, ID3D11VideoProcessorOutputView, D3D11_BIND_RENDER_TARGET,
        D3D11_CPU_ACCESS_READ, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_MAPPED_SUBRESOURCE,
        D3D11_MAP_READ, D3D11_SDK_VERSION, D3D11_TEX2D_VPIV, D3D11_TEXTURE2D_DESC,
        D3D11_USAGE_DEFAULT, D3D11_USAGE_STAGING, D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE,
        D3D11_VIDEO_PROCESSOR_CONTENT_DESC, D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC,
        D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC_0, D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC,
        D3D11_VIDEO_PROCESSOR_STREAM, D3D11_VIDEO_USAGE_PLAYBACK_NORMAL,
        D3D11_VPIV_DIMENSION_TEXTURE2D, D3D11_VPOV_DIMENSION_TEXTURE2D,
    };
    use windows::Win32::Graphics::Dxgi::Common::{
        DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_RATIONAL, DXGI_SAMPLE_DESC,
    };
    use windows::Win32::Graphics::Dxgi::{
        CreateDXGIFactory1, IDXGIFactory1, IDXGIOutput1, IDXGIOutputDuplication,
        DXGI_ERROR_ACCESS_LOST, DXGI_ERROR_WAIT_TIMEOUT, DXGI_OUTDUPL_FRAME_INFO,
    };
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, ReleaseDC,
        SelectObject, SetStretchBltMode, StretchBlt, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
        COLORONCOLOR, DIB_RGB_COLORS, HBITMAP, HDC, SRCCOPY,
    };
    use windows::Win32::Graphics::Imaging::{
        CLSID_WICImagingFactory, GUID_ContainerFormatJpeg, GUID_WICPixelFormat32bppBGRA,
        IWICImagingFactory, WICBitmapEncoderNoCache, WICConvertBitmapSource,
    };
    use windows::Win32::System::Com::StructuredStorage::{
        CreateStreamOnHGlobal, IPropertyBag2, PROPBAG2,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
        COINIT_MULTITHREADED, STATFLAG_NONAME, STREAM_SEEK_SET,
    };
    use windows::Win32::System::Threading::{
        GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL,
    };
    use windows::Win32::System::Variant::{VARIANT, VT_R4};

    use super::{
        encode_packet, reduced_size, MonitorTarget, WorkerShared, BACKEND_DXGI, BACKEND_GDI,
        WORKER_IDLE_TIMEOUT,
    };

    const UNAVAILABLE: &str = "Captura no disponible o protegida";

    struct ComScope;
    impl ComScope {
        fn init() -> Self {
            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            }
            Self
        }
    }
    impl Drop for ComScope {
        fn drop(&mut self) {
            unsafe {
                CoUninitialize();
            }
        }
    }

    struct WicEncoder {
        factory: IWICImagingFactory,
    }

    impl WicEncoder {
        fn new() -> Result<Self, String> {
            unsafe {
                let factory: IWICImagingFactory =
                    CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)
                        .map_err(|_| UNAVAILABLE.to_owned())?;
                Ok(Self { factory })
            }
        }

        fn encode_bgra_jpeg(
            &self,
            width: u32,
            height: u32,
            pitch: u32,
            bgra: &[u8],
            quality: u8,
            out: &mut Vec<u8>,
        ) -> Result<(), String> {
            unsafe {
                let stream =
                    CreateStreamOnHGlobal(Default::default(), true).map_err(|_| UNAVAILABLE)?;
                let encoder = self
                    .factory
                    .CreateEncoder(&GUID_ContainerFormatJpeg, null_mut())
                    .map_err(|_| UNAVAILABLE)?;
                encoder
                    .Initialize(&stream, WICBitmapEncoderNoCache)
                    .map_err(|_| UNAVAILABLE)?;
                let mut frame = None;
                let mut bag: Option<IPropertyBag2> = None;
                encoder
                    .CreateNewFrame(&mut frame, &mut bag)
                    .map_err(|_| UNAVAILABLE)?;
                let frame = frame.ok_or(UNAVAILABLE)?;
                if let Some(ref bag) = bag {
                    let name = BSTR::from("ImageQuality");
                    let prop = PROPBAG2 {
                        dwType: 1,
                        vt: VT_R4,
                        pstrName: windows::core::PWSTR(name.as_ptr() as *mut _),
                        ..Default::default()
                    };
                    let mut var = VARIANT::default();
                    (*var.Anonymous.Anonymous).vt = VT_R4;
                    (*var.Anonymous.Anonymous).Anonymous.fltVal = f32::from(quality) / 100.0;
                    let _ = bag.Write(1, &prop, &var);
                    drop(name);
                    frame.Initialize(bag).map_err(|_| UNAVAILABLE)?;
                } else {
                    frame.Initialize(None).map_err(|_| UNAVAILABLE)?;
                }
                frame.SetSize(width, height).map_err(|_| UNAVAILABLE)?;
                let mut fmt = GUID_WICPixelFormat32bppBGRA;
                frame.SetPixelFormat(&mut fmt).map_err(|_| UNAVAILABLE)?;
                // SetPixelFormat negotiates the JPEG format; it does not convert BGRA.
                let source = self
                    .factory
                    .CreateBitmapFromMemory(
                        width,
                        height,
                        &GUID_WICPixelFormat32bppBGRA,
                        pitch,
                        bgra,
                    )
                    .map_err(|_| UNAVAILABLE)?;
                let converted = WICConvertBitmapSource(&fmt, &source).map_err(|_| UNAVAILABLE)?;
                frame
                    .WriteSource(&converted, std::ptr::null())
                    .map_err(|_| UNAVAILABLE)?;
                frame.Commit().map_err(|_| UNAVAILABLE)?;
                encoder.Commit().map_err(|_| UNAVAILABLE)?;

                let mut stat = Default::default();
                stream
                    .Stat(&mut stat, STATFLAG_NONAME)
                    .map_err(|_| UNAVAILABLE)?;
                let len = stat.cbSize as usize;
                out.resize(len, 0);
                let mut pos = 0u64;
                stream
                    .Seek(0, STREAM_SEEK_SET, Some(&mut pos))
                    .map_err(|_| UNAVAILABLE)?;
                let mut read = 0u32;
                let _ = stream.Read(
                    out.as_mut_ptr().cast::<c_void>(),
                    len as u32,
                    Some(&mut read),
                );
                out.truncate(read as usize);
                Ok(())
            }
        }
    }

    struct DxgiSession {
        device: ID3D11Device,
        ctx: ID3D11DeviceContext,
        dupl: IDXGIOutputDuplication,
        vdev: ID3D11VideoDevice,
        vctx: ID3D11VideoContext,
        v_enum: ID3D11VideoProcessorEnumerator,
        v_proc: ID3D11VideoProcessor,
        scaled_tex: ID3D11Texture2D,
        out_view: ID3D11VideoProcessorOutputView,
        staging_tex: ID3D11Texture2D,
        src_w: u32,
        src_h: u32,
        dst_w: u32,
        dst_h: u32,
        raw_buf: Vec<u8>,
    }

    impl DxgiSession {
        fn open(
            device_name: &str,
            target: MonitorTarget,
            dst_w: u32,
            dst_h: u32,
        ) -> Result<Self, String> {
            unsafe {
                let factory: IDXGIFactory1 =
                    CreateDXGIFactory1().map_err(|_| UNAVAILABLE.to_owned())?;
                let mut ai = 0;
                while let Ok(adapter) = factory.EnumAdapters1(ai) {
                    ai += 1;
                    let mut oi = 0;
                    while let Ok(output) = adapter.EnumOutputs(oi) {
                        oi += 1;
                        let Ok(desc) = output.GetDesc() else {
                            continue;
                        };
                        let end = desc
                            .DeviceName
                            .iter()
                            .position(|c| *c == 0)
                            .unwrap_or(desc.DeviceName.len());
                        let name = String::from_utf16_lossy(&desc.DeviceName[..end]);
                        let r = desc.DesktopCoordinates;
                        let matched = (!device_name.is_empty() && name == device_name)
                            || (r.left == target.x
                                && r.top == target.y
                                && (r.right - r.left) as u32 == target.width
                                && (r.bottom - r.top) as u32 == target.height);
                        if !matched {
                            continue;
                        }
                        let mut device: Option<ID3D11Device> = None;
                        let mut ctx: Option<ID3D11DeviceContext> = None;
                        D3D11CreateDevice(
                            &adapter,
                            D3D_DRIVER_TYPE_UNKNOWN,
                            Default::default(),
                            D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                            None,
                            D3D11_SDK_VERSION,
                            Some(&mut device),
                            None,
                            Some(&mut ctx),
                        )
                        .map_err(|_| UNAVAILABLE.to_owned())?;
                        let device = device.ok_or(UNAVAILABLE)?;
                        let ctx = ctx.ok_or(UNAVAILABLE)?;
                        let output1: IDXGIOutput1 = output.cast().map_err(|_| UNAVAILABLE)?;
                        let dupl = output1
                            .DuplicateOutput(&device)
                            .map_err(|_| UNAVAILABLE.to_owned())?;
                        let vdev: ID3D11VideoDevice = device.cast().map_err(|_| UNAVAILABLE)?;
                        let vctx: ID3D11VideoContext = ctx.cast().map_err(|_| UNAVAILABLE)?;
                        let src_w = ((r.right - r.left) as u32).max(1);
                        let src_h = ((r.bottom - r.top) as u32).max(1);
                        let hz = target.refresh_hz.unwrap_or(60).max(1);
                        let (v_enum, v_proc, scaled_tex, out_view, staging_tex) =
                            Self::create_scaler(&device, &vdev, src_w, src_h, dst_w, dst_h, hz)?;
                        return Ok(Self {
                            device,
                            ctx,
                            dupl,
                            vdev,
                            vctx,
                            v_enum,
                            v_proc,
                            scaled_tex,
                            out_view,
                            staging_tex,
                            src_w,
                            src_h,
                            dst_w,
                            dst_h,
                            raw_buf: vec![0u8; (dst_w * dst_h * 4) as usize],
                        });
                    }
                }
            }
            Err(UNAVAILABLE.into())
        }

        fn create_scaler(
            device: &ID3D11Device,
            vdev: &ID3D11VideoDevice,
            src_w: u32,
            src_h: u32,
            dst_w: u32,
            dst_h: u32,
            hz: u32,
        ) -> Result<
            (
                ID3D11VideoProcessorEnumerator,
                ID3D11VideoProcessor,
                ID3D11Texture2D,
                ID3D11VideoProcessorOutputView,
                ID3D11Texture2D,
            ),
            String,
        > {
            unsafe {
                let content_desc = D3D11_VIDEO_PROCESSOR_CONTENT_DESC {
                    InputFrameFormat: D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE,
                    InputFrameRate: DXGI_RATIONAL {
                        Numerator: hz,
                        Denominator: 1,
                    },
                    InputWidth: src_w,
                    InputHeight: src_h,
                    OutputFrameRate: DXGI_RATIONAL {
                        Numerator: hz,
                        Denominator: 1,
                    },
                    OutputWidth: dst_w,
                    OutputHeight: dst_h,
                    Usage: D3D11_VIDEO_USAGE_PLAYBACK_NORMAL,
                };
                let v_enum = vdev
                    .CreateVideoProcessorEnumerator(&content_desc)
                    .map_err(|_| UNAVAILABLE)?;
                let v_proc = vdev
                    .CreateVideoProcessor(&v_enum, 0)
                    .map_err(|_| UNAVAILABLE)?;
                let scaled_desc = D3D11_TEXTURE2D_DESC {
                    Width: dst_w,
                    Height: dst_h,
                    MipLevels: 1,
                    ArraySize: 1,
                    Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                    SampleDesc: DXGI_SAMPLE_DESC {
                        Count: 1,
                        Quality: 0,
                    },
                    Usage: D3D11_USAGE_DEFAULT,
                    BindFlags: D3D11_BIND_RENDER_TARGET.0 as u32,
                    CPUAccessFlags: 0,
                    MiscFlags: 0,
                };
                let mut scaled_tex = None;
                device
                    .CreateTexture2D(&scaled_desc, None, Some(&mut scaled_tex))
                    .map_err(|_| UNAVAILABLE)?;
                let scaled_tex = scaled_tex.ok_or(UNAVAILABLE)?;
                let mut out_view_desc = D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC {
                    ViewDimension: D3D11_VPOV_DIMENSION_TEXTURE2D,
                    ..Default::default()
                };
                out_view_desc.Anonymous.Texture2D.MipSlice = 0;
                let mut out_view = None;
                vdev.CreateVideoProcessorOutputView(
                    &scaled_tex,
                    &v_enum,
                    &out_view_desc,
                    Some(&mut out_view),
                )
                .map_err(|_| UNAVAILABLE)?;
                let out_view = out_view.ok_or(UNAVAILABLE)?;
                let staging_desc = D3D11_TEXTURE2D_DESC {
                    Usage: D3D11_USAGE_STAGING,
                    BindFlags: 0,
                    CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
                    ..scaled_desc
                };
                let mut staging_tex = None;
                device
                    .CreateTexture2D(&staging_desc, None, Some(&mut staging_tex))
                    .map_err(|_| UNAVAILABLE)?;
                Ok((
                    v_enum,
                    v_proc,
                    scaled_tex,
                    out_view,
                    staging_tex.ok_or(UNAVAILABLE)?,
                ))
            }
        }

        fn ensure_size(&mut self, dst_w: u32, dst_h: u32, hz: u32) -> Result<(), String> {
            if self.dst_w == dst_w && self.dst_h == dst_h {
                return Ok(());
            }
            let (v_enum, v_proc, scaled_tex, out_view, staging_tex) = Self::create_scaler(
                &self.device,
                &self.vdev,
                self.src_w,
                self.src_h,
                dst_w,
                dst_h,
                hz,
            )?;
            self.v_enum = v_enum;
            self.v_proc = v_proc;
            self.scaled_tex = scaled_tex;
            self.out_view = out_view;
            self.staging_tex = staging_tex;
            self.dst_w = dst_w;
            self.dst_h = dst_h;
            self.raw_buf.resize((dst_w * dst_h * 4) as usize, 0);
            Ok(())
        }

        /// Returns `Ok(Some((capture_us, scale_us)))` on new desktop frame,
        /// `Ok(None)` when unchanged (`DXGI_ERROR_WAIT_TIMEOUT` or cursor-only),
        /// or `Err(access_lost)` when session must be reopened.
        fn grab(&mut self, timeout_ms: u32) -> Result<Option<(u32, u32)>, bool> {
            let t0 = Instant::now();
            let mut info = DXGI_OUTDUPL_FRAME_INFO::default();
            let mut resource = None;
            let res = unsafe {
                self.dupl
                    .AcquireNextFrame(timeout_ms, &mut info, &mut resource)
            };
            let capture_us = t0.elapsed().as_micros().min(u32::MAX as u128) as u32;
            match res {
                Ok(()) => {
                    struct ReleaseGuard<'a>(&'a IDXGIOutputDuplication);
                    impl Drop for ReleaseGuard<'_> {
                        fn drop(&mut self) {
                            unsafe {
                                let _ = self.0.ReleaseFrame();
                            }
                        }
                    }
                    let _guard = ReleaseGuard(&self.dupl);
                    if info.AccumulatedFrames == 0 && info.LastPresentTime == 0 {
                        return Ok(None);
                    }
                    let Some(resource) = resource else {
                        return Ok(None);
                    };
                    let Ok(tex) = resource.cast::<ID3D11Texture2D>() else {
                        return Err(false);
                    };
                    let t1 = Instant::now();
                    unsafe {
                        let in_desc = D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC {
                            FourCC: 0,
                            ViewDimension: D3D11_VPIV_DIMENSION_TEXTURE2D,
                            Anonymous: D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC_0 {
                                Texture2D: D3D11_TEX2D_VPIV {
                                    MipSlice: 0,
                                    ArraySlice: 0,
                                },
                            },
                        };
                        let mut in_view: Option<ID3D11VideoProcessorInputView> = None;
                        if self
                            .vdev
                            .CreateVideoProcessorInputView(
                                &tex,
                                &self.v_enum,
                                &in_desc,
                                Some(&mut in_view),
                            )
                            .is_err()
                        {
                            return Err(false);
                        }
                        let mut stream = [D3D11_VIDEO_PROCESSOR_STREAM {
                            Enable: BOOL(1),
                            pInputSurface: std::mem::ManuallyDrop::new(in_view),
                            ..Default::default()
                        }];
                        let blt_res =
                            self.vctx
                                .VideoProcessorBlt(&self.v_proc, &self.out_view, 0, &stream);
                        std::mem::ManuallyDrop::drop(&mut stream[0].pInputSurface);
                        if blt_res.is_err() {
                            return Err(false);
                        }
                        self.ctx.CopyResource(&self.staging_tex, &self.scaled_tex);

                        let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
                        if self
                            .ctx
                            .Map(&self.staging_tex, 0, D3D11_MAP_READ, 0, Some(&mut mapped))
                            .is_err()
                        {
                            return Err(false);
                        }
                        let pitch = mapped.RowPitch as usize;
                        let row_bytes = (self.dst_w * 4) as usize;
                        let base = mapped.pData.cast::<u8>();
                        for row in 0..self.dst_h as usize {
                            std::ptr::copy_nonoverlapping(
                                base.add(row * pitch),
                                self.raw_buf.as_mut_ptr().add(row * row_bytes),
                                row_bytes,
                            );
                        }
                        self.ctx.Unmap(&self.staging_tex, 0);
                    }
                    let scale_us = t1.elapsed().as_micros().min(u32::MAX as u128) as u32;
                    Ok(Some((capture_us, scale_us)))
                }
                Err(error) if error.code() == DXGI_ERROR_WAIT_TIMEOUT => Ok(None),
                Err(error) if error.code() == DXGI_ERROR_ACCESS_LOST => Err(true),
                Err(_) => Err(false),
            }
        }
    }

    struct GdiSession {
        source_dc: HDC,
        mem_dc: HDC,
        bitmap: HBITMAP,
        bits: *const u8,
        dst_w: u32,
        dst_h: u32,
        target: MonitorTarget,
        raw_buf: Vec<u8>,
    }

    impl Drop for GdiSession {
        fn drop(&mut self) {
            unsafe {
                if !self.bitmap.0.is_null() {
                    let _ = DeleteObject(self.bitmap.into());
                }
                if !self.mem_dc.0.is_null() {
                    let _ = DeleteDC(self.mem_dc);
                }
                if !self.source_dc.0.is_null() {
                    ReleaseDC(None, self.source_dc);
                }
            }
        }
    }

    impl GdiSession {
        fn open(target: MonitorTarget, dst_w: u32, dst_h: u32) -> Result<Self, String> {
            unsafe {
                let source_dc = GetDC(None);
                if source_dc.0.is_null() {
                    return Err(UNAVAILABLE.into());
                }
                let mem_dc = CreateCompatibleDC(Some(source_dc));
                if mem_dc.0.is_null() {
                    ReleaseDC(None, source_dc);
                    return Err(UNAVAILABLE.into());
                }
                let mut session = Self {
                    source_dc,
                    mem_dc,
                    bitmap: HBITMAP::default(),
                    bits: null_mut(),
                    dst_w: 0,
                    dst_h: 0,
                    target,
                    raw_buf: Vec::new(),
                };
                session.ensure_size(dst_w, dst_h)?;
                Ok(session)
            }
        }

        fn ensure_size(&mut self, dst_w: u32, dst_h: u32) -> Result<(), String> {
            if self.dst_w == dst_w && self.dst_h == dst_h && !self.bitmap.0.is_null() {
                return Ok(());
            }
            let pixel_bytes = dst_w * dst_h * 4;
            let info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: dst_w as i32,
                    biHeight: -(dst_h as i32),
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    biSizeImage: pixel_bytes,
                    ..Default::default()
                },
                ..Default::default()
            };
            unsafe {
                let old = self.bitmap;
                let mut bits = null_mut();
                let Ok(bitmap) =
                    CreateDIBSection(Some(self.mem_dc), &info, DIB_RGB_COLORS, &mut bits, None, 0)
                else {
                    return Err(UNAVAILABLE.into());
                };
                if bitmap.0.is_null() || bits.is_null() {
                    return Err(UNAVAILABLE.into());
                }
                if SelectObject(self.mem_dc, bitmap.into()).0.is_null() {
                    let _ = DeleteObject(bitmap.into());
                    return Err(UNAVAILABLE.into());
                }
                if !old.0.is_null() {
                    let _ = DeleteObject(old.into());
                }
                let _ = SetStretchBltMode(self.mem_dc, COLORONCOLOR);
                self.bitmap = bitmap;
                self.bits = bits.cast::<u8>();
                self.dst_w = dst_w;
                self.dst_h = dst_h;
                self.raw_buf.resize(pixel_bytes as usize, 0);
            }
            Ok(())
        }

        fn grab(&mut self) -> Result<(u32, u32), String> {
            let t0 = Instant::now();
            unsafe {
                if !StretchBlt(
                    self.mem_dc,
                    0,
                    0,
                    self.dst_w as i32,
                    self.dst_h as i32,
                    Some(self.source_dc),
                    self.target.x,
                    self.target.y,
                    self.target.width as i32,
                    self.target.height as i32,
                    SRCCOPY,
                )
                .as_bool()
                {
                    return Err(UNAVAILABLE.into());
                }
                let capture_us = t0.elapsed().as_micros().min(u32::MAX as u128) as u32;
                let t1 = Instant::now();
                let len = (self.dst_w * self.dst_h * 4) as usize;
                std::ptr::copy_nonoverlapping(self.bits, self.raw_buf.as_mut_ptr(), len);
                let copy_us = t1.elapsed().as_micros().min(u32::MAX as u128) as u32;
                Ok((capture_us, copy_us))
            }
        }
    }

    pub(super) fn run_worker(_key: (i32, i32), shared: Arc<WorkerShared>) {
        let _com = ComScope::init();
        unsafe {
            let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
        }

        let Ok(wic) = WicEncoder::new() else {
            if let Ok(mut state) = shared.state.lock() {
                state.last_error = Some(UNAVAILABLE.into());
                shared.frame_cv.notify_all();
            }
            return;
        };

        let (initial_target, initial_device, mut config) = {
            let Ok(state) = shared.state.lock() else {
                return;
            };
            (state.target, state.device_name.clone(), state.config)
        };

        let (init_w, init_h) =
            reduced_size(initial_target.width, initial_target.height, config.limit);
        let mut dxgi = DxgiSession::open(&initial_device, initial_target, init_w, init_h).ok();
        let mut gdi = if dxgi.is_none() {
            GdiSession::open(initial_target, init_w, init_h).ok()
        } else {
            None
        };
        if dxgi.is_none() && gdi.is_none() {
            if let Ok(mut state) = shared.state.lock() {
                state.last_error = Some(UNAVAILABLE.into());
                shared.frame_cv.notify_all();
            }
            return;
        }

        let mut jpeg_buf = Vec::with_capacity(128 * 1024);
        let mut gdi_fallback_cooldown = Instant::now();
        let mut seq: u64 = 0;
        let mut last_limit: u32 = 0;
        let mut last_quality: u8 = 0;

        loop {
            let target = {
                let Ok(state) = shared.state.lock() else {
                    break;
                };
                if state.stop || state.last_poll_at.elapsed() > WORKER_IDLE_TIMEOUT {
                    break;
                }
                config = state.config;
                state.target
            };

            let settings_changed = config.limit != last_limit || config.quality != last_quality;
            let (dst_w, dst_h) = reduced_size(target.width, target.height, config.limit);
            let frame_interval =
                Duration::from_micros(1_000_000 / u64::from(config.target_fps.max(1)));
            let iter_start = Instant::now();

            if dxgi.is_none() && gdi_fallback_cooldown.elapsed() >= Duration::from_secs(2) {
                if let Ok(session) = DxgiSession::open(&initial_device, target, dst_w, dst_h) {
                    dxgi = Some(session);
                    gdi = None;
                } else {
                    gdi_fallback_cooldown = Instant::now();
                }
            }

            let mut captured = None;
            if let Some(ref mut session) = dxgi {
                if session
                    .ensure_size(dst_w, dst_h, target.refresh_hz.unwrap_or(60).max(1))
                    .is_ok()
                {
                    let wait_ms = if seq == 0 || settings_changed {
                        15
                    } else {
                        frame_interval.as_millis().clamp(1, 16) as u32
                    };
                    match session.grab(wait_ms) {
                        Ok(Some((cap_us, scale_us))) => {
                            let t_enc = Instant::now();
                            if wic
                                .encode_bgra_jpeg(
                                    dst_w,
                                    dst_h,
                                    dst_w * 4,
                                    &session.raw_buf,
                                    config.quality,
                                    &mut jpeg_buf,
                                )
                                .is_ok()
                            {
                                let enc_us =
                                    t_enc.elapsed().as_micros().min(u32::MAX as u128) as u32;
                                captured = Some((BACKEND_DXGI, cap_us, scale_us, enc_us));
                            }
                        }
                        Ok(None) => {
                            // Static screen on initial frame or quality/resolution change: deliver one immediate snapshot.
                            if seq == 0 || settings_changed {
                                if let Ok(mut initial_gdi) = GdiSession::open(target, dst_w, dst_h)
                                {
                                    if let Ok((cap_us, copy_us)) = initial_gdi.grab() {
                                        let t_enc = Instant::now();
                                        if wic
                                            .encode_bgra_jpeg(
                                                dst_w,
                                                dst_h,
                                                dst_w * 4,
                                                &initial_gdi.raw_buf,
                                                config.quality,
                                                &mut jpeg_buf,
                                            )
                                            .is_ok()
                                        {
                                            let enc_us =
                                                t_enc.elapsed().as_micros().min(u32::MAX as u128)
                                                    as u32;
                                            captured =
                                                Some((BACKEND_DXGI, cap_us, copy_us, enc_us));
                                        }
                                    }
                                }
                            }
                        }
                        Err(access_lost) => {
                            dxgi = None;
                            if !access_lost {
                                gdi_fallback_cooldown = Instant::now();
                            }
                        }
                    }
                } else {
                    dxgi = None;
                }
            }

            if dxgi.is_none() {
                if gdi.is_none() {
                    gdi = GdiSession::open(target, dst_w, dst_h).ok();
                }
                if let Some(ref mut session) = gdi {
                    if session.ensure_size(dst_w, dst_h).is_ok() {
                        if let Ok((cap_us, copy_us)) = session.grab() {
                            let t_enc = Instant::now();
                            if wic
                                .encode_bgra_jpeg(
                                    dst_w,
                                    dst_h,
                                    dst_w * 4,
                                    &session.raw_buf,
                                    config.quality,
                                    &mut jpeg_buf,
                                )
                                .is_ok()
                            {
                                let enc_us =
                                    t_enc.elapsed().as_micros().min(u32::MAX as u128) as u32;
                                captured = Some((BACKEND_GDI, cap_us, copy_us, enc_us));
                            }
                        } else {
                            gdi = None;
                        }
                    } else {
                        gdi = None;
                    }
                }
                if dxgi.is_none() && gdi.is_none() {
                    if let Ok(mut state) = shared.state.lock() {
                        state.last_error = Some(UNAVAILABLE.into());
                        state.stop = true;
                        shared.frame_cv.notify_all();
                    }
                    break;
                }
            }

            if let Some((backend, cap_us, scale_us, enc_us)) = captured {
                seq += 1;
                last_limit = config.limit;
                last_quality = config.quality;
                let packet = encode_packet(
                    backend,
                    true,
                    config.quality,
                    seq,
                    dst_w,
                    dst_h,
                    cap_us,
                    scale_us,
                    enc_us,
                    &jpeg_buf,
                );
                if let Ok(mut state) = shared.state.lock() {
                    state.seq = seq;
                    state.packet = packet;
                    state.last_error = None;
                    shared.frame_cv.notify_all();
                }
            }

            let elapsed = iter_start.elapsed();
            if elapsed < frame_interval {
                let remaining = frame_interval - elapsed;
                if let Ok(state) = shared.state.lock() {
                    if !state.stop {
                        let _ = shared.wake_cv.wait_timeout(state, remaining);
                    }
                }
            }
        }
    }
    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn jpeg_preserves_bgra_colors_and_padded_rows() {
            use windows::Win32::Graphics::Imaging::WICDecodeMetadataCacheOnLoad;
            let _com = ComScope::init();
            let encoder = WicEncoder::new().unwrap();
            let (width, height) = (65usize, 48usize);
            let pitch = width * 4 + 12;
            let mut pixels = vec![0xA5; pitch * height];
            for y in 0..height {
                for x in 0..width {
                    let color = match (x < 32, y < 24) {
                        (true, true) => [0, 0, 255, 255],
                        (false, true) => [0, 255, 0, 255],
                        (true, false) => [255, 0, 0, 255],
                        (false, false) => [255, 255, 255, 255],
                    };
                    pixels[y * pitch + x * 4..y * pitch + x * 4 + 4].copy_from_slice(&color);
                }
            }
            let mut jpeg = Vec::new();
            encoder
                .encode_bgra_jpeg(
                    width as u32,
                    height as u32,
                    pitch as u32,
                    &pixels,
                    95,
                    &mut jpeg,
                )
                .unwrap();
            unsafe {
                let stream = encoder.factory.CreateStream().unwrap();
                stream.InitializeFromMemory(&jpeg).unwrap();
                let decoder = encoder
                    .factory
                    .CreateDecoderFromStream(
                        &stream,
                        std::ptr::null(),
                        WICDecodeMetadataCacheOnLoad,
                    )
                    .unwrap();
                let frame = decoder.GetFrame(0).unwrap();
                let (mut w, mut h) = (0, 0);
                frame.GetSize(&mut w, &mut h).unwrap();
                assert_eq!((w, h), (width as u32, height as u32));
                let source = WICConvertBitmapSource(&GUID_WICPixelFormat32bppBGRA, &frame).unwrap();
                let mut decoded = vec![0; width * height * 4];
                source
                    .CopyPixels(std::ptr::null(), (width * 4) as u32, &mut decoded)
                    .unwrap();
                for y in [8, 16, 32, 40] {
                    for x in [8, 24, 40, 56] {
                        for channel in 0..3 {
                            let actual = decoded[(y * width + x) * 4 + channel];
                            let expected = pixels[y * pitch + x * 4 + channel];
                            assert!(
                                actual.abs_diff(expected) <= 15,
                                "({x},{y}) channel {channel}: {actual} != {expected}"
                            );
                        }
                    }
                }
            }
        }

        #[test]
        fn jpeg_encodes_scaled_synthetic_patterns_without_persisting_files() {
            use windows::Win32::Graphics::Imaging::WICDecodeMetadataCacheOnLoad;
            let _com = ComScope::init();
            let encoder = WicEncoder::new().unwrap();
            for (src_w, src_h, limit) in [(3840, 2160, 320), (1920, 1080, 161)] {
                let (w, h) = reduced_size(src_w, src_h, limit);
                let pitch = (w as usize) * 4 + 8;
                let mut bgra = vec![0u8; pitch * (h as usize)];
                for y in 0..h as usize {
                    for x in 0..w as usize {
                        let color = if x < w as usize / 2 {
                            [255, 0, 0, 255]
                        } else {
                            [0, 255, 0, 255]
                        };
                        bgra[y * pitch + x * 4..y * pitch + x * 4 + 4].copy_from_slice(&color);
                    }
                }
                let mut jpeg = Vec::new();
                encoder
                    .encode_bgra_jpeg(w, h, pitch as u32, &bgra, 85, &mut jpeg)
                    .unwrap();
                assert!(jpeg.starts_with(&[0xFF, 0xD8]));
                unsafe {
                    let stream = encoder.factory.CreateStream().unwrap();
                    stream.InitializeFromMemory(&jpeg).unwrap();
                    let decoder = encoder
                        .factory
                        .CreateDecoderFromStream(
                            &stream,
                            std::ptr::null(),
                            WICDecodeMetadataCacheOnLoad,
                        )
                        .unwrap();
                    let frame = decoder.GetFrame(0).unwrap();
                    let (mut out_w, mut out_h) = (0, 0);
                    frame.GetSize(&mut out_w, &mut out_h).unwrap();
                    assert_eq!((out_w, out_h), (w, h));
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn capture_limits_resolution_and_frees_worker_slot_on_stop() {
        assert_eq!(reduced_size(3840, 2160, 320), (320, 180));
        assert_eq!(reduced_size(1080, 1920, 320), (180, 320));
        assert_eq!(reduced_size(64, 32, 320), (64, 32));
        assert_eq!(recommended_fps(1, Some(144), false), 60);
        assert_eq!(recommended_fps(2, Some(60), false), 60);
        assert_eq!(recommended_fps(4, Some(60), false), 30);
        assert_eq!(recommended_fps(4, Some(60), true), 60);
        assert_eq!(recommended_fps(6, Some(60), false), 15);

        let pkt = encode_packet(
            BACKEND_DXGI,
            true,
            78,
            42,
            640,
            360,
            1200,
            900,
            3100,
            &[0xFF, 0xD8],
        );
        assert_eq!(&pkt[0..4], PACKET_MAGIC);
        assert_eq!(pkt[4], PACKET_VERSION);
        assert_eq!(pkt[5], BACKEND_DXGI);
        assert_eq!(pkt[6], FLAG_HAS_FRAME);
        assert_eq!(pkt[7], 78);
        assert_eq!(u64::from_le_bytes(pkt[8..16].try_into().unwrap()), 42);
        assert_eq!(u32::from_le_bytes(pkt[16..20].try_into().unwrap()), 640);
        assert_eq!(u32::from_le_bytes(pkt[20..24].try_into().unwrap()), 360);
        assert_eq!(&pkt[36..], &[0xFF, 0xD8]);

        // Verify stop_workers cancels an active synthetic worker, joins it, and clears the registry.
        let shared = Arc::new(WorkerShared {
            state: Mutex::new(WorkerState {
                target: MonitorTarget {
                    x: 100,
                    y: 200,
                    width: 640,
                    height: 480,
                    refresh_hz: Some(60),
                },
                device_name: String::new(),
                config: CaptureConfig::normalized(320, Some(78), Some(30)),
                seq: 0,
                packet: Vec::new(),
                last_poll_at: Instant::now(),
                stop: false,
                last_error: None,
            }),
            frame_cv: Condvar::new(),
            wake_cv: Condvar::new(),
        });
        let worker_shared = Arc::clone(&shared);
        let thread = thread::spawn(move || loop {
            let guard = worker_shared.state.lock().unwrap();
            if guard.stop {
                break;
            }
            let _ = worker_shared
                .wake_cv
                .wait_timeout(guard, Duration::from_millis(50));
        });
        let handle = Arc::new(WorkerHandle {
            shared: Arc::clone(&shared),
            join: Mutex::new(Some(thread)),
        });
        registry().lock().unwrap().insert((100, 200), handle);
        stop_workers(Some(100), Some(200));
        assert!(shared.state.lock().unwrap().stop);
        assert!(registry().lock().unwrap().is_empty());
    }
}
