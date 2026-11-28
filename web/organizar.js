// Nata PDF: grupo «Organizar» de la bandeja del visor (girar, borrar, reordenar, extraer y dividir páginas) y guardado de los cambios.
// Usa pdf-lib (MIT, vendor/pdf-lib), que se carga SOLO la primera vez que hace falta. Se carga antes que app.js y usa sus ayudas
// ($, eh, t, dialogo, aviso, menu, doc, grupoAbierto, abrirGrupo, textoCabecera, cerrarBusqueda…) cuando se ejecuta.
"use strict";

let bytesDoc = null;        // bytes del documento abierto TAL COMO ESTÁ AHORA (con los cambios sin guardar)
let esPdf = false;          // false si lo abierto es una imagen
let sucio = false;          // hay cambios sin guardar
let selOrg = new Set();     // páginas marcadas (índices desde 0)
let promesaPdfLib = null, obsOrg = null, ocupadoOrg = false;

function cargarPdfLib() {
  if (window.PDFLib) return Promise.resolve(window.PDFLib);
  if (promesaPdfLib) return promesaPdfLib;
  promesaPdfLib = new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = "vendor/pdf-lib/pdf-lib.min.js";
    s.onload = () => ok(window.PDFLib);
    s.onerror = () => { promesaPdfLib = null; no(new Error("pdflib")); };
    document.head.appendChild(s);
  });
  return promesaPdfLib;
}

const nombreBase = () => ((doc && doc.nombre) || "documento").replace(/\.pdf$/i, "");
const marcadas = () => Array.from(selOrg).sort((a, b) => a - b);
function ocupado(si) {
  ocupadoOrg = si;
  const sp = $("cargando").firstElementChild;
  if (sp) sp.textContent = si ? t("orgTrabajando") : t("cargando");
  $("cargando").hidden = !si;
}

// ---------------------------------------------------------------- pantalla del grupo
function herramientasOrganizar(c) {
  if (!Visor.abierto() || !esPdf) { c.insertAdjacentHTML("beforeend", `<p class="nota">${eh(t("orgSoloPdf"))}</p>`); return; }
  const n = Visor.total();
  selOrg.forEach(i => { if (i >= n) selOrg.delete(i); });
  const b = (id, texto, clase = "") => `<button id="${id}" class="${clase}">${eh(texto)}</button>`;
  c.insertAdjacentHTML("beforeend",
    `<p class="nota">${eh(t("orgAyuda"))} <b id="org-cuenta"></b></p>` +
    `<div id="org-grid"></div>` +
    `<div class="org-fila">${b("org-todas", t("orgTodas"))}${b("org-ninguna", t("orgNinguna"))}</div>` +
    `<div class="org-fila">${b("org-izq", "↺ " + t("orgGirarIzq"))}${b("org-der", "↻ " + t("orgGirarDer"))}</div>` +
    `<div class="org-fila">${b("org-sube", "↑ " + t("orgSubir"))}${b("org-baja", "↓ " + t("orgBajar"))}</div>` +
    `<div class="org-fila">${b("org-borrar", t("orgBorrar"), "peligro")}${b("org-extraer", t("orgExtraer"), "primario")}</div>` +
    `<p class="nota">${eh(t("orgDivRangos"))}</p>` +
    `<div class="org-fila"><input class="texto" id="org-rango" type="text" placeholder="${eh(t("orgRangoPH"))}">${b("org-div-rango", t("orgDividirBtn"))}</div>` +
    `<p class="nota">${eh(t("orgDivCada"))}</p>` +
    `<div class="org-fila"><input class="texto" id="org-cada" type="number" min="1" placeholder="${eh(t("orgNPH"))}">${b("org-div-cada", t("orgDividirBtn"))}</div>`);

  // cuadrícula de miniaturas, dibujadas solo al acercarse (los PDF pueden tener cientos de páginas)
  const grid = $("org-grid");
  if (obsOrg) obsOrg.disconnect();
  obsOrg = new IntersectionObserver(es => es.forEach(en => {
    if (!en.isIntersecting) return;
    obsOrg.unobserve(en.target);
    const hoja = en.target.firstChild;
    Visor.miniatura(+en.target.dataset.i, 100).then(cv => { if (cv && hoja.isConnected) hoja.appendChild(cv); });
  }), { root: grid, rootMargin: "200px" });
  for (let i = 0; i < n; i++) {
    const p = document.createElement("button");
    p.type = "button"; p.dataset.i = i; p.className = "org-pag" + (selOrg.has(i) ? " marcada" : "");
    p.setAttribute("aria-label", t("orgPagina", i + 1));
    p.innerHTML = `<div class="hoja"></div><span>${i + 1}</span>`;
    p.onclick = () => { if (selOrg.has(i)) selOrg.delete(i); else selOrg.add(i); p.classList.toggle("marcada", selOrg.has(i)); contarMarcadas(); };
    grid.appendChild(p); obsOrg.observe(p);
  }
  contarMarcadas();

  $("org-todas").onclick = () => { for (let i = 0; i < n; i++) selOrg.add(i); marcarTodoEnCuadricula(); };
  $("org-ninguna").onclick = () => { selOrg.clear(); marcarTodoEnCuadricula(); };
  $("org-izq").onclick = () => { contarUso("girar"); girarMarcadas(-90); };
  $("org-der").onclick = () => { contarUso("girar"); girarMarcadas(90); };
  $("org-sube").onclick = () => { contarUso("reordenar"); moverMarcadas(-1); };
  $("org-baja").onclick = () => { contarUso("reordenar"); moverMarcadas(1); };
  $("org-borrar").onclick = () => { contarUso("borrar"); borrarMarcadas(); };
  $("org-extraer").onclick = () => { contarUso("extraer"); extraerMarcadas(); };
  $("org-div-rango").onclick = () => { contarUso("dividir"); dividirPorRangos(); };
  $("org-div-cada").onclick = () => { contarUso("dividir"); dividirCadaN(); };
}

function contarMarcadas() { const e = $("org-cuenta"); if (e) e.textContent = t("orgMarcadas", selOrg.size, Visor.total()); }
function marcarTodoEnCuadricula() {
  $("org-grid").querySelectorAll(".org-pag").forEach(p => p.classList.toggle("marcada", selOrg.has(+p.dataset.i)));
  contarMarcadas();
}

// ---------------------------------------------------------------- cambios en el documento
/** Aplica fn(pdfDoc, PDFLib) al documento, guarda en memoria y recarga el visor. fn puede devolver la nueva selección (array de índices). */
// ---------------------------------------------------------------- deshacer / rehacer (todas las herramientas)
// Cada cambio guarda la versión anterior ENTERA del documento (bytes + páginas marcadas + estado de Anotar), así
// deshacer y rehacer valen igual para Organizar, Firmar, Anotar y Convertir. Máximo 30 pasos hacia atrás.
// «sucio» se calcula comparando con la última versión guardada: si se deshace hasta ella, ya no hay cambios.
const hist = { atras: [], adelante: [], guardado: null };
const HIST_MAX = 30;
function fotoDoc() { return { bytes: bytesDoc, sel: [...selOrg], anotar: window.fotoAnotar ? window.fotoAnotar() : null }; }
function apuntarCambio() {
  hist.atras.push(fotoDoc()); if (hist.atras.length > HIST_MAX) hist.atras.shift();
  hist.adelante = [];
}
function reiniciarHistorial() { hist.atras = []; hist.adelante = []; hist.guardado = bytesDoc; }
const hayDeshacer = () => hist.atras.length > 0, hayRehacer = () => hist.adelante.length > 0;
let ocupadoHist = false;
async function moverHistorial(desde, hacia, nada) {
  if (window.vaciarAnotar) await window.vaciarAnotar();   // un trazo a medias cuenta como cambio antes de deshacer
  if (!doc || !bytesDoc || ocupadoOrg || ocupadoHist) return;
  if (!desde.length) { aviso(t(nada)); return; }
  ocupadoHist = true; ocupado(true);
  const v = desde.pop();
  hacia.push(fotoDoc());
  const area = $("area"), st = area.scrollTop, sl = area.scrollLeft, pct = Visor.zoomPct(), pag = Visor.pagina();
  try {
    bytesDoc = v.bytes; sucio = bytesDoc !== hist.guardado; refrescarSucio(); selOrg = new Set(v.sel);
    await Visor.abrir(bytesDoc.slice(), { tamAbrir: AJ.tamAbrir });
    Visor.limpiarBusqueda(); cerrarBusqueda();
    if (Visor.zoomPct() !== pct && Visor.ponerZoomPct) Visor.ponerZoomPct(pct);
    if (pag < Visor.total()) { area.scrollTop = st; area.scrollLeft = sl; } else Visor.irA(Visor.total() - 1);
    textoCabecera();
    if (window.ponerFotoAnotar) window.ponerFotoAnotar(v.anotar);
    if (grupoAbierto === "organizar") { const g = $("org-grid"), sc = g ? g.scrollTop : 0; abrirGrupo("organizar"); const g2 = $("org-grid"); if (g2) g2.scrollTop = sc; }
  } catch (e) { aviso(t("orgError")); }
  finally { ocupadoHist = false; ocupado(false); }
}
const deshacerDoc = () => moverHistorial(hist.atras, hist.adelante, "nadaDeshacer");
const rehacerDoc = () => moverHistorial(hist.adelante, hist.atras, "nadaRehacer");

async function editarDoc(fn) {   // devuelve true si el documento cambió
  if (ocupadoOrg) return false;
  ocupado(true);
  try {
    const L = await cargarPdfLib();
    const d = await L.PDFDocument.load(bytesDoc);
    const nueva = await fn(d, L);
    if (nueva === false) return false;   // no había nada que hacer
    const salida = await d.save();
    const pag = Visor.pagina(), cuadricula = $("org-grid"), scroll = cuadricula ? cuadricula.scrollTop : 0;
    apuntarCambio();
    bytesDoc = salida; sucio = true; refrescarSucio();
    if (nueva) selOrg = new Set(nueva);
    await Visor.abrir(salida.slice(), { tamAbrir: AJ.tamAbrir });
    Visor.limpiarBusqueda(); cerrarBusqueda();
    Visor.irA(Math.min(pag, Visor.total() - 1));
    textoCabecera();
    if (grupoAbierto === "organizar") { abrirGrupo("organizar"); const g = $("org-grid"); if (g) g.scrollTop = scroll; }
    return true;
  } catch (e) { aviso(t("orgError")); return false; }
  finally { ocupado(false); }
}

function hayMarcadas() { if (selOrg.size) return true; aviso(t("orgNadaSel")); return false; }

function girarMarcadas(grados) {
  if (!hayMarcadas()) return;
  const sel = marcadas();
  editarDoc((d, L) => {
    sel.forEach(i => { const p = d.getPage(i); p.setRotation(L.degrees((((p.getRotation().angle + grados) % 360) + 360) % 360)); });
    return sel;
  });
}

async function borrarMarcadas() {
  if (!hayMarcadas()) return;
  const sel = marcadas();
  if (sel.length >= Visor.total()) { aviso(t("orgNoTodas")); return; }
  const r = await dialogo({ titulo: t("orgBorrarTitulo"), texto: t("orgBorrarTexto", sel.length),
    botones: [{ texto: t("cancelar"), valor: null }, { texto: t("borrar"), valor: "ok", clase: "peligro" }] });
  if (r.boton !== "ok") return;
  editarDoc(d => { sel.slice().reverse().forEach(i => d.removePage(i)); return []; });
}

/** Sube (-1) o baja (+1) un puesto las páginas marcadas, conservando su orden entre sí. */
function moverMarcadas(dir) {
  if (!hayMarcadas()) return;
  const sel = marcadas(), n = Visor.total();
  if (dir < 0 ? sel[0] === 0 : sel[sel.length - 1] === n - 1) return;   // ya están en el borde
  editarDoc(d => {
    (dir < 0 ? sel : sel.slice().reverse()).forEach(i => { const p = d.getPage(i); d.removePage(i); d.insertPage(i + dir, p); });
    return sel.map(i => i + dir);
  });
}

// ---------------------------------------------------------------- extraer y dividir (PDF nuevos, el documento no cambia)
async function pdfDePaginas(L, indices) {
  const origen = await L.PDFDocument.load(bytesDoc), nuevo = await L.PDFDocument.create();
  (await nuevo.copyPages(origen, indices)).forEach(p => nuevo.addPage(p));
  return await nuevo.save();
}
/** [0,2,4,5,6] → «1,3,5-7» (los tramos seguidos con guion, los sueltos con coma) para el nombre del archivo. */
function etiquetaPartes(idx) {
  const tramos = [];
  for (let k = 0; k < idx.length; k++) {
    let f = k; while (f + 1 < idx.length && idx[f + 1] === idx[f] + 1) f++;
    tramos.push(f > k ? (idx[k] + 1) + "-" + (idx[f] + 1) : String(idx[k] + 1));
    k = f;
  }
  const s = tramos.join(",");
  return s.length > 40 ? (idx[0] + 1) + "-" + (idx[idx.length - 1] + 1) + "_(" + idx.length + ")" : s;
}

async function extraerMarcadas() {
  if (!hayMarcadas() || ocupadoOrg) return;
  const sel = marcadas();
  ocupado(true);
  try {
    const L = await cargarPdfLib();
    const bytes = await pdfDePaginas(L, sel);
    ocupado(false);
    const ref = await Plataforma.guardarComo(nombreBase() + "_" + etiquetaPartes(sel) + ".pdf", bytes);
    if (ref || Plataforma.nombre === "web") aviso(t("orgExtraido"));
  } catch (e) { aviso(t("orgError")); }
  finally { ocupado(false); }
}

/** «1-3, 5, 8-10» → [[0,1,2],[4],[7,8,9]] o null si no es válido. Cada trozo separado por coma/espacio es un PDF. */
function leerRangos(txt, n) {
  const trozos = txt.replace(/\s*[-–]\s*/g, "-").split(/[,;\s]+/).filter(Boolean);
  if (!trozos.length) return null;
  const partes = [];
  for (const tr of trozos) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(tr);
    if (!m) return null;
    const a = +m[1], b = m[2] ? +m[2] : a;
    if (a < 1 || b > n || a > b) return null;
    const l = []; for (let i = a - 1; i < b; i++) l.push(i);
    partes.push(l);
  }
  return partes;
}

function dividirPorRangos() {
  const partes = leerRangos($("org-rango").value, Visor.total());
  if (!partes) { aviso(t("orgRangoMal", Visor.total())); return; }
  guardarPartes(partes);
}

function dividirCadaN() {
  const n = Visor.total(), k = parseInt($("org-cada").value, 10);
  if (!(k >= 1) || k >= n) { aviso(t("orgNMal", n)); return; }
  const partes = [];
  for (let i = 0; i < n; i += k) { const l = []; for (let j = i; j < Math.min(n, i + k); j++) l.push(j); partes.push(l); }
  guardarPartes(partes);
}

/** Crea un PDF por parte y pregunta dónde guardar cada uno, de uno en uno. Si se cancela uno, se paran los demás. */
async function guardarPartes(partes) {
  if (ocupadoOrg) return;
  let hechos = 0;
  try {
    const L = await cargarPdfLib();
    for (const idx of partes) {
      ocupado(true);
      const bytes = await pdfDePaginas(L, idx);
      ocupado(false);
      const ref = await Plataforma.guardarComo(nombreBase() + "_" + etiquetaPartes(idx) + ".pdf", bytes);
      if (!ref && Plataforma.nombre !== "web") break;   // cancelado
      hechos++;
    }
    if (hechos) aviso(t("orgDividido", hechos));
  } catch (e) { aviso(t("orgError")); }
  finally { ocupado(false); }
}

// ---------------------------------------------------------------- guardar y avisar al salir
async function guardarCambios() {
  if (window.vaciarAnotar) await window.vaciarAnotar();   // dibujo a mano pendiente de Anotar
  if (!doc || !bytesDoc) return false;
  try {
    await Plataforma.guardarArchivo(doc.ref == null ? { nombre: doc.nombre } : doc.ref, bytesDoc);
    sucio = false; hist.guardado = bytesDoc; refrescarSucio(); aviso(t("guardado")); return true;
  } catch (e) { aviso(t("errGuardar")); return false; }
}

async function guardarCopiaCambios() {
  if (window.vaciarAnotar) await window.vaciarAnotar();
  if (!doc || !bytesDoc) return;
  try {
    const ref = await Plataforma.guardarComo(nombreBase() + "_copia.pdf", bytesDoc);
    if (ref || Plataforma.nombre === "web") aviso(t("guardado"));
  } catch (e) { aviso(t("errGuardar")); }
}

/** true si se puede dejar el documento (sin cambios, guardados o descartados). */
async function confirmarSalir() {
  if (window.vaciarAnotar) await window.vaciarAnotar();
  if (!sucio) return true;
  const r = await dialogo({ titulo: t("salirTitulo"), texto: t("salirTexto"),
    botones: [{ texto: t("cancelar"), valor: null }, { texto: t("descartar"), valor: "descartar", clase: "peligro" }, { texto: t("guardar"), valor: "guardar", clase: "primario" }] });
  if (r.boton === "descartar") { sucio = false; refrescarSucio(); return true; }
  if (r.boton === "guardar") return await guardarCambios();
  return false;
}
