// Nata PDF: herramienta «Censurar» del grupo Anotar. Borra DE VERDAD lo tapado: las páginas con recuadros se convierten en imagen
// (con el tapado ya pintado dentro) y encima se reescribe una capa de texto invisible SIN lo tapado, para poder seguir seleccionando y buscando.
// Los recuadros se arrastran con anotar.js (herramienta «censurar»); aquí se guardan como PENDIENTES (por documento) hasta «Aplicar censura».
// Coordenadas de los recuadros pendientes: fracciones (0..1) de la página TAL COMO SE VE (con su giro).
// Todo cambio del documento va por editarDoc() (organizar.js): deshacer/rehacer, «sin guardar» y pestañas.
// Se carga después de anotar.js y de paginas.js/convertir.js (usa abrirParaConvertir, abrirCaja, progreso, ocupado, dialogo, aviso…).
(() => {
"use strict";

const PPP = 200;                          // resolución de la imagen que sustituye a la página
const ABAJO = 0.2, ARRIBA = 0.9;          // la «casilla» de una letra va de -0,2 a 0,9 veces el tamaño de letra sobre la línea base
const MARGEN_X = 0.08;                    // margen a los lados de lo encontrado (veces el tamaño de letra)
const ESTILOS = ["negro", "blanco", "gris", "pixelado", "emborronado"];
const RELLENO = { negro: "#000000", blanco: "#ffffff", gris: "#7f7f7f" };
const LETRAS_DNI = "TRWAGMYFPDXBNJZSQVHLCKE";

let estilo = "negro";
const porDoc = new WeakMap();             // recuadros pendientes de cada documento abierto: [{id, pag, x, y, w, h}]
let cuenta = 0, ocupadoCen = false;
const lista = () => { if (!doc) return []; let l = porDoc.get(doc); if (!l) { l = []; porDoc.set(doc, l); } return l; };
const refrescar = () => { if (window.refrescarAnotar) window.refrescarAnotar(); };
const f2 = x => (+x).toFixed(2);

// ---------------------------------------------------------------- recuadros pendientes
function anadirCaja(pag, x, y, w, h) {
  const l = lista();
  x = Math.max(0, x); y = Math.max(0, y); w = Math.min(1 - x, w); h = Math.min(1 - y, h);
  if (w <= 0 || h <= 0) return false;
  if (l.some(c => c.pag === pag && Math.abs(c.x - x) < 0.002 && Math.abs(c.y - y) < 0.002 && Math.abs(c.w - w) < 0.002 && Math.abs(c.h - h) < 0.002)) return false;
  l.push({ id: ++cuenta, pag, x, y, w, h });
  return true;
}
/** Lo llama anotar.js al soltar un arrastre con la herramienta: a y b son las dos esquinas, en fracciones de la página. */
window.censurarAnadir = (pag, a, b) => {
  anadirCaja(pag, Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
  refrescar();
};

/** Dibuja los recuadros pendientes sobre las páginas (capas .cen-capa, que anotar.js mantiene alineadas). */
window.censurarPintar = () => {
  const lz = $("lienzo"); if (!lz) return;
  lz.querySelectorAll(".cen-capa").forEach(e => e.remove());
  const porPag = new Map();
  lista().forEach(c => { if (!porPag.has(c.pag)) porPag.set(c.pag, []); porPag.get(c.pag).push(c); });
  porPag.forEach((cajas, pag) => {
    const g = Visor.geomPagina(pag); if (!g) return;
    const cp = document.createElement("div");
    cp.className = "cen-capa"; cp.dataset.pag = pag;
    const s = cp.style;
    s.left = g.el.offsetLeft + "px"; s.top = g.el.offsetTop + "px"; s.width = g.el.offsetWidth + "px"; s.height = g.el.offsetHeight + "px";
    cajas.forEach(c => {
      const el = document.createElement("div");
      el.className = "cen-caja";
      el.style.left = c.x * 100 + "%"; el.style.top = c.y * 100 + "%"; el.style.width = c.w * 100 + "%"; el.style.height = c.h * 100 + "%";
      const x = document.createElement("button");
      x.type = "button"; x.className = "cen-x"; x.textContent = "✕"; x.title = t("cenQuitar"); x.setAttribute("aria-label", t("cenQuitar"));
      x.onclick = e => { e.stopPropagation(); const l = lista(); l.splice(l.findIndex(k => k.id === c.id), 1); refrescar(); };
      el.appendChild(x); cp.appendChild(el);
    });
    lz.appendChild(cp);
  });
};

// ---------------------------------------------------------------- opciones (barrita del PC y panel del móvil)
window.censurarOpciones = () => {
  const n = lista().length;
  return `<div class="cen-opc"><div class="cen-est" role="group" aria-label="${eh(t("cenEstilo"))}">` +
    ESTILOS.map(e => `<button type="button" data-cen="estilo" data-v="${e}" class="${e === estilo ? "este" : ""}">${eh(t("cenE_" + e))}</button>`).join("") + `</div>` +
    `<button type="button" data-cen="buscar">${eh(t("cenBuscar"))}</button>` +
    `<button type="button" data-cen="datos">${eh(t("cenDetectar"))}</button>` +
    `<button type="button" data-cen="quitar"${n ? "" : " disabled"}>${eh(t("cenQuitarTodos"))}</button>` +
    `<button type="button" data-cen="aplicar" class="peligro"${n ? "" : " disabled"}>${eh(t("cenAplicar"))}${n ? " (" + n + ")" : ""}</button></div>`;
};
window.censurarEnlazar = cont => {
  cont.querySelectorAll("[data-cen]").forEach(b => b.onclick = () => {
    const a = b.dataset.cen;
    if (a === "estilo") { estilo = b.dataset.v; refrescar(); }
    else if (a === "buscar") buscarYTapar();
    else if (a === "datos") detectarDatos();
    else if (a === "quitar") { lista().length = 0; refrescar(); }
    else if (a === "aplicar") aplicarCensura();
  });
};
/** Móvil: la barra flotante lleva un botón «Aplicar censura» cuando hay recuadros pendientes. */
window.censurarBotonBarra = barra => {
  const n = lista().length; if (!n) return;
  const b = document.createElement("button");
  b.type = "button"; b.className = "peligro an-solo-movil"; b.textContent = t("cenAplicar") + " (" + n + ")";
  b.onclick = aplicarCensura;
  barra.insertBefore(b, barra.querySelector("#anb-herr"));
};

// ---------------------------------------------------------------- texto de las páginas → «casillas» de letra y líneas
let fontMed = null;                       // Helvetica para medir cuánto ocupa cada letra (reparto del ancho de un trozo de texto)
const anchosCh = new Map();
async function prepararAnchos() {
  if (fontMed) return;
  const L = await cargarPdfLib();
  fontMed = await (await L.PDFDocument.create()).embedFont(L.StandardFonts.Helvetica);
}
function anchoCh(ch) {
  let w = anchosCh.get(ch);
  if (w === undefined) { try { w = fontMed.widthOfTextAtSize(ch, 1) || 0.556; } catch (e) { w = 0.6; } anchosCh.set(ch, w); }
  return w;
}
/** Casillas (una por letra) de un item de getTextContent, en el espacio de la página (pt). El ancho del trozo se reparte según lo que
 *  mediría cada letra en Helvetica (aproximado: la fuente real puede ser otra; por eso los recuadros quedan pendientes y a la vista). */
function casillasDeItem(it) {
  const [a, b, c, d, e, f] = it.transform, sx = Math.hypot(a, b), s = Math.hypot(c, d), n = it.str.length;
  if (!n || !sx || !s || !(it.width > 0)) return null;
  const u = [a / sx, b / sx], v = [c / s, d / s], pesos = it.str.split("").map(ch => anchoCh(ch));
  const total = pesos.reduce((x, y) => x + y, 0);
  let pos = 0;
  return pesos.slice(0, n).map(p => {
    const cw = it.width * p / total, x = e + u[0] * pos, y = f + u[1] * pos;
    pos += cw;
    return { x, y, u, v, cw, s };
  });
}
/** Las cuatro esquinas de una casilla (ampliada «mi»/«md» pt a izquierda y derecha) pasadas por la vista vp: devuelve su caja [x0,y0,x1,y1]. */
function cajaCasillas(cs, vp, mi) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  cs.forEach((c, k) => {
    const i0 = k === 0 ? -mi / c.cw : 0, i1 = k === cs.length - 1 ? 1 + mi / c.cw : 1;
    [[i0, -ABAJO], [i1, -ABAJO], [i1, ARRIBA], [i0, ARRIBA]].forEach(([i, j]) => {
      const p = vp.convertToViewportPoint(c.x + c.u[0] * c.cw * i + c.v[0] * c.s * j, c.y + c.u[1] * c.cw * i + c.v[1] * c.s * j);
      x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]);
    });
  });
  return [x0, y0, x1, y1];
}
/** Une los trozos de una misma línea (una palabra partida en varios items se encuentra igual). Devuelve [{str, cs}] con cs[k] = casilla o null (espacio añadido). */
function lineasDe(tc) {
  const out = []; let cur = null, ult = null;
  for (const it of tc.items) {
    if (typeof it.str !== "string" || !it.str) continue;
    const cs = casillasDeItem(it); if (!cs) continue;
    const c0 = cs[0], fin = [c0.x + c0.u[0] * it.width, c0.y + c0.u[1] * it.width];
    let misma = false, hueco = 0;
    if (cur && ult) {
      const dx = c0.x - ult.fin[0], dy = c0.y - ult.fin[1];
      hueco = dx * ult.u[0] + dy * ult.u[1];
      const perp = -dx * ult.u[1] + dy * ult.u[0];
      misma = Math.abs(perp) < 0.4 * c0.s && Math.abs(c0.u[0] * ult.u[0] + c0.u[1] * ult.u[1] - 1) < 0.01 && hueco > -0.5 * c0.s && hueco < 4 * c0.s;
    }
    if (!misma) { cur = { str: "", cs: [] }; out.push(cur); }
    else if (hueco > 0.15 * c0.s && !/\s$/.test(cur.str) && !/^\s/.test(it.str)) { cur.str += " "; cur.cs.push(null); }
    cur.str += it.str; cur.cs.push(...cs);
    ult = { fin, u: c0.u };
  }
  return out;
}
const sinTildes = ch => ch.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Cada aparición de «q» (sin mayúsculas ni tildes) en la línea: [inicio, fin) sobre las letras originales. */
function buscarEnLinea(str, q) {
  let norm = "", mapa = [];
  for (let k = 0; k < str.length; k++) { const n = sinTildes(str[k]); for (const ch of n) { norm += ch; mapa.push(k); } }
  const res = []; let desde = 0;
  while (q) {
    const i = norm.indexOf(q, desde); if (i < 0) break;
    res.push([mapa[i], mapa[i + q.length - 1] + 1]); desde = i + q.length;
  }
  return res;
}
/** Caja (fracciones de la página vista) de las letras [ini, fin) de una línea, o null si solo había espacios. */
function cajaDeRango(lin, ini, fin, vp) {
  const cs = lin.cs.slice(ini, fin).filter(Boolean); if (!cs.length) return null;
  const [x0, y0, x1, y1] = cajaCasillas(cs, vp, MARGEN_X * cs[0].s);
  return { x: x0 / vp.width, y: y0 / vp.height, w: (x1 - x0) / vp.width, h: (y1 - y0) / vp.height };
}
/** Recorre las páginas (con progreso) y llama a «f(pag, lineas, vp)» con las líneas de cada una. Devuelve cuántos items de texto había en total. */
async function recorrerTexto(f) {
  const d = Visor.documento(); if (!d) return 0;
  await prepararAnchos();
  let total = 0;
  for (let i = 0; i < d.numPages; i++) {
    progreso(t("cvPagX", i + 1, d.numPages));
    const p = await d.getPage(i + 1), tc = await p.getTextContent();
    total += tc.items.filter(it => typeof it.str === "string" && it.str.trim()).length;
    f(i, lineasDe(tc), p.getViewport({ scale: 1 }));
    p.cleanup();
  }
  return total;
}

// ---------------------------------------------------------------- buscar y tapar
async function buscarYTapar() {
  if (ocupadoCen || !Visor.abierto() || !esPdf) return;
  const r = await dialogo({ titulo: t("cenBuscar"), texto: t("cenBuscarTexto"), campo: { valor: "" },
    botones: [{ texto: t("cancelar"), valor: null }, { texto: t("cenBuscar"), valor: "ok", clase: "primario" }] });
  if (r.boton !== "ok") return;
  const q = Array.from(String(r.valor || "").trim()).map(sinTildes).join("");
  if (!q) return;
  ocupadoCen = true; ocupado(true);
  let n = 0;
  try {
    await recorrerTexto((pag, lineas, vp) => lineas.forEach(l => buscarEnLinea(l.str, q).forEach(([a, b]) => {
      const c = cajaDeRango(l, a, b, vp); if (c && anadirCaja(pag, c.x, c.y, c.w, c.h)) n++;
    })));
  } catch (e) { aviso(t("cvError")); return; }
  finally { ocupadoCen = false; ocupado(false); }
  refrescar();
  aviso(n ? t("cenEncontradas", n) : t("cenNoEncontrado"));
}

// ---------------------------------------------------------------- detectar datos personales
function letraDni(n) { return LETRAS_DNI[n % 23]; }
function ibanValido(s) {
  s = s.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  let resto = 0;
  for (const ch of s.slice(4) + s.slice(0, 4)) { const v = ch >= "A" ? ch.charCodeAt(0) - 55 : +ch; resto = (resto * (v > 9 ? 100 : 10) + v) % 97; }
  return resto === 1;
}
const esAlfaNum = ch => !!ch && /[A-Za-z0-9]/.test(ch);
/** Datos personales de una línea: [{tipo, ini, fin}] sin solaparse (IBAN, DNI/NIE, correo y teléfono, en ese orden de prioridad). */
function datosDeLinea(str) {
  const res = [];
  const libre = (a, b) => !res.some(r => a < r.fin && b > r.ini);
  let m;
  const rIban = /[A-Za-z]{2}\d{2}(?: ?[A-Za-z0-9]){11,30}/g;
  while ((m = rIban.exec(str))) {
    if (esAlfaNum(str[m.index - 1])) continue;
    const pos = []; for (let k = 0; k < m[0].length; k++) if (m[0][k] !== " ") pos.push(k);
    for (let n = Math.min(34, pos.length); n >= 15; n--) {
      const fin = pos[n - 1] + 1;
      if (ibanValido(m[0].slice(0, fin)) && !esAlfaNum(str[m.index + fin]) && libre(m.index, m.index + fin)) { res.push({ tipo: "iban", ini: m.index, fin: m.index + fin }); rIban.lastIndex = m.index + fin; break; }
    }
  }
  const rDni = /(\d{8})[ -]?([A-Za-z])|([XYZxyz])[ -]?(\d{7})[ -]?([A-Za-z])/g;
  while ((m = rDni.exec(str))) {
    if (esAlfaNum(str[m.index - 1]) || esAlfaNum(str[m.index + m[0].length])) continue;
    const ok = m[1] ? letraDni(+m[1]) === m[2].toUpperCase() : letraDni(+("XYZ".indexOf(m[3].toUpperCase()) + m[4])) === m[5].toUpperCase();
    if (ok && libre(m.index, m.index + m[0].length)) res.push({ tipo: "dni", ini: m.index, fin: m.index + m[0].length });
  }
  const rCorreo = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
  while ((m = rCorreo.exec(str))) if (libre(m.index, m.index + m[0].length)) res.push({ tipo: "correo", ini: m.index, fin: m.index + m[0].length });
  const rTel = /(?:(?:\+|00)34[ .-]?)?[6-9](?:[ .-]?\d){8}(?!\d)/g;
  while ((m = rTel.exec(str))) {
    if (/[\d]/.test(str[m.index - 1] || "")) continue;
    if (libre(m.index, m.index + m[0].length)) res.push({ tipo: "tel", ini: m.index, fin: m.index + m[0].length });
  }
  return res;
}

async function detectarDatos() {
  if (ocupadoCen || !Visor.abierto() || !esPdf) return;
  ocupadoCen = true; ocupado(true);
  const hallados = []; let total = 0;
  try {
    total = await recorrerTexto((pag, lineas, vp) => lineas.forEach(l => datosDeLinea(l.str).forEach(dt => {
      const c = cajaDeRango(l, dt.ini, dt.fin, vp);
      if (c) hallados.push({ tipo: dt.tipo, texto: l.str.slice(dt.ini, dt.fin), pag, caja: c, on: true });
    })));
  } catch (e) { aviso(t("cvError")); return; }
  finally { ocupadoCen = false; ocupado(false); }
  if (!total) { await dialogo({ titulo: t("cenDetectar"), texto: t("cenSinTexto"), botones: [{ texto: t("cerrar"), valor: null }] }); return; }
  if (!hallados.length) { aviso(t("cenNoEncontrado")); return; }
  abrirCaja(t("cenDatosTitulo"), (c, cerrar) => {
    c.innerHTML = `<div class="cen-lista">` + hallados.map((h, k) =>
      `<div class="campo"><label class="calarma"><span>${eh(t("cenT_" + h.tipo))} · ${eh(h.texto)} · ${eh(t("cmpPagina", h.pag + 1))}</span>` +
      `<input type="checkbox" role="switch" data-k="${k}" checked></label></div>`).join("") + `</div>` +
      `<div class="org-fila"><button type="button" id="cen-tapar" class="primario">${eh(t("cenTapar"))}</button></div>`;
    c.querySelectorAll("input[data-k]").forEach(i => i.onchange = () => { hallados[+i.dataset.k].on = i.checked; });
    $("cen-tapar").onclick = () => {
      let n = 0;
      hallados.forEach(h => { if (h.on && anadirCaja(h.pag, h.caja.x, h.caja.y, h.caja.w, h.caja.h)) n++; });
      cerrar(); refrescar(); aviso(t("cenEncontradas", n));
    };
  });
}

// ---------------------------------------------------------------- pintar el tapado en la imagen de la página
function aleatorio(px, amp) {
  for (let k = 0; k < px.length; k += 4) { const r = (Math.random() * 2 - 1) * amp; px[k] += r; px[k + 1] += r; px[k + 2] += r; }
}
/** Sustituye cada bloque por su color medio (el original se pierde: solo queda un valor por bloque). */
function pixelar(px, w, h, bloque) {
  for (let by = 0; by < h; by += bloque) for (let bx = 0; bx < w; bx += bloque) {
    const x1 = Math.min(w, bx + bloque), y1 = Math.min(h, by + bloque);
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = by; y < y1; y++) for (let x = bx; x < x1; x++) { const k = (y * w + x) * 4; r += px[k]; g += px[k + 1]; b += px[k + 2]; n++; }
    r /= n; g /= n; b /= n;
    for (let y = by; y < y1; y++) for (let x = bx; x < x1; x++) { const k = (y * w + x) * 4; px[k] = r; px[k + 1] = g; px[k + 2] = b; }
  }
}
function pasadaDifuminar(a, b, w, h, r, horiz) {
  const n = horiz ? w : h, m = horiz ? h : w, paso = horiz ? 3 : w * 3, salto = horiz ? w * 3 : 3, den = 2 * r + 1;
  const lim = i => (i < 0 ? 0 : i > n - 1 ? n - 1 : i);
  for (let k = 0; k < m; k++) for (let c = 0; c < 3; c++) {
    const base = k * salto + c; let suma = 0;
    for (let i = -r; i <= r; i++) suma += a[base + lim(i) * paso];
    for (let i = 0; i < n; i++) { b[base + i * paso] = suma / den; suma += a[base + lim(i + r + 1) * paso] - a[base + lim(i - r) * paso]; }
  }
}
/** Desenfoque fuerte (tres pasadas por eje) SOBRE lo ya pixelado, nunca sobre el original. */
function difuminar(px, w, h, r) {
  const n = w * h * 3; let a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0, k = 0; i < n; i += 3, k += 4) { a[i] = px[k]; a[i + 1] = px[k + 1]; a[i + 2] = px[k + 2]; }
  for (let v = 0; v < 3; v++) { pasadaDifuminar(a, b, w, h, r, true); pasadaDifuminar(b, a, w, h, r, false); }
  for (let i = 0, k = 0; i < n; i += 3, k += 4) { px[k] = a[i]; px[k + 1] = a[i + 1]; px[k + 2] = a[i + 2]; }
}
/** Tapa el rectángulo r (en píxeles del lienzo) con el estilo elegido. «esc» = píxeles por punto. */
function tapar(cx, r, est, esc) {
  if (RELLENO[est]) { cx.fillStyle = RELLENO[est]; cx.fillRect(r.x, r.y, r.w, r.h); return; }
  const im = cx.getImageData(r.x, r.y, r.w, r.h), px = im.data;
  const bloque = Math.max(Math.round(0.6 * r.h), Math.round(10 * esc), 4);   // ≥ 0,6 del alto del recuadro y ≥ 10 pt: ilegible
  pixelar(px, r.w, r.h, bloque);
  if (est === "emborronado") difuminar(px, r.w, r.h, Math.max(2, Math.round(bloque * 0.45)));
  aleatorio(px, 6);
  cx.putImageData(im, r.x, r.y);
}

// ---------------------------------------------------------------- aplicar la censura
const aSinGirar = (b, rot) => {   // recuadro de la página vista → fracciones de la página SIN girar (/Rotate)
  const p = (fx, fy) => rot === 90 ? [fy, 1 - fx] : rot === 180 ? [1 - fx, 1 - fy] : rot === 270 ? [1 - fy, fx] : [fx, fy];
  const a = p(b.x, b.y), c = p(b.x + b.w, b.y + b.h);
  return { x: Math.min(a[0], c[0]), y: Math.min(a[1], c[1]), w: Math.abs(c[0] - a[0]), h: Math.abs(c[1] - a[1]) };
};
const solapa = (A, B, eps) => Math.min(A[2], B[2]) - Math.max(A[0], B[0]) > eps && Math.min(A[3], B[3]) - Math.max(A[1], B[1]) > eps;

/** Pinta la página pag con el tapado y calcula su capa de texto. Devuelve {jpg, view, items, cajas, vp}. */
async function prepararPagina(d, pag, cajasVistas) {
  await prepararAnchos();
  const page = await d.getPage(pag + 1);
  const rot = ((page.rotate % 360) + 360) % 360;
  const vp = page.getViewport({ scale: 1, rotation: 0 });
  const cajas = cajasVistas.map(b => aSinGirar(b, rot)).map(c => [c.x * vp.width, c.y * vp.height, (c.x + c.w) * vp.width, (c.y + c.h) * vp.height]);   // pt, sin girar
  let esc = PPP / 72;
  const mayor = Math.max(vp.width, vp.height) * esc;
  if (mayor > MAX_LADO_PX) esc *= MAX_LADO_PX / mayor;
  const v = page.getViewport({ scale: esc, rotation: 0 });
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.ceil(v.width)); cv.height = Math.max(1, Math.ceil(v.height));
  const cx = cv.getContext("2d", { alpha: false, willReadFrequently: true });
  // annotationMode 0: las anotaciones NO se pintan en la imagen (las que se queden siguen siendo anotaciones; las que se crucen se borran)
  await page.render({ canvasContext: cx, viewport: v, background: "#fff", annotationMode: 0 }).promise;
  cajas.forEach(c => {
    const x0 = Math.max(0, Math.floor(c[0] * esc)), y0 = Math.max(0, Math.floor(c[1] * esc));
    const x1 = Math.min(cv.width, Math.ceil(c[2] * esc)), y1 = Math.min(cv.height, Math.ceil(c[3] * esc));
    if (x1 > x0 && y1 > y0) tapar(cx, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, estilo, esc);
  });
  const jpg = await aBytesBlob(await aBlob(cv, "image/jpeg", 0.9));
  soltar(cv);
  // capa de texto: se quitan las letras cuya casilla toca un recuadro (más vale quitar de más)
  const tc = await page.getTextContent(), items = [];
  for (const it of tc.items) {
    if (typeof it.str !== "string" || !it.str) continue;
    const cs = casillasDeItem(it); if (!cs) continue;
    const quitar = cs.map(c => { const cj = cajaCasillas([c], vp, 0); return cajas.some(b => solapa(cj, b, 0.5)); });
    items.push({ str: it.str, tr: it.transform, cs, quitar });
  }
  const view = page.view.slice();
  page.cleanup();
  return { jpg, view, items, cajas, vp };
}

/** Borra de /AcroForm los campos cuyo widget se ha quitado de las páginas (si no, su valor seguiría guardado). */
function podarCampos(d, L, quitadas) {
  const N = n => L.PDFName.of(n);
  const af = d.catalog.lookupMaybe(N("AcroForm"), L.PDFDict); if (!af) return;
  const poda = arr => {
    for (let k = arr.size() - 1; k >= 0; k--) {
      const ref = arr.get(k), o = arr.lookupMaybe(k, L.PDFDict);
      if (ref instanceof L.PDFRef && quitadas.has(ref.tag)) { arr.remove(k); continue; }
      const hijos = o && o.lookupMaybe(N("Kids"), L.PDFArray);
      if (hijos) { poda(hijos); if (!hijos.size()) arr.remove(k); }
    }
  };
  const campos = af.lookupMaybe(N("Fields"), L.PDFArray); if (campos) poda(campos);
}
/** Quita del archivo todo objeto al que ya no llega nada desde el catálogo: contenidos, imágenes y apariencias viejos NO se guardan. */
function barrer(d, L) {
  const ctx = d.context, vistos = new Set(), pila = [];
  const meter = o => { if (!o) return; if (o instanceof L.PDFRef) { if (!vistos.has(o.tag)) { vistos.add(o.tag); pila.push(ctx.lookup(o)); } } else pila.push(o); };
  const t0 = ctx.trailerInfo; [t0.Root, t0.Info, t0.Encrypt, t0.ID].forEach(meter);
  while (pila.length) {
    const o = pila.pop();
    if (o instanceof L.PDFDict) o.values().forEach(meter);
    else if (o instanceof L.PDFArray) o.asArray().forEach(meter);
    else if (o instanceof L.PDFStream) o.dict.values().forEach(meter);
  }
  ctx.enumerateIndirectObjects().forEach(([ref]) => { if (!vistos.has(ref.tag)) ctx.delete(ref); });
}

/** Devuelve true si se ha aplicado. sinPreguntar: ya se ha preguntado antes (al guardar o salir, organizar.js). */
async function aplicarCensura(sinPreguntar) {
  if (ocupadoCen || ocupadoOrg || !Visor.abierto() || !esPdf) return false;
  const todas = lista();
  if (!todas.length) { aviso(t("cenNada")); return false; }
  const npag = new Set(todas.map(c => c.pag)).size;
  if (sinPreguntar !== true) {   // (desde un botón llega el evento del clic: se pregunta)
    const r = await dialogo({ titulo: t("cenAplicarTitulo"), texto: t("cenAplicarTexto", npag),
      botones: [{ texto: t("cancelar"), valor: null }, { texto: t("cenAplicar"), valor: "ok", clase: "peligro" }] });
    if (r.boton !== "ok") return false;
  }
  if (window.vaciarAnotar) await window.vaciarAnotar();   // un trazo a medias se escribe antes
  const cajas = lista().slice();   // por si cambió algo mientras tanto
  const porPag = new Map();
  cajas.forEach(c => { if (!porPag.has(c.pag)) porPag.set(c.pag, []); porPag.get(c.pag).push(c); });
  ocupadoCen = true; ocupado(true);
  const prep = new Map();
  let d = null;
  try {
    d = await abrirParaConvertir();
    let k = 0;
    for (const [pag, cs] of porPag) { progreso(t("cvPagX", ++k, porPag.size)); prep.set(pag, await prepararPagina(d, pag, cs)); }
  } catch (e) { aviso(t("cvError")); return false; }
  finally { ocupadoCen = false; ocupado(false); if (d) d.destroy(); }

  const guardados = lista().splice(0);   // se vacían ANTES, para que editarDoc no avise de que «se han quitado»
  const ok = await editarDoc(async (dd, L) => {
    const N = n => L.PDFName.of(n), ctx = dd.context;
    const font = await dd.embedFont(L.StandardFonts.Helvetica);
    const buenas = new Map();
    const admite = ch => { if (!buenas.has(ch)) { let v = ch >= " "; try { if (v) font.widthOfTextAtSize(ch, 1); } catch (e) { v = false; } buenas.set(ch, v); } return buenas.get(ch); };
    const quitadas = new Set();
    for (const [pag, P] of prep) {
      const p = dd.getPage(pag);
      // 1. capa de texto invisible (modo 3 Tr) con lo que no toca ningún recuadro
      let texto = "";
      P.items.forEach(it => {
        const [a, b, c, dd2, e, f] = it.tr, sx = Math.hypot(a, b), n = it.str.length;
        let k = 0;
        while (k < n) {
          if (it.quitar[k] || !admite(it.str[k])) { k++; continue; }
          let j = k; while (j < n && !it.quitar[j] && admite(it.str[j])) j++;
          const trozo = it.str.slice(k, j), w1 = font.widthOfTextAtSize(trozo, 1) * sx;
          const wr = it.cs.slice(k, j).reduce((x, c) => x + c.cw, 0);
          const tz = w1 > 0 ? Math.min(500, Math.max(10, 100 * wr / w1)) : 100;
          const ox = it.cs[k].x, oy = it.cs[k].y;
          texto += `BT /F1 1 Tf 3 Tr ${f2(tz)} Tz ${f2(a)} ${f2(b)} ${f2(c)} ${f2(dd2)} ${f2(ox)} ${f2(oy)} Tm ${font.encodeText(trozo).toString()} Tj ET\n`;
          k = j;
        }
      });
      // 2. anotaciones que se cruzan con un recuadro: fuera (también enlaces y campos)
      const arr = p.node.lookupMaybe(N("Annots"), L.PDFArray);
      if (arr) {
        const cruza = dic => {
          const rc = dic.lookupMaybe(N("Rect"), L.PDFArray); if (!rc || rc.size() < 4) return false;
          const v = [0, 1, 2, 3].map(i => { const x = rc.lookupMaybe(i, L.PDFNumber); return x ? x.asNumber() : 0; });
          const p1 = P.vp.convertToViewportPoint(v[0], v[1]), p2 = P.vp.convertToViewportPoint(v[2], v[3]);
          const bx = [Math.min(p1[0], p2[0]), Math.min(p1[1], p2[1]), Math.max(p1[0], p2[0]), Math.max(p1[1], p2[1])];
          return P.cajas.some(c => solapa(bx, c, 0));
        };
        const quitarRefs = new Set();
        let cambio = true;
        while (cambio) {   // repetir: una ventanita (/Popup) o una respuesta (/IRT) cae con su anotación
          cambio = false;
          for (let k = 0; k < arr.size(); k++) {
            const ref = arr.get(k), dic = arr.lookupMaybe(k, L.PDFDict);
            if (!dic || !(ref instanceof L.PDFRef) || quitarRefs.has(ref.tag)) continue;
            const rel = [dic.get(N("Parent")), dic.get(N("IRT"))].some(x => x instanceof L.PDFRef && quitarRefs.has(x.tag));
            if (rel || cruza(dic)) { quitarRefs.add(ref.tag); cambio = true; const pop = dic.get(N("Popup")); if (pop instanceof L.PDFRef) quitarRefs.add(pop.tag); }
          }
        }
        for (let k = arr.size() - 1; k >= 0; k--) { const ref = arr.get(k); if (ref instanceof L.PDFRef && quitarRefs.has(ref.tag)) arr.remove(k); }
        quitarRefs.forEach(x => quitadas.add(x));
        // /Annots se queda aunque esté vacía: pdf-lib la necesita para añadir campos o anotaciones en el mismo documento
      }
      // 3. el MISMO objeto de página: contenido nuevo (la imagen en la caja visible + el texto) y recursos nuevos
      const img = await dd.embedJpg(P.jpg);
      const [x0, y0, x1, y1] = P.view;
      const cont = `q ${f2(x1 - x0)} 0 0 ${f2(y1 - y0)} ${f2(x0)} ${f2(y0)} cm /Im0 Do Q\n` + texto;
      p.node.set(N("Resources"), ctx.obj({ XObject: { Im0: img.ref }, Font: { F1: font.ref }, ExtGState: {} }));   // ExtGState y lista: pdf-lib los da por hechos
      p.node.set(N("Contents"), ctx.obj([ctx.register(ctx.flateStream(cont))]));
      ["Thumb", "Metadata", "PieceInfo"].forEach(x => p.node.delete(N(x)));   // la miniatura vieja enseñaría lo tapado
    }
    // las etiquetas de accesibilidad pueden guardar el texto tapado (/ActualText, /Alt): fuera las de todo el documento
    dd.catalog.delete(N("StructTreeRoot")); dd.catalog.delete(N("MarkInfo"));
    dd.getPages().forEach(pp => pp.node.delete(N("StructParents")));
    podarCampos(dd, L, quitadas);
    barrer(dd, L);
  }, { suave: true, entero: true, paginas: [...prep.keys()] });   // solo cambia el contenido de esas páginas: sin reabrir ni parpadeo
  if (ok) { refrescar(); aviso(t("cenHecho", prep.size)); }
  else { lista().push(...guardados); refrescar(); }
  return !!ok;
}
// organizar.js: recuadros sin aplicar al guardar o al dejar el documento (lo tapado seguiría en el PDF)
window.censurasPendientes = () => (Visor.abierto() && esPdf ? lista().length : 0);
window.aplicarCensuraYa = () => aplicarCensura(true);

// organizar.js la llama tras cualquier cambio del documento o deshacer/rehacer: los pendientes van por número de página
// y, si se mueven o borran páginas, caerían en otra. Más vale quitarlos y avisar.
window.olvidarCensura = () => {
  const l = lista();
  if (!l.length) return;
  l.length = 0; refrescar(); aviso(t("cenOlvidados"));
};

// enlaces.js: buscar direcciones escritas en el texto con el mismo recorrido de líneas y casillas de letra
window.TextoPaginas = { recorrerTexto, cajaDeRango };

})();
