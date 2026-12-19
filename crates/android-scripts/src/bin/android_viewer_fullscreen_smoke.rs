use std::fs;
use std::io::{self, Write};
use std::process::ExitCode;
use std::time::Duration;

use proyecta_android_scripts::adb::{
    create_temp_dir, parse_bounds, parse_serial_arg, wait_until, AdbClient, PACKAGE,
};
use proyecta_android_scripts::xml::UiNode;

fn full_view(nodes: &[UiNode]) -> Result<bool, String> {
    let app = nodes
        .iter()
        .find(|n| n.package == PACKAGE && n.class_name == "android.widget.FrameLayout")
        .ok_or_else(|| "No se encontró el contenedor FrameLayout de la aplicación".to_string())?;
    let web = nodes
        .iter()
        .find(|n| n.package == PACKAGE && n.class_name == "android.webkit.WebView")
        .ok_or_else(|| "No se encontró el WebView de la aplicación".to_string())?;
    Ok(app.bounds == web.bounds)
}

fn run_suite(serial: &str) -> i32 {
    let adb = AdbClient::new(serial);
    let mut passed = 0u32;
    let mut failed = 0u32;

    let snapshot = || -> Result<Vec<UiNode>, String> {
        adb.snapshot(
            "No se pudo leer el árbol de accesibilidad",
            "La aplicación de prueba no está visible",
        )
    };

    let wait_for = |predicate: &dyn Fn(&[UiNode]) -> Result<bool, String>,
                    description: &str|
     -> Result<Vec<UiNode>, String> {
        wait_until(Duration::from_secs(25), description, || {
            let nodes = snapshot()?;
            if predicate(&nodes)? {
                Ok(Some(nodes))
            } else {
                Ok(None)
            }
        })
    };

    let press = |target: &str| -> Result<(), String> {
        let nodes = wait_for(
            &|items| Ok(items.iter().any(|n| n.label() == target)),
            target,
        )?;
        let node = nodes
            .into_iter()
            .find(|n| n.label() == target)
            .ok_or_else(|| format!("No se observó: {target}"))?;
        let (left, top, right, bottom) = parse_bounds(&node.bounds)
            .ok_or_else(|| format!("Control sin posición accesible: {target}"))?;
        if left >= right || top >= bottom {
            return Err(format!("Control fuera de pantalla: {target}"));
        }
        adb.tap((left + right) / 2, (top + bottom) / 2)
    };

    let mut run =
        |name: &str, action: &mut dyn FnMut() -> Result<(), String>| -> Result<(), String> {
            match action() {
                Ok(()) => {
                    passed += 1;
                    println!("PASS {name}");
                    let _ = io::stdout().flush();
                    Ok(())
                }
                Err(error) => {
                    failed += 1;
                    if let Ok(directory) = create_temp_dir("proyecta-viewer-device-") {
                        let _ = fs::write(directory.join("error.txt"), &error);
                        if let Ok(png) = adb.screencap_png() {
                            let _ = fs::write(directory.join("pantalla.png"), png);
                        }
                        println!("FAIL {name} · evidencia privada: {}", directory.display());
                    } else {
                        println!("FAIL {name}: {error}");
                    }
                    let _ = io::stdout().flush();
                    Err(error)
                }
            }
        };

    let outcome: Result<(), String> = (|| {
        run("abrir Visor", &mut || press("Visor"))?;
        run("seleccionar Escenario", &mut || press("Escenario"))?;
        run("entrar en pantalla limpia", &mut || {
            press("Pantalla limpia")
        })?;
        run("pantalla completa y controles de salida", &mut || {
            wait_for(
                &|ns| {
                    Ok(ns.iter().any(|n| n.label() == "Mostrar controles")
                        && !ns.iter().any(|n| n.label() == "Canciones")
                        && full_view(ns)?)
                },
                "pantalla completa",
            )?;
            Ok(())
        })?;
        adb.keyevent("KEYCODE_BACK")?;
        run("Atrás restaura navegación", &mut || {
            wait_for(
                &|ns| {
                    Ok(ns.iter().any(|n| n.label() == "Pantalla limpia")
                        && ns.iter().any(|n| n.label() == "Canciones")
                        && !full_view(ns)?)
                },
                "navegación normal",
            )?;
            Ok(())
        })?;
        run("volver a pantalla limpia", &mut || press("Pantalla limpia"))?;
        run("salir con Mostrar controles", &mut || {
            press("Mostrar controles")
        })?;
        run("controles restaurados", &mut || {
            wait_for(
                &|ns| Ok(ns.iter().any(|n| n.label() == "Canciones") && !full_view(ns)?),
                "controles normales",
            )?;
            Ok(())
        })?;
        Ok(())
    })();

    println!("Resumen: {passed} PASS, {failed} FAIL");
    let _ = io::stdout().flush();
    if outcome.is_err() {
        1
    } else {
        0
    }
}

fn main() -> ExitCode {
    let serial = match parse_serial_arg("android-viewer-fullscreen-smoke") {
        Ok(s) => s,
        Err(code) => return ExitCode::from(code as u8),
    };
    ExitCode::from(run_suite(&serial) as u8)
}
