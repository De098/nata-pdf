// Plataforma: la ÚNICA capa que cambia según el sistema. El resto de la app solo usa el objeto «Plataforma».
//   Android → puente window.NataAndroid (@JavascriptInterface); los bytes viajan en base64 y las respuestas
//             vuelven con window.alNativo({tipo, id, …}).
//   Tauri 2 → window.__TAURI__ (plugins dialog y fs, con withGlobalTauri).
//   Navegador normal → input type=file (para probar en Firefox/Chromium sin nada más).
// Una «ref» es la forma de volver a abrir un archivo: URI en Android, ruta en PC, null en el navegador.
// API (todo promesas): elegirArchivos, leerArchivo, guardarArchivo, guardarComo, recientes, anotarReciente,
// quitarReciente, borrarRecientes, faltan, quitarQueFaltan, archivoInicial, compartir, pantallaEncendida, pantallaCompleta, escalaLetra, heicAJpeg,
// puedeCifrar, permisosPdf, descifrarPdf, cifrarPdf (contraseñas, solo PC).
// Píxeles de pantalla por píxel CSS de lo que cuelga del documento: devicePixelRatio × el zoom de la letra de Ajustes
// (html.style.zoom). La hoja del visor (#area) lleva el zoom deshecho, así que allí basta devicePixelRatio; las miniaturas,
// la presentación o Comparar sí salen agrandados con la letra grande y se pintan con esto para que no queden borrosos.
// Diseño de PC (pestañas, panel de herramientas, columna de iconos…) con 900 px de ancho o más, SALVO un móvil tumbado:
// 900 px de ancho pero menos de 500 de alto y pantalla táctil → se queda el diseño del móvil (1-dic). Las mismas dos
// condiciones están copiadas en las @media de estilo.css.
const PC_MQ = "(min-width: 900px) and (min-height: 500px), (min-width: 900px) and (not (pointer: coarse))";
function esAncho() { return matchMedia(PC_MQ).matches; }
function dprLetra() { return (window.devicePixelRatio || 1) * (parseFloat(document.documentElement.style.zoom) || 1); }
const Plataforma = (() => {
  const android = typeof window.NataAndroid !== "undefined";
  const tauri = !android && !!(window.__TAURI__ && window.__TAURI__.core);
  const nombre = android ? "android" : tauri ? "tauri" : "web";
  /** Etiqueta de Tauri de esta ventana: «main» la de siempre, «v1», «v2»… las sacadas de una pestaña. */
  function etiquetaVentana() {
    try { const w = window.__TAURI__.window.getCurrentWindow(); return w && w.label ? w.label : "main"; } catch (e) { return "main"; }
  }

  /** PC: el archivo no está, pero ¿puede ser porque su disco o carpeta de red no está conectado ahora? Entonces no se da por
   *  borrado (al desenchufar un disco externo desaparecían de Recientes todos sus archivos, y al volver a enchufarlo no volvían).
   *  Fuera de los sitios donde se montan discos: no. En ellos: solo se sabe que falta si su carpeta (no la raíz del disco, que
   *  puede quedarse vacía al desmontarlo) sigue ahí. */
  async function discoSinMontar(ruta) {
    const m = /^(\/run\/media\/[^/]+\/[^/]+|\/run\/user\/\d+\/gvfs\/[^/]+|\/media\/[^/]+(?:\/[^/]+(?=\/))?|\/mnt\/[^/]+|\/Volumes\/[^/]+|[A-Za-z]:(?=[\\/])|\\\\[^\\]+\\[^\\]+)[\\/]/.exec(ruta);
    if (!m) return false;
    const carpeta = ruta.replace(/[\\/][^\\/]*$/, "");
    if (/^[A-Za-z]:$/.test(m[1])) return !(await window.__TAURI__.fs.exists(m[1] + "\\"));   // Windows: ¿está la unidad?
    return carpeta === m[1] || !(await window.__TAURI__.fs.exists(carpeta));
  }

  // ---------- recientes (en localStorage en todas las plataformas) ----------
  const CLAVE_REC = "nata.recientes";
  function leerRec() { try { return JSON.parse(localStorage.getItem(CLAVE_REC)) || []; } catch (e) { return []; } }
  function escribirRec(l) {
    try { localStorage.setItem(CLAVE_REC, JSON.stringify(l)); } catch (e) { /* sin almacenamiento */ }
    // Android: las copias propias (archivos de Brave, WhatsApp…) que ya no están en la lista se borran
    if (android && window.NataAndroid.limpiarCopias) window.NataAndroid.limpiarCopias(JSON.stringify(l.map(r => r.ref).filter(esCopia)));
  }
  // copia propia de Android de un archivo que llegó de otra app con permiso solo temporal (ver Copias.kt)
  const esCopia = r => typeof r === "string" && r.startsWith("content://io.github.de098.natapdf.copias/");
  const nombresGuardados = new Map();   // ref de «Guardar como» → nombre que eligió la persona

  // ---------- Android: llamadas asíncronas con id ----------
  const esperando = new Map();   // id → {ok, fallo, trozos, total}
  let contador = 0;
  let alRecibirExterno = null;
  let vozActual = 0;   // id de la llamada de voz en curso (Android)
  function nuevaLlamada() {
    const id = ++contador;
    const p = new Promise((ok, fallo) => esperando.set(id, { ok, fallo }));
    return [id, p];
  }
  const aBytes = b64 => { const s = atob(b64); const r = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) r[i] = s.charCodeAt(i); return r; };
  function aBase64(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  /** Mensajes que manda la app de Android: {tipo:"elegidos"|"trozo"|"guardado"|"error"|"externo", id, …}. */
  window.alNativo = m => {
    if (m.tipo === "externo") { if (alRecibirExterno) alRecibirExterno(m.archivo); return; }
    if (m.tipo === "voz") {   // fin o error de un trozo de «Leer en voz alta»
      const e = esperando.get(m.id); if (!e) return;
      esperando.delete(m.id);
      if (m.evento === "error") e.fallo(new Error(m.motivo || "voz")); else e.ok();
      return;
    }
    if (m.tipo === "sinCopia") {   // no se pudo copiar: se vuelve a la ref de la otra app (valdrá mientras dure su permiso)
      const l = leerRec(); l.forEach(r => { if (r.ref === m.ref) r.ref = m.origen; }); escribirRec(l);
      window.dispatchEvent(new CustomEvent("nata-ref", { detail: { vieja: m.ref, nueva: m.origen } }));
      return;
    }
    const e = esperando.get(m.id);
    if (!e) return;
    if (m.tipo === "error") { esperando.delete(m.id); e.fallo(new Error(m.mensaje || "error")); return; }
    if (m.tipo === "elegidos" || m.tipo === "guardado" || m.tipo === "existen") { esperando.delete(m.id); e.ok(m); return; }
    if (m.tipo === "trozo") {   // lectura por trozos: se guardan y al final se juntan en un único Uint8Array
      (e.partes = e.partes || []).push(aBytes(m.datos));
      if (m.fin) {
        esperando.delete(m.id);
        const total = e.partes.reduce((n, b) => n + b.length, 0), r = new Uint8Array(total);
        let pos = 0; for (const b of e.partes) { r.set(b, pos); pos += b.length; }
        e.ok(r);
      }
    }
  };

  // ---------- navegador: archivos elegidos con input type=file ----------
  function elegirNavegador(multiple, tipos) {
    return new Promise(res => {
      const inp = document.createElement("input");
      inp.type = "file"; inp.multiple = !!multiple;
      if (tipos && tipos.length) inp.accept = tipos.join(",");
      inp.onchange = () => res(Array.from(inp.files).map(f => ({ ref: null, nombre: f.name, tam: f.size, mime: f.type, _archivo: f })));
      inp.oncancel = () => res([]);
      inp.click();
    });
  }
  function descargarNavegador(nombreArch, bytes) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
    a.download = nombreArch; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  const nombreDeRuta = r => String(r).split(/[\\/]/).pop();
  /** PC: carpeta del documento abierto, con su barra final, para que «Guardar como» empiece en ella (13-dic, D: salía la carpeta
   *  personal). Vacía si no hay documento o su carpeta ya no está: entonces elige el sistema. */
  async function carpetaDelAbierto() {
    const ref = typeof doc !== "undefined" && doc ? doc.ref : null;   // doc: el de app.js
    if (typeof ref !== "string" || !/[\\/]/.test(ref)) return "";
    const carpeta = ref.slice(0, ref.length - nombreDeRuta(ref).length);
    try { return (await window.__TAURI__.fs.exists(carpeta)) ? carpeta : ""; } catch (e) { return ""; }
  }
  const TIPOS_DEF = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/tiff", "image/heic", "image/heif"];
  // guardarComo: tipo → [mime, extensión, nombre del filtro]
  const TIPOS_SALIDA = { pdf: ["application/pdf", "pdf", "PDF"], png: ["image/png", "png", "PNG"], jpg: ["image/jpeg", "jpg", "JPG"], zip: ["application/zip", "zip", "ZIP"], txt: ["text/plain", "txt", "TXT"], csv: ["text/csv", "csv", "CSV"], epub: ["application/epub+zip", "epub", "EPUB"],
    webp: ["image/webp", "webp", "WEBP"], bin: ["application/octet-stream", "", "Archivo"] };   // bin: archivo adjunto de cualquier tipo (la extensión sale de su nombre)
  const MIME_EXT = { txt: "text/plain", csv: "text/csv", json: "application/json", xml: "application/xml", html: "text/html", zip: "application/zip", pdf: "application/pdf",
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", odt: "application/vnd.oasis.opendocument.text", mp3: "audio/mpeg", mp4: "video/mp4" };
  const EXT_IMG = ["jpg", "jpeg", "png", "webp", "tif", "tiff", "heic", "heif"];
  const EXT_DEF = ["pdf", ...EXT_IMG];

  return {
    nombre, android, tauri, esCopia,
    /** Nombre del archivo guardado con guardarComo (el que se eligió en el selector). */
    nombreGuardado(ref) { return nombresGuardados.get(ref) || nombreDeRuta(ref); },

    /** Abre el selector. Devuelve [{ref, nombre, tam, mime}] (vacío si se cancela). */
    async elegirArchivos({ multiple = false, tipos = TIPOS_DEF } = {}) {
      if (android) {
        const [id, p] = nuevaLlamada();
        window.NataAndroid.elegirArchivos(id, !!multiple, JSON.stringify(tipos));
        return (await p).archivos;
      }
      if (tauri) {
        const r = await window.__TAURI__.dialog.open({ multiple: !!multiple, filters: [{ name: "PDF / imágenes", extensions: tipos.some(x => /pkcs12/.test(x)) ? ["p12", "pfx"] : tipos.every(x => x === "application/pdf") ? ["pdf"] : tipos.every(x => x.startsWith("image/")) ? EXT_IMG : EXT_DEF }] });
        if (!r) return [];
        return (Array.isArray(r) ? r : [r]).map(x => ({ ref: x, nombre: nombreDeRuta(x), tam: 0, mime: "" }));
      }
      const l = await elegirNavegador(multiple, tipos);
      l.forEach(a => { navegadorArchivos.set(a.nombre, a._archivo); });
      return l;
    },

    /** Lee un archivo completo → Uint8Array. «ref» es lo que devolvió elegirArchivos / archivoInicial / recientes. */
    async leerArchivo(ref) {
      if (android) {
        const [id, p] = nuevaLlamada();
        window.NataAndroid.leerArchivo(id, ref);
        return await p;
      }
      if (tauri) return new Uint8Array(await window.__TAURI__.fs.readFile(ref));
      const a = ref && ref._archivo ? ref._archivo : navegadorArchivos.get(ref && ref.nombre);
      if (!a) throw new Error("sin archivo");
      return new Uint8Array(await a.arrayBuffer());
    },

    /** Sobrescribe el archivo de «ref» con estos bytes (lo usarán las herramientas de edición). */
    async guardarArchivo(ref, bytes) {
      if (android) {
        const [id, p] = nuevaLlamada();
        const TROZO = 384 * 1024;   // múltiplo de 3: así cada trozo en base64 no lleva relleno
        for (let i = 0; i === 0 || i < bytes.length; i += TROZO) {
          window.NataAndroid.escribirTrozo(id, ref, aBase64(bytes.subarray(i, i + TROZO)), i === 0, i + TROZO >= bytes.length);
        }
        await p; return;
      }
      if (tauri) { await window.__TAURI__.fs.writeFile(ref, bytes); return; }
      descargarNavegador(nombreDeRuta(ref && ref.nombre ? ref.nombre : "documento.pdf"), bytes);
    },

    /** PC: guarda un archivo nuevo en la carpeta de «ref», con el primer nombre libre de nombreN(1), nombreN(2)… Nunca escribe
     *  encima de otro. Devuelve su ref, o null si ahí no se puede (móvil, navegador, carpeta de solo lectura…). */
    async guardarAlLado(ref, nombreN, bytes) {
      if (!tauri || typeof ref !== "string" || !/[\\/]/.test(ref)) return null;
      const carpeta = ref.slice(0, ref.length - nombreDeRuta(ref).length);
      try {
        for (let n = 1; n < 1000; n++) {
          const r = carpeta + nombreN(n);
          if (await window.__TAURI__.fs.exists(r)) continue;
          await window.__TAURI__.fs.writeFile(r, bytes, { createNew: true });
          return r;
        }
      } catch (e) { /* no se puede escribir ahí: quien llama pregunta dónde */ }
      return null;
    },

    /** «Guardar como»: pide dónde y guarda (tipo: pdf, png, jpg, zip o txt; por defecto pdf). Devuelve la nueva ref (o null si se cancela). */
    async guardarComo(nombreSugerido, bytes, tipo = "pdf") {
      let [mime, ext, nombreFiltro] = TIPOS_SALIDA[tipo] || TIPOS_SALIDA.pdf;
      if (tipo === "bin") {   // adjunto: tipo y extensión según el nombre que lleva
        const m = /\.([A-Za-z0-9]{1,8})$/.exec(nombreSugerido);
        ext = m ? m[1].toLowerCase() : ""; mime = MIME_EXT[ext] || mime;
      }
      if (android) {
        const [id, p] = nuevaLlamada();
        window.NataAndroid.pedirDestino(id, nombreSugerido, mime);
        const m = await p;
        if (!m.ref) return null;
        if (m.nombre) nombresGuardados.set(m.ref, m.nombre);
        await this.guardarArchivo(m.ref, bytes);
        return m.ref;
      }
      if (tauri) {
        const r = await window.__TAURI__.dialog.save({ defaultPath: (await carpetaDelAbierto()) + nombreSugerido, filters: ext ? [{ name: nombreFiltro, extensions: [ext] }] : [] });
        if (!r) return null;
        await window.__TAURI__.fs.writeFile(r, bytes);
        return r;
      }
      descargarNavegador(nombreSugerido, bytes);
      return null;
    },

    // ---------- recientes ----------
    /** Lista de recientes (más nuevo primero): [{ref, nombre, paginas, fecha, tipo}]. */
    async recientes() { return leerRec(); },
    /** Apunta (o sube al principio) un archivo abierto. info: {nombre, paginas, tipo}. */
    async anotarReciente(ref, info) {
      const clave = ref == null ? "n:" + info.nombre : ref;
      const l = leerRec().filter(r => (r.ref == null ? "n:" + r.nombre : r.ref) !== clave);
      l.unshift({ ref: ref == null ? null : ref, nombre: info.nombre, paginas: info.paginas, tipo: info.tipo, fecha: Date.now() });
      escribirRec(l.slice(0, 50));
    },
    async quitarReciente(ref, nombreArch) {
      const clave = ref == null ? "n:" + nombreArch : ref;
      if (android && esCopia(ref) && window.NataAndroid.quitarCopia) window.NataAndroid.quitarCopia(ref);
      escribirRec(leerRec().filter(r => (r.ref == null ? "n:" + r.nombre : r.ref) !== clave));
    },
    async borrarRecientes() { escribirRec([]); },
    /** 9-dic (D): de estas refs, las que seguro que ya no existen (archivo movido o borrado). Ante la duda se dan por existentes. */
    async faltan(refs) {
      refs = refs.filter(r => typeof r === "string" && r);
      if (!refs.length) return [];
      if (android) {
        if (!window.NataAndroid.faltan) return [];   // APK anterior sin la comprobación
        const [id, p] = nuevaLlamada();
        window.NataAndroid.faltan(id, JSON.stringify(refs));
        return (await p).faltan || [];
      }
      if (tauri) {
        const r = [];
        for (const x of refs) { try { if (!(await window.__TAURI__.fs.exists(x)) && !(await discoSinMontar(x))) r.push(x); } catch (e) { /* sin permiso: se deja */ } }
        return r;
      }
      return [];   // navegador: no hay rutas
    },
    /** Quita de Recientes los que ya no existen. Devuelve cuántos ha quitado. */
    async quitarQueFaltan() {
      const f = new Set(await this.faltan(leerRec().map(r => r.ref)));
      if (!f.size) return 0;
      escribirRec(leerRec().filter(r => !f.has(r.ref)));
      return f.size;
    },

    /** El archivo que llegó desde fuera (doble clic, «Abrir con», compartir): {ref, nombre} o null. */
    async archivoInicial() {
      if (android) {
        const s = window.NataAndroid.archivoInicial();
        return s ? JSON.parse(s) : null;
      }
      if (tauri) {
        if (window.__NATA_ARCHIVO) return { ref: window.__NATA_ARCHIVO, nombre: nombreDeRuta(window.__NATA_ARCHIVO) };   // ventana sacada de una pestaña
        if (etiquetaVentana() !== "main") return null;   // nunca el archivo de los argumentos: ese ya lo abrió la principal
        const r = await window.__TAURI__.core.invoke("archivo_inicial");
        return r ? { ref: r, nombre: nombreDeRuta(r) } : null;
      }
      return null;
    },
    /** Si la app ya está abierta y llega otro archivo desde fuera (Android: «Abrir con»/compartir; PC: otro doble clic). */
    alRecibirExterno(f) {
      alRecibirExterno = f;
      // el aviso llega a todas las ventanas: solo lo abre aquella a la que va («ventana» = etiqueta de Tauri)
      if (tauri && window.__TAURI__.event) window.__TAURI__.event.listen("abrir-archivo", e => {
        const d = e && e.payload; if (!d || !d.ruta || d.ventana !== etiquetaVentana()) return;
        f({ ref: d.ruta, nombre: nombreDeRuta(d.ruta) });
      }).then(async () => {
        // los que llegaron mientras la app arrancaba (al abrir varios a la vez desde el explorador)
        if (etiquetaVentana() !== "main") return;
        for (const r of await window.__TAURI__.core.invoke("archivos_pendientes")) f({ ref: r, nombre: nombreDeRuta(r) });
      }).catch(() => { /* sin avisos: se abre con «Abrir» */ });
    },

    /** PC: se pueden abrir más ventanas (sacar una pestaña a otra ventana, p. ej. para otro monitor). */
    hayVentanas: () => tauri,
    /** PC: esta es una ventana extra (no la principal): no guarda ni restaura las pestañas de la vez anterior. */
    ventanaExtra: () => tauri && etiquetaVentana() !== "main",
    /** PC: abre el archivo «ruta» en una ventana nueva; sin ruta, una ventana vacía. */
    async ventanaNueva(ruta, lugar) { await window.__TAURI__.core.invoke("ventana_nueva", { ruta: ruta || null, lugar: lugar || null }); },
    /** PC: una pestaña se ha soltado fuera de la ventana (fx, fy = punto en fracción del ancho y alto de la ventana).
     *  barra: alto de la barra de pestañas (px). Devuelve {destino: otra ventana de la app en cuya barra de pestañas
     *  se soltó, o null; junto y lado: ventana en cuyo documento se soltó y de qué lado ponerse; y dónde abrir una nueva}. */
    async dondeSuelta(fx, fy, barra) { return await window.__TAURI__.core.invoke("donde_suelta", { fx, fy, barra }); },
    /** PC: etiqueta de esta ventana («main», «v1»…), para abrir una ventana nueva a su lado. */
    estaVentana: () => etiquetaVentana(),
    /** PC: abre el archivo «ruta» en una pestaña de otra ventana de la app. */
    async pasarAVentana(ventana, ruta) { await window.__TAURI__.core.invoke("pasar_a_ventana", { ventana, ruta }); },
    /** PC: cierra esta ventana sin preguntar (se ha quedado sin documentos al pasarlos a otra ventana). */
    async cerrarEstaVentana() { try { await window.__TAURI__.window.getCurrentWindow().destroy(); } catch (e) {} },

    /** Cerrar la ventana de la app. fn() es async y devuelve true si se puede cerrar (guardado, descartado o sin cambios);
     *  hayCambios() es síncrona (solo la usa el navegador, que no admite diálogos propios al salir y enseña el aviso nativo).
     *  PC (Tauri): se cancela el cierre, se pregunta con fn y, si procede, se destruye la ventana. Android: no hace nada. */
    alPedirCerrar(fn, hayCambios) {
      if (android) return;
      if (tauri) {
        const w = window.__TAURI__.window && window.__TAURI__.window.getCurrentWindow && window.__TAURI__.window.getCurrentWindow();
        if (!w) return;
        let preguntando = false;
        w.onCloseRequested(async ev => {
          ev.preventDefault();
          if (preguntando) return;   // ya hay un diálogo abierto
          preguntando = true;
          // al cerrar con la X del marco (XFCE, i3…) el teclado se queda en el marco: se devuelve a la ventana y a la página
          // para que el aviso de «sin guardar» se maneje con flechas, Tab e Intro
          try { await w.setFocus(); } catch (e) { /* sin permiso o sin gestor: se sigue igual */ }
          try { const wv = window.__TAURI__.webview && window.__TAURI__.webview.getCurrentWebview && window.__TAURI__.webview.getCurrentWebview(); if (wv && wv.setFocus) await wv.setFocus(); } catch (e) { /* idem */ }
          try { window.focus(); } catch (e) { /* idem */ }
          try { if (await fn()) await w.destroy(); }
          catch (e) { /* si algo falla, la ventana se queda abierta con sus cambios */ }
          finally { preguntando = false; }
        });
        return;
      }
      window.addEventListener("beforeunload", ev => { if (hayCambios && hayCambios()) { ev.preventDefault(); ev.returnValue = ""; } });
    },

    /** Foto HEIC/HEIF → bytes de un JPEG (respetando su orientación). Android: ImageDecoder por el puente. PC y navegador: lo que
     *  sepa leer el motor web (WKWebView de Mac sí); si no, lanza Error("heicNo"). */
    async heicAJpeg(bytes) {
      if (android && window.NataAndroid.heicAJpegTrozo) {
        const [id, p] = nuevaLlamada();
        const TROZO = 384 * 1024;   // múltiplo de 3 (base64 sin relleno)
        try {
          for (let i = 0; i === 0 || i < bytes.length; i += TROZO) window.NataAndroid.heicAJpegTrozo(id, aBase64(bytes.subarray(i, i + TROZO)), i === 0, i + TROZO >= bytes.length);
          return await p;
        } catch (e) { throw new Error("heicNo"); }
      }
      try {
        const blob = new Blob([bytes], { type: "image/heic" });
        let bmp;
        try { bmp = await createImageBitmap(blob, { imageOrientation: "from-image" }); } catch (e) { bmp = await createImageBitmap(blob); }
        const cv = document.createElement("canvas"); cv.width = bmp.width; cv.height = bmp.height;
        const cx = cv.getContext("2d", { alpha: false });
        cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(bmp, 0, 0);
        bmp.close && bmp.close();
        const jb = await new Promise(ok => cv.toBlob(ok, "image/jpeg", 0.92));
        cv.width = 0; cv.height = 0;
        if (!jb) throw new Error("jpg");
        return new Uint8Array(await jb.arrayBuffer());
      } catch (e) { throw new Error("heicNo"); }
    },

    /** Compartir el archivo. Devuelve true si se pudo. */
    async compartir(ref, nombreArch, bytes) {
      if (android) { window.NataAndroid.compartir(ref, nombreArch); return true; }
      try {
        if (bytes && navigator.canShare) {
          const f = new File([bytes], nombreArch, { type: "application/pdf" });
          if (navigator.canShare({ files: [f] })) { await navigator.share({ files: [f] }); return true; }
        }
      } catch (e) { if (e && e.name === "AbortError") return true; }
      return false;
    },

    /** Mantener la pantalla encendida (Android: FLAG_KEEP_SCREEN_ON; navegador: Wake Lock si existe). */
    /** Pantalla completa (modo presentación). PC: la ventana de Tauri; Android: esconde las barras del sistema; web: la del navegador. */
    pantallaCompleta(si) {
      try {
        if (android) { if (window.NataAndroid.pantallaCompleta) window.NataAndroid.pantallaCompleta(!!si); return; }
        if (tauri) {
          const w = window.__TAURI__.window && window.__TAURI__.window.getCurrentWindow && window.__TAURI__.window.getCurrentWindow();
          if (w) w.setFullscreen(!!si).catch(() => {});
          return;
        }
        if (si && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
        else if (!si && document.fullscreenElement) document.exitFullscreen().catch(() => {});
      } catch (e) { /* sin soporte: se queda en la ventana */ }
    },
    /** Girar la pantalla: "horizontal" la tumba aunque esté puesto el bloqueo de giro; "libre" la deja como diga el móvil. Solo Android. */
    orientacion(modo) {
      try { if (android && window.NataAndroid.orientacion) window.NataAndroid.orientacion(modo); } catch (e) { /* versión vieja */ }
    },
    pantallaEncendida(si) {
      if (android) { window.NataAndroid.pantallaEncendida(!!si); return; }
      try {
        if (si && navigator.wakeLock) navigator.wakeLock.request("screen").then(b => { bloqueo = b; }).catch(() => {});
        else if (!si && bloqueo) { bloqueo.release(); bloqueo = null; }
      } catch (e) { /* sin soporte */ }
    },

    /** Voz (modo lectura). Android: TextToSpeech por el puente; navegador: speechSynthesis; Tauri: sin voz.
     *  hablar(texto, {idioma, velocidad}) → promesa que se resuelve al terminar ese trozo (o al cortarlo con parar()). */
    voz: {
      disponible() { return android ? !!window.NataAndroid.hablar : !tauri && "speechSynthesis" in window; },
      hablar(texto, { idioma = "es", velocidad = 1 } = {}) {
        if (android) {
          const [id, p] = nuevaLlamada();
          vozActual = id;
          window.NataAndroid.hablar(id, texto, idioma, velocidad);
          return p;
        }
        return new Promise((ok, fallo) => {
          const u = new SpeechSynthesisUtterance(texto);
          u.lang = idioma; u.rate = velocidad;
          u.onend = () => ok(); u.onerror = e => (e.error === "canceled" || e.error === "interrupted" ? ok() : fallo(new Error("voz")));
          speechSynthesis.cancel();
          speechSynthesis.speak(u);
        });
      },
      parar() {
        try {
          if (android) { window.NataAndroid.pararVoz(); const e = esperando.get(vozActual); if (e) { esperando.delete(vozActual); e.ok(); } }   // lo cortado se da por terminado
          else if ("speechSynthesis" in window) speechSynthesis.cancel();
        } catch (e) { /* sin voz */ }
      }
    },

    /** Factor de letra del sistema (solo Android lo da; si no, 1). */
    escalaLetra() { try { return android ? window.NataAndroid.escala() : 1; } catch (e) { return 1; } },

    /** Abrir un enlace fuera de la app. */
    abrirEnlace(url) {
      if (android) { window.NataAndroid.abrirEnlace(url); return; }
      if (tauri) { window.__TAURI__.core.invoke("abrir_enlace", { url }).catch(() => window.open(url, "_blank")); return; }
      window.open(url, "_blank", "noopener");
    },

    // ---------- contraseñas (solo PC: qpdf dentro del programa de Tauri) ----------
    // Errores (Error.message): "claveMala", "danado", "sinDatos", "noDisponible" u otro texto de qpdf.
    /** true si este sistema sabe quitar y poner contraseñas (solo el PC). */
    puedeCifrar: tauri,
    /** null si el PDF no está cifrado; si lo está, sus permisos
     *  {imprimir, imprimir_bien, modificar, copiar, anotar, formularios, accesibilidad, montar}.
     *  Con contraseña equivocada lanza "claveMala" (para los que solo tienen permisos, la de abrir es «»). */
    async permisosPdf(bytes, clave = "") { return llamarQpdf("pdf_permisos", bytes, { "x-clave": aHex(clave) }); },
    /** El mismo PDF sin cifrar (Uint8Array). */
    async descifrarPdf(bytes, clave = "") { return new Uint8Array(await llamarQpdf("pdf_descifrar", bytes, { "x-clave": aHex(clave) })); },
    /** Pone contraseña AES-256 a un PDF SIN cifrar. o = {clave, clave_dueno?, imprimir?, imprimir_bien?, modificar?,
     *  copiar?, anotar?, formularios?, montar?} (los permisos que falten quedan permitidos; clave_dueno vacía = la misma). */
    async cifrarPdf(bytes, o) { return new Uint8Array(await llamarQpdf("pdf_cifrar", bytes, { "x-opciones": aHex(JSON.stringify(o)) })); },

    // ---------- reparar un PDF dañado (solo PC: qpdf; el móvil lo intenta con pdf-lib en reparar.js) ----------
    /** true si este sistema tiene qpdf para reparar. */
    puedeReparar: tauri,
    /** {bytes, avisos}: el PDF reescrito entero por qpdf; avisos = qpdf ha tenido que arreglar algo.
     *  Lanza "danado" si no hay forma, "claveMala" si pide contraseña para abrir, "sinPaginas" si no queda ninguna. */
    async repararPdf(bytes) {
      const r = new Uint8Array(await llamarQpdf("pdf_reparar", bytes, {}));
      if (r.length < 2) throw new Error("danado");
      return { bytes: r.slice(1), avisos: r[0] === 1 };   // el primer byte es la marca de avisos
    }
  };

  // Las cabeceras solo admiten ASCII: la contraseña (y las opciones) van en hexadecimal de su UTF-8.
  function aHex(s) { return [...new TextEncoder().encode(s || "")].map(b => b.toString(16).padStart(2, "0")).join(""); }
  async function llamarQpdf(orden, bytes, cabeceras) {
    if (!tauri) throw new Error("noDisponible");
    try { return await window.__TAURI__.core.invoke(orden, bytes, { headers: cabeceras }); }
    catch (e) { throw new Error(typeof e === "string" ? e : (e && e.message) || "error"); }
  }
})();

// archivos elegidos en el navegador (solo existen mientras la pestaña esté abierta)
const navegadorArchivos = new Map();
let bloqueo = null;
