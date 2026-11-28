// Nata PDF para PC (Tauri 2). Muestra la web compartida (../../web) y le pasa el archivo que llegó desde fuera:
// - Linux y Windows: por argumentos (doble clic o «Abrir con»).
// - Mac: por el evento «Opened» (el Finder no pasa argumentos).
// - Con la app ya abierta, otro doble clic no abre una segunda ventana: el archivo va a la que ya está (single-instance).
// Todo lo demás lo hace la web con los plugins dialog y fs.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::Path;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

/// Archivo recibido por el evento «Opened» del Mac antes de que la web lo pida.
static ABIERTO_MAC: Mutex<Option<String>> = Mutex::new(None);

/// Ruta absoluta (para que «Recientes» pueda volver a abrirlo), sin el prefijo \\?\ de Windows.
fn ruta_absoluta(p: &Path) -> String {
    std::fs::canonicalize(p)
        .map(|c| c.to_string_lossy().trim_start_matches(r"\\?\").to_string())
        .unwrap_or_else(|_| p.to_string_lossy().to_string())
}

/// Primer argumento que sea un archivo existente (relativo a «dir»), ya en ruta absoluta.
fn archivo_de_args<I: IntoIterator<Item = String>>(args: I, dir: &Path) -> Option<String> {
    args.into_iter()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .map(|a| dir.join(a))
        .find(|p| p.is_file())
        .map(|p| ruta_absoluta(&p))
}

/// El archivo con el que se abrió la app (o None). La web lo pide al arrancar.
#[tauri::command]
fn archivo_inicial() -> Option<String> {
    if let Some(r) = ABIERTO_MAC.lock().ok().and_then(|mut g| g.take()) {
        return Some(r);
    }
    let dir = std::env::current_dir().unwrap_or_default();
    archivo_de_args(std::env::args(), &dir)
}

/// Abre un enlace en el navegador del sistema (solo https, para no ejecutar nada raro).
#[tauri::command]
fn abrir_enlace(url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("solo https".into());
    }
    #[cfg(target_os = "linux")]
    let r = std::process::Command::new("xdg-open").arg(&url).spawn();
    #[cfg(target_os = "windows")]
    let r = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", &url]).spawn();
    #[cfg(target_os = "macos")]
    let r = std::process::Command::new("open").arg(&url).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

fn main() {
    let app = tauri::Builder::default()
        // tiene que ir el primero: si ya hay una ventana abierta, le pasa el archivo y se cierra esta
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            if let Some(f) = archivo_de_args(args, Path::new(&cwd)) {
                let _ = app.emit("abrir-archivo", f);
            }
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![archivo_inicial, abrir_enlace])
        .build(tauri::generate_context!())
        .expect("error al arrancar Nata PDF");

    app.run(|_app, _evento| {
        // Mac: el Finder manda el archivo con este evento (al arrancar o con la app ya abierta)
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = &_evento {
            if let Some(p) = urls.iter().find_map(|u| u.to_file_path().ok()) {
                let ruta = ruta_absoluta(&p);
                if let Ok(mut g) = ABIERTO_MAC.lock() {
                    *g = Some(ruta.clone());
                }
                let _ = _app.emit("abrir-archivo", ruta);
            }
        }
    });
}
