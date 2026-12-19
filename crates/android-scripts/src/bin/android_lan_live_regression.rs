use std::fs;
use std::io::{self, Write};
use std::path::PathBuf;
use std::process::ExitCode;
use std::time::{Duration, Instant};

use proyecta_android_scripts::adb::{
    create_temp_dir, is_numeric_pid, parse_bounds, parse_serial_arg, redact_error_message,
    redact_logcat, wait_until, AdbClient,
};
use proyecta_android_scripts::xml::UiNode;

struct Counts {
    pass: u32,
    fail: u32,
    blocked: u32,
}

fn run_step<F>(
    name: &str,
    counts: &mut Counts,
    evidence: &mut Option<PathBuf>,
    adb: &AdbClient,
    pid: &str,
    action: F,
) -> Result<(), ()>
where
    F: FnOnce() -> Result<(), String>,
{
    match action() {
        Ok(()) => {
            counts.pass += 1;
            println!("PASS {name}");
            let _ = io::stdout().flush();
            Ok(())
        }
        Err(error) => {
            counts.fail += 1;
            if evidence.is_none() {
                *evidence = create_temp_dir("proyecta-lan-device-").ok();
            }
            if let Some(ref dir) = evidence {
                let reason = redact_error_message(&error);
                let _ = fs::write(dir.join(format!("fallo-{}.txt", counts.fail)), reason);
                if let Ok(png) = adb.screencap_png() {
                    let _ = fs::write(dir.join(format!("fallo-{}.png", counts.fail)), png);
                }
                if is_numeric_pid(pid) {
                    if let Ok(raw_logs) = adb.logcat_errors(pid) {
                        let redacted = redact_logcat(&raw_logs);
                        let _ = fs::write(dir.join(format!("fallo-{}.log", counts.fail)), redacted);
                    }
                }
                println!(
                    "FAIL {name}: RuntimeError (evidencia privada: {})",
                    dir.display()
                );
            } else {
                println!("FAIL {name}: RuntimeError");
            }
            let _ = io::stdout().flush();
            Err(())
        }
    }
}

fn run_regression(serial: &str) -> i32 {
    let adb = AdbClient::new(serial);
    let mut counts = Counts {
        pass: 0,
        fail: 0,
        blocked: 0,
    };
    let mut evidence: Option<PathBuf> = None;
    let mut black_enabled = false;
    let pid = adb.pidof_best_effort();

    let snapshot = || -> Result<Vec<UiNode>, String> {
        adb.snapshot(
            "No se pudo leer accesibilidad",
            "La aplicación de prueba no está en primer plano",
        )
    };

    let wait_label = |target: &str| -> Result<UiNode, String> {
        wait_until(Duration::from_secs(20), target, || {
            let nodes = snapshot()?;
            Ok(nodes.into_iter().find(|n| n.label() == target))
        })
        .map_err(|_| "No apareció el control esperado".to_string())
    };

    let click = |target: &str| -> Result<(), String> {
        let node = wait_label(target)?;
        let (x1, y1, x2, y2) = parse_bounds(&node.bounds)
            .ok_or_else(|| "Control sin posición accesible".to_string())?;
        if x1 >= x2 || y1 >= y2 {
            return Err("Control fuera del área visible".to_string());
        }
        adb.tap((x1 + x2) / 2, (y1 + y2) / 2)
    };

    let _: Result<(), ()> = (|| {
        run_step(
            "abrir Visor",
            &mut counts,
            &mut evidence,
            &adb,
            &pid,
            || click("Visor"),
        )?;
        run_step(
            "visor conectado",
            &mut counts,
            &mut evidence,
            &adb,
            &pid,
            || wait_label("Pantalla limpia").map(|_| ()),
        )?;
        run_step(
            "selección salida Escenario",
            &mut counts,
            &mut evidence,
            &adb,
            &pid,
            || click("Escenario"),
        )?;
        run_step(
            "selección salida Principal",
            &mut counts,
            &mut evidence,
            &adb,
            &pid,
            || click("Principal"),
        )?;
        run_step(
            "sondeos LAN sin fallo observado",
            &mut counts,
            &mut evidence,
            &adb,
            &pid,
            || {
                let deadline = Instant::now() + Duration::from_secs(8);
                while Instant::now() < deadline {
                    let nodes = snapshot()?;
                    if nodes.iter().any(|n| {
                        let t = n.label();
                        t.contains("No se pudo conectar con Proyecta")
                            || t.contains("Conexión interrumpida")
                    }) {
                        return Err("Conexión inestable".to_string());
                    }
                }
                Ok(())
            },
        )?;
        run_step(
            "abrir Control",
            &mut counts,
            &mut evidence,
            &adb,
            &pid,
            || click("Control"),
        )?;
        let nodes = match snapshot() {
            Ok(ns) => ns,
            Err(_) => return Err(()),
        };
        if nodes
            .iter()
            .any(|n| n.label() == "Sesión en modo solo lectura")
        {
            counts.pass += 1;
            println!("PASS rol Escenario: control solo lectura");
            counts.blocked += 1;
            println!("BLOCKED órdenes de control: se necesita QR de Control");
            let _ = io::stdout().flush();
        } else {
            run_step(
                "activar pantalla negra",
                &mut counts,
                &mut evidence,
                &adb,
                &pid,
                || click("Pantalla negra"),
            )?;
            black_enabled = true;
            run_step(
                "confirmar pantalla negra",
                &mut counts,
                &mut evidence,
                &adb,
                &pid,
                || wait_label("Restaurar imagen").map(|_| ()),
            )?;
            run_step(
                "restaurar imagen",
                &mut counts,
                &mut evidence,
                &adb,
                &pid,
                || click("Restaurar imagen"),
            )?;
            black_enabled = false;
            run_step(
                "confirmar restauración",
                &mut counts,
                &mut evidence,
                &adb,
                &pid,
                || wait_label("Pantalla negra").map(|_| ()),
            )?;
        }
        Ok(())
    })();

    if black_enabled && click("Restaurar imagen").is_err() {
        counts.fail += 1;
        println!("FAIL restauración de seguridad de la imagen");
        let _ = io::stdout().flush();
    }

    println!(
        "Resumen: {} PASS, {} FAIL, {} BLOCKED",
        counts.pass, counts.fail, counts.blocked
    );
    let _ = io::stdout().flush();
    if counts.fail > 0 {
        1
    } else if counts.blocked > 0 {
        2
    } else {
        0
    }
}

fn main() -> ExitCode {
    let serial = match parse_serial_arg("android-lan-live-regression") {
        Ok(s) => s,
        Err(code) => return ExitCode::from(code as u8),
    };
    ExitCode::from(run_regression(&serial) as u8)
}
