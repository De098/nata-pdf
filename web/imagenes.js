// Nata PDF: formatos de imagen extra y edición de imágenes.
//  · TIFF (UTIF.js + pako para Deflate, vendor/utif y vendor/pako, carga perezosa): se abre convertido a un PDF con una página por imagen.
//  · HEIC/HEIF: se pasa a JPEG con Plataforma.heicAJpeg (Android: ImageDecoder; PC: lo que lea el motor web).
//  · Editar una imagen abierta (dibujar a mano y recortar): se pinta en un canvas a su tamaño real, se exporta en el MISMO formato
//    y se reabre como nueva versión con el historial común (editarImagen, igual que editarDoc para los PDF).
// Se carga después de convertir.js (usa imagenesAPdf, aBlob, aBytesBlob, soltar…) y antes de app.js.
"use strict";

const Imagenes = (() => {
  let promesaUtif = null;
  function cargarUtif() {
    if (window.UTIF) return Promise.resolve(window.UTIF);
    if (promesaUtif) return promesaUtif;
    // pako (solo descomprimir) va primero: UTIF lo busca al cargarse para los TIFF con Deflate.
    const script = (src) => new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = src; s.onload = ok; s.onerror = no;
      document.head.appendChild(s);
    });
    promesaUtif = (window.pako ? Promise.resolve() : script("vendor/pako/pako_inflate.min.js"))
      .then(() => script("vendor/utif/UTIF.js"))
      .then(() => window.UTIF)
      .catch(() => { promesaUtif = null; throw new Error("utif"); });
    return promesaUtif;
  }

  /** Cada página de un TIFF → {bytes} de un PNG (blanco y negro) o JPG. Lanza Error("formato") si no se puede leer. */
  async function paginasTiff(bytes) {
    const U = await cargarUtif();
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    let ifds;
    try { ifds = U.decode(buf); ifds.forEach(f => U.decodeImage(buf, f, ifds)); }
    catch (e) { throw new Error("formato"); }   // TIFF dañado o con una compresión que UTIF no conoce
    const res = [];
    for (const f of ifds) {
      if (!f.width || !f.height || !f.data) continue;
      const bits = f.t258 ? f.t258[0] : 8, w = f.width, h = f.height;
      const rgba = new Uint8ClampedArray(U.toRGBA8(f));
      const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
      const cx = cv.getContext("2d");
      cx.fillStyle = "#fff"; cx.fillRect(0, 0, w, h);
      const tmp = document.createElement("canvas"); tmp.width = w; tmp.height = h;
      tmp.getContext("2d").putImageData(new ImageData(rgba, w, h), 0, 0);
      cx.drawImage(tmp, 0, 0); soltar(tmp);
      const png = bits === 1;
      const b = await aBlob(cv, png ? "image/png" : "image/jpeg", 0.92); soltar(cv);
      if (!b) throw new Error("formato");
      res.push({ bytes: await aBytesBlob(b) });
    }
    if (!res.length) throw new Error("formato");
    return res;
  }

  const cambiarExt = (nombre, ext) => (/\.[A-Za-z0-9]{1,5}$/.test(nombre) ? nombre.replace(/\.[A-Za-z0-9]{1,5}$/, "." + ext) : nombre + "." + ext);

  /** Al abrir: un TIFF pasa a PDF y una HEIC a JPEG. Devuelve {bytes, nombre} (documento NUEVO, sin guardar) o null si no hacía falta. */
  async function alAbrir(bytes, nombre) {
    const tipo = Visor.tipoPorBytes(bytes);
    if (tipo === "tiff") {
      const pags = await paginasTiff(bytes);
      return { bytes: await imagenesAPdf(pags.map(p => p.bytes), { tam: "imagen", margen: 0 }), nombre: cambiarExt(nombre, "pdf") };
    }
    if (tipo === "heic") return { bytes: await Plataforma.heicAJpeg(bytes), nombre: cambiarExt(nombre, "jpg") };
    return null;
  }

  /** Para «PDF desde imágenes»: lista de bytes JPG/PNG/WEBP (un TIFF de varias páginas da varias; una HEIC se pasa a JPEG). */
  async function paraPdf(bytes) {
    const tipo = Visor.tipoPorBytes(bytes);
    if (tipo === "tiff") return (await paginasTiff(bytes)).map(p => p.bytes);
    if (tipo === "heic") return [await Plataforma.heicAJpeg(bytes)];
    return [bytes];
  }

  // ---------------------------------------------------------------- edición de la imagen abierta
  /** Formato de la imagen abierta: "jpg", "png" o "webp". */
  const formato = () => { const f = bytesDoc ? Visor.tipoPorBytes(bytesDoc) : null; return f === "png" || f === "webp" ? f : "jpg"; };
  /** Tipo para Plataforma.guardarComo y extensión del documento abierto. */
  const tipoGuardado = () => (esPdf ? "pdf" : formato());

  /** Pinta la imagen a su tamaño real y con su orientación EXIF. */
  async function aCanvas(bytes) {
    const blob = new Blob([bytes]);
    let bmp;
    try { bmp = await createImageBitmap(blob, { imageOrientation: "from-image" }); } catch (e) { bmp = await createImageBitmap(blob); }
    const cv = document.createElement("canvas"); cv.width = bmp.width; cv.height = bmp.height;
    const cx = cv.getContext("2d");
    cx.drawImage(bmp, 0, 0); bmp.close && bmp.close();
    return cv;
  }

  /** Exporta el canvas en el formato pedido (JPG 0,92 / PNG / WEBP; si el motor no da WEBP sale PNG). Devuelve {bytes, fmt}. */
  async function exportar(cv, fmt) {
    let cx = cv;
    if (fmt === "jpg") {   // sin transparencia: fondo blanco
      cx = document.createElement("canvas"); cx.width = cv.width; cx.height = cv.height;
      const c2 = cx.getContext("2d"); c2.fillStyle = "#fff"; c2.fillRect(0, 0, cx.width, cx.height); c2.drawImage(cv, 0, 0);
    }
    let b = await aBlob(cx, fmt === "jpg" ? "image/jpeg" : fmt === "webp" ? "image/webp" : "image/png", 0.92);
    if (fmt === "webp" && (!b || b.type !== "image/webp")) { fmt = "png"; b = await aBlob(cx, "image/png"); }
    if (cx !== cv) soltar(cx);
    if (!b) throw new Error("exportar");
    return { bytes: await aBytesBlob(b), fmt };
  }

  /**
   * Cambia la imagen abierta: fn(canvas) pinta sobre él y puede devolver otro canvas (recorte) o false (nada que hacer).
   * Se apunta en el historial común, queda «sin guardar» y el visor la recarga. Devuelve true si cambió.
   */
  async function editar(fn, { reiniciarVista = false } = {}) {
    if (esPdf || !bytesDoc || ocupadoOrg) return false;
    ocupado(true);
    try {
      const cv = await aCanvas(bytesDoc);
      const r = await fn(cv);
      if (r === false) { soltar(cv); return false; }
      const res = r || cv, antes = formato();
      const { bytes, fmt } = await exportar(res, antes);
      soltar(cv); if (res !== cv) soltar(res);
      const area = $("area"), st = area.scrollTop, sl = area.scrollLeft, pct = Visor.zoomPct();
      apuntarCambio();
      bytesDoc = bytes; sucio = true;
      if (fmt !== antes) { doc.nombre = cambiarExt(doc.nombre, fmt); doc.nuevo = true; }   // WEBP que salió PNG: se guarda como archivo nuevo
      refrescarSucio();
      Visor.congelar();   // sin parpadeo: lo de antes se ve hasta que lo nuevo está pintado
      try {
        await Visor.abrir(bytes.slice(), { tamAbrir: AJ.tamAbrir });
        if (!reiniciarVista) {
          if (Visor.zoomPct() !== pct && Visor.ponerZoomPct) Visor.ponerZoomPct(pct);
          area.scrollTop = st; area.scrollLeft = sl;
        }
      } finally { Visor.descongelar(); }
      Visor.limpiarBusqueda(); cerrarBusqueda();
      textoCabecera();
      if (grupoAbierto === "organizar") abrirGrupo("organizar");
      return true;
    } catch (e) { aviso(t("orgError")); return false; }
    finally { ocupado(false); }
  }

  /** Dibuja trazos (listas de puntos [fx, fy] en fracciones de la imagen) con color CSS y grosor en píxeles de la imagen. */
  function dibujarTrazos(trazos, color, grosorPx) {
    return editar(cv => {
      const cx = cv.getContext("2d");
      cx.strokeStyle = color; cx.fillStyle = color; cx.lineWidth = grosorPx; cx.lineCap = "round"; cx.lineJoin = "round";
      trazos.forEach(tr => {
        const P = tr.map(p => [p[0] * cv.width, p[1] * cv.height]);
        if (P.length < 2 || (P.length === 2 && Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]) < 1)) { cx.beginPath(); cx.arc(P[0][0], P[0][1], grosorPx / 2, 0, 7); cx.fill(); return; }
        cx.beginPath(); cx.moveTo(P[0][0], P[0][1]);
        for (let k = 1; k < P.length; k++) cx.lineTo(P[k][0], P[k][1]);
        cx.stroke();
      });
    });
  }

  /** Recorta a un recuadro en fracciones (x0, y0, x1, y1) de la imagen. */
  function recortar(fx0, fy0, fx1, fy1) {
    return editar(cv => {
      const x = Math.max(0, Math.round(fx0 * cv.width)), y = Math.max(0, Math.round(fy0 * cv.height));
      const w = Math.min(cv.width - x, Math.round((fx1 - fx0) * cv.width)), h = Math.min(cv.height - y, Math.round((fy1 - fy0) * cv.height));
      if (w < 4 || h < 4) return false;
      const n = document.createElement("canvas"); n.width = w; n.height = h;
      n.getContext("2d").drawImage(cv, x, y, w, h, 0, 0, w, h);
      return n;
    }, { reiniciarVista: true });
  }

  /** Recorta unos márgenes dados en % del alto (arriba, abajo) y del ancho (izquierda, derecha) de la imagen (móvil). */
  function recortarMargenes(arriba, abajo, izq, der) {
    return editar(cv => {
      const a = arriba / 100 * cv.height, b = abajo / 100 * cv.height, i = izq / 100 * cv.width, d = der / 100 * cv.width;
      if (i + d >= cv.width * 0.95 || a + b >= cv.height * 0.95) { aviso(t("orgRecorteMal")); return false; }
      const w = Math.round(cv.width - i - d), h = Math.round(cv.height - a - b);
      const n = document.createElement("canvas"); n.width = w; n.height = h;
      n.getContext("2d").drawImage(cv, Math.round(i), Math.round(a), w, h, 0, 0, w, h);
      return n;
    }, { reiniciarVista: true });
  }

  return { alAbrir, paraPdf, paginasTiff, formato, tipoGuardado, dibujarTrazos, recortar, recortarMargenes, editar };
})();
