// Nata PDF: herramienta «Medir» del grupo Anotar (distancia y área a escala).
//  · Distancia: se arrastra una raya entre dos puntos.
//  · Área: se tocan las esquinas de la forma; se cierra tocando cerca del primer punto (imán), con doble toque, con Intro
//    o con «Cerrar área». Retroceso quita el último punto y Escape tira el área a medias.
//  · Con Mayús (o el interruptor «Enderezar») la raya va a 0, 45 o 90 grados.
// Escala: tamaño real de la hoja (de serie), una escala escrita 1:N o calibrada con una raya de medida conocida. Si el PDF trae
// su propia escala (/VP con /Measure, planos de CAD) se usa sola en la zona que cubre, salvo que se elija otra a mano.
// Las medidas se ven solo en pantalla mientras la herramienta está puesta; «Dejar en el PDF» escribe la que se quiera como
// anotación de medida estándar (/Line con /IT /LineDimension o /Polygon con /IT /PolygonDimension, con su /Measure y su /AP),
// que luego se mueve y se borra como cualquier otra anotación (anotar.js las lee como externas).
// Todo cambio va por editarDoc() (organizar.js). Se carga después de anotar.js y firmar.js (conversorPagina).
(() => {
"use strict";

const CLAVE = "nata.medir";
const UNIDADES = { mm: 1, cm: 10, m: 1000, km: 1e6, in: 25.4, ft: 304.8 };   // milímetros que vale cada unidad
const OTRAS = { yd: 914.4, mi: 1609344, pulg: 25.4, '"': 25.4, "'": 304.8 };      // también se entienden en la escala de un PDF
const MM_PT = 25.4 / 72;            // tamaño real: un punto PDF es 1/72 de pulgada
const ROJO = [0.85, 0.1, 0.15];
const IMAN = 16;                    // px: tan cerca del primer punto, el área se cierra
const num = x => +(+x).toFixed(4), f2 = x => (+x).toFixed(2);
const herrActual = () => (window.herrAnotarActual ? window.herrAnotarActual() : null);
const refrescar = () => { if (window.refrescarAnotar) window.refrescarAnotar(); };
const lim = x => Math.min(1, Math.max(0, x));

const DEF = { modo: "dist", unidad: "cm", escala: { tipo: "real" }, enderezar: false };
let aj = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE)) || {};
    const r = { ...DEF, ...v };
    if (!UNIDADES[r.unidad]) r.unidad = "cm";
    if (!["dist", "area"].includes(r.modo)) r.modo = "dist";
    const e = r.escala || {};
    if (!((e.tipo === "ratio" && e.n > 0) || (e.tipo === "cal" && e.mmPt > 0))) r.escala = { tipo: "real" };
    return r;
  } catch (e) { return { ...DEF }; }
})();
const guardarAj = () => { try { localStorage.setItem(CLAVE, JSON.stringify(aj)); } catch (e) { /* sin almacenamiento */ } };

let medidas = [];        // a la vista, sin guardar: {id, pag, tipo: "dist"|"area", pts: [[fx, fy]…]} en fracciones de la página vista
let enCurso = null;      // área a medio dibujar: {pag, pts}
let cursor = null;       // ratón: punto donde está (para enseñar el siguiente lado del área)
let gesto = null;        // arrastre en curso
let calibrando = false;  // la próxima raya sirve para calibrar
let usarPdf = true, usarPdfDe = null;   // usar la escala que trae el PDF (si trae); vuelve a sí con cada documento abierto
let vistoBytes = null;   // documento sobre el que se midió: si cambia por otro lado, las medidas se tiran
let info = new Map(), infoDe = null, leyendo = null;   // por página con escala propia: {aPdf, vw, vh, vps}
let ocupado = false;

// ---------------------------------------------------------------- escala
const mmDeUnidad = u => { const k = String(u || "").trim().toLowerCase().replace(/\.$/, ""); return UNIDADES[k] || OTRAS[k] || 0; };

/** Lee la escala propia de cada página (/VP → /Measure /RL), con pdf-lib. Se repite cuando cambia el documento. */
function leerInfo() {
  const bytes = bytesDoc;
  if (infoDe === bytes || !esPdf || !bytes) return Promise.resolve();
  if (leyendo && leyendo.bytes === bytes) return leyendo.p;
  const p = (async () => {
    const out = new Map();
    try {
      const L = await cargarPdfLib(), d = await docDe(bytes), N = n => L.PDFName.of(n);   // solo se lee (compartido con editarDoc)
      d.getPages().forEach((pagina, pag) => {
        const arr = pagina.node.lookupMaybe(N("VP"), L.PDFArray); if (!arr) return;
        const vps = [];
        for (let k = 0; k < arr.size(); k++) {
          try {
            const vp = arr.lookupMaybe(k, L.PDFDict); if (!vp) continue;
            const bb = vp.lookupMaybe(N("BBox"), L.PDFArray), me = vp.lookupMaybe(N("Measure"), L.PDFDict);
            if (!bb || bb.size() < 4 || !me) continue;
            const st = me.lookupMaybe(N("Subtype"), L.PDFName); if (st && st.decodeText() !== "RL") continue;   // GEO: mapas, no se entiende
            const X = me.lookupMaybe(N("X"), L.PDFArray), nf = X && X.lookupMaybe(0, L.PDFDict); if (!nf) continue;
            const C = nf.lookupMaybe(N("C"), L.PDFNumber), U = nf.lookupMaybe(N("U"), L.PDFString, L.PDFHexString);
            const c = C ? C.asNumber() : 0; if (!(c > 0)) continue;
            const R = me.lookupMaybe(N("R"), L.PDFString, L.PDFHexString), u = U ? U.decodeText().trim() : "";
            const b = [0, 1, 2, 3].map(i => bb.lookup(i, L.PDFNumber).asNumber());
            const mmU = mmDeUnidad(u);
            vps.push({ bbox: [Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3])],
              C: c, U: u || "?", mmPt: mmU ? c * mmU : 0, R: R ? R.decodeText() : "" });
          } catch (er) { /* ventana rara: se salta */ }
        }
        if (vps.length) { const { aPdf, vw, vh } = conversorPagina(pagina); out.set(pag, { aPdf, vw, vh, vps }); }   // firmar.js
      });
    } catch (e) { /* sin escala propia */ }
    if (bytes === bytesDoc && !ocupadoOrg) { info = out; infoDe = bytes; }   // con un cambio a medias (PDFDocument compartido) no vale: se relee
  })();
  leyendo = { bytes, p };
  return p.finally(() => { if (leyendo && leyendo.p === p) leyendo = null; });
}

/** Escala que vale para una medida que empieza en p0 de la página pag: {mmPt} o, con unidades que no conocemos, {C, U}. */
function escalaDe(pag, p0) {
  mirarDoc();
  const ip = usarPdf && info.get(pag);
  if (ip && p0) {
    const [x, y] = ip.aPdf(p0[0] * ip.vw, p0[1] * ip.vh);
    for (let k = ip.vps.length - 1; k >= 0; k--) {   // las de después van encima
      const v = ip.vps[k];
      if (x >= v.bbox[0] && x <= v.bbox[2] && y >= v.bbox[1] && y <= v.bbox[3]) return { pdf: true, mmPt: v.mmPt, C: v.C, U: v.U, R: v.R };
    }
  }
  const e = aj.escala;
  return { mmPt: e.tipo === "ratio" ? MM_PT * e.n : e.tipo === "cal" ? e.mmPt : MM_PT };
}
const hayEscalaPdf = () => info.size > 0;
/** Con cada documento nuevo (no con cada cambio) manda otra vez la escala del PDF, aunque en el anterior se eligiera otra a mano. */
function mirarDoc() { if (typeof doc !== "undefined" && usarPdfDe !== doc) { usarPdfDe = doc; usarPdf = true; } }
const nEscala = mmPt => Math.round(mmPt / MM_PT);
function textoEscala() {
  mirarDoc();
  if (usarPdf && info.has(Visor.pagina())) return t("meEscPdf");   // la de la página que se ve
  const e = aj.escala;
  return e.tipo === "ratio" ? "1:" + e.n : e.tipo === "cal" ? t("meEscCal", "1:" + nEscala(e.mmPt)) : t("meEscReal");
}

// ---------------------------------------------------------------- calcular
function fmt(v) {
  const a = Math.abs(v), dec = a >= 1000 ? 0 : a >= 100 ? 1 : 2;
  try { return new Intl.NumberFormat(LOCALE(), { maximumFractionDigits: dec }).format(v); }
  catch (e) { return v.toFixed(dec); }
}
/** Longitud (puntos PDF) del camino y área (puntos²) del polígono, en el tamaño de la página tal como se ve. */
function geom(pag, pts) {
  const g = Visor.geomPagina(pag), W = g ? g.w : 1, H = g ? g.h : 1;
  let largo = 0, area = 0;
  for (let k = 1; k < pts.length; k++) largo += Math.hypot((pts[k][0] - pts[k - 1][0]) * W, (pts[k][1] - pts[k - 1][1]) * H);
  for (let k = 0; k < pts.length; k++) { const a = pts[k], b = pts[(k + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
  return { largo, area: Math.abs(area / 2) * W * H };
}
/** Texto de una medida («12,5 cm», «3,25 m²») y lo necesario para escribir su /Measure. */
function valor(pag, tipo, pts) {
  const es = escalaDe(pag, pts[0]), g = geom(pag, pts);
  const unidad = es.mmPt ? aj.unidad : es.U, k = es.mmPt ? es.mmPt / UNIDADES[aj.unidad] : es.C;   // unidades reales por punto PDF
  const v = tipo === "area" ? g.area * k * k : g.largo * k;
  return { texto: fmt(v) + " " + unidad + (tipo === "area" ? "²" : ""), unidad, k, es };
}

/** Con Mayús o «Enderezar», p se lleva a la recta de 0/45/90° que sale de ref (en píxeles de la página vista). */
function enderezar(p, ref, r, forzar) {
  if (!ref || !(forzar || aj.enderezar)) return p;
  const dx = (p[0] - ref[0]) * r.width, dy = (p[1] - ref[1]) * r.height;
  const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), c = Math.cos(ang), s = Math.sin(ang), l = dx * c + dy * s;
  return [lim(ref[0] + (l * c) / r.width), lim(ref[1] + (l * s) / r.height)];
}
const distPx = (a, b, r) => Math.hypot((a[0] - b[0]) * r.width, (a[1] - b[1]) * r.height);
const nuevoId = () => "nata-med-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---------------------------------------------------------------- pintar (capa por página: SVG estirado + etiquetas HTML)
function capa(pag) {
  const lz = $("lienzo"), g = Visor.geomPagina(pag); if (!g) return null;
  let cp = lz.querySelector(`.med-capa[data-pag="${pag}"]`);
  if (!cp) {
    cp = document.createElement("div");
    cp.className = "med-capa"; cp.dataset.pag = pag;
    lz.appendChild(cp);
  }
  Object.assign(cp.style, { left: g.el.offsetLeft + "px", top: g.el.offsetTop + "px", width: g.el.offsetWidth + "px", height: g.el.offsetHeight + "px" });
  return cp;
}
const P = p => `${f2(p[0] * 1000)},${f2(p[1] * 1000)}`;
// punto redondo del tamaño de pantalla aunque el SVG esté estirado: raya de largo 0 con punta redonda y trazo que no escala
const punto = (p, cls) => `<line class="${cls || "med-pt"}" x1="${f2(p[0] * 1000)}" y1="${f2(p[1] * 1000)}" x2="${f2(p[0] * 1000)}" y2="${f2(p[1] * 1000)}"/>`;
function figura(tipo, pts, cerrada, extra) {
  let s = "";
  if (tipo === "area" && pts.length >= 3 && cerrada) s += `<polygon class="med-area" points="${pts.map(P).join(" ")}"/>`;
  else if (tipo === "area" && pts.length >= 3) s += `<polygon class="med-area med-prev" points="${pts.map(P).join(" ")}"/>`;
  if (pts.length >= 2) s += `<polyline class="med-raya${extra ? " " + extra : ""}" points="${pts.map(P).join(" ")}${tipo === "area" && cerrada ? " " + P(pts[0]) : ""}"/>`;
  pts.forEach((p, k) => { s += punto(p, k === 0 && tipo === "area" && !cerrada ? "med-pt med-pt0" : "med-pt"); });
  return s;
}
const centro = (tipo, pts) => tipo === "dist" ? [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2]
  : [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];

window.medirPintar = () => {
  const lz = $("lienzo"); if (!lz) return;
  if (herrActual() !== "medir" || !esPdf || !Visor.abierto()) {
    if (!ocupado) { medidas = []; enCurso = null; calibrando = false; gesto = null; cursor = null; }
    lz.querySelectorAll(".med-capa").forEach(e => e.remove());
    return;
  }
  if (!ocupado && (medidas.length || enCurso) && vistoBytes !== bytesDoc) { medidas = []; enCurso = null; }   // deshacer, otra herramienta…
  if (infoDe !== bytesDoc) leerInfo().then(() => { if (herrActual() === "medir") window.medirPintar(); });
  const porPag = new Map(), de = pag => { if (!porPag.has(pag)) porPag.set(pag, { svg: "", etq: "" }); return porPag.get(pag); };
  medidas.forEach(m => {
    const c = de(m.pag), v = valor(m.pag, m.tipo, m.pts), [x, y] = centro(m.tipo, m.pts);
    c.svg += figura(m.tipo, m.pts, true);
    c.etq += `<div class="med-etq" style="left:${x * 100}%;top:${y * 100}%"><b>${eh(v.texto)}</b>` +
      `<button type="button" data-med-dejar="${m.id}" title="${eh(t("meDejar"))}">${eh(t("meDejarCorto"))}</button>` +
      `<button type="button" class="med-x" data-med-x="${m.id}" title="${eh(t("meQuitar"))}" aria-label="${eh(t("meQuitar"))}">✕</button></div>`;
  });
  if (enCurso) {   // área a medio hacer: los puntos y, con el ratón, el lado que falta hasta el cursor
    const c = de(enCurso.pag), pts = enCurso.pts.slice();
    if (cursor && cursor.pag === enCurso.pag && !gesto) pts.push(cursor.p);
    c.svg += figura("area", pts, false, "med-viva");
    if (pts.length >= 3) { const [x, y] = centro("area", pts); c.etq += `<div class="med-etq med-viva-etq" style="left:${x * 100}%;top:${y * 100}%"><b>${eh(valor(enCurso.pag, "area", pts).texto)}</b></div>`; }
  }
  if (gesto && gesto.dist && gesto.b) {   // raya que se está arrastrando
    const c = de(gesto.pag), pts = [gesto.a, gesto.b], [x, y] = centro("dist", pts);
    c.svg += figura("dist", pts, false, calibrando ? "med-cal" : "med-viva");
    c.etq += `<div class="med-etq med-viva-etq" style="left:${x * 100}%;top:${y * 100}%"><b>${eh(calibrando ? t("meCalibrando") : valor(gesto.pag, "dist", pts).texto)}</b></div>`;
  }
  lz.querySelectorAll(".med-capa").forEach(cp => { if (!porPag.has(+cp.dataset.pag)) cp.remove(); });
  porPag.forEach((c, pag) => {
    const cp = capa(pag); if (!cp) return;
    cp.innerHTML = `<svg class="med-svg" viewBox="0 0 1000 1000" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">${c.svg}</svg>${c.etq}`;
    cp.querySelectorAll("[data-med-dejar]").forEach(b => { b.onpointerdown = e => e.stopPropagation(); b.onclick = () => dejar([b.dataset.medDejar]); });
    cp.querySelectorAll("[data-med-x]").forEach(b => { b.onpointerdown = e => e.stopPropagation(); b.onclick = () => { medidas = medidas.filter(m => m.id !== b.dataset.medX); refrescar(); }; });
  });
};

// ---------------------------------------------------------------- puntero (anotar.js llama a medirPulsar con la herramienta puesta)
window.medirGesto = () => !!gesto;
window.medirCancelar = () => {
  if (!gesto) return;
  const G = gesto; gesto = null;
  if (G.area && enCurso) { enCurso.pts.pop(); if (!enCurso.pts.length) enCurso = null; }
  G.soltar();
  refrescar();
};
window.medirPulsar = (e, pag, marco) => {
  if (ocupado || gesto) return;
  const r = marco.getBoundingClientRect(), lz = $("lienzo");
  const f = (cx, cy) => [lim((cx - r.left) / r.width), lim((cy - r.top) / r.height)];
  const modo = calibrando ? "dist" : aj.modo;
  let p = f(e.clientX, e.clientY);
  if (modo === "area") {
    if (enCurso && enCurso.pag !== pag) enCurso = null;   // en otra página empieza otra área
    if (!enCurso) enCurso = { pag, pts: [] };
    const pts = enCurso.pts;
    if (pts.length >= 3 && (distPx(p, pts[0], r) < IMAN || distPx(p, pts[pts.length - 1], r) < 5)) { cerrarArea(); return; }   // imán o doble toque
    p = enderezar(p, pts[pts.length - 1], r, e.shiftKey);
    pts.push(p);
    vistoBytes = bytesDoc;
  }
  gesto = { pag, id: e.pointerId, area: modo === "area", dist: modo === "dist", a: p, b: null, x0: e.clientX, y0: e.clientY };
  try { lz.setPointerCapture(e.pointerId); } catch (er) { /* sin captura */ }
  const mover = m => {
    if (!gesto || m.pointerId !== gesto.id) return;
    if (m.cancelable && m.pointerType !== "touch") m.preventDefault();
    let q = f(m.clientX, m.clientY);
    if (gesto.area) {   // el punto recién puesto sigue al dedo hasta soltarlo (así se coloca con precisión)
      const pts = enCurso.pts;
      q = enderezar(q, pts[pts.length - 2], r, m.shiftKey);
      if (pts.length >= 4 && distPx(q, pts[0], r) < IMAN) q = pts[0].slice();   // imán al primero
      pts[pts.length - 1] = q;
    } else if (Math.hypot(m.clientX - gesto.x0, m.clientY - gesto.y0) > 3) gesto.b = enderezar(q, gesto.a, r, m.shiftKey);
    refrescar();
  };
  const soltar = () => { lz.removeEventListener("pointermove", mover); lz.removeEventListener("pointerup", fin); lz.removeEventListener("pointercancel", fin); try { lz.releasePointerCapture(e.pointerId); } catch (er) { /* ya suelto */ } };
  const fin = ev => {
    if (!gesto || ev.pointerId !== gesto.id) return;
    const G = gesto; gesto = null; soltar();
    if (ev.type === "pointercancel") { if (G.area && enCurso) { enCurso.pts.pop(); if (!enCurso.pts.length) enCurso = null; } refrescar(); return; }
    if (G.area) {
      const pts = enCurso.pts;
      if (pts.length >= 4 && distPx(pts[pts.length - 1], pts[0], r) < 1) { pts.pop(); cerrarArea(); return; }   // soltado encima del primero
      refrescar(); return;
    }
    if (!G.b || distPx(G.a, G.b, r) < 6) { refrescar(); return; }
    if (calibrando) { calibrando = false; refrescar(); pedirCalibrar(pag, [G.a, G.b]); return; }
    medidas.push({ id: nuevoId(), pag, tipo: "dist", pts: [G.a, G.b] });
    vistoBytes = bytesDoc;
    refrescar();
  };
  gesto.soltar = soltar;
  lz.addEventListener("pointermove", mover); lz.addEventListener("pointerup", fin); lz.addEventListener("pointercancel", fin);
  refrescar();
};
function cerrarArea() {
  if (!enCurso) return;
  if (enCurso.pts.length >= 3) { medidas.push({ id: nuevoId(), pag: enCurso.pag, tipo: "area", pts: enCurso.pts }); vistoBytes = bytesDoc; }
  enCurso = null; cursor = null;
  refrescar();
}
function quitarPunto() {
  if (!enCurso) return;
  enCurso.pts.pop();
  if (!enCurso.pts.length) enCurso = null;
  refrescar();
}
// ratón: el siguiente lado del área sigue al cursor
document.addEventListener("pointermove", e => {
  if (!enCurso || gesto || e.pointerType !== "mouse" || herrActual() !== "medir") return;
  const g = Visor.geomPagina(enCurso.pag); if (!g) return;
  const r = g.el.getBoundingClientRect(), pts = enCurso.pts;
  let p = [lim((e.clientX - r.left) / r.width), lim((e.clientY - r.top) / r.height)];
  p = enderezar(p, pts[pts.length - 1], r, e.shiftKey);
  if (pts.length >= 3 && distPx(p, pts[0], r) < IMAN) p = pts[0].slice();
  cursor = { pag: enCurso.pag, p };
  if (!window.medirPintar.raf) window.medirPintar.raf = requestAnimationFrame(() => { window.medirPintar.raf = 0; window.medirPintar(); });
});
// teclas con un área a medias (antes que las de anotar.js, que con Escape soltaría la herramienta)
window.addEventListener("keydown", e => {
  if (herrActual() !== "medir" || !$("ajustes").hidden || !$("dialogo").hidden || /INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || "")) return;
  if (calibrando && e.key === "Escape") { calibrando = false; aviso(t("meCalCancelada")); }
  else if (!enCurso) return;
  else if (e.key === "Escape") { enCurso = null; cursor = null; }
  else if (e.key === "Enter") cerrarArea();
  else if (e.key === "Backspace" || e.key === "Delete") quitarPunto();
  else return;
  e.preventDefault(); e.stopImmediatePropagation();
  refrescar();
}, true);

// ---------------------------------------------------------------- opciones (barrita del PC y panel del móvil)
window.medirOpciones = () => {
  const n = medidas.length;
  return `<div class="med-opc"><div class="cen-est" role="group" aria-label="${eh(t("meModo"))}">` +
    ["dist", "area"].map(m => `<button type="button" data-med="modo" data-v="${m}" class="${m === aj.modo ? "este" : ""}">${eh(t("meM_" + m))}</button>`).join("") + `</div>` +
    `<select data-med="unidad" aria-label="${eh(t("meUnidad"))}" title="${eh(t("meUnidad"))}">` +
    Object.keys(UNIDADES).map(u => `<option value="${u}"${u === aj.unidad ? " selected" : ""}>${u}</option>`).join("") + `</select>` +
    `<button type="button" data-med="escala" title="${eh(t("meEscalaAyuda"))}">${eh(t("meEscala"))}: ${eh(textoEscala())}</button>` +
    `<label class="calarma" title="${eh(t("meEnderezarAyuda"))}"><span>${eh(t("meEnderezar"))}</span><input type="checkbox" role="switch" data-med="enderezar"${aj.enderezar ? " checked" : ""}></label>` +
    (enCurso && enCurso.pts.length >= 3 ? `<button type="button" data-med="cerrar" class="primario">${eh(t("meCerrar"))}</button>` : "") +
    (enCurso ? `<button type="button" data-med="quitar">${eh(t("meQuitarPunto"))}</button>` : "") +
    (n > 1 ? `<button type="button" data-med="borrar-todas" class="peligro">${eh(t("meBorrarTodas"))}</button><button type="button" data-med="dejar-todas">${eh(t("meDejarTodas", n))}</button>` : "") +
    `</div><p class="nota">${eh(t(aj.modo === "area" ? "meAyudaArea" : "meAyudaDist"))}</p>`;
};
window.medirEnlazar = cont => {
  cont.querySelectorAll("[data-med]").forEach(b => {
    const q = b.dataset.med;
    if (q === "unidad") { b.onchange = () => { aj.unidad = b.value; guardarAj(); refrescar(); }; return; }
    if (q === "enderezar") { b.onchange = () => { aj.enderezar = b.checked; guardarAj(); }; return; }
    b.onclick = () => {
      if (q === "modo") { aj.modo = b.dataset.v; guardarAj(); if (aj.modo === "dist") enCurso = null; aviso(t(aj.modo === "area" ? "meAyudaArea" : "meAyudaDist")); refrescar(); }
      else if (q === "escala") pedirEscala();
      else if (q === "cerrar") cerrarArea();
      else if (q === "quitar") quitarPunto();
      else if (q === "dejar-todas") dejar(medidas.map(m => m.id));
      else if (q === "borrar-todas") { medidas = []; refrescar(); }
    };
  });
};
/** Móvil: la barrita lleva Distancia/Área y, con un área a medias, «Cerrar área» (las demás opciones están en la bandeja). */
window.medirBotonBarra = barra => {
  const antes = barra.querySelector("#anb-herr");
  const m = document.createElement("button");
  m.type = "button"; m.className = "an-solo-movil"; m.textContent = t(aj.modo === "area" ? "meM_area" : "meM_dist");
  m.title = t("meModo");
  m.onclick = () => { aj.modo = aj.modo === "area" ? "dist" : "area"; guardarAj(); if (aj.modo === "dist") enCurso = null; aviso(t(aj.modo === "area" ? "meAyudaArea" : "meAyudaDist")); refrescar(); };
  barra.insertBefore(m, antes);
  if (enCurso && enCurso.pts.length >= 3) {
    const c = document.createElement("button");
    c.type = "button"; c.className = "primario an-solo-movil"; c.textContent = t("meCerrar"); c.onclick = cerrarArea;
    barra.insertBefore(c, antes);
  }
};
window.medirAlElegir = () => { leerInfo().then(() => { if (herrActual() === "medir") refrescar(); }); };
/** Botón atrás de Android y Escape (app.js): primero se cancela la calibración o el área a medias; true si se ha usado. */
window.medirAtras = () => {
  if (herrActual() !== "medir") return false;
  if (calibrando) { calibrando = false; aviso(t("meCalCancelada")); refrescar(); return true; }
  if (enCurso) { enCurso = null; cursor = null; refrescar(); return true; }
  return false;
};
window.medirOlvidar = () => { medidas = []; enCurso = null; calibrando = false; gesto = null; cursor = null; };

// ---------------------------------------------------------------- ventanas: escala y calibrar
function pedirEscala() {
  mirarDoc();
  const e = aj.escala;
  let elegido = e.tipo;
  const caja = $("caja-dialogo"); caja.className = "caja";
  const opc = (k, tit, ayuda) => `<button type="button" class="med-esc" data-e="${k}"><b>${eh(tit)}</b><br><span class="suave">${eh(ayuda)}</span></button>`;
  caja.innerHTML = `<h2>${eh(t("meEscala"))}</h2>` +
    (hayEscalaPdf() ? `<div class="campo"><label class="calarma"><span>${eh(t("meUsarPdf"))}</span><input type="checkbox" role="switch" id="med-usarpdf"${usarPdf ? " checked" : ""}></label></div>` +
      `<p class="nota">${eh(t("meEscPdfAyuda"))}</p><p class="nota"><b>${eh(t("meEscResto"))}</b></p>` : "") +
    opc("real", t("meEscReal"), t("meEscRealAyuda")) +
    opc("ratio", t("meEscRatio"), t("meEscRatioAyuda")) +
    `<label class="cv-campo med-n"><span>1 :</span><input class="texto" id="med-n" type="number" min="1" step="any" inputmode="decimal" value="${e.tipo === "ratio" ? e.n : 100}"></label>` +
    opc("cal", t("meEscCalibrar"), e.tipo === "cal" ? t("meEscCalAyudaYa", "1:" + nEscala(e.mmPt)) : t("meEscCalAyuda")) +
    `<p class="nota error" id="med-err" hidden></p>` +
    `<div class="botones"><button data-b="no">${eh(t("cancelar"))}</button><button data-b="ok" class="primario">${eh(t("aceptar"))}</button></div>`;
  const marcar = () => {
    caja.querySelectorAll("[data-e]").forEach(b => b.classList.toggle("este", b.dataset.e === elegido));
    caja.querySelector(".med-n").hidden = elegido !== "ratio";
  };
  const cerrar = () => { $("dialogo").hidden = true; cierraDialogo = null; };
  const aceptar = () => {
    let n = 0;
    if (elegido === "ratio") {
      n = parseFloat(String($("med-n").value).replace(",", "."));
      if (!(n > 0 && n < 1e7)) { $("med-err").textContent = t("meMalRatio"); $("med-err").hidden = false; return; }
    }
    if ($("med-usarpdf")) { usarPdf = $("med-usarpdf").checked; usarPdfDe = doc; }
    cerrar();
    // calibrar: siempre una raya nueva (si ya estaba calibrada y no se quiere cambiar, basta con Cancelar)
    if (elegido === "cal") { calibrando = true; enCurso = null; aviso(t("meCalAviso")); refrescar(); return; }
    aj.escala = elegido === "ratio" ? { tipo: "ratio", n: +n.toFixed(4) } : { tipo: "real" };
    guardarAj(); refrescar();
  };
  caja.querySelectorAll("[data-e]").forEach(b => b.onclick = () => {
    elegido = b.dataset.e; marcar();
    if (elegido === "ratio") { $("med-n").focus(); $("med-n").select(); }
  });
  $("med-n").onkeydown = ev => { if (ev.key === "Enter") aceptar(); };
  caja.querySelectorAll("[data-b]").forEach(b => b.onclick = () => (b.dataset.b === "ok" ? aceptar() : cerrar()));
  $("dialogo").onclick = ev => { if (ev.target === $("dialogo")) cerrar(); };
  cierraDialogo = cerrar;
  $("dialogo").hidden = false;
  marcar();
}

/** Tras dibujar la raya de calibrar: cuánto mide de verdad. */
function pedirCalibrar(pag, pts) {
  const largo = geom(pag, pts).largo;
  if (!(largo > 0)) return;
  const caja = $("caja-dialogo"); caja.className = "caja mensaje";
  caja.innerHTML = `<h2>${eh(t("meCalTitulo"))}</h2><p class="nota">${eh(t("meCalTexto"))}</p>` +
    `<div class="med-cal-fila"><input class="texto" id="med-cal" type="number" min="0" step="any" inputmode="decimal">` +
    `<select id="med-cal-u" aria-label="${eh(t("meUnidad"))}">${Object.keys(UNIDADES).map(u => `<option value="${u}"${u === aj.unidad ? " selected" : ""}>${u}</option>`).join("")}</select></div>` +
    `<p class="nota error" id="med-err" hidden></p>` +
    `<div class="botones"><button data-b="no">${eh(t("cancelar"))}</button><button data-b="ok" class="primario">${eh(t("aceptar"))}</button></div>`;
  const cerrar = () => { $("dialogo").hidden = true; cierraDialogo = null; };
  const aceptar = () => {
    const v = parseFloat(String($("med-cal").value).replace(",", ".")), u = $("med-cal-u").value;
    if (!(v > 0)) { $("med-err").textContent = t("meMalCal"); $("med-err").hidden = false; $("med-cal").focus(); return; }
    const mmPt = (v * UNIDADES[u]) / largo;
    aj.escala = { tipo: "cal", mmPt }; aj.unidad = u; guardarAj();
    cerrar(); aviso(t("meCalHecha", "1:" + nEscala(mmPt))); refrescar();
  };
  $("med-cal").onkeydown = ev => { if (ev.key === "Enter") aceptar(); };
  caja.querySelectorAll("[data-b]").forEach(b => b.onclick = () => (b.dataset.b === "ok" ? aceptar() : (cerrar(), aviso(t("meCalCancelada")))));
  $("dialogo").onclick = ev => { if (ev.target === $("dialogo")) { cerrar(); aviso(t("meCalCancelada")); } };
  cierraDialogo = cerrar;
  $("dialogo").hidden = false;
  $("med-cal").focus();
}

// ---------------------------------------------------------------- dejar en el PDF
function anotsDe(pagina, L) {
  let a = pagina.node.lookupMaybe(L.PDFName.of("Annots"), L.PDFArray);
  if (!a) { a = pagina.doc.context.obj([]); pagina.node.set(L.PDFName.of("Annots"), a); }
  return a;
}
function fechaPdf() {
  const d = new Date(), p = n => String(n).padStart(2, "0");
  return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}
const rgb = (c, trazo) => c.map(f2).join(" ") + (trazo ? " RG" : " rg");

/** Escribe una medida como anotación /Line o /Polygon con su /Measure (unidades y escala) y su apariencia. */
function escribir(d, L, font, m) {
  const pagina = d.getPage(m.pag), ctx = d.context, { aPdf, vw, vh, giro } = conversorPagina(pagina);
  const v = valor(m.pag, m.tipo, m.pts);
  const texto = v.texto.replace(/[   ]/g, " ");   // la Helvetica del PDF no tiene los espacios finos de algunos idiomas
  const pts = m.pts.map(p => aPdf(p[0] * vw, p[1] * vh));
  const lw = Math.max(0.8, Math.min(vw, vh) / 500), tam = Math.max(7, Math.min(40, Math.min(vw, vh) / 60));
  let c = `q 1 J 1 j ${f2(lw)} w ${rgb(ROJO, true)}\n`;
  const recursos = { Font: { Helv: font.ref } };
  if (m.tipo === "area") {
    recursos.ExtGState = { GS: { Type: "ExtGState", ca: 0.15 } };
    const camino = pts.map((p, k) => `${f2(p[0])} ${f2(p[1])} ${k ? "l" : "m"}`).join(" ") + " h";
    c += `q /GS gs ${rgb(ROJO)} ${camino} f Q\n${camino} S\n`;
  } else {
    const [a, b] = pts, ang = Math.atan2(b[1] - a[1], b[0] - a[0]), nx = -Math.sin(ang) * tam * 0.5, ny = Math.cos(ang) * tam * 0.5;
    c += `${f2(a[0])} ${f2(a[1])} m ${f2(b[0])} ${f2(b[1])} l S\n`;
    [a, b].forEach(p => { c += `${f2(p[0] - nx)} ${f2(p[1] - ny)} m ${f2(p[0] + nx)} ${f2(p[1] + ny)} l S\n`; });   // topes de cota
  }
  c += "Q\n";
  // la cifra va derecha tal como se ve la página (girada con ella), sobre un recuadro blanco, en el centro de la medida
  const w = font.widthOfTextAtSize(texto, tam) + tam * 0.6, h = tam * 1.35, [cu, cv] = centro(m.tipo, m.pts).map((x, k) => x * (k ? vh : vw));
  const [ox, oy] = aPdf(cu - w / 2, cv + h / 2), cs = [1, 0, -1, 0][giro / 90], sn = [0, 1, 0, -1][giro / 90];
  c += `q ${cs} ${sn} ${-sn || 0} ${cs} ${f2(ox)} ${f2(oy)} cm 1 1 1 rg 0 0 ${f2(w)} ${f2(h)} re f\n` +
    `BT /Helv ${f2(tam)} Tf ${rgb(ROJO)} ${f2(tam * 0.3)} ${f2(tam * 0.35)} Td ${font.encodeText(texto).toString()} Tj ET Q`;
  const esquinas = [aPdf(cu - w / 2, cv - h / 2), aPdf(cu + w / 2, cv + h / 2)];
  const todos = pts.concat(esquinas), xs = todos.map(p => p[0]), ys = todos.map(p => p[1]), pad = lw + tam * 0.5;
  const rect = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad].map(num);
  const ap = ctx.register(ctx.stream(c, { Type: "XObject", Subtype: "Form", BBox: rect, Resources: recursos }));
  const U = s => L.PDFHexString.fromText(s);
  const R = v.es.pdf && v.es.R ? v.es.R : "1:" + nEscala(v.es.mmPt || MM_PT);
  const nf = (u, k) => ({ Type: "NumberFormat", U: U(u), C: num(k), D: 100, F: "D" });
  const medida = { Type: "Measure", Subtype: "RL", R: U(R), X: [nf(v.unidad, v.k)], D: [nf(v.unidad, 1)], A: [nf(v.unidad + "²", 1)] };
  const datos = {
    Type: "Annot", Subtype: m.tipo === "area" ? "Polygon" : "Line", Rect: rect, F: 4,
    NM: L.PDFString.of(m.id), T: L.PDFString.of("Nata PDF"), M: L.PDFString.of(fechaPdf()), Contents: U(texto),
    C: ROJO.map(num), CA: 1, P: pagina.ref, AP: { N: ap }, BS: { Type: "Border", W: num(lw) }, Measure: medida
  };
  if (m.tipo === "area") Object.assign(datos, { Vertices: [].concat(...pts).map(num), IT: "PolygonDimension" });
  else Object.assign(datos, { L: [].concat(...pts).map(num), LE: ["Butt", "Butt"], IT: "LineDimension", Cap: true });
  anotsDe(pagina, L).push(ctx.register(ctx.obj(datos)));
}

async function dejar(ids) {
  if (ocupado || bloqueaSoloLectura()) return;
  const lista = medidas.filter(m => ids.includes(m.id)); if (!lista.length) return;
  ocupado = true;
  let ok = false;
  try {
    ok = await editarDoc(async (d, L) => {
      const font = await d.embedFont(L.StandardFonts.Helvetica);
      lista.forEach(m => escribir(d, L, font, m));
    }, { suave: true, paginas: lista.map(m => m.pag), sitio: true });   // solo añade anotaciones: sin reabrir ni mover la vista
    if (ok) {
      medidas = medidas.filter(m => !ids.includes(m.id));
      vistoBytes = bytesDoc;
    }
  } finally { ocupado = false; }
  if (ok) aviso(t(lista.length > 1 ? "meDejadas" : "meDejada", lista.length));
  refrescar();
}
window.medirOcupado = () => ocupado;
})();
