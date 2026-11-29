// Nata PDF: herramientas que actúan sobre varias páginas a la vez o sobre todo el documento:
//  · números de página, marca de agua, encabezado y pie, sellos (se colocan con el mecanismo de firmar.js),
//  · quitar todas las anotaciones y quitar páginas en blanco.
// Todo se escribe DENTRO del PDF con pdf-lib y siempre por editarDoc() (deshacer/rehacer, «sin guardar» y pestañas).
// Se carga después de convertir.js (usa campoCv, opcionesHtml, leerRef, pintarPagina…) y antes de app.js.
// Las vistas propias de cada una («subvistas») se abren dentro de la bandeja de Anotar o de Firmar, como «imágenes» y «comprimir» en Convertir.
"use strict";

const vistaGrupo = { anotar: null, firmar: null };   // subvista abierta en cada bandeja (null = su lista normal)
const MARGEN_PAG = 28;                                // pt de borde para números, encabezado y pie
const COLORES_MARCA = { gris: [0.5, 0.5, 0.5], rojo: [0.8, 0.12, 0.15], azul: [0.15, 0.35, 0.8], verde: [0.1, 0.55, 0.25], negro: [0.14, 0.12, 0.19] };
const NOMBRE_COLOR = { gris: "hdCGris", rojo: "anC_rojo", azul: "anC_azul", verde: "anC_verde", negro: "anC_negro" };
// sellos ya hechos: clave del texto + color
const SELLOS = [["hdS_pagado", "verde"], ["hdS_aprobado", "verde"], ["hdS_rechazado", "rojo"], ["hdS_recibido", "azul"],
  ["hdS_copia", "azul"], ["hdS_borrador", "gris"], ["hdS_confidencial", "rojo"]];
let marcaImg = null;                                   // imagen elegida para la marca de agua: {nombre, bytes}

// ---------------------------------------------------------------- vistas dentro de las bandejas
const hdSub = (id, nombre) => `<h3 class="cv-sub">${eh(t(nombre))}</h3>`;
const hdTit = clave => `<h3 class="ap-tit">${eh(t(clave))}</h3>`;
function botonVolverVista(c, grupo) {
  c.insertAdjacentHTML("beforeend", `<div class="org-fila"><button id="hd-volver">‹ ${eh(t("volver"))}</button></div>`);
  $("hd-volver").onclick = () => { vistaGrupo[grupo] = null; abrirGrupo(grupo); };
}
/** Abre una subvista de una bandeja (los botones de la lista la usan; HERRAMIENTAS lo hace desde app.js). */
function abrirVista(grupo, vista) { vistaGrupo[grupo] = vista; abrirGrupo(grupo); }
/** Rellena la bandeja con la subvista que toque. Devuelve true si había una. */
function rellenarVistaGrupo(grupo, c) {
  const v = vistaGrupo[grupo];
  if (!v) return false;
  const f = { marca: formularioMarca, numeros: formularioNumeros, encabezado: formularioEncabezado, sellos: formularioSellos }[v];
  if (!f) { vistaGrupo[grupo] = null; return false; }
  botonVolverVista(c, grupo);
  f(c);
  return true;
}

// ---------------------------------------------------------------- campos comunes
const campoTexto = (id, clave, valor, tipo = "text") =>
  `<label class="cv-campo"><span>${eh(t(clave))}</span><input id="${id}" type="${tipo}" value="${eh(valor)}"></label>`;
/** «Páginas»: todas, las marcadas en Organizar o un rango. */
function campoPaginas(pre) {
  return campoCv(pre + "-pags", "cvPaginas", [["todas", t("cvTodas")], ...(selOrg.size ? [["marcadas", t("cvMarcadas", selOrg.size)]] : []), ["rango", t("cvRango")]], "todas") +
    `<input class="texto" id="${pre}-rango" type="text" placeholder="${eh(t("cvRangoPH"))}" hidden>`;
}
function enlazarPaginas(pre) {
  const aj = () => { $(pre + "-rango").hidden = $(pre + "-pags").value !== "rango"; };
  $(pre + "-pags").onchange = aj; aj();
}
/** Índices de las páginas elegidas (o null si el rango no vale). */
function leerPaginas(pre) {
  const n = Visor.total(), modo = $(pre + "-pags").value;
  if (modo === "todas") return Array.from({ length: n }, (_, i) => i);
  if (modo === "marcadas") return marcadas().filter(i => i < n);
  const partes = leerRangos($(pre + "-rango").value, n);
  if (!partes) { aviso(t("orgRangoMal", n)); return null; }
  return Array.from(new Set(partes.flat())).sort((a, b) => a - b);
}
const limpiaLinea = s => String(s).replace(/[\r\n\t]+/g, " ").trim();
/** ¿La fuente estándar (WinAnsi) puede escribir este texto? */
function admite(font, txt) { try { font.widthOfTextAtSize(txt, 10); return true; } catch (e) { return false; } }
const colorPdf = (L, nombre) => { const c = COLORES_MARCA[nombre] || COLORES_MARCA.negro; return L.rgb(c[0], c[1], c[2]); };

/**
 * Escribe un texto TAL COMO SE VE la página (derecho aunque la página esté girada o con CropBox).
 * (u, v): punto de anclaje en la página vista (u desde la izquierda, v desde arriba, en pt), a la altura del centro de las minúsculas.
 * alin: 0 = el texto empieza en el punto, 0,5 = centrado, 1 = termina en el punto. grados: giro visual en sentido contrario al reloj.
 */
function textoVisto(pagina, L, font, txt, size, u, v, alin, grados, color, opacidad) {
  const { aPdf, giro } = conversorPagina(pagina);
  const w = font.widthOfTextAtSize(txt, size), a = grados * Math.PI / 180;
  const dx = Math.cos(a), dy = -Math.sin(a), ux = -Math.sin(a), uy = -Math.cos(a);   // dirección del texto y su «arriba», en la página vista
  const [x, y] = aPdf(u - dx * w * alin - ux * 0.33 * size, v - dy * w * alin - uy * 0.33 * size);   // línea base: 0,33 del cuerpo por debajo del centro
  const op = { x, y, size, font, color, rotate: L.degrees(giro + grados) };
  if (opacidad != null && opacidad < 1) op.opacity = opacidad;
  pagina.drawText(txt, op);
}

/** Lo común a números, marca y encabezado: valida las páginas y hace el cambio con una sola editarDoc. */
async function aplicarEnPaginas(pre, uso, tarea) {
  const idx = leerPaginas(pre);
  if (!idx) return;
  if (!idx.length) { aviso(t("hdNingunaPag")); return; }
  contarUso(uso);
  const ok = await editarDoc((d, L) => tarea(d, L, idx));
  if (ok) aviso(t("hdAplicadoN", idx.length));
}

// ---------------------------------------------------------------- números de página
function formularioNumeros(c) {
  c.insertAdjacentHTML("beforeend",
    hdSub("n", "hdNumeros") +
    campoCv("nm-vert", "hdPosVert", [["abajo", t("hdAbajo")], ["arriba", t("hdArriba")]], "abajo") +
    campoCv("nm-hor", "hdPosHor", [["izq", t("hdIzq")], ["centro", t("hdCentro")], ["der", t("hdDer")]], "centro") +
    campoCv("nm-fmt", "hdFormato", [["1", "1"], ["1/N", "1 / N"], ["pagina", t("paginaDe", 1, "N")]], "1") +
    campoTexto("nm-ini", "hdInicial", "1", "number") +
    campoCv("nm-tam", "hdTamLetra", [["8", "8"], ["10", "10"], ["12", "12"], ["14", "14"], ["18", "18"]], "10") +
    campoPaginas("nm") +
    `<div class="org-fila"><button id="nm-ir" class="primario">${eh(t("hdAplicar"))}</button></div>`);
  enlazarPaginas("nm");
  $("nm-ir").onclick = ponerNumeros;
}

function ponerNumeros() {
  const vert = $("nm-vert").value, hor = $("nm-hor").value, fmt = $("nm-fmt").value, tam = +$("nm-tam").value;
  const ini = Math.max(-9999, Math.min(99999, parseInt($("nm-ini").value, 10) || 0));
  const total = Visor.total();
  aplicarEnPaginas("nm", "numeros", async (d, L, idx) => {
    const font = await d.embedFont(L.StandardFonts.Helvetica), color = colorPdf(L, "negro");
    const ultimo = ini + total - 1;   // el número de la primera página del documento es el inicial
    for (const i of idx) {
      const n = ini + i, txt = fmt === "1" ? String(n) : fmt === "1/N" ? `${n} / ${ultimo}` : t("paginaDe", n, ultimo);
      if (!admite(font, txt)) { aviso(t("firCaracteres")); return false; }
      const p = d.getPage(i), { vw, vh } = conversorPagina(p);
      const u = hor === "izq" ? MARGEN_PAG : hor === "der" ? vw - MARGEN_PAG : vw / 2;
      const v = vert === "arriba" ? MARGEN_PAG * 0.8 + tam * 0.5 : vh - MARGEN_PAG * 0.8 - tam * 0.5;
      textoVisto(p, L, font, txt, tam, u, v, hor === "izq" ? 0 : hor === "der" ? 1 : 0.5, 0, color);
    }
  });
}

// ---------------------------------------------------------------- marca de agua
function formularioMarca(c) {
  const colores = Object.keys(COLORES_MARCA).map(k => [k, t(NOMBRE_COLOR[k])]);
  const opac = [["0.15", "15 %"], ["0.3", "30 %"], ["0.5", "50 %"], ["0.75", "75 %"], ["1", "100 %"]];
  c.insertAdjacentHTML("beforeend",
    hdSub("m", "hdMarcaAgua") +
    campoCv("mk-tipo", "hdTipo", [["texto", t("hdMTexto")], ["imagen", t("hdMImagen")]], "texto") +
    `<div id="mk-t">` +
      campoTexto("mk-texto", "hdTextoMarca", t("hdS_borrador")) +
      campoCv("mk-tam", "hdTamano", [["48", t("hdPeq")], ["80", t("hdMed")], ["120", t("hdGra")]], "80") +
      campoCv("mk-color", "hdColor", colores, "gris") +
      campoCv("mk-orient", "hdOrient", [["diag", t("hdDiagonal")], ["recta", t("hdRecta")]], "diag") +
      campoCv("mk-opac", "hdOpacidad", opac, "0.3") +
    `</div><div id="mk-i">` +
      `<div class="org-fila"><button id="mk-elegir">${eh(t("hdElegirImg"))}</button></div>` +
      `<p class="nota" id="mk-nombre">${eh(marcaImg ? marcaImg.nombre : t("hdSinImg"))}</p>` +
      campoCv("mk-pct", "hdTamImg", [["25", "25 %"], ["40", "40 %"], ["60", "60 %"], ["80", "80 %"], ["100", "100 %"]], "60") +
      campoCv("mk-opac2", "hdOpacidad", opac, "0.3") +
    `</div>` +
    campoPaginas("mk") +
    `<div class="org-fila"><button id="mk-ir" class="primario">${eh(t("hdAplicar"))}</button></div>`);
  enlazarPaginas("mk");
  const ajustar = () => { const img = $("mk-tipo").value === "imagen"; $("mk-t").hidden = img; $("mk-i").hidden = !img; };
  $("mk-tipo").onchange = ajustar; ajustar();
  $("mk-elegir").onclick = elegirImagenMarca;
  $("mk-ir").onclick = ponerMarca;
}

async function elegirImagenMarca() {
  let el;
  try { const l = await Plataforma.elegirArchivos({ multiple: false, tipos: ["image/png", "image/jpeg"] }); el = l && l[0]; }   // como «Unir varios PDF»
  catch (e) { aviso(t("errAbrir")); return; }
  if (!el) return;
  try {
    const bytes = await leerRef(el);
    const esPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47;
    marcaImg = { nombre: el.nombre || "", bytes, png: esPng };
    if ($("mk-nombre")) $("mk-nombre").textContent = marcaImg.nombre || t("hdMImagen");
  } catch (e) { aviso(t("hdImgMal")); }
}

async function ponerMarca() {
  const imagen = $("mk-tipo").value === "imagen";
  if (imagen && !marcaImg) { aviso(t("hdSinImg")); return; }
  const texto = limpiaLinea($("mk-texto").value);
  if (!imagen && !texto) { aviso(t("hdFaltaTexto")); return; }
  const tam = +$("mk-tam").value, color = $("mk-color").value, diag = $("mk-orient").value === "diag";
  const opac = +(imagen ? $("mk-opac2") : $("mk-opac")).value, pct = +$("mk-pct").value / 100;
  let datos = null;   // imagen lista para pdf-lib: PNG tal cual; lo demás (JPG, con su giro EXIF) pasa por el lienzo y sale como JPG
  if (imagen) {
    try { datos = marcaImg.png ? { bytes: marcaImg.bytes, png: true } : { bytes: (await imagenPorCanvas(marcaImg.bytes)).bytes, png: false }; }
    catch (e) { aviso(t("hdImgMal")); return; }
  }
  aplicarEnPaginas("mk", "marcaagua", async (d, L, idx) => {
    if (imagen) {
      let img;
      try { img = datos.png ? await d.embedPng(datos.bytes) : await d.embedJpg(datos.bytes); } catch (e) { aviso(t("hdImgMal")); return false; }
      for (const i of idx) {
        const p = d.getPage(i), { aPdf, vw, vh, giro } = conversorPagina(p);
        let w = pct * vw, h = w * img.height / img.width;
        if (h > 0.95 * vh) { h = 0.95 * vh; w = h * img.width / img.height; }
        const [x, y] = aPdf((vw - w) / 2, (vh + h) / 2);   // esquina inferior izquierda tal como se ve
        p.drawImage(img, { x, y, width: w, height: h, rotate: L.degrees(giro), opacity: opac });
      }
      return;
    }
    const font = await d.embedFont(L.StandardFonts.HelveticaBold), col = colorPdf(L, color);
    if (!admite(font, texto)) { aviso(t("firCaracteres")); return false; }
    for (const i of idx) {
      const p = d.getPage(i), { vw, vh } = conversorPagina(p);
      let size = tam;
      const maxAncho = diag ? 0.85 * Math.min(vw, vh) * Math.SQRT2 : 0.9 * vw;   // que quepa en la página
      const w = font.widthOfTextAtSize(texto, size);
      if (w > maxAncho) size = size * maxAncho / w;
      textoVisto(p, L, font, texto, size, vw / 2, vh / 2, 0.5, diag ? 45 : 0, col, opac);
    }
  });
}

// ---------------------------------------------------------------- encabezado y pie
function formularioEncabezado(c) {
  const fila = pre => `<div class="org-fila"><input class="texto" id="${pre}-i" type="text" placeholder="${eh(t("hdIzq"))}">` +
    `<input class="texto" id="${pre}-c" type="text" placeholder="${eh(t("hdCentro"))}"><input class="texto" id="${pre}-d" type="text" placeholder="${eh(t("hdDer"))}"></div>`;
  c.insertAdjacentHTML("beforeend",
    hdSub("e", "hdEncab") +
    `<p class="nota"><b>${eh(t("hdEncabezado"))}</b></p>` + fila("ec-a") +
    `<p class="nota"><b>${eh(t("hdPie"))}</b></p>` + fila("ec-b") +
    `<p class="nota">${eh(t("hdComodines"))}</p>` +
    campoCv("ec-tam", "hdTamLetra", [["8", "8"], ["10", "10"], ["12", "12"], ["14", "14"]], "10") +
    campoPaginas("ec") +
    `<div class="org-fila"><button id="ec-ir" class="primario">${eh(t("hdAplicar"))}</button></div>`);
  enlazarPaginas("ec");
  $("ec-ir").onclick = ponerEncabezado;
}

function ponerEncabezado() {
  const val = id => limpiaLinea($(id).value);
  const textos = { arriba: [val("ec-a-i"), val("ec-a-c"), val("ec-a-d")], abajo: [val("ec-b-i"), val("ec-b-c"), val("ec-b-d")] };
  if (![...textos.arriba, ...textos.abajo].some(Boolean)) { aviso(t("hdEncVacio")); return; }
  const tam = +$("ec-tam").value, total = Visor.total(), fecha = fechaHoy(), nombre = nombreBase();
  aplicarEnPaginas("ec", "encabezado", async (d, L, idx) => {
    const font = await d.embedFont(L.StandardFonts.Helvetica), color = colorPdf(L, "negro");
    for (const i of idx) {
      const p = d.getPage(i), { vw, vh } = conversorPagina(p);
      for (const [lado, v] of [["arriba", MARGEN_PAG * 0.8 + tam * 0.5], ["abajo", vh - MARGEN_PAG * 0.8 - tam * 0.5]]) {
        for (let k = 0; k < 3; k++) {
          const plantilla = textos[lado][k];
          if (!plantilla) continue;
          const txt = plantilla.split("{pagina}").join(i + 1).split("{total}").join(total).split("{fecha}").join(fecha).split("{nombre}").join(nombre);
          if (!admite(font, txt)) { aviso(t("firCaracteres")); return false; }
          textoVisto(p, L, font, txt, tam, k === 0 ? MARGEN_PAG : k === 2 ? vw - MARGEN_PAG : vw / 2, v, k === 0 ? 0 : k === 2 ? 1 : 0.5, 0, color);
        }
      }
    }
  });
}

// ---------------------------------------------------------------- sellos
function formularioSellos(c) {
  const colores = Object.keys(COLORES_MARCA).filter(k => k !== "negro").map(k => [k, t(NOMBRE_COLOR[k])]);
  c.insertAdjacentHTML("beforeend",
    hdSub("s", "hdSellos") + `<p class="nota">${eh(t("hdSelloAyuda"))}</p>` +
    `<div class="hd-sellos">` + SELLOS.map(([k, col], n) => {
      const [r, g, b] = COLORES_MARCA[col];
      return `<button data-s="${n}" style="color:rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})">${eh(t(k).toUpperCase())}</button>`;
    }).join("") + `</div>` +
    `<p class="nota"><b>${eh(t("hdSelloPropio"))}</b></p>` +
    `<input class="texto" id="sl-texto" type="text" maxlength="30" placeholder="${eh(t("hdSelloTexto"))}">` +
    campoCv("sl-color", "hdColor", colores, "rojo") +
    `<div class="org-fila"><button id="sl-poner" class="primario">${eh(t("hdColocar"))}</button></div>`);
  c.querySelectorAll("[data-s]").forEach(b => b.onclick = () => {
    const [k, col] = SELLOS[+b.dataset.s];
    contarUso("sellos"); empezarColocar({ tipo: "sello", texto: t(k).toUpperCase(), color: COLORES_MARCA[col] });
  });
  $("sl-poner").onclick = () => {
    const tx = limpiaLinea($("sl-texto").value).toUpperCase();
    if (!tx) { aviso(t("firSinTexto")); return; }
    contarUso("sellos"); empezarColocar({ tipo: "sello", texto: tx, color: COLORES_MARCA[$("sl-color").value] });
  };
}

/** Relación ancho/alto de un sello con ese texto (el recuadro mide 1,9 veces el cuerpo de letra de alto). Lanza error si la fuente no admite el texto. */
const ALTO_SELLO = 1.9, MARGEN_SELLO = 1.2;
async function proporcionSello(texto) {
  const L = await cargarPdfLib();
  const dd = await L.PDFDocument.create(), f = await dd.embedFont(L.StandardFonts.HelveticaBold);
  return (f.widthOfTextAtSize(texto, 100) + MARGEN_SELLO * 100) / (ALTO_SELLO * 100);
}

/** Camino de un rectángulo con las esquinas redondeadas (SVG, origen arriba a la izquierda, y hacia abajo). */
function rectRedondo(w, h, r) {
  const k = r * 0.5523;
  return `M${r},0 L${w - r},0 C${w - r + k},0 ${w},${r - k} ${w},${r} L${w},${h - r} C${w},${h - r + k} ${w - r + k},${h} ${w - r},${h} ` +
    `L${r},${h} C${r - k},${h} 0,${h - r + k} 0,${h - r} L0,${r} C0,${r - k} ${r - k},0 ${r},0 Z`;
}
/** Lo llama firmar.js al fijar un sello: (u, v, w, h) es el recuadro tal como se ve, en pt de la página. */
async function dibujarSello(d, L, pagina, u, v, w, h, item) {
  const { aPdf, giro } = conversorPagina(pagina);
  const font = await d.embedFont(L.StandardFonts.HelveticaBold), col = L.rgb(item.color[0], item.color[1], item.color[2]);
  const s = h / ALTO_SELLO, grosor = s * 0.09, m = grosor / 2;
  // drawSvgPath pone el origen del camino (arriba a la izquierda, y hacia abajo) en (x, y) y lo gira con «rotate»:
  // se parte de la esquina superior izquierda vista y se mete medio grosor hacia dentro para que el borde no se salga del recuadro
  const a = giro * Math.PI / 180, [x0, y0] = aPdf(u, v);
  const x = x0 + m * Math.cos(a) + m * Math.sin(a), y = y0 + m * Math.sin(a) - m * Math.cos(a);
  pagina.drawSvgPath(rectRedondo(w - grosor, h - grosor, s * 0.35), { x, y, rotate: L.degrees(giro), borderColor: col, borderWidth: grosor });
  textoVisto(pagina, L, font, item.texto, s, u + w / 2, v + h / 2, 0.5, 0, col);
}

// ---------------------------------------------------------------- quitar todas las anotaciones
async function quitarAnotaciones() {
  if (!Visor.abierto() || !esPdf || ocupadoOrg) return;
  const r = await dialogo({ titulo: t("hdLimpiarTitulo"), texto: t("hdLimpiarTexto"),
    botones: [{ texto: t("cancelar"), valor: null }, { texto: t("hdQuitar"), valor: "ok", clase: "peligro" }] });
  if (r.boton !== "ok") return;
  if (window.vaciarAnotar) await window.vaciarAnotar();   // un trazo a medias se escribe antes, para que también se quite
  contarUso("quitaranot");
  let quitadas = 0;
  const ok = await editarDoc((d, L) => {
    const N = n => L.PDFName.of(n);
    d.getPages().forEach(p => {
      const arr = p.node.lookupMaybe(N("Annots"), L.PDFArray);
      if (!arr) return;
      for (let k = arr.size() - 1; k >= 0; k--) {
        const dic = arr.lookupMaybe(k, L.PDFDict), st = dic && dic.lookupMaybe(N("Subtype"), L.PDFName), sub = st ? st.decodeText() : "";
        if (sub === "Link" || sub === "Widget") continue;   // enlaces y campos de formulario se quedan
        const ref = arr.get(k);
        arr.remove(k); quitadas++;
        if (ref instanceof L.PDFRef) d.context.delete(ref);   // la ventanita (/Popup) y las respuestas son entradas propias de /Annots: caen en la misma pasada
        const ap = dic && dic.lookupMaybe(N("AP"), L.PDFDict);
        if (ap) ["N", "D", "R"].forEach(x => { const rr = ap.get(N(x)); if (rr instanceof L.PDFRef) d.context.delete(rr); });   // su apariencia, para que no quede suelta
      }
      if (!arr.size()) p.node.delete(N("Annots"));
    });
    if (!quitadas) return false;
  });
  if (ok) { if (window.olvidarAnotaciones) window.olvidarAnotaciones(); aviso(t("hdLimpiado")); }
  else if (!quitadas) aviso(t("hdLimpiarNada"));
}

// ---------------------------------------------------------------- quitar páginas en blanco
/** ¿Está en blanco? Se ignora una franja del 3 % en los bordes (sombras de escáner) y se cuentan los píxeles claramente no blancos:
 *  una página con una sola línea de texto tiene cientos; con solo un número de página suelto, unas decenas; una vacía o con motas, casi ninguno. */
function paginaEnBlanco(cv) {
  const w = cv.width, h = cv.height, mx = Math.round(w * 0.03), my = Math.round(h * 0.03);
  if (w - 2 * mx < 4 || h - 2 * my < 4) return false;
  const px = cv.getContext("2d").getImageData(mx, my, w - 2 * mx, h - 2 * my).data;
  let tinta = 0;
  for (let k = 0; k < px.length; k += 4) if (0.299 * px[k] + 0.587 * px[k + 1] + 0.114 * px[k + 2] < 225) tinta++;
  return tinta <= Math.max(4, (px.length / 4) * 0.00005);
}

async function buscarEnBlanco() {
  if (ocupadoCv || ocupadoOrg || !Visor.abierto() || !esPdf) return;
  ocupadoCv = true; ocupado(true);
  let d = null;
  const blancas = [];
  try {
    d = await abrirParaConvertir();
    for (let i = 0; i < d.numPages; i++) {
      progreso(t("cvPagX", i + 1, d.numPages));
      const { cv } = await pintarPagina(d, i, 36, false);
      if (paginaEnBlanco(cv)) blancas.push(i);
      soltar(cv);
    }
  } catch (e) { aviso(t("cvError")); return; }
  finally { ocupadoCv = false; ocupado(false); if (d) d.destroy(); }
  if (!blancas.length) { aviso(t("hdBlancoNinguna")); return; }
  selOrg = new Set(blancas);   // quedan marcadas en la cuadrícula para que se vean
  if ($("org-grid")) marcarTodoEnCuadricula();
  if (blancas.length >= Visor.total()) { aviso(t("hdBlancoTodas")); return; }
  const r = await dialogo({ titulo: t("hdBlancoTitulo"), texto: t("hdBlancoTexto", blancas.length),
    botones: [{ texto: t("cancelar"), valor: null }, { texto: t("borrar"), valor: "ok", clase: "peligro" }] });
  if (r.boton !== "ok") return;
  await editarDoc(doc2 => { blancas.slice().reverse().forEach(i => doc2.removePage(i)); return []; });
}
