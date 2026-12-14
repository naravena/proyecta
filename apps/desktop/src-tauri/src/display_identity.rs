use std::collections::BTreeMap;

use windows_sys::Win32::{
    Devices::Display::{
        DisplayConfigGetDeviceInfo, GetDisplayConfigBufferSizes, QueryDisplayConfig,
        DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME, DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME,
        DISPLAYCONFIG_DEVICE_INFO_HEADER, DISPLAYCONFIG_MODE_INFO, DISPLAYCONFIG_PATH_INFO,
        DISPLAYCONFIG_ROTATION, DISPLAYCONFIG_ROTATION_ROTATE180, DISPLAYCONFIG_ROTATION_ROTATE270,
        DISPLAYCONFIG_ROTATION_ROTATE90, DISPLAYCONFIG_SOURCE_DEVICE_NAME,
        DISPLAYCONFIG_TARGET_DEVICE_NAME, QDC_ONLY_ACTIVE_PATHS,
    },
    Foundation::{ERROR_INSUFFICIENT_BUFFER, ERROR_SUCCESS, POINT},
    Graphics::Gdi::{
        EnumDisplaySettingsW, GetMonitorInfoW, MonitorFromPoint, DEVMODEW, ENUM_CURRENT_SETTINGS,
        MONITORINFO, MONITORINFOEXW, MONITOR_DEFAULTTONULL,
    },
};
use winreg::{enums::HKEY_LOCAL_MACHINE, RegKey};

#[derive(Default)]
pub(super) struct Target {
    pub id: Option<String>,
    pub name: String,
    pub rotation: u16,
    pub refresh_hz: Option<f64>,
    pub recoverable: bool,
}

fn decode(buffer: &[u16]) -> String {
    let end = buffer
        .iter()
        .position(|unit| *unit == 0)
        .unwrap_or(buffer.len());
    String::from_utf16_lossy(&buffer[..end])
}

pub(super) fn source_at(x: i32, y: i32) -> Option<String> {
    let mut info = MONITORINFOEXW::default();
    info.monitorInfo.cbSize = size_of::<MONITORINFOEXW>() as u32;
    unsafe {
        let handle = MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONULL);
        if handle.is_null()
            || GetMonitorInfoW(
                handle,
                (&mut info as *mut MONITORINFOEXW).cast::<MONITORINFO>(),
            ) == 0
        {
            return None;
        }
    }
    Some(decode(&info.szDevice))
}

pub(super) fn refresh_hz(source: &str) -> Option<u32> {
    if source.is_empty() {
        return None;
    }
    let wide: Vec<u16> = source.encode_utf16().chain(std::iter::once(0)).collect();
    let mut mode = DEVMODEW {
        dmSize: size_of::<DEVMODEW>() as u16,
        ..Default::default()
    };
    if unsafe { EnumDisplaySettingsW(wide.as_ptr(), ENUM_CURRENT_SETTINGS, &mut mode) } == 0 {
        return None;
    }
    (mode.dmDisplayFrequency > 1).then_some(mode.dmDisplayFrequency)
}

fn active_paths() -> Vec<DISPLAYCONFIG_PATH_INFO> {
    // The configuration can change between the sizing and query calls.
    for _ in 0..2 {
        let mut path_count = 0;
        let mut mode_count = 0;
        let result = unsafe {
            GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut path_count, &mut mode_count)
        };
        if result != ERROR_SUCCESS {
            break;
        }
        let mut paths = vec![DISPLAYCONFIG_PATH_INFO::default(); path_count as usize];
        let mut modes = vec![DISPLAYCONFIG_MODE_INFO::default(); mode_count as usize];
        let result = unsafe {
            QueryDisplayConfig(
                QDC_ONLY_ACTIVE_PATHS,
                &mut path_count,
                paths.as_mut_ptr(),
                &mut mode_count,
                modes.as_mut_ptr(),
                std::ptr::null_mut(),
            )
        };
        if result == ERROR_SUCCESS {
            paths.truncate(path_count as usize);
            return paths;
        }
        if result != ERROR_INSUFFICIENT_BUFFER {
            break;
        }
    }
    Vec::new()
}

fn hardware_id(path: &str) -> Option<String> {
    let mut parts = path.split('#');
    let namespace = parts.next()?;
    let model = parts.next()?;
    let instance = parts.next()?;
    if !namespace.ends_with("DISPLAY")
        || ![model, instance].iter().all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'&')
        })
    {
        return None;
    }
    let key = RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey(format!(
            r"SYSTEM\CurrentControlSet\Enum\DISPLAY\{model}\{instance}\Device Parameters"
        ))
        .ok()?;
    let edid = key.get_raw_value("EDID").ok()?.bytes;
    identity_from_edid(&edid)
}

fn identity_from_edid(edid: &[u8]) -> Option<String> {
    use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
    use sha2::{Digest, Sha256};
    let header = edid.get(..128)?;
    if !header.starts_with(&[0, 255, 255, 255, 255, 255, 255, 0])
        || header.iter().copied().fold(0_u8, u8::wrapping_add) != 0
    {
        return None;
    }
    let serial = header[54..126]
        .as_chunks::<18>()
        .0
        .iter()
        .find_map(|descriptor| {
            if descriptor[..5] != [0, 0, 0, 0xff, 0] {
                return None;
            }
            let text = std::str::from_utf8(&descriptor[5..])
                .ok()?
                .trim_matches(|ch: char| ch.is_ascii_whitespace() || ch == '\0');
            (!text.is_empty()
                && text
                    .bytes()
                    .any(|byte| byte.is_ascii_alphanumeric() && byte != b'0'))
            .then_some(text)
        });
    let numeric = u32::from_le_bytes(header[12..16].try_into().ok()?);
    let mut digest = Sha256::new();
    digest.update(&header[8..12]); // EDID manufacturer and product identifiers.
    if let Some(serial) = serial {
        digest.update(serial.as_bytes());
    } else if numeric != 0 && numeric != u32::MAX {
        digest.update(numeric.to_le_bytes());
    } else {
        return None;
    }
    Some(format!(
        "edid:{}",
        URL_SAFE_NO_PAD.encode(digest.finalize())
    ))
}

fn rotation(value: DISPLAYCONFIG_ROTATION) -> u16 {
    match value {
        DISPLAYCONFIG_ROTATION_ROTATE90 => 90,
        DISPLAYCONFIG_ROTATION_ROTATE180 => 180,
        DISPLAYCONFIG_ROTATION_ROTATE270 => 270,
        _ => 0,
    }
}

pub(super) fn targets_by_source() -> BTreeMap<String, Vec<Target>> {
    let mut result = BTreeMap::<_, Vec<_>>::new();
    for path in active_paths() {
        let source = path.sourceInfo;
        let mut name = DISPLAYCONFIG_SOURCE_DEVICE_NAME {
            header: DISPLAYCONFIG_DEVICE_INFO_HEADER {
                r#type: DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME,
                size: size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32,
                adapterId: source.adapterId,
                id: source.id,
            },
            ..Default::default()
        };
        if unsafe { DisplayConfigGetDeviceInfo(&mut name.header) } != 0 {
            continue;
        }
        let entry = result.entry(decode(&name.viewGdiDeviceName)).or_default();
        let target = path.targetInfo;
        let rotation = rotation(target.rotation);
        let rate = target.refreshRate;
        let refresh_hz = (rate.Numerator > 0 && rate.Denominator > 0)
            .then(|| f64::from(rate.Numerator) / f64::from(rate.Denominator));
        let mut info = DISPLAYCONFIG_TARGET_DEVICE_NAME {
            header: DISPLAYCONFIG_DEVICE_INFO_HEADER {
                r#type: DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME,
                size: size_of::<DISPLAYCONFIG_TARGET_DEVICE_NAME>() as u32,
                adapterId: target.adapterId,
                id: target.id,
            },
            ..Default::default()
        };
        if target.targetAvailable == 0
            || unsafe { DisplayConfigGetDeviceInfo(&mut info.header) } != 0
        {
            entry.push(Target {
                rotation,
                refresh_hz,
                ..Default::default()
            });
            continue;
        }
        let path = decode(&info.monitorDevicePath);
        let hardware = hardware_id(&path);
        let recoverable = hardware.is_some();
        let id =
            hardware.or_else(|| (!path.is_empty()).then(|| format!("pnp:{}", path.to_lowercase())));
        entry.push(Target {
            id,
            name: decode(&info.monitorFriendlyDeviceName),
            rotation,
            refresh_hz,
            recoverable,
        });
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn edid_requires_valid_unique_serial_material() {
        let mut edid = [0; 128];
        edid[..8].copy_from_slice(&[0, 255, 255, 255, 255, 255, 255, 0]);
        let fix_checksum = |edid: &mut [u8; 128]| {
            edid[127] = 0_u8.wrapping_sub(edid[..127].iter().copied().fold(0, u8::wrapping_add));
        };
        fix_checksum(&mut edid);
        assert!(identity_from_edid(&edid).is_none());
        edid[12] = 23;
        assert!(identity_from_edid(&edid).is_none());
        fix_checksum(&mut edid);
        let id = identity_from_edid(&edid).unwrap();
        edid[12] = 24;
        fix_checksum(&mut edid);
        assert_ne!(identity_from_edid(&edid).unwrap(), id);
    }
}
