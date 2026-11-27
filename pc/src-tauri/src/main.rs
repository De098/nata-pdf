// Nata PDF para PC (Tauri 2). Muestra la web compartida (../../web) y le pasa el archivo que llegó por
// argumentos (doble clic o «Abrir con» en el sistema). Todo lo demás lo hace la web con los plugins dialog y fs.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::Path;

/// Primer argumento que sea un archivo existente (PDF o imagen). La web lo pide al arrancar con «archivo_inicial».
#[tauri::command]
fn archivo_inicial() -> Option<String> {
    std::env::args()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .find(|a| Path::new(a).is_file())
        .map(|a| {
            // ruta absoluta, para que la lista de recientes pueda volver a abrirlo
            std::fs::canonicalize(&a)
                .map(|p| p.to_string_lossy().trim_start_matches(r"\\?\").to_string())
                .unwrap_or(a)
        })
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
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![archivo_inicial, abrir_enlace])
        .run(tauri::generate_context!())
        .expect("error al arrancar Nata PDF");
}
