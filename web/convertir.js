// Nata PDF: grupo «Convertir» de la bandeja del visor (PDF a imágenes, sacar el texto, blanco y negro, comprimir, imagen a PDF)
// y las pantallas de «Crear» del inicio (unir varios PDF y PDF desde imágenes).
// Usa pdf-lib (cargarPdfLib, de organizar.js) y pdf.js (el mismo módulo que el visor). Se carga antes que app.js y usa
// sus ayudas ($, eh, t, dialogo, aviso, doc, bytesDoc, esPdf, sucio, selOrg, nombreBase, ocupado…) cuando se ejecuta.
"use strict";

// ---------------------------------------------------------------- utilidades comunes
const MAX_LADO_PX = 8000;   // tope del lado mayor de un lienzo: más reventaría la memoria del móvil
let ocupadoCv = false;
const progreso = txt => { const sp = $("cargando").firstElementChild; if (sp) sp.textContent = txt; };
const soltar = cv => { cv.width = 0; cv.height = 0; };
const aBlob = (cv, mime, q) => new Promise(ok => cv.toBlob(ok, mime, q));
const aBytesBlob = async b => new Uint8Array(await b.arrayBuffer());
const leerRef = it => Plataforma.leerArchivo(it.ref == null ? { nombre: it.nombre } : it.ref);
function formatoTam(n) {
  const f = new Intl.NumberFormat(LOCALE(), { maximumFractionDigits: 1 });
  return n >= 1048576 ? f.format(n / 1048576) + " MB" : f.format(Math.max(1, Math.round(n / 1024))) + " KB";
}

let promesaPdfjsCv = null;
function cargarPdfjsCv() {
  if (!promesaPdfjsCv) promesaPdfjsCv = import("./vendor/pdfjs/pdf.min.mjs").then(m => {
    if (!m.GlobalWorkerOptions.workerSrc) m.GlobalWorkerOptions.workerSrc = new URL("vendor/pdfjs/pdf.worker.min.mjs", document.baseURI).href;
    return m;
  }).catch(e => { promesaPdfjsCv = null; throw e; });
  return promesaPdfjsCv;
}
/** Abre el documento actual con pdf.js aparte del visor (con una copia de los bytes). Acuérdate de hacer destroy(). */
async function abrirParaConvertir() {
  const m = await cargarPdfjsCv();
  return await m.getDocument({
    data: bytesDoc.slice(), isEvalSupported: false,
    cMapUrl: new URL("vendor/pdfjs/cmaps/", document.baseURI).href, cMapPacked: true,
    standardFontDataUrl: new URL("vendor/pdfjs/standard_fonts/", document.baseURI).href
  }).promise;
}
/** Pinta la página i (desde 0) a «ppp» puntos por pulgada; con gris=true la pasa a escala de grises. Devuelve el canvas. */
async function pintarPagina(d, i, ppp, gris) {
  const p = await d.getPage(i + 1);
  const v0 = p.getViewport({ scale: 1 });
  let esc = ppp / 72;
  const mayor = Math.max(v0.width, v0.height) * esc;
  if (mayor > MAX_LADO_PX) esc *= MAX_LADO_PX / mayor;
  const v = p.getViewport({ scale: esc });
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.ceil(v.width)); cv.height = Math.max(1, Math.ceil(v.height));
  const cx = cv.getContext("2d", { alpha: false, willReadFrequently: !!gris });
  await p.render({ canvasContext: cx, viewport: v, background: "#fff" }).promise;
  p.cleanup();
  if (gris) {
    const im = cx.getImageData(0, 0, cv.width, cv.height), a = im.data;
    for (let k = 0; k < a.length; k += 4) { const g = (a[k] * 299 + a[k + 1] * 587 + a[k + 2] * 114) / 1000 | 0; a[k] = a[k + 1] = a[k + 2] = g; }
    cx.putImageData(im, 0, 0);
  }
  return { cv, w: v0.width, h: v0.height };   // w y h: tamaño de la página en puntos (con su giro)
}

// ---------------------------------------------------------------- ZIP mínimo («store», sin comprimir)
const TABLA_CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = TABLA_CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
/** archivos: [{nombre, datos:Uint8Array}] → Uint8Array con el .zip */
function crearZip(archivos) {
  const enc = new TextEncoder(), trozos = [], central = [];
  let pos = 0;
  const f = new Date(), hora = (f.getHours() << 11) | (f.getMinutes() << 5) | (f.getSeconds() >> 1), dia = ((f.getFullYear() - 1980) << 9) | ((f.getMonth() + 1) << 5) | f.getDate();
  for (const a of archivos) {
    const nom = enc.encode(a.nombre), crc = crc32(a.datos), n = a.datos.length;
    const loc = new DataView(new ArrayBuffer(30));
    loc.setUint32(0, 0x04034b50, true); loc.setUint16(4, 20, true); loc.setUint16(6, 0x0800, true);   // 0x0800: nombre en UTF-8
    loc.setUint16(8, 0, true); loc.setUint16(10, hora, true); loc.setUint16(12, dia, true);
    loc.setUint32(14, crc, true); loc.setUint32(18, n, true); loc.setUint32(22, n, true); loc.setUint16(26, nom.length, true); loc.setUint16(28, 0, true);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true); cen.setUint16(12, hora, true); cen.setUint16(14, dia, true);
    cen.setUint32(16, crc, true); cen.setUint32(20, n, true); cen.setUint32(24, n, true); cen.setUint16(28, nom.length, true);
    cen.setUint32(42, pos, true);
    trozos.push(new Uint8Array(loc.buffer), nom, a.datos);
    central.push(new Uint8Array(cen.buffer), nom);
    pos += 30 + nom.length + n;
  }
  const tamCentral = central.reduce((s, b) => s + b.length, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, archivos.length, true); fin.setUint16(10, archivos.length, true);
  fin.setUint32(12, tamCentral, true); fin.setUint32(16, pos, true);
  const todo = [...trozos, ...central, new Uint8Array(fin.buffer)];
  const salida = new Uint8Array(pos + tamCentral + 22);
  let o = 0; for (const b of todo) { salida.set(b, o); o += b.length; }
  return salida;
}

// ---------------------------------------------------------------- bandeja «Convertir»
let cvVista = null;   // null = lista de herramientas; "imagenes" o "comprimir" = su formulario
const NIVELES = { poco: [150, 0.8], medio: [110, 0.6], mucho: [80, 0.45] };

function herramientasConvertir(c) {
  if (!Visor.abierto()) { c.insertAdjacentHTML("beforeend", `<p class="nota">${eh(t("orgSoloPdf"))}</p>`); return; }
  const b = (id, texto, clase = "") => `<button id="${id}" class="${clase}">${eh(texto)}</button>`;
  if (!esPdf) {   // una imagen solo se puede pasar a PDF
    c.insertAdjacentHTML("beforeend", `<p class="nota">${eh(t("cvSoloImagen"))}</p><div class="org-fila">${b("cv-apdf", t("cvAPdf"), "primario")}</div>`);
    $("cv-apdf").onclick = imagenAbiertaAPdf;
    return;
  }
  if (cvVista === "imagenes") { formularioImagenes(c); return; }
  if (cvVista === "comprimir") { formularioComprimir(c); return; }
  c.insertAdjacentHTML("beforeend",
    `<div class="cv-menu">${b("cv-imagenes", t("cvImagenes"))}${b("cv-texto", t("cvTexto"))}${b("cv-gris", t("cvGris"))}${b("cv-comprimir", t("cvComprimir"))}</div>`);
  $("cv-imagenes").onclick = () => { cvVista = "imagenes"; abrirGrupo("convertir"); };
  $("cv-comprimir").onclick = () => { cvVista = "comprimir"; abrirGrupo("convertir"); };
  $("cv-texto").onclick = () => { contarUso("extraertexto"); sacarTexto(); };
  $("cv-gris").onclick = () => { contarUso("gris"); pasarAGris(); };
}

const opcionesHtml = (ops, sel) => ops.map(([v, tx]) => `<option value="${v}"${String(sel) === String(v) ? " selected" : ""}>${eh(tx)}</option>`).join("");
const campoCv = (id, nombre, ops, sel) => `<label class="cv-campo"><span>${eh(t(nombre))}</span><select id="${id}">${opcionesHtml(ops, sel)}</select></label>`;
function botonVolverCv(c) {
  c.insertAdjacentHTML("beforeend", `<div class="org-fila"><button id="cv-volver">‹ ${eh(t("volver"))}</button></div>`);
  $("cv-volver").onclick = () => { cvVista = null; abrirGrupo("convertir"); };
}

function formularioImagenes(c) {
  botonVolverCv(c);
  c.insertAdjacentHTML("beforeend",
    `<h3 class="cv-sub">${eh(t("cvImagenes"))}</h3>` +
    campoCv("cvi-formato", "cvFormato", [["png", "PNG"], ["jpg", "JPG"]], "png") +
    `<div id="cvi-calidad-caja">${campoCv("cvi-calidad", "cvCalidad", [["0.6", "60 %"], ["0.8", "80 %"], ["0.92", "92 %"]], "0.8")}</div>` +
    campoCv("cvi-ppp", "cvResol", [["72", "72 ppp"], ["150", "150 ppp"], ["300", "300 ppp"]], "150") +
    campoCv("cvi-pags", "cvPaginas", [["todas", t("cvTodas")], ...(selOrg.size ? [["marcadas", t("cvMarcadas", selOrg.size)]] : []), ["rango", t("cvRango")]], "todas") +
    `<input class="texto" id="cvi-rango" type="text" placeholder="${eh(t("cvRangoPH"))}" hidden>` +
    `<div class="org-fila"><button id="cvi-crear" class="primario">${eh(t("cvCrear"))}</button></div>`);
  const ajustar = () => { $("cvi-calidad-caja").hidden = $("cvi-formato").value !== "jpg"; $("cvi-rango").hidden = $("cvi-pags").value !== "rango"; };
  $("cvi-formato").onchange = $("cvi-pags").onchange = ajustar; ajustar();
  $("cvi-crear").onclick = () => { contarUso("imagenes"); pdfAImagenes(); };
}

function formularioComprimir(c) {
  botonVolverCv(c);
  c.insertAdjacentHTML("beforeend",
    `<h3 class="cv-sub">${eh(t("cvComprimir"))}</h3><p class="nota">${eh(t("cvComprimirAyuda"))}</p>` +
    campoCv("cvc-nivel", "cvNivel", [["poco", t("cvPoco")], ["medio", t("cvMedio")], ["mucho", t("cvMucho")]], "medio") +
    `<div class="org-fila"><button id="cvc-ir" class="primario">${eh(t("cvComprimir"))}</button></div>`);
  $("cvc-ir").onclick = () => contarUso("comprimir") || rehacerComoImagenes({ ...parametrosNivel($("cvc-nivel").value), gris: false, comprimir: true });
}
const parametrosNivel = n => ({ ppp: NIVELES[n][0], calidad: NIVELES[n][1] });

/** Páginas elegidas en el formulario → array de índices (o null si no es válido). */
function paginasElegidas() {
  const n = Visor.total(), modo = $("cvi-pags").value;
  if (modo === "todas") return Array.from({ length: n }, (_, i) => i);
  if (modo === "marcadas") return marcadas().filter(i => i < n);
  const partes = leerRangos($("cvi-rango").value, n);
  if (!partes) { aviso(t("orgRangoMal", n)); return null; }
  return Array.from(new Set(partes.flat())).sort((a, b) => a - b);
}

async function pdfAImagenes() {
  if (ocupadoCv) return;
  const idx = paginasElegidas();
  if (!idx || !idx.length) return;
  const jpg = $("cvi-formato").value === "jpg", ppp = +$("cvi-ppp").value, q = +$("cvi-calidad").value;
  const mime = jpg ? "image/jpeg" : "image/png", ext = jpg ? "jpg" : "png";
  ocupadoCv = true; ocupado(true);
  let d = null;
  try {
    d = await abrirParaConvertir();
    const archivos = [];
    for (let k = 0; k < idx.length; k++) {
      progreso(t("cvPagX", k + 1, idx.length));
      const { cv } = await pintarPagina(d, idx[k], ppp, false);
      const blob = await aBlob(cv, mime, q); soltar(cv);
      if (!blob) throw new Error("blob");
      archivos.push({ nombre: `${nombreBase()}_p${idx[k] + 1}.${ext}`, datos: await aBytesBlob(blob) });
    }
    ocupado(false);
    const ref = archivos.length === 1
      ? await Plataforma.guardarComo(archivos[0].nombre, archivos[0].datos, ext)
      : await Plataforma.guardarComo(nombreBase() + "_" + t("cvNombreImagenes") + ".zip", crearZip(archivos), "zip");
    if (ref || Plataforma.nombre === "web") aviso(t("cvGuardado"));
  } catch (e) { aviso(t("cvError")); }
  finally { ocupadoCv = false; ocupado(false); if (d) d.destroy(); }
}

async function sacarTexto() {
  if (ocupadoCv) return;
  ocupadoCv = true; ocupado(true);
  let d = null;
  try {
    d = await abrirParaConvertir();
    const n = d.numPages, paginas = [];
    let letras = 0;
    for (let i = 1; i <= n; i++) {
      progreso(t("cvPagX", i, n));
      const p = await d.getPage(i), tc = await p.getTextContent();
      let s = "", yAnt = null, altoAnt = 0;
      for (const it of tc.items) {
        if (typeof it.str !== "string") continue;
        const y = it.transform ? it.transform[5] : null;
        if (s && yAnt != null && y != null && Math.abs(y - yAnt) > Math.max(2, altoAnt * 0.5) && !s.endsWith("\n")) s += "\n";
        s += it.str;
        if (it.hasEOL) s += "\n";
        if (it.str.trim()) { yAnt = y; altoAnt = it.height || 0; }
      }
      letras += s.replace(/\s/g, "").length;
      paginas.push(s.trim());
      p.cleanup();
    }
    if (letras < Math.max(20, 5 * n)) { aviso(t("cvEscaneado")); return; }
    const txt = paginas.map((s, i) => t("cvPagTxt", i + 1) + "\n\n" + s).join("\n\n") + "\n";
    ocupado(false);
    const ref = await Plataforma.guardarComo(nombreBase() + ".txt", new TextEncoder().encode(txt), "txt");
    if (ref || Plataforma.nombre === "web") aviso(t("cvGuardado"));
  } catch (e) { aviso(t("cvError")); }
  finally { ocupadoCv = false; ocupado(false); if (d) d.destroy(); }
}

function pasarAGris() { rehacerComoImagenes({ ppp: 150, calidad: 0.85, gris: true, comprimir: false }); }

/** Pinta cada página, rehace el PDF con imágenes y lo deja como documento abierto con cambios sin guardar. */
async function rehacerComoImagenes(o) {
  if (ocupadoCv || ocupadoOrg) return;
  const r = await dialogo({ titulo: t("cvRasterTitulo"), texto: t("cvRasterTexto"),
    botones: [{ texto: t("cancelar"), valor: null }, { texto: t("cvContinuar"), valor: "ok", clase: "primario" }] });
  if (r.boton !== "ok") return;
  ocupadoCv = true; ocupado(true);
  let d = null;
  try {
    const L = await cargarPdfLib();
    d = await abrirParaConvertir();
    const nuevo = await L.PDFDocument.create(), n = d.numPages;
    for (let i = 0; i < n; i++) {
      progreso(t("cvPagX", i + 1, n));
      const { cv, w, h } = await pintarPagina(d, i, o.ppp, o.gris);
      const blob = await aBlob(cv, "image/jpeg", o.calidad); soltar(cv);
      if (!blob) throw new Error("blob");
      const img = await nuevo.embedJpg(await aBytesBlob(blob));
      nuevo.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
    }
    const salida = await nuevo.save();
    if (o.comprimir && salida.length >= bytesDoc.length) { aviso(t("cvNoMenor", formatoTam(bytesDoc.length), formatoTam(salida.length))); return; }
    const antes = bytesDoc.length, pag = Visor.pagina();
    apuntarCambio();
    bytesDoc = salida; sucio = true; refrescarSucio();
    await Visor.abrir(salida.slice(), { tamAbrir: AJ.tamAbrir });
    Visor.limpiarBusqueda(); cerrarBusqueda();
    Visor.irA(Math.min(pag, Visor.total() - 1));
    textoCabecera();
    aviso(o.comprimir ? t("cvReducido", formatoTam(antes), formatoTam(salida.length)) : t("cvGrisHecho"));
  } catch (e) { aviso(t("cvError")); }
  finally { ocupadoCv = false; ocupado(false); if (d) d.destroy(); }
}

// ---------------------------------------------------------------- imágenes a PDF (compartido por la bandeja y «PDF desde imágenes»)
/** Orientación EXIF (1-8) de un JPG; 1 si no hay. */
function orientacionExif(b) {
  try { return leerOrientacion(b); } catch (e) { return 1; }   // EXIF roto: como si no hubiera
}
function leerOrientacion(b) {
  if (b.length < 4 || b[0] !== 0xFF || b[1] !== 0xD8) return 1;
  let p = 2;
  while (p + 4 < b.length && b[p] === 0xFF) {
    const marca = b[p + 1], lon = (b[p + 2] << 8) | b[p + 3];
    if (marca === 0xE1 && b[p + 4] === 0x45 && b[p + 5] === 0x78) {   // «Ex(if)»
      const o = p + 10, le = b[o] === 0x49, dv = new DataView(b.buffer, b.byteOffset, b.length);
      const u16 = x => dv.getUint16(x, le), u32 = x => dv.getUint32(x, le);
      let e = o + u32(o + 4);
      const n = u16(e); e += 2;
      for (let k = 0; k < n; k++, e += 12) if (u16(e) === 0x0112) return u16(e + 8) || 1;
      return 1;
    }
    if (marca === 0xDA) break;
    p += 2 + lon;
  }
  return 1;
}
const tipoImagen = b => (b[0] === 0xFF && b[1] === 0xD8) ? "jpg" : (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E) ? "png" : "otro";

/** Pasa cualquier imagen a JPG por canvas respetando la orientación EXIF. Devuelve {bytes, w, h}. */
async function imagenPorCanvas(bytes) {
  const blob = new Blob([bytes]);
  let bmp;
  try { bmp = await createImageBitmap(blob, { imageOrientation: "from-image" }); } catch (e) { bmp = await createImageBitmap(blob); }
  const cv = document.createElement("canvas"); cv.width = bmp.width; cv.height = bmp.height;
  const cx = cv.getContext("2d", { alpha: false });
  cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(bmp, 0, 0);
  bmp.close && bmp.close();
  const w = cv.width, h = cv.height, jb = await aBlob(cv, "image/jpeg", 0.9); soltar(cv);
  if (!jb) throw new Error("jpg");
  return { bytes: await aBytesBlob(jb), w, h };
}

const TAM_PAG = { a4: [595.28, 841.89], carta: [612, 792] };
/** lista: [Uint8Array de imágenes]; o: {tam:"imagen"|"a4"|"carta", margen:0|28}. Devuelve los bytes del PDF. */
async function imagenesAPdf(lista, o, alAvanzar) {
  const L = await cargarPdfLib(), pdf = await L.PDFDocument.create();
  for (let k = 0; k < lista.length; k++) {
    if (alAvanzar) alAvanzar(k + 1, lista.length);
    const b = lista[k], tipo = tipoImagen(b);
    let img;
    if (tipo === "png") img = await pdf.embedPng(b);
    else if (tipo === "jpg" && orientacionExif(b) === 1) img = await pdf.embedJpg(b);
    else img = await pdf.embedJpg((await imagenPorCanvas(b)).bytes);
    // tamaño de la hoja: con «como la imagen» se pasa de píxeles a puntos (con tope); si no, A4/Carta girada según la imagen
    let [pw, ph] = [img.width, img.height];
    if (o.tam === "imagen") {
      let e = 0.75; const mayor = Math.max(pw, ph) * e; if (mayor > 1500) e *= 1500 / mayor;
      pw = pw * e + 2 * o.margen; ph = ph * e + 2 * o.margen;
    } else {
      [pw, ph] = TAM_PAG[o.tam];
      if (img.width > img.height) [pw, ph] = [ph, pw];
    }
    const caja = [pw - 2 * o.margen, ph - 2 * o.margen], e = Math.min(caja[0] / img.width, caja[1] / img.height);
    const w = img.width * e, h = img.height * e;
    pdf.addPage([pw, ph]).drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  return await pdf.save();
}

async function imagenAbiertaAPdf() {
  if (ocupadoCv) return;
  ocupadoCv = true; ocupado(true);
  try {
    const bytes = await imagenesAPdf([bytesDoc], { tam: "imagen", margen: 0 });
    ocupado(false);
    const ref = await Plataforma.guardarComo(nombreBase().replace(/\.(jpe?g|png|webp)$/i, "") + ".pdf", bytes, "pdf");
    if (ref || Plataforma.nombre === "web") aviso(t("cvGuardado"));
  } catch (e) { aviso(t("cvError")); }
  finally { ocupadoCv = false; ocupado(false); }
}

// ---------------------------------------------------------------- pantalla «Crear»: unir PDF y PDF desde imágenes
let cr = null;   // {modo:"unir"|"imagenes", items:[{ref, nombre, bytes?, url?}], tam, margen}

function abrirCrear(modo) {
  if (cr) cr.items.forEach(liberarItem);
  cr = { modo, items: [], tam: "imagen", margen: 0 };
  pintarCrear();
  mostrar("crear");
  anadirACrear();
}
function liberarItem(it) { if (it.url) URL.revokeObjectURL(it.url); }
function cerrarCrear() { if (cr) cr.items.forEach(liberarItem); cr = null; mostrar("inicio"); }

async function anadirACrear() {
  if (!cr || ocupadoCv) return;
  const unir = cr.modo === "unir";
  let l;
  try { l = await Plataforma.elegirArchivos({ multiple: true, tipos: unir ? ["application/pdf"] : ["image/jpeg", "image/png", "image/webp"] }); }
  catch (e) { aviso(t("errAbrir")); return; }
  if (!cr || !l || !l.length) { if (cr && !cr.items.length) pintarCrear(); return; }
  if (!unir) {   // las imágenes se leen ya para poder enseñar la miniatura
    ocupadoCv = true; ocupado(true);
    try {
      for (let k = 0; k < l.length; k++) {
        progreso(t("cvPagX", k + 1, l.length));
        try { const bytes = await leerRef(l[k]); l[k].bytes = bytes; l[k].url = URL.createObjectURL(new Blob([bytes])); }
        catch (e) { aviso(t("crFalla", l[k].nombre)); l[k] = null; }
      }
    } finally { ocupadoCv = false; ocupado(false); }
  }
  if (!cr) return;
  l.filter(Boolean).forEach(a => cr.items.push({ ref: a.ref, nombre: a.nombre, bytes: a.bytes, url: a.url }));
  pintarCrear();
}

function pintarCrear() {
  if (!cr) return;
  const unir = cr.modo === "unir";
  $("crtitulo").textContent = t(unir ? "unir" : "deImagenes");
  const cuerpo = $("crcuerpo");
  let h = "";
  if (!cr.items.length) h += `<div class="vacio">${eh(t("crVacio"))}</div>`;
  else {
    h += `<div class="tarjeta" id="crlista">` + cr.items.map((it, i) =>
      `<div class="fila" data-i="${i}">` +
      (it.url ? `<img class="cr-mini" src="${it.url}" alt="">` : ic("doc")) +
      `<div class="info"><div class="t">${eh(it.nombre)}</div></div>` +
      `<button class="mas" data-a="sube" aria-label="${eh(t("crSubir"))}"${i === 0 ? " disabled" : ""}>↑</button>` +
      `<button class="mas" data-a="baja" aria-label="${eh(t("crBajar"))}"${i === cr.items.length - 1 ? " disabled" : ""}>↓</button>` +
      `<button class="mas" data-a="quita" aria-label="${eh(t("crQuitar"))}">✕</button></div>`).join("") + `</div>`;
  }
  if (!unir) h +=
    `<div class="tarjeta">${campoCv("cr-tam", "crTamPag", [["imagen", t("crComoImagen")], ["a4", "A4"], ["carta", t("crCarta")]], cr.tam)}` +
    campoCv("cr-margen", "crMargen", [["0", t("crSinMargen")], ["28", t("crPequeno")]], cr.margen) + `</div>`;
  h += `<div class="org-fila"><button id="cr-mas">${eh(t("crAnadir"))}</button>` +
    `<button id="cr-hacer" class="primario"${cr.items.length ? "" : " disabled"}>${eh(t(unir ? "crUnirBtn" : "crCrearBtn"))}</button></div>`;
  cuerpo.innerHTML = h;
  cuerpo.querySelectorAll("#crlista .fila").forEach(f => f.querySelectorAll("button").forEach(b => {
    b.onclick = () => {
      const i = +f.dataset.i, a = b.dataset.a;
      if (a === "quita") { liberarItem(cr.items[i]); cr.items.splice(i, 1); }
      else { const j = i + (a === "sube" ? -1 : 1); [cr.items[i], cr.items[j]] = [cr.items[j], cr.items[i]]; }
      pintarCrear();
    };
  }));
  if (!unir) {
    $("cr-tam").onchange = () => { cr.tam = $("cr-tam").value; };
    $("cr-margen").onchange = () => { cr.margen = +$("cr-margen").value; };
  }
  $("cr-mas").onclick = anadirACrear;
  $("cr-hacer").onclick = () => { contarUso(unir ? "unir" : "imgs"); return unir ? unirPdfs() : pdfDesdeImagenes(); };
}

/** Guarda el PDF creado y, si se ha guardado en un sitio que se puede volver a leer, lo abre en el visor. */
async function guardarYAbrirCreado(nombre, bytes) {
  ocupado(false);
  const ref = await Plataforma.guardarComo(nombre, bytes, "pdf");
  if (!ref) { if (Plataforma.nombre === "web") aviso(t("crHecho")); return; }
  if (cr) cr.items.forEach(liberarItem);
  cr = null;
  await abrirDocumento(ref, nombre);
}

async function unirPdfs() {
  if (!cr || ocupadoCv) return;
  if (cr.items.length < 2) { aviso(t("crMinPdf")); return; }
  ocupadoCv = true; ocupado(true);
  try {
    const L = await cargarPdfLib(), salida = await L.PDFDocument.create(), fallos = [];
    for (let k = 0; k < cr.items.length; k++) {
      const it = cr.items[k];
      progreso(t("cvPagX", k + 1, cr.items.length));
      try {
        const o = await L.PDFDocument.load(await leerRef(it));   // los cifrados lanzan error aquí
        (await salida.copyPages(o, o.getPageIndices())).forEach(p => salida.addPage(p));
      } catch (e) { fallos.push(it.nombre); }
    }
    if (fallos.length) {
      ocupado(false);
      const sigue = salida.getPageCount() > 0;
      const r = await dialogo({ titulo: t("crFallaTitulo"), texto: t("crFallaTexto", fallos.join(", ")),
        botones: sigue ? [{ texto: t("cancelar"), valor: null }, { texto: t("crSeguir"), valor: "ok", clase: "primario" }] : [{ texto: t("aceptar"), valor: null }] });
      if (r.boton !== "ok") return;
      ocupado(true);
    }
    await guardarYAbrirCreado(t("crUnido") + ".pdf", await salida.save());
  } catch (e) { aviso(t("cvError")); }
  finally { ocupadoCv = false; ocupado(false); }
}

async function pdfDesdeImagenes() {
  if (!cr || ocupadoCv) return;
  if (!cr.items.length) { aviso(t("crMinImg")); return; }
  ocupadoCv = true; ocupado(true);
  try {
    const bytes = await imagenesAPdf(cr.items.map(i => i.bytes), { tam: cr.tam, margen: cr.margen }, (k, n) => progreso(t("cvPagX", k, n)));
    await guardarYAbrirCreado(t("crImagenesNombre") + ".pdf", bytes);
  } catch (e) { aviso(t("cvError")); }
  finally { ocupadoCv = false; ocupado(false); }
}
