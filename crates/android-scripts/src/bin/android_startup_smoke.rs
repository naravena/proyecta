use std::io::{self, Write};
use std::process::ExitCode;
use std::time::{Duration, Instant};

use proyecta_android_scripts::adb::{parse_serial_arg, AdbClient, PACKAGE};
use proyecta_android_scripts::xml::parse_uiautomator_nodes;

fn run(serial: &str) -> Result<(), String> {
    let adb = AdbClient::new(serial);
    for number in 1..=3 {
        adb.force_stop()?;
        adb.launch()?;
        let deadline = Instant::now() + Duration::from_secs(30);
        let mut visible = false;
        while Instant::now() < deadline {
            let raw = adb.run_text(&["exec-out", "uiautomator", "dump", "/dev/tty"])?;
            let Ok(nodes) = parse_uiautomator_nodes(&raw) else {
                continue;
            };
            if !nodes.iter().any(|n| n.package == PACKAGE) {
                return Err(format!("Arranque {number}: la aplicación no está visible"));
            }
            let texts: Vec<&str> = nodes.iter().map(|n| n.text.as_str()).collect();
            if texts.contains(&"No se pudo abrir el cancionero") {
                let details: Vec<&str> = texts
                    .into_iter()
                    .filter(|t| t.contains("store") || t.contains("cancionero"))
                    .collect();
                return Err(format!("Arranque {number}: {}", details.join(" | ")));
            }
            if texts.contains(&"Tus canciones")
                && texts
                    .iter()
                    .any(|t| t.contains("canciones en este dispositivo"))
            {
                println!("Arranque {number}: biblioteca visible");
                let _ = io::stdout().flush();
                visible = true;
                break;
            }
        }
        if !visible {
            return Err(format!(
                "Arranque {number}: biblioteca no visible antes del límite"
            ));
        }
    }
    let pid = adb.pidof_best_effort();
    println!("Proceso activo: {pid}; consulta de errores limitada a ese proceso");
    let _ = io::stdout().flush();
    let logs = adb.logcat_errors(&pid)?;
    print!("{logs}");
    Ok(())
}

fn main() -> ExitCode {
    let serial = match parse_serial_arg("android-startup-smoke") {
        Ok(s) => s,
        Err(code) => return ExitCode::from(code as u8),
    };
    if let Err(err) = run(&serial) {
        eprintln!("{err}");
        return ExitCode::from(1);
    }
    ExitCode::SUCCESS
}
