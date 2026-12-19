use std::env;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::ExitCode;
use std::time::Duration;

use proyecta_android_scripts::adb::{is_numeric_pid, wait_until, AdbClient};
use proyecta_android_scripts::configure::default_repo_root;
use proyecta_android_scripts::xml::UiNode;

const SONG: &str = "Una luz en el camino";

struct Args {
    serial: String,
    evidence_dir: PathBuf,
}

fn parse_args() -> Result<Args, i32> {
    let args: Vec<String> = env::args().skip(1).collect();
    let mut serial: Option<String> = None;
    let mut evidence_dir: Option<PathBuf> = None;
    let mut i = 0usize;
    while i < args.len() {
        let arg = &args[i];
        if arg == "--help" || arg == "-h" {
            eprintln!("Uso: android-e2e-smoke --serial SERIAL --evidence-dir DIR");
            return Err(0);
        } else if arg == "--serial" {
            i += 1;
            if i >= args.len() {
                eprintln!("android-e2e-smoke: falta el valor para --serial");
                return Err(2);
            }
            serial = Some(args[i].clone());
        } else if let Some(val) = arg.strip_prefix("--serial=") {
            serial = Some(val.to_string());
        } else if arg == "--evidence-dir" {
            i += 1;
            if i >= args.len() {
                eprintln!("android-e2e-smoke: falta el valor para --evidence-dir");
                return Err(2);
            }
            evidence_dir = Some(PathBuf::from(&args[i]));
        } else if let Some(val) = arg.strip_prefix("--evidence-dir=") {
            evidence_dir = Some(PathBuf::from(val));
        } else {
            eprintln!("android-e2e-smoke: argumento no reconocido: {arg}");
            return Err(2);
        }
        i += 1;
    }
    match (serial, evidence_dir) {
        (Some(s), Some(e)) if !s.is_empty() && !e.as_os_str().is_empty() => Ok(Args {
            serial: s,
            evidence_dir: e,
        }),
        _ => {
            eprintln!("android-e2e-smoke: --serial y --evidence-dir son obligatorios");
            Err(2)
        }
    }
}

fn resolve_path(path: &Path) -> Result<PathBuf, String> {
    let abs = if path.is_absolute() {
        path.to_path_buf()
    } else {
        env::current_dir()
            .map_err(|e| format!("No se pudo leer el directorio actual: {e}"))?
            .join(path)
    };
    let mut normalized = PathBuf::new();
    for comp in abs.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                normalized.pop();
            }
            other => normalized.push(other.as_os_str()),
        }
    }
    let mut tail = Vec::new();
    let mut cursor = normalized.as_path();
    while !cursor.exists() {
        if let Some(name) = cursor.file_name() {
            tail.push(name.to_os_string());
        }
        match cursor.parent() {
            Some(parent) => cursor = parent,
            None => return Ok(normalized),
        }
    }
    let mut base = fs::canonicalize(cursor).unwrap_or_else(|_| cursor.to_path_buf());
    for part in tail.into_iter().rev() {
        base.push(part);
    }
    Ok(base)
}

fn run(serial: &str, evidence: &Path) -> Result<(), String> {
    let adb = AdbClient::new(serial);
    let mut step = "inicio".to_string();

    let snapshot = || -> Result<Vec<UiNode>, String> {
        adb.snapshot(
            "No se pudo leer el árbol de accesibilidad",
            "La aplicación no está visible",
        )
    };

    let wait_for =
        |predicate: &dyn Fn(&[UiNode]) -> bool, description: &str| -> Result<Vec<UiNode>, String> {
            wait_until(Duration::from_secs(30), description, || {
                let nodes = snapshot()?;
                if nodes
                    .iter()
                    .any(|n| n.label().contains("No se pudo abrir el cancionero"))
                {
                    return Err("El arranque mostró un error".to_string());
                }
                if predicate(&nodes) {
                    Ok(Some(nodes))
                } else {
                    Ok(None)
                }
            })
        };

    let focus_and_activate = |target: &str, prefix: bool| -> Result<(), String> {
        // A finite traversal of keyboard focus, not a retry of the action.
        for _ in 0..40 {
            let nodes = snapshot()?;
            let value = nodes
                .iter()
                .find(|n| n.focused == "true")
                .map(|n| n.label())
                .unwrap_or("");
            if value == target || (prefix && value.starts_with(target)) {
                adb.keyevent("KEYCODE_ENTER")?;
                return Ok(());
            }
            adb.keyevent("KEYCODE_TAB")?;
        }
        Err(format!("Control no alcanzable por foco: {target}"))
    };

    let result: Result<(), String> = (|| {
        step = "abrir biblioteca".to_string();
        adb.force_stop()?;
        adb.launch()?;
        let nodes = wait_for(&|ns| ns.iter().any(|n| n.label() == "Tus canciones"), &step)?;
        if !nodes.iter().any(|n| n.label().starts_with(SONG)) {
            return Err(
                "Falta la canción sintética de ejemplo; créala en la app antes del smoke"
                    .to_string(),
            );
        }
        step = "abrir canción de ejemplo".to_string();
        focus_and_activate(SONG, true)?;
        wait_for(
            &|ns| {
                ns.iter().any(|n| n.label() == "Subir un semitono")
                    && ns.iter().any(|n| {
                        n.label().contains("Una luz en el") && n.label().contains("camino")
                    })
            },
            &step,
        )?;
        step = "transportar y conservar original".to_string();
        focus_and_activate("Subir un semitono", false)?;
        wait_for(
            &|ns| {
                let texts: Vec<&str> = ns.iter().map(|n| n.label()).collect();
                texts.contains(&"C#")
                    && texts.contains(&"+1 st")
                    && texts.contains(&"C")
                    && texts.iter().any(|t| {
                        t.contains("C#Una luz en el") && t.contains("camino") && t.contains("A#m")
                    })
            },
            &step,
        )?;
        step = "navegar a repertorios".to_string();
        focus_and_activate("Repertorios", false)?;
        wait_for(
            &|ns| ns.iter().any(|n| n.label() == "Tus repertorios"),
            &step,
        )?;
        println!("PASS: biblioteca, canción, transporte C a C#, letra/original y repertorios");
        Ok(())
    })();

    if let Err(err) = result {
        let _ = fs::write(evidence.join("failed-step.txt"), format!("{step}\n"));
        if let Ok(png) = adb.screencap_png() {
            let _ = fs::write(evidence.join("screen.png"), png);
        }
        let pid = adb.pidof_best_effort();
        if is_numeric_pid(&pid) {
            if let Ok(logs) = adb.logcat_errors(&pid) {
                let _ = fs::write(evidence.join("logcat.txt"), logs);
            }
        }
        return Err(err);
    }
    Ok(())
}

fn main() -> ExitCode {
    let args = match parse_args() {
        Ok(a) => a,
        Err(code) => return ExitCode::from(code as u8),
    };
    let evidence = match resolve_path(&args.evidence_dir) {
        Ok(p) => p,
        Err(err) => {
            eprintln!("{err}");
            return ExitCode::from(1);
        }
    };
    let repo_raw = default_repo_root();
    let repo = fs::canonicalize(&repo_raw).unwrap_or(repo_raw);
    if evidence == repo || evidence.starts_with(&repo) {
        eprintln!("La evidencia debe estar fuera del repositorio");
        return ExitCode::from(2);
    }
    if let Err(err) = fs::create_dir_all(&evidence) {
        eprintln!("No se pudo crear el directorio de evidencia: {err}");
        return ExitCode::from(1);
    }
    if let Err(err) = run(&args.serial, &evidence) {
        eprintln!("{err}");
        return ExitCode::from(1);
    }
    ExitCode::SUCCESS
}
