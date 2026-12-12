// Nata PDF: herramienta «Editar texto» del grupo Anotar. Cambia el texto que ya trae el PDF: primero borra de verdad del contenido de la
// página los glifos de la línea vieja (editartexto-borrar.js) y encima escribe el texto nuevo con la fuente estándar más parecida
// (Helvetica, Times o Courier). Si se borró (casi) todo, no se dibuja rectángulo de fondo y se guarda el PDF entero, sin la versión
// de antes dentro. Si no se puede borrar (letras raras, fuente sin anchos, texto dentro de un bloque Do), se vuelve al método
// «tapar y reescribir»: rectángulo del color del fondo y el texto viejo SIGUE en el archivo, debajo (para quitarlo del todo, Censurar).
// Un toque elige una línea; arrastrar un recuadro, varias seguidas (un bloque). Todo cambio va por editarDoc() (organizar.js): deshacer/rehacer común.
// Geometría: los items de getTextContent() traen su matriz en el espacio de la página (con CropBox y /Rotate ya resueltos al pasarlos
// por el viewport de pdf.js); lo que se escribe usa esa misma matriz, así que no hace falta conversorPagina().
// Se carga después de anotar.js y de censurar.js (usa de organizar.js editarDoc, de convertir.js cargarPdfLib, aviso, dialogo…).
(() => {
"use strict";

const ABAJO = 0.25, ARRIBA = 0.9;   // la «casilla» de una línea va de -0,25 a 0,9 veces el tamaño sobre la línea base (rasgos que bajan y acentos)
const ESC = 2;                      // la página se pinta a 2 px por punto (menos si es enorme) para sacar colores y ver dónde hay tinta
const MAX_PX = 8e6;                 // tope de píxeles de esa copia: equipos flojos y planos grandes
const MIN_REDUCCION = 0.8;          // si el texto nuevo no cabe, la letra se reduce hasta el 80 %
const HUECO_LINEA = 2.5;            // un hueco mayor (veces el tamaño) parte la línea en dos

let abierto = null;                 // la caja de edición abierta: {capa, cerrar}
let ocupadoEd = false;
const medidores = new Map();        // fuente estándar ya incrustada en un documento aparte, solo para medir y comprobar letras

const NOMBRES = {
  sans: ["Helvetica", "HelveticaBold", "HelveticaOblique", "HelveticaBoldOblique"],
  serif: ["TimesRoman", "TimesRomanBold", "TimesRomanItalic", "TimesRomanBoldItalic"],
  mono: ["Courier", "CourierBold", "CourierOblique", "CourierBoldOblique"]
};
const nombreFuente = e => NOMBRES[e.fam][(e.neg ? 1 : 0) + (e.cur ? 2 : 0)];
const CSS_FAM = { sans: 'Helvetica, Arial, "Liberation Sans", sans-serif', serif: '"Times New Roman", Times, "Liberation Serif", serif', mono: '"Courier New", Courier, "Liberation Mono", monospace' };

// ---------------------------------------------------------------- opciones de la herramienta
window.editarTextoOpciones = () => `<span class="edt-ayuda">${eh(t("edtAyuda"))}</span>`;

// ---------------------------------------------------------------- lectura de la página
const mult = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];

/** Pinta la página (sin tocar el visor) y lee su texto. Devuelve {p, vp, items, cv, cx}; los items llevan su caja visible en puntos de la página vista. */
let cache = null;                   // la última página leída {d, pag, P}: tocar varias líneas seguidas no la vuelve a pintar
async function leerPagina(pag) {
  const d = Visor.documento(); if (!d) return null;
  if (cache && cache.d === d && cache.pag === pag) return cache.P;   // tras editarDoc el documento de pdf.js es otro: se relee
  cache = null;
  const p = await d.getPage(pag + 1);
  const vp = p.getViewport({ scale: 1 });
  const esc = Math.min(ESC, Math.sqrt(MAX_PX / Math.max(1, vp.width * vp.height)));
  const v2 = p.getViewport({ scale: esc });
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.ceil(v2.width)); cv.height = Math.max(1, Math.ceil(v2.height));
  const cx = cv.getContext("2d", { alpha: false, willReadFrequently: true });
  await p.render({ canvasContext: cx, viewport: v2, background: "#fff" }).promise;   // al pintar se cargan también las fuentes (commonObjs)
  const tc = await p.getTextContent();
  const items = [];
  tc.items.forEach((it, idx) => {
    if (typeof it.str !== "string" || !it.str) return;
    const T = it.transform, sx = Math.hypot(T[0], T[1]), s = Math.hypot(T[2], T[3]);
    if (!sx || !s || !(it.width >= 0)) return;
    const u = [T[0] / sx, T[1] / sx], v = [-u[1], u[0]], w = it.width;
    const M = mult(vp.transform, T);
    // horizontal = el texto se ve de izquierda a derecha y derecho en pantalla (con el giro de la página ya aplicado)
    const horiz = Math.abs(M[1]) < 0.03 * Math.hypot(M[0], M[1]) && M[0] > 0 && M[0] * M[3] - M[1] * M[2] < 0;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    [[0, -ABAJO * s], [w, -ABAJO * s], [w, ARRIBA * s], [0, ARRIBA * s]].forEach(([i, j]) => {
      const q = vp.convertToViewportPoint(T[4] + u[0] * i + v[0] * j, T[5] + u[1] * i + v[1] * j);
      x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]);
    });
    items.push({ idx, str: it.str, T, u, v, s, w, fontName: it.fontName, horiz,
      x: M[4], y: M[5], caja: [x0, y0, x1, y1] });   // x, y: origen de la línea base en la página vista (pt)
  });
  const P = { p, vp, items, cv, cx, esc, styles: tc.styles || {} };
  cache = { d, pag, P };
  return P;
}

const area = c => Math.max(0, c[2] - c[0]) * Math.max(0, c[3] - c[1]);
const inter = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];

/** ¿Hay tinta (algo distinto del fondo de alrededor) en la caja de este item? */
function hayTinta(P, caja, fuera = []) {
  const x0 = Math.max(0, Math.floor(caja[0] * P.esc)), y0 = Math.max(0, Math.floor(caja[1] * P.esc));
  const x1 = Math.min(P.cv.width, Math.ceil(caja[2] * P.esc)), y1 = Math.min(P.cv.height, Math.ceil(caja[3] * P.esc));
  if (x1 - x0 < 1 || y1 - y0 < 1) return false;
  const im = P.cx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
  const bg = colorFondo(P, caja, true);
  let n = 0;
  const w = x1 - x0, e = P.esc;
  for (let k = 0; k < im.length; k += 4) {
    if (dist(im[k], im[k + 1], im[k + 2], bg) <= 90) continue;
    const px = (x0 + (k >> 2) % w) / e, py = (y0 + Math.floor((k >> 2) / w)) / e;
    if (fuera.some(c => px >= c[0] && px <= c[2] && py >= c[1] && py <= c[3])) continue;   // tinta de otro item que va encima
    if (++n >= 3) return true;
  }
  return false;
}
/** Un item está tapado si otro posterior (se dibuja después, encima) lo cubre en más de la mitad, o si en su sitio no se ve
 *  tinta propia (sin contar la de los items posteriores: una edición nuestra más corta deja la línea vieja tapada con su texto encima). */
function visible(P, it) {
  if (it.vis !== undefined) return it.vis;
  const encima = [];
  for (const o of P.items) {
    if (o.idx <= it.idx) continue;
    const i = inter(it.caja, o.caja);
    if (area(i) > 0.5 * area(it.caja)) return (it.vis = false);
    if (area(i) > 0) encima.push(o.caja);
  }
  return (it.vis = !it.str.trim() || hayTinta(P, it.caja, encima));
}

// ---------------------------------------------------------------- colores
const dist = (r, g, b, c) => Math.abs(r - c[0]) + Math.abs(g - c[1]) + Math.abs(b - c[2]);
/** Color de fondo de una caja: el más repetido en su borde (un anillo de 1 px justo por fuera). */
function colorFondo(P, caja, _) {
  const W = P.cv.width, H = P.cv.height;
  const x0 = Math.max(0, Math.floor(caja[0] * P.esc) - 2), y0 = Math.max(0, Math.floor(caja[1] * P.esc) - 2);
  const x1 = Math.min(W - 1, Math.ceil(caja[2] * P.esc) + 2), y1 = Math.min(H - 1, Math.ceil(caja[3] * P.esc) + 2);
  const cuenta = new Map();
  const mirar = (im, n) => {
    for (let k = 0; k < n; k++) {
      const r = im[k * 4], g = im[k * 4 + 1], b = im[k * 4 + 2], clave = (r >> 4) << 8 | (g >> 4) << 4 | (b >> 4);
      const c = cuenta.get(clave) || { n: 0, r: 0, g: 0, b: 0 };
      c.n++; c.r += r; c.g += g; c.b += b; cuenta.set(clave, c);
    }
  };
  if (x1 > x0 && y1 > y0) {
    mirar(P.cx.getImageData(x0, y0, x1 - x0 + 1, 1).data, x1 - x0 + 1);
    mirar(P.cx.getImageData(x0, y1, x1 - x0 + 1, 1).data, x1 - x0 + 1);
    mirar(P.cx.getImageData(x0, y0, 1, y1 - y0 + 1).data, y1 - y0 + 1);
    mirar(P.cx.getImageData(x1, y0, 1, y1 - y0 + 1).data, y1 - y0 + 1);
  }
  let mejor = null;
  cuenta.forEach(c => { if (!mejor || c.n > mejor.n) mejor = c; });
  return mejor ? [Math.round(mejor.r / mejor.n), Math.round(mejor.g / mejor.n), Math.round(mejor.b / mejor.n)] : [255, 255, 255];
}
/** Color del texto: la media de los píxeles más alejados del fondo dentro de la caja. */
function colorTexto(P, caja, bg) {
  const x0 = Math.max(0, Math.floor(caja[0] * P.esc)), y0 = Math.max(0, Math.floor(caja[1] * P.esc));
  const x1 = Math.min(P.cv.width, Math.ceil(caja[2] * P.esc)), y1 = Math.min(P.cv.height, Math.ceil(caja[3] * P.esc));
  const claro = (bg[0] + bg[1] + bg[2]) / 3 > 127, defecto = claro ? [0, 0, 0] : [255, 255, 255];
  if (x1 - x0 < 1 || y1 - y0 < 1) return defecto;
  const im = P.cx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
  let max = 0;
  for (let k = 0; k < im.length; k += 4) max = Math.max(max, dist(im[k], im[k + 1], im[k + 2], bg));
  if (max < 60) return defecto;
  let r = 0, g = 0, b = 0, n = 0;
  for (let k = 0; k < im.length; k += 4) if (dist(im[k], im[k + 1], im[k + 2], bg) >= max * 0.85) { r += im[k]; g += im[k + 1]; b += im[k + 2]; n++; }
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}

// ---------------------------------------------------------------- qué fuente estándar se parece
function estiloDe(P, it) {
  let nombre = "", neg = false, cur = false, serif = false, mono = false, conocido = false;
  try {
    if (P.p.commonObjs.has(it.fontName)) {
      const f = P.p.commonObjs.get(it.fontName);
      nombre = String(f.name || f.fallbackName || "");
      neg = !!(f.bold || f.black); cur = !!f.italic; serif = !!f.isSerifFont; mono = !!f.isMonospace; conocido = true;
    }
  } catch (e) { /* sin datos de la fuente: solo el nombre */ }
  const st = P.styles[it.fontName];
  const fam = st && st.fontFamily ? String(st.fontFamily).toLowerCase() : "";
  if (!nombre) nombre = it.fontName || "";
  const n = nombre.replace(/^[A-Z]{6}\+/, "").toLowerCase();
  if (/bold|black|heavy|semibold|demi/.test(n)) neg = true;
  if (/italic|oblique|[-,]it\b|kursiv/.test(n)) cur = true;
  if (/courier|mono|consolas|typewriter|lucida console|menlo|inconsolata/.test(n) || fam === "monospace") mono = true;
  const sansNombre = /sans|arial|helvet|calibri|verdana|tahoma|gothic|segoe|roboto|open|lato|nunito|futura|myriad/.test(n);
  if (/times|serif|georgia|garamond|palatino|minion|cambria|bookman|century|roman|cmr|nimbus ?rom/.test(n) && !sansNombre) serif = true;
  if (fam === "serif" && !sansNombre) serif = true;
  if (sansNombre) serif = false;
  return { fam: mono ? "mono" : serif ? "serif" : "sans", neg, cur, conocido };
}

// ---------------------------------------------------------------- elegir qué se edita
/** Items de una misma línea que el item «a» tiene a su lado: misma línea base, fuente y tamaño, seguidos, ya sin los tapados. */
function lineaDe(P, a, candidatos) {
  const mismos = candidatos.filter(o => o.horiz && o.fontName === a.fontName && Math.abs(o.y - a.y) < 0.3 * a.s && Math.abs(o.s - a.s) < 0.06 * a.s);
  const vis = mismos.filter(o => o === a || visible(P, o)).sort((p, q) => p.x - q.x);
  const k = vis.indexOf(a); if (k < 0) return [a];
  let i = k, j = k;
  while (i > 0 && vis[i].x - (vis[i - 1].x + vis[i - 1].w) < HUECO_LINEA * a.s) i--;
  while (j < vis.length - 1 && vis[j + 1].x - (vis[j].x + vis[j].w) < HUECO_LINEA * a.s) j++;
  return vis.slice(i, j + 1);
}
/** De los items de una línea, la línea ya hecha: texto, caja, origen en la página y tamaño. */
function armarLinea(P, its) {
  const a = its[0];
  let str = "", fin = null;
  its.forEach(it => {
    if (fin !== null) {
      const hueco = it.x - fin;
      if (hueco > 0.15 * a.s && !/\s$/.test(str) && !/^\s/.test(it.str)) str += " ";
    }
    str += it.str; fin = it.x + it.w;
  });
  const x0 = its[0].x, x1 = Math.max(...its.map(i => i.x + i.w));
  // los items de texto que traen espacios al final no deben dejar el recuadro más ancho de lo que se ve
  return { its, str: str.replace(/\s+$/, ""), x0, x1, y: a.y, s: a.s, T: a.T, u: a.u, v: a.v, estilo: estiloDe(P, a),
    caja: [Math.min(...its.map(i => i.caja[0])), Math.min(...its.map(i => i.caja[1])), Math.max(...its.map(i => i.caja[2])), Math.max(...its.map(i => i.caja[3]))] };
}

/** Líneas elegidas con un toque en el punto (pt de la página vista) o con un recuadro [x0,y0,x1,y1]. Devuelve {lineas} o {error}. */
function elegir(P, a, b, esToque) {
  let cands;
  if (esToque) {
    const m = 2;   // un poco de margen para el dedo
    cands = P.items.filter(o => a[0] >= o.caja[0] - m && a[0] <= o.caja[2] + m && a[1] >= o.caja[1] - m && a[1] <= o.caja[3] + m && o.str.trim());
  } else {
    const r = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    cands = P.items.filter(o => o.str.trim() && area(inter(o.caja, r)) > 0.3 * area(o.caja));
  }
  const buenos = cands.filter(o => visible(P, o));
  if (!buenos.length) return { error: "edtSinTexto" };
  const horiz = buenos.filter(o => o.horiz);
  if (!horiz.length) return { error: "edtGirado" };
  let semillas;
  if (esToque) semillas = [horiz.reduce((p, q) => (q.idx > p.idx ? q : p))];   // el más tardío = el que se ve encima (una edición anterior nuestra)
  else semillas = horiz;
  const lineas = [], vistos = new Set();
  semillas.slice().sort((p, q) => (p.y - q.y) || (p.x - q.x)).forEach(sm => {
    if (vistos.has(sm)) return;
    const its = lineaDe(P, sm, P.items);
    its.forEach(i => vistos.add(i));
    if (its.length) lineas.push(armarLinea(P, its));
  });
  lineas.sort((p, q) => (p.y - q.y) || (p.x0 - q.x0));
  // varias líneas del recuadro en la misma altura (columnas): solo se queda la primera de cada altura
  const out = [];
  lineas.forEach(l => { if (!out.some(o => Math.abs(o.y - l.y) < 0.3 * l.s)) out.push(l); });
  return { lineas: out };
}

// ---------------------------------------------------------------- fuentes estándar para medir
async function medidor(est) {
  const nom = nombreFuente(est);
  if (!medidores.has(nom)) {
    const L = await cargarPdfLib();
    medidores.set(nom, await (await L.PDFDocument.create()).embedFont(L.StandardFonts[nom]));
  }
  return medidores.get(nom);
}
/** Letras que la fuente estándar (WinAnsi) no puede escribir. */
function noAdmitidas(font, texto) {
  const malas = new Set();
  for (const ch of new Set(Array.from(texto))) {
    if (ch === "\n") continue;
    let ok = ch >= " ";
    try { if (ok) font.widthOfTextAtSize(ch, 1); } catch (e) { ok = false; }
    if (!ok) malas.add(ch < " " ? "?" : ch);
  }
  return [...malas];
}

// ---------------------------------------------------------------- la caja de edición
function cerrarEditor() {
  if (!abierto) return;
  const a = abierto; abierto = null;
  a.ro.disconnect();
  a.capa.remove();
  if (a.volver && a.volver.isConnected) { try { a.volver.focus({ preventScroll: true }); } catch (e) { /* sin foco */ } }
}
window.editarTextoCerrar = () => { cerrarEditor(); cache = null; };   // al dejar la herramienta se suelta también la copia pintada de la página (hasta 32 MB)

/** Lo llama anotar.js al soltar el puntero con la herramienta: a y b son fracciones de la página vista (iguales si fue un toque). */
window.editarTextoAbrir = async (pag, a, b) => {
  if (ocupadoEd || !Visor.abierto() || !esPdf) return;
  cerrarEditor();
  ocupadoEd = true;
  let P, sel;
  try {
    const g = Visor.geomPagina(pag); if (!g) return;
    P = await leerPagina(pag); if (!P) return;
    const pa = [a[0] * P.vp.width, a[1] * P.vp.height], pb = [b[0] * P.vp.width, b[1] * P.vp.height];
    sel = elegir(P, pa, pb, a[0] === b[0] && a[1] === b[1]);
  } catch (e) { aviso(t("cvError")); return; }
  finally { ocupadoEd = false; }
  if (sel.error) { aviso(t(sel.error)); return; }
  await abrirCaja2(pag, P, sel.lineas);
};

async function abrirCaja2(pag, P, lineas) {
  const g = Visor.geomPagina(pag); if (!g || !g.el.isConnected) return;
  const lz = $("lienzo");
  const caja = lineas.reduce((c, l) => [Math.min(c[0], l.caja[0]), Math.min(c[1], l.caja[1]), Math.max(c[2], l.caja[2]), Math.max(c[3], l.caja[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  const bg = colorFondo(P, caja), fg = colorTexto(P, caja, bg);
  const primera = lineas[0], bloque = lineas.length > 1;
  const orig = lineas.map(l => l.str).join("\n");
  const cssRgb = c => `rgb(${c[0]},${c[1]},${c[2]})`;

  const capa = document.createElement("div");
  capa.className = "edt-capa"; capa.dataset.pag = pag;
  const cs = capa.style;
  cs.left = g.el.offsetLeft + "px"; cs.top = g.el.offsetTop + "px"; cs.width = g.el.offsetWidth + "px"; cs.height = g.el.offsetHeight + "px";
  const vw = P.vp.width, vh = P.vp.height;
  const envol = document.createElement("div");
  envol.className = "edt-caja";
  const ta = document.createElement("textarea");
  ta.className = "edt-area"; ta.value = orig; ta.spellcheck = false; ta.wrap = "off";
  ta.rows = lineas.length; ta.setAttribute("aria-label", t("edtCaja"));
  ta.autocapitalize = "off"; ta.autocomplete = "off";
  const sep = lineas.length > 1 ? (lineas[lineas.length - 1].y - lineas[0].y) / (lineas.length - 1) : 1.2 * primera.s;
  ta.style.background = cssRgb(bg); ta.style.color = cssRgb(fg);
  ta.style.fontFamily = CSS_FAM[primera.estilo.fam];
  ta.style.fontWeight = primera.estilo.neg ? "700" : "400"; ta.style.fontStyle = primera.estilo.cur ? "italic" : "normal";
  const barra = document.createElement("div");
  barra.className = "edt-botones";
  const bCan = document.createElement("button"), bOk = document.createElement("button");
  bCan.type = bOk.type = "button";
  bCan.textContent = t("cancelar"); bOk.textContent = t("edtHecho"); bOk.className = "primario";
  barra.append(bCan, bOk);
  envol.append(ta, barra);
  capa.appendChild(envol);
  lz.appendChild(capa);
  // que tocar la caja no mueva el visor ni cambie la herramienta; la rueda sí sigue desplazando
  ["pointerdown", "mousedown", "touchstart", "click", "dblclick"].forEach(ev => envol.addEventListener(ev, e => e.stopPropagation()));

  const tactil = matchMedia("(pointer: coarse)").matches;
  const colocar = () => {
    const k = capa.offsetWidth / vw;   // píxeles de pantalla por punto de la página
    const lineaPx = Math.max(sep, 1.15 * primera.s) * k;
    let ancho = Math.max((caja[2] - caja[0]) * k + 14, Math.min(200, capa.offsetWidth * 0.92));
    // en el móvil con una página pequeña la letra saldría diminuta: se sube a 14 px y la caja ocupa casi todo el ancho de la página
    const fs = Math.max(primera.s * k, tactil ? 14 : 0);
    if (fs > primera.s * k) ancho = capa.offsetWidth * 0.92;
    ta.style.fontSize = fs + "px"; ta.style.lineHeight = Math.max(lineaPx, fs * 1.2) + "px";
    ta.style.padding = "2px 6px";
    const arriba = (primera.y - ARRIBA * primera.s) * k - 2;
    let izq = fs > primera.s * k ? capa.offsetWidth * 0.04 : caja[0] * k - 6;
    izq = Math.max(0, Math.min(izq, capa.offsetWidth - ancho));
    envol.style.left = izq + "px"; envol.style.top = arriba + "px"; envol.style.width = ancho + "px";
    // los botones van debajo de la caja o, si no queda sitio en la página, encima
    const alto = ta.offsetHeight || lineaPx * lineas.length;
    envol.classList.toggle("edt-arriba", arriba + alto + 56 > capa.offsetHeight && arriba > 56);
  };
  const ro = new ResizeObserver(colocar);
  ro.observe(capa);
  colocar();
  const crecer = () => {
    const n = Math.max(lineas.length, ta.value.split("\n").length);
    ta.rows = n;
    colocar();
  };
  ta.addEventListener("input", crecer);

  const volver = document.activeElement;
  abierto = { capa, ro, volver };
  const cancelar = () => { if (abierto && abierto.capa === capa) cerrarEditor(); };
  let aplicando = false;
  const hecho = async () => {
    if (aplicando) return;
    aplicando = true;
    try {
      const r = await aplicar(pag, P, lineas, ta.value, bg, fg, bloque);
      if (r === "mantener") return;           // avisado: la caja se queda para corregir
      cancelar();
    } finally { aplicando = false; }
  };
  bCan.onclick = cancelar; bOk.onclick = hecho;
  ta.addEventListener("keydown", e => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancelar(); }
    else if (e.key === "Enter" && !e.isComposing) {
      if (!bloque || e.ctrlKey || e.metaKey) { e.preventDefault(); e.stopPropagation(); hecho(); }
      else e.stopPropagation();
    } else e.stopPropagation();   // las letras no deben disparar atajos del visor ni de Anotar
  });
  // sin ratón: Tab salta entre la caja y sus botones y se queda dentro
  envol.addEventListener("keydown", e => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancelar(); return; }
    if (e.key !== "Tab") return;
    const lista = [ta, bCan, bOk], i = lista.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault(); e.stopPropagation();
    lista[(i + (e.shiftKey ? lista.length - 1 : 1)) % lista.length].focus();
  });
  ta.focus({ preventScroll: true });
  ta.setSelectionRange(ta.value.length, ta.value.length);
  // en el móvil el teclado se come la mitad de la pantalla: se lleva la caja a la vista ahora y cada vez que cambie el área visible
  const asegurar = () => { if (abierto && abierto.capa === capa) envol.scrollIntoView({ block: "center", inline: "nearest" }); };
  setTimeout(asegurar, 60);
  if (window.visualViewport) {
    const vv = window.visualViewport, alCambiar = () => { if (!abierto || abierto.capa !== capa) { vv.removeEventListener("resize", alCambiar); return; } setTimeout(asegurar, 50); };
    vv.addEventListener("resize", alCambiar);
  }
}

// ---------------------------------------------------------------- aplicar al PDF
/** Escribe el texto nuevo. Devuelve "mantener" si hay que corregir algo (se ha avisado) o true/false. */
async function aplicar(pag, P, lineas, texto, bg, fg, bloque) {
  texto = texto.replace(/\r\n?/g, "\n").replace(/\t/g, " ");
  if (!bloque) texto = texto.replace(/\n+/g, " ");
  texto = texto.replace(/\s+$/g, "");
  const orig = lineas.map(l => l.str).join("\n");
  if (texto === orig) return true;   // nada que cambiar
  const nuevas = texto.split("\n");
  const est = lineas[0].estilo, fuente = await medidor(est);
  const malas = noAdmitidas(fuente, texto);
  if (malas.length) { aviso(t("edtCaracteres", malas.slice(0, 8).join(" "))); return "mantener"; }
  if (window.vaciarAnotar) await window.vaciarAnotar();   // un trazo a medias se escribe antes

  // posiciones de cada línea nueva en el sistema de la primera línea: lx a lo largo del texto, ly hacia abajo (pt)
  const n0 = lineas.length, L0 = lineas[0];
  const dir = L0.u, abajo = [L0.v[0] * -1, L0.v[1] * -1];   // v es «arriba» del texto
  const rel = l => ({ lx: (l.T[4] - L0.T[4]) * dir[0] + (l.T[5] - L0.T[5]) * dir[1], ly: (l.T[4] - L0.T[4]) * abajo[0] + (l.T[5] - L0.T[5]) * abajo[1] });
  const pos = lineas.map(rel);
  const sepPdf = n0 > 1 ? (pos[n0 - 1].ly - pos[0].ly) / (n0 - 1) : 1.2 * L0.s;
  const ancho = Math.max(...lineas.map(l => l.x1 - l.x0));   // ancho disponible: el de la línea más larga de antes
  let noCabe = false;
  const salida = nuevas.map((txt, k) => {
    const base = lineas[Math.min(k, n0 - 1)];
    const p = k < n0 ? pos[k] : { lx: pos[n0 - 1].lx, ly: pos[n0 - 1].ly + sepPdf * (k - (n0 - 1)) };
    let size = base.s;
    const w = fuente.widthOfTextAtSize(txt, size);
    if (w > ancho * 1.005 && txt) {
      size = Math.max(base.s * MIN_REDUCCION, base.s * ancho / w);
      if (fuente.widthOfTextAtSize(txt, size) > ancho * 1.005) noCabe = true;
    }
    return { txt, size, lx: p.lx, ly: p.ly, k, base };
  });
  const cubrir = lineas.map((l, k) => ({ lx: pos[k].lx - 0.1 * l.s, ly: pos[k].ly, w: (l.x1 - l.x0) + 0.2 * l.s, s: l.s }));

  const opc = { suave: true, paginas: [pag] };
  const ok = await editarDoc(async (dd, L) => {
    const f = await dd.embedFont(L.StandardFonts[nombreFuente(est)]);
    const pagina = dd.getPage(pag);
    const ang = Math.atan2(L0.u[1], L0.u[0]) * 180 / Math.PI;
    const o = (lx, ly) => ({ x: L0.T[4] + dir[0] * lx + abajo[0] * ly, y: L0.T[5] + dir[1] * lx + abajo[1] * ly });   // punto del sistema de la primera línea, en la página
    const colFondo = L.rgb(bg[0] / 255, bg[1] / 255, bg[2] / 255), colTexto = L.rgb(fg[0] / 255, fg[1] / 255, fg[2] / 255);
    // primero se intenta borrar de verdad el texto viejo: las cajas de «cubrir» como cuadriláteros en el espacio de la página
    let borrado = false;
    if (window.borrarTextoEnCajas) {
      const cajas = cubrir.map(c => {
        const p = o(c.lx, c.ly + ABAJO * c.s), ar = [L0.v[0] * (ARRIBA + ABAJO) * c.s, L0.v[1] * (ARRIBA + ABAJO) * c.s], an = [dir[0] * c.w, dir[1] * c.w];
        return [[p.x, p.y], [p.x + an[0], p.y + an[1]], [p.x + an[0] + ar[0], p.y + an[1] + ar[1]], [p.x + ar[0], p.y + ar[1]]];
      });
      const r = await window.borrarTextoEnCajas(dd, L, pagina, cajas);
      const letras = lineas.map(l => l.str).join("").replace(/\s/g, "").length;
      if (r.quitados > 0) opc.entero = true;   // el contenido cambió: se guarda entero, sin la versión vieja dentro
      borrado = r.ok && letras > 0 && r.quitados >= 0.9 * letras;
    }
    if (!borrado) cubrir.forEach(c => {   // la línea vieja se tapa con el color del fondo (un poco más alta por los rasgos que bajan y los acentos)
      const p = o(c.lx, c.ly + ABAJO * c.s);   // esquina de abajo a la izquierda: «abajo» crece hacia abajo del texto
      pagina.drawRectangle({ x: p.x, y: p.y, width: c.w, height: (ARRIBA + ABAJO) * c.s, color: colFondo, borderWidth: 0, rotate: L.degrees(ang) });
    });
    salida.forEach(s => {
      if (!s.txt) return;
      const p = o(s.lx, s.ly);
      pagina.drawText(s.txt, { x: p.x, y: p.y, size: s.size, font: f, color: colTexto, rotate: L.degrees(ang) });
    });
  }, opc);
  if (ok && noCabe) aviso(t("edtNoCabe"));
  return !!ok;
}

})();
