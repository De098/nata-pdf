// Nata PDF: «Reconocer texto (OCR)». Convierte un PDF escaneado (o con páginas que son imágenes) en un PDF con texto que se puede
// buscar, seleccionar y copiar: el mismo documento, con las mismas imágenes, más una capa de texto invisible (modo de dibujo 3)
// colocada encima de cada palabra, como hacen ocrmypdf o Stirling PDF. Todo sin internet: el reconocimiento lo hace Tesseract.js
// (vendor/tesseract/, Apache-2.0) con los modelos tessdata_fast de español e inglés copiados en local.
// Va en la bandeja «Convertir» (vista «ocr»). Se guarda como un PDF nuevo («_ocr.pdf»), igual que «Pasar a PDF/A».
// Cómo funciona: cada página se pinta con pdf.js (≈300 ppp, con tope para no agotar la memoria del móvil), Tesseract devuelve las
// palabras con su recuadro en píxeles, y aquí se pasan a puntos del PDF (con el giro de la página y su CropBox, que pdf.js da en
// page.view y page.rotate) y se escriben con pdf-lib con Helvetica (WinAnsi: vale para español e inglés).
// Se carga después de convertir.js y paginas.js y antes de app.js. Las funciones puras (geometría, capa de texto) no tocan la
// pantalla ni el DOM y se prueban en node.
"use strict";

const Ocr = (() => {
  const RUTA = "vendor/tesseract/";
  const PPP = 300;             // resolución a la que se pinta cada página
  const LADO_MAX = 4200;       // tope del lado mayor del lienzo en píxeles (A4 a 300 ppp son 3508): más agotaría la memoria del móvil
  const CONF_MIN = 25;         // palabras con menos confianza (%) se descartan: casi siempre son manchas
  const MIN_LETRAS_CON_TEXTO = 10;   // una página con tantas letras o más ya «tiene texto»
  const ASC_DESC = 0.925;      // en Helvetica, ascendente (0,718) + descendente (0,207): altura de una línea con altas y bajas
  const IDIOMAS = ["spa", "eng", "spa+eng"];
  const CLAVE = "nata.ocr";
  // ejes de la página sin girar, en el sentido en que se ve la página: «ex» hacia la derecha de la pantalla, «up» hacia arriba
  const EJES = { 0: { ex: [1, 0], up: [0, 1] }, 90: { ex: [0, 1], up: [-1, 0] }, 180: { ex: [-1, 0], up: [0, -1] }, 270: { ex: [0, -1], up: [1, 0] } };

  // ---------------------------------------------------------------- geometría y capa de texto (puro)
  const normalizaGiro = r => ((Math.round((+r || 0) / 90) * 90) % 360 + 360) % 360;

  /** Geometría de una página de pdf.js: view = [x0, y0, x1, y1] (CropBox recortada a MediaBox) y rotate = giro en grados. */
  function geometria(view, rotate) {
    const [x0, y0, x1, y1] = view, rot = normalizaGiro(rotate);
    const an = Math.abs(x1 - x0), al = Math.abs(y1 - y0);
    return { x0: Math.min(x0, x1), y0: Math.min(y0, y1), W: an, H: al, rot, vw: rot % 180 ? al : an, vh: rot % 180 ? an : al };   // vw × vh: tamaño de la página tal como se ve
  }
  /** Punto (vx, vy) de la página tal como se ve (en puntos, origen arriba a la izquierda, y hacia abajo) → punto del PDF. */
  function aPdf(g, vx, vy) {
    switch (g.rot) {
      case 90: return [g.x0 + vy, g.y0 + vx];
      case 180: return [g.x0 + g.W - vx, g.y0 + vy];
      case 270: return [g.x0 + g.W - vy, g.y0 + g.H - vx];
      default: return [g.x0 + vx, g.y0 + g.H - vy];
    }
  }
  /** Letras que Helvetica (WinAnsi) sabe escribir: se cambian las ligaduras y se quitan las demás sin fallar. */
  function textoEscribible(set, s) {
    s = String(s).replace(/ﬁ/g, "fi").replace(/ﬂ/g, "fl").replace(/ﬀ/g, "ff").replace(/[   ]/g, " ")
      .replace(/[‐‑−]/g, "-");
    let r = "";
    for (const ch of s) if (set.has(ch.codePointAt(0)) && ch.codePointAt(0) >= 32) r += ch;
    return r.trim();
  }
  /** Altura del texto de una línea (en píxeles) y su línea base en el punto x (en píxeles). */
  function medidasLinea(ln) {
    const bb = ln.bbox, rh = ln.rowAttributes && ln.rowAttributes.rowHeight;
    const alto = Math.max(1, (rh > 0 && rh < (bb.y1 - bb.y0) * 1.6 ? rh : bb.y1 - bb.y0));
    const b = ln.baseline;
    let base = null;
    if (b && isFinite(b.x0) && isFinite(b.x1) && b.x1 > b.x0 && isFinite(b.y0) && isFinite(b.y1) && b.has_baseline !== false) {
      const pend = (b.y1 - b.y0) / (b.x1 - b.x0);
      if (Math.abs(pend) < 0.2) base = x => b.y0 + pend * (x - b.x0);   // hasta ≈11° de inclinación; más es ruido
    }
    if (!base) { const desc = (ln.rowAttributes && ln.rowAttributes.descenders) || alto * 0.2; const y = bb.y1 - Math.min(desc, alto * 0.3); base = () => y; }
    return { alto, base };
  }

  /**
   * Escribe en la página «pagina» de pdf-lib las palabras reconocidas como texto invisible. bloques: data.blocks de Tesseract;
   * px × py: tamaño en píxeles de la imagen reconocida; g: geometría de la página (geometria()); fuente: fuente de pdf-lib (Helvetica).
   * Devuelve cuántas palabras ha escrito.
   */
  function capaDeTexto(L, pagina, fuente, set, g, px, py, bloques) {
    const ex = EJES[g.rot].ex, up = EJES[g.rot].up;
    const ex1 = px / g.vw, ey1 = py / g.vh;   // píxeles por punto en cada eje
    const clave = (pagina.setFont(fuente), pagina.fontKey);
    const ops = [L.pushGraphicsState(), L.beginText(), L.setTextRenderingMode(L.TextRenderingMode.Invisible)];
    let n = 0;
    for (const bl of bloques || []) for (const pa of bl.paragraphs || []) for (const ln of pa.lines || []) {
      const { alto, base } = medidasLinea(ln);
      const tam = Math.max(1, alto / ey1 / ASC_DESC);   // tamaño de letra en puntos
      for (const w of ln.words || []) {
        if (!(w.confidence >= CONF_MIN)) continue;
        const txt = textoEscribible(set, w.text);
        if (!txt) continue;
        const natural = fuente.widthOfTextAtSize(txt, tam);
        const ancho = (w.bbox.x1 - w.bbox.x0) / ex1;
        if (!(natural > 0) || !(ancho > 0)) continue;
        const tz = Math.min(500, Math.max(8, 100 * ancho / natural));
        // dirección del texto según la inclinación de la línea base (en píxeles y hacia abajo → en la pantalla y hacia arriba)
        const yb0 = base(w.bbox.x0), yb1 = base(w.bbox.x1);
        const fi = Math.atan2(-(yb1 - yb0) / ey1, (w.bbox.x1 - w.bbox.x0) / ex1);
        const co = Math.cos(fi), si = Math.sin(fi);
        const a = co * ex[0] + si * up[0], b = co * ex[1] + si * up[1];
        const c = -si * ex[0] + co * up[0], d = -si * ex[1] + co * up[1];
        const [X, Y] = aPdf(g, w.bbox.x0 / ex1, yb0 / ey1);
        ops.push(L.setFontAndSize(clave, tam), L.PDFOperator.of("Tz", [L.PDFNumber.of(+tz.toFixed(2))]),
          L.setTextMatrix(+a.toFixed(5), +b.toFixed(5), +c.toFixed(5), +d.toFixed(5), +X.toFixed(2), +Y.toFixed(2)), L.showText(fuente.encodeText(txt)));
        n++;
      }
    }
    ops.push(L.endText(), L.popGraphicsState());
    if (n) pagina.pushOperators(...ops);
    return n;
  }

  // ---------------------------------------------------------------- Tesseract.js (carga local, sin red)
  let promesaScript = null;
  function cargarScript() {
    if (window.Tesseract) return Promise.resolve();
    if (!promesaScript) promesaScript = new Promise((ok, mal) => {
      const s = document.createElement("script");
      s.src = new URL(RUTA + "tesseract.min.js", document.baseURI).href;
      s.onload = ok; s.onerror = () => mal(new Error("tesseract.js")); document.head.appendChild(s);
    }).catch(e => { promesaScript = null; throw e; });
    return promesaScript;
  }
  /** ¿Entiende este dispositivo las instrucciones SIMD de WebAssembly? (el núcleo SIMD va bastante más rápido) */
  function haySimd() {
    try {
      return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
    } catch (e) { return false; }
  }
  /** Crea el hilo de Tesseract con todo leído de rutas locales (script, núcleo wasm y modelos); sin caché de IndexedDB. */
  async function crearHilo(idiomas, alLog) {
    await cargarScript();
    const base = new URL(RUTA, document.baseURI).href;
    const o = {
      workerPath: base + "worker.min.js",
      corePath: base + (haySimd() ? "tesseract-core-simd-lstm.wasm.js" : "tesseract-core-lstm.wasm.js"),   // un archivo concreto: así no busca variantes que no se incluyen
      langPath: base + "lang", gzip: Plataforma.nombre !== "android", cacheMethod: "none", logger: alLog
    };
    // Android: al hacer el APK, Gradle descomprime los .gz de los assets y les quita la extensión (quedan spa.traineddata y
    // eng.traineddata): allí se piden sin .gz, que si no no se encuentran y el OCR falla siempre
    if (location.protocol === "tauri:") {   // como el worker de pdf.js (visor.js): en el PC de Linux/Mac se crea desde un blob
      try {
        const r = await fetch(o.workerPath);
        if (r.ok) { o.workerPath = URL.createObjectURL(new Blob([await r.text()], { type: "text/javascript" })); o.workerBlobURL = false; }
      } catch (e) { /* se usa la dirección normal */ }
    }
    // si no puede cargar el modelo, Tesseract solo lo cuenta por errorHandler y createWorker no termina nunca: la ventana se
    // quedaba en «Página 1 de 1» sin decir nada
    const fallo = new Promise((_, mal) => { o.errorHandler = e => mal(new Error("tesseract: " + e)); });
    const h = await Promise.race([Tesseract.createWorker(idiomas.split("+"), 1, o), fallo]);
    await h.setParameters({ user_defined_dpi: String(PPP) });
    return h;
  }

  // ---------------------------------------------------------------- pintar una página para reconocerla
  /** Pinta la página (de pdf.js) a ≈300 ppp; devuelve {blob PNG, px, py}. Sin anotaciones (annotationMode 0, como censurar.js): los campos
   *  de formulario y las notas ya tienen su texto; si se pintasen, ese texto saldría repetido en la capa invisible. */
  async function pintar(p) {
    const v0 = p.getViewport({ scale: 1 });
    let esc = PPP / 72;
    const mayor = Math.max(v0.width, v0.height) * esc;
    if (mayor > LADO_MAX) esc *= LADO_MAX / mayor;
    const v = p.getViewport({ scale: esc });
    const cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.ceil(v.width)); cv.height = Math.max(1, Math.ceil(v.height));
    try {
      const cx = cv.getContext("2d", { alpha: false });
      await p.render({ canvasContext: cx, viewport: v, background: "#fff", annotationMode: 0 }).promise;
      const blob = await aBlob(cv, "image/png");
      return { blob, px: cv.width, py: cv.height };
    } finally { cv.width = cv.height = 0; }
  }
  /** ¿La página ya tiene texto de verdad? */
  async function tieneTexto(p) {
    const tc = await p.getTextContent();
    let n = 0;
    for (const it of tc.items) { n += (it.str || "").replace(/\s/g, "").length; if (n >= MIN_LETRAS_CON_TEXTO) return true; }
    return false;
  }

  // ---------------------------------------------------------------- pantalla (vista «ocr» de Convertir)
  const leer = () => { try { return { idioma: IDIOMA === "es" || IDIOMA === "ca" ? "spa" : "eng", saltar: true, ...JSON.parse(localStorage.getItem(CLAVE) || "{}") }; } catch (e) { return { idioma: "spa", saltar: true }; } };
  function formulario(c) {
    botonVolverCv(c);
    const o = leer();
    const idioma = IDIOMAS.includes(o.idioma) ? o.idioma : "spa";
    c.insertAdjacentHTML("beforeend", `<h3 class="cv-sub">${eh(t("ocTitulo"))}</h3><p class="nota">${eh(t("ocAyuda"))}</p>` +
      (proteccion ? `<p class="nota">${eh(t("ocClave"))}</p>` : "") +
      campoCv("oc-idioma", "ocIdioma", [["spa", t("ocSpa")], ["eng", t("ocEng")], ["spa+eng", t("ocAmbos")]], idioma) +
      campoPaginas("oc") +
      `<div class="grupo">${interruptor("oc-saltar", "ocSaltar", o.saltar)}</div>` +
      `<div class="org-fila"><button id="oc-ir" class="primario">${eh(t("ocBoton"))}</button></div>`);
    enlazarPaginas("oc");
    $("oc-ir").onclick = () => {
      const pags = leerPaginas("oc"); if (!pags) return;
      if (!pags.length) { aviso(t("ocSinPaginas")); return; }
      const op = { idioma: $("oc-idioma").value, saltar: $("oc-saltar").checked };
      try { localStorage.setItem(CLAVE, JSON.stringify(op)); } catch (e) { /* sin almacenamiento */ }
      contarUso("ocr");
      ejecutar({ ...op, paginas: pags });
    };
  }

  /** Reconoce el documento abierto y guarda «nombre_ocr.pdf». o: {idioma, saltar, paginas:[índices desde 0]}. */
  async function ejecutar(o) {
    if (!Visor.abierto() || !esPdf || ocupadoCv || ocupadoOrg) return;
    ocupadoCv = true;
    let terminado = false, cancelado = false, hilo = null, pdfjsDoc = null;
    const cerrarHilo = h => { try { Promise.resolve(h.terminate()).catch(() => { /* ya cerrado */ }); } catch (e) { /* ya cerrado */ } };
    let avisarCancelar; const parada = new Promise(r => { avisarCancelar = r; });
    const texto = s => { const p = $("caja-dialogo").querySelector("p.nota"); if (p) p.textContent = s; };
    // la ventana de progreso lleva el botón Cancelar; cerrarla de cualquier modo (Escape, fuera) también cancela
    const ventana = dialogo({ titulo: t("ocTitulo"), texto: t("ocPreparando"), botones: [{ texto: t("cancelar"), valor: "cancelar", clase: "peligro" }] })
      .then(() => { if (!terminado) { cancelado = true; avisarCancelar(); if (hilo) cerrarHilo(hilo); } });
    const espera = p => Promise.race([p, parada.then(() => { throw new Error("cancelado"); })]);
    const est = { pct: 0, pag: "" };
    const mostrar = () => texto(est.pag + (est.pct ? " · " + est.pct + " %" : ""));
    try {
      const base = sucio ? await bytesCompactos(bytesDoc) : bytesDoc;
      const L = await cargarPdfLib();
      const dest = await L.PDFDocument.load(base.slice(), { updateMetadata: false });
      pdfjsDoc = await espera(abrirBytesPdfjs(base.slice()));
      const fuente = await dest.embedFont(L.StandardFonts.Helvetica);
      const set = new Set(fuente.getCharacterSet());
      // Tesseract (y sus modelos, varios MB) solo se carga cuando hay una página que reconocer de verdad
      const asegurarHilo = async () => {
        if (hilo) return;
        const nuevo = crearHilo(o.idioma, m => {
          if (m && m.status === "recognizing text") { est.pct = Math.round(m.progress * 100); if (!cancelado) mostrar(); }
        });
        nuevo.then(h => { if (cancelado) cerrarHilo(h); }, () => { /* el error sale en el await de abajo */ });   // cancelado mientras se creaba: no se queda abierto
        hilo = await espera(nuevo);
        if (cancelado) throw new Error("cancelado");
      };
      const hechas = [], textos = [];
      let saltadas = 0, palabras = 0;
      const pdfPaginas = dest.getPages();
      for (let k = 0; k < o.paginas.length; k++) {
        const i = o.paginas[k];
        est.pag = t("cvPagX", k + 1, o.paginas.length); est.pct = 0; mostrar();
        const p = await espera(pdfjsDoc.getPage(i + 1));
        try {
          if (o.saltar && await espera(tieneTexto(p))) { saltadas++; continue; }
          await asegurarHilo();
          const im = await espera(pintar(p));
          const r = await espera(hilo.recognize(im.blob, {}, { text: true, blocks: true }));
          const g = geometria(p.view, p.rotate);
          const n = capaDeTexto(L, pdfPaginas[i], fuente, set, g, im.px, im.py, r.data.blocks);
          if (n) { hechas.push(i); palabras += n; textos.push(t("cvPagTxt", i + 1) + "\n\n" + (r.data.text || "").trim()); }
        } finally { p.cleanup(); }
      }
      if (!hechas.length) {
        terminado = true; if (cierraDialogo) cierraDialogo(); await ventana;
        aviso(saltadas ? t("ocTodasConTexto") : t("ocNadaReconocido"));
        return;
      }
      est.pag = t("ocGuardando"); est.pct = 0; mostrar();
      const salida = await espera(dest.save({ useObjectStreams: false, updateFieldAppearances: false }));
      terminado = true; if (cierraDialogo) cierraDialogo(); await ventana;
      const ref = await Plataforma.guardarComo(nombreBase() + "_ocr.pdf", salida, "pdf");
      if (!ref && Plataforma.nombre !== "web") return;
      const txt = textos.join("\n\n") + "\n";
      const r = await dialogo({ titulo: t("ocHechoTitulo"), texto: t("ocHecho", hechas.length, palabras) + (saltadas ? " " + t("ocSaltadas", saltadas) : ""),
        botones: [{ texto: t("ocCopiar"), valor: "copiar" }, { texto: t("ocGuardarTxt"), valor: "txt" }, { texto: t("aceptar"), valor: "ok", clase: "primario" }] });
      if (r.boton === "copiar") { copiarTexto(txt); aviso(t("ocCopiado")); }
      else if (r.boton === "txt") {
        const ref2 = await Plataforma.guardarComo(nombreBase() + "_ocr.txt", new TextEncoder().encode(txt), "txt");
        if (ref2 || Plataforma.nombre === "web") aviso(t("cvGuardado"));
      }
    } catch (e) {
      if (!cancelado) {
        terminado = true; if (cierraDialogo) cierraDialogo(); await ventana;
        aviso(t("ocError"));
      } else aviso(t("ocCancelado"));
    } finally {
      terminado = true;
      if (hilo) cerrarHilo(hilo);
      if (pdfjsDoc) { try { pdfjsDoc.destroy(); } catch (e) { /* ya cerrado */ } }
      ocupadoCv = false;
    }
  }
  return { geometria, aPdf, capaDeTexto, textoEscribible, medidasLinea, formulario, ejecutar, IDIOMAS };
})();
if (typeof module !== "undefined") module.exports = Ocr;
