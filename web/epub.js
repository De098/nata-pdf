// PDF a EPUB (0.6 parte 8). Convertir → «PDF a EPUB (libro electrónico)».
// Dos pasos: 1) se analiza el PDF (texto en orden de lectura, párrafos unidos también entre páginas, guiones de fin de
// línea y de página, cabeceras y números de página fuera, títulos por tamaño de letra o por los marcadores del PDF,
// notas a pie, posición de las imágenes) y se enseña la lista de capítulos para retocarla; 2) al crear, se pintan las
// imágenes y la portada, se escriben los XHTML, el índice (nav.xhtml y toc.ncx) y se empaqueta todo a mano en un zip.
// Usa de convertir.js: trozosDePagina, flujoLectura, abrirParaConvertir, pintarPagina, aBlob, progreso, soltar,
// crc32, pasarPorFlujo, botonVolverCv, campoCv; de proteger.js: interruptor; y de la app: t, eh, $, doc, nombreBase…
"use strict";

const EP_LADO_IMG = 1600;        // lado mayor de las imágenes que se meten en el libro
const EP_MAX_CAP = 150000;       // un capítulo con más letras que esto se parte en trozos
const EP_TROZO = 70000;          // tamaño de cada trozo
const EP = { fase: "form", opts: { imgs: true, portada: true, cabeceras: true }, meta: null, base: null, res: null, doc: null, idiomaAuto: true };

// ---------------------------------------------------------------- limpieza de texto
const EP_LIGADURAS = { "ﬀ": "ff", "ﬁ": "fi", "ﬂ": "fl", "ﬃ": "ffi", "ﬄ": "ffl", "ﬅ": "st", "ﬆ": "st" };
/** Ligaduras abiertas, espacios raros a espacio normal, ancho cero y caracteres de control fuera (no valen en XML). El guion blando se queda: lo trata la unión de líneas. */
function epLimpiar(s) {
  return String(s).replace(/[ﬀ-ﬆ]/g, c => EP_LIGADURAS[c])
    .replace(/[   -   　\t\r\n]/g, " ")
    .replace(/[​-‏⁠﻿‪-‮]/g, "")
    .replace(/[\u0000-\u001F\u007F-\u009F￾￿]/g, "")
    .replace(/ {2,}/g, " ");
}
const epEsc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Para escribir en XML: lo mismo, sin guiones blandos sueltos ni sustitutos huérfanos. */
const epXml = s => epEsc(String(s).replace(/­/g, "").replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "�"));
const epNorm = s => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "");
const epMuestra = (s, n) => { s = s.replace(/\s+/g, " ").trim(); if (s.length <= n) return s; const k = s.lastIndexOf(" ", n); return s.slice(0, k > n * 0.6 ? k : n) + "…"; };

// ---------------------------------------------------------------- idioma
const EP_PALABRAS = {
  es: "que los las del por con una para como más pero sus este también está son entre",
  en: "the and that with for was this are from which have not his but they were been",
  fr: "les des est une que pour dans pas qui sur avec plus sont cette nous mais",
  ca: "els les amb per una és del com més però seva això són també aquest",
  de: "der die und das mit sich des auf für ist nicht eine auch dem den von zu",
  it: "che per con una non sono come più della del anche questo gli nel alla",
  pt: "que não uma com para os mais como mas são foi também dos das pela está"
};
/** Idioma de un texto por palabras corrientes de cada uno; null si no está claro. */
function epDetectarIdioma(txt) {
  const palabras = String(txt).toLowerCase().match(/[\p{L}]+/gu) || [], cuenta = {};
  const conj = {}; for (const k in EP_PALABRAS) conj[k] = new Set(EP_PALABRAS[k].split(" "));
  for (const w of palabras.slice(0, 6000)) for (const k in conj) if (conj[k].has(w)) cuenta[k] = (cuenta[k] || 0) + 1;
  const o = Object.entries(cuenta).sort((a, b) => b[1] - a[1]);
  if (!o.length || o[0][1] < 15) return null;
  return !o[1] || o[0][1] >= 1.35 * o[1][1] ? o[0][0] : null;
}
const epCodigoIdioma = c => { const m = /^([a-z]{2,3})(?:[-_][A-Za-z0-9]+)*$/i.exec(String(c || "").trim()); return m ? c.trim().replace(/_/g, "-") : null; };

// ---------------------------------------------------------------- páginas: texto, estilos de letra, imágenes
const epMul = (A, B) => [A[0] * B[0] + A[1] * B[2], A[0] * B[1] + A[1] * B[3], A[2] * B[0] + A[3] * B[2], A[2] * B[1] + A[3] * B[3],
  A[4] * B[0] + A[5] * B[2] + B[4], A[4] * B[1] + A[5] * B[3] + B[5]];

/** Negrita y cursiva de una fuente de pdf.js (ya cargada tras getOperatorList). Se guarda por nombre interno en «cache». */
function epEstiloFuente(p, nombre, cache) {
  if (cache.has(nombre)) return cache.get(nombre);
  let e = { b: false, i: false };
  try {
    if (p.commonObjs.has(nombre)) {
      const f = p.commonObjs.get(nombre), n = String(f.name || "") + " " + String(f.fallbackName || "");
      e = { b: !!(f.bold || f.black) || /bold|black|heavy|demi|negrita|fett/i.test(n), i: !!f.italic || /italic|oblique|kursiv|\bital\b|cursiva/i.test(n) };
    }
  } catch (err) { /* sin datos de la fuente: letra normal */ }
  cache.set(nombre, e);
  return e;
}

/** Imágenes que pinta la página (también dentro de formularios) con su recuadro en coordenadas de pantalla. */
function epImagenesDePagina(ol, O, vt) {
  const pila = [], res = [], tipos = [O.paintImageXObject, O.paintJpegXObject, O.paintInlineImageXObject].filter(x => x != null);
  let m = [1, 0, 0, 1, 0, 0];
  for (let k = 0; k < ol.fnArray.length; k++) {
    const fn = ol.fnArray[k], a = ol.argsArray[k];
    if (fn === O.save) pila.push(m);
    else if (fn === O.restore) { if (pila.length) m = pila.pop(); }
    else if (fn === O.transform) m = epMul(a, m);
    else if (fn === O.paintFormXObjectBegin) { pila.push(m); if (a && a[0]) m = epMul(a[0], m); }
    else if (fn === O.paintFormXObjectEnd) { if (pila.length) m = pila.pop(); }
    else if (tipos.includes(fn)) {
      const w = fn === O.paintInlineImageXObject ? a[0] && a[0].width : a[1], h = fn === O.paintInlineImageXObject ? a[0] && a[0].height : a[2];
      const M = epMul(m, vt), xs = [], ys = [];
      for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { xs.push(M[0] * u + M[2] * v + M[4]); ys.push(M[1] * u + M[3] * v + M[5]); }
      res.push({ x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), w: w || 0, h: h || 0 });
    }
  }
  return res;
}

/** Una línea de flujoLectura → línea con estilos {t, runs:[{s,b,i}], tam, neg, cur, x0, x1, y, h, brk}; null si queda vacía. */
function epLinea(l, p, cache) {
  let runs = [];
  for (const r of l.r || [{ s: l.t, f: null, h: l.h }]) {
    const s = epLimpiar(r.s); if (!s) continue;
    const e = r.f ? epEstiloFuente(p, r.f, cache) : { b: false, i: false };
    runs.push({ s, b: e.b, i: e.i, h: r.h || l.h });
  }
  for (let k = 1; k < runs.length; k++) if (runs[k - 1].s.endsWith(" ") && runs[k].s.startsWith(" ")) runs[k].s = runs[k].s.slice(1);
  if (runs.length) runs[0].s = runs[0].s.replace(/^ +/, "");
  runs = runs.filter(r => r.s);
  if (runs.length) runs[runs.length - 1].s = runs[runs.length - 1].s.replace(/ +$/, "");
  runs = runs.filter(r => r.s);
  const t = runs.map(r => r.s).join("");
  if (!t.trim()) return null;
  let n = 0, nb = 0, ni = 0; const tams = new Map();
  for (const r of runs) {
    const c = r.s.replace(/ /g, "").length; if (!c) continue;
    n += c; if (r.b) nb += c; if (r.i) ni += c;
    const k = Math.round(r.h * 2) / 2; tams.set(k, (tams.get(k) || 0) + c);
  }
  const tam = [...tams.entries()].sort((a, b) => b[1] - a[1])[0];
  return { t, runs, tam: tam ? tam[0] : Math.round(l.h * 2) / 2, neg: n ? nb / n : 0, cur: n ? ni / n : 0, x0: l.x0 ?? 0, x1: l.x1 ?? 0, y: l.y, h: l.h, brk: !!l.brk };
}

/** Dónde acaban la cabecera y empieza el pie: solo cuenta como franja lo que, dentro del 12 % de arriba o de abajo, está
 *  separado del texto por un hueco claro (más de 1,8 líneas). Con márgenes estrechos, la primera línea del cuerpo no se
 *  confunde con la cabecera (y no se juntan las primeras líneas de dos columnas). */
function epFranjas(trozos, H) {
  const ys = [...new Set(trozos.map(z => z.y))].sort((a, b) => a - b), alto = new Map();
  for (const z of trozos) alto.set(z.y, Math.max(alto.get(z.y) || 0, z.h));
  let arriba = -Infinity, abajo = Infinity;
  for (let k = 0; k + 1 < ys.length && ys[k] < 0.12 * H; k++)
    if (ys[k + 1] - ys[k] > 1.8 * Math.max(alto.get(ys[k]), alto.get(ys[k + 1]))) arriba = ys[k];
  for (let k = ys.length - 1; k > 0 && ys[k] > 0.88 * H; k--)
    if (ys[k] - ys[k - 1] > 1.8 * Math.max(alto.get(ys[k]), alto.get(ys[k - 1]))) abajo = ys[k];
  return { arriba, abajo };
}

/** Lee la página i: líneas en orden de lectura, imágenes y cuánto dibuja. */
async function epLeerPagina(d, i, O, cache, conImgs) {
  const p = await d.getPage(i);
  const vp = p.getViewport({ scale: 1 });
  const tc = await p.getTextContent();
  let ol = null;
  try { ol = await p.getOperatorList(); } catch (e) { ol = null; }   // sin esto no se saben las fuentes ni las imágenes
  // las franjas alta y baja (cabeceras, pies, números) se ordenan aparte: si no, tapan la calle entre columnas
  const trozos = trozosDePagina(tc.items, vp.transform), H = vp.height, { arriba, abajo } = epFranjas(trozos, H);
  const lineas = [...flujoLectura(trozos.filter(z => z.y <= arriba)), ...flujoLectura(trozos.filter(z => z.y > arriba && z.y < abajo)), ...flujoLectura(trozos.filter(z => z.y >= abajo))]
    .map(l => epLinea(l, p, cache)).filter(Boolean);
  let imgs = [], nImgs = 0;
  if (ol) {
    const todas = epImagenesDePagina(ol, O, vp.transform);
    nImgs = todas.length;
    if (conImgs) imgs = todas.filter(m => {
      const a = Math.max(0, m.x0), b = Math.min(vp.width, m.x1), c = Math.max(0, m.y0), e = Math.min(vp.height, m.y1);
      m.x0 = a; m.x1 = b; m.y0 = c; m.y1 = e;
      const w = b - a, h = e - c;
      return w >= 12 && h >= 12 && Math.max(w, h) >= 40 && (m.w * m.h === 0 || Math.max(m.w, m.h) >= 32);
    });
  }
  const letras = lineas.reduce((s, l) => s + l.t.replace(/\s/g, "").length, 0);
  p.cleanup();
  return { i, W: vp.width, H: vp.height, vt: vp.transform, lineas, imgs, nImgs, ops: ol ? ol.fnArray.length : 0, letras };
}

// ---------------------------------------------------------------- cabeceras, pies y números de página
const EP_RE_NUM = /^[-–—·•\s]*(?:(?:p[áa]g(?:ina|\.)?|page|pp?\.|seite|s\.)\s*)?(?:\d{1,4}|(?=[ivxlcdm])m{0,3}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3}))(?:\s*(?:de|of|von|sur|di|\/|-)\s*\d{1,4})?[-–—·•\s]*$/i;
/** Quita de las páginas las líneas de la franja alta y baja que se repiten (con los dígitos normalizados) o que son solo
 *  un número de página. Con pocas páginas solo se quita lo que se repite en bastantes. Devuelve cuántas líneas quitó. */
function epQuitarCabeceras(pags) {
  const n = pags.length, sig = s => s.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
  const enBanda = (l, pg) => l.y < 0.10 * pg.H || l.y > 0.90 * pg.H;
  const cuenta = new Map(); let paginasConNum = 0;
  for (const pg of pags) {
    const vistos = new Set(); let num = false;
    for (const l of pg.lineas) {
      if (!enBanda(l, pg) || l.t.length > 90) continue;
      const s = sig(l.t);
      if (!vistos.has(s)) { vistos.add(s); cuenta.set(s, (cuenta.get(s) || 0) + 1); }
      if (EP_RE_NUM.test(l.t)) num = true;
    }
    if (num) paginasConNum++;
  }
  const umbral = n >= 4 ? Math.max(3, Math.min(Math.ceil(0.25 * n), 8)) : Infinity;
  const quitarNum = paginasConNum >= Math.min(n, Math.max(2, Math.ceil(0.3 * n)));
  let quitadas = 0;
  for (const pg of pags) {
    pg.lineas = pg.lineas.filter(l => {
      if (!enBanda(l, pg) || l.t.length > 90) return true;
      const fuera = (quitarNum && EP_RE_NUM.test(l.t)) || (cuenta.get(sig(l.t)) || 0) >= umbral;
      if (fuera) quitadas++;
      return !fuera;
    });
    pg.letras = pg.lineas.reduce((s, l) => s + l.t.replace(/\s/g, "").length, 0);
  }
  return quitadas;
}

/** Imágenes de la franja alta o baja que salen en el mismo sitio y con el mismo tamaño en muchas páginas (logos de cabecera). */
function epQuitarLogos(pags) {
  const n = pags.length; if (n < 4) return;
  const clave = (m, pg) => [Math.round(m.x0 / 6), Math.round(m.y0 / 6), Math.round((m.x1 - m.x0) / 6), Math.round((m.y1 - m.y0) / 6), m.w, m.h].join(",");
  const banda = (m, pg) => m.y1 < 0.14 * pg.H || m.y0 > 0.86 * pg.H, cuenta = new Map();
  for (const pg of pags) for (const k of new Set(pg.imgs.filter(m => banda(m, pg)).map(m => clave(m, pg)))) cuenta.set(k, (cuenta.get(k) || 0) + 1);
  const umbral = Math.max(3, Math.min(Math.ceil(0.25 * n), 8));
  for (const pg of pags) pg.imgs = pg.imgs.filter(m => !(banda(m, pg) && (cuenta.get(clave(m, pg)) || 0) >= umbral));
}

// ---------------------------------------------------------------- títulos y bloques
/** Izquierda y derecha de la columna de una línea: las líneas largas que se solapan con ella en horizontal. */
function epColumna(pg, l) {
  if (l.col) return l.col;
  const ancho = l.x1 - l.x0;
  let izq = l.x0, der = l.x1;
  for (const o of pg.lineas) {
    if (o.t.length < 25) continue;
    const sol = Math.min(l.x1, o.x1) - Math.max(l.x0, o.x0);
    if (sol >= 0.5 * Math.min(ancho, o.x1 - o.x0)) { izq = Math.min(izq, o.x0); der = Math.max(der, o.x1); }
  }
  return l.col = { izq, der, w: Math.max(1, der - izq) };
}

const EP_FIN = /[.!?…»"”')\]:]$/;
let EP_COMPUESTOS = new Set();   // palabras con guion que salen enteras en mitad de una línea (se rellena al analizar)
function epBuscarCompuestos(pags) {
  const s = new Set();
  for (const pg of pags) for (const l of pg.lineas) for (const m of l.t.matchAll(/\p{L}+-\p{L}+(?=[^-\p{L}]|$)/gu)) s.add(m[0].toLowerCase());
  return s;
}
/** Une un trozo de línea al párrafo: guion de fin de línea fuera si lo que sigue es minúscula (palabra cortada), se respeta
 *  si sigue mayúscula o número («franco-alemán»); guion blando fuera; si no, un espacio. */
function epAnadir(par, runs) {
  const nuevos = runs.map(r => ({ s: r.s, b: r.b, i: r.i }));
  const ult = par.runs[par.runs.length - 1];
  if (!ult) { par.runs.push(...nuevos); return; }
  const pri = nuevos[0].s;
  if (/­$/.test(ult.s)) ult.s = ult.s.slice(0, -1);
  else if (/\p{L}-$/u.test(ult.s) && /^\p{Ll}/u.test(pri)) {
    // compuesto que el propio libro escribe con guion en mitad de línea («ciudad-estado»): el guion se queda
    const a = /(\p{L}+)-$/u.exec(ult.s), b = /^\p{L}+/u.exec(pri), comp = a && b && (a[1] + "-" + b[0]).toLowerCase();
    if (!/(?:^|[\s(«"“])(?:ex|vice|self|non)-$/i.test(ult.s) && !(comp && EP_COMPUESTOS.has(comp))) ult.s = ult.s.slice(0, -1);
  }
  else if (/\p{L}-$/u.test(ult.s) && /^[\p{Lu}\d]/u.test(pri)) { /* guion de verdad: se pega sin espacio */ }
  else if (!/ $/.test(ult.s)) ult.s += " ";
  par.runs.push(...nuevos);
}
const epTextoRuns = runs => runs.map(r => r.s).join("");
const EP_MARCA = /^(?:[—–•·▪◦*]|-\s|\d{1,3}[.)]\s|[a-z][.)]\s)/;

/** ¿La línea l empieza un párrafo nuevo respecto a la anterior de la página? */
function epParrafoNuevo(pg, prev, l) {
  if (l.brk) return true;
  const dy = l.y - prev.y;
  if (dy <= 0 || dy > 1.55 * Math.max(prev.h, l.h)) return true;
  const c = epColumna(pg, l), terminal = EP_FIN.test(prev.t);
  if (terminal && EP_MARCA.test(l.t)) return true;
  if (l.x0 - prev.x0 > 0.9 * l.h && prev.x1 >= c.der - 0.2 * c.w) return true;   // sangría tras una línea llena
  if (terminal && prev.x1 < c.der - 0.3 * c.w) return true;                         // última línea corta de un párrafo
  return false;
}
/** Primera línea de una página: ¿sigue el párrafo abierto de la anterior? */
function epContinuaPagina(pg, par, l) {
  const c = epColumna(pg, l), sangria = l.x0 - c.izq > 0.9 * l.h;
  const txt = epTextoRuns(par.runs).trim();
  if (EP_MARCA.test(l.t) && EP_FIN.test(txt)) return false;
  if (!EP_FIN.test(txt)) return !(sangria && /^\p{Lu}/u.test(l.t));
  return /^\p{Ll}/u.test(l.t) && !sangria;
}

/** Niveles de título por tamaño de letra: tamaño → nivel (1, 2, 3…), agrupando los parecidos. */
function epNivelesTam(tams) {
  const o = [...new Set(tams)].sort((a, b) => b - a), mapa = new Map();
  let nivel = 0, ant = null;
  for (const s of o) { if (ant == null || ant / s >= 1.07) nivel++; mapa.set(s, nivel); ant = s; }
  return mapa;
}

/** Páginas de líneas → lista de bloques [{tipo: "h"|"p"|"nota"|"img", …}] con su página (pag) y su y.
 *  También devuelve el tamaño del cuerpo y el idioma por el texto. */
function epConstruirBloques(pags, opts) {
  // tamaño del cuerpo (por letras) y cuánto del texto va en negrita
  const hist = new Map(); let total = 0, neg = 0, cur = 0;
  for (const pg of pags) for (const l of pg.lineas) {
    const c = l.t.replace(/\s/g, "").length; total += c; neg += l.neg * c; cur += l.cur * c;
    hist.set(l.tam, (hist.get(l.tam) || 0) + c);
  }
  const cuerpo = [...hist.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 10;
  const hayNeg = total > 0 && neg / total < 0.25;
  const ignB = total > 0 && neg / total > 0.5, ignI = total > 0 && cur / total > 0.5;
  // candidatas a título
  const candTam = [];
  for (const pg of pags) for (const l of pg.lineas) {
    const letras = l.t.replace(/[^\p{L}\d]/gu, "").length;
    l.cand = null;
    if (letras < 2 || l.t.length > 140 || !/[\p{L}\d]/u.test(l.t)) continue;
    if (l.tam >= cuerpo * 1.18 && l.tam >= cuerpo + 1.5) { l.cand = "tam"; candTam.push(l.tam); }
    else if (hayNeg && l.neg >= 0.9 && l.tam >= cuerpo * 0.95 && l.t.length <= 70 && /\p{L}/u.test(l.t) && !/[.,;:]$/.test(l.t) && (l.x1 - l.x0) < 0.8 * epColumna(pg, l).w) l.cand = "neg";
  }
  const nivTam = epNivelesTam(candTam), nTam = Math.max(0, ...nivTam.values());
  const bloques = [];
  let abierto = null, pendNotas = [];
  const empujar = b => { if (pendNotas.length) { bloques.push(...pendNotas); pendNotas = []; } bloques.push(b); };
  for (const pg of pags) {
    const ls = pg.lineas;
    // página sin casi texto y con dibujos: se mete entera como imagen
    const sinTitulo = !ls.some(l => l.cand === "tam");
    if (opts.imgs && pg.letras < 8 && sinTitulo && pg.ops > 20 && (pg.nImgs || pg.ops > 150)) {
      empujar({ tipo: "img", completa: true, pag: pg.i - 1, y: 0 }); abierto = null; continue;
    }
    // cola de letra pequeña (notas a pie)
    let finCuerpo = ls.length;
    while (finCuerpo > 0 && ls[finCuerpo - 1].tam <= 0.85 * cuerpo && ls[finCuerpo - 1].y > 0.5 * pg.H && !ls[finCuerpo - 1].cand) finCuerpo--;
    // imágenes: se descartan las que cubren casi toda la página con texto encima (fondos)
    const imgs = pg.imgs.filter(m => !(ls.length && (m.x1 - m.x0) * (m.y1 - m.y0) > 0.85 * pg.W * pg.H)).sort((a, b) => a.y0 - b.y0);
    let j = 0, prev = null;
    const metoImg = m => { empujar({ tipo: "img", pag: pg.i - 1, y: m.y0, caja: m, nativo: Math.max(m.w, m.h) }); abierto = null; prev = null; };
    for (let k = 0; k < finCuerpo; k++) {
      const l = ls[k];
      while (j < imgs.length && (imgs[j].y0 + imgs[j].y1) / 2 <= l.y) metoImg(imgs[j++]);
      if (l.cand) {
        const lvl = l.cand === "tam" ? nivTam.get(l.tam) : nTam + 1;
        const ult = bloques[bloques.length - 1];
        if (ult && ult.tipo === "h" && ult.lvl === lvl && ult.pag === pg.i - 1 && prev && prev.cand && l.y - prev.y > 0 && l.y - prev.y <= 1.8 * Math.max(prev.h, l.h) && !pendNotas.length) ult.txt += " " + l.t;
        else empujar({ tipo: "h", lvl, txt: l.t, pag: pg.i - 1, y: l.y });
        abierto = null; prev = l; continue;
      }
      let par;
      if (!prev) par = abierto && epContinuaPagina(pg, abierto, l) ? abierto : null;
      else par = abierto && !epParrafoNuevo(pg, prev, l) ? abierto : null;
      if (par) epAnadir(par, l.runs);
      else { par = { tipo: "p", runs: [], pag: pg.i - 1, y: l.y }; epAnadir(par, l.runs); empujar(par); }
      abierto = par; prev = l;
    }
    while (j < imgs.length) metoImg(imgs[j++]);
    // notas de la página: bloque aparte, se sueltan cuando acabe el párrafo que pueda seguir en la página siguiente
    let nota = null;
    for (let k = finCuerpo; k < ls.length; k++) {
      const l = ls[k];
      if (nota && !epParrafoNuevo(pg, ls[k - 1], l)) epAnadir(nota, l.runs);
      else { nota = { tipo: "nota", runs: [], pag: pg.i - 1, y: l.y }; epAnadir(nota, l.runs); pendNotas.push(nota); }
    }
  }
  bloques.push(...pendNotas);
  for (const b of bloques) {
    if (b.tipo === "h") b.txt = epLimpiar(b.txt).replace(/­/g, "").trim();
    else if (b.runs) b.runs = epFundirRuns(b.runs, ignB, ignI);
  }
  return { bloques: bloques.filter(b => b.tipo === "h" || b.tipo === "img" || epTextoRuns(b.runs).trim()), cuerpo, nTam, ignB, ignI };
}

/** Une los trozos contiguos con el mismo estilo; sin negrita/cursiva si todo el libro las lleva; sin guiones blandos ni dobles espacios. */
function epFundirRuns(runs, ignB, ignI) {
  const out = [];
  for (const r of runs) {
    const s = r.s.replace(/­/g, ""); if (!s) continue;
    const b = r.b && !ignB, i = r.i && !ignI, u = out[out.length - 1];
    if (u && u.b === b && u.i === i) u.s += s; else out.push({ s, b, i });
  }
  for (let k = 0; k < out.length; k++) {
    out[k].s = out[k].s.replace(/ {2,}/g, " ");
    if (k && out[k - 1].s.endsWith(" ")) out[k].s = out[k].s.replace(/^ /, "");
  }
  if (out.length) { out[0].s = out[0].s.replace(/^ +/, ""); out[out.length - 1].s = out[out.length - 1].s.replace(/ +$/, ""); }
  return out.filter(r => r.s);
}

// ---------------------------------------------------------------- capítulos
const epLetrasBloque = b => b.tipo === "img" ? 300 : b.tipo === "h" ? b.txt.length : epTextoRuns(b.runs).length;
const epLetrasCap = c => c.bloques.reduce((s, b) => s + epLetrasBloque(b), 0);

/** Capítulos por títulos de tamaño: el nivel de capítulo es el más alto que sale al menos 2 veces (o el único). */
function epCapitulosAuto(bloques, titulo) {
  const cuenta = {};
  for (const b of bloques) if (b.tipo === "h") cuenta[b.lvl] = (cuenta[b.lvl] || 0) + 1;
  const niveles = Object.keys(cuenta).map(Number).sort((a, b) => a - b);
  if (!niveles.length) return [{ titulo: null, nivel: 1, bloques: bloques.slice() }];
  const capLvl = niveles.find(n => cuenta[n] >= 2) ?? niveles[0];
  const caps = []; let cur = null;
  for (const b of bloques) {
    if (b.tipo === "h" && b.lvl <= capLvl) { cur = { titulo: b.txt, nivel: 1, bloques: [b] }; b.esTitulo = true; b.niv = 1; caps.push(cur); continue; }
    if (b.tipo === "h") b.niv = b.lvl === capLvl + 1 ? 2 : 3;
    if (!cur) { cur = { titulo: null, nivel: 1, bloques: [] }; caps.push(cur); }
    cur.bloques.push(b);
  }
  return caps;
}

/** Marcadores del PDF (hasta 2 niveles) → [{titulo, nivel, pag, y}] ordenados; [] si no hay o no valen. */
async function epMarcadores(d, pags) {
  let out;
  try { out = await d.getOutline(); } catch (e) { return []; }
  if (!out || !out.length) return [];
  const res = [];
  const recorrer = async (items, niv) => {
    for (const it of items) {
      let usado = false;
      if (niv <= 2) {
        try {
          let dest = it.dest; if (typeof dest === "string") dest = await d.getDestination(dest);
          if (Array.isArray(dest) && dest.length) {
            const r = dest[0], pi = r && typeof r === "object" ? await d.getPageIndex(r) : Number.isInteger(r) ? r : -1;
            const tit = epLimpiar(it.title || "").replace(/­/g, "").trim();
            if (pi >= 0 && pi < pags.length && tit) {
              let y = null; const modo = dest[1] && dest[1].name;
              const top = modo === "XYZ" ? dest[3] : modo === "FitH" || modo === "FitBH" ? dest[2] : modo === "FitR" ? dest[5] : null;
              if (typeof top === "number") { const vt = pags[pi].vt; y = vt[1] * (modo === "XYZ" ? dest[2] || 0 : 0) + vt[3] * top + vt[5]; }
              res.push({ titulo: tit, nivel: niv, pag: pi, y }); usado = true;
            }
          }
        } catch (e) { /* esta entrada no vale */ }
      }
      if (it.items && it.items.length) await recorrer(it.items, usado ? niv + 1 : niv);
    }
  };
  await recorrer(out, 1);
  return res.map((m, k) => ({ m, k })).sort((a, b) => a.m.pag - b.m.pag || (a.m.y ?? -1) - (b.m.y ?? -1) || a.k - b.k).map(x => x.m);
}

/** Capítulos según los marcadores: cada entrada empieza en su título (si el texto lo tiene) o en su posición. */
function epCapitulosMarcadores(marc, bloques) {
  const starts = []; let tope = 0;
  for (const m of marc) {
    let idx = bloques.findIndex(b => b.pag > m.pag || (b.pag === m.pag && (m.y == null || b.y >= m.y - 1)));
    if (idx < 0) idx = bloques.length;
    const nm = epNorm(m.titulo); let encaja = -1;
    if (nm) for (let k = 0; k < bloques.length; k++) {
      const b = bloques[k]; if (b.pag < m.pag) continue; if (b.pag > m.pag) break;
      if (b.tipo !== "h") continue;
      const nb = epNorm(b.txt); if (nb && (nb === nm || nb.includes(nm) || nm.includes(nb))) { encaja = k; break; }
    }
    if (encaja >= 0) idx = encaja;
    idx = Math.max(idx, tope); tope = idx;
    starts.push({ idx, m, encaja: encaja >= 0 && encaja === idx });
  }
  const caps = [];
  if (starts[0].idx > 0) caps.push({ titulo: null, nivel: 1, bloques: bloques.slice(0, starts[0].idx) });
  starts.forEach((s, k) => {
    const fin = k + 1 < starts.length ? starts[k + 1].idx : bloques.length, bl = bloques.slice(s.idx, fin);
    if (s.encaja && bl.length && bl[0].tipo === "h") { bl[0].esTitulo = true; bl[0].niv = s.m.nivel; bl[0].txt = s.m.titulo; }
    else bl.unshift({ tipo: "h", lvl: 1, niv: s.m.nivel, txt: s.m.titulo, esTitulo: true, pag: s.m.pag, y: s.m.y ?? 0 });
    caps.push({ titulo: s.m.titulo, nivel: s.m.nivel, bloques: bl });
  });
  for (const b of bloques) if (b.tipo === "h" && !b.esTitulo) b.niv = Math.min(3, b.lvl + 1);
  return caps;
}

/** Junta los capítulos con muy poco contenido con el siguiente (el último, con el anterior). */
function epFundirPequenos(caps, minimo) {
  let k = 0;
  while (k < caps.length) {
    const c = caps[k];
    if (caps.length > 1 && epLetrasCap(c) < minimo) {
      demotados(c.bloques);   // su título pasa a ser un subtítulo dentro del otro capítulo
      if (k + 1 < caps.length) { caps[k + 1].bloques = c.bloques.concat(caps[k + 1].bloques); caps.splice(k, 1); continue; }
      caps[k - 1].bloques.push(...c.bloques); caps.splice(k, 1); continue;
    }
    k++;
  }
}
function demotados(bl) { for (const b of bl) if (b.tipo === "h") { b.esTitulo = false; b.niv = 2; b.demo = true; } return bl; }

/** Capítulos muy largos (o un libro sin títulos) se parten en trozos por párrafos. */
function epPartirLargos(caps) {
  const out = [];
  for (const c of caps) {
    const n = epLetrasCap(c);
    if (n <= EP_MAX_CAP) { out.push(c); continue; }
    const trozos = [[]]; let acum = 0;
    for (const b of c.bloques) {
      if (acum >= EP_TROZO && b.tipo !== "nota" && b.tipo !== "img") { trozos.push([]); acum = 0; }
      trozos[trozos.length - 1].push(b); acum += epLetrasBloque(b);
    }
    if (trozos.length > 1 && epLetrasCap({ bloques: trozos[trozos.length - 1] }) < EP_TROZO / 4) { const u = trozos.pop(); trozos[trozos.length - 1].push(...u); }
    trozos.forEach((bl, k) => out.push({ titulo: c.titulo == null ? t("epParte", k + 1) : k ? c.titulo + " (" + (k + 1) + ")" : c.titulo, nivel: c.nivel, bloques: bl, sinEncabezado: c.titulo == null }));
  }
  return out;
}

// ---------------------------------------------------------------- análisis completo
const epTick = () => new Promise(r => setTimeout(r, 0));
/** Analiza el documento abierto en pdf.js «d». Devuelve {caps, paginas, palabras, idioma, quitadas, escaneado}. */
async function epAnalizar(d, opts) {
  const m = await cargarPdfjsCv(), n = d.numPages, cache = new Map(), pags = [];
  let letras = 0;
  for (let i = 1; i <= n; i++) {
    progreso(t("cvPagX", i, n));
    const pg = await epLeerPagina(d, i, m.OPS, cache, opts.imgs);
    letras += pg.letras; pags.push(pg);
    if (i % 4 === 0) await epTick();
  }
  if (letras < Math.max(20, 5 * n)) return { escaneado: true };
  const quitadas = opts.cabeceras ? epQuitarCabeceras(pags) : 0;
  if (opts.cabeceras && opts.imgs) epQuitarLogos(pags);
  progreso(t("epEstructura"));
  await epTick();
  EP_COMPUESTOS = epBuscarCompuestos(pags);
  const { bloques } = epConstruirBloques(pags, opts);
  let marc = [];
  try { marc = await epMarcadores(d, pags); } catch (e) { marc = []; }
  const conMarcadores = marc.length >= 2;
  let caps = conMarcadores ? epCapitulosMarcadores(marc, bloques) : epCapitulosAuto(bloques);
  const total = bloques.reduce((s, b) => s + epLetrasBloque(b), 0);
  if (!conMarcadores) epFundirPequenos(caps, Math.max(400, total / 60));
  if (conMarcadores && caps[0] && caps[0].titulo == null && epLetrasCap(caps[0]) < 400 && caps.length > 1) { caps[1].bloques = demotados(caps[0].bloques).concat(caps[1].bloques); caps.shift(); }
  caps = epPartirLargos(caps);
  let palabras = 0, muestra = "";
  caps.forEach(c => {
    const ps = c.bloques.filter(b => b.pag != null);
    c.pagI = ps.length ? ps[0].pag + 1 : 1; c.pagF = ps.length ? ps[ps.length - 1].pag + 1 : c.pagI;
    const txt = c.bloques.filter(b => b.tipo === "p").map(b => epTextoRuns(b.runs)).join(" ");
    c.palabras = (txt.match(/\S+/g) || []).length; palabras += c.palabras;
    c.muestra = epMuestra(txt, 110); c.n = 0;
    if (muestra.length < 8000) muestra += " " + txt.slice(0, 3000);
  });
  return { caps, paginas: n, palabras, quitadas, conMarcadores, idioma: epDetectarIdioma(muestra), opts: { ...opts } };
}

// ---------------------------------------------------------------- imágenes y portada
/** ¿Muchos colores (foto) o pocos (dibujo, texto)? */
function epEsFoto(cv) {
  const s = document.createElement("canvas"); s.width = s.height = 48;
  const x = s.getContext("2d", { willReadFrequently: true }); x.drawImage(cv, 0, 0, 48, 48);
  const a = x.getImageData(0, 0, 48, 48).data, cols = new Set();
  for (let k = 0; k < a.length; k += 4) cols.add((a[k] >> 4) << 8 | (a[k + 1] >> 4) << 4 | (a[k + 2] >> 4));
  soltar(s);
  return cols.size > 90;
}
/** Huella pequeña de un lienzo (8×8 en gris) para reconocer la misma imagen repetida. */
function epHuella(cv) {
  const s = document.createElement("canvas"); s.width = s.height = 8;
  const x = s.getContext("2d", { willReadFrequently: true }); x.drawImage(cv, 0, 0, 8, 8);
  const a = x.getImageData(0, 0, 8, 8).data; let h = "";
  for (let k = 0; k < a.length; k += 4) h += String.fromCharCode(65 + ((a[k] * 3 + a[k + 1] * 6 + a[k + 2]) / 10 >> 5));
  soltar(s);
  return h;
}
/** Lienzo → {datos, ext, mime} (JPG si parece foto, PNG si no). */
async function epCodificar(cv, calidad) {
  const foto = epEsFoto(cv), blob = await aBlob(cv, foto ? "image/jpeg" : "image/png", foto ? calidad : undefined);
  if (!blob) throw new Error("blob");
  return { datos: await aBytesBlob(blob), ext: foto ? "jpg" : "png", mime: foto ? "image/jpeg" : "image/png" };
}
/** Recorta de la página p (pdf.js) el recuadro de una imagen, a su tamaño real y como mucho EP_LADO_IMG. */
async function epRecortar(p, b) {
  const c = b.caja, bw = c.x1 - c.x0, bh = c.y1 - c.y0;
  let esc = Math.min(3, Math.max(1, (b.nativo || 0) / Math.max(bw, bh)));
  const lado = Math.max(bw, bh) * esc; if (lado > EP_LADO_IMG) esc *= EP_LADO_IMG / lado;
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.ceil(bw * esc)); cv.height = Math.max(1, Math.ceil(bh * esc));
  const vp = p.getViewport({ scale: esc, offsetX: -c.x0 * esc, offsetY: -c.y0 * esc });
  await p.render({ canvasContext: cv.getContext("2d", { alpha: false }), viewport: vp, background: "#fff" }).promise;
  return cv;
}
/** Página entera como lienzo con el lado mayor ≤ EP_LADO_IMG (pintarPagina de convertir.js). */
async function epPaginaEntera(d, i, maxLado) {
  const p = await d.getPage(i + 1), v = p.getViewport({ scale: 1 }); p.cleanup();
  const ppp = Math.min(150, maxLado / (Math.max(v.width, v.height) / 72));
  return (await pintarPagina(d, i, ppp)).cv;
}

/** Pinta las imágenes de los bloques (y la portada). Quita de los capítulos las que no salgan o estén repetidas
 *  en muchas páginas (logos). Devuelve {imagenes: [{nombre, datos, mime}], portada}. */
async function epPrepararImagenes(d, res, conPortada) {
  const imagenes = []; let portada = null;
  const bloquesImg = [];
  for (const c of res.caps) for (const b of c.bloques) if (b.tipo === "img") bloquesImg.push({ c, b });
  const porPag = new Map();
  for (const x of bloquesImg) { if (!porPag.has(x.b.pag)) porPag.set(x.b.pag, []); porPag.get(x.b.pag).push(x); }
  // imágenes en el mismo sitio y tamaño en muchas páginas: se comprueba con 3 y, si son iguales, se tiran todas (logos)
  const clave = b => b.completa ? "p" : [Math.round(b.caja.x0 / 6), Math.round(b.caja.y0 / 6), Math.round((b.caja.x1 - b.caja.x0) / 6), Math.round((b.caja.y1 - b.caja.y0) / 6)].join(",");
  const grupos = new Map();
  for (const x of bloquesImg) if (!x.b.completa) { const k = clave(x.b); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(x); }
  const umbral = Math.max(3, Math.min(Math.ceil(0.3 * res.paginas), 8)), repetidas = new Set(), pruebas = new Map();
  for (const [k, l] of grupos) if (l.length >= umbral && res.paginas >= 4) pruebas.set(k, { muestras: l.slice(0, 3), huellas: [] });
  const fuera = new Set();
  let hechas = 0;
  for (const [pag, lista] of [...porPag.entries()].sort((a, b) => a[0] - b[0])) {
    progreso(t("epImgX", ++hechas, porPag.size));
    if (hechas % 3 === 0) await epTick();
    for (const x of lista) {
      const b = x.b;
      try {
        let cv, p = null;
        if (b.completa) cv = await epPaginaEntera(d, pag, EP_LADO_IMG);
        else {
          const k = clave(b), pr = pruebas.get(k);
          if (repetidas.has(k)) { fuera.add(b); continue; }
          p = await d.getPage(pag + 1);
          cv = await epRecortar(p, b); p.cleanup();
          if (pr && pr.huellas.length < 3 && pr.muestras.includes(x)) {
            pr.huellas.push(epHuella(cv));
            if (pr.huellas.length === Math.min(3, pr.muestras.length) && pr.huellas.every(h => h === pr.huellas[0])) { repetidas.add(k); fuera.add(b); soltar(cv); continue; }
          }
        }
        b.img = await epCodificar(cv, 0.85); soltar(cv);
      } catch (e) { fuera.add(b); }
    }
  }
  for (const x of bloquesImg) if (repetidas.has(clave(x.b)) && !x.b.completa) fuera.add(x.b);
  for (const c of res.caps) c.bloques = c.bloques.filter(b => b.tipo !== "img" || (b.img && !fuera.has(b)));
  let k = 0;
  for (const c of res.caps) for (const b of c.bloques) if (b.tipo === "img") { k++; b.nombre = "img" + String(k).padStart(3, "0") + "." + b.img.ext; imagenes.push({ nombre: "images/" + b.nombre, datos: b.img.datos, mime: b.img.mime }); b.img = null; }
  if (conPortada) {
    try {
      progreso(t("epCreando"));
      const cv = await epPaginaEntera(d, 0, 1400), blob = await aBlob(cv, "image/jpeg", 0.85); soltar(cv);
      if (blob) portada = { nombre: "images/portada.jpg", datos: await aBytesBlob(blob), mime: "image/jpeg" };
    } catch (e) { portada = null; }
  }
  return { imagenes, portada };
}

// ---------------------------------------------------------------- escribir el EPUB
const EP_CSS = `body { margin: 0; padding: 0 0.3em; line-height: 1.45; }
h1, h2, h3 { line-height: 1.25; page-break-after: avoid; break-after: avoid; }
h1 { font-size: 1.7em; margin: 1.2em 0 0.9em; text-align: center; }
h2 { font-size: 1.35em; margin: 1.3em 0 0.6em; }
h3 { font-size: 1.12em; margin: 1.2em 0 0.5em; }
p { margin: 0; text-indent: 1.3em; orphans: 2; widows: 2; }
h1 + p, h2 + p, h3 + p, div.fig + p, p.nota + p { text-indent: 0; }
p.nota { font-size: 0.85em; text-indent: 0; margin: 0.7em 0; }
div.fig { margin: 1.1em 0; text-align: center; page-break-inside: avoid; break-inside: avoid; }
div.fig img { max-width: 100%; height: auto; }
div.portada { text-align: center; }
div.portada img { max-width: 100%; max-height: 98vh; height: auto; }
nav ol { list-style: none; padding-left: 1em; }
`;

function epHtmlRuns(runs) {
  return runs.map(r => {
    const m = /^( *)(.*?)( *)$/s.exec(r.s);   // los espacios de los bordes se quedan fuera de las etiquetas
    let s = epXml(m[2]); if (!s) return epXml(r.s);
    if (r.i) s = "<em>" + s + "</em>"; if (r.b) s = "<strong>" + s + "</strong>";
    return m[1] + s + m[3];
  }).join("");
}
const epCab = (lang, titulo, extra = "") => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${epEsc(lang)}" xml:lang="${epEsc(lang)}">\n<head>\n<meta charset="utf-8"/>\n<title>${epXml(titulo)}</title>\n<link rel="stylesheet" type="text/css" href="estilo.css"/>\n${extra}</head>\n`;

/** Un capítulo → XHTML. Devuelve {xhtml, subs: [{id, titulo}]} (los subtítulos h2 que van al índice). */
function epXhtmlCapitulo(c, lang, altImg) {
  let cuerpo = "", subs = [], nh = 0;
  c.bloques.forEach(b => {
    if (b.tipo === "h") {
      const niv = b.esTitulo ? Math.min(2, c.nivel) : Math.min(3, Math.max(1, b.niv || 2)), txt = b.esTitulo ? c.titulo : b.txt;
      if (!b.esTitulo && niv === 2 && !b.demo) { const id = "s" + (++nh); subs.push({ id, titulo: txt }); cuerpo += `<h2 id="${id}">${epXml(txt)}</h2>\n`; }
      else cuerpo += `<h${niv}>${epXml(txt)}</h${niv}>\n`;
    } else if (b.tipo === "img") cuerpo += `<div class="fig"><img src="images/${epEsc(b.nombre)}" alt="${epXml(altImg)}"/></div>\n`;
    else if (b.tipo === "nota") cuerpo += `<p class="nota">${epHtmlRuns(b.runs)}</p>\n`;
    else cuerpo += `<p>${epHtmlRuns(b.runs)}</p>\n`;
  });
  if (!c.bloques.some(b => b.tipo === "h" && b.esTitulo) && !c.sinEncabezado) cuerpo = `<h${Math.min(2, c.nivel)}>${epXml(c.titulo)}</h${Math.min(2, c.nivel)}>\n` + cuerpo;
  if (!cuerpo.trim()) cuerpo = "<p></p>\n";
  return { xhtml: epCab(lang, c.titulo) + `<body>\n${cuerpo}</body>\n</html>\n`, subs };
}

/** Elementos con nivel → lista anidada (para nav y ncx): [{titulo, href, hijos}]. */
function epArbol(items) {
  const raiz = [], pila = [];
  for (const it of items) {
    const nodo = { titulo: it.titulo, href: it.href, hijos: [] };
    if (it.nivel <= 1 || !pila.length) { raiz.push(nodo); pila.length = 0; pila.push(nodo); }
    else pila[pila.length - 1].hijos.push(nodo);
  }
  return raiz;
}
function epNavLista(nodos, sangria) {
  if (!nodos.length) return "";
  return `${sangria}<ol>\n` + nodos.map(n => `${sangria}  <li><a href="${epEsc(n.href)}">${epXml(n.titulo)}</a>${n.hijos.length ? "\n" + epNavLista(n.hijos, sangria + "    ") + sangria + "  " : ""}</li>\n`).join("") + `${sangria}</ol>\n`;
}
function epNcx(nodos, orden) {
  return nodos.map(n => {
    const id = ++orden.n;
    return `<navPoint id="np${id}" playOrder="${id}"><navLabel><text>${epXml(n.titulo)}</text></navLabel><content src="${epEsc(n.href)}"/>${epNcx(n.hijos, orden)}</navPoint>\n`;
  }).join("");
}
const epProfundidad = (nodos) => nodos.length ? 1 + Math.max(...nodos.map(n => epProfundidad(n.hijos))) : 0;

function epUuid() {
  const a = new Uint8Array(16); crypto.getRandomValues(a);
  a[6] = (a[6] & 15) | 64; a[8] = (a[8] & 63) | 128;
  const h = [...a].map(x => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Todos los archivos del libro: [{nombre, datos, comprimir}] con «mimetype» el primero. */
function epArchivos(res, meta, imagenes, portada) {
  const enc = new TextEncoder(), lang = meta.idioma, texto = (nombre, s) => ({ nombre, datos: enc.encode(s), comprimir: true });
  const files = [{ nombre: "mimetype", datos: enc.encode("application/epub+zip"), comprimir: false }];
  files.push(texto("META-INF/container.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>\n</container>\n`));
  files.push(texto("OEBPS/estilo.css", EP_CSS));
  const anchos = String(res.caps.length).length < 3 ? 3 : String(res.caps.length).length;
  const items = [], capsF = [];
  res.caps.forEach((c, k) => {
    const nombre = "cap" + String(k + 1).padStart(anchos, "0") + ".xhtml", x = epXhtmlCapitulo(c, lang, t("epImg"));
    files.push(texto("OEBPS/" + nombre, x.xhtml)); capsF.push(nombre);
    items.push({ titulo: c.titulo, href: nombre, nivel: c.nivel });
    for (const s of x.subs) items.push({ titulo: s.titulo, href: nombre + "#" + s.id, nivel: 2 });
  });
  if (portada) files.push(texto("OEBPS/portada.xhtml", epCab(lang, t("epPortadaAlt")) + `<body>\n<div class="portada" epub:type="cover"><img src="${epEsc(portada.nombre)}" alt="${epXml(t("epPortadaAlt"))}"/></div>\n</body>\n</html>\n`));
  const arbol = epArbol(items);
  const nav = epCab(lang, t("epIndice")) + `<body>\n<nav epub:type="toc" id="toc">\n<h1>${epXml(t("epIndice"))}</h1>\n${epNavLista(arbol, "")}</nav>\n` +
    `<nav epub:type="landmarks" hidden="hidden">\n<ol>\n${portada ? `<li><a epub:type="cover" href="portada.xhtml">${epXml(t("epPortadaAlt"))}</a></li>\n` : ""}<li><a epub:type="bodymatter" href="${capsF[0]}">${epXml(meta.titulo)}</a></li>\n</ol>\n</nav>\n</body>\n</html>\n`;
  files.push(texto("OEBPS/nav.xhtml", nav));
  const uuid = "urn:uuid:" + epUuid(), orden = { n: 0 };
  files.push(texto("OEBPS/toc.ncx", `<?xml version="1.0" encoding="UTF-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="${epEsc(lang)}">\n<head>\n<meta name="dtb:uid" content="${uuid}"/>\n<meta name="dtb:depth" content="${epProfundidad(arbol)}"/>\n<meta name="dtb:totalPageCount" content="0"/>\n<meta name="dtb:maxPageNumber" content="0"/>\n</head>\n<docTitle><text>${epXml(meta.titulo)}</text></docTitle>\n<navMap>\n${epNcx(arbol, orden)}</navMap>\n</ncx>\n`));
  const mf = [`<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`, `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`, `<item id="css" href="estilo.css" media-type="text/css"/>`];
  const sp = [];
  if (portada) {
    mf.push(`<item id="portada-img" href="${portada.nombre}" media-type="${portada.mime}" properties="cover-image"/>`, `<item id="portada" href="portada.xhtml" media-type="application/xhtml+xml"/>`);
    sp.push(`<itemref idref="portada"/>`);
  }
  capsF.forEach((nombre, k) => { mf.push(`<item id="c${k + 1}" href="${nombre}" media-type="application/xhtml+xml"/>`); sp.push(`<itemref idref="c${k + 1}"/>`); });
  imagenes.forEach((im, k) => mf.push(`<item id="i${k + 1}" href="${im.nombre}" media-type="${im.mime}"/>`));
  const ahora = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  files.push(texto("OEBPS/content.opf", `<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${epEsc(lang)}">\n<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n` +
    `<dc:identifier id="bookid">${uuid}</dc:identifier>\n<dc:title>${epXml(meta.titulo)}</dc:title>\n${meta.autor ? `<dc:creator>${epXml(meta.autor)}</dc:creator>\n` : ""}<dc:language>${epEsc(lang)}</dc:language>\n` +
    `<meta property="dcterms:modified">${ahora}</meta>\n${portada ? `<meta name="cover" content="portada-img"/>\n` : ""}</metadata>\n<manifest>\n${mf.join("\n")}\n</manifest>\n<spine toc="ncx">\n${sp.join("\n")}\n</spine>\n</package>\n`));
  for (const im of imagenes) files.push({ nombre: "OEBPS/" + im.nombre, datos: im.datos, comprimir: false });
  if (portada) files.push({ nombre: "OEBPS/" + portada.nombre, datos: portada.datos, comprimir: false });
  return files;
}

/** Zip a mano: «mimetype» sin comprimir y sin campo extra; el resto con deflate crudo si el sistema lo sabe. */
async function epZip(archivos) {
  const enc = new TextEncoder(), trozos = [], central = [];
  let pos = 0, deflate = true;
  const f = new Date(), hora = (f.getHours() << 11) | (f.getMinutes() << 5) | (f.getSeconds() >> 1), dia = (Math.max(0, f.getFullYear() - 1980) << 9) | ((f.getMonth() + 1) << 5) | f.getDate();
  for (const a of archivos) {
    const nom = enc.encode(a.nombre), crc = crc32(a.datos), usize = a.datos.length;
    let datos = a.datos, metodo = 0;
    if (a.comprimir && deflate && usize > 64) {
      try { const c = await pasarPorFlujo(a.datos, new CompressionStream("deflate-raw")); if (c.length < usize) { datos = c; metodo = 8; } }
      catch (e) { deflate = false; }
    }
    const flags = a.nombre === "mimetype" ? 0 : 0x0800, ver = metodo ? 20 : 10;
    const loc = new DataView(new ArrayBuffer(30));
    loc.setUint32(0, 0x04034b50, true); loc.setUint16(4, ver, true); loc.setUint16(6, flags, true); loc.setUint16(8, metodo, true);
    loc.setUint16(10, hora, true); loc.setUint16(12, dia, true); loc.setUint32(14, crc, true); loc.setUint32(18, datos.length, true); loc.setUint32(22, usize, true);
    loc.setUint16(26, nom.length, true); loc.setUint16(28, 0, true);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, ver, true); cen.setUint16(8, flags, true); cen.setUint16(10, metodo, true);
    cen.setUint16(12, hora, true); cen.setUint16(14, dia, true); cen.setUint32(16, crc, true); cen.setUint32(20, datos.length, true); cen.setUint32(24, usize, true);
    cen.setUint16(28, nom.length, true); cen.setUint32(42, pos, true);
    trozos.push(new Uint8Array(loc.buffer), nom, datos); central.push(new Uint8Array(cen.buffer), nom);
    pos += 30 + nom.length + datos.length;
  }
  const tamCentral = central.reduce((s, b) => s + b.length, 0), fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, archivos.length, true); fin.setUint16(10, archivos.length, true);
  fin.setUint32(12, tamCentral, true); fin.setUint32(16, pos, true);
  const salida = new Uint8Array(pos + tamCentral + 22); let o = 0;
  for (const b of [...trozos, ...central, new Uint8Array(fin.buffer)]) { salida.set(b, o); o += b.length; }
  return salida;
}

// ---------------------------------------------------------------- pantallas
const epVacio = () => { EP.fase = "form"; EP.res = null; EP.base = null; EP.meta = null; EP.doc = doc; EP.bytes = bytesDoc; EP.idiomaAuto = true; };

function formularioEpub(c) {
  if (EP.doc !== doc) epVacio();
  else if (EP.bytes !== bytesDoc) { EP.res = null; EP.fase = "form"; EP.bytes = bytesDoc; }   // el PDF ha cambiado: el análisis ya no vale
  if (EP.fase === "vista" && EP.res) { vistaEpub(c); return; }
  EP.fase = "form";
  botonVolverCv(c);
  const m = EP.meta || { titulo: nombreBase(), autor: "", idioma: IDIOMA };
  const idiomas = Object.keys(NOMBRES_IDIOMA).map(k => [k, NOMBRES_IDIOMA[k]]);
  if (!idiomas.some(([k]) => k === m.idioma)) idiomas.push([m.idioma, m.idioma]);
  c.insertAdjacentHTML("beforeend",
    `<h3 class="cv-sub">${eh(t("epHerr"))}</h3><p class="nota">${eh(t("epAyuda"))}</p>` +
    `<label class="cv-campo"><span>${eh(t("epTitulo"))}</span><input type="text" id="ep-titulo" value="${eh(m.titulo)}"></label>` +
    `<label class="cv-campo"><span>${eh(t("epAutor"))}</span><input type="text" id="ep-autor" value="${eh(m.autor)}"></label>` +
    campoCv("ep-idioma", "epIdioma", idiomas, m.idioma) +
    interruptor("ep-imgs", "epImagenes", EP.opts.imgs) + interruptor("ep-portada", "epPortada", EP.opts.portada) + interruptor("ep-cabeceras", "epCabeceras", EP.opts.cabeceras) +
    `<div class="org-fila"><button id="ep-analizar" class="primario">${eh(t("epAnalizar"))}</button></div>`);
  const tocado = id => { $(id).dataset.tocado = "1"; };
  $("ep-titulo").oninput = () => tocado("ep-titulo"); $("ep-autor").oninput = () => tocado("ep-autor");
  $("ep-idioma").onchange = () => { EP.idiomaAuto = false; tocado("ep-idioma"); };
  $("ep-analizar").onclick = () => { contarUso("epub"); analizarEpub(); };
  if (!EP.base) leerMetadatosEpub();
}

/** Títulos de metadatos que no sirven: vacíos, nombres de archivo o los que ponen solos los programas. */
const epTituloValido = s => !!s && s.length >= 2 && !/^(?:microsoft (?:word|powerpoint|excel)\s*-|untitled|sin t[íi]tulo|documento?\s*\d*$|presentaci[óo]n\d*$|title$|t[íi]tulo$|libro\d*$|book\d*$)/i.test(s) && !/\.(?:docx?|odt|rtf|pdf|pptx?|indd|tex|qxd|pages|txt)$/i.test(s);
/** Título, autor e idioma del propio PDF (si los tiene) en los campos que el usuario aún no haya tocado. */
async function leerMetadatosEpub() {
  const mi = doc; let d = null, base = { titulo: null, autor: null, idioma: null };
  EP.base = base;
  try {
    d = await abrirParaConvertir();
    const { info } = await d.getMetadata();
    const tit = epLimpiar(info.Title || "").trim(), aut = epLimpiar(info.Author || "").trim();
    base = { titulo: epTituloValido(tit) ? tit : null, autor: aut && !/^(?:user|usuario|admin(?:istrador)?|owner|unknown|desconocido|\d+)$/i.test(aut) ? aut : null, idioma: epCodigoIdioma(info.Language) };
  } catch (e) { /* sin metadatos */ }
  finally { if (d) d.destroy(); }
  if (doc !== mi) return;   // otro documento: sus metadatos no se mezclan con los del nuevo
  EP.base = base;
  const poner = (id, v) => { const el = $(id); if (el && v && !el.dataset.tocado) el.value = v; };
  poner("ep-titulo", EP.base.titulo); poner("ep-autor", EP.base.autor);
  const sel = $("ep-idioma");
  if (sel && EP.base.idioma && !sel.dataset.tocado) {
    const corto = EP.base.idioma.slice(0, 2).toLowerCase();
    const op = [...sel.options].find(o => o.value === corto) || (() => { const o = new Option(EP.base.idioma, EP.base.idioma); sel.add(o); return o; })();
    sel.value = op.value; EP.idiomaAuto = false;
  }
}

async function analizarEpub() {
  if (ocupadoCv || ocupadoOrg) return;
  if (!esPdf) { aviso(t("orgSoloPdf")); return; }
  const opts = { imgs: $("ep-imgs").checked, portada: $("ep-portada").checked, cabeceras: $("ep-cabeceras").checked };
  EP.opts = opts;
  EP.meta = { titulo: $("ep-titulo").value.trim() || nombreBase(), autor: $("ep-autor").value.trim(), idioma: $("ep-idioma").value || IDIOMA };
  ocupadoCv = true; ocupado(true);
  let d = null;
  try {
    d = await abrirParaConvertir();
    const res = await epAnalizar(d, opts);
    if (res.escaneado) { aviso(t("cvEscaneado")); return; }
    if (EP.idiomaAuto && res.idioma && !(EP.base && EP.base.idioma)) EP.meta.idioma = res.idioma;
    EP.res = res; EP.fase = "vista"; EP.doc = doc; EP.bytes = bytesDoc;
    ocupado(false);
    abrirGrupo("convertir");
  } catch (e) { aviso(t("cvError")); }
  finally { ocupadoCv = false; ocupado(false); if (d) d.destroy(); }
}

function vistaEpub(c) {
  const r = EP.res;
  c.insertAdjacentHTML("beforeend", `<div class="org-fila"><button id="ep-atras" class="flecha-atras">${eh(t("volver"))}</button></div>` +
    `<h3 class="cv-sub">${eh(t("epVista"))}</h3><p class="nota" id="ep-resumen"></p><div id="ep-lista" class="ep-lista"></div>` +
    `<div class="org-fila"><button id="ep-crear" class="primario">${eh(t("epCrear"))}</button></div>`);
  $("ep-atras").onclick = () => { EP.fase = "form"; abrirGrupo("convertir"); };
  $("ep-crear").onclick = crearEpub;
  pintarCapitulosEpub();
}

function pintarCapitulosEpub() {
  const r = EP.res, caps = r.caps;
  $("ep-resumen").textContent = t("epResumen", caps.length, r.paginas, r.palabras.toLocaleString(LOCALE())) + (r.conMarcadores ? " " + t("epPorMarcadores") : "");
  $("ep-lista").innerHTML = caps.map((cap, k) =>
    `<div class="ep-cap${cap.nivel > 1 ? " ep-sub" : ""}"><div class="ep-cab"><span class="ep-num">${k + 1}</span><input type="text" class="texto ep-tit" data-k="${k}" value="${eh(cap.titulo ?? "")}" placeholder="${eh(t("epCapN", k + 1))}"></div>` +
    `<div class="ep-mues">${eh(cap.muestra || t("epSoloImg"))}</div>` +
    `<div class="ep-pie"><span>${eh(cap.pagI === cap.pagF ? t("epPag", cap.pagI) : t("epPag2", cap.pagI, cap.pagF))} · ${eh(t("epPalabras", cap.palabras.toLocaleString(LOCALE())))}</span>${k ? `<button class="ep-junta" data-k="${k}">${eh(t("epJuntar"))}</button>` : ""}</div></div>`).join("");
  $("ep-lista").querySelectorAll(".ep-tit").forEach(inp => inp.oninput = () => { caps[+inp.dataset.k].titulo = inp.value; });
  $("ep-lista").querySelectorAll(".ep-junta").forEach(b => b.onclick = () => juntarCapituloEpub(+b.dataset.k));
}

/** Junta el capítulo k con el anterior: su título pasa a ser un subtítulo dentro del anterior. */
function juntarCapituloEpub(k) {
  const caps = EP.res.caps, a = caps[k - 1], b = caps[k];
  if (!a || !b) return;
  for (const x of b.bloques) if (x.tipo === "h" && x.esTitulo) { x.esTitulo = false; x.niv = 2; x.demo = true; x.txt = (b.titulo || x.txt).trim(); }
  if (b.titulo && !b.bloques.some(x => x.tipo === "h")) b.bloques.unshift({ tipo: "h", lvl: 2, niv: 2, demo: true, txt: b.titulo, pag: b.pagI - 1, y: 0 });
  a.bloques = a.bloques.concat(b.bloques);
  a.pagF = Math.max(a.pagF, b.pagF); a.palabras += b.palabras;
  if (!a.muestra) a.muestra = b.muestra;
  caps.splice(k, 1);
  pintarCapitulosEpub();
}

async function crearEpub() {
  if (ocupadoCv || ocupadoOrg || !EP.res) return;
  // se trabaja con una copia: así se puede volver a crear sin repetir el análisis
  const meta = { ...EP.meta }, opts = EP.res.opts, res = { ...EP.res, caps: EP.res.caps.map(c => ({ ...c, bloques: c.bloques.map(b => ({ ...b })) })) };
  ocupadoCv = true; ocupado(true);
  let d = null;
  try {
    progreso(t("epCreando"));
    let imagenes = [], portada = null;
    if (opts.imgs || opts.portada) {
      d = await abrirParaConvertir();
      ({ imagenes, portada } = await epPrepararImagenes(d, res, opts.portada));
      if (!opts.imgs) for (const c of res.caps) c.bloques = c.bloques.filter(b => b.tipo !== "img");
    }
    res.caps.forEach((c, k) => { if (!c.titulo || !c.titulo.trim()) c.titulo = k === 0 ? meta.titulo : t("epCapN", k + 1); c.titulo = c.titulo.trim(); });
    progreso(t("epCreando"));
    const bytes = await epZip(epArchivos(res, meta, imagenes, portada));
    ocupado(false);
    const ref = await Plataforma.guardarComo(nombreBase() + ".epub", bytes, "epub");
    if (ref || Plataforma.nombre === "web") aviso(t("epGuardado", res.caps.length, imagenes.length));
  } catch (e) { aviso(t("cvError")); }
  finally { ocupadoCv = false; ocupado(false); if (d) d.destroy(); }
}
