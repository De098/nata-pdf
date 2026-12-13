// Nata PDF: grupo «Convertir» de la bandeja del visor (PDF a imágenes, sacar el texto, blanco y negro, comprimir, imagen a PDF)
// y las pantallas de «Crear» del inicio (unir varios PDF y PDF desde imágenes).
// Usa pdf-lib (cargarPdfLib, de organizar.js) y pdf.js (el mismo módulo que el visor). Se carga antes que app.js y usa
// sus ayudas ($, eh, t, dialogo, aviso, doc, bytesDoc, esPdf, sucio, selOrg, nombreBase, ocupado…) cuando se ejecuta.
"use strict";

// ---------------------------------------------------------------- utilidades comunes
const MAX_LADO_PX = 8000;   // tope del lado mayor de un lienzo: más reventaría la memoria del móvil
let ocupadoCv = false;
// Recuadro de espera común de toda la app (#cargando): ocupado(true) lo saca (si tarda más de medio segundo), progreso(txt) cambia
// su texto y ocupado(false) lo quita. Sin botón y sin cerrarse al pulsar fuera, Escape o atrás. Si recorre páginas o imágenes, el
// texto es «Página X de Y» (cvPagX) o «Imagen X de Y» (cvImgX).
const progreso = txt => { const sp = $("cargando").firstElementChild; if (sp) sp.textContent = txt; };
let ultimoRespiro = 0;
/** Como progreso(t(clave, k, n)) para bucles que no esperan nada de verdad: además cede el hilo (como mucho cada 50 ms) para que
 *  el número llegue a pintarse sin ralentizar el bucle. */
async function progresoCede(clave, k, n) {
  progreso(t(clave, k, n));
  if (performance.now() - ultimoRespiro > 50) { await new Promise(r => setTimeout(r, 0)); ultimoRespiro = performance.now(); }
}
// Aviso de «esto va a tardar» antes de los trabajos largos (OCR y mejorar letras). Se calcula tirando por lo alto: la primera vez con
// SEG_INICIO, pensado para un equipo lento; después, con lo que tardó de verdad en este aparato la última vez, por MARGEN_TARDA.
const SEG_INICIO = { ocr: { pc: 10, movil: 40 }, letras: { pc: 1, movil: 4 } };   // segundos por página / por millón de puntos de la imagen nueva
const MARGEN_TARDA = 2, AVISO_TARDA = 60, CLAVE_TARDA = "nata.tarda";             // se avisa a partir de AVISO_TARDA segundos
const leerTarda = () => { try { return JSON.parse(localStorage.getItem(CLAVE_TARDA)) || {}; } catch (e) { return {}; } };
/** Segundos que puede tardar, por lo alto, un trabajo de «n» páginas (o millones de puntos). */
function calcularTarda(tipo, n) {
  const m = leerTarda()[tipo];
  return n * (m > 0 ? m * MARGEN_TARDA : SEG_INICIO[tipo][Plataforma.nombre === "android" ? "movil" : "pc"]);
}
/** Apunta lo que ha tardado de verdad. Si esta vez ha ido más rápido, baja solo a medias: otro documento puede ser más pesado. */
function anotarTarda(tipo, n, seg) {
  if (!(n > 0) || !(seg > 0)) return;
  const o = leerTarda(), v = seg / n;
  o[tipo] = o[tipo] > v ? (o[tipo] + v) / 2 : v;
  try { localStorage.setItem(CLAVE_TARDA, JSON.stringify(o)); } catch (e) { /* sin almacenamiento */ }
}
/** Segundos → «8 min», «25 min», «2 h 30 min», siempre redondeando hacia arriba. */
function textoTarda(seg) {
  let m = Math.ceil(seg / 60);
  m = m <= 10 ? m : m <= 60 ? Math.ceil(m / 5) * 5 : Math.ceil(m / 30) * 30;
  const h = Math.floor(m / 60), r = m % 60;
  return (h ? h + " h" : "") + (h && r ? " " : "") + (r || !h ? r + " min" : "");
}
/** Si va para largo, lo dice y pregunta si se empieza. clave: texto con la cuenta ({0} = cuantos). Devuelve false si se cancela. */
async function avisarTarda(tipo, n, titulo, clave, cuantos) {
  const seg = calcularTarda(tipo, n);
  if (seg <= AVISO_TARDA) return true;
  const texto = t(clave, cuantos) + " " + t("tdCalculo", textoTarda(seg)) + "\n" + t(Plataforma.nombre === "android" ? "tdMovil" : "tdPc");
  ocupado(false);
  const r = await dialogo({ titulo, texto, centrado: true, botones: [{ texto: t("cancelar"), valor: null }, { texto: t("tdEmpezar"), valor: "ok", clase: "primario" }] });
  if (r.boton !== "ok") return false;
  ocupado(true);
  return true;
}
const soltar = cv => { cv.width = 0; cv.height = 0; };
const aBlob = (cv, mime, q) => new Promise(ok => cv.toBlob(ok, mime, q));
const aBytesBlob = async b => new Uint8Array(await b.arrayBuffer());
const leerRef = it => Plataforma.leerArchivo(it.ref == null ? { nombre: it.nombre } : it.ref);
function formatoTam(n) {
  const f = new Intl.NumberFormat(LOCALE(), { maximumFractionDigits: 1 });
  return n >= 1048576 ? f.format(n / 1048576) + " MB" : f.format(Math.max(1, Math.round(n / 1024))) + " KB";
}

/** pdf.js con el hilo de trabajo compartido de toda la app (visor.js: cargarPdfjs / opcionesPdfjs). */
function cargarPdfjsCv() { return cargarPdfjs(); }
/** Abre el documento actual con pdf.js aparte del visor (con una copia de los bytes). Acuérdate de hacer destroy(). */
async function abrirParaConvertir() { return abrirBytesPdfjs(bytesDoc.slice()); }
/** Abre unos bytes cualesquiera con pdf.js (se quedan suyos: no pasar bytesDoc sin copiar). */
async function abrirBytesPdfjs(datos) {
  const m = await cargarPdfjsCv();
  return await m.getDocument(opcionesPdfjs(datos)).promise;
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
  if (cvVista === "sacarimg") { formularioSacarImg(c); return; }
  if (cvVista === "reparar") { formularioReparar(c); return; }   // reparar.js
  if (cvVista === "epub") { formularioEpub(c); return; }         // epub.js
  if (cvVista === "imponer") { formularioImponer(c); return; }   // imponer.js
  if (cvVista === "poster") { formularioPoster(c); return; }     // imponer.js
  if (cvVista === "tablas") { Tablas.formulario(c); return; }    // tablas.js
  if (cvVista === "pdfa") { PdfA.formulario(c); return; }        // pdfa.js
  if (cvVista === "ocr") { Ocr.formulario(c); return; }          // ocr.js
  if (cvVista === "mejorarimg") { MejorarImg.formulario(c); return; }   // mejorarimg.js
  if (cvVista === "colorletra") { ColorLetra.formulario(c); return; }   // colorletra.js
  c.insertAdjacentHTML("beforeend",
    `<div class="cv-menu">${b("cv-imagenes", t("cvImagenes"))}${b("cv-sacarimg", t("cvSacarImg"))}${b("cv-texto", t("cvTexto"))}${b("cv-tablas", t("tbTitulo"))}${b("cv-gris", t("cvGris"))}${b("cv-colorletra", t("clTitulo"))}${b("cv-comprimir", t("cvComprimir"))}${b("cv-pdfa", t("paTitulo"))}${b("cv-ocr", t("ocTitulo"))}${b("cv-mejorarimg", t("miTitulo"))}${b("cv-imponer", t("imTitulo"))}${b("cv-poster", t("poTitulo"))}${b("cv-reparar", t("rpHerr"))}${b("cv-epub", t("epHerr"))}</div>`);
  ["tablas", "pdfa", "ocr", "mejorarimg", "poster"].forEach(v => { $("cv-" + v).onclick = () => { cvVista = v; abrirGrupo("convertir"); }; });
  $("cv-epub").onclick = () => { cvVista = "epub"; abrirGrupo("convertir"); };
  $("cv-reparar").onclick = () => { cvVista = "reparar"; abrirGrupo("convertir"); };
  $("cv-imponer").onclick = () => { cvVista = "imponer"; abrirGrupo("convertir"); };
  $("cv-imagenes").onclick = () => { cvVista = "imagenes"; abrirGrupo("convertir"); };
  $("cv-comprimir").onclick = () => { cvVista = "comprimir"; abrirGrupo("convertir"); };
  $("cv-sacarimg").onclick = () => { cvVista = "sacarimg"; abrirGrupo("convertir"); };
  $("cv-texto").onclick = () => { contarUso("extraertexto"); sacarTexto(); };
  $("cv-gris").onclick = () => { contarUso("gris"); pasarAGris(); };
  $("cv-colorletra").onclick = () => { cvVista = "colorletra"; abrirGrupo("convertir"); };
}

const opcionesHtml = (ops, sel) => ops.map(([v, tx]) => `<option value="${v}"${String(sel) === String(v) ? " selected" : ""}>${eh(tx)}</option>`).join("");
const campoCv = (id, nombre, ops, sel) => `<label class="cv-campo"><span>${eh(t(nombre))}</span><select id="${id}">${opcionesHtml(ops, sel)}</select></label>`;
function botonVolverCv(c) {
  c.insertAdjacentHTML("beforeend", `<div class="org-fila"><button id="cv-volver" class="flecha-atras">${eh(t("volver"))}</button></div>`);
  $("cv-volver").onclick = () => { cvVista = null; abrirGrupo("convertir"); };
}

/** Desplegable «Páginas» (todas, marcadas, rango) con su casilla de rango; ids «pre-pags» y «pre-rango». */
const campoPaginasCv = pre =>
  campoCv(pre + "-pags", "cvPaginas", [["todas", t("cvTodas")], ...(selOrg.size ? [["marcadas", t("cvMarcadas", selOrg.size)]] : []), ["rango", t("cvRango")]], "todas") +
  `<input class="texto" id="${pre}-rango" type="text" placeholder="${eh(t("cvRangoPH"))}" hidden>`;

function formularioImagenes(c) {
  botonVolverCv(c);
  c.insertAdjacentHTML("beforeend",
    `<h3 class="cv-sub">${eh(t("cvImagenes"))}</h3>` +
    campoCv("cvi-formato", "cvFormato", [["png", "PNG"], ["jpg", "JPG"]], "png") +
    `<div id="cvi-calidad-caja">${campoCv("cvi-calidad", "cvCalidad", [["0.6", "60 %"], ["0.8", "80 %"], ["0.92", "92 %"]], "0.8")}</div>` +
    campoCv("cvi-ppp", "cvResol", [["72", "72 ppp"], ["150", "150 ppp"], ["300", "300 ppp"]], "150") +
    campoPaginasCv("cvi") +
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
  $("cvc-ir").onclick = () => contarUso("comprimir") || comprimirPdf($("cvc-nivel").value);
}

/** Páginas elegidas en el formulario → array de índices (o null si no es válido). */
function paginasElegidas(pre = "cvi") {
  const n = Visor.total(), modo = $(pre + "-pags").value;
  if (modo === "todas") return Array.from({ length: n }, (_, i) => i);
  if (modo === "marcadas") return marcadas().filter(i => i < n);
  const partes = leerRangos($(pre + "-rango").value, n);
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

// ---------------------------------------------------------------- sacar las imágenes que lleva el PDF
function formularioSacarImg(c) {
  botonVolverCv(c);
  c.insertAdjacentHTML("beforeend",
    `<h3 class="cv-sub">${eh(t("cvSacarImg"))}</h3><p class="nota">${eh(t("cvSacarAyuda"))}</p>` +
    campoPaginasCv("cvx") + interruptor("cvx-peq", "cvSaltarPeq", true) +
    `<div class="org-fila"><button id="cvx-ir" class="primario">${eh(t("cvSacarBoton"))}</button></div>`);
  $("cvx-pags").onchange = () => { $("cvx-rango").hidden = $("cvx-pags").value !== "rango"; };
  $("cvx-ir").onclick = () => { contarUso("sacarimg"); sacarImagenes(); };
}

/** JPG que se puede guardar tal cual: solo DCT, gris o RGB, sin máscaras ni Decode. */
function jpgTalCual(L, U, d) {
  const { N, num, lista } = U, f = lista(d, "Filter");
  if (f.length !== 1 || f[0] !== "DCTDecode") return false;
  if (d.has(N("SMask")) || d.has(N("Mask")) || d.has(N("Decode")) || (num(d, "SMaskInData") || 0) !== 0) return false;
  const cs = d.lookup(N("ColorSpace"));
  if (cs instanceof L.PDFName) return cs.decodeText() === "DeviceRGB" || cs.decodeText() === "DeviceGray";
  if (cs instanceof L.PDFArray && cs.size() === 2 && cs.lookup(0) instanceof L.PDFName && cs.lookup(0).decodeText() === "ICCBased") {
    const p = cs.lookup(1), n = p && p.dict ? num(p.dict, "N") : 0; return n === 1 || n === 3;
  }
  return false;
}

/** Busca las imágenes de las páginas elegidas (también dentro de formularios), guarda los JPG tal cual y
 *  el resto lo pinta pdf.js a su tamaño real en páginas de ayuda añadidas a una copia (así sabe de CMYK, paletas,
 *  JBIG2, JPEG 2000, máscaras…) y sale en PNG con su transparencia. Una imagen repetida se guarda una vez. */
async function sacarImagenes() {
  if (ocupadoCv) return;
  const idx = paginasElegidas("cvx");
  if (!idx || !idx.length) return;
  const saltarPeq = $("cvx-peq").checked;
  ocupadoCv = true; ocupado(true);
  let d = null;
  try {
    const L = await cargarPdfLib();
    const pdf = await L.PDFDocument.load(bytesDoc.slice(), { updateMetadata: false, ignoreEncryption: true });
    const U = utilesLib(L), N = U.N, ctx = pdf.context;
    const mascaras = new Set();   // imágenes que solo son la transparencia de otra
    for (const [, ob] of ctx.enumerateIndirectObjects())
      if (ob instanceof L.PDFRawStream && U.nombre(ob.dict, "Subtype") === "Image")
        for (const k of ["SMask", "Mask"]) { const r = ob.dict.get(N(k)); if (r instanceof L.PDFRef) mascaras.add(r); }
    const vistas = new Set(), lista = [];
    let pequenas = 0;
    const recorrer = (res, pag, forms) => {
      const xo = res && res.lookupMaybe(N("XObject"), L.PDFDict);
      if (!xo) return;
      for (const [, ref] of xo.entries()) {
        if (!(ref instanceof L.PDFRef) || vistas.has(ref) || forms.has(ref)) continue;
        const st = ctx.lookup(ref);
        if (!(st instanceof L.PDFRawStream)) continue;
        const sub = U.nombre(st.dict, "Subtype");
        if (sub === "Form") { forms.add(ref); recorrer(st.dict.lookupMaybe(N("Resources"), L.PDFDict), pag, forms); continue; }
        if (sub !== "Image" || mascaras.has(ref)) continue;
        vistas.add(ref);
        const W = U.num(st.dict, "Width"), H = U.num(st.dict, "Height");
        if (!W || !H) continue;
        if (saltarPeq && (Math.max(W, H) < 64 || Math.min(W, H) < 8)) { pequenas++; continue; }
        lista.push({ ref, st, pag, W, H });
      }
    };
    const paginas = pdf.getPages();
    for (const i of idx) recorrer(paginas[i].node.Resources(), i, new Set());
    if (!lista.length) { aviso(pequenas ? t("cvSinImgPeq", pequenas) : t("cvSinImg")); return; }

    // páginas de ayuda para las que no son JPG tal cual: una por imagen, del tamaño de la imagen en píxeles
    const porPintar = [];
    for (const im of lista) {
      if (jpgTalCual(L, U, im.st.dict)) { im.jpg = true; continue; }
      const esc = Math.min(1, MAX_LADO_PX / Math.max(im.W, im.H)), w = Math.max(1, Math.round(im.W * esc)), h = Math.max(1, Math.round(im.H * esc));
      const pg = pdf.addPage([w, h]);
      pg.node.setXObject(N("Im0"), im.ref);
      pg.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(w, 0, 0, h, 0, 0), L.drawObject("Im0"), L.popGraphicsState());
      im.ayuda = pdf.getPageCount() - 1;
      porPintar.push(im);
    }
    if (porPintar.length) d = await abrirBytesPdfjs(await pdf.save({ useObjectStreams: false }));

    const archivos = [], cuenta = {};
    let fallos = 0;
    for (let k = 0; k < lista.length; k++) {
      progreso(t("cvImgX", k + 1, lista.length));
      const im = lista[k], num = cuenta[im.pag] = (cuenta[im.pag] || 0) + 1, base = `${nombreBase()}_p${im.pag + 1}_${num}`;
      try {
        if (im.jpg) { archivos.push({ nombre: base + ".jpg", datos: im.st.contents }); continue; }
        const p = await d.getPage(im.ayuda + 1), v = p.getViewport({ scale: 1 });
        const cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round(v.width)); cv.height = Math.max(1, Math.round(v.height));
        await p.render({ canvasContext: cv.getContext("2d"), viewport: v, background: "rgba(0,0,0,0)" }).promise;
        p.cleanup();
        const blob = await aBlob(cv, "image/png"); soltar(cv);
        if (!blob) throw new Error("blob");
        archivos.push({ nombre: base + ".png", datos: await aBytesBlob(blob) });
      } catch (e) { fallos++; }
    }
    if (!archivos.length) { aviso(t("cvError")); return; }
    ocupado(false);
    const un = archivos.length === 1, ext = un ? archivos[0].nombre.split(".").pop() : "zip";
    const ref = un ? await Plataforma.guardarComo(archivos[0].nombre, archivos[0].datos, ext)
      : await Plataforma.guardarComo(nombreBase() + "_" + t("cvNombreImagenes") + ".zip", crearZip(archivos), "zip");
    if (ref || Plataforma.nombre === "web") aviso((un ? t("cvGuardado") : t("cvImgGuardadas", archivos.length)) + (fallos ? t("cvImgFallo", fallos) : ""));
  } catch (e) { aviso(t("cvError")); }
  finally { ocupadoCv = false; ocupado(false); if (d) d.destroy(); }
}

// ---------------------------------------------------------------- ordenar el texto de una página (columnas, párrafos)
const medianaCv = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 10; };
/** Items de pdf.js → trozos de línea {x0,x1,y,h,s} en coordenadas de pantalla (y hacia abajo, con el giro de la página). */
function trozosDePagina(items, vt) {
  const pt = (x, y) => [vt[0] * x + vt[2] * y + vt[4], vt[1] * x + vt[3] * y + vt[5]];
  const its = [];
  for (const it of items) {
    if (typeof it.str !== "string" || !it.str.trim() || !it.transform) continue;
    const tr = it.transform, m = Math.hypot(tr[0], tr[1]) || 1;
    const [xa, ya] = pt(tr[4], tr[5]);
    const [xb, yb] = pt(tr[4] + tr[0] / m * (it.width || 0), tr[5] + tr[1] / m * (it.width || 0));
    const h = Math.abs(it.height) || Math.hypot(tr[2], tr[3]) || 10;
    its.push({ x0: Math.min(xa, xb), x1: Math.max(xa, xb), y: ya, h, s: it.str, f: it.fontName });
  }
  // 1) agrupar en filas por y (tolerancia según el alto de la letra)
  its.sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const filas = [];
  for (const it of its) {
    const f = filas[filas.length - 1];
    if (f && Math.abs(it.y - f.y) <= 0.4 * Math.min(it.h, f.h)) { f.its.push(it); f.y = (f.y * (f.its.length - 1) + it.y) / f.its.length; f.h = Math.max(f.h, it.h); }
    else filas.push({ y: it.y, h: it.h, its: [it] });
  }
  // 2) cada fila se corta en trozos donde hay un hueco grande (posible calle entre columnas)
  const trozos = [];
  for (const f of filas) {
    f.its.sort((a, b) => a.x0 - b.x0);
    let cur = null;
    for (const it of f.its) {
      const hueco = cur ? it.x0 - cur.x1 : 0;
      if (cur && hueco <= 1.2 * f.h) {
        const sp = hueco > 0.12 * f.h && !/\s$/.test(cur.s) && !/^\s/.test(it.s) ? " " : "";
        cur.s += sp + it.s; cur.x1 = Math.max(cur.x1, it.x1); cur.r.push({ s: sp + it.s, f: it.f, h: it.h });   // r: trozos con su fuente y tamaño (para el EPUB)
      } else { if (cur) trozos.push(cur); cur = { x0: it.x0, x1: it.x1, y: f.y, h: f.h, s: it.s, r: [{ s: it.s, f: it.f, h: it.h }] }; }
    }
    if (cur) trozos.push(cur);
  }
  trozos.forEach(z => { z.s = z.s.replace(/\s+/g, " ").trim(); });
  return trozos.filter(z => z.s);
}
/** Busca una calle vertical vacía que separe columnas; null si no hay. */
function buscarCalle(segs) {
  if (segs.length < 6) return null;
  const xmin = Math.min(...segs.map(s => s.x0)), xmax = Math.max(...segs.map(s => s.x1)), W = xmax - xmin;
  const estrechos = segs.filter(s => s.x1 - s.x0 < 0.6 * W).sort((a, b) => a.x0 - b.x0);
  if (estrechos.length < 6) return null;
  const hMed = medianaCv(segs.map(s => s.h)), minAncho = Math.max(8, 1.5 * hMed);
  const huecos = [];
  let fin = estrechos[0].x1;
  for (const s of estrechos) { if (s.x0 - fin >= minAncho) huecos.push([fin, s.x0]); fin = Math.max(fin, s.x1); }
  let mejor = null;
  for (const [g0, g1] of huecos.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))) {
    const cruzan = segs.filter(s => s.x0 < g1 && s.x1 > g0);
    const izq = segs.filter(s => s.x1 <= g0 + 0.5), der = segs.filter(s => s.x0 >= g1 - 0.5);
    if (izq.length >= 3 && der.length >= 3 && cruzan.length <= 0.4 * segs.length) { mejor = { g0, g1, mid: (g0 + g1) / 2 }; break; }
  }
  return mejor;
}
/** Sin calles: junta los trozos de la misma fila y los deja de arriba abajo. */
function unirFilas(segs) {
  const o = segs.slice().sort((a, b) => a.y - b.y || a.x0 - b.x0), filas = [];
  for (const s of o) {
    const f = filas[filas.length - 1];
    if (f && Math.abs(s.y - f.y) <= 0.4 * Math.min(s.h, f.h)) { f.p.push(s); f.h = Math.max(f.h, s.h); }
    else filas.push({ y: s.y, h: s.h, p: [s] });
  }
  return filas.map(f => {
    f.p.sort((a, b) => a.x0 - b.x0);
    return { t: f.p.map(s => s.s).join("  "), y: f.y, h: f.h, brk: false, x0: f.p[0].x0, x1: Math.max(...f.p.map(s => s.x1)),
      r: f.p.flatMap((s, k) => (k ? [{ s: "  ", f: null, h: 0 }] : []).concat(s.r || [{ s: s.s, f: null, h: s.h }])) };   // x0, x1 y r: los usa el EPUB
  });
}
/** Orden de lectura: columna a columna (recursivo), con los trozos que cruzan la calle (títulos) como separadores. */
function flujoLectura(segs) {
  const g = buscarCalle(segs);
  if (!g) return unirFilas(segs);
  const o = segs.slice().sort((a, b) => a.y - b.y), out = [];
  let tanda = [];
  const vaciar = () => {
    if (!tanda.length) return;
    for (const lado of [tanda.filter(s => (s.x0 + s.x1) / 2 < g.mid), tanda.filter(s => (s.x0 + s.x1) / 2 >= g.mid)]) {
      if (!lado.length) continue;
      const sub = flujoLectura(lado); sub[0].brk = true; out.push(...sub);
    }
    tanda = [];
  };
  for (const s of o) {
    if (s.x0 < g.g1 && s.x1 > g.g0) { vaciar(); out.push({ t: s.s, y: s.y, h: s.h, brk: true, x0: s.x0, x1: s.x1, r: s.r }); }
    else tanda.push(s);
  }
  vaciar();
  return out;
}
/** Líneas ordenadas → texto con párrafos; une guiones de fin de línea solo si lo que sigue empieza en minúscula. */
function lineasATexto(ls) {
  let s = "";
  ls.forEach((l, i) => {
    if (!i) { s = l.t; return; }
    const a = ls[i - 1], dy = l.y - a.y;
    const parrafo = l.brk || dy <= 0 || dy > 1.55 * Math.max(a.h, l.h);
    if (!parrafo && /[a-zñáéíóúü]-$/.test(s) && /^[a-zñáéíóúü]/.test(l.t)) s = s.slice(0, -1) + l.t;
    else s += (parrafo ? "\n\n" : "\n") + l.t;
  });
  return s;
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
      const s = lineasATexto(flujoLectura(trozosDePagina(tc.items, p.getViewport({ scale: 1 }).transform)));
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

// ---------------------------------------------------------------- comprimir y blanco y negro SIN rasterizar (se trabaja dentro del PDF)
const NIVELES = { poco: { lado: 3000, q: 0.82 }, medio: { lado: 2000, q: 0.65 }, mucho: { lado: 1400, q: 0.5 } };
const aStrBin = u => { let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return s; };
const aBytesBin = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
async function pasarPorFlujo(bytes, flujo) {
  const r = new Response(new Blob([bytes]).stream().pipeThrough(flujo));
  return new Uint8Array(await r.arrayBuffer());
}
const inflarCv = b => pasarPorFlujo(b, new DecompressionStream("deflate"));
const deflarCv = b => pasarPorFlujo(b, new CompressionStream("deflate"));
const lumaCv = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

/** Deshace los predictores PNG (10-15) de un Flate de 8 bits; null si no se sabe. */
function quitarPrediccion(raw, w, h, n) {
  const fila = w * n, sal = new Uint8Array(fila * h);
  if (raw.length < (fila + 1) * h) return null;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (fila + 1)], e = y * (fila + 1) + 1, o = y * fila;
    for (let x = 0; x < fila; x++) {
      const a = x >= n ? sal[o + x - n] : 0, b = y ? sal[o - fila + x] : 0, c = x >= n && y ? sal[o - fila + x - n] : 0;
      let v = raw[e + x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c); }
      else if (f !== 0) return null;
      sal[o + x] = v & 255;
    }
  }
  return sal;
}

/** Helpers de pdf-lib para leer diccionarios sin romperse con tipos raros. */
function utilesLib(L) {
  const N = s => L.PDFName.of(s);
  const num = (d, k) => { const v = d.lookup(N(k)); return v instanceof L.PDFNumber ? v.asNumber() : null; };
  const nombre = (d, k) => { const v = d.lookup(N(k)); return v instanceof L.PDFName ? v.decodeText() : null; };
  const lista = (d, k) => { const v = d.lookup(N(k)); if (!v) return []; if (v instanceof L.PDFArray) return v.asArray().map(x => { const r = d.context.lookup(x); return r instanceof L.PDFName ? r.decodeText() : null; }); return v instanceof L.PDFName ? [v.decodeText()] : [null]; };
  return { N, num, nombre, lista };
}

/** Recomprime una imagen del PDF. o = {gris, lado, q}. Devuelve "ok", "igual" (no hacía falta/no mejora) o "no" (no se sabe tratarla). */
async function recomprimirImagen(L, U, ref, st, o, comoMascara) {
  const { N, num, nombre, lista } = U, d = st.dict, ctx = d.context;
  const W = num(d, "Width"), H = num(d, "Height");
  const bool = k => { const v = d.lookup(N(k)); return v instanceof L.PDFBool && v.asBoolean(); };
  if (!W || !H || W * H > 80e6) return "no";
  if (bool("ImageMask") || comoMascara.has(ref)) return "igual";
  if (d.has(N("Decode")) || d.has(N("Mask")) && !(d.get(N("Mask")) instanceof L.PDFRef)) return "no";
  if (d.has(N("Mask"))) return "igual";
  if ((num(d, "SMaskInData") || 0) !== 0 || num(d, "BitsPerComponent") !== 8) return "no";
  const sm = d.lookup(N("SMask"));
  if (sm && sm.dict && sm.dict.has(N("Matte"))) return "no";
  // espacio de color: solo gris o RGB (también ICCBased de 1 o 3 componentes)
  let n = 0, cs = d.lookup(N("ColorSpace"));
  if (cs instanceof L.PDFName) n = { DeviceGray: 1, DeviceRGB: 3 }[cs.decodeText()] || 0;
  else if (cs instanceof L.PDFArray && cs.size() === 2 && cs.lookup(0) instanceof L.PDFName && cs.lookup(0).decodeText() === "ICCBased") {
    const p = cs.lookup(1), nn = p && p.dict ? num(p.dict, "N") : null; n = nn === 1 || nn === 3 ? nn : 0;
  }
  if (!n) return "no";
  if (o.gris && n === 1) return "igual";   // ya es gris
  const filtros = lista(d, "Filter"), original = st.contents.length;
  let fuente = null;
  if (filtros.length === 1 && filtros[0] === "DCTDecode") {
    fuente = await createImageBitmap(new Blob([st.contents], { type: "image/jpeg" }), { imageOrientation: "none" });
  } else if (filtros.length === 1 && filtros[0] === "FlateDecode") {
    let dp = d.lookup(N("DecodeParms")); if (dp instanceof L.PDFArray) dp = dp.lookup(0);
    const pred = dp && dp.lookup ? (num(dp, "Predictor") || 1) : 1;
    let raw = await inflarCv(st.contents);
    if (pred >= 10) {
      if ((num(dp, "Colors") || 1) !== n || (num(dp, "Columns") || 1) !== W || (num(dp, "BitsPerComponent") || 8) !== 8) return "no";
      raw = quitarPrediccion(raw, W, H, n);
    } else if (pred !== 1) return "no";
    if (!raw || raw.length < W * H * n) return "no";
    const im = new ImageData(W, H), a = im.data;
    for (let i = 0, k = 0; i < W * H; i++, k += n) { const r = raw[k], g = n === 3 ? raw[k + 1] : r, b = n === 3 ? raw[k + 2] : r; a[i * 4] = r; a[i * 4 + 1] = g; a[i * 4 + 2] = b; a[i * 4 + 3] = 255; }
    fuente = document.createElement("canvas"); fuente.width = W; fuente.height = H;
    fuente.getContext("2d").putImageData(im, 0, 0);
  } else return "no";
  const w0 = fuente.width, h0 = fuente.height;
  const esc = Math.min(1, o.lado / Math.max(w0, h0)), nw = Math.max(1, Math.round(w0 * esc)), nh = Math.max(1, Math.round(h0 * esc));
  const cv = document.createElement("canvas"); cv.width = nw; cv.height = nh;
  const cx = cv.getContext("2d", { alpha: false, willReadFrequently: !!o.gris });
  cx.fillStyle = "#fff"; cx.fillRect(0, 0, nw, nh);
  cx.imageSmoothingQuality = "high"; cx.drawImage(fuente, 0, 0, nw, nh);
  if (fuente.close) fuente.close(); else { fuente.width = 0; fuente.height = 0; }
  let cand = null;   // {bytes, filtro, n}
  let gris = null;
  if (o.gris) {
    const im = cx.getImageData(0, 0, nw, nh), a = im.data; gris = new Uint8Array(nw * nh);
    for (let i = 0; i < gris.length; i++) { const y = Math.round(lumaCv(a[i * 4], a[i * 4 + 1], a[i * 4 + 2])); gris[i] = y; a[i * 4] = a[i * 4 + 1] = a[i * 4 + 2] = y; }
    cx.putImageData(im, 0, 0);
  }
  const blob = await aBlob(cv, "image/jpeg", o.q); soltar(cv);
  if (blob) cand = { bytes: await aBytesBlob(blob), filtro: "DCTDecode", n: 3 };
  if (gris) {
    const fl = await deflarCv(gris);
    if (!cand || fl.length < cand.bytes.length) cand = { bytes: fl, filtro: "FlateDecode", n: 1 };
  }
  if (!cand) return "no";
  if (!o.gris && cand.bytes.length >= original * 0.92) return "igual";
  d.set(N("Width"), L.PDFNumber.of(nw)); d.set(N("Height"), L.PDFNumber.of(nh));
  d.set(N("BitsPerComponent"), L.PDFNumber.of(8));
  d.set(N("Filter"), N(cand.filtro)); d.delete(N("DecodeParms")); d.delete(N("Decode"));
  if (cand.n !== n || cs instanceof L.PDFName) d.set(N("ColorSpace"), N(cand.n === 1 ? "DeviceGray" : "DeviceRGB"));
  d.set(N("Length"), L.PDFNumber.of(cand.bytes.length));
  ctx.assign(ref, L.PDFRawStream.of(d, cand.bytes));
  return "ok";
}

/** Recorre todas las imágenes del documento. Devuelve {cambiadas, sinTratar}. */
async function recomprimirImagenes(L, pdf, o) {
  const U = utilesLib(L), ctx = pdf.context, N = U.N;
  const todas = ctx.enumerateIndirectObjects().filter(([, ob]) => ob instanceof L.PDFRawStream && U.nombre(ob.dict, "Subtype") === "Image");
  const comoMascara = new Set();
  for (const [, ob] of todas) for (const k of ["SMask", "Mask"]) { const r = ob.dict.get(N(k)); if (r instanceof L.PDFRef) comoMascara.add(r); }
  let cambiadas = 0, sinTratar = 0;
  for (let i = 0; i < todas.length; i++) {
    await progresoCede("cvImgX", i + 1, todas.length);
    try {
      const r = await recomprimirImagen(L, U, todas[i][0], todas[i][1], o, comoMascara);
      if (r === "ok") cambiadas++; else if (r === "no") sinTratar++;
    } catch (e) { sinTratar++; }
  }
  return { cambiadas, sinTratar };
}

// ---- colores de los flujos de contenido
const aGrisCv = v => { const s = Math.max(0, Math.min(1, v)).toFixed(3).replace(/\.?0+$/, ""); return s || "0"; };
const cmykARgb = (c, m, y, k) => [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];
/** Tokeniza (cadenas, hex, comentarios, imágenes en línea) y reescribe los operadores de color a gris.
 *  tipoDe(nombre) → "gray"|"rgb"|"cmyk"|"otro". inicial: tipo de color de partida ("gray" en páginas, "heredado" en formularios). */
function contenidoAGris(txt, tipoDe, inicial) {
  const sal = [], marca = { pend: false };
  let pos = 0, ult = 0, ops = [];
  let relleno = inicial, trazo = inicial; const pila = [];
  const ws = c => c === " " || c === "\n" || c === "\r" || c === "\t" || c === "\f" || c === "\0";
  const delim = c => "()<>[]{}/%".includes(c);
  const cambiar = (a, b, nuevo) => { sal.push(txt.slice(ult, a), nuevo); ult = b; };
  const num = t => t.k === "n";
  while (pos < txt.length) {
    const c = txt[pos];
    if (ws(c)) { pos++; continue; }
    if (c === "%") { while (pos < txt.length && txt[pos] !== "\n" && txt[pos] !== "\r") pos++; continue; }
    const ini = pos;
    if (c === "(") { let p = 1; pos++; while (pos < txt.length && p) { const d = txt[pos]; if (d === "\\") pos++; else if (d === "(") p++; else if (d === ")") p--; pos++; } ops.push({ k: "s", a: ini, b: pos }); continue; }
    if (c === "<" && txt[pos + 1] === "<") { pos += 2; ops.push({ k: "p", a: ini, b: pos }); continue; }
    if (c === ">" && txt[pos + 1] === ">") { pos += 2; ops.push({ k: "p", a: ini, b: pos }); continue; }
    if (c === "<") { while (pos < txt.length && txt[pos] !== ">") pos++; pos++; ops.push({ k: "s", a: ini, b: pos }); continue; }
    if (c === "[" || c === "]" || c === "{" || c === "}" || c === ">" || c === ")") { pos++; ops.push({ k: "p", a: ini, b: pos }); continue; }
    if (c === "/") { pos++; while (pos < txt.length && !ws(txt[pos]) && !delim(txt[pos])) pos++; ops.push({ k: "/", a: ini, b: pos, v: txt.slice(ini + 1, pos).replace(/#([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))) }); continue; }
    while (pos < txt.length && !ws(txt[pos]) && !delim(txt[pos])) pos++;
    const w = txt.slice(ini, pos);
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) { ops.push({ k: "n", a: ini, b: pos, v: parseFloat(w) }); continue; }
    if (w === "true" || w === "false" || w === "null") { ops.push({ k: "p", a: ini, b: pos }); continue; }
    // operador
    const O = ops, ult3 = O.slice(-3), ult4 = O.slice(-4);
    if (w === "BI") {   // imagen en línea: no se tocan sus datos
      const m = /[\s]ID[\s]/g; m.lastIndex = pos; const r = m.exec(txt);
      const cab = r ? txt.slice(pos, r.index) : "";
      if (/\/(CS|ColorSpace)\b/.test(cab) && !/\/(CS|ColorSpace)\s*\/(G|DeviceGray)\b/.test(cab)) marca.pend = true;
      let fin = txt.length;
      if (r) { const e = /[\s]EI(?=[\s]|$)/g; e.lastIndex = r.index + r[0].length; const re = e.exec(txt); if (re) fin = re.index + re[0].length; }
      pos = fin; ops = []; continue;
    }
    if (w === "q") pila.push([relleno, trazo]);
    else if (w === "Q") { const s = pila.pop(); if (s) { relleno = s[0]; trazo = s[1]; } }
    else if (w === "rg" || w === "RG") {
      if (ult3.length === 3 && ult3.every(num)) { cambiar(ult3[0].a, pos, aGrisCv(lumaCv(ult3[0].v, ult3[1].v, ult3[2].v)) + (w === "rg" ? " g" : " G")); }
      if (w === "rg") relleno = "gray"; else trazo = "gray";
    } else if (w === "k" || w === "K") {
      if (ult4.length === 4 && ult4.every(num)) { const [r, g, b] = cmykARgb(ult4[0].v, ult4[1].v, ult4[2].v, ult4[3].v); cambiar(ult4[0].a, pos, aGrisCv(lumaCv(r, g, b)) + (w === "k" ? " g" : " G")); }
      if (w === "k") relleno = "gray"; else trazo = "gray";
    } else if (w === "g") relleno = "gray";
    else if (w === "G") trazo = "gray";
    else if (w === "cs" || w === "CS") {
      const nm = O[O.length - 1];
      if (nm && nm.k === "/") {
        const tp = tipoDe(nm.v);
        if (tp === "rgb" || tp === "cmyk") { cambiar(nm.a, nm.b, "/DeviceGray"); }
        else if (tp === "otro") marca.pend = true;
        const nuevo = tp === "rgb" || tp === "cmyk" ? "gray" : tp;
        if (w === "cs") relleno = nuevo; else trazo = nuevo;
      }
    } else if (w === "sc" || w === "scn" || w === "SC" || w === "SCN") {
      const cur = w === w.toLowerCase() ? relleno : trazo;
      const nums = []; for (let i = O.length - 1; i >= 0 && num(O[i]); i--) nums.unshift(O[i]);
      const hayNombre = O.length && O[O.length - 1].k === "/";
      if (hayNombre || cur === "otro") marca.pend = true;
      else if (nums.length === 3 || nums.length === 4) {
        let r, g, b;
        if (nums.length === 3) [r, g, b] = [nums[0].v, nums[1].v, nums[2].v]; else [r, g, b] = cmykARgb(nums[0].v, nums[1].v, nums[2].v, nums[3].v);
        cambiar(nums[0].a, pos, aGrisCv(lumaCv(r, g, b)) + " " + w);
      } else if (nums.length === 2 || nums.length > 4) marca.pend = true;
    } else if (w === "sh") marca.pend = true;
    ops = [];
  }
  sal.push(txt.slice(ult));
  return { txt: sal.join(""), pend: marca.pend };
}

/** Quita el color de un flujo (página o formulario). Devuelve {bytes} nuevo o null si no se sabe decodificar. */
async function flujoAGris(L, st, res, inicial, U) {
  let datos;
  try { datos = L.decodePDFRawStream(st).decode(); } catch (e) { return null; }
  const N = U.N;
  const csDict = res && res.lookupMaybe(N("ColorSpace"), L.PDFDict);
  const tipoDe = nm => {
    const dir = { DeviceGray: "gray", G: "gray", CalGray: "gray", DeviceRGB: "rgb", RGB: "rgb", CalRGB: "rgb", DeviceCMYK: "cmyk", CMYK: "cmyk" }[nm];
    if (dir) return dir;
    let o = csDict && csDict.lookup(N(nm));
    if (o instanceof L.PDFName) return { DeviceGray: "gray", DeviceRGB: "rgb", DeviceCMYK: "cmyk" }[o.decodeText()] || "otro";
    if (o instanceof L.PDFArray) {
      const p = o.lookup(0), nom = p instanceof L.PDFName ? p.decodeText() : "";
      if (nom === "CalRGB") return "rgb"; if (nom === "CalGray") return "gray";
      if (nom === "ICCBased") { const s = o.lookup(1), nn = s && s.dict ? U.num(s.dict, "N") : 0; return nn === 1 ? "gray" : nn === 3 ? "rgb" : nn === 4 ? "cmyk" : "otro"; }
    }
    return "otro";
  };
  const r = contenidoAGris(aStrBin(datos), tipoDe, inicial);
  return { bytes: aBytesBin(r.txt), pend: r.pend };
}
/** Guarda unos bytes como contenido Flate de un flujo ya existente (mismo ref). */
async function reemplazarFlujo(L, ref, stViejo, bytes) {
  const d = stViejo.dict, c = await deflarCv(bytes), N = L.PDFName.of;
  d.set(N("Filter"), N("FlateDecode")); d.delete(N("DecodeParms")); d.set(N("Length"), L.PDFNumber.of(c.length));
  d.context.assign(ref, L.PDFRawStream.of(d, c));
}

/** Colores de las páginas, sus formularios y las anotaciones. Devuelve true si algo se quedó en color. */
async function coloresAGris(L, pdf) {
  const U = utilesLib(L), ctx = pdf.context, N = U.N, hechos = new Set();
  let pend = false;
  const formulario = async (ref, padre) => {   // un Form XObject (recursivo, sin repetir)
    if (!(ref instanceof L.PDFRef) || hechos.has(ref)) return;
    hechos.add(ref);
    const st = ctx.lookup(ref);
    if (!(st instanceof L.PDFRawStream) || U.nombre(st.dict, "Subtype") !== "Form") return;
    const res = st.dict.lookupMaybe(N("Resources"), L.PDFDict) || padre;
    try {
      const r = await flujoAGris(L, st, res, "heredado", U);
      if (!r) pend = true; else { if (r.pend) pend = true; await reemplazarFlujo(L, ref, st, r.bytes); }
    } catch (e) { pend = true; }
    await recursosForm(res);
  };
  const recursosForm = async res => {
    const xo = res && res.lookupMaybe(N("XObject"), L.PDFDict);
    if (xo) for (const [, v] of xo.entries()) await formulario(v, res);
    const pt = res && res.lookupMaybe(N("Pattern"), L.PDFDict);
    if (pt && pt.entries().length) pend = true;
    const sd = res && res.lookupMaybe(N("Shading"), L.PDFDict);
    if (sd && sd.entries().length) pend = true;
  };
  const paginas = pdf.getPages();
  for (let i = 0; i < paginas.length; i++) {
    await progresoCede("cvPagX", i + 1, paginas.length);
    const nodo = paginas[i].node;
    try {
      const res = nodo.Resources();
      // contenido de la página (uno o varios flujos, tratados como uno solo)
      const c = nodo.get(N("Contents"));
      let refs = [];
      if (c instanceof L.PDFRef) { const o = ctx.lookup(c); refs = o instanceof L.PDFArray ? o.asArray() : [c]; }
      else if (c instanceof L.PDFArray) refs = c.asArray();
      refs = refs.filter(r => r instanceof L.PDFRef);
      if (refs.length && !refs.some(r => hechos.has(r))) {
        refs.forEach(r => hechos.add(r));
        const sts = refs.map(r => ctx.lookup(r));
        if (sts.every(s => s instanceof L.PDFRawStream)) {
          const partes = []; let ok = true;
          for (const s of sts) { try { partes.push(L.decodePDFRawStream(s).decode()); } catch (e) { ok = false; } }
          if (ok) {
            const todo = []; partes.forEach(p => { todo.push(p, new Uint8Array([10])); });
            const total = new Uint8Array(todo.reduce((a, b) => a + b.length, 0)); let o = 0; todo.forEach(p => { total.set(p, o); o += p.length; });
            const falso = L.PDFRawStream.of(ctx.obj({}), total);
            const r = await flujoAGris(L, falso, res, "gray", U);
            if (r) {
              if (r.pend) pend = true;
              await reemplazarFlujo(L, refs[0], sts[0], r.bytes);
              for (let k = 1; k < refs.length; k++) await reemplazarFlujo(L, refs[k], sts[k], new Uint8Array(0));
            } else pend = true;
          } else pend = true;
        } else pend = true;
      } else if (refs.length) pend = true;
      await recursosForm(res);
      // anotaciones: color propio y apariencia
      const an = nodo.Annots();
      if (an) for (let k = 0; k < an.size(); k++) {
        const a = an.lookup(k, L.PDFDict); if (!a) continue;
        const col = a.lookup(N("C"));
        if (col instanceof L.PDFArray && (col.size() === 3 || col.size() === 4)) {
          const v = col.asArray().map(x => { const q = ctx.lookup(x); return q instanceof L.PDFNumber ? q.asNumber() : 0; });
          const [r, g, b] = v.length === 3 ? v : cmykARgb(...v);
          a.set(N("C"), ctx.obj([lumaCv(r, g, b)]));
        }
        const ap = a.lookupMaybe(N("AP"), L.PDFDict), nn = ap && ap.get(N("N"));
        if (nn instanceof L.PDFRef) { const o = ctx.lookup(nn); if (o instanceof L.PDFDict && !(o instanceof L.PDFRawStream)) { for (const [, v] of o.entries()) await formulario(v, res); } else await formulario(nn, res); }
        else if (nn instanceof L.PDFDict) for (const [, v] of nn.entries()) await formulario(v, res);
      }
    } catch (e) { pend = true; }
  }
  return pend;
}

/** Aplica el resultado como documento abierto con cambios sin guardar (igual que el resto de herramientas del visor). */
async function aplicarSalida(salida, mensaje) {
  const sitio = Visor.posicion();
  apuntarCambio();
  bytesDoc = salida; sucio = true; refrescarSucio();
  await reabrirQuieto(salida, sitio);   // organizar.js: sin parpadeo y en el mismo sitio y zoom
  textoCabecera();
  aviso(mensaje);
}

async function comprimirPdf(nivel) {
  if (ocupadoCv || ocupadoOrg) return;
  ocupadoCv = true; ocupado(true);
  try {
    const L = await cargarPdfLib(), nv = NIVELES[nivel] || NIVELES.medio;
    const pdf = await L.PDFDocument.load(bytesDoc.slice(), { updateMetadata: false });
    await recomprimirImagenes(L, pdf, { gris: false, lado: nv.lado, q: nv.q });
    const salida = await pdf.save({ useObjectStreams: true });
    if (salida.length >= bytesDoc.length) { aviso(t("cvNoMenor", formatoTam(bytesDoc.length), formatoTam(salida.length))); return; }
    const antes = bytesDoc.length;
    await aplicarSalida(salida, t("cvReducido", formatoTam(antes), formatoTam(salida.length)));
  } catch (e) { aviso(t("cvError")); }
  finally { ocupadoCv = false; ocupado(false); }
}

async function pasarAGris() {
  if (ocupadoCv || ocupadoOrg) return;
  ocupadoCv = true; ocupado(true);
  try {
    const L = await cargarPdfLib();
    const pdf = await L.PDFDocument.load(bytesDoc.slice(), { updateMetadata: false });
    const im = await recomprimirImagenes(L, pdf, { gris: true, lado: 4000, q: 0.85 });
    const pend = await coloresAGris(L, pdf);
    const salida = await pdf.save({ useObjectStreams: true });
    await aplicarSalida(salida, t("cvGrisHecho") + (pend || im.sinTratar ? " " + t("cvGrisParcial") : ""));
  } catch (e) { aviso(t("cvError")); }
  finally { ocupadoCv = false; ocupado(false); }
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
  try { l = await Plataforma.elegirArchivos({ multiple: true, tipos: unir ? ["application/pdf"] : ["image/jpeg", "image/png", "image/webp", "image/tiff", "image/heic", "image/heif"] }); }
  catch (e) { aviso(t("errAbrir")); return; }
  if (!cr || !l || !l.length) { if (cr && !cr.items.length) pintarCrear(); return; }
  const nuevos = [];
  if (!unir) {   // las imágenes se leen ya para poder enseñar la miniatura (TIFF: una por página; HEIC: pasada a JPEG)
    ocupadoCv = true; ocupado(true);
    try {
      for (let k = 0; k < l.length; k++) {
        progreso(t("cvImgX", k + 1, l.length));
        try {
          const partes = await Imagenes.paraPdf(await leerRef(l[k]));   // imagenes.js
          partes.forEach((bytes, j) => nuevos.push({ ref: l[k].ref, nombre: j ? `${l[k].nombre} (${j + 1})` : l[k].nombre, bytes, url: URL.createObjectURL(new Blob([bytes])) }));
        } catch (e) { aviso(e && e.message === "heicNo" ? t("heicNo") : t("crFalla", l[k].nombre)); }
      }
    } finally { ocupadoCv = false; ocupado(false); }
  } else l.forEach(a => nuevos.push({ ref: a.ref, nombre: a.nombre }));
  if (!cr) { nuevos.forEach(liberarItem); return; }
  nuevos.forEach(a => cr.items.push(a));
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
  h += `<div class="org-fila"><button id="cr-mas">${eh(t(cr.items.length ? "crAnadir" : "crAnadir1"))}</button>` +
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
      try {
        const o = await L.PDFDocument.load(await bytesSinClave(await leerRef(it), it.nombre));   // proteger.js pide la contraseña en el PC; en el móvil los cifrados lanzan error aquí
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
    const bytes = await imagenesAPdf(cr.items.map(i => i.bytes), { tam: cr.tam, margen: cr.margen }, (k, n) => progreso(t("cvImgX", k, n)));
    await guardarYAbrirCreado(t("crImagenesNombre") + ".pdf", bytes);
  } catch (e) { aviso(t("cvError")); }
  finally { ocupadoCv = false; ocupado(false); }
}
