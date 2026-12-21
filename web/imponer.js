// Nata PDF: varias páginas por hoja (2, 4, 6 o 9) y folleto (imposición para imprimir a doble cara y doblar por la mitad).
// Va en la bandeja «Convertir» (vista «imponer»). Con pdf-lib: embedPages + drawPage, sin rasterizar. El resultado es un PDF NUEVO
// (se guarda con «Guardar como», como las demás conversiones): el documento abierto no cambia.
// Se carga después de convertir.js (usa campoCv, progreso, ocupadoCv…) y antes de app.js.
// Las funciones de geometría (rejilla, ordenFolleto, celdasHoja) son puras para poder probarlas sin navegador.
"use strict";

const HOJAS_IM = { a4: [595.28, 841.89], carta: [612, 792] };   // pt, en vertical
const MARGEN_IM = 18;                                             // pt de borde de la hoja (margen pequeño)
const AIRE_IM = 4;                                                // pt de aire dentro de cada celda

/** Cuadrícula de n páginas por hoja: {cols, rows, horizontal}. La hoja se pone apaisada si hay más columnas que filas. */
function rejilla(n) {
  const R = { 2: [2, 1], 4: [2, 2], 6: [2, 3], 9: [3, 3] }[n];
  if (!R) return null;
  return { cols: R[0], rows: R[1], horizontal: R[0] > R[1] };
}

/** Celdas de una hoja W×H (pt) en orden por filas, de arriba abajo: [{x, y, w, h}] con y desde ABAJO (como el PDF). */
function celdasHoja(W, H, cols, rows, margen = MARGEN_IM) {
  const cw = (W - 2 * margen) / cols, ch = (H - 2 * margen) / rows, res = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) res.push({ x: margen + c * cw, y: H - margen - (r + 1) * ch, w: cw, h: ch });
  return res;
}

/** Orden de cuadernillo para n páginas (índices desde 0): una lista de CARAS, cada una [izquierda, derecha]; null = página en blanco.
 *  Se rellena con blancos hasta un múltiplo de 4. Caras de cada hoja: primero el anverso, luego el reverso. Con 8: [7,0] [1,6] [5,2] [3,4]. */
function ordenFolleto(n) {
  const N = Math.ceil(n / 4) * 4, caras = [];
  const p = i => (i < n ? i : null);
  for (let k = 0; k < N / 4; k++) {
    caras.push([p(N - 1 - 2 * k), p(2 * k)]);        // anverso: última y primera
    caras.push([p(2 * k + 1), p(N - 2 - 2 * k)]);    // reverso: segunda y penúltima
  }
  return caras;
}

/** Dibuja la página incrustada «emb» (con su giro y su caja visible ya tenidos en cuenta) dentro de la celda, escalada y centrada. */
function dibujarEnCelda(L, hoja, emb, vw, vh, giro, cel) {
  const w = cel.w - 2 * AIRE_IM, h = cel.h - 2 * AIRE_IM;
  const s = Math.min(w / vw, h / vh);
  const X = cel.x + (cel.w - vw * s) / 2, Y = cel.y + (cel.h - vh * s) / 2;   // esquina inferior izquierda de lo que se ve
  // pdf-lib aplica: trasladar, girar (antihorario) y escalar. El /Rotate del PDF es horario: se gira -giro y se coloca el origen en la esquina que toque.
  const o = giro === 90 ? [X, Y + vh * s] : giro === 180 ? [X + vw * s, Y + vh * s] : giro === 270 ? [X + vw * s, Y] : [X, Y];
  hoja.drawPage(emb, { x: o[0], y: o[1], xScale: s, yScale: s, rotate: L.degrees(-giro) });
}

/** Deja una página (de una copia del documento) lista para incrustarla en una hoja: pdf-lib solo incrusta el contenido, así que lo
 *  anotado encima (textos, subrayados, trazos, casillas rellenas) desaparecía, y una página en blanco sin contenido daba error. */
function prepararParaIncrustar(L, d, p) {
  const N = n => L.PDFName.of(n), ctx = d.context;
  const nums = a => (a instanceof L.PDFArray ? a.asArray().map((_, k) => { const x = a.lookup(k); return x instanceof L.PDFNumber ? x.asNumber() : NaN; }) : []);
  const lista = p.node.lookup(N("Annots"));
  let cont = "";
  if (lista instanceof L.PDFArray) for (let k = 0; k < lista.size(); k++) {
    try {
      const a = lista.lookup(k); if (!(a instanceof L.PDFDict)) continue;
      const F = a.lookup(N("F")), marcas = F instanceof L.PDFNumber ? F.asNumber() : 0;
      if (marcas & 34 || a.lookup(N("Subtype")) === N("Popup")) continue;   // oculta o que no se ve en pantalla
      const ap = a.lookup(N("AP")); if (!(ap instanceof L.PDFDict)) continue;
      let ref = ap.get(N("N")), st = ap.lookup(N("N"));
      if (st instanceof L.PDFDict) { const e = a.lookup(N("AS")); if (!(e instanceof L.PDFName)) continue; ref = st.get(e); st = st.lookup(e); }   // casillas: una apariencia por estado
      if (!(st instanceof L.PDFStream) || !(ref instanceof L.PDFRef)) continue;
      // la apariencia (BBox, ya con su Matrix) se encaja en el Rect de la anotación, como manda la norma
      const r = nums(a.lookup(N("Rect"))), b = nums(st.dict.lookup(N("BBox"))), m0 = nums(st.dict.lookup(N("Matrix"))), m = m0.length === 6 ? m0 : [1, 0, 0, 1, 0, 0];
      if (r.length !== 4 || b.length !== 4) continue;
      const xs = [], ys = [];
      for (const [x, y] of [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]]) { xs.push(m[0] * x + m[2] * y + m[4]); ys.push(m[1] * x + m[3] * y + m[5]); }
      const x0 = Math.min(...xs), y0 = Math.min(...ys), an = Math.max(...xs) - x0, al = Math.max(...ys) - y0;
      if (!(an > 0 && al > 0)) continue;
      const sx = Math.abs(r[2] - r[0]) / an, sy = Math.abs(r[3] - r[1]) / al;
      const cm = [sx, 0, 0, sy, Math.min(r[0], r[2]) - x0 * sx, Math.min(r[1], r[3]) - y0 * sy];
      if (!cm.every(isFinite)) continue;
      if (!st.dict.has(N("Subtype"))) st.dict.set(N("Subtype"), N("Form"));
      cont += `q ${cm.map(x => +x.toFixed(5)).join(" ")} cm ${p.node.newXObject("NataAn", ref)} Do Q\n`;
    } catch (e) { /* anotación rara: se queda sin pintar, como antes */ }
  }
  const crudo = p.node.get(N("Contents")), hay = p.node.lookup(N("Contents"));
  const viejos = hay instanceof L.PDFArray ? hay.asArray() : hay ? [crudo] : [], flujo = t => ctx.register(ctx.stream(t));
  if (!viejos.length) p.node.set(N("Contents"), ctx.obj([flujo(cont)]));
  else if (cont) p.node.set(N("Contents"), ctx.obj([flujo("q\n"), ...viejos, flujo("\nQ\n" + cont)]));
}

/** bytes: PDF de origen; idx: páginas a usar (índices); o: {modo: "2"|"4"|"6"|"9"|"folleto", hoja: "a4"|"carta"}. Devuelve los bytes del PDF nuevo. */
async function imponerPdf(L, bytes, idx, o, alAvanzar) {
  const src = await L.PDFDocument.load(bytes), out = await L.PDFDocument.create();
  const folleto = o.modo === "folleto";
  const g = folleto ? { cols: 2, rows: 1, horizontal: true } : rejilla(+o.modo);
  if (!g) throw new Error("modo");
  const [a, b] = HOJAS_IM[o.hoja] || HOJAS_IM.a4;
  const W = g.horizontal ? b : a, H = g.horizontal ? a : b;
  const celdas = celdasHoja(W, H, g.cols, g.rows);
  // cada página se incrusta con su caja visible (CropBox); el giro se aplica al dibujarla
  const pags = idx.map(i => src.getPage(i)), info = [];
  const cajas = pags.map(p => {
    const cb = p.getCropBox(), giro = ((p.getRotation().angle % 360) + 360) % 360;
    info.push({ vw: giro % 180 ? cb.height : cb.width, vh: giro % 180 ? cb.width : cb.height, giro });
    return { left: cb.x, bottom: cb.y, right: cb.x + cb.width, top: cb.y + cb.height };
  });
  new Set(pags).forEach(p => prepararParaIncrustar(L, src, p));
  const emb = await out.embedPages(pags, cajas);
  // lista de hojas: cada una es la lista de páginas de sus celdas (null = vacía)
  const hojas = [];
  if (folleto) ordenFolleto(pags.length).forEach(cara => hojas.push(cara));
  else for (let i = 0; i < pags.length; i += g.cols * g.rows) hojas.push(Array.from({ length: g.cols * g.rows }, (_, k) => (i + k < pags.length ? i + k : null)));
  hojas.forEach((cara, h) => {
    if (alAvanzar) alAvanzar(h + 1, hojas.length);
    const hoja = out.addPage([W, H]);
    cara.forEach((k, c) => { if (k != null) dibujarEnCelda(L, hoja, emb[k], info[k].vw, info[k].vh, info[k].giro, celdas[c]); });
  });
  return await out.save();
}

// ---------------------------------------------------------------- formulario (vista «imponer» de Convertir)
function formularioImponer(c) {
  botonVolverCv(c);
  const hay = selOrg.size > 0;
  c.insertAdjacentHTML("beforeend",
    `<h3 class="cv-sub">${eh(t("imTitulo"))}</h3><p class="nota">${eh(t("imAyuda"))}</p>` +
    campoCv("im-modo", "imModo", [["2", t("imN", 2)], ["4", t("imN", 4)], ["6", t("imN", 6)], ["9", t("imN", 9)], ["folleto", t("imFolleto")]], "4") +
    campoCv("im-hoja", "imHoja", [["a4", "A4"], ["carta", t("pcCarta")]], "a4") +
    campoCv("im-pags", "cvPaginas", [["todas", t("cvTodas")], ...(hay ? [["marcadas", t("cvMarcadas", selOrg.size)]] : [])], "todas") +
    `<p class="nota" id="im-nota"></p>` +
    `<div class="org-fila"><button id="im-crear" class="primario">${eh(t("cvCrear"))}</button></div>`);
  const nota = () => { $("im-nota").textContent = $("im-modo").value === "folleto" ? t("imNotaFolleto") : t("imNota"); };
  $("im-modo").onchange = nota; nota();
  $("im-crear").onclick = () => { contarUso("imponer"); crearImpuesto(); };
}

async function crearImpuesto() {
  if (!Visor.abierto() || !esPdf || ocupadoCv || ocupadoOrg) return;
  const n = Visor.total(), modo = $("im-modo").value, hoja = $("im-hoja").value;
  const idx = $("im-pags").value === "marcadas" ? marcadas().filter(i => i < n) : Array.from({ length: n }, (_, i) => i);
  if (!idx.length) { aviso(t("hdNingunaPag")); return; }
  ocupadoCv = true; ocupado(true);
  try {
    const L = await cargarPdfLib();
    const bytes = await imponerPdf(L, bytesDoc.slice(), idx, { modo, hoja }, (k, m) => progreso(t("cvPagX", k, m)));
    ocupado(false);
    const sufijo = modo === "folleto" ? t("imSufijoFolleto") : t("imSufijoN", modo);
    const ref = await Plataforma.guardarComo(nombreBase() + "_" + sufijo + ".pdf", bytes, "pdf");
    if (ref || Plataforma.nombre === "web") aviso(t("imHecho"));
  } catch (e) { aviso(t("cvError")); }
  finally { ocupadoCv = false; ocupado(false); }
}
