// Nata PDF: grupo «Anotar» de la bandeja del visor (resaltar, subrayar, tachar, dibujar, texto, nota y formas).
// Son anotaciones PDF DE VERDAD (Highlight, Underline, StrikeOut, Ink, FreeText, Text, Square, Circle y Line), cada una con su aparato
// de apariencia (/AP /N) para que se vean igual en Adobe, Firefox, Okular… Se escriben con pdf-lib en cuanto se confirman (editarDoc)
// y pdf.js las pinta al recargar el visor. Las de ESTA sesión se guardan también en memoria (con su /NM único) para poder moverlas,
// borrarlas y deshacer. Se carga después de firmar.js: usa de él conversorPagina() y de organizar.js editarDoc(), cargarPdfLib() y esPdf.
// Todo va dentro de una función para no chocar con los nombres globales de los demás archivos.
(() => {
"use strict";

const COLORES = {
  amarillo: [1, 0.86, 0.1], verde: [0.2, 0.75, 0.35], azul: [0.2, 0.5, 0.95],
  rosa: [1, 0.4, 0.7], rojo: [0.85, 0.1, 0.15], negro: [0.14, 0.12, 0.19]
};
const GROSORES = [1.5, 3.5, 7];          // puntos PDF, para el trazo a mano y las formas
const TAMANOS = [11, 16, 24];            // puntos, para el cuadro de texto
const ALTO_LINEA = 1.2, ALFA_RESALTE = 0.4, TAM_NOTA = 22;
const PAUSA_TINTA = 900;                 // ms sin trazos para confirmar un dibujo a mano
// grupos de herramientas: marca = se usa sobre texto seleccionado; arrastra = dibuja arrastrando; toca = un toque abre el recuadro de texto
const HERR = {
  resaltar: { ic: "resaltar", marca: true, color: true, sub: "Highlight" },
  subrayar: { ic: "subrayar", marca: true, color: true, sub: "Underline" },
  tachar: { ic: "tachar", marca: true, color: true, sub: "StrikeOut" },
  dibujar: { ic: "lapiz", color: true, grosor: true, tinta: true },
  texto: { ic: "textoan", color: true, tam: true, toca: true },
  nota: { ic: "notaan", color: true, toca: true },
  rect: { ic: "rectan", color: true, grosor: true, arrastra: true },
  circulo: { ic: "circuloan", color: true, grosor: true, arrastra: true },
  flecha: { ic: "flechaan", color: true, grosor: true, arrastra: true },
  enlace: { ic: "enlace", arrastra: true, enlace: true },        // enlaces a una web, un correo u otra página (enlaces.js)
  medir: { ic: "medir", arrastra: true, medir: true },           // distancia y área a escala (medir.js)
  editartexto: { ic: "editartexto", arrastra: true, editar: true },   // cambiar el texto que ya trae el PDF: tapar y reescribir (editartexto.js)
  censurar: { ic: "censurar", arrastra: true, censura: true }   // los recuadros quedan pendientes (censurar.js) hasta «Aplicar censura»
};
// color de una anotación: los de Anotar o, con «n_», los de pósit de las notas (notas.js)
const colDe = k => (k && k.startsWith("n_") ? Notas.COLORES[k.slice(2)] : COLORES[k]) || COLORES.amarillo;
const hexDe = c => "#" + c.map(x => Math.round(x * 255).toString(16).padStart(2, "0")).join("");
const num = x => +(+x).toFixed(3);
const f2 = x => (+x).toFixed(2);

let activo = false;                      // el grupo Anotar está en uso (aunque la bandeja esté cerrada en el móvil)
let herr = null, color = "amarillo", grosor = 1, colorNota = "amarillo";   // colorNota: los de pósit de notas.js
let items = [];                          // anotaciones hechas en esta sesión (geometría en fracciones de la página tal como se ve)
let sel = null;                          // id de la anotación seleccionada
let tinta = null, temporizadorTinta = 0; // dibujo a mano pendiente de confirmar: {pag, trazos:[[ [fx,fy]… ]]}
let gesto = null;                        // arrastre en curso
let rafVigia = 0, barra = null, ocupadoAn = false;
let externas = [];                       // anotaciones que YA traía el PDF (o de sesiones anteriores): misma forma que items pero con tipo «ext» y su ref
let escBytes = null;                     // bytes (bytesDoc) con los que se hizo el último escaneo de externas
const TIPOS_EXT = ["Highlight", "Underline", "StrikeOut", "Squiggly", "Ink", "FreeText", "Text", "Square", "Circle", "Line", "Polygon", "PolyLine", "Stamp"];
const MAX_EXT = 400;                     // tope de cajas tocables, para que un PDF con miles de marcas no ahogue la pantalla
let fuenteMedir = null;                  // promesa con la fuente Helvetica de un documento de medida

// ---------------------------------------------------------------- pantalla del grupo
function herramientasAnotar(c) {
  if (!Visor.abierto()) { c.insertAdjacentHTML("beforeend", `<p class="nota">${eh(t("orgSoloPdf"))}</p>`); return; }
  if (!esPdf) { herramientasAnotarImagen(c); return; }
  if (vistaGrupo.anotar) {   // subvista (marca de agua, números, Bates, encabezado y pie): se sueltan las herramientas de dibujo
    if (herr) elegirHerr(herr);
    if (rellenarVistaGrupo("anotar", c)) return;
  }
  activar();
  c.insertAdjacentHTML("beforeend",
    `<h3 class="ap-tit">${eh(t("hdMarcar"))}</h3><div id="an-herr-1" class="an-rej"></div>` +
    `<h3 class="ap-tit">${eh(t("hdDibujar"))}</h3><div id="an-herr" class="an-rej"></div><div id="an-opc"></div>` +
    `<div class="org-fila an-solo-movil"><button id="an-undo">${ic("deshacer")}<span>${eh(t("anDeshacer"))}</span></button>` +
    `<button id="an-del" class="peligro">${ic("borrar")}<span>${eh(t("anBorrar"))}</span></button></div>` +
    `<p class="nota" id="an-ayuda"></p>` +
    `<h3 class="ap-tit">${eh(t("hdTodas"))}</h3>` +
    `<div class="cv-menu"><button id="an-marca">${eh(t("hdMarcaAgua"))}</button><button id="an-numeros">${eh(t("hdNumeros"))}</button><button id="an-bates">${eh(t("btTitulo"))}</button><button id="an-membrete">${eh(t("mbTitulo"))}</button><button id="an-encab">${eh(t("hdEncab"))}</button></div>` +
    `<h3 class="ap-tit">${eh(t("hdLimpiar"))}</h3>` +
    `<div class="cv-menu"><button id="an-quitarmarca">${eh(t("qmTitulo"))}</button></div>` +
    `<div class="org-fila"><button id="an-limpiar" class="peligro">${eh(t("hdQuitarAnot"))}</button></div>`);
  const boton = id => `<button data-h="${id}" class="an-h">${ic(HERR[id].ic)}<span>${eh(t("anH_" + id))}</span></button>`;
  $("an-herr-1").innerHTML = ["resaltar", "subrayar", "tachar"].map(boton).join("");
  $("an-herr").innerHTML = ["dibujar", "texto", "nota", "rect", "circulo", "flecha", "enlace", "medir", "editartexto", "censurar"].map(boton).join("");
  $("an-marca").onclick = () => abrirVista("anotar", "marca");
  $("an-numeros").onclick = () => abrirVista("anotar", "numeros");
  $("an-bates").onclick = () => abrirVista("anotar", "bates");
  $("an-membrete").onclick = () => abrirVista("anotar", "membrete");   // membrete.js
  $("an-encab").onclick = () => abrirVista("anotar", "encabezado");
  $("an-quitarmarca").onclick = () => abrirVista("anotar", "quitarmarca");   // quitarmarca.js
  $("an-limpiar").onclick = quitarAnotaciones;   // paginas.js
  $("an-herr-1").parentNode.querySelectorAll(".an-rej button").forEach(b => b.onclick = () => {
    contarUso(["rect", "circulo", "flecha"].includes(b.dataset.h) ? "formas" : b.dataset.h);
    elegirHerr(b.dataset.h);
  });
  $("an-herr").insertAdjacentHTML("beforeend", `<button id="an-imagen" class="an-h">${ic("ponerimg")}<span>${eh(t("piCorto"))}</span></button>`);
  $("an-imagen").onclick = () => { if (herr) elegirHerr(herr); abrirVista("anotar", "imagen"); };   // ponerimagen.js
  $("an-undo").onclick = deshacer;
  $("an-del").onclick = borrarSeleccion;
  refrescar();
}

/** Con una imagen abierta solo se puede dibujar a mano (el trazo se pinta en la imagen; el resto de herramientas son para PDF). */
function herramientasAnotarImagen(c) {
  activar();
  c.insertAdjacentHTML("beforeend",
    `<h3 class="ap-tit">${eh(t("hdDibujar"))}</h3><div id="an-herr-1" hidden></div><div id="an-herr" class="an-rej"></div><div id="an-opc"></div>` +
    `<div class="org-fila an-solo-movil"><button id="an-undo">${ic("deshacer")}<span>${eh(t("anDeshacer"))}</span></button>` +
    `<button id="an-del" class="peligro" hidden>${ic("borrar")}</button></div>` +
    `<p class="nota" id="an-ayuda"></p><p class="nota">${eh(t("anSoloImagen"))}</p>`);
  $("an-herr").innerHTML = `<button data-h="dibujar" class="an-h">${ic(HERR.dibujar.ic)}<span>${eh(t("anH_dibujar"))}</span></button>`;
  $("an-herr").querySelector("button").onclick = () => { contarUso("dibujar"); elegirHerr("dibujar"); };
  $("an-undo").onclick = deshacer;
  refrescar();
}

function elegirHerr(id) {
  vaciarTinta();
  if (window.editarTextoCerrar) window.editarTextoCerrar();   // una caja de edición abierta se cancela al cambiar de herramienta
  herr = herr === id ? null : id;
  sel = null;
  if (herr && HERR[herr].marca && color === "negro") color = "amarillo";
  actualizarModo();
  refrescar();
  if (herr && HERR[herr].enlace) {   // con texto seleccionado se enlaza ese texto; si no, avisa de que se arrastre un recuadro
    if (window.enlaceAlElegir) window.enlaceAlElegir();
    if (!esAncho()) cerrarGrupo();
  } else if (herr && HERR[herr].medir) {
    if (window.medirAlElegir) window.medirAlElegir();
    aviso(t("meAviso"));
    if (!esAncho()) cerrarGrupo();
  } else if (herr) {
    aviso(t(HERR[herr].marca ? ((esAncho() && !matchMedia("(pointer: coarse)").matches) ? "anAvisoMarcaPc" : "anAvisoMarca") : HERR[herr].toca ? "anAvisoToca" : HERR[herr].editar ? "edtAviso" : HERR[herr].censura ? "cenAviso" : "anAvisoArrastra"));
    if (!esAncho()) cerrarGrupo();   // en el móvil la bandeja tapa la página: se cierra, la barra flotante sigue
  }
}

/** Pinta de nuevo botones, opciones, barra flotante y capas según el estado. */
function refrescar() {
  if ($("an-herr") && $("an-herr").isConnected) {
    $("an-herr").parentNode.querySelectorAll(".an-rej button").forEach(b => b.classList.toggle("este", b.dataset.h === herr));
    const h = herr && HERR[herr], cont = $("an-opc");
    let o = opcionesHtml(h);
    if (h && h.marca) o += `<div class="org-fila an-aplicar-fila"><button id="an-aplicar" class="primario">${eh(t("anAplicar"))}</button></div>`;
    cont.innerHTML = o;
    enlazarOpciones(cont);
    const ap = $("an-aplicar"); if (ap) ap.onclick = aplicarMarca;
    $("an-undo").disabled = !hayDeshacer();
    $("an-del").disabled = !sel;
    $("an-ayuda").textContent = herr ? "" : t("anAyudaToca");
  }
  pintarBarra();
  marcarFila();
  pintarCapas();
  if (typeof VisorPc !== "undefined") VisorPc.sincronizar();   // la barrita flotante del visor de PC marca la herramienta elegida
  if (window.alCambiarHerrAnotar) window.alCambiarHerrAnotar(activo && herr ? herr : null);   // teclado.js: puntero de teclado
}

/** Color y grosor (o tamaño de letra) de la herramienta h, como HTML. Lo usan el panel (móvil) y la barrita de abajo (PC). */
function opcionesHtml(h) {
  if (h && h.censura) return window.censurarOpciones ? window.censurarOpciones() : "";
  if (h && h.editar) return window.editarTextoOpciones ? window.editarTextoOpciones() : "";
  if (h && h.enlace) return window.enlacesOpciones ? window.enlacesOpciones() : "";
  if (h && h.medir) return window.medirOpciones ? window.medirOpciones() : "";
  let o = "";
  if (h === HERR.nota) {   // notas adhesivas: colores de pósit y la lista de todas
    return `<p class="nota"><b>${eh(t("anColor"))}</b></p><div class="circulos an-col">` +
      Object.keys(Notas.COLORES).map(n => `<button data-cn="${n}" class="${n === colorNota ? "este" : ""}" style="background-color:${Notas.hex(Notas.COLORES[n])}" title="${eh(t("anC_" + n))}" aria-label="${eh(t("anC_" + n))}"></button>`).join("") +
      `</div><div class="org-fila"><button type="button" class="an-vernotas">${ic("notaan")}<span>${eh(t("noVerTodas"))}</span></button></div>`;
  }
  if (h && h.color) {
    const nombres = Object.keys(COLORES).filter(n => !(h.marca && n === "negro"));
    o += `<p class="nota"><b>${eh(t("anColor"))}</b></p><div class="circulos an-col">` +
      nombres.map(n => `<button data-c="${n}" class="${n === color ? "este" : ""}" style="background-color:${hexDe(COLORES[n])}" title="${eh(t("anC_" + n))}" aria-label="${eh(t("anC_" + n))}"></button>`).join("") + `</div>`;
  }
  if (h && (h.grosor || h.tam)) {
    o += `<p class="nota"><b>${eh(t(h.tam ? "anTamano" : "anGrosor"))}</b></p><div class="org-fila an-gro">` +
      [0, 1, 2].map(k => `<button data-g="${k}" class="${k === grosor ? "este" : ""}" aria-label="${eh(t("anG_" + k))}" title="${eh(t("anG_" + k))}">` +
        (h.tam ? `<span style="font-size:${[.9, 1.25, 1.7][k]}rem;font-weight:800">A</span>` : `<i style="height:${[2, 5, 9][k]}px"></i>`) + `</button>`).join("") + `</div>`;
  }
  return o;
}
function enlazarOpciones(cont) {
  if (window.censurarEnlazar) window.censurarEnlazar(cont);
  if (window.enlacesEnlazar) window.enlacesEnlazar(cont);
  if (window.medirEnlazar) window.medirEnlazar(cont);
  cont.querySelectorAll("[data-c]").forEach(b => b.onclick = () => { color = b.dataset.c; refrescar(); });
  cont.querySelectorAll("[data-cn]").forEach(b => b.onclick = () => { colorNota = b.dataset.cn; refrescar(); });
  cont.querySelectorAll(".an-vernotas").forEach(b => b.onclick = () => Notas.abrirLista());
  cont.querySelectorAll("[data-g]").forEach(b => b.onclick = () => { grosor = +b.dataset.g; refrescar(); });
}

// ---------------------------------------------------------------- activar / salir
function activar() {
  if (activo) return;
  activo = true;
  const lz = $("lienzo");
  lz.addEventListener("pointerdown", alPulsar, true);
  lz.addEventListener("touchstart", alTocarDedo, { capture: true, passive: true });   // pasiva: solo vigila si llega un segundo dedo
  lz.addEventListener("touchmove", alMoverDedo, { capture: true, passive: false });   // única que cancela: solo con UN dedo dibujando
  document.addEventListener("keydown", alTecla);
  document.addEventListener("pointerup", alSoltarRaton);
  barra = document.createElement("div");
  barra.id = "an-barra";
  barra.addEventListener("mousedown", e => e.preventDefault());   // que pulsar un botón no deseleccione el texto
  $("vcuerpo").appendChild(barra);
  vigilar();
  precargarDoc();   // organizar.js: el PDF ya leído con pdf-lib para el primer trazo
}

/** Se llama desde app.js al abrir otro grupo: se suelta todo (lo ya escrito en el PDF se queda). */
function salirAnotar() {
  if (!activo) return;
  if (moviendo) moviendo.cancelar();
  if (window.editarTextoCerrar) window.editarTextoCerrar();
  if (tinta) confirmarTinta(false);
  activo = false; herr = null; items = []; externas = []; escBytes = null; sel = null;
  if (gesto && gesto.cancelar) gesto.cancelar();
  gesto = null;
  cancelAnimationFrame(rafVigia);
  const lz = $("lienzo");
  lz.removeEventListener("pointerdown", alPulsar, true);
  lz.removeEventListener("touchstart", alTocarDedo, true);
  lz.removeEventListener("touchmove", alMoverDedo, true);
  lz.classList.remove("an-dib", "an-herr");
  document.removeEventListener("keydown", alTecla);
  document.removeEventListener("pointerup", alSoltarRaton);
  lz.querySelectorAll(".an-capa, .cen-capa, .enl-capa, .med-capa").forEach(e => e.remove());
  if (window.medirOlvidar) window.medirOlvidar();
  if (barra) { barra.remove(); barra = null; }
  marcarFila();
  if (window.alCambiarHerrAnotar) window.alCambiarHerrAnotar(null);
}

/** Con ratón (PC) resaltar/subrayar/tachar es automático: al soltar tras seleccionar texto de las páginas se marca solo.
 *  En el móvil la selección se ajusta con los tiradores y no hay un «soltar» final: allí sigue el botón «Aplicar». */
function alSoltarRaton(e) {
  if (e.pointerType !== "mouse" || e.button !== 0 || !esAncho() || matchMedia("(pointer: coarse)").matches) return;
  const h = herr && HERR[herr]; if (!h || !h.marca) return;
  setTimeout(() => {   // la selección termina de fijarse después del pointerup
    const s = window.getSelection();
    if (!s || s.isCollapsed || !s.rangeCount || !s.toString().trim()) return;   // un clic suelto no hace nada ni avisa
    const nodo = s.getRangeAt(0).commonAncestorContainer, el = nodo.nodeType === 1 ? nodo : nodo.parentElement;
    if (!el || !el.closest("#lienzo")) return;   // solo texto de las páginas (no el de los paneles)
    aplicarMarca();
  }, 0);
}

function alTecla(e) {
  if (!$("ajustes").hidden) return;   // con la ventana de Ajustes encima, Escape la cierra a ella
  if (e.key === "Escape" && herr) { vaciarTinta(); herr = null; actualizarModo(); refrescar(); }
  else if ((e.key === "Delete" || e.key === "Backspace") && sel && !/INPUT|TEXTAREA/.test((e.target || {}).tagName || "")) borrarSeleccion();
}

/** Con una herramienta de dibujo las páginas llevan la clase an-dib (cursor de cruz y sin selección de texto); el desplazamiento táctil sigue permitido (pan-x pan-y). */
function actualizarModo() {
  const h = herr && HERR[herr];
  $("lienzo").classList.toggle("an-dib", !!(h && (h.tinta || h.arrastra || h.toca)));
  $("lienzo").classList.toggle("an-herr", !!h);   // con una herramienta puesta, los enlaces del visor no se pueden pulsar
}
const dibuja = () => { const h = herr && HERR[herr]; return !!(h && (h.tinta || h.arrastra || h.toca)); };
/** Llega un segundo dedo: se cancela el trazo en curso y el gesto de dos dedos (desplazar/zoom) queda para el visor. No se frena nada. */
function alTocarDedo(e) {
  if (e.touches && e.touches.length > 1 && gesto && gesto.cancelar) gesto.cancelar();
  if (e.touches && e.touches.length > 1 && window.medirCancelar) window.medirCancelar();
}
/** Con UN dedo sobre una página y una herramienta de dibujo se cancela el desplazamiento (así el dedo dibuja); con dos o fuera de las páginas no se toca nada. */
function alMoverDedo(e) {
  if (!dibuja() || e.touches.length !== 1 || !e.cancelable || !(gesto || (window.medirGesto && window.medirGesto()))) return;
  e.preventDefault();
}

/** Mientras está activo: sigue a las páginas si cambia el zoom y se va si se cierra el documento. */
function vigilar() {
  const paso = () => {
    if (!activo) return;
    if (!Visor.abierto()) {   // mientras se recarga tras un cambio nuestro el visor está un instante cerrado: no es salir
      if (!ocupadoAn && !ocupadoHist && !(window.enlacesOcupado && window.enlacesOcupado()) && !(window.medirOcupado && window.medirOcupado())) { salirAnotar(); return; }   // enlaces.js también escribe en el PDF   // ocupadoHist: deshacer/rehacer (organizar.js)
      rafVigia = requestAnimationFrame(paso); return;
    }
    // solo se miden (offsetLeft… obliga a recalcular la maquetación) las capas nuevas y cuando el visor ha cambiado la
    // geometría de las páginas (zoom, ventana, libro); con la vista quieta o desplazándose no se toca nada en cada fotograma
    const v = Visor.versionGeom();
    $("lienzo").querySelectorAll(":scope > .an-capa, :scope > .cen-capa, :scope > .edt-capa, :scope > .enl-capa, :scope > .med-capa").forEach(cp => {
      if (cp.__v === v) return;
      const g = Visor.geomPagina(+cp.dataset.pag);
      if (!g || !g.el.isConnected) { cp.remove(); return; }
      cp.__v = v;
      const s = cp.style, l = g.el.offsetLeft + "px", tp = g.el.offsetTop + "px", w = g.el.offsetWidth + "px", h = g.el.offsetHeight + "px";
      if (s.left !== l) s.left = l; if (s.top !== tp) s.top = tp; if (s.width !== w) s.width = w; if (s.height !== h) s.height = h;
    });
    rafVigia = requestAnimationFrame(paso);
  };
  cancelAnimationFrame(rafVigia);
  rafVigia = requestAnimationFrame(paso);
}

// ---------------------------------------------------------------- barra flotante (para cuando la bandeja está cerrada)
function pintarBarra() {
  if (!barra) return;
  const h = herr && HERR[herr];
  if (typeof refrescarBotonesHist === "function") refrescarBotonesHist();   // el borrar de la fila de arriba (PC) sigue a la selección
  // PC: sin herramienta no sale (deshacer/rehacer/borrar van arriba); con una, enseña su color y grosor (el panel de Anotar ya no existe)
  barra.classList.toggle("vacia-pc", !h);
  barra.innerHTML =
    `<span class="an-etq">${herr ? ic(h.ic) + `<b>${eh(t("anH_" + herr))}</b>` : `<b>${eh(t("anotar"))}</b>`}</span>` +
    (h ? `<div class="an-solo-pc an-opc-pc">${opcionesHtml(h)}</div>` : "") +
    (h && h.marca ? `<button id="anb-aplicar" class="primario an-aplicar-fila">${eh(t("anAplicar"))}</button>` : "") +
    (h ? `<button id="anb-soltar" class="an-solo-pc" title="${eh(t("cerrar"))}" aria-label="${eh(t("cerrar"))}">✕</button>` : "") +
    `<button id="anb-undo" class="an-solo-movil" title="${eh(t("anDeshacer"))}" aria-label="${eh(t("anDeshacer"))}"${hayDeshacer() ? "" : " disabled"}>${ic("deshacer")}</button>` +
    `<button id="anb-redo" class="an-solo-movil" title="${eh(t("rehacer"))}" aria-label="${eh(t("rehacer"))}"${hayRehacer() ? "" : " disabled"}>${ic("rehacer")}</button>` +
    `<button id="anb-del" class="peligro an-solo-movil" title="${eh(t("anBorrar"))}" aria-label="${eh(t("anBorrar"))}"${sel ? "" : " disabled"}>${ic("borrar")}</button>` +
    `<button id="anb-herr" class="an-solo-movil" title="${eh(t("anHerramientas"))}" aria-label="${eh(t("anHerramientas"))}">⋯</button>`;
  const ap = $("anb-aplicar"); if (ap) ap.onclick = aplicarMarca;
  if (h && h.censura && window.censurarBotonBarra) window.censurarBotonBarra(barra);
  if (h && h.medir && window.medirBotonBarra) window.medirBotonBarra(barra);   // móvil: Distancia/Área y «Cerrar área»   // móvil: «Aplicar censura» a mano
  $("anb-undo").onclick = deshacer; $("anb-redo").onclick = rehacerDoc; $("anb-del").onclick = borrarSeleccion;
  $("anb-herr").onclick = () => abrirGrupo("anotar");
  const so = $("anb-soltar"); if (so) so.onclick = () => elegirHerr(herr);   // elegir la misma la apaga
  enlazarOpciones(barra);
}

// ---------------------------------------------------------------- PC: herramientas en la fila de arriba (sin pestaña ni panel)
// A la derecha de la fila de Páginas/Organizar/Firmar/Convertir: «Más herramientas ▾» (desplegable con todas las de FILA),
// la lupa y el menú ⋮ (30-nov, D: antes salían sueltas las que cabían + «Más», y la lupa y ⋮ abajo en la columna de iconos).
// Resaltar, Dibujar, Texto y Nota NO están aquí: van en la barra flotante (visorpc.js). Marca de agua, numeración, membrete,
// sellos, etc. están en la columna de iconos de la derecha.
const FILA = ["subrayar", "tachar", "rect", "circulo", "flecha", "enlace", "medir", "editartexto", "censurar"];
function pintarFilaAnotar(fg) {
  const hueco = document.createElement("span"); hueco.id = "an-hueco";
  const fila = document.createElement("div"); fila.id = "an-fila";
  fila.innerHTML = `<button type="button" id="an-fmas" aria-haspopup="menu" title="${eh(t("anMasHerr"))}">${ic("rectan")}<span>${eh(t("anMasHerr"))}</span> ▾</button>` +
    `<span class="hist-sep"></span>` +
    `<button type="button" id="an-lupa" class="an-redondo" title="${eh(t("buscar"))}" aria-label="${eh(t("buscar"))}">${ic("lupa")}</button>` +
    `<button type="button" id="an-vmas" class="an-redondo" title="${eh(t("mas"))}" aria-label="${eh(t("mas"))}" aria-haspopup="menu">⋮</button>`;
  fila.addEventListener("mousedown", e => e.preventDefault());   // que pulsar no deseleccione el texto
  fila.querySelector("#an-fmas").onclick = e => menuMas(e.currentTarget);
  fila.querySelector("#an-lupa").onclick = () => ($("vbuscar").hidden ? abrirBusqueda() : cerrarBusqueda());
  fila.querySelector("#an-vmas").onclick = e => menuVisor(e.currentTarget);
  fg.append(hueco, fila);
  repartirFila(); marcarFila();
}
/** Con una imagen abierta, «Más herramientas» no sale (todo lo que lleva es solo para PDF). */
function repartirFila() {
  const mas = $("an-fmas"); if (mas) mas.hidden = soloImagen();
}
const soloImagen = () => Visor.abierto() && !esPdf;
function marcarFila() {
  const mas = $("an-fmas"); if (!mas) return;
  const h = activo ? herr : null, si = FILA.includes(h);
  // con una de sus herramientas puesta, el botón se marca y enseña su icono (así se sabe cuál está puesta)
  mas.classList.toggle("este", si);
  mas.querySelector(".ico").outerHTML = ic(si ? HERR[h].ic : "rectan");
}
/** Elegir una herramienta desde la fila (o desde las del inicio en el PC). Pulsar la que ya está puesta la quita. */
function usarDeFila(id, sinContar) {
  if (!Visor.abierto()) return;
  if (!esPdf && id !== "dibujar") { aviso(t("orgSoloPdf")); return; }   // en una imagen solo se dibuja a mano
  if (typeof cancelarColocacion === "function") cancelarColocacion();   // un sello (o firma, texto…) a medio colocar se deja: cambiar de herramienta lo cancela
  if (grupoAbierto) cerrarGrupo();
  if (typeof VisorPc !== "undefined") VisorPc.cerrarPanel();
  activar();
  if (herr !== id && !sinContar) contarUso(["rect", "circulo", "flecha"].includes(id) ? "formas" : id);
  elegirHerr(id);
}
function menuMas(boton) {
  const sinPdf = !Visor.abierto() || !esPdf;
  menu(boton, [...FILA.map(id => ({ texto: t("anH_" + id), icono: HERR[id].ic, desactivado: sinPdf, clase: id === herr ? "este" : "", accion: () => usarDeFila(id) })),
    // 10-dic, D: el color de la letra también aquí (además de en Convertir); si hay texto seleccionado, se abre para eso
    "sep", { texto: t("clTitulo"), icono: "colorletra", desactivado: sinPdf, accion: () => ColorLetra.abrirConSeleccion() },
    { texto: t("qmTitulo"), icono: "quitarmarca", desactivado: sinPdf, accion: () => { if (herr) elegirHerr(herr); abrirVista("anotar", "quitarmarca"); } }]);
}

// ---------------------------------------------------------------- capas sobre las páginas (cajas para tocar lo hecho en esta sesión)
function capaDe(pag) {
  const lz = $("lienzo");
  let cp = lz.querySelector(`.an-capa[data-pag="${pag}"]`);
  const g = Visor.geomPagina(pag);
  if (!g) return null;
  if (!cp) {
    cp = document.createElement("div");
    cp.className = "an-capa"; cp.dataset.pag = pag;
    cp.innerHTML = `<svg class="an-svg" xmlns="http://www.w3.org/2000/svg"></svg>`;
    lz.appendChild(cp);
  }
  const s = cp.style;
  s.left = g.el.offsetLeft + "px"; s.top = g.el.offsetTop + "px"; s.width = g.el.offsetWidth + "px"; s.height = g.el.offsetHeight + "px";
  return cp;
}

/** Rehace las cajas de las anotaciones de la sesión (tras recargar el visor las capas desaparecen). */
function pintarCapas() {
  if (!activo) return;
  const lz = $("lienzo");
  if (window.censurarPintar) window.censurarPintar();   // recuadros pendientes de censurar
  if (window.enlacesPintar) window.enlacesPintar();     // enlaces del PDF (solo con la herramienta Enlace)
  if (window.medirPintar) window.medirPintar();         // medidas a la vista (solo con la herramienta Medir)
  lz.querySelectorAll(".an-hit").forEach(e => e.remove());
  if (herr) return;   // con una herramienta puesta no se tocan anotaciones
  if (bytesDoc !== escBytes) escanear().then(() => { if (activo) pintarCapas(); });
  items.concat(externas).forEach(it => {
    const cp = capaDe(it.pag); if (!cp) return;
    const b = cajaDe(it), el = document.createElement("div");
    el.className = "an-hit" + (it.id === sel ? " an-sel" : "");
    el.style.left = (b.x * 100) + "%"; el.style.top = (b.y * 100) + "%"; el.style.width = (b.w * 100) + "%"; el.style.height = (b.h * 100) + "%";
    el.onpointerdown = e => empezarMover(e, it, el);
    cp.appendChild(el);
  });
}

/** Caja que envuelve a la anotación, en fracciones de la página (con un margen para poder tocarla). */
function cajaDe(it) {
  let x0, y0, x1, y1, m = 0;
  if (it.tipo === "marca") {
    x0 = Math.min(...it.quads.map(q => q[0])); y0 = Math.min(...it.quads.map(q => q[1]));
    x1 = Math.max(...it.quads.map(q => q[0] + q[2])); y1 = Math.max(...it.quads.map(q => q[1] + q[3]));
  } else if (it.tipo === "tinta") {
    const p = [].concat(...it.trazos);
    x0 = Math.min(...p.map(a => a[0])); y0 = Math.min(...p.map(a => a[1])); x1 = Math.max(...p.map(a => a[0])); y1 = Math.max(...p.map(a => a[1]));
    m = GROSORES[it.grosor] / 2 + 3;
  } else if (it.tipo === "flecha") {
    x0 = Math.min(it.x1, it.x2); x1 = Math.max(it.x1, it.x2); y0 = Math.min(it.y1, it.y2); y1 = Math.max(it.y1, it.y2); m = 8;
  } else { x0 = it.x; y0 = it.y; x1 = it.x + it.w; y1 = it.y + it.h; m = it.tipo === "rect" || it.tipo === "circulo" ? GROSORES[it.grosor] / 2 + 2 : 0; }
  const mx = m / it.vw, my = m / it.vh;
  x0 = Math.max(0, x0 - mx); y0 = Math.max(0, y0 - my); x1 = Math.min(1, x1 + mx); y1 = Math.min(1, y1 + my);
  return { x: x0, y: y0, w: Math.max(0.01, x1 - x0), h: Math.max(0.01, y1 - y0) };
}

// ---------------------------------------------------------------- mover y seleccionar lo hecho en esta sesión
function empezarMover(e, it, el) {
  if (herr || ocupadoAn) return;
  if (e.pointerType !== "touch") return;   // con ratón no se arrastra: clic derecho → «Mover» (menuAnotacion)
  if (e.pointerType === "touch" && sel !== it.id) {   // con el dedo, el primer toque solo selecciona (así se puede desplazar sin arrastrar marcas)
    sel = it.id; document.querySelectorAll(".an-hit").forEach(h => h.classList.toggle("an-sel", h === el)); pintarBarra(); if ($("an-del")) $("an-del").disabled = false;
    return;
  }
  e.preventDefault(); e.stopPropagation();
  el.setPointerCapture(e.pointerId);
  const g = Visor.geomPagina(it.pag); if (!g) return;
  const W = g.el.offsetWidth, H = g.el.offsetHeight, x0 = e.clientX, y0 = e.clientY;
  if (sel !== it.id) { sel = it.id; document.querySelectorAll(".an-hit").forEach(h => h.classList.toggle("an-sel", h === el)); pintarBarra(); if ($("an-del")) $("an-del").disabled = false; }
  const b = cajaDe(it);
  let dx = 0, dy = 0, movido = false;
  el.onpointermove = m => {
    dx = (m.clientX - x0) / W; dy = (m.clientY - y0) / H;
    dx = Math.min(Math.max(dx, -b.x), 1 - b.x - b.w); dy = Math.min(Math.max(dy, -b.y), 1 - b.y - b.h);   // sin salirse de la página
    if (Math.abs(m.clientX - x0) + Math.abs(m.clientY - y0) > 4) movido = true;
    el.style.transform = `translate(${dx * W}px, ${dy * H}px)`;
  };
  el.onpointerup = el.onpointercancel = async () => {
    el.onpointermove = el.onpointerup = el.onpointercancel = null;
    if (!movido || (Math.abs(dx * W) < 2 && Math.abs(dy * H) < 2)) { el.style.transform = ""; return; }
    const nuevo = trasladar(it, dx, dy);
    if (!(await cambiar([it], [nuevo]))) { el.style.transform = ""; }
  };
}

function trasladar(it, dx, dy) {
  const n = JSON.parse(JSON.stringify(it));
  if (n.tipo === "marca") n.quads.forEach(q => { q[0] += dx; q[1] += dy; });
  else if (n.tipo === "tinta") n.trazos.forEach(t2 => t2.forEach(p => { p[0] += dx; p[1] += dy; }));
  else if (n.tipo === "flecha") { n.x1 += dx; n.x2 += dx; n.y1 += dy; n.y2 += dy; }
  else { n.x += dx; n.y += dy; }
  return n;
}

// ---------------------------------------------------------------- dibujo en pantalla de una anotación de la sesión
/** Pinta «it» en un SVG del tamaño de la página (W×H px). Sirve para la vista previa instantánea y para el fantasma de «Mover». */
function dibujoDe(it, svg, W, H) {
  const col = hexDe(colDe(it.color)), pt = W / it.vw, out = [];   // pt: píxeles por punto PDF
  const add = (tag, at) => { const el = ns(tag, at); svg.appendChild(el); out.push(el); return el; };
  if (it.tipo === "marca") {
    it.quads.forEach(q => {
      const x = q[0] * W, y = q[1] * H, w = q[2] * W, h = q[3] * H;
      if (it.sub === "Highlight") add("rect", { x, y, width: w, height: h, fill: col, "fill-opacity": ALFA_RESALTE, style: "mix-blend-mode:multiply" });
      else {
        const g = Math.min(2, Math.max(0.7, q[3] * it.vh * 0.08)) * pt, yy = it.sub === "Underline" ? y + h - g / 2 : y + h * 0.55;
        add("line", { x1: x, y1: yy, x2: x + w, y2: yy, stroke: col, "stroke-width": g });
      }
    });
  } else if (it.tipo === "tinta") {
    it.trazos.forEach(tr => add("polyline", { points: tr.map(p => `${p[0] * W},${p[1] * H}`).join(" "), fill: "none", stroke: col,
      "stroke-width": GROSORES[it.grosor] * pt, "stroke-linecap": "round", "stroke-linejoin": "round" }));
  } else if (it.tipo === "rect") add("rect", { x: it.x * W, y: it.y * H, width: it.w * W, height: it.h * H, fill: "none", stroke: col, "stroke-width": GROSORES[it.grosor] * pt });
  else if (it.tipo === "circulo") add("ellipse", { cx: (it.x + it.w / 2) * W, cy: (it.y + it.h / 2) * H, rx: it.w * W / 2, ry: it.h * H / 2, fill: "none", stroke: col, "stroke-width": GROSORES[it.grosor] * pt });
  else if (it.tipo === "flecha") {
    const ax = it.x1 * W, ay = it.y1 * H, bx = it.x2 * W, by = it.y2 * H, ang = Math.atan2(by - ay, bx - ax), hl = Math.max(9, GROSORES[it.grosor] * 4.5) * pt;
    const w1 = [bx + hl * Math.cos(ang + Math.PI - 0.5), by + hl * Math.sin(ang + Math.PI - 0.5)], w2 = [bx + hl * Math.cos(ang + Math.PI + 0.5), by + hl * Math.sin(ang + Math.PI + 0.5)];
    add("path", { d: `M${ax},${ay} L${bx},${by} M${w1[0]},${w1[1]} L${bx},${by} L${w2[0]},${w2[1]}`, fill: "none", stroke: col, "stroke-width": GROSORES[it.grosor] * pt, "stroke-linecap": "round", "stroke-linejoin": "round" });
  } else if (it.tipo === "nota") {
    const x = it.x * W, y = it.y * H, w = it.w * W, h = it.h * H;
    add("rect", { x: x + 0.5, y: y + 0.5, width: w - 1, height: h - 1, fill: col, stroke: "#333", "stroke-width": pt });
    [0.28, 0.5, 0.72].forEach(k => add("line", { x1: x + w * 0.22, y1: y + h * k, x2: x + w * 0.78, y2: y + h * k, stroke: "#333", "stroke-width": 1.2 * pt }));
  } else if (it.tipo === "texto") {
    const tx = add("text", { x: it.x * W + 3 * pt, y: it.y * H, fill: col, "font-family": "Helvetica, Arial, sans-serif", "font-size": it.tam * pt });
    it.lineas.forEach((ln, k) => { const s = ns("tspan", { x: it.x * W + 3 * pt, y: it.y * H + (2 + it.tam * 0.8 + k * it.tam * ALTO_LINEA) * pt }); s.textContent = ln; tx.appendChild(s); });
  }
  return out;
}
/** Vista previa instantánea de «it» en su página (clase previa-edicion: el visor la quita al repintar). */
function ponerPrevia(it) {
  const cp = capaDe(it.pag); if (!cp) return [];
  const svg = cp.querySelector(".an-svg"), W = cp.offsetWidth, H = cp.offsetHeight;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const els = dibujoDe(it, svg, W, H);
  els.forEach(el => { el.classList.add("previa-edicion"); el.dataset.pag = it.pag; });
  return els;
}

// ---------------------------------------------------------------- menú de una anotación (clic derecho en el PC, mantener pulsado en el móvil)
// Con el ratón las anotaciones ya no se arrastran: clic izquierdo = leer la nota o seleccionar el texto como el del PDF;
// clic derecho = copiar, abrir/editar, mover y borrar.
const esTexto = it => it.tipo === "texto" || (it.tipo === "ext" && it.sub === "FreeText");
const esNota = it => it.tipo === "nota" || (it.tipo === "ext" && it.sub === "Text");
let moviendo = null;   // «Mover» en curso: {it, cancelar}
// con ratón (clase con-raton en body) las cajas de las anotaciones no atrapan el clic; con el dedo sí (tocar = seleccionar)
const notarPuntero = e => document.body.classList.toggle("con-raton", e.pointerType === "mouse");
document.addEventListener("pointermove", notarPuntero, true);
document.addEventListener("pointerdown", notarPuntero, true);

/** Página y punto (en fracciones) bajo e.clientX/Y, o null si no cae en una página del PDF. */
function puntoEnPagina(e) {
  if (!Visor.abierto() || !esPdf || herr || ocupadoAn || moviendo) return null;
  if (typeof grupoAbierto !== "undefined" && grupoAbierto && grupoAbierto !== "anotar") return null;
  let pag = -1;
  const cp = e.target.closest && e.target.closest(".an-capa");
  if (cp) pag = +cp.dataset.pag;
  else { const m = e.target.closest && e.target.closest(".pagina"); if (m) pag = Visor.indiceDePagina(m); }
  const g = pag >= 0 ? Visor.geomPagina(pag) : null; if (!g) return null;
  const marco = g.el, r = marco.getBoundingClientRect();
  return { pag, marco, fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height };
}
/** La anotación bajo el punto con lo ya leído del PDF (sin esperar): {it, pag, fx, fy, marco} o null. */
function anotEnPuntoYa(e) {
  const p = puntoEnPagina(e); if (!p) return null;
  let mejor = null, area = Infinity;
  items.concat(externas).forEach(it => {
    if (it.pag !== p.pag) return;
    const b = cajaDe(it);
    if (p.fx < b.x || p.fx > b.x + b.w || p.fy < b.y || p.fy > b.y + b.h) return;
    if (b.w * b.h < area) { area = b.w * b.h; mejor = it; }   // la más pequeña: la de encima de las otras
  });
  return mejor ? { ...p, it: mejor } : null;
}
// lectura de las anotaciones del PDF sin repetirla si ya está en marcha
let escProm = Promise.resolve(), escHecho = true;
function escanearYa() {
  if (bytesDoc !== escBytes) { escHecho = false; escProm = escanear().finally(() => { escHecho = true; }); }
  return escProm;
}
const escAlDia = () => escHecho && bytesDoc === escBytes;
async function anotEnPunto(e) {
  if (!puntoEnPagina(e)) return null;
  await escanearYa();
  const hit = anotEnPuntoYa(e);
  if (hit && !activo) activar();
  return hit;
}

// menú de una anotación: clic derecho en el PC, mantener pulsado en el móvil
window.menuAnotacion = async e => {
  const hit = await anotEnPunto(e); if (!hit) return null;
  const { it } = hit;
  sel = it.id; refrescar();
  return opcionesAnot(it, hit, e.pointerType === "touch" ? "dedo" : "raton");
};
/** Opciones del menú de una anotación. como: «raton», «dedo» o «teclado» (Mover se hace con las flechas). */
function opcionesAnot(it, hit, como) {
  const dedo = como === "dedo";
  const texto = it.texto || "";
  const out = [];
  if (esNota(it)) out.push({ texto: t("anMenuAbrirNota"), icono: "notaan", accion: () => abrirNotaDe(it) });
  if (esTexto(it) || esNota(it)) out.push({ texto: t("anMenuCopiarTexto"), icono: "doc", desactivado: !texto, accion: () => copiarTexto(texto) });
  if (it.tipo === "texto") out.push({ texto: t("anMenuEditarTexto"), icono: "textoan", accion: () => editarTexto(it) });
  out.push({ texto: t("anMenuMover"), icono: "mover", accion: () => (como === "teclado" ? moverConTeclado(it) : dedo ? moverConDedo(it) : moverConRaton(it, hit.fx, hit.fy)) });
  if (it.tipo !== "ext") {   // copiar y duplicar: solo lo hecho con la app (lo que traía el PDF no se sabe rehacer)
    out.push({ texto: t("anMenuCopiar"), icono: "copiar", accion: () => { portaAnot = JSON.parse(JSON.stringify(it)); aviso(t(dedo ? "anCopiadaDedo" : "anCopiadaPc")); } });
    out.push({ texto: t("anMenuDuplicar"), icono: "duplicar", accion: () => duplicar(it) });
  }
  if (portaAnot) out.push({ texto: t("anMenuPegar"), icono: "pegar", accion: () => pegarEn(hit.pag, hit.fx, hit.fy) });
  out.push({ texto: t("anBorrar"), icono: "borrar", accion: async () => { sel = it.id; await borrarSeleccion(); } });
  return out;
}
/** Menú «Pegar aquí» en un sitio vacío de la página (si hay una anotación copiada). */
window.menuPegar = e => {
  if (!portaAnot) return null;
  const p = puntoEnPagina(e); if (!p) return null;
  return [{ texto: t("anMenuPegar"), icono: "pegar", accion: () => pegarEn(p.pag, p.fx, p.fy) }];
};

// ---------------------------------------------------------------- copiar, pegar y duplicar
let portaAnot = null;   // anotación copiada (de esta sesión); se pega con «Pegar», también en otra página o en otro PDF

/** Copia de «it» con id nuevo en la página «pag»: mide lo mismo en puntos aunque la página sea de otro tamaño. */
function aPagina(it, pag) {
  const g = Visor.geomPagina(pag); if (!g) return null;
  const n = JSON.parse(JSON.stringify(it)), kx = it.vw / g.w, ky = it.vh / g.h;
  if (n.tipo === "marca") n.quads.forEach(q => { q[0] *= kx; q[2] *= kx; q[1] *= ky; q[3] *= ky; });
  else if (n.tipo === "tinta") n.trazos.forEach(tr => tr.forEach(p => { p[0] *= kx; p[1] *= ky; }));
  else if (n.tipo === "flecha") { n.x1 *= kx; n.x2 *= kx; n.y1 *= ky; n.y2 *= ky; }
  else { n.x *= kx; n.w *= kx; n.y *= ky; n.h *= ky; }
  n.vw = g.w; n.vh = g.h; n.pag = pag; n.id = nuevoId();
  return n;
}
/** Pone «it» (ya en su página) con el centro en (fx, fy), sin salirse de la hoja, y lo escribe. */
async function ponerCopia(n, fx, fy) {
  const b = cajaDe(n);
  const dx = Math.min(Math.max(fx - (b.x + b.w / 2), -b.x), 1 - b.x - b.w), dy = Math.min(Math.max(fy - (b.y + b.h / 2), -b.y), 1 - b.y - b.h);
  const c = trasladar(n, dx, dy);
  if (!activo) activar();
  if (["tinta", "rect", "circulo", "flecha"].includes(c.tipo)) ponerPrevia(c);   // cambiar() no pone la de las formas nuevas
  if (await cambiar([], [c])) { sel = c.id; refrescar(); }
}
function pegarEn(pag, fx, fy) {
  const n = portaAnot && aPagina(portaAnot, pag);
  if (n) return ponerCopia(n, fx, fy);
}
/** Duplicar: la copia sale un poco más abajo y a la derecha. */
function duplicar(it) {
  const n = aPagina(it, it.pag); if (!n) return;
  const b = cajaDe(n);
  return ponerCopia(n, b.x + b.w / 2 + 14 / n.vw, b.y + b.h / 2 + 14 / n.vh);
}

/** «Mover» con el dedo: queda seleccionada y se arrastra (como al tocarla dos veces). */
function moverConDedo(it) {
  if (!activo) activar();
  sel = it.id; refrescar();
  aviso(t("anMoverDedo"));
}

// ---------------------------------------------------------------- mantener pulsado (móvil)
// Encima de una anotación sale su menú; en un sitio vacío de la página, «Pegar» si hay algo copiado.
// Sobre el texto del PDF sin anotación se deja la selección de siempre del sistema.
let largo = null;   // pulsación en curso: {x, y, target, t1, t2, hecho}
function largoFuera() { if (largo) { clearTimeout(largo.t1); clearTimeout(largo.t2); largo = null; } }
const sobreTexto = el => !!(el.closest && el.closest(".textLayer span, .texto-anot"));   // encima de letras (la capa entera tapa toda la hoja)
document.addEventListener("pointerdown", e => {
  largoFuera();   // un segundo dedo (pellizco) también lo anula
  if (e.pointerType !== "touch" || !e.isPrimary || !(e.target.closest && e.target.closest("#lienzo"))) return;
  if (!puntoEnPagina(e) || gesto || tinta) return;
  const L = largo = { x: e.clientX, y: e.clientY, target: e.target };
  L.t1 = setTimeout(() => { if (largo === L) escanearYa(); }, 200);   // si el dedo sigue quieto, se adelanta la lectura de anotaciones
  L.t2 = setTimeout(() => pulsacionLarga(L), 480);
}, true);
document.addEventListener("pointermove", e => {
  if (largo && !largo.hecho && e.pointerType === "touch" && Math.hypot(e.clientX - largo.x, e.clientY - largo.y) > 10) largoFuera();
}, true);
["pointerup", "pointercancel"].forEach(ev => document.addEventListener(ev, () => { if (largo && !largo.hecho) largoFuera(); }, true));
// la pulsación larga del sistema (seleccionar palabra, menú) llega como «contextmenu»: si es nuestra, se para
document.addEventListener("contextmenu", e => {
  const L = largo; if (!L) return;
  if (!L.hecho) {
    const ev = { target: L.target, clientX: L.x, clientY: L.y };
    const nuestra = escAlDia() ? !!(anotEnPuntoYa(ev) || (portaAnot && !sobreTexto(L.target)))
                               : !sobreTexto(L.target);   // sin leer aún: fuera del texto no se pierde nada
    if (!nuestra) { largoFuera(); return; }
    pulsacionLarga(L);
  }
  e.preventDefault(); e.stopPropagation();
}, true);

async function pulsacionLarga(L) {
  if (largo !== L || L.hecho) return;
  L.hecho = true; clearTimeout(L.t2);
  quitarClic();   // el clic al levantar el dedo no debe abrir la nota ni nada de debajo
  const ev = { target: L.target, clientX: L.x, clientY: L.y, pointerType: "touch" };
  await escanearYa();
  let ops = await window.menuAnotacion(ev);
  if (!(ops && ops.length) && !sobreTexto(L.target)) ops = window.menuPegar(ev);
  if (largo === L) largo = null;
  if (!(ops && ops.length)) return;
  const s = window.getSelection && window.getSelection(); if (s) s.removeAllRanges();
  menu({ getBoundingClientRect: () => ({ left: L.x, right: L.x, top: L.y, bottom: L.y }) }, ops, true);   // clientX/Y: píxeles de la ventana
}
function quitarClic() {
  const f = ev => { ev.preventDefault(); ev.stopPropagation(); };
  const fin = () => setTimeout(() => document.removeEventListener("click", f, true), 80);
  document.addEventListener("click", f, true);
  document.addEventListener("pointerup", fin, { capture: true, once: true });
  setTimeout(() => document.removeEventListener("click", f, true), 8000);
}

/** Abre la notita de una nota: es la del icono que pinta el visor (.nota-pdf) en ese sitio. */
function abrirNotaDe(it) {
  const g = Visor.geomPagina(it.pag); if (!g) return;
  const b = cajaDe(it), r = g.el.getBoundingClientRect();
  const cx = r.left + (b.x + b.w / 2) * r.width, cy = r.top + (b.y + b.h / 2) * r.height;
  let boton = null, dist = Infinity;
  g.el.querySelectorAll(".nota-pdf").forEach(n => {
    const q = n.getBoundingClientRect(), d = Math.hypot(q.left + q.width / 2 - cx, q.top + q.height / 2 - cy);
    if (d < dist) { dist = d; boton = n; }
  });
  if (boton) boton.click(); else aviso(t("anNotaTitulo") + ": " + (it.texto || "—"));
}

async function editarTexto(it) {
  const r = await dialogo({ titulo: t("anTextoTitulo"), campo: { valor: it.texto },
    botones: [{ texto: t("cancelar"), valor: null }, { texto: t("aceptar"), valor: "ok", clase: "primario" }] });
  const texto = (r.valor || "").trim();
  if (r.boton !== "ok" || !texto || texto === it.texto) return;
  let m;
  try { m = await medirTexto(texto, it.tam, Math.min(it.vw * 0.7, Math.max(it.w * it.vw - 6, it.vw * (1 - it.x) - 4))); }
  catch (e) { aviso(t("firCaracteres")); return; }
  const w = Math.min(m.w / it.vw, 1), h = Math.min(m.h / it.vh, 1);
  await cambiar([it], [{ ...it, texto, lineas: m.lineas, w, h, x: Math.min(it.x, 1 - w), y: Math.min(it.y, 1 - h) }]);
}

/** «Mover»: la anotación (un fantasma) sigue al ratón y un clic la deja; Escape o clic derecho lo cancelan. */
function moverConRaton(it, fx0, fy0) {
  if (moviendo) moviendo.cancelar();
  const cp = capaDe(it.pag), g = Visor.geomPagina(it.pag); if (!cp || !g) return;
  const b = cajaDe(it), lz = $("lienzo");
  const fan = document.createElement("div");
  fan.className = "an-fantasma";
  Object.assign(fan.style, { left: b.x * 100 + "%", top: b.y * 100 + "%", width: b.w * 100 + "%", height: b.h * 100 + "%" });
  cp.appendChild(fan);
  let dib = null;
  if (it.tipo !== "ext") {   // las de la sesión se ven tal cual; las que traía el PDF, como recuadro
    dib = ns("svg", { class: "an-fantasma-svg" });
    cp.appendChild(dib);
    dibujoDe(it, dib, cp.offsetWidth, cp.offsetHeight);
    dib.setAttribute("viewBox", `0 0 ${cp.offsetWidth} ${cp.offsetHeight}`);
  }
  let dx = 0, dy = 0;
  const mover = m => {
    const r = g.el.getBoundingClientRect();
    dx = Math.min(Math.max((m.clientX - r.left) / r.width - fx0, -b.x), 1 - b.x - b.w);
    dy = Math.min(Math.max((m.clientY - r.top) / r.height - fy0, -b.y), 1 - b.y - b.h);
    const tr = `translate(${dx * r.width}px, ${dy * r.height}px)`;
    fan.style.transform = tr; if (dib) dib.style.transform = tr;
  };
  const fin = () => {
    document.removeEventListener("pointermove", mover, true); document.removeEventListener("pointerdown", soltar, true);
    document.removeEventListener("keydown", tecla, true); document.removeEventListener("contextmenu", cancelarCtx, true);
    lz.classList.remove("an-moviendo"); moviendo = null;
  };
  const cancelar = () => { fin(); fan.remove(); if (dib) dib.remove(); };
  const soltar = async e => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    fin();
    fan.remove(); if (dib) dib.remove();   // cambiar() pone al instante la vista previa en el sitio nuevo
    if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) return;
    await cambiar([it], [trasladar(it, dx, dy)]);
  };
  const tecla = e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancelar(); } };
  const cancelarCtx = e => { e.preventDefault(); e.stopPropagation(); cancelar(); };
  document.addEventListener("pointermove", mover, true); document.addEventListener("pointerdown", soltar, true);
  document.addEventListener("keydown", tecla, true); document.addEventListener("contextmenu", cancelarCtx, true);
  lz.classList.add("an-moviendo");
  moviendo = { it, cancelar };
  aviso(t("anMoverAviso"));
}

/** «Mover» con el teclado (teclado.js): flechas (con Mayús, más rápido), Intro la deja, Escape cancela. */
function moverConTeclado(it) {
  if (moviendo) moviendo.cancelar();
  const cp = capaDe(it.pag), g = Visor.geomPagina(it.pag); if (!cp || !g) return;
  const b = cajaDe(it), lz = $("lienzo");
  const fan = document.createElement("div");
  fan.className = "an-fantasma";
  Object.assign(fan.style, { left: b.x * 100 + "%", top: b.y * 100 + "%", width: b.w * 100 + "%", height: b.h * 100 + "%" });
  cp.appendChild(fan);
  let dib = null;
  if (it.tipo !== "ext") {
    dib = ns("svg", { class: "an-fantasma-svg" });
    cp.appendChild(dib);
    dibujoDe(it, dib, cp.offsetWidth, cp.offsetHeight);
    dib.setAttribute("viewBox", `0 0 ${cp.offsetWidth} ${cp.offsetHeight}`);
  }
  let dx = 0, dy = 0;
  const pintar = () => {
    const r = g.el.getBoundingClientRect();
    const tr = `translate(${dx * r.width}px, ${dy * r.height}px)`;
    fan.style.transform = tr; if (dib) dib.style.transform = tr;
  };
  const fin = () => { document.removeEventListener("keydown", tecla, true); document.removeEventListener("pointerdown", cancelar, true); lz.classList.remove("an-moviendo"); moviendo = null; };
  const cancelar = () => { fin(); fan.remove(); if (dib) dib.remove(); };   // también con un clic del ratón (si no, el fantasma se quedaba)
  const tecla = async e => {
    const paso = e.shiftKey ? 0.04 : 0.005;
    const d = { ArrowLeft: [-paso, 0], ArrowRight: [paso, 0], ArrowUp: [0, -paso], ArrowDown: [0, paso] }[e.key];
    if (d) {
      dx = Math.min(Math.max(dx + d[0], -b.x), 1 - b.x - b.w); dy = Math.min(Math.max(dy + d[1], -b.y), 1 - b.y - b.h);
      pintar();
    } else if (e.key === "Escape") cancelar();
    else if (e.key === "Enter") {
      fin(); fan.remove(); if (dib) dib.remove();
      if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4) await cambiar([it], [trasladar(it, dx, dy)]);
    } else if (e.key !== "Shift") return;
    e.preventDefault(); e.stopImmediatePropagation();
  };
  lz.classList.add("an-moviendo");
  document.addEventListener("keydown", tecla, true);
  setTimeout(() => { if (moviendo && moviendo.cancelar === cancelar) document.addEventListener("pointerdown", cancelar, true); }, 0);
  moviendo = { it, cancelar };
  aviso(t("tcMoverAviso"));
}

// ---------------------------------------------------------------- deshacer y borrar
// Deshacer y rehacer son los comunes (organizar.js); aquí solo se guarda y se repone la lista de anotaciones de
// esta sesión, para que mover y borrar sigan funcionando con lo que haya en cada versión.
async function deshacer() { await colaCambios; await deshacerDoc(); }   // lo que esté en cola se escribe antes
window.borrarAnotSel = () => { if (activo) borrarSeleccion(); };   // botón borrar de la fila de arriba (PC)
// teclado.js: recorrer las anotaciones de una página con S, abrir su menú con Intro y moverlas con las flechas
window.anotMoviendo = () => !!moviendo;
window.anotTeclado = {
  async lista(pag) {
    if (!esPdf) return [];
    await escanearYa();
    return items.concat(externas).filter(it => it.pag === pag).map(it => ({ id: it.id, caja: cajaDe(it) }))
      .sort((a, b) => (a.caja.y - b.caja.y) || (a.caja.x - b.caja.x));
  },
  marcar(id) { if (!activo) activar(); sel = id; refrescar(); },
  seleccionada: () => (activo ? sel : null),
  // puntero de teclado (teclado.js): color y grosor de la herramienta puesta, y tirar el dibujo a medias sin escribirlo
  estado() {
    const h = activo && herr && HERR[herr]; if (!h) return null;
    const nota = herr === "nota";
    return { herr, tinta: !!h.tinta, arrastra: !!h.arrastra, toca: !!h.toca, conColor: !!h.color, conGrosor: !!(h.grosor || h.tam),
      hex: nota ? Notas.hex(Notas.COLORES[colorNota] || Notas.COLORES.amarillo) : hexDe(COLORES[color]), grosor,
      nombreColor: t("anC_" + (nota ? colorNota : color)) };
  },
  cambiarColor(d) {
    const h = activo && herr && HERR[herr]; if (!h || !h.color) return;
    if (herr === "nota") { const l = Object.keys(Notas.COLORES); colorNota = l[(l.indexOf(colorNota) + d + l.length) % l.length]; }
    else { const l = Object.keys(COLORES).filter(n => !(h.marca && n === "negro")); color = l[(l.indexOf(color) + d + l.length) % l.length]; }
    refrescar();
  },
  cambiarGrosor() { const h = activo && herr && HERR[herr]; if (!h || !(h.grosor || h.tam)) return; grosor = (grosor + 1) % 3; refrescar(); },
  hayTinta: () => !!tinta || !!gesto,
  tirarTinta() {
    clearTimeout(temporizadorTinta);
    if (gesto && gesto.cancelar) gesto.cancelar();
    const tt = tinta; tinta = null;
    if (tt) document.querySelectorAll(`#lienzo .an-capa[data-pag="${tt.pag}"] .an-svg polyline:not(.previa-edicion)`).forEach(p => p.remove());
  },
  soltar() { if (activo && sel) { sel = null; refrescar(); } },
  opciones(id) {
    const it = items.concat(externas).find(x => x.id === id); if (!it) return null;
    const b = cajaDe(it);
    return opcionesAnot(it, { pag: it.pag, fx: b.x + b.w / 2, fy: b.y + b.h / 2 }, "teclado");
  }
};
/** teclado.js: resalta, subraya o tacha el texto seleccionado (con el cursor de teclado) sin cambiar de herramienta. */
window.marcarSeleccion = async id => {
  if (!esPdf || !HERR[id] || !HERR[id].marca) return false;
  if (!seleccionPorPagina()) { aviso(t("anSinSeleccion")); return false; }
  if (!activo) activar();
  const antes = herr;
  herr = id;
  if (color === "negro") color = "amarillo";
  const p = aplicarMarca();   // lee la herramienta al empezar
  herr = antes;
  await p;
  actualizarModo(); refrescar();
  return true;
};
window.anotSel = () => (activo ? sel : null);
window.fotoAnotar = () => (activo ? items.map(x => ({ ...x })) : null);
window.ponerFotoAnotar = f => { if (!activo) return; items = f ? f.map(x => ({ ...x })) : []; sel = null; refrescar(); };
async function borrarSeleccion() {
  await vaciarTinta();
  const it = items.concat(externas).find(x => x.id === sel);
  if (!it) { aviso(t("anNadaSel")); return; }
  sel = null;
  await cambiar([it], []);
}

// ---------------------------------------------------------------- cambios en el documento (siempre por aquí)
/** Quita las anotaciones «antes» y escribe las «despues» (mismos /NM para mover). El historial común lo apunta editarDoc(). */
// Los cambios van EN COLA: si se confirma un trazo mientras el anterior aún se escribe, espera su turno (antes se perdía) y se
// puede seguir dibujando mientras tanto. ocupadoAn está puesto mientras quede alguno en la cola.
let colaCambios = Promise.resolve(), enCola = 0;
function cambiar(antes, despues) {
  if (!esPdf) return ocupadoAn ? Promise.resolve(false) : cambiarImagen(despues);
  // se ve YA (antes de escribir el PDF): el visor la quita al repintar la página con la de verdad dentro
  const previas = [];
  despues.forEach(b => {
    if (b.tipo === "ext" || (["tinta", "rect", "circulo", "flecha"].includes(b.tipo) && !antes.length)) return;   // trazos y formas nuevas ya dejan la suya
    previas.push(...ponerPrevia(b));
  });
  enCola++; ocupadoAn = true;
  const p = colaCambios.then(() => cambiarYa(antes, despues, previas)).finally(() => { if (--enCola === 0) ocupadoAn = false; });
  colaCambios = p.catch(() => {});
  return p;
}
async function cambiarYa(antes, despues, previas) {
  try {
    const hecho = await editarDoc(async (d, L) => {
      for (const a of antes) {
        if (a.tipo !== "ext") { quitarAnot(d, L, a); continue; }
        const b = despues.find(x => x.id === a.id);
        if (b) moverExt(d, L, a, b); else borrarExt(d, L, a);
      }
      for (const b of despues) if (b.tipo !== "ext") await escribirAnot(d, L, b);
    }, { suave: true, paginas: antes.concat(despues).map(x => x.pag),   // solo cambia el contenido de esas páginas: el visor las repinta en segundo plano
      diferir: !antes.length && despues.every(b => b.tipo !== "ext") });   // algo NUEVO que ya se ve con su vista previa: sin repintar la página entera
    if (!hecho) { previas.forEach(x => x.remove()); return false; }
    // la vista NO se toca: el cambio es suave (editarDoc no mueve nada) y, mientras se guardaba, se ha podido seguir desplazando
    if (activo) {
      const quitar = new Set(antes.map(x => x.id));
      items = items.filter(x => !quitar.has(x.id)).concat(despues.filter(x => x.tipo !== "ext"));
      externas = externas.filter(x => !quitar.has(x.id));
      escBytes = antes.concat(despues).some(x => x.tipo === "ext") ? null : bytesDoc;   // solo si se tocó una anotación que ya traía el PDF se vuelven a leer (no hace falta abrir el PDF otra vez con pdf-lib)
      refrescar();
    }
    return true;
  } catch (er) { previas.forEach(x => x.remove()); throw er; }
}

/** Grosor del trazo en píxeles de una imagen: relativo a su tamaño (a 800 px de lado mayor valen los puntos tal cual). */
const kImagen = (w, h) => Math.max(0.5, Math.max(w, h) / 800);
/** Imagen abierta: el trazo se quema en la propia imagen (nueva versión con deshacer, en imagenes.js). */
async function cambiarImagen(despues) {
  const it = despues.find(x => x.tipo === "tinta");
  if (!it) return false;
  ocupadoAn = true;
  try {
    const ok = await Imagenes.dibujarTrazos(it.trazos, hexDe(COLORES[it.color]), GROSORES[it.grosor] * kImagen(it.vw, it.vh));
    if (ok && activo) refrescar();
    return ok;
  } finally { ocupadoAn = false; }
}

// ---------------------------------------------------------------- 1. marcar texto seleccionado
async function aplicarMarca() {
  const h = herr && HERR[herr];
  if (!h || !h.marca) return;
  const sp = seleccionPorPagina();
  if (!sp) { aviso(t("anSinSeleccion")); return; }
  const nuevos = [];
  sp.porPag.forEach((quads, pag) => {
    const g = Visor.geomPagina(pag);
    nuevos.push({ id: nuevoId(), tipo: "marca", sub: h.sub, pag, color, vw: g.w, vh: g.h, quads });
  });
  window.getSelection().removeAllRanges();
  await cambiar([], nuevos);
}

/** Texto seleccionado en las páginas, repartido por página: {porPag: Map(pag → [[x, y, w, h]…] por línea, en fracciones de la página vista), texto} o null. */
function seleccionPorPagina() {
  const s = window.getSelection();
  if (!s || s.isCollapsed || !s.rangeCount) return null;
  const rects = rectsDeTexto(s.getRangeAt(0));
  if (!rects.length) return null;
  const marcos = Array.from(document.querySelectorAll("#lienzo .pagina")).map(el => ({ el, r: el.getBoundingClientRect() }));
  const porPag = new Map();
  rects.forEach(q => {
    const cx = (q.left + q.right) / 2, cy = (q.top + q.bottom) / 2;
    const m = marcos.find(k => cx >= k.r.left && cx <= k.r.right && cy >= k.r.top && cy <= k.r.bottom);
    if (!m) return;
    const i = Visor.indiceDePagina(m.el); if (i < 0) return;
    if (!porPag.has(i)) porPag.set(i, []);
    porPag.get(i).push([(q.left - m.r.left) / m.r.width, (q.top - m.r.top) / m.r.height, q.width / m.r.width, q.height / m.r.height]);
  });
  if (!porPag.size) return null;
  porPag.forEach((qs, pag) => porPag.set(pag, unirLineas(qs)));
  return { porPag, texto: s.toString() };
}

/** Rectángulos de pantalla del texto de la selección (solo nodos de texto de la capa de texto de pdf.js). */
function rectsDeTexto(rg) {
  const raiz = rg.commonAncestorContainer.nodeType === 3 ? rg.commonAncestorContainer.parentNode : rg.commonAncestorContainer;
  const out = [], tw = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
  const una = n => {
    if (!rg.intersectsNode(n) || !n.parentElement || !n.parentElement.closest(".textLayer")) return;
    const r = document.createRange(); r.selectNodeContents(n);
    if (n === rg.startContainer) r.setStart(n, rg.startOffset);
    if (n === rg.endContainer) r.setEnd(n, rg.endOffset);
    for (const q of r.getClientRects()) if (q.width > 1 && q.height > 2) out.push(q);
  };
  if (raiz.nodeType === 3) una(raiz);
  while (tw.nextNode()) una(tw.currentNode);
  return out;
}

/** Junta los trozos de una misma línea (varios spans) para que el resaltado no se oscurezca donde se tocan. */
function unirLineas(qs) {
  qs.sort((a, b) => (a[1] - b[1]) || (a[0] - b[0]));
  const res = [];
  qs.forEach(q => {
    const u = res.find(r => Math.abs(r[1] - q[1]) < r[3] * 0.4 && Math.abs((r[1] + r[3]) - (q[1] + q[3])) < r[3] * 0.4 && q[0] <= r[0] + r[2] + r[3] * 0.8 && q[0] + q[2] >= r[0] - r[3] * 0.8);
    if (!u) { res.push(q.slice()); return; }
    const x0 = Math.min(u[0], q[0]), y0 = Math.min(u[1], q[1]), x1 = Math.max(u[0] + u[2], q[0] + q[2]), y1 = Math.max(u[1] + u[3], q[1] + q[3]);
    u[0] = x0; u[1] = y0; u[2] = x1 - x0; u[3] = y1 - y0;
  });
  return res;
}

function nuevoId() { return "nata-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

// ---------------------------------------------------------------- 2-4. dibujar, texto, nota y formas con el puntero
function alPulsar(e) {
  if (!activo) return;
  if (ocupadoAn && !(herr && HERR[herr])) return;   // mientras se escribe se puede seguir dibujando (va en cola), no seleccionar ni mover
  if (e.target.closest && e.target.closest(".cen-x, .enl-caja, .med-etq, .edt-caja")) return;   // la ✕ de un recuadro pendiente de censurar o un enlace (enlaces.js)
  const h = herr && HERR[herr];
  if (!h) { if (!(e.target.closest && e.target.closest(".an-hit")) && sel) { sel = null; refrescar(); } return; }
  if (h.marca) return;                            // seleccionar texto: lo hace el navegador
  if (e.pointerType === "mouse" && e.button !== 0) return;
  if (gesto) { if (e.pointerType === "touch" && gesto.cancelar) gesto.cancelar(); return; }   // un segundo dedo cancela el trazo y deja el gesto al visor
  const marco = e.target.closest ? e.target.closest(".pagina") : null; if (!marco) return;
  const pag = Visor.indiceDePagina(marco); if (pag < 0) return;
  if (e.pointerType !== "touch") e.preventDefault();
  e.stopPropagation();
  if (h.medir) { if (window.medirPulsar) window.medirPulsar(e, pag, marco); return; }   // medir.js lleva su propio gesto
  if (tinta && tinta.pag !== pag) vaciarTinta();
  clearTimeout(temporizadorTinta);
  const g = Visor.geomPagina(pag), r = g.el.getBoundingClientRect(), lz = $("lienzo");
  const fx = x => Math.min(1, Math.max(0, (x - r.left) / r.width)), fy = y => Math.min(1, Math.max(0, (y - r.top) / r.height));
  const cp = capaDe(pag), svg = cp.querySelector(".an-svg");
  svg.setAttribute("viewBox", `0 0 ${r.width} ${r.height}`);
  const px = (GROSORES[grosor] * (esPdf ? 1 : kImagen(g.w, g.h)) * r.width) / g.w;   // grosor del trazo en píxeles de pantalla
  const col = hexDe(COLORES[color]);
  gesto = { pag, id: e.pointerId, x0: e.clientX, y0: e.clientY, p0: [fx(e.clientX), fy(e.clientY)], pts: [[fx(e.clientX), fy(e.clientY)]], movido: 0 };
  let prev = null;
  if (h.tinta) {
    prev = ns("polyline", { fill: "none", stroke: col, "stroke-width": px, "stroke-linecap": "round", "stroke-linejoin": "round",
      points: `${gesto.pts[0][0] * r.width},${gesto.pts[0][1] * r.height}` });   // el primer punto; los demás se van añadiendo
    svg.appendChild(prev);
  } else if (h.arrastra) {
    prev = ns(herr === "rect" || herr === "censurar" || herr === "enlace" || herr === "editartexto" ? "rect" : herr === "circulo" ? "ellipse" : "line", { fill: "none", stroke: col, "stroke-width": px, "stroke-linecap": "round" });
    if (herr === "censurar") setA(prev, { fill: "rgba(220,30,30,.28)", stroke: "#d11", "stroke-width": 2, "stroke-dasharray": "6 4" });
    if (herr === "editartexto") setA(prev, { fill: "rgba(26,92,217,.10)", stroke: "#1a5cd9", "stroke-width": 1.5, "stroke-dasharray": "5 4" });
    if (herr === "enlace") setA(prev, { fill: "rgba(26,92,217,.15)", stroke: "#1a5cd9", "stroke-width": 2, "stroke-dasharray": "6 4" });
    svg.appendChild(prev);
  }
  try { lz.setPointerCapture(e.pointerId); } catch (er) { /* sin captura */ }
  gesto.cancelar = () => {   // un segundo dedo: se tira el trazo
    lz.removeEventListener("pointermove", mover); lz.removeEventListener("pointerup", soltar); lz.removeEventListener("pointercancel", soltar);
    const G = gesto; gesto = null;
    if (G) { try { lz.releasePointerCapture(G.id); } catch (er) { /* ya suelto */ } }
    if (prev) prev.remove();
  };
  const mover = m => {
    if (!gesto || m.pointerId !== gesto.id) return;
    if (m.cancelable && m.pointerType !== "touch") m.preventDefault();
    const x = fx(m.clientX), y = fy(m.clientY);
    gesto.movido = Math.max(gesto.movido, Math.hypot(m.clientX - gesto.x0, m.clientY - gesto.y0));
    if (h.tinta) {
      const u = gesto.pts[gesto.pts.length - 1];
      if (Math.hypot((x - u[0]) * r.width, (y - u[1]) * r.height) >= 2) {
        gesto.pts.push([x, y]);
        // se añade solo el punto nuevo (reescribir todos en cada movimiento iba a peor cuanto más largo era el trazo)
        try { const sp = svg.createSVGPoint(); sp.x = x * r.width; sp.y = y * r.height; prev.points.appendItem(sp); }
        catch (er) { prev.setAttribute("points", gesto.pts.map(p => `${p[0] * r.width},${p[1] * r.height}`).join(" ")); }
      }
    } else if (h.arrastra) {
      const a = gesto.p0, ax = a[0] * r.width, ay = a[1] * r.height, bx = x * r.width, by = y * r.height;
      if (herr === "rect" || herr === "censurar" || herr === "enlace" || herr === "editartexto") setA(prev, { x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay) });
      else if (herr === "circulo") setA(prev, { cx: (ax + bx) / 2, cy: (ay + by) / 2, rx: Math.abs(bx - ax) / 2, ry: Math.abs(by - ay) / 2 });
      else setA(prev, { x1: ax, y1: ay, x2: bx, y2: by, "marker-end": "" });
      gesto.fin = [x, y];
    }
  };
  const soltar = async m => {
    if (!gesto || m.pointerId !== gesto.id) return;
    lz.removeEventListener("pointermove", mover); lz.removeEventListener("pointerup", soltar); lz.removeEventListener("pointercancel", soltar);
    const G = gesto; gesto = null;
    try { lz.releasePointerCapture(G.id); } catch (er) { /* ya suelto */ }
    if (m.type === "pointercancel") { if (prev) prev.remove(); return; }
    if (h.tinta) {
      if (G.pts.length === 1) G.pts.push([G.pts[0][0] + 0.0005, G.pts[0][1]]);   // un toque deja un punto
      if (!tinta) tinta = { pag, trazos: [], color, grosor };
      tinta.trazos.push(G.pts);
      temporizadorTinta = setTimeout(() => confirmarTinta(true), PAUSA_TINTA);   // el trazo (polilínea) queda a la vista hasta confirmar
    } else if (h.arrastra) {
      const fin = G.fin || G.p0, a = G.p0;
      const dxp = Math.abs(fin[0] - a[0]) * r.width, dyp = Math.abs(fin[1] - a[1]) * r.height;
      if (herr === "editartexto") {   // un toque elige una línea; arrastrar un recuadro, varias seguidas (editartexto.js)
        if (prev) prev.remove();
        if (window.editarTextoAbrir) window.editarTextoAbrir(pag, a, dxp < 6 && dyp < 6 ? a : fin);
        return;
      }
      if (herr === "flecha" ? Math.hypot(dxp, dyp) < 12 : (dxp < 6 || dyp < 6)) { if (prev) prev.remove(); return; }
      if (herr === "censurar") { if (prev) prev.remove(); if (window.censurarAnadir) window.censurarAnadir(pag, a, fin); return; }
      if (herr === "enlace") { if (prev) prev.remove(); if (window.enlaceNuevo) window.enlaceNuevo(pag, a, fin); return; }
      if (prev) ponerPreviaAn(prev, pag);   // la forma dibujada se queda a la vista hasta que el visor repinte la página con ella dentro
      const base = { id: nuevoId(), pag, color, grosor, vw: g.w, vh: g.h };
      const it = herr === "flecha" ? { ...base, tipo: "flecha", x1: a[0], y1: a[1], x2: fin[0], y2: fin[1] }
        : { ...base, tipo: herr, x: Math.min(a[0], fin[0]), y: Math.min(a[1], fin[1]), w: Math.abs(fin[0] - a[0]), h: Math.abs(fin[1] - a[1]) };
      if (!(await cambiar([], [it])) && prev) prev.remove();
    } else if (h.toca) {
      if (G.movido > 10) return;
      await pedirTexto(pag, G.p0, g);
    }
  };
  lz.addEventListener("pointermove", mover); lz.addEventListener("pointerup", soltar); lz.addEventListener("pointercancel", soltar);
}

/** Deja un trazo o forma ya dibujado como vista previa de lo que se está escribiendo en el PDF: el visor la quita al repintar esa página. */
function ponerPreviaAn(el, pag) { el.classList.add("previa-edicion"); el.dataset.pag = pag; el.removeAttribute("stroke-dasharray"); }
function ns(tag, at) { const el = document.createElementNS("http://www.w3.org/2000/svg", tag); setA(el, at); return el; }
function setA(el, at) { Object.keys(at).forEach(k => el.setAttribute(k, at[k])); }

/** Escribe en el PDF el dibujo a mano pendiente (varios trazos = una sola anotación Ink con varias listas). */
async function confirmarTinta(registrar) {
  clearTimeout(temporizadorTinta);
  const tt = tinta; tinta = null;
  if (!tt) return;
  const cp = document.querySelector(`#lienzo .an-capa[data-pag="${tt.pag}"] .an-svg`);
  const g = Visor.geomPagina(tt.pag);
  if (!g) return;
  const it = { id: nuevoId(), tipo: "tinta", pag: tt.pag, color: tt.color, grosor: tt.grosor, vw: g.w, vh: g.h, trazos: tt.trazos };
  if (cp && cp.isConnected) cp.querySelectorAll("polyline").forEach(p => ponerPreviaAn(p, tt.pag));   // se quedan a la vista hasta que el visor repinte la página
  const ok = await cambiar([], [it], registrar !== false);
  if (!ok && cp && cp.isConnected) cp.querySelectorAll("polyline.previa-edicion").forEach(p => p.remove());
}
/** Confirma ya lo pendiente (antes de cambiar de herramienta, deshacer o guardar). */
async function vaciarTinta() { if (tinta) await confirmarTinta(true); }

// ---------------------------------------------------------------- texto y notas
async function medirTexto(texto, tam, maxAncho) {
  const L = await cargarPdfLib();
  if (!fuenteMedir) fuenteMedir = L.PDFDocument.create().then(dd => dd.embedFont(L.StandardFonts.Helvetica));
  const f = await fuenteMedir;
  const ancho = s => f.widthOfTextAtSize(s, tam);   // lanza si hay caracteres que Helvetica no tiene
  const lineas = [];
  let cur = "";
  texto.replace(/\s+/g, " ").trim().split(" ").forEach(pal => {
    const prueba = cur ? cur + " " + pal : pal;
    if (cur && ancho(prueba) > maxAncho) { lineas.push(cur); cur = pal; } else cur = prueba;
  });
  if (cur) lineas.push(cur);
  const w = Math.max(...lineas.map(ancho)) + 6, h = lineas.length * tam * ALTO_LINEA + 4;
  return { lineas, w, h };
}

async function pedirTexto(pag, p0, g) {
  if (herr === "nota") {   // la notita de pósit (notas.js) junto al sitio tocado; el texto va en /Contents, admite cualquier letra
    const w = TAM_NOTA / g.w, h = TAM_NOTA / g.h, x = Math.min(p0[0], 1 - w), y = Math.min(p0[1], 1 - h);
    const r0 = g.el.getBoundingClientRect(), ancla = { left: r0.left + x * r0.width, top: r0.top + y * r0.height,
      right: r0.left + (x + w) * r0.width, bottom: r0.top + (y + h) * r0.height };
    const r = await Notas.escribirNueva(ancla, colorNota);
    if (!r) return;
    colorNota = r.color;
    await cambiar([], [{ id: nuevoId(), pag, color: "n_" + r.color, grosor, vw: g.w, vh: g.h, tipo: "nota", texto: r.texto, x, y, w, h }]);
    return;
  }
  const r = await dialogo({ titulo: t("anTextoTitulo"), campo: { valor: "" },
    botones: [{ texto: t("cancelar"), valor: null }, { texto: t("aceptar"), valor: "ok", clase: "primario" }] });
  const texto = (r.valor || "").trim();
  if (r.boton !== "ok" || !texto) return;
  const base = { id: nuevoId(), pag, color, grosor, vw: g.w, vh: g.h };
  const tam = TAMANOS[grosor];
  let m;
  try { m = await medirTexto(texto, tam, Math.min(g.w * 0.7, g.w * (1 - p0[0]) < 80 ? g.w * 0.7 : g.w * (1 - p0[0]) - 4)); }
  catch (e) { aviso(t("firCaracteres")); return; }
  const w = Math.min(m.w / g.w, 1), h = Math.min(m.h / g.h, 1);
  await cambiar([], [{ ...base, tipo: "texto", texto, tam, lineas: m.lineas, x: Math.min(p0[0], 1 - w), y: Math.min(p0[1], 1 - h), w, h }]);
}

// ================================================================ ANOTACIONES QUE YA TRAÍA EL PDF
/** Lee con pdf-lib las anotaciones de los tipos que sabemos manejar y que no son de esta sesión (sin /NM de items). */
async function escanear() {
  const bytes = bytesDoc; escBytes = bytes;
  if (!bytes || !esPdf) { externas = []; return; }
  try {
    const L = await cargarPdfLib(), d = await docDe(bytes);   // solo se lee: el mismo que usará editarDoc
    const mios = new Set(items.map(x => x.id)), out = [];
    d.getPages().forEach((pagina, pag) => {
      const arr = pagina.node.lookupMaybe(L.PDFName.of("Annots"), L.PDFArray);
      if (!arr || out.length >= MAX_EXT) return;
      const { aPdf, vw, vh } = conversorPagina(pagina);
      const A = aPdf(0, 0), U = aPdf(1, 0), V = aPdf(0, 1), ux = U[0] - A[0], uy = U[1] - A[1], vx = V[0] - A[0], vy = V[1] - A[1];
      const aVista = (x, y) => [((x - A[0]) * ux + (y - A[1]) * uy) / (ux * ux + uy * uy), ((x - A[0]) * vx + (y - A[1]) * vy) / (vx * vx + vy * vy)];   // inversa de aPdf (los ejes son ortogonales)
      for (let k = 0; k < arr.size() && out.length < MAX_EXT; k++) {
        try {
          const ref = arr.get(k);
          if (!(ref instanceof L.PDFRef)) continue;
          const dic = arr.lookupMaybe(k, L.PDFDict); if (!dic) continue;
          const st = dic.lookupMaybe(L.PDFName.of("Subtype"), L.PDFName), sub = st ? st.decodeText() : "";
          if (!TIPOS_EXT.includes(sub)) continue;
          const fl = dic.lookupMaybe(L.PDFName.of("F"), L.PDFNumber);
          if (fl && (fl.asNumber() & 2)) continue;   // oculta
          const nm = nombreNM(dic, L); if (nm && mios.has(nm)) continue;
          const r = dic.lookupMaybe(L.PDFName.of("Rect"), L.PDFArray); if (!r || r.size() < 4) continue;
          const n = [0, 1, 2, 3].map(i => r.lookup(i, L.PDFNumber).asNumber());
          const p = [aVista(n[0], n[1]), aVista(n[2], n[3])];
          const x0 = Math.max(0, Math.min(p[0][0], p[1][0]) / vw), x1 = Math.min(1, Math.max(p[0][0], p[1][0]) / vw);
          const y0 = Math.max(0, Math.min(p[0][1], p[1][1]) / vh), y1 = Math.min(1, Math.max(p[0][1], p[1][1]) / vh);
          if (!(x1 > x0 && y1 > y0)) continue;
          const ct = dic.lookupMaybe(L.PDFName.of("Contents"), L.PDFString, L.PDFHexString);
          out.push({ id: "ext:" + ref.objectNumber + " " + ref.generationNumber, tipo: "ext", sub, ref: ref.objectNumber + " " + ref.generationNumber, pag, vw, vh, x: x0, y: y0, w: x1 - x0, h: y1 - y0, texto: ct ? ct.decodeText() : "" });
        } catch (er) { /* anotación rara: se ignora */ }
      }
    });
    if (bytes !== bytesDoc || ocupadoOrg) { escBytes = null; return; }   // mientras se leía cambió (o se está cambiando: el PDFDocument es compartido) el documento: se repetirá
    externas = out;
    if (sel && String(sel).startsWith("ext:") && !out.some(x => x.id === sel)) sel = null;
  } catch (er) { externas = []; }
}

/** Busca en /Annots de la página la anotación con esa ref ("N G"); devuelve {arr, k, dic, ref}. */
function buscarExt(d, L, it) {
  const arr = d.getPage(it.pag).node.lookupMaybe(L.PDFName.of("Annots"), L.PDFArray);
  if (!arr) return null;
  for (let k = 0; k < arr.size(); k++) {
    const ref = arr.get(k);
    if (ref instanceof L.PDFRef && ref.objectNumber + " " + ref.generationNumber === it.ref) {
      const dic = arr.lookupMaybe(k, L.PDFDict); if (dic) return { arr, k, dic, ref };
    }
  }
  return null;
}

/** Suma (dx, dy) a una lista plana de números x y x y… (QuadPoints, Vertices, L, CL, InkList). */
function sumarPares(L, arr, dx, dy) {
  for (let k = 0; k < arr.size(); k++) {
    const v = arr.lookupMaybe(k, L.PDFNumber); if (!v) continue;
    arr.set(k, L.PDFNumber.of(num(v.asNumber() + (k % 2 ? dy : dx))));
  }
}

/** Mueve una anotación ya existente: /Rect y la geometría propia de su tipo; el /AP no se toca (su BBox se reajusta solo al /Rect). */
function moverExt(d, L, a, b) {
  const f = buscarExt(d, L, a); if (!f) return;
  const { aPdf, vw, vh } = conversorPagina(d.getPage(a.pag)), O = aPdf(0, 0), P = aPdf((b.x - a.x) * vw, (b.y - a.y) * vh);
  const dx = P[0] - O[0], dy = P[1] - O[1];
  for (const nombre of ["Rect", "QuadPoints", "Vertices", "L", "CL"]) {
    const arr = f.dic.lookupMaybe(L.PDFName.of(nombre), L.PDFArray); if (arr) sumarPares(L, arr, dx, dy);
  }
  const tinta = f.dic.lookupMaybe(L.PDFName.of("InkList"), L.PDFArray);
  if (tinta) for (let k = 0; k < tinta.size(); k++) { const l = tinta.lookupMaybe(k, L.PDFArray); if (l) sumarPares(L, l, dx, dy); }
}

/** Borra una anotación ya existente (y su ventanita /Popup si la tiene). */
function borrarExt(d, L, a) {
  const f = buscarExt(d, L, a); if (!f) return;
  const pop = f.dic.get(L.PDFName.of("Popup"));
  f.arr.remove(f.k); d.context.delete(f.ref);
  if (pop instanceof L.PDFRef) {
    for (let k = f.arr.size() - 1; k >= 0; k--) if (f.arr.get(k) === pop || (f.arr.get(k) instanceof L.PDFRef && f.arr.get(k).toString() === pop.toString())) f.arr.remove(k);
    d.context.delete(pop);
  }
}

// ================================================================ ESCRIBIR EN EL PDF (pdf-lib, a mano)
function fechaPdf() {
  const d = new Date(), p = n => String(n).padStart(2, "0");
  return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}
function anotsDe(pagina, L) {
  let a = pagina.node.lookupMaybe(L.PDFName.of("Annots"), L.PDFArray);
  if (!a) { a = pagina.doc.context.obj([]); pagina.node.set(L.PDFName.of("Annots"), a); }
  return a;
}
const nombreNM = (d, L) => { const v = d.lookupMaybe(L.PDFName.of("NM"), L.PDFString, L.PDFHexString); return v ? v.decodeText() : null; };

/** Quita de la página la anotación con ese /NM. */
function quitarAnot(d, L, it) {
  const pagina = d.getPage(it.pag), arr = pagina.node.lookupMaybe(L.PDFName.of("Annots"), L.PDFArray);
  if (!arr) return;
  for (let k = arr.size() - 1; k >= 0; k--) {
    const dic = arr.lookupMaybe(k, L.PDFDict);
    if (dic && nombreNM(dic, L) === it.id) { const ref = arr.get(k); arr.remove(k); if (ref instanceof L.PDFRef) d.context.delete(ref); }
  }
}

const rgbOp = (c, trazo) => c.map(f2).join(" ") + (trazo ? " RG" : " rg");
function caja(pts, pad = 0) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
}

/** Crea la anotación (con su apariencia) y la añade a /Annots de su página. */
async function escribirAnot(d, L, it) {
  const pagina = d.getPage(it.pag), ctx = d.context, { aPdf, vw, vh, giro } = conversorPagina(pagina);
  const V = (fx, fy) => aPdf(fx * vw, fy * vh);   // fracción de la página vista → punto PDF
  const col = colDe(it.color), lw = GROSORES[it.grosor];
  let sub, rect, extra = {}, cont = "", recursos = {};

  if (it.tipo === "marca") {
    sub = it.sub;
    const quads = [], pts = [];
    let c = it.sub === "Highlight" ? "/GS gs " + rgbOp(col) + "\n" : rgbOp(col, true) + "\n";
    it.quads.forEach(q => {
      const TL = V(q[0], q[1]), TR = V(q[0] + q[2], q[1]), BL = V(q[0], q[1] + q[3]), BR = V(q[0] + q[2], q[1] + q[3]);
      quads.push(...TL, ...TR, ...BL, ...BR); pts.push(TL, TR, BL, BR);
      if (it.sub === "Highlight") c += `${f2(TL[0])} ${f2(TL[1])} m ${f2(TR[0])} ${f2(TR[1])} l ${f2(BR[0])} ${f2(BR[1])} l ${f2(BL[0])} ${f2(BL[1])} l h f\n`;
      else {
        const alto = q[3] * vh, grueso = Math.min(2, Math.max(0.7, alto * 0.08));
        const fy = it.sub === "Underline" ? q[1] + q[3] - (grueso / vh) : q[1] + q[3] * 0.55;
        const A = V(q[0], fy), B = V(q[0] + q[2], fy);
        c += `${f2(grueso)} w ${f2(A[0])} ${f2(A[1])} m ${f2(B[0])} ${f2(B[1])} l S\n`;
      }
    });
    cont = c; rect = caja(pts, 1.5);
    extra = { QuadPoints: quads.map(num) };
    if (it.sub === "Highlight") {
      extra.CA = ALFA_RESALTE;
      recursos = { ExtGState: { GS: { Type: "ExtGState", BM: "Multiply", ca: ALFA_RESALTE, CA: ALFA_RESALTE } } };
    }
  } else if (it.tipo === "tinta") {
    sub = "Ink";
    const listas = it.trazos.map(tr => tr.map(p => V(p[0], p[1])));
    cont = `${f2(lw)} w 1 J 1 j ${rgbOp(col, true)}\n` + listas.map(l => l.map((p, k) => `${f2(p[0])} ${f2(p[1])} ${k ? "l" : "m"}`).join(" ") + " S").join("\n");
    rect = caja([].concat(...listas), lw / 2 + 1);
    extra = { InkList: listas.map(l => [].concat(...l).map(num)), BS: { Type: "Border", W: lw }, CA: 1 };
  } else if (it.tipo === "rect" || it.tipo === "circulo") {
    sub = it.tipo === "rect" ? "Square" : "Circle";
    const A = V(it.x, it.y), B = V(it.x + it.w, it.y + it.h), s = caja([A, B]);   // forma real
    const m = lw / 2;
    rect = [s[0] - m, s[1] - m, s[2] + m, s[3] + m];
    cont = `${f2(lw)} w ${rgbOp(col, true)}\n`;
    if (it.tipo === "rect") cont += `${f2(s[0])} ${f2(s[1])} ${f2(s[2] - s[0])} ${f2(s[3] - s[1])} re S`;
    else {
      const cx = (s[0] + s[2]) / 2, cy = (s[1] + s[3]) / 2, rx = (s[2] - s[0]) / 2, ry = (s[3] - s[1]) / 2, k = 0.5523;
      cont += `${f2(cx + rx)} ${f2(cy)} m ` +
        `${f2(cx + rx)} ${f2(cy + ry * k)} ${f2(cx + rx * k)} ${f2(cy + ry)} ${f2(cx)} ${f2(cy + ry)} c ` +
        `${f2(cx - rx * k)} ${f2(cy + ry)} ${f2(cx - rx)} ${f2(cy + ry * k)} ${f2(cx - rx)} ${f2(cy)} c ` +
        `${f2(cx - rx)} ${f2(cy - ry * k)} ${f2(cx - rx * k)} ${f2(cy - ry)} ${f2(cx)} ${f2(cy - ry)} c ` +
        `${f2(cx + rx * k)} ${f2(cy - ry)} ${f2(cx + rx)} ${f2(cy - ry * k)} ${f2(cx + rx)} ${f2(cy)} c S`;
    }
    extra = { BS: { Type: "Border", W: lw }, RD: [m, m, m, m], CA: 1 };
  } else if (it.tipo === "flecha") {
    sub = "Line";
    const A = V(it.x1, it.y1), B = V(it.x2, it.y2), ang = Math.atan2(B[1] - A[1], B[0] - A[0]), hl = Math.max(9, lw * 4.5);
    const W1 = [B[0] + hl * Math.cos(ang + Math.PI - 0.5), B[1] + hl * Math.sin(ang + Math.PI - 0.5)];
    const W2 = [B[0] + hl * Math.cos(ang + Math.PI + 0.5), B[1] + hl * Math.sin(ang + Math.PI + 0.5)];
    cont = `${f2(lw)} w 1 J 1 j ${rgbOp(col, true)}\n${f2(A[0])} ${f2(A[1])} m ${f2(B[0])} ${f2(B[1])} l S\n` +
      `${f2(W1[0])} ${f2(W1[1])} m ${f2(B[0])} ${f2(B[1])} l ${f2(W2[0])} ${f2(W2[1])} l S`;
    rect = caja([A, B, W1, W2], lw / 2 + 1);
    extra = { L: [...A, ...B].map(num), LE: ["None", "OpenArrow"], BS: { Type: "Border", W: lw }, CA: 1 };
  } else {   // «texto» (FreeText) y «nota» (Text): se dibujan en un recuadro local con el origen abajo a la izquierda, ya girado como la página
    const u = it.x * vw, v = it.y * vh, w = it.w * vw, h = it.h * vh;
    const [ox, oy] = aPdf(u, v + h), cs = [1, 0, -1, 0][giro / 90], sn = [0, 1, 0, -1][giro / 90];
    const giroCm = `${cs} ${sn} ${-sn || 0} ${cs} ${f2(ox)} ${f2(oy)} cm`;
    rect = caja([aPdf(u, v), aPdf(u + w, v + h)]);
    if (it.tipo === "nota") {   // sin girar: los lectores pintan las notas /Text siempre derechas (como NoRotate)
      sub = "Text";
      const x0 = Math.min(rect[0], rect[2]), y0 = Math.min(rect[1], rect[3]);
      cont = `q 1 0 0 1 ${f2(x0)} ${f2(y0)} cm\n${rgbOp(col)} 0.5 0.5 ${f2(w - 1)} ${f2(h - 1)} re f 0.2 0.2 0.2 RG 1 w 0.5 0.5 ${f2(w - 1)} ${f2(h - 1)} re S\n` +
        [0.28, 0.5, 0.72].map(k => `1.2 w ${f2(w * 0.22)} ${f2(h * k)} m ${f2(w * 0.78)} ${f2(h * k)} l S`).join("\n") + "\nQ";
      extra = { Contents: L.PDFHexString.fromText(it.texto), Name: "Note", Open: false, CA: 1 };
    } else {
      sub = "FreeText";
      const font = await fuenteDe(d, L);
      cont = `q ${giroCm}\nBT /Helv ${it.tam} Tf ${rgbOp(col)}\n` +
        it.lineas.map((ln, k) => `1 0 0 1 3 ${f2(h - 2 - it.tam * 0.8 - k * it.tam * ALTO_LINEA)} Tm ${font.encodeText(ln).toString()} Tj`).join("\n") + "\nET Q";
      recursos = { Font: { Helv: font.ref } };
      extra = { Contents: L.PDFHexString.fromText(it.texto), DA: L.PDFString.of(`/Helv ${it.tam} Tf ${rgbOp(col)}`), Q: 0, Border: [0, 0, 0] };
    }
  }

  const ap = ctx.register(ctx.stream(cont, { Type: "XObject", Subtype: "Form", BBox: rect.map(num), Resources: recursos }));
  const datos = {
    Type: "Annot", Subtype: sub, Rect: rect.map(num), F: 4,
    NM: L.PDFString.of(it.id), T: L.PDFString.of("Nata PDF"), M: L.PDFString.of(fechaPdf()),
    C: col.map(num), P: pagina.ref, AP: { N: ap }, ...extra
  };
  if (sub === "FreeText") delete datos.C;   // en FreeText /C sería el color de FONDO del recuadro
  const dic = ctx.obj(datos);
  anotsDe(pagina, L).push(ctx.register(dic));
}

const fuentes = new WeakMap();   // una fuente Helvetica por documento abierto en pdf-lib
function fuenteDe(d, L) {
  if (!fuentes.has(d)) fuentes.set(d, d.embedFont(L.StandardFonts.Helvetica));
  return fuentes.get(d);
}

/** notas.js cambió o borró una nota en el PDF: si es de esta sesión se pone al día su copia (si no, al moverla volvería el texto viejo). */
window.anotarCambioNota = (nm, cambio) => {
  const it = items.find(x => x.id === nm); if (!it) return;
  if (cambio.borrar) { items = items.filter(x => x !== it); if (sel === nm) sel = null; }
  else { it.texto = cambio.texto; if (cambio.color) it.color = "n_" + cambio.color; }
  refrescar();
};
window.herramientasAnotar = herramientasAnotar;
window.pintarFilaAnotar = pintarFilaAnotar;
window.usarDeFilaAnotar = usarDeFila;
window.repartirFilaAnotar = repartirFila;
window.olvidarAnotaciones = () => { items = []; sel = null; if (activo) refrescar(); };   // tras quitar todas las anotaciones (paginas.js): no deben quedar cajas de las borradas
window.salirAnotar = salirAnotar;
window.refrescarAnotar = refrescar;                         // censurar.js: tras cambiar los recuadros pendientes
window.vaciarAnotar = async () => { await vaciarTinta(); await colaCambios; };   // trazo a medias + lo que quede en cola
window.elegirHerrAnotar = elegirHerr;                       // barrita flotante del visor de PC
window.seleccionAnotar = seleccionPorPagina;                  // enlaces.js: enlazar el texto seleccionado
window.herrAnotarActual = () => (activo && herr ? herr : null);
window.anotarOcupado = () => ocupadoAn;                    // pestañas: no se cambia de documento a medio escribir
})();
