// Nata PDF: herramientas que actúan sobre varias páginas a la vez o sobre todo el documento:
//  · números de página, numeración Bates, marca de agua, encabezado y pie, sellos (se colocan con el mecanismo de firmar.js),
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
  c.insertAdjacentHTML("beforeend", `<div class="org-fila"><button id="hd-volver" class="flecha-atras">${eh(t("volver"))}</button></div>`);
  $("hd-volver").onclick = () => {   // en el PC Anotar no tiene lista a la que volver: se cierra el panel
    vistaGrupo[grupo] = null;
    if (grupo === "anotar" && esAncho()) cerrarGrupo(); else abrirGrupo(grupo);
  };
}
/** En una subvista, arriba sale su nombre («Números de página», «Membrete»…) en vez del de la bandeja («Anotar»):
 *  su primer subtítulo pasa a ser el título (los demás subtítulos, si los hay, se quedan). */
function subirTituloVista(c) {
  const h2 = c.querySelector(":scope > h2"), sub = c.querySelector(".cv-sub");
  if (!h2 || !sub) return;
  h2.textContent = sub.textContent; sub.remove();
}
/** Abre una subvista de una bandeja (los botones de la lista la usan; HERRAMIENTAS lo hace desde app.js). */
function abrirVista(grupo, vista) { vistaGrupo[grupo] = vista; abrirGrupo(grupo); }
/** Rellena la bandeja con la subvista que toque. Devuelve true si había una. */
function rellenarVistaGrupo(grupo, c) {
  const v = vistaGrupo[grupo];
  if (!v) return false;
  const f = { marca: formularioMarca, numeros: formularioNumeros, bates: formularioBates, membrete: formularioMembrete, imagen: formularioPonerImagen, encabezado: formularioEncabezado, sellos: formularioSellos, proteger: formularioProteger, crearform: formularioCrearCampos, limpiar: c2 => Limpiar.formulario(c2), quitarmarca: c2 => QuitarMarca.formulario(c2) }[v];
  if (!f) { vistaGrupo[grupo] = null; return false; }
  botonVolverVista(c, grupo);
  f(c);
  subirTituloVista(c);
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
  // cambio suave: solo cambia el contenido de esas páginas, así el visor no se cierra ni se vuelve a encajar (sin parpadeo)
  // y deshacerlo tampoco; si no se puede hacer así, editarDoc lo vuelve a abrir como siempre, quedándose donde se mira
  const ok = await editarDoc((d, L) => tarea(d, L, idx), { suave: true, paginas: idx });
  if (ok) aviso(t("hdAplicadoN", idx.length));
  return ok ? idx : null;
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

// ---------------------------------------------------------------- numeración Bates
// Sello de expediente «ABC000001» en cada página: prefijo + número con ceros delante + sufijo, seguido en las páginas elegidas.
// Lo elegido se recuerda (nata.bates) y, con el siguiente número, el próximo PDF del expediente sigue la cuenta.
const BATES_CLAVE = "nata.bates";
const BATES_DEF = { pre: "", suf: "", ini: 1, cifras: 6, vert: "abajo", hor: "der", tam: 10, color: "negro", fondo: true, nombre: true };
const COLORES_BATES = ["negro", "rojo", "azul"];
function leerBates() { try { return { ...BATES_DEF, ...JSON.parse(localStorage.getItem(BATES_CLAVE) || "{}") }; } catch (e) { return { ...BATES_DEF }; } }
function guardarBates(b) { try { localStorage.setItem(BATES_CLAVE, JSON.stringify(b)); } catch (e) { /* sin almacenamiento */ } }
const textoBates = (b, n) => b.pre + String(n).padStart(b.cifras, "0") + b.suf;
/** Lo que pone ahora el formulario (sin validar). */
function formBates() {
  return { pre: limpiaLinea($("bt-pre").value), suf: limpiaLinea($("bt-suf").value),
    ini: Math.max(0, Math.min(99999999, parseInt($("bt-ini").value, 10) || 0)), cifras: +$("bt-cif").value,
    vert: $("bt-vert").value, hor: $("bt-hor").value, tam: +$("bt-tam").value, color: $("bt-col").value,
    fondo: $("bt-fondo").checked, nombre: $("bt-nombre").checked };
}
/** Nombre «ABC000001-ABC000045» de la última Bates de este documento, si sigue puesta (no se ha deshecho). */
function nombreBates() {
  const b = doc && doc.bates;
  if (!b || !bytesDoc) return null;
  return b.bytes === bytesDoc || hist.atras.some(f => f.bytes === b.bytes) ? b.nombre : null;
}
function formularioBates(c) {
  const b = leerBates();
  c.insertAdjacentHTML("beforeend",
    hdSub("b", "btTitulo") + `<p class="nota">${eh(t("btAyuda"))}</p>` +
    campoTexto("bt-pre", "btPrefijo", b.pre) + campoTexto("bt-suf", "btSufijo", b.suf) +
    campoTexto("bt-ini", "btInicial", String(b.ini), "number") +
    campoCv("bt-cif", "btCifras", [3, 4, 5, 6, 7, 8].map(n => [String(n), String(n)]), String(b.cifras)) +
    `<p class="nota bt-muestra" id="bt-muestra"></p>` +
    campoCv("bt-vert", "hdPosVert", [["abajo", t("hdAbajo")], ["arriba", t("hdArriba")]], b.vert) +
    campoCv("bt-hor", "hdPosHor", [["izq", t("hdIzq")], ["centro", t("hdCentro")], ["der", t("hdDer")]], b.hor) +
    campoCv("bt-tam", "hdTamLetra", [["8", "8"], ["10", "10"], ["12", "12"], ["14", "14"]], String(b.tam)) +
    campoCv("bt-col", "hdColor", COLORES_BATES.map(k => [k, t(NOMBRE_COLOR[k])]), b.color) +
    interruptor("bt-fondo", "btFondo", b.fondo) + interruptor("bt-nombre", "btNombre", b.nombre) +
    campoPaginas("bt") +
    `<div class="org-fila"><button id="bt-ir" class="primario">${eh(t("hdAplicar"))}</button></div>`);
  $("bt-ini").min = "0";
  $("bt-pre").maxLength = $("bt-suf").maxLength = 20;
  enlazarPaginas("bt");
  const muestra = () => {   // «Quedará: ABC000001 … ABC000045», con las páginas que toquen ahora
    const f = formBates(), modo = $("bt-pags").value;
    let n = modo === "todas" ? Visor.total() : modo === "marcadas" ? marcadas().filter(i => i < Visor.total()).length : null;
    if (modo === "rango") { const p = leerRangos($("bt-rango").value, Visor.total()); n = p ? new Set(p.flat()).size : null; }
    $("bt-muestra").textContent = n ? t("btMuestra", textoBates(f, f.ini), textoBates(f, f.ini + n - 1)) : t("btMuestra1", textoBates(f, f.ini));
  };
  ["bt-pre", "bt-suf", "bt-ini", "bt-cif", "bt-pags", "bt-rango"].forEach(id => $(id).addEventListener("input", muestra));
  $("bt-pags").addEventListener("change", muestra);
  muestra();
  $("bt-ir").onclick = ponerBates;
}

async function ponerBates() {
  const b = formBates(), col = COLORES_MARCA[b.color] || COLORES_MARCA.negro;
  if (String(b.ini + Visor.total()).length > 9) { aviso(t("btGrande")); return; }
  const hecho = await aplicarEnPaginas("bt", "bates", async (d, L, idx) => {
    const font = await d.embedFont(L.StandardFonts.Helvetica), color = L.rgb(col[0], col[1], col[2]), blanco = L.rgb(1, 1, 1);
    const pad = b.tam * 0.35, alto = b.tam * 1.25;
    for (let k = 0; k < idx.length; k++) {
      const txt = textoBates(b, b.ini + k);
      if (!admite(font, txt)) { aviso(t("firCaracteres")); return false; }
      const p = d.getPage(idx[k]), { aPdf, vw, vh, giro } = conversorPagina(p), w = font.widthOfTextAtSize(txt, b.tam);
      const alin = b.hor === "izq" ? 0 : b.hor === "der" ? 1 : 0.5;
      const u = b.hor === "izq" ? MARGEN_PAG : b.hor === "der" ? vw - MARGEN_PAG : vw / 2;
      const v = b.vert === "arriba" ? MARGEN_PAG * 0.8 + b.tam * 0.5 : vh - MARGEN_PAG * 0.8 - b.tam * 0.5;
      if (b.fondo) {   // recuadro blanco detrás, tal como se ve la página (drawSvgPath: origen arriba a la izquierda, girado con la página)
        const u0 = u - w * alin - pad, v0 = v - alto / 2, [x, y] = aPdf(u0, v0);
        p.drawSvgPath(`M0,0 L${w + 2 * pad},0 L${w + 2 * pad},${alto} L0,${alto} Z`, { x, y, rotate: L.degrees(giro), color: blanco });
      }
      textoVisto(p, L, font, txt, b.tam, u, v, alin, 0, color);
    }
  });
  if (!hecho) return;
  const primero = textoBates(b, b.ini), ultimo = textoBates(b, b.ini + hecho.length - 1), siguiente = b.ini + hecho.length;
  guardarBates({ ...b, ini: siguiente });   // el próximo PDF del expediente empieza donde acaba este
  doc.bates = b.nombre ? { nombre: hecho.length > 1 ? primero + "-" + ultimo : primero, bytes: bytesDoc } : null;
  aviso(t("btHecho", primero, ultimo, textoBates(b, siguiente)));
  $("bt-ini").value = String(siguiente);   // por si se numera otro PDF sin cerrar la bandeja
  $("bt-ini").dispatchEvent(new Event("input"));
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
/** Lo llama firmar.js al fijar un sello: (u, v, w, h) es el recuadro tal como se ve, en pt de la página.
 *  El sello es una anotación /Stamp (no se mezcla con el contenido de la página): «Quitar anotaciones» lo quita, Anotar lo puede
 *  seleccionar, mover o borrar, y los demás lectores lo muestran como sello. Su apariencia se escribe en coordenadas de la página
 *  (BBox = Rect, como las de anotar.js) y ya girada como la página, para que se vea derecho. */
async function dibujarSello(d, L, pagina, u, v, w, h, item) {
  const { aPdf } = conversorPagina(pagina), ctx = d.context, N = n => L.PDFName.of(n), r3 = x => +(+x).toFixed(3);
  const font = await d.embedFont(L.StandardFonts.HelveticaBold);
  const s = h / ALTO_SELLO, grosor = s * 0.09, m = grosor / 2;
  // ejes locales del recuadro: origen abajo a la izquierda tal como se ve, x a la derecha, y hacia arriba
  const o = aPdf(u, v + h), ex = aPdf(u + 1, v + h), ey = aPdf(u, v + h - 1);
  const cm = [ex[0] - o[0], ex[1] - o[1], ey[0] - o[0], ey[1] - o[1], o[0], o[1]].map(r3).join(" ");
  const [cr, cg, cb] = item.color.map(r3), tw = font.widthOfTextAtSize(item.texto, s);
  // borde: el camino de rectRedondo (origen arriba, y hacia abajo; es simétrico, así que vale igual con la y hacia arriba)
  // pasado a operadores PDF y metido medio grosor hacia dentro para que el trazo no se salga del recuadro
  const OP = { M: [1, "m"], L: [1, "l"], C: [3, "c"] }, piezas = rectRedondo(w - grosor, h - grosor, s * 0.35).match(/[MLCZ]|-?[\d.]+(?:e-?\d+)?/g);
  let ops = "";
  for (let k = 0; k < piezas.length;) {
    const c = piezas[k++];
    if (c === "Z") { ops += "h "; continue; }
    for (let n = 0; n < OP[c][0]; n++, k += 2) ops += r3(+piezas[k] + m) + " " + r3(+piezas[k + 1] + m) + " ";
    ops += OP[c][1] + " ";
  }
  const cont = `q ${cm} cm\n${cr} ${cg} ${cb} RG ${r3(grosor)} w ${ops}S\n` +
    `BT /NataHB ${r3(s)} Tf ${cr} ${cg} ${cb} rg ${r3(w / 2 - tw / 2)} ${r3(h / 2 - 0.33 * s)} Td ${font.encodeText(item.texto).toString()} Tj ET\nQ`;
  const esq = [aPdf(u, v), aPdf(u + w, v + h)];
  const rect = [Math.min(esq[0][0], esq[1][0]), Math.min(esq[0][1], esq[1][1]), Math.max(esq[0][0], esq[1][0]), Math.max(esq[0][1], esq[1][1])].map(r3);
  const ap = ctx.register(ctx.stream(cont, { Type: "XObject", Subtype: "Form", BBox: rect, Resources: { Font: { NataHB: font.ref } } }));
  const fecha = new Date(), dd = n => String(n).padStart(2, "0");
  const dic = ctx.obj({
    Type: "Annot", Subtype: "Stamp", Rect: rect, F: 4, Name: "Draft",
    NM: L.PDFString.of("nata-sello-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)), T: L.PDFString.of("Nata PDF"),
    M: L.PDFString.of(`D:${fecha.getUTCFullYear()}${dd(fecha.getUTCMonth() + 1)}${dd(fecha.getUTCDate())}${dd(fecha.getUTCHours())}${dd(fecha.getUTCMinutes())}${dd(fecha.getUTCSeconds())}Z`),
    Contents: L.PDFHexString.fromText(item.texto), C: [cr, cg, cb], CA: 1, P: pagina.ref, AP: { N: ap }
  });
  let a = pagina.node.lookupMaybe(N("Annots"), L.PDFArray);
  if (!a) { a = ctx.obj([]); pagina.node.set(N("Annots"), a); }
  a.push(ctx.register(dic));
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
    });   // la lista /Annots se queda aunque esté vacía: pdf-lib la necesita para poner campos o anotaciones después
    if (!quitadas) return false;
  }, { suave: true });   // no cambia páginas ni tamaños: el visor repinta sin parpadeo y sin moverse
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

// ---------------------------------------------------------------- caja de diálogo con contenido propio (móvil y botones de Organizar)
/** Abre la caja de abajo con un título y un contenido que rellena «rellenar(contenedor, cerrar)». Devuelve la función que la cierra. */
function abrirCaja(titulo, rellenar) {
  const caja = $("caja-dialogo"); caja.className = "caja";
  caja.innerHTML = `<h2>${eh(titulo)}</h2><div id="caja-cont" class="caja-cont"></div><div class="botones"><button id="caja-cerrar">${eh(t("cerrar"))}</button></div>`;
  const cerrar = () => { $("dialogo").hidden = true; cierraDialogo = null; };
  $("caja-cerrar").onclick = cerrar;
  $("dialogo").onclick = e => { if (e.target === $("dialogo")) cerrar(); };
  cierraDialogo = cerrar;
  $("dialogo").hidden = false;
  rellenar($("caja-cont"), cerrar);
  return cerrar;
}
const infoDocumento = async () => { const d = Visor.documento(); if (!d) return {}; try { return (await d.getMetadata()).info || {}; } catch (e) { return {}; } };

// ---------------------------------------------------------------- datos del documento (título, autor, asunto y palabras clave)
/** Formulario de los datos del documento dentro de «c». info: el /Info que lee pdf.js. alTerminar: se llama tras guardar o borrar (opcional). */
function formularioDatos(c, info, alTerminar) {
  const campo = (id, clave, v) => `<label class="cv-campo"><span>${eh(t(clave))}</span><input id="${id}" type="text" value="${eh(v || "")}"></label>`;
  c.insertAdjacentHTML("beforeend",
    campo("dt-titulo", "dtTitulo", info.Title) + campo("dt-autor", "prAutor", info.Author) +
    campo("dt-asunto", "dtAsunto", info.Subject) + campo("dt-claves", "dtClaves", info.Keywords) +
    `<div class="org-fila"><button id="dt-guardar" class="primario">${eh(t("dtGuardar"))}</button></div>` +
    `<div class="org-fila"><button id="dt-borrar" class="peligro">${eh(t("dtBorrar"))}</button></div>`);
  $("dt-guardar").onclick = () => guardarDatos(alTerminar);
  $("dt-borrar").onclick = () => borrarDatos(alTerminar);
}

async function guardarDatos(alTerminar) {
  if (!Visor.abierto() || !esPdf || ocupadoOrg) return;
  const v = id => limpiaLinea($(id).value);
  const titulo = v("dt-titulo"), autor = v("dt-autor"), asunto = v("dt-asunto"), claves = v("dt-claves");
  contarUso("datos");
  const ok = await editarDoc(d => {
    d.setTitle(titulo); d.setAuthor(autor); d.setSubject(asunto);
    d.setKeywords(claves ? [claves] : []);   // el texto tal cual, sin partirlo
  }, { suave: true });   // solo datos: el visor no se reabre
  if (ok) { aviso(t("dtGuardado")); if (alTerminar) alTerminar(); }
}

/** Deja vacíos título, autor, asunto, palabras clave, creador, productor y fechas, y quita el XMP (/Metadata del catálogo). */
async function borrarDatos(alTerminar) {
  if (!Visor.abierto() || !esPdf || ocupadoOrg) return;
  const r = await dialogo({ titulo: t("dtBorrarTitulo"), texto: t("dtBorrarTexto"),
    botones: [{ texto: t("cancelar"), valor: null }, { texto: t("borrar"), valor: "ok", clase: "peligro" }] });
  if (r.boton !== "ok") return;
  contarUso("datos");
  const ok = await editarDoc((d, L) => {
    const N = n => L.PDFName.of(n), info = d.getInfoDict();
    ["Title", "Author", "Subject", "Keywords", "Creator", "Producer", "CreationDate", "ModDate"].forEach(k => info.delete(N(k)));
    const xmp = d.catalog.get(N("Metadata"));
    d.catalog.delete(N("Metadata"));
    if (xmp instanceof L.PDFRef) d.context.delete(xmp);
  }, { suave: true, entero: true });
  if (ok) { aviso(t("dtBorrado")); if (alTerminar) alTerminar(); }
}

/** Móvil (y botón de Organizar): propiedades del documento (lista informativa como la del PC) y debajo el formulario; con un PDF de solo lectura, solo la lista. */
async function abrirDatosCaja() {
  if (!Visor.abierto() || !esPdf) { aviso(t("orgSoloPdf")); return; }
  const lectura = !!soloLectura;   // proteger.js
  abrirCaja(t("pcProps"), (c, cerrar) => { VisorPc.pintarProps(c, () => cierraDialogo === cerrar, cerrar, lectura); });
}

/** Móvil: todas las anotaciones por página en una caja; tocar una cierra la caja y va a su página. */
function abrirComentariosCaja() {
  if (!Visor.abierto()) return;
  abrirCaja(t("pcComentarios"), (c, cerrar) => { VisorPc.pintarComentarios(c, () => cierraDialogo === cerrar, cerrar); });
}

// ---------------------------------------------------------------- igualar el tamaño de las páginas
const TAMANOS_IG = { a4: [595.28, 841.89], a5: [419.53, 595.28], carta: [612, 792] };   // pt

function formularioIgualar() {
  return campoCv("ig-tam", "igTamano", [["a4", "A4"], ["a5", "A5"], ["carta", t("pcCarta")], ["primera", t("igPrimera")]], "a4") +
    campoCv("ig-ori", "igOrient", [["auto", t("igAuto")], ["ver", t("igVert")], ["hor", t("igHor")]], "auto") +
    campoPaginas("ig") +
    `<p class="nota">${eh(t("igNota"))}</p>` +
    `<div class="org-fila"><button id="org-igualar" class="primario">${eh(t("igBoton"))}</button></div>`;
}

/**
 * Cada página se incrusta (embedPage) como objeto de formulario y se dibuja escalada y centrada dentro de la MISMA página,
 * que cambia de tamaño: así la página conserva su referencia y siguen valiendo los enlaces internos, el índice y los campos.
 * Sin rasterizar. Se tiene en cuenta la rotación y el CropBox (la caja visible).
 */
async function igualarTamano() {
  if (!Visor.abierto() || !esPdf || ocupadoOrg) return;
  const idx = leerPaginas("ig");
  if (!idx) return;
  if (!idx.length) { aviso(t("hdNingunaPag")); return; }
  const tam = $("ig-tam").value, ori = $("ig-ori").value;
  contarUso("igualar");
  let perdidas = 0;
  const ok = await editarDoc(async (d, L) => {
    const N = n => L.PDFName.of(n);
    let base = TAMANOS_IG[tam];
    if (!base) { const g = conversorPagina(d.getPage(0)); base = [g.vw, g.vh]; }
    const corto = Math.min(base[0], base[1]), largo = Math.max(base[0], base[1]);
    const num = (arr, k) => { const x = arr.lookup(k); return x && typeof x.asNumber === "function" ? x.asNumber() : 0; };
    for (const i of idx) {
      const p = d.getPage(i), { vw, vh, giro } = conversorPagina(p), cb = p.getCropBox();
      const horiz = ori === "auto" ? vw > vh : ori === "hor";
      const W = horiz ? largo : corto, H = horiz ? corto : largo;
      const s = Math.min(W / vw, H / vh), ou = (W - vw * s) / 2, ov = (H - vh * s) / 2;
      // punto del PDF viejo → punto visto (u desde la izquierda, v desde arriba) → punto del PDF nuevo (sin girar)
      const aNuevo = (x, y) => {
        x -= cb.x; y -= cb.y;
        const [u, v] = giro === 90 ? [y, x] : giro === 180 ? [cb.width - x, y] : giro === 270 ? [cb.height - y, cb.width - x] : [x, cb.height - y];
        return [ou + u * s, H - (ov + v * s)];
      };
      let emb = null;
      try { emb = await d.embedPage(p, { left: cb.x, bottom: cb.y, right: cb.x + cb.width, top: cb.y + cb.height }); await emb.embed(); }
      catch (e) { emb = null; }   // página sin contenido: solo cambia de tamaño
      // matriz de la página vieja (con su origen en el CropBox) a la nueva
      const o = aNuevo(cb.x, cb.y), ex = aNuevo(cb.x + 1, cb.y), ey = aNuevo(cb.x, cb.y + 1);
      const m = [ex[0] - o[0], ex[1] - o[1], ey[0] - o[0], ey[1] - o[1], o[0], o[1]].map(x => +x.toFixed(6));
      if (emb) {
        // en lista y con Font/ExtGState vacíos: pdf-lib ya preparó la página al leerla y los da por hechos (si faltan, el
        // siguiente cambio en el mismo documento, como una marca de agua o un campo, falla)
        p.node.set(N("Contents"), d.context.obj([d.context.register(d.context.stream(`q ${m.join(" ")} cm /NataP Do Q`))]));
        p.node.set(N("Resources"), d.context.obj({ XObject: { NataP: emb.ref }, Font: {}, ExtGState: {} }));
      } else p.node.delete(N("Contents"));
      p.setMediaBox(0, 0, W, H); p.setCropBox(0, 0, W, H);
      ["TrimBox", "BleedBox", "ArtBox", "Thumb"].forEach(k => p.node.delete(N(k)));
      p.setRotation(L.degrees(0));
      // anotaciones: en páginas sin girar se llevan todas con su geometría; en las giradas solo enlaces y campos (su apariencia no sabe girar)
      const arr = p.node.lookupMaybe(N("Annots"), L.PDFArray);
      if (arr) for (let k = arr.size() - 1; k >= 0; k--) {
        const ref = arr.get(k), dic = arr.lookupMaybe(k, L.PDFDict);
        if (!dic) continue;
        const st = dic.lookupMaybe(N("Subtype"), L.PDFName), sub = st ? st.decodeText() : "";
        const girada = giro !== 0;
        if (girada && sub !== "Link" && sub !== "Widget") {
          arr.remove(k); if (sub !== "Popup") perdidas++;
          if (ref instanceof L.PDFRef) d.context.delete(ref);
          continue;
        }
        const rect = dic.lookupMaybe(N("Rect"), L.PDFArray);
        if (rect && rect.size() >= 4) {
          const a = aNuevo(num(rect, 0), num(rect, 1)), b = aNuevo(num(rect, 2), num(rect, 3));
          dic.set(N("Rect"), d.context.obj([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]));
        }
        if (!girada) {   // puntos de resaltados, trazos, líneas y polígonos
          const llevar = lista => {
            const sal = [];
            for (let q = 0; q + 1 < lista.size(); q += 2) {
              const a = lista.lookup(q), b = lista.lookup(q + 1);
              if (!a || !b || typeof a.asNumber !== "function") return null;
              sal.push(...aNuevo(a.asNumber(), b.asNumber()));
            }
            return sal;
          };
          for (const clave of ["QuadPoints", "Vertices", "L", "CL"]) {
            const lista = dic.lookupMaybe(N(clave), L.PDFArray), sal = lista && llevar(lista);
            if (sal) dic.set(N(clave), d.context.obj(sal));
          }
          const ink = dic.lookupMaybe(N("InkList"), L.PDFArray);
          if (ink) {
            const trazos = [];
            for (let q = 0; q < ink.size(); q++) { const l = ink.lookupMaybe(q, L.PDFArray), sal = l && llevar(l); if (sal) trazos.push(sal); }
            dic.set(N("InkList"), d.context.obj(trazos));
          }
        }
      }
    }
  });
  if (ok) aviso(t("igHecho", idx.length) + (perdidas ? " " + t("igPierdeAnot", perdidas) : ""));
}

// ---------------------------------------------------------------- índice (marcadores, /Outlines): un nivel editable
// Se trabaja con la lista del primer nivel; cada marcador conserva sus hijos (First, Last y Count) al moverse.
/** Raíz del índice: {dic, ref}; con «crear» se hace una vacía si no hay. */
function raizIndice(d, L, crear) {
  const N = n => L.PDFName.of(n);
  let dic = d.catalog.lookupMaybe(N("Outlines"), L.PDFDict), ref = d.catalog.get(N("Outlines"));
  if (!dic && crear) { dic = d.context.obj({ Type: N("Outlines"), Count: 0 }); ref = null; }
  if (dic && !(ref instanceof L.PDFRef)) { ref = d.context.register(dic); d.catalog.set(N("Outlines"), ref); }
  return dic ? { dic, ref } : null;
}
/** Marcadores del primer nivel, en orden: [{ref, dic}]. */
function listaIndice(d, L, raiz) {
  const N = n => L.PDFName.of(n), out = [], vistos = new Set();
  let ref = raiz.dic.get(N("First"));
  while (ref instanceof L.PDFRef && !vistos.has(ref.toString())) {
    vistos.add(ref.toString());
    const dic = d.context.lookup(ref, L.PDFDict);
    if (!dic) break;
    out.push({ ref, dic }); ref = dic.get(N("Next"));
  }
  return out;
}
/** Vuelve a enlazar la lista (Parent, Prev, Next) y a escribir First, Last y Count de la raíz. Sin marcadores, quita el índice. */
function enlazarIndice(d, L, raiz, items) {
  const N = n => L.PDFName.of(n);
  if (!items.length) { d.catalog.delete(N("Outlines")); d.context.delete(raiz.ref); return; }
  let total = 0;
  items.forEach((it, k) => {
    it.dic.set(N("Parent"), raiz.ref);
    if (k > 0) it.dic.set(N("Prev"), items[k - 1].ref); else it.dic.delete(N("Prev"));
    if (k < items.length - 1) it.dic.set(N("Next"), items[k + 1].ref); else it.dic.delete(N("Next"));
    const c = it.dic.lookupMaybe(N("Count"), L.PDFNumber);
    total += 1 + (c && c.asNumber() > 0 ? c.asNumber() : 0);
  });
  raiz.dic.set(N("First"), items[0].ref); raiz.dic.set(N("Last"), items[items.length - 1].ref);
  raiz.dic.set(N("Count"), L.PDFNumber.of(total));
}
/** Borra del documento todos los descendientes de un marcador. */
function borrarHijosIndice(d, L, dic) {
  const N = n => L.PDFName.of(n);
  let ref = dic.get(N("First")); const vistos = new Set();
  while (ref instanceof L.PDFRef && !vistos.has(ref.toString())) {
    vistos.add(ref.toString());
    const h = d.context.lookup(ref, L.PDFDict);
    if (!h) break;
    const sig = h.get(N("Next"));
    borrarHijosIndice(d, L, h); d.context.delete(ref); ref = sig;
  }
}
/** Hace un cambio en la lista del primer nivel con una sola editarDoc: fn(items, d, L) la modifica a su sitio. */
function cambiarIndice(fn) {
  contarUso("indice");
  return editarDoc((d, L) => {
    const raiz = raizIndice(d, L, true), items = listaIndice(d, L, raiz);
    if (fn(items, d, L) === false) return false;
    enlazarIndice(d, L, raiz, items);
  }, { suave: true });   // el índice no cambia las páginas: sin reabrir (el panel se rehace solo)
}
const pedirNombreMarcador = (titulo, valor) => dialogo({ titulo, campo: { valor }, botones: [{ texto: t("cancelar"), valor: null }, { texto: t("aceptar"), valor: "ok", clase: "primario" }] });

/** Añade al final un marcador que lleva a la página que se está viendo (pide el nombre). */
async function indiceAnadir() {
  if (!Visor.abierto() || !esPdf) return false;
  const n = Visor.pagina(), r = await pedirNombreMarcador(t("inNombre"), t("pcPaginaN", n + 1));
  const nombre = limpiaLinea(r.valor || "");
  if (r.boton !== "ok" || !nombre) return false;
  return cambiarIndice((items, d, L) => {
    const dic = d.context.obj({ Title: L.PDFHexString.fromText(nombre), Dest: [d.getPage(n).ref, L.PDFName.of("XYZ"), null, null, null] });
    items.push({ ref: d.context.register(dic), dic });
  });
}
async function indiceRenombrar(k, actual) {
  const r = await pedirNombreMarcador(t("inRenombrar"), actual || "");
  const nombre = limpiaLinea(r.valor || "");
  if (r.boton !== "ok" || !nombre) return false;
  return cambiarIndice((items, d, L) => { if (!items[k]) return false; items[k].dic.set(L.PDFName.of("Title"), L.PDFHexString.fromText(nombre)); });
}
async function indiceBorrar(k, titulo) {
  const r = await dialogo({ titulo: t("inBorrarTitulo"), texto: t("inBorrarTexto", titulo || "—"),
    botones: [{ texto: t("cancelar"), valor: null }, { texto: t("borrar"), valor: "ok", clase: "peligro" }] });
  if (r.boton !== "ok") return false;
  return cambiarIndice((items, d, L) => {
    if (!items[k]) return false;
    borrarHijosIndice(d, L, items[k].dic); d.context.delete(items[k].ref); items.splice(k, 1);
  });
}
function indiceMover(k, dir) {
  return cambiarIndice(items => {
    const j = k + dir;
    if (!items[k] || j < 0 || j >= items.length) return false;
    [items[k], items[j]] = [items[j], items[k]];
  });
}
/** Botones ↑ ↓ ✎ ✕ de un marcador del primer nivel (k = su posición, total = cuántos hay). «despues» se llama al acabar (opcional). */
function accionesIndice(k, titulo, total, despues) {
  const s = document.createElement("span"); s.className = "ind-acc";
  const boton = (txt, clave, apagado, fn) => {
    const b = document.createElement("button"); b.type = "button"; b.textContent = txt; b.title = t(clave); b.setAttribute("aria-label", t(clave)); b.disabled = apagado;
    b.onclick = async e => { e.stopPropagation(); await fn(); if (despues) despues(); };
    s.appendChild(b);
  };
  boton("↑", "inSubir", k === 0, () => indiceMover(k, -1));
  boton("↓", "inBajar", k === total - 1, () => indiceMover(k, 1));
  boton("✎", "inRenombrar", false, () => indiceRenombrar(k, titulo));
  boton("✕", "inBorrar", false, () => indiceBorrar(k, titulo));
  return s;
}
/** Botón «Añadir marcador en esta página» (despues: igual que en accionesIndice). */
function botonAnadirMarcador(despues) {
  const f = document.createElement("div"); f.className = "org-fila";
  const b = document.createElement("button"); b.type = "button"; b.className = "primario"; b.textContent = t("inAnadir");
  b.onclick = async () => { await indiceAnadir(); if (despues) despues(); };
  f.appendChild(b); return f;
}

/** Móvil (y botón de Organizar): el índice en una caja, con el mismo árbol plegable que el del PC; tocar un marcador cierra la caja y va a su página. */
async function abrirIndiceCaja() {
  if (!Visor.abierto()) return;
  const d = Visor.documento(); let out = [];
  if (d) { try { out = (await d.getOutline()) || []; } catch (e) { out = []; } }
  abrirCaja(t("pcIndice"), (c, cerrar) => {
    if (esPdf) c.appendChild(botonAnadirMarcador(abrirIndiceCaja));
    if (!out.length) { c.insertAdjacentHTML("beforeend", `<p class="nota">${eh(t("pcSinIndice"))}</p>`); return; }
    c.appendChild(VisorPc.arbol(out, d, 0, esPdf, { alIr: cerrar, despues: abrirIndiceCaja }));
  });
}
