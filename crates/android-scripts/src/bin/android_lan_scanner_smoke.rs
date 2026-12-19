use std::io::{self, Write};
use std::process::ExitCode;
use std::time::Duration;

use proyecta_android_scripts::adb::{
    parse_bounds, parse_serial_arg, wait_until, AdbClient, PACKAGE,
};
use proyecta_android_scripts::xml::UiNode;

fn run(serial: &str) -> Result<(), String> {
    let adb = AdbClient::new(serial);

    let find = |label: &str| -> Result<UiNode, String> {
        wait_until(Duration::from_secs(30), label, || {
            let nodes = adb.dump_nodes("No se pudo leer el árbol de accesibilidad")?;
            Ok(nodes.into_iter().find(|n| n.label() == label))
        })
        .map_err(|_| format!("No se encontró el control: {label}"))
    };

    let press = |label: &str| -> Result<(), String> {
        let node = find(label)?;
        let (left, top, right, bottom) = parse_bounds(&node.bounds)
            .ok_or_else(|| format!("Control sin coordenadas: {label}"))?;
        adb.tap((left + right) / 2, (top + bottom) / 2)
    };

    adb.force_stop()?;
    adb.run_text(&["shell", "pm", "grant", PACKAGE, "android.permission.CAMERA"])?;
    adb.launch()?;
    find("Tus canciones")?;
    press("Conectar")?;
    press("Wi-Fi LAN")?;
    for method in ["button", "back"] {
        press("Escanear QR")?;
        find("Cancelar escáner")?;
        if method == "button" {
            press("Cancelar escáner")?;
        } else {
            adb.keyevent("KEYCODE_BACK")?;
        }
        find("Escanear QR")?;
        println!("PASS: escáner cerrado con {method}");
        let _ = io::stdout().flush();
    }
    println!("PASS: escáner Android y regreso a Conectar");
    Ok(())
}

fn main() -> ExitCode {
    let serial = match parse_serial_arg("android-lan-scanner-smoke") {
        Ok(s) => s,
        Err(code) => return ExitCode::from(code as u8),
    };
    if let Err(err) = run(&serial) {
        eprintln!("{err}");
        return ExitCode::from(1);
    }
    ExitCode::SUCCESS
}
