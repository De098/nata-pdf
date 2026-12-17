// Nata PDF para PC (Tauri 2). Muestra la web compartida (../../web) y le pasa el archivo que llegó desde fuera:
// - Linux y Windows: por argumentos (doble clic o «Abrir con»).
// - Mac: por el evento «Opened» (el Finder no pasa argumentos).
// - Con la app ya abierta, otro doble clic manda el archivo a la ventana que ya está (single-instance); si esa está trabajando
//   (OCR, mejorar letras…), la web lo abre en otra ventana. Abrir la app otra vez desde el menú saca una ventana nueva vacía.
// - Desde una pestaña se puede sacar el documento a una ventana nueva (ventana_nueva), p. ej. para tenerlo en otro monitor,
//   también arrastrándola: soltada sobre el documento, la ventana nueva se pone al lado; en la barra de pestañas
//   de otra ventana de la app, pasa a esa (donde_suelta, pasar_a_ventana).
// Todo lo demás lo hace la web con los plugins dialog y fs.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use tauri::{Emitter, Manager};

/// Número de la siguiente ventana extra (sus etiquetas son «v1», «v2»…; la de siempre es «main»).
static CONT_VENTANAS: AtomicUsize = AtomicUsize::new(0);

/// Archivo recibido por el evento «Opened» del Mac antes de que la web lo pida.
static ABIERTO_MAC: Mutex<Option<String>> = Mutex::new(None);

/// Archivos que llegan de fuera antes de que la web de la ventana principal esté lista para recibirlos (al abrir varios a la
/// vez desde el explorador, cada uno arranca la app por su cuenta). .0 = la web ya escucha; .1 = los que llegaron antes.
static PENDIENTES: Mutex<(bool, Vec<String>)> = Mutex::new((false, Vec::new()));

/// La web ya escucha «abrir-archivo»: devuelve los archivos que llegaron antes. No se vacía la lista: si la página se recarga
/// al arrancar (desplazamiento_en_la_pagina) los vuelve a pedir, y abrir uno ya abierto solo activa su pestaña.
#[tauri::command]
fn archivos_pendientes() -> Vec<String> {
    PENDIENTES.lock().map(|mut g| {
        g.0 = true;
        g.1.clone()
    }).unwrap_or_default()
}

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

/// Título de cada ventana: «Nata PDF» y, en Linux, tantos «unidores de palabra» invisibles (U+2060) como su número
/// («v3» → 3). Así, en Sway, que no sabe nada de las etiquetas de Tauri, se distingue qué ventana es cuál (ver sway_ventanas).
fn titulo(etiqueta: &str) -> String {
    #[cfg(target_os = "linux")]
    if let Some(n) = etiqueta.strip_prefix('v').and_then(|n| n.parse::<usize>().ok()) {
        return format!("Nata PDF{}", "\u{2060}".repeat(n));
    }
    let _ = etiqueta;
    "Nata PDF".into()
}

/// Dónde se ha soltado una pestaña arrastrada (lo calcula donde_suelta, o la web si se soltó encima de su propio documento).
/// destino: otra ventana de la app en cuya barra de pestañas se soltó (la pestaña se junta con las suyas);
/// junto + lado: se soltó encima del documento de esa ventana → la ventana nueva se pone a su lado
///   («izquierda», «derecha» o «abajo»): en Sway e i3 partiéndola en dos; en Windows, X11 y Mac repartiéndose su sitio;
/// salida: en Sway e i3, el monitor (la ventana nueva se abre allí);
/// x, y: punto de la pantalla en píxeles reales (X11, Windows, Mac) para poner allí la ventana nueva.
#[derive(serde::Serialize, serde::Deserialize, Default)]
struct Lugar {
    destino: Option<String>,
    junto: Option<String>,
    lado: Option<String>,
    salida: Option<String>,
    x: Option<f64>,
    y: Option<f64>,
}

/// De qué lado va la ventana nueva según dónde cae el puntero en el documento (nx, ny de 0 a 1).
/// Igual que ladoDe() de web/pestanas.js: tercio izquierdo → izquierda; abajo en medio → abajo; el resto → derecha.
fn lado_de(nx: f64, ny: f64) -> &'static str {
    if nx < 0.35 {
        "izquierda"
    } else if ny > 0.75 && nx < 0.65 {
        "abajo"
    } else {
        "derecha"
    }
}

/// Gestores de ventanas en mosaico con los que se habla por su orden (swaymsg / i3-msg; los dos entienden lo mismo).
#[cfg(target_os = "linux")]
#[derive(Clone, Copy, PartialEq)]
enum Mosaico {
    Sway,
    I3,
}

/// Wayland sin Sway (GNOME, KDE…): la app no sabe dónde está el ratón ni puede colocar sus ventanas.
fn wayland_sin_mosaico() -> bool {
    let x11 = std::env::var("GDK_BACKEND").map_or(false, |b| b.starts_with("x11"));
    cfg!(target_os = "linux") && std::env::var_os("WAYLAND_DISPLAY").is_some() && !x11 && std::env::var_os("SWAYSOCK").is_none()
}

#[cfg(target_os = "linux")]
fn mosaico() -> Option<Mosaico> {
    if std::env::var_os("SWAYSOCK").is_some() {
        return Some(Mosaico::Sway);
    }
    if wayland_sin_mosaico() || std::env::var_os("DISPLAY").is_none() {
        return None;
    }
    // i3 (X11): i3-msg encuentra su enchufe solo; si no responde, no es i3
    let ok = std::process::Command::new("i3-msg").args(["-t", "get_version"]).output().map_or(false, |o| o.status.success());
    ok.then_some(Mosaico::I3)
}

/// Ejecuta swaymsg o i3-msg y devuelve su JSON (None si falla).
#[cfg(target_os = "linux")]
fn wm(m: Mosaico, args: &[&str]) -> Option<serde_json::Value> {
    let prog = if m == Mosaico::Sway { "swaymsg" } else { "i3-msg" };
    let out = std::process::Command::new(prog).args(args).output().ok()?;
    if !out.status.success() {
        return None;
    }
    serde_json::from_slice(&out.stdout).ok()
}

/// Una ventana de la app según Sway o i3: etiqueta sacada del título, número del contenedor, rectángulos y estado.
#[cfg(target_os = "linux")]
struct VentanaWm {
    etiqueta: String,
    id: u64,
    rect: serde_json::Value,
    wrect: serde_json::Value,
    visible: bool,
    flotante: bool,
}

/// Ventanas de esta app. En Sway se reconocen por el proceso; en i3 (que no da el proceso) por el título «Nata PDF»
/// más sus caracteres invisibles. Se ven si su escritorio está a la vista (y en Sway, si además no está tapada).
#[cfg(target_os = "linux")]
fn wm_ventanas(m: Mosaico) -> Vec<VentanaWm> {
    let Some(arbol) = wm(m, &["-t", "get_tree"]) else { return Vec::new() };
    let visibles: Vec<String> = wm(m, &["-t", "get_workspaces"])
        .and_then(|w| w.as_array().cloned())
        .unwrap_or_default()
        .iter()
        .filter(|w| w["visible"].as_bool() == Some(true))
        .filter_map(|w| w["name"].as_str().map(String::from))
        .collect();
    struct Ctx<'a> {
        m: Mosaico,
        pid: u64,
        visibles: &'a [String],
        l: Vec<VentanaWm>,
    }
    fn recorrer(n: &serde_json::Value, c: &mut Ctx, esc_visible: bool, flotante: bool) {
        let esc_visible = if n["type"].as_str() == Some("workspace") {
            n["name"].as_str().map_or(false, |s| c.visibles.iter().any(|v| v == s))
        } else {
            esc_visible
        };
        if let Some(nombre) = n["name"].as_str() {
            let es_nuestra = match c.m {
                Mosaico::Sway => n["pid"].as_u64() == Some(c.pid),
                Mosaico::I3 => n["window"].as_u64().is_some() && nombre.trim_end_matches('\u{2060}') == "Nata PDF",
            };
            if es_nuestra {
                let k = nombre.matches('\u{2060}').count();
                c.l.push(VentanaWm {
                    etiqueta: if k == 0 { "main".to_string() } else { format!("v{k}") },
                    id: n["id"].as_u64().unwrap_or(0),
                    rect: n["rect"].clone(),
                    wrect: n["window_rect"].clone(),
                    visible: esc_visible && n["visible"].as_bool().unwrap_or(true),
                    flotante,
                });
            }
        }
        for (clave, flot) in [("nodes", flotante), ("floating_nodes", true)] {
            if let Some(hijos) = n[clave].as_array() {
                for h in hijos {
                    recorrer(h, c, esc_visible, flot);
                }
            }
        }
    }
    let mut c = Ctx { m, pid: std::process::id() as u64, visibles: &visibles, l: Vec::new() };
    recorrer(&arbol, &mut c, false, false);
    c.l
}

#[cfg(target_os = "linux")]
fn num(v: &serde_json::Value, k: &str) -> f64 {
    v[k].as_f64().unwrap_or(0.0)
}

#[cfg(target_os = "linux")]
fn dentro(r: &serde_json::Value, x: f64, y: f64) -> bool {
    x >= num(r, "x") && y >= num(r, "y") && x < num(r, "x") + num(r, "width") && y < num(r, "y") + num(r, "height")
}

/// Sway e i3: con el punto de la ventana donde se soltó (fx, fy = fracción de su ancho y alto, fuera de 0..1 porque
/// se soltó fuera) mira si cae en otra ventana de la app (en su barra de pestañas → juntar; en su documento → al lado)
/// o, si no, en qué monitor. barra: alto de la barra de pestañas en las unidades del gestor.
#[cfg(target_os = "linux")]
fn lugar_mosaico(m: Mosaico, etiqueta: &str, fx: f64, fy: f64, barra: f64) -> Option<Lugar> {
    let ventanas = wm_ventanas(m);
    let yo = ventanas.iter().find(|v| v.etiqueta == etiqueta)?;
    let x = num(&yo.rect, "x") + num(&yo.wrect, "x") + fx * num(&yo.wrect, "width");
    let y = num(&yo.rect, "y") + num(&yo.wrect, "y") + fy * num(&yo.wrect, "height");
    let mut lugar = Lugar::default();
    if let Some(o) = ventanas.iter().find(|v| v.etiqueta != etiqueta && v.visible && dentro(&v.rect, x, y)) {
        let (cx, cy) = (num(&o.rect, "x") + num(&o.wrect, "x"), num(&o.rect, "y") + num(&o.wrect, "y"));
        let (cw, ch) = (num(&o.wrect, "width").max(1.0), num(&o.wrect, "height"));
        if y < cy + barra {
            lugar.destino = Some(o.etiqueta.clone());
        } else if !o.flotante {
            lugar.junto = Some(o.etiqueta.clone());
            lugar.lado = Some(lado_de((x - cx) / cw, (y - cy - barra) / (ch - barra).max(1.0)).into());
        }
        if lugar.destino.is_some() || lugar.junto.is_some() {
            return Some(lugar);
        }
    }
    let salidas = wm(m, &["-t", "get_outputs"])?;
    lugar.salida = salidas
        .as_array()?
        .iter()
        .find(|o| o["active"].as_bool().unwrap_or(false) && dentro(&o["rect"], x, y))
        .and_then(|o| o["name"].as_str().map(String::from));
    Some(lugar)
}

/// La web ha soltado una pestaña fuera de la ventana: ¿encima de otra ventana de la app o en qué sitio de la pantalla?
/// barra: alto de la barra de pestañas en píxeles de la web (lo de arriba de una ventana que cuenta para juntar).
/// - Sway e i3: con su árbol de ventanas (Wayland no da la posición del ratón en la pantalla).
/// - Otro Wayland (GNOME…): no se puede saber; la ventana nueva la coloca el escritorio.
/// - X11, Windows y Mac: con la posición del ratón y la de cada ventana.
#[tauri::command]
async fn donde_suelta(app: tauri::AppHandle, window: tauri::WebviewWindow, fx: f64, fy: f64, barra: f64) -> Lugar {
    #[cfg(target_os = "linux")]
    if let Some(m) = mosaico() {
        // Sway mide en píxeles lógicos (los de la web); i3, en reales
        let b = if m == Mosaico::Sway { barra } else { barra * window.scale_factor().unwrap_or(1.0) };
        if let Some(l) = lugar_mosaico(m, window.label(), fx, fy, b) {
            return l;
        }
    }
    if wayland_sin_mosaico() {
        return Lugar::default();
    }
    let _ = (fx, fy);
    let Ok(c) = app.cursor_position() else { return Lugar::default() };
    let mut lugar = Lugar { x: Some(c.x), y: Some(c.y), ..Default::default() };
    for (etiqueta, w) in app.webview_windows() {
        if etiqueta == window.label() || !w.is_visible().unwrap_or(false) || w.is_minimized().unwrap_or(false) {
            continue;
        }
        let (Ok(p), Ok(t)) = (w.outer_position(), w.outer_size()) else { continue };
        if c.x >= p.x as f64 && c.y >= p.y as f64 && c.x < p.x as f64 + t.width as f64 && c.y < p.y as f64 + t.height as f64 {
            let (Ok(ip), Ok(is)) = (w.inner_position(), w.inner_size()) else { continue };
            let b = barra * w.scale_factor().unwrap_or(1.0);
            if c.y < ip.y as f64 + b {
                lugar.destino = Some(etiqueta);
            } else {
                let nx = (c.x - ip.x as f64) / (is.width as f64).max(1.0);
                let ny = (c.y - ip.y as f64 - b) / (is.height as f64 - b).max(1.0);
                lugar.junto = Some(etiqueta);
                lugar.lado = Some(lado_de(nx, ny).into());
            }
            break;
        }
    }
    lugar
}

/// Pasa el archivo «ruta» (de una pestaña arrastrada) a la ventana «ventana», que lo abre en una pestaña suya.
#[tauri::command]
fn pasar_a_ventana(app: tauri::AppHandle, ventana: String, ruta: String) -> Result<(), String> {
    let w = app.get_webview_window(&ventana).ok_or("no existe")?;
    app.emit("abrir-archivo", serde_json::json!({ "ventana": ventana, "ruta": ruta })).map_err(|e| e.to_string())?;
    let _ = w.unminimize();
    let _ = w.set_focus();
    Ok(())
}

/// Windows, X11 sin i3 y Mac: la ventana «w» y la nueva se reparten el sitio que ocupa «w» (si estaba maximizada,
/// la pantalla entera), como al encajar ventanas a un lado. Devuelve posición y tamaño interior para la nueva.
fn repartir(w: &tauri::WebviewWindow, lado: &str) -> Option<(tauri::PhysicalPosition<i32>, tauri::PhysicalSize<u32>)> {
    let (p, t, it) = (w.outer_position().ok()?, w.outer_size().ok()?, w.inner_size().ok()?);
    // lo que ocupan bordes y barra de título, para pasar de tamaño exterior a interior
    let (dw, dh) = (t.width.saturating_sub(it.width) as i32, t.height.saturating_sub(it.height) as i32);
    let (x, y, an, al) = (p.x, p.y, t.width as i32, t.height as i32);
    // (x, y, ancho, alto) exteriores de la vieja y de la nueva
    let (vieja, nueva) = match lado {
        "izquierda" => ((x + an / 2, y, an - an / 2, al), (x, y, an / 2, al)),
        "abajo" => ((x, y, an, al / 2), (x, y + al / 2, an, al - al / 2)),
        _ => ((x, y, an / 2, al), (x + an / 2, y, an - an / 2, al)),
    };
    let interior = |r: (i32, i32, i32, i32)| tauri::PhysicalSize::new((r.2 - dw).max(200) as u32, (r.3 - dh).max(200) as u32);
    let _ = w.unmaximize();
    let _ = w.set_position(tauri::PhysicalPosition::new(vieja.0, vieja.1));
    let _ = w.set_size(interior(vieja));
    Some((tauri::PhysicalPosition::new(nueva.0, nueva.1), interior(nueva)))
}

/// Abre una ventana nueva de la app con el archivo «ruta» (la web lo saca de su pestaña), o vacía si no hay ruta.
/// El archivo va en un guion que se ejecuta antes que la web (window.__NATA_ARCHIVO), así sobrevive a la recarga
/// de desplazamiento_en_la_pagina y la ventana nueva no vuelve a abrir el archivo de los argumentos del arranque.
/// «lugar» (si la pestaña se arrastró): con junto + lado, al lado de esa ventana (Sway e i3 la parten en dos);
/// con salida, en ese monitor; con x, y, con la barra de pestañas bajo el ratón. En GNOME y otros Wayland,
/// donde la ponga el escritorio.
/// Va «async» a propósito: crear una ventana desde una orden síncrona se queda colgado en Windows.
#[tauri::command]
async fn ventana_nueva(app: tauri::AppHandle, ruta: Option<String>, lugar: Option<Lugar>) -> Result<(), String> {
    if ruta.as_deref().is_some_and(|r| !Path::new(r).is_file()) {
        return Err("no existe".into());
    }
    let lugar = lugar.unwrap_or_default();
    let mut al_lado = lugar.junto.as_deref().zip(lugar.lado.as_deref());
    #[cfg(target_os = "linux")]
    let mut mover_izquierda: Option<Mosaico> = None;
    #[cfg(target_os = "linux")]
    if let Some(m) = mosaico() {
        if let Some((junto, lado)) = al_lado {
            // se parte esa ventana: la nueva se crea detrás de ella dentro del mismo hueco (a la derecha o debajo)
            if let Some(v) = wm_ventanas(m).into_iter().find(|v| v.etiqueta == junto && !v.flotante) {
                let partir = if lado == "abajo" { "split v" } else { "split h" };
                let orden = format!("[con_id={}] focus; {partir}", v.id);
                let _ = wm(m, &[orden.as_str()]);
                if lado == "izquierda" {
                    mover_izquierda = Some(m);
                }
            }
        } else if let Some(s) = &lugar.salida {
            // Sway e i3 abren las ventanas nuevas en el monitor que tiene el foco
            let orden = format!("focus output \"{}\"", s.replace('"', ""));
            let _ = wm(m, &[orden.as_str()]);
        }
        al_lado = None;   // ya lo coloca el gestor de ventanas
    }
    if wayland_sin_mosaico() {
        al_lado = None;   // GNOME y compañía: la ventana sale donde quiera el escritorio
    }
    let etiqueta = format!("v{}", CONT_VENTANAS.fetch_add(1, Ordering::SeqCst) + 1);
    let guion = format!("window.__NATA_ARCHIVO = {};", serde_json::to_string(&ruta).map_err(|e| e.to_string())?);
    let sitio = al_lado.and_then(|(junto, lado)| app.get_webview_window(junto).and_then(|w| repartir(&w, lado)));
    let con_punto = lugar.x.is_some() && lugar.y.is_some() && lugar.junto.is_none();
    let w = tauri::WebviewWindowBuilder::new(&app, &etiqueta, tauri::WebviewUrl::App("index.html".into()))
        .title(titulo(&etiqueta))
        .inner_size(1280.0, 800.0)
        .min_inner_size(480.0, 480.0)
        .visible(!con_punto && sitio.is_none())
        .initialization_script(&guion)
        .build()
        .map_err(|e| e.to_string())?;
    if let Some((pos, tam)) = sitio {
        let _ = w.set_position(pos);
        let _ = w.set_size(tam);
        let _ = w.show();
    } else if con_punto {
        // como en los navegadores: la barra de pestañas de la ventana nueva queda debajo del ratón
        let (x, y) = (lugar.x.unwrap_or(0.0), lugar.y.unwrap_or(0.0));
        let f = w.scale_factor().unwrap_or(1.0);
        let _ = w.set_position(tauri::PhysicalPosition::new((x - 160.0 * f) as i32, (y - 20.0 * f) as i32));
        let _ = w.show();
    }
    #[cfg(target_os = "linux")]
    let _ = w.with_webview(|v| desplazamiento_en_la_pagina(&v.inner()));
    let _ = w.set_focus();
    #[cfg(target_os = "linux")]
    if let Some(m) = mover_izquierda {
        // a la izquierda: la nueva sale a la derecha y, en cuanto el gestor la tiene, se pasa al otro lado
        std::thread::spawn(move || {
            for _ in 0..40 {
                std::thread::sleep(std::time::Duration::from_millis(50));
                if let Some(v) = wm_ventanas(m).into_iter().find(|v| v.etiqueta == etiqueta) {
                    let orden = format!("[con_id={}] move left", v.id);
                    let _ = wm(m, &[orden.as_str()]);
                    break;
                }
            }
        });
    }
    Ok(())
}

/// Abre un enlace en el navegador del sistema (solo https, para no ejecutar nada raro).
#[tauri::command]
fn abrir_enlace(url: String) -> Result<(), String> {
    // solo webs y correos (los enlaces de los PDF): nada de file:, javascript: ni programas
    let minus = url.to_ascii_lowercase();
    if !(minus.starts_with("https://") || minus.starts_with("http://") || minus.starts_with("mailto:")) || url.chars().any(|c| c.is_control()) {
        return Err("solo https, http o mailto".into());
    }
    #[cfg(target_os = "linux")]
    let r = std::process::Command::new("xdg-open").arg(&url).spawn();
    #[cfg(target_os = "windows")]
    let r = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", &url]).spawn();
    #[cfg(target_os = "macos")]
    let r = std::process::Command::new("open").arg(&url).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

// ─── Contraseñas (solo PC, con qpdf metido en el programa) ───────────────────────────
// La web manda el PDF como cuerpo binario de invoke() y la contraseña/opciones en cabeceras,
// en hexadecimal de su UTF-8 (las cabeceras solo admiten ASCII y la contraseña puede llevar «ñ»).
// Errores que ve la web: "claveMala", "danado", "sinDatos" o el texto de qpdf.

use tauri::ipc::{InvokeBody, Request, Response};

fn cuerpo<'a>(req: &'a Request<'_>) -> Result<&'a [u8], String> {
    match req.body() {
        InvokeBody::Raw(b) => Ok(b),
        _ => Err("sinDatos".into()),
    }
}

/// Cabecera en hexadecimal → texto (vacío si no viene).
fn cabecera(req: &Request<'_>, nombre: &str) -> Result<String, String> {
    let h = req.headers().get(nombre).and_then(|v| v.to_str().ok()).unwrap_or("");
    if h.len() % 2 != 0 {
        return Err("sinDatos".into());
    }
    let bytes = (0..h.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&h[i..i + 2], 16))
        .collect::<Result<Vec<u8>, _>>()
        .map_err(|_| "sinDatos".to_string())?;
    String::from_utf8(bytes).map_err(|_| "sinDatos".into())
}

fn error_qpdf(e: qpdf::QPdfError) -> String {
    match e.error_code() {
        qpdf::QPdfErrorCode::InvalidPassword => "claveMala".into(),
        qpdf::QPdfErrorCode::DamagedPdf => "danado".into(),
        _ => e.to_string(),
    }
}

/// ¿Hay que pintar las imágenes de los PDF por el camino lento (sin ImageBitmap)? Solo con gráficas Intel antiguas (hasta
/// Haswell / Bay Trail, las del controlador «crocus» de Mesa): con la Intel HD 4000 del i3 y WebKitGTK 2.52 las imágenes
/// ya pintadas salían mal en las páginas siguientes (10-dic). En el resto el camino lento solo frena: cada página escaneada
/// paraba la ventana el doble de tiempo (17-dic). Si no se puede saber qué gráfica hay, por si acaso, sí. La web lo mira
/// en visor.js (opcionesPdfjs).
#[tauri::command]
fn grafica_antigua() -> bool {
    // Mac (WebKit): como hasta ahora. Windows (WebView2) ni lo mira: allí la web no va por «tauri:»
    if !cfg!(target_os = "linux") {
        return cfg!(target_os = "macos");
    }
    let leer = |p: std::path::PathBuf| {
        std::fs::read_to_string(p).ok().and_then(|s| u32::from_str_radix(s.trim().trim_start_matches("0x"), 16).ok())
    };
    let Ok(dir) = std::fs::read_dir("/sys/class/drm") else { return true };
    let mut alguna = false;
    for e in dir.flatten() {
        let n = e.file_name().to_string_lossy().to_string();
        if !n.starts_with("card") || n.contains('-') {
            continue; // card1-HDMI-A-1… son salidas, no gráficas
        }
        let (Some(fab), Some(id)) = (leer(e.path().join("device/vendor")), leer(e.path().join("device/device"))) else {
            continue;
        };
        alguna = true;
        // Intel: hasta Haswell los números van por debajo de 0x1600 (Broadwell); 0x2xxx y 0xA0xx son aún más viejas
        if fab == 0x8086 && (id < 0x1600 || (0x2000..0x3000).contains(&id) || (0xA000..0xA100).contains(&id)) {
            return true;
        }
    }
    !alguna
}

/// Permisos de un PDF cifrado (los bits de /P del diccionario /Encrypt).
#[derive(serde::Serialize)]
struct Permisos {
    imprimir: bool,
    imprimir_bien: bool,
    modificar: bool,
    copiar: bool,
    anotar: bool,
    formularios: bool,
    accesibilidad: bool,
    montar: bool,
}

/// ¿Está cifrado? Si lo está, devuelve sus permisos (hace falta la contraseña en «x-clave»);
/// si no lo está, null.
#[tauri::command]
async fn pdf_permisos(request: Request<'_>) -> Result<Option<Permisos>, String> {
    let datos = cuerpo(&request)?;
    let clave = cabecera(&request, "x-clave")?;
    let doc = qpdf::QPdf::read_from_memory_encrypted(datos, &clave).map_err(error_qpdf)?;
    if !doc.is_encrypted() {
        return Ok(None);
    }
    let p = doc
        .get_trailer()
        .and_then(|t| t.get("/Encrypt"))
        .map(qpdf::QPdfDictionary::from)
        .and_then(|e| e.get("/P"))
        .map(|p| qpdf::QPdfScalar::from(p).as_i64())
        .unwrap_or(-1);
    let bit = |n: u32| p & (1i64 << (n - 1)) != 0;
    Ok(Some(Permisos {
        imprimir: bit(3),
        imprimir_bien: bit(3) && bit(12),
        modificar: bit(4),
        copiar: bit(5),
        anotar: bit(6),
        formularios: bit(6) || bit(9),
        accesibilidad: bit(10),
        montar: bit(4) || bit(11),
    }))
}

/// Quita la contraseña: devuelve el mismo PDF sin cifrar (contraseña en «x-clave»).
#[tauri::command]
async fn pdf_descifrar(request: Request<'_>) -> Result<Response, String> {
    let datos = cuerpo(&request)?;
    let clave = cabecera(&request, "x-clave")?;
    let doc = qpdf::QPdf::read_from_memory_encrypted(datos, &clave).map_err(error_qpdf)?;
    let limpio = doc.writer().preserve_encryption(false).write_to_memory().map_err(error_qpdf)?;
    Ok(Response::new(limpio))
}

/// Opciones de cifrado que manda la web (JSON en «x-opciones»). Los permisos que falten se dan por permitidos.
#[derive(serde::Deserialize)]
#[serde(default)]
struct OpcCifrar {
    clave: String,         // contraseña para abrir
    clave_dueno: String,   // contraseña para cambiar permisos (vacía = la misma que «clave»)
    imprimir: bool,
    imprimir_bien: bool,
    modificar: bool,
    copiar: bool,
    anotar: bool,
    formularios: bool,
    montar: bool,
}
impl Default for OpcCifrar {
    fn default() -> Self {
        OpcCifrar {
            clave: String::new(),
            clave_dueno: String::new(),
            imprimir: true,
            imprimir_bien: true,
            modificar: true,
            copiar: true,
            anotar: true,
            formularios: true,
            montar: true,
        }
    }
}

/// Pone contraseña (AES-256) a un PDF sin cifrar. El PDF tiene que llegar ya descifrado.
#[tauri::command]
async fn pdf_cifrar(request: Request<'_>) -> Result<Response, String> {
    let datos = cuerpo(&request)?;
    let o: OpcCifrar = serde_json::from_str(&cabecera(&request, "x-opciones")?).map_err(|_| "sinDatos".to_string())?;
    if o.clave.is_empty() && o.clave_dueno.is_empty() {
        return Err("sinDatos".into());
    }
    let dueno = if o.clave_dueno.is_empty() { o.clave.clone() } else { o.clave_dueno.clone() };
    let doc = qpdf::QPdf::read_from_memory(datos).map_err(error_qpdf)?;
    let cifrado = doc
        .writer()
        .preserve_encryption(false)
        .encryption_params(qpdf::EncryptionParams::R6(qpdf::EncryptionParamsR6 {
            user_password: o.clave,
            owner_password: dueno,
            allow_accessibility: true, // los lectores de pantalla siempre pueden leerlo
            allow_extract: o.copiar,
            allow_assemble: o.montar,
            allow_annotate_and_form: o.anotar,
            allow_form_filling: o.formularios,
            allow_modify_other: o.modificar,
            allow_print: if !o.imprimir {
                qpdf::PrintPermission::None
            } else if !o.imprimir_bien {
                qpdf::PrintPermission::Low
            } else {
                qpdf::PrintPermission::Full
            },
            encrypt_metadata: true,
        }))
        .write_to_memory()
        .map_err(error_qpdf)?;
    Ok(Response::new(cifrado))
}

/// Repara un PDF dañado: qpdf lo lee rehaciendo lo que haga falta (índice roto o que falta, longitudes
/// de los streams mal puestas, final cortado…) y lo vuelve a escribir entero, con un índice nuevo.
/// Devuelve un byte delante del PDF: 1 si qpdf ha tenido que arreglar algo (avisos al leer o al escribir), 0 si no.
/// Si está cifrado se deja cifrado igual (los que piden contraseña para abrir dan "claveMala").
#[tauri::command]
async fn pdf_reparar(request: Request<'_>) -> Result<Response, String> {
    let datos = cuerpo(&request)?;
    let doc = qpdf::QPdf::read_from_memory(datos).map_err(error_qpdf)?;
    if doc.get_num_pages().map_err(error_qpdf)? == 0 {
        return Err("sinPaginas".into());
    }
    let avisos_leer = doc.more_warnings();
    let pdf = doc.writer().write_to_memory().map_err(error_qpdf)?;
    let avisos = avisos_leer || doc.more_warnings();
    let mut salida = Vec::with_capacity(pdf.len() + 1);
    salida.push(u8::from(avisos));
    salida.extend_from_slice(&pdf);
    Ok(Response::new(salida))
}

/// Linux (WebKitGTK): las zonas con barra de desplazamiento (el documento) se mueven en un hilo aparte del de la página.
/// Al bajar deprisa con Av Pág los dos se descuadraban: la página creía estar en la 68 y pintaba allí, la pantalla seguía
/// en la 62 (sin pintar: todo gris) y con un toque de rueda saltaba de golpe a la 62 (5-dic, torre; lo mismo que las
/// páginas que no salían en el i7). Se apaga ese hilo aparte: el desplazamiento lo lleva la propia página y no se descuadra.
/// Las funciones se buscan al arrancar (son de WebKitGTK 2.42 en adelante): con uno más viejo no se toca nada.
/// OJO (5-dic, probado en WebKitGTK 2.54): el ajuste solo vale para las páginas que se cargan DESPUÉS de cambiarlo, y aquí
/// la página ya ha empezado a cargar; por eso, si se ha cambiado, se recarga (el archivo de la línea de órdenes se vuelve
/// a leer en archivo_inicial, no se pierde).
#[cfg(target_os = "linux")]
fn desplazamiento_en_la_pagina(v: &webkit2gtk::WebView) {
    use std::ffi::{c_char, c_int, c_void, CStr};
    use webkit2gtk::glib::object::ObjectType;
    use webkit2gtk::WebViewExt;
    extern "C" {
        fn dlsym(h: *mut c_void, nombre: *const c_char) -> *mut c_void;
    }
    let Some(ajustes) = v.settings() else { return };
    unsafe {
        let f = |n: &CStr| dlsym(std::ptr::null_mut(), n.as_ptr());   // RTLD_DEFAULT
        let (todas, largo, una, id, poner, soltar) = (
            f(c"webkit_settings_get_all_features"),
            f(c"webkit_feature_list_get_length"),
            f(c"webkit_feature_list_get"),
            f(c"webkit_feature_get_identifier"),
            f(c"webkit_settings_set_feature_enabled"),
            f(c"webkit_feature_list_unref"),
        );
        if [todas, largo, una, id, poner, soltar].iter().any(|p| p.is_null()) {
            return;
        }
        let todas: extern "C" fn() -> *mut c_void = std::mem::transmute(todas);
        let largo: extern "C" fn(*mut c_void) -> usize = std::mem::transmute(largo);
        let una: extern "C" fn(*mut c_void, usize) -> *mut c_void = std::mem::transmute(una);
        let id: extern "C" fn(*mut c_void) -> *const c_char = std::mem::transmute(id);
        let poner: extern "C" fn(*mut c_void, *mut c_void, c_int) = std::mem::transmute(poner);
        let soltar: extern "C" fn(*mut c_void) = std::mem::transmute(soltar);
        let lista = todas();
        if lista.is_null() {
            return;
        }
        let mut cambiado = false;
        for i in 0..largo(lista) {
            let cosa = una(lista, i);
            if cosa.is_null() || id(cosa).is_null() {
                continue;
            }
            if CStr::from_ptr(id(cosa)).to_bytes() == b"AsyncOverflowScrolling" {
                poner(ajustes.as_ptr() as *mut c_void, cosa, 0);
                cambiado = true;
            }
        }
        soltar(lista);
        if cambiado {
            v.reload();
        }
    }
}

fn main() {
    // Linux (WebKitGTK): con el driver propietario de NVIDIA el pintado por DMABUF tarda en arrancar y deja la ventana
    // en blanco un rato; ahí se quita. Con Intel o AMD NO: sin DMABUF WebKit no usa la gráfica y lo pinta todo con la CPU
    // (en un portátil con la CPU frenada, desplazarse y hacer zoom van a tirones). Si alguien lo ha puesto a mano, se respeta.
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none()
        && std::path::Path::new("/proc/driver/nvidia/version").exists()
    {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
    let app = tauri::Builder::default()
        // tiene que ir el primero: si ya hay una ventana abierta, le pasa el archivo y se cierra esta
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            let archivo = archivo_de_args(args, Path::new(&cwd));
            // la web aún está arrancando: el archivo se guarda para cuando lo pida (y otro clic en el icono no abre otra ventana)
            if let Ok(mut g) = PENDIENTES.lock() {
                if !g.0 {
                    g.1.extend(archivo);
                    return;
                }
            }
            let Some(archivo) = archivo else {
                // abierta otra vez desde el menú, sin archivo: ventana nueva (para trabajar con varios documentos a la vez)
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = ventana_nueva(app, None, None).await;
                });
                return;
            };
            // con varias ventanas, el archivo va a UNA: la que tiene el foco, si no la principal, si no cualquiera
            // (el aviso llega a todas; cada web mira si «ventana» es la suya)
            let ventanas = app.webview_windows();
            let w = ventanas
                .values()
                .find(|w| w.is_focused().unwrap_or(false))
                .or_else(|| ventanas.get("main"))
                .or_else(|| ventanas.values().next());
            let Some(w) = w else { return };
            let _ = app.emit("abrir-archivo", serde_json::json!({ "ventana": w.label(), "ruta": archivo }));
            let _ = w.unminimize();
            let _ = w.set_focus();
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|_app| {
            #[cfg(target_os = "linux")]
            if let Some(w) = _app.get_webview_window("main") {
                let _ = w.with_webview(|v| desplazamiento_en_la_pagina(&v.inner()));
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![archivo_inicial, archivos_pendientes, grafica_antigua, ventana_nueva, donde_suelta, pasar_a_ventana, abrir_enlace, pdf_permisos, pdf_descifrar, pdf_cifrar, pdf_reparar])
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
                // a la principal; si se ha cerrado (sus pestañas se pasaron a otra ventana), a cualquier otra
                let ventanas = _app.webview_windows();
                let destino = if ventanas.contains_key("main") { Some("main".to_string()) } else { ventanas.keys().next().cloned() };
                if let Some(v) = destino {
                    let _ = _app.emit("abrir-archivo", serde_json::json!({ "ventana": v, "ruta": ruta }));
                }
            }
        }
    });
}
