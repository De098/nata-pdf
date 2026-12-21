// Reparar un PDF dañado (0.6 parte 7). Se ofrece sola cuando un PDF no se abre, y está en Convertir → «Reparar»
// para los que se abren pero van mal. Intentos, de mejor a peor (se para en el primero que pdf.js abra entero):
//  0) quitar lo que haya delante de «%PDF-» (descargas con cabeceras pegadas, adjuntos mal guardados);
//  1) PC: qpdf rehace el archivo entero (índice, longitudes de los streams, final cortado…);
//  2) pdf-lib: lee los objetos uno a uno sin fiarse del índice y lo escribe de nuevo; si el árbol de páginas
//     está roto, busca las páginas sueltas y hace uno nuevo;
//  3) rescate: pdf.js pinta las páginas que pueda y se hace un PDF de imágenes. Antes se pregunta, porque el
//     texto deja de poder seleccionarse.
// Usa de convertir.js: abrirBytesPdfjs, pintarPagina, aBlob, progreso, botonVolverCv y aplicarSalida.

const RP_PPP = 150, RP_CALIDAD = 0.85;

/** Dónde empieza «%PDF-» dentro del primer KB (-1 si no está). */
function posicionPdf(b) {
  const n = Math.min(b.length - 5, 1024);
  for (let i = 0; i <= n; i++) if (b[i] === 0x25 && b[i + 1] === 0x50 && b[i + 2] === 0x44 && b[i + 3] === 0x46 && b[i + 4] === 0x2D) return i;
  return -1;
}
/** ¿Son los bytes de un PDF (aunque lleven algo delante)? Para ofrecer la reparación al fallar al abrir. */
const parecePdf = b => !!b && b.length > 16 && posicionPdf(b) >= 0;

/** Trozo de bytes como texto latín-1 (para buscar palabras clave sin descodificar el archivo entero). */
function latin1(b, a, z) {
  let s = "";
  for (let i = a; i < z; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, Math.min(z, i + 8192)));
  return s;
}

/** Fallos que se ven sin abrirlo: final cortado (sin %%EOF) e índice que falta o no apunta a su sitio. */
function fallosVisibles(b) {
  const cola = latin1(b, Math.max(0, b.length - 2048), b.length), f = [];
  if (!/%%EOF/.test(cola)) f.push("rpCortado");
  const re = /startxref\s+(\d+)/g; let m, ult = null;
  while ((m = re.exec(cola))) ult = +m[1];
  if (ult == null || ult >= b.length || !/^\s*(xref|\d+\s+\d+\s+obj)/.test(latin1(b, ult, Math.min(b.length, ult + 40)))) f.push("rpIndice");
  return f;
}

/** Número de páginas si pdf.js lo abre y lee todas sus páginas; 0 si no. */
async function abreEntero(bytes) {
  let d = null;
  try {
    d = await abrirBytesPdfjs(bytes.slice());
    for (let i = 1; i <= d.numPages; i++) await d.getPage(i);
    return d.numPages;
  } catch (e) { return 0; }
  finally { if (d) d.destroy(); }
}

/** pdf-lib: lee los objetos uno a uno (no se fía del índice) y lo escribe de nuevo, con TODO lo que haya (conservar). {bytes, arbol: se rehizo el árbol de páginas}. */
async function repararConPdfLib(bytes) {
  const L = await cargarPdfLib();
  const opc = { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false };
  const d = await L.PDFDocument.load(bytes, opc);
  let n = 0;
  try { n = d.getPageCount(); } catch (e) { n = 0; }
  if (n) return { bytes: await d.save({ useObjectStreams: false, conservar: true }), arbol: false };
  if (!rehacerArbol(L, d)) throw new Error("sinPaginas");
  // el /Pages nuevo es un diccionario suelto para pdf-lib hasta volver a leerlo: se guarda sin que mire las páginas
  const salida = await d.save({ useObjectStreams: false, conservar: true, addDefaultPage: false, updateFieldAppearances: false });
  const otra = await L.PDFDocument.load(salida, opc);   // se comprueba que el árbol nuevo se lee
  if (!otra.getPageCount()) throw new Error("sinPaginas");
  return { bytes: salida, arbol: true };
}

/** Árbol de páginas roto: junta las páginas sueltas (en el orden del archivo) bajo un /Pages nuevo.
 *  Lo que heredaban del árbol viejo (tamaño, recursos, giro) se copia a cada página si aún se puede leer. */
function rehacerArbol(L, d) {
  const ctx = d.context, N = n => L.PDFName.of(n), pags = [];
  for (const [ref, o] of ctx.enumerateIndirectObjects()) {
    if (o instanceof L.PDFDict && o.get(N("Type")) === N("Page")) pags.push([ref, o]);
  }
  if (!pags.length) return false;
  const heredado = (p, clave) => {
    let o = p;
    for (let k = 0; o && k < 30; k++) {   // tope por si los /Parent dan vueltas
      const v = o.get(N(clave)); if (v) return v;
      let padre; try { padre = o.lookup(N("Parent")); } catch (e) { padre = null; }
      o = padre instanceof L.PDFDict ? padre : null;
    }
    return null;
  };
  const arbol = ctx.obj({ Type: "Pages", Kids: pags.map(([r]) => r), Count: pags.length });
  const refArbol = ctx.register(arbol);
  for (const [, p] of pags) {
    for (const clave of ["MediaBox", "Resources", "Rotate", "CropBox"]) if (!p.get(N(clave))) { const v = heredado(p, clave); if (v) p.set(N(clave), v); }
    if (!p.get(N("MediaBox"))) p.set(N("MediaBox"), ctx.obj([0, 0, 595.28, 841.89]));   // sin tamaño: A4
    if (!p.get(N("Resources"))) p.set(N("Resources"), ctx.obj({}));
    p.set(N("Parent"), refArbol);
  }
  d.catalog.set(N("Pages"), refArbol);
  return true;
}

/** Primer PDF de la lista que pdf.js abre con alguna página (para el rescate), o null. Acuérdate de hacer destroy(). */
async function abrirParaRescate(fuentes) {
  for (const b of fuentes) {
    if (!b) continue;
    try { const d = await abrirBytesPdfjs(b.slice()); if (d.numPages) return d; d.destroy(); } catch (e) { /* el siguiente */ }
  }
  return null;
}

/** Rescate: pinta con pdf.js las páginas que pueda y hace un PDF de imágenes del mismo tamaño de página.
 *  {bytes, ok, total} o null si no sale ninguna. Cierra d. */
async function rescatarComoImagen(d) {
  const L = await cargarPdfLib();
  try {
    const nuevo = await L.PDFDocument.create();
    let ok = 0;
    for (let i = 0; i < d.numPages; i++) {
      progreso(t("cvPagX", i + 1, d.numPages));
      try {
        const { cv, w, h } = await pintarPagina(d, i, RP_PPP);
        const jpg = new Uint8Array(await (await aBlob(cv, "image/jpeg", RP_CALIDAD)).arrayBuffer());
        cv.width = cv.height = 0;
        const im = await nuevo.embedJpg(jpg);
        nuevo.addPage([w, h]).drawImage(im, { x: 0, y: 0, width: w, height: h });
        ok++;
      } catch (e) { /* esta página no se deja pintar: se salta */ }
    }
    return ok ? { bytes: await nuevo.save(), ok, total: d.numPages } : null;
  } finally { d.destroy(); }
}

/** Repara unos bytes. Devuelve {bytes, cambios: [claves de texto], rescate: {ok, total} | null},
 *  {cancelado: true} si se dice que no al rescate como imagen, o null si no hay forma. */
async function repararBytes(entrada) {
  const p0 = posicionPdf(entrada);
  if (p0 < 0) return null;
  const cambios = [];
  let b = entrada;
  if (p0 > 0) { b = entrada.slice(p0); cambios.push("rpBasura"); }
  cambios.push(...fallosVisibles(b));
  // 1) PC: qpdf
  if (Plataforma.puedeReparar) {
    try {
      const r = await Plataforma.repararPdf(b);
      if (await abreEntero(r.bytes)) { if (r.avisos && !cambios.length) cambios.push("rpEstructura"); return { bytes: r.bytes, cambios, rescate: null }; }
    } catch (e) { /* se prueba con pdf-lib */ }
  }
  // 2) pdf-lib
  let rehecho = null;
  try {
    const r = await repararConPdfLib(b);
    rehecho = r.bytes;
    if (r.arbol) cambios.push("rpPaginas");
    if (await abreEntero(rehecho)) return { bytes: rehecho, cambios, rescate: null };
  } catch (e) { /* queda el rescate */ }
  // 3) rescate como imagen, preguntando antes (solo si pdf.js lo abre y hay algo que rescatar)
  const dr = await abrirParaRescate([rehecho, b]);
  if (!dr) return null;
  const carg = $("cargando"), visible = !carg.hidden;
  carg.hidden = true;
  const q = await dialogo({ titulo: t("rpImgTitulo"), texto: t("rpImgTexto"),
    botones: [{ texto: t("cancelar"), valor: null }, { texto: t("cvContinuar"), valor: "ok", clase: "primario" }] });
  carg.hidden = !visible;
  if (q.boton !== "ok") { dr.destroy(); return { cancelado: true }; }
  const r = await rescatarComoImagen(dr);
  return r ? { bytes: r.bytes, cambios: cambios.filter(k => k !== "rpPaginas"), rescate: { ok: r.ok, total: r.total } } : null;
}

/** Aviso con lo que se ha arreglado. */
function textoReparado(r) {
  const partes = r.cambios.map(k => t(k));
  if (r.rescate) partes.push(t("rpRescate", r.rescate.ok, r.rescate.total));
  return partes.length ? t("rpHecho", partes.join(", ")) : t("rpLimpio");
}

/** «informe.pdf» → «informe (reparado).pdf». */
const nombreReparado = nombre => String(nombre || "documento").replace(/\.pdf$/i, "") + " (" + t("rpSufijo") + ").pdf";

/** Al fallar al abrir (app.js → cargarEnVisor): pregunta si se intenta reparar. Devuelve el resultado de repararBytes
 *  si ha salido bien; null si se dice que no; lanza Error("noReparable") si no ha habido forma. */
async function ofrecerReparar(bytes, nombre) {
  const carg = $("cargando"), visible = !carg.hidden;
  carg.hidden = true;
  const q = await dialogo({ titulo: t("rpTitulo"), texto: t("rpNoAbre", nombre),
    botones: [{ texto: t("cancelar"), valor: null }, { texto: t("rpIntentar"), valor: "ok", clase: "primario" }] });
  if (q.boton !== "ok") { carg.hidden = !visible; return null; }
  const sp = carg.firstElementChild, antes = sp ? sp.textContent : "";
  if (sp) sp.textContent = t("rpReparando");
  carg.hidden = false;
  let r;
  try { r = await repararBytes(bytes); }
  catch (e) { r = null; }
  finally { if (sp) sp.textContent = antes; carg.hidden = !visible; }
  if (r && r.cancelado) return null;
  if (!r) throw new Error("noReparable");
  return r;
}

// ---------------------------------------------------------------- Convertir → Reparar (el documento abierto)
function formularioReparar(c) {
  botonVolverCv(c);
  c.insertAdjacentHTML("beforeend",
    `<h3 class="cv-sub">${eh(t("rpHerr"))}</h3><p class="nota">${eh(t("rpAyuda"))}</p>` +
    `<div class="org-fila"><button id="cvr-ir" class="primario">${eh(t("rpBoton"))}</button></div>`);
  $("cvr-ir").onclick = () => { contarUso("reparar"); repararAbierto(); };
}

async function repararAbierto() {
  if (ocupadoCv || ocupadoOrg) return;
  if (!esPdf) { aviso(t("orgSoloPdf")); return; }
  if (bloqueaSoloLectura()) return;
  ocupadoCv = true; ocupado(true); progreso(t("rpReparando"));
  try {
    const r = await repararBytes(bytesDoc.slice());
    if (r && r.cancelado) return;
    if (!r) { aviso(t("rpNoSe")); return; }
    await aplicarSalida(r.bytes, textoReparado(r));
  } catch (e) { aviso(t("rpNoSe")); }
  finally { ocupadoCv = false; ocupado(false); }
}
