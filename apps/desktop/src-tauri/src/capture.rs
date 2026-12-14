use std::sync::atomic::{AtomicBool, Ordering};

use tauri::ipc::Response;

static BUSY: AtomicBool = AtomicBool::new(false);

struct CaptureSlot;

impl CaptureSlot {
    fn acquire() -> Result<Self, String> {
        BUSY.compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed)
            .map(|_| Self)
            .map_err(|_| "Captura ocupada".into())
    }
}

impl Drop for CaptureSlot {
    fn drop(&mut self) {
        BUSY.store(false, Ordering::Release);
    }
}

#[tauri::command]
pub(super) async fn capture_display(x: i32, y: i32, resolution: u32) -> Result<Response, String> {
    let slot = CaptureSlot::acquire()?;
    tauri::async_runtime::spawn_blocking(move || {
        let _slot = slot;
        capture(x, y, resolution.clamp(120, 1280)).map(Response::new)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(any(windows, test))]
fn reduced_size(width: u32, height: u32, limit: u32) -> (u32, u32) {
    let largest = width.max(height).max(1);
    let scale = limit.min(largest);
    let resize =
        |value: u32| ((u64::from(value) * u64::from(scale) / u64::from(largest)) as u32).max(1);
    (resize(width), resize(height))
}

#[cfg(windows)]
fn capture(x: i32, y: i32, limit: u32) -> Result<Vec<u8>, String> {
    use std::{ptr::null_mut, slice};
    use windows_sys::Win32::Foundation::POINT;
    use windows_sys::Win32::Graphics::Gdi::{
        CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, GetMonitorInfoW,
        MonitorFromPoint, ReleaseDC, SelectObject, SetStretchBltMode, StretchBlt, BITMAPINFO,
        BITMAPINFOHEADER, BI_RGB, CAPTUREBLT, COLORONCOLOR, DIB_RGB_COLORS, HBITMAP, HDC,
        MONITORINFO, MONITOR_DEFAULTTONULL, SRCCOPY,
    };

    struct Dc(HDC);
    impl Drop for Dc {
        fn drop(&mut self) {
            unsafe {
                ReleaseDC(null_mut(), self.0);
            }
        }
    }
    struct Buffer {
        dc: HDC,
        bitmap: HBITMAP,
    }
    impl Drop for Buffer {
        fn drop(&mut self) {
            unsafe {
                if !self.dc.is_null() {
                    DeleteDC(self.dc);
                }
                if !self.bitmap.is_null() {
                    DeleteObject(self.bitmap);
                }
            }
        }
    }

    let unavailable = "Captura no disponible o protegida";
    let monitor = unsafe { MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONULL) };
    let mut info = MONITORINFO {
        cbSize: size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    if monitor.is_null()
        || unsafe { GetMonitorInfoW(monitor, &mut info) } == 0
        || info.rcMonitor.left != x
        || info.rcMonitor.top != y
    {
        return Err("La geometría del monitor ha cambiado".into());
    }
    let source_width = info.rcMonitor.right - info.rcMonitor.left;
    let source_height = info.rcMonitor.bottom - info.rcMonitor.top;
    if source_width <= 0 || source_height <= 0 {
        return Err(unavailable.into());
    }
    let (width, height) = reduced_size(source_width as u32, source_height as u32, limit);
    let pixel_bytes = width * height * 4;
    // The DIB is already the requested size; there is no full-resolution RGBA readback.
    let info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width as i32,
            biHeight: -(height as i32),
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB,
            biSizeImage: pixel_bytes,
            ..Default::default()
        },
        ..Default::default()
    };

    unsafe {
        let source = Dc(GetDC(null_mut()));
        if source.0.is_null() {
            return Err(unavailable.into());
        }
        let mut buffer = Buffer {
            dc: CreateCompatibleDC(source.0),
            bitmap: null_mut(),
        };
        if buffer.dc.is_null() {
            return Err(unavailable.into());
        }
        let mut bits = null_mut();
        buffer.bitmap =
            CreateDIBSection(buffer.dc, &info, DIB_RGB_COLORS, &mut bits, null_mut(), 0);
        if buffer.bitmap.is_null() || bits.is_null() {
            return Err(unavailable.into());
        }
        if SelectObject(buffer.dc, buffer.bitmap).is_null() {
            return Err(unavailable.into());
        }
        SetStretchBltMode(buffer.dc, COLORONCOLOR);
        if StretchBlt(
            buffer.dc,
            0,
            0,
            width as i32,
            height as i32,
            source.0,
            x,
            y,
            source_width,
            source_height,
            SRCCOPY | CAPTUREBLT,
        ) == 0
        {
            return Err(unavailable.into());
        }

        let mut bmp = Vec::with_capacity((pixel_bytes + 54) as usize);
        bmp.extend_from_slice(b"BM");
        bmp.extend_from_slice(&(pixel_bytes + 54).to_le_bytes());
        bmp.extend_from_slice(&0_u32.to_le_bytes());
        bmp.extend_from_slice(&54_u32.to_le_bytes());
        bmp.extend_from_slice(&40_u32.to_le_bytes());
        bmp.extend_from_slice(&(width as i32).to_le_bytes());
        bmp.extend_from_slice(&(-(height as i32)).to_le_bytes());
        bmp.extend_from_slice(&1_u16.to_le_bytes());
        bmp.extend_from_slice(&32_u16.to_le_bytes());
        bmp.extend_from_slice(&0_u32.to_le_bytes());
        bmp.extend_from_slice(&pixel_bytes.to_le_bytes());
        bmp.extend_from_slice(&[0; 16]);
        bmp.extend_from_slice(slice::from_raw_parts(
            bits.cast::<u8>(),
            pixel_bytes as usize,
        ));
        Ok(bmp)
    }
}

#[cfg(not(windows))]
fn capture(_: i32, _: i32, _: u32) -> Result<Vec<u8>, String> {
    Err("Captura disponible en Windows".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn capture_limits_resolution_and_releases_global_slot_on_error() {
        assert_eq!(reduced_size(3840, 2160, 320), (320, 180));
        assert_eq!(reduced_size(1080, 1920, 320), (180, 320));
        assert_eq!(reduced_size(64, 32, 320), (64, 32));
        let capture = || -> Result<(), String> {
            let _slot = CaptureSlot::acquire()?;
            assert!(CaptureSlot::acquire().is_err());
            Err("Synthetic capture error".into())
        };
        assert!(capture().is_err());
        assert!(CaptureSlot::acquire().is_ok());
    }
}
