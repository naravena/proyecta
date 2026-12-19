use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::xml::{parse_uiautomator_nodes, UiNode};

pub const PACKAGE: &str = "es.proyecta.ensayo.preview";

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone)]
pub struct AdbClient {
    pub serial: String,
}

impl AdbClient {
    pub fn new(serial: impl Into<String>) -> Self {
        Self {
            serial: serial.into(),
        }
    }

    pub fn run_bytes(&self, args: &[&str]) -> Result<Vec<u8>, String> {
        let output = Command::new("adb")
            .arg("-s")
            .arg(&self.serial)
            .args(args)
            .output()
            .map_err(|err| format!("No se pudo ejecutar adb {}: {err}", args.join(" ")))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!(
                "adb {} falló ({}): {}",
                args.join(" "),
                output.status,
                stderr.trim()
            ));
        }
        Ok(output.stdout)
    }

    pub fn run_text(&self, args: &[&str]) -> Result<String, String> {
        let bytes = self.run_bytes(args)?;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }

    pub fn pidof_best_effort(&self) -> String {
        let Ok(output) = Command::new("adb")
            .arg("-s")
            .arg(&self.serial)
            .args(["shell", "pidof", PACKAGE])
            .output()
        else {
            return String::new();
        };
        String::from_utf8_lossy(&output.stdout).trim().to_string()
    }

    pub fn dump_nodes(&self, read_err: &str) -> Result<Vec<UiNode>, String> {
        let raw = self.run_text(&["exec-out", "uiautomator", "dump", "/dev/tty"])?;
        parse_uiautomator_nodes(&raw).map_err(|_| read_err.to_string())
    }

    pub fn snapshot(&self, read_err: &str, invisible_err: &str) -> Result<Vec<UiNode>, String> {
        let nodes = self.dump_nodes(read_err)?;
        if !nodes.iter().any(|n| n.package == PACKAGE) {
            return Err(invisible_err.to_string());
        }
        Ok(nodes)
    }

    pub fn tap(&self, x: i32, y: i32) -> Result<(), String> {
        let xs = x.to_string();
        let ys = y.to_string();
        self.run_text(&["shell", "input", "tap", &xs, &ys])?;
        Ok(())
    }

    pub fn keyevent(&self, key: &str) -> Result<(), String> {
        self.run_text(&["shell", "input", "keyevent", key])?;
        Ok(())
    }

    pub fn force_stop(&self) -> Result<(), String> {
        self.run_text(&["shell", "am", "force-stop", PACKAGE])?;
        Ok(())
    }

    pub fn launch(&self) -> Result<(), String> {
        self.run_text(&[
            "shell",
            "monkey",
            "-p",
            PACKAGE,
            "-c",
            "android.intent.category.LAUNCHER",
            "1",
        ])?;
        Ok(())
    }

    pub fn screencap_png(&self) -> Result<Vec<u8>, String> {
        self.run_bytes(&["exec-out", "screencap", "-p"])
    }

    pub fn logcat_errors(&self, pid: &str) -> Result<String, String> {
        let pid_flag = format!("--pid={pid}");
        self.run_text(&["logcat", "-d", &pid_flag, "-v", "brief", "*:E"])
    }
}

pub fn parse_serial_arg(prog: &str) -> Result<String, i32> {
    let args: Vec<String> = env::args().skip(1).collect();
    let mut serial: Option<String> = None;
    let mut i = 0usize;
    while i < args.len() {
        let arg = &args[i];
        if arg == "--help" || arg == "-h" {
            eprintln!("Uso: {prog} --serial SERIAL");
            return Err(0);
        } else if arg == "--serial" {
            i += 1;
            if i >= args.len() {
                eprintln!("{prog}: falta el valor para --serial");
                return Err(2);
            }
            serial = Some(args[i].clone());
        } else if let Some(val) = arg.strip_prefix("--serial=") {
            serial = Some(val.to_string());
        } else {
            eprintln!("{prog}: argumento no reconocido: {arg}");
            return Err(2);
        }
        i += 1;
    }
    match serial {
        Some(s) if !s.is_empty() => Ok(s),
        _ => {
            eprintln!("{prog}: el argumento --serial es obligatorio");
            Err(2)
        }
    }
}

pub fn parse_bounds(bounds: &str) -> Option<(i32, i32, i32, i32)> {
    let rest = bounds.strip_prefix('[')?;
    let (first, rest) = rest.split_once("][")?;
    let second = rest.strip_suffix(']')?;
    let (x1s, y1s) = first.split_once(',')?;
    let (x2s, y2s) = second.split_once(',')?;
    if !is_digits(x1s) || !is_digits(y1s) || !is_digits(x2s) || !is_digits(y2s) {
        return None;
    }
    Some((
        x1s.parse().ok()?,
        y1s.parse().ok()?,
        x2s.parse().ok()?,
        y2s.parse().ok()?,
    ))
}

fn is_digits(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())
}

pub fn is_numeric_pid(pid: &str) -> bool {
    is_digits(pid)
}

pub fn wait_until<T, F>(timeout: Duration, description: &str, mut f: F) -> Result<T, String>
where
    F: FnMut() -> Result<Option<T>, String>,
{
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        if let Some(value) = f()? {
            return Ok(value);
        }
    }
    Err(format!("No se observó: {description}"))
}

pub fn create_temp_dir(prefix: &str) -> Result<PathBuf, String> {
    let base = env::temp_dir();
    let pid = std::process::id();
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    for _ in 0..1000 {
        let seq = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let candidate = base.join(format!("{prefix}{pid}-{nanos}-{seq}"));
        match fs::create_dir(&candidate) {
            Ok(()) => return Ok(candidate),
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(err) => return Err(format!("No se pudo crear directorio temporal: {err}")),
        }
    }
    Err("No se pudo reservar directorio temporal".to_string())
}

pub fn redact_urls(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut i = 0usize;
    let bytes = input.as_bytes();
    while i < bytes.len() {
        if input[i..].starts_with("http://") || input[i..].starts_with("https://") {
            out.push_str("[URL REDACTADA]");
            while i < bytes.len() && !bytes[i].is_ascii_whitespace() {
                i += 1;
            }
        } else {
            let ch = input[i..].chars().next().unwrap();
            out.push(ch);
            i += ch.len_utf8();
        }
    }
    out
}

pub fn redact_hex_tokens(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        let is_word_start = i == 0 || !is_word_byte(bytes[i - 1]);
        if is_word_start && bytes[i].is_ascii_hexdigit() {
            let mut end = i;
            while end < bytes.len() && bytes[end].is_ascii_hexdigit() {
                end += 1;
            }
            let is_word_end = end == bytes.len() || !is_word_byte(bytes[end]);
            if is_word_end && end - i >= 32 {
                out.push_str("[REDACTADO]");
                i = end;
                continue;
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn is_word_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

pub fn redact_secret_assignments(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        let matched_kw = ["password", "token", "key"].into_iter().find(|kw| {
            input[i..].len() >= kw.len() && input[i..i + kw.len()].eq_ignore_ascii_case(kw)
        });
        if let Some(kw) = matched_kw {
            let after_kw = i + kw.len();
            let mut j = after_kw;
            while j < bytes.len() && matches!(bytes[j], b' ' | b'\t' | b'\r' | b'\n') {
                j += 1;
            }
            if j < bytes.len() && matches!(bytes[j], b'=' | b':') {
                j += 1;
                while j < bytes.len() && matches!(bytes[j], b' ' | b'\t' | b'\r' | b'\n') {
                    j += 1;
                }
                if j < bytes.len() && !bytes[j].is_ascii_whitespace() {
                    out.push_str(&input[i..after_kw]);
                    out.push_str("=[REDACTADO]");
                    while j < bytes.len() && !bytes[j].is_ascii_whitespace() {
                        j += 1;
                    }
                    i = j;
                    continue;
                }
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

pub fn redact_error_message(error: &str) -> String {
    redact_hex_tokens(&redact_urls(error))
}

pub fn redact_logcat(logs: &str) -> String {
    redact_hex_tokens(&redact_secret_assignments(&redact_urls(logs)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_bounds_strictly() {
        assert_eq!(parse_bounds("[10,20][110,220]"), Some((10, 20, 110, 220)));
        assert_eq!(parse_bounds("[0,0][0,0]"), Some((0, 0, 0, 0)));
        assert_eq!(parse_bounds("invalid"), None);
        assert_eq!(parse_bounds("[-1,0][10,10]"), None);
    }

    #[test]
    fn redacts_urls_hex_and_secrets() {
        let msg = "Fallo en http://192.168.1.10:8080/api?role=stage&key=0123456789abcdef0123456789abcdef y token abcdef0123456789abcdef0123456789ab";
        assert_eq!(
            redact_error_message(msg),
            "Fallo en [URL REDACTADA] y token [REDACTADO]"
        );

        let logs = "E/App: key = mysecret123 TOKEN: abcdef0123456789abcdef0123456789ab Password=pw https://turso.io/db";
        assert_eq!(
            redact_logcat(logs),
            "E/App: key=[REDACTADO] TOKEN=[REDACTADO] Password=[REDACTADO] [URL REDACTADA]"
        );
    }
}
