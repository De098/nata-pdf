// Nata PDF para PC (Tauri 2). Muestra la web compartida (../../web) y le pasa el archivo que llegó desde fuera:
// - Linux y Windows: por argumentos (doble clic o «Abrir con»).
// - Mac: por el evento «Opened» (el Finder no pasa argumentos).
// - Con la app ya abierta, otro doble clic no abre una segunda ventana: el archivo va a la que ya está (single-instance).
// - Desde una pestaña se puede sacar el documento a una ventana nueva (ventana_nueva), p. ej. para tenerlo en otro monitor.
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

/// Abre una ventana nueva de la app con el archivo «ruta» (la web lo saca de su pestaña).
/// El archivo va en un guion que se ejecuta antes que la web (window.__NATA_ARCHIVO), así sobrevive a la recarga
/// de desplazamiento_en_la_pagina y la ventana nueva no vuelve a abrir el archivo de los argumentos del arranque.
/// Va «async» a propósito: crear una ventana desde una orden síncrona se queda colgado en Windows.
#[tauri::command]
async fn ventana_nueva(app: tauri::AppHandle, ruta: String) -> Result<(), String> {
    if !Path::new(&ruta).is_file() {
        return Err("no existe".into());
    }
    let etiqueta = format!("v{}", CONT_VENTANAS.fetch_add(1, Ordering::SeqCst) + 1);
    let guion = format!("window.__NATA_ARCHIVO = {};", serde_json::to_string(&ruta).map_err(|e| e.to_string())?);
    let w = tauri::WebviewWindowBuilder::new(&app, etiqueta, tauri::WebviewUrl::App("index.html".into()))
        .title("Nata PDF")
        .inner_size(1280.0, 800.0)
        .min_inner_size(480.0, 480.0)
        .initialization_script(&guion)
        .build()
        .map_err(|e| e.to_string())?;
    #[cfg(target_os = "linux")]
    let _ = w.with_webview(|v| desplazamiento_en_la_pagina(&v.inner()));
    let _ = w.set_focus();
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
            // con varias ventanas, el archivo va a UNA: la que tiene el foco, si no la principal, si no cualquiera
            // (el aviso llega a todas; cada web mira si «ventana» es la suya)
            let ventanas = app.webview_windows();
            let w = ventanas
                .values()
                .find(|w| w.is_focused().unwrap_or(false))
                .or_else(|| ventanas.get("main"))
                .or_else(|| ventanas.values().next());
            let Some(w) = w else { return };
            if let Some(f) = archivo_de_args(args, Path::new(&cwd)) {
                let _ = app.emit("abrir-archivo", serde_json::json!({ "ventana": w.label(), "ruta": f }));
            }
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
        .invoke_handler(tauri::generate_handler![archivo_inicial, ventana_nueva, abrir_enlace, pdf_permisos, pdf_descifrar, pdf_cifrar, pdf_reparar])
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
                let _ = _app.emit("abrir-archivo", serde_json::json!({ "ventana": "main", "ruta": ruta }));
            }
        }
    });
}
