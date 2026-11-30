// Nata PDF: extras del visor SOLO para el ordenador (ventana ≥ 900 px; en el móvil todo esto está escondido con .solo-pc):
//  A. columna fija de iconos a la derecha (Índice, Comentarios, Propiedades, Adjuntos, atajos, buscar y ⋮) con su panel en el hueco de la bandeja,
//  B. barrita flotante y arrastrable (Seleccionar, Mano y Recortar, y las de Anotar de uso diario: Resaltar, Dibujar, Texto y Nota),
//  C. tres pastillas flotando abajo (tamaño de la página, «Página N de M» y zoom).
// Se carga después de convertir.js y antes de app.js. Usa de los demás archivos (en el momento de ejecutarse): $, eh, t, ic,
// dialogo, aviso, AJ, doc, esPdf, grupoAbierto, cerrarGrupo, editarDoc, conversorPagina,
// cancelarColocacion (firmar.js), y de anotar.js salirAnotar, elegirHerrAnotar y herrAnotarActual.
"use strict";

const VisorPc = (() => {
  const CLAVE_POS = "nata.barraPos";
  const POS_DEF = { c: "tr", x: 24, y: 12 };      // esquina más cercana + distancia a sus dos bordes (arriba a la derecha de la hoja)
  const GRUPOS_ICO = { indice: ["indice", "pcIndice"], comentarios: ["comentarios", "pcComentarios"], props: ["props", "pcProps"], adjuntos: ["adjunto", "adTitulo"] };
  // atajos de la columna (debajo del separador): id de HERRAMIENTAS (app.js), icono y texto del title
  const ATAJOS = [["marcaagua", "marcaagua", "hdMarcaAgua"], ["numeros", "numeros", "hdNumeros"], ["bates", "bates", "btTitulo"], ["membrete", "membrete", "mbTitulo"], ["ponerimg", "ponerimg", "piTitulo"], ["encabezado", "encabezado", "hdEncab"],
    ["sellos", "sello", "hdSellos"], ["quitaranot", "quitaranot", "hdQuitarAnot"]];
  const BOTONES = [   // barrita flotante: id, icono, texto del title
    ["sel", "cursor", "bfSel"], ["mano", "mano", "bfMano"], ["recortar", "recortar", "bfRecortar"],
    ["resaltar", "resaltar", "anH_resaltar"], ["dibujar", "lapiz", "anH_dibujar"], ["texto", "textoan", "anH_texto"], ["nota", "notaan", "anH_nota"]   // herramientas de Anotar de uso diario
  ];
  const ANOTAR = ["resaltar", "dibujar", "texto", "nota"];
  const SOLO_PDF = ["resaltar", "texto", "nota"];   // con una imagen solo se puede recortar (imagenes.js) y dibujar a mano
  const ESTANDAR = [["A3", 297, 420], ["A4", 210, 297], ["A5", 148, 210], ["pcCarta", 216, 279], ["Legal", 216, 356]];   // mm

  let panel = null, tokenPanel = 0;     // panel abierto de la columna de iconos
  let modo = "sel";                     // «sel», «mano» o «recortar» (las otras tres herramientas las marca Anotar/Firmar)
  let pos = null;                       // posición de la barrita: {c: "tl|tr|bl|br", x, y}; null = la de fábrica
  let arrastre = null;                  // gesto en curso: mano, recorte o movimiento de la barrita
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const zoomDoc = () => parseFloat(document.documentElement.style.zoom) || 1;   // zoom de letra del documento (Ajustes)

  // ---------------------------------------------------------------- arranque
  function iniciar() {
    leerPos();
    let rafBarra = 0;   // el tamaño de la ventana cambia muchas veces seguidas al arrastrar el borde: una recolocación por fotograma
    new ResizeObserver(() => { if (!rafBarra) rafBarra = requestAnimationFrame(() => { rafBarra = 0; if (!arrastre || arrastre.tipo !== "barra") colocarBarra(); }); }).observe($("zona"));
    $("pcerrar").onclick = cerrarProps;
    $("propsdlg").onclick = e => { if (e.target === $("propsdlg")) cerrarProps(); };   // tocar fuera de la ventana la cierra
    const area = $("area");
    // mano y recorte: se enganchan en la captura para ir antes que la selección de texto y las herramientas de Anotar
    area.addEventListener("pointerdown", alPulsar, true);
    area.addEventListener("pointermove", alMover, true);
    area.addEventListener("pointerup", alSoltar, true);
    area.addEventListener("pointercancel", alSoltar, true);
  }

  /** Dibuja (otra vez) la columna de iconos, la barrita y las pastillas; se llama al cambiar el idioma o los ajustes. */
  function pintar() {
    pintarColumna(); pintarBarra(); pintarPastillas();
    sincronizar(); alCambiar();
    if (panel) abrirPanel(panel, true);
    if (propsAbierta()) { $("prtit").textContent = t("pcProps"); pintarPropsDlg(); }
  }

  /** Lo llama app.js al abrir un documento de verdad (no al recargarlo tras editarlo). */
  function nuevoDocumento() {
    if (AJ.barra === "sitio") pos = null; else leerPos();
    colocarBarra();
    ponerModo("sel");
    if (panel) abrirPanel(panel, true);
  }
  /** Lo llama el visor cada vez que abre un documento (también tras editarlo o deshacer): se rehace el panel abierto. */
  // recarga: el documento solo ha cambiado de contenido (Visor.recargar, tras cada trazo o nota): el panel abierto (comentarios
  // de todas las páginas…) se rehace cuando se lleva un momento sin cambiar nada, no en cada trazo
  let relojPanel = 0;
  function alAbrir(recarga) {
    clearTimeout(relojPanel);
    const rehacer = () => { if (panel) abrirPanel(panel, true); if (propsAbierta()) pintarPropsDlg(); };
    if (recarga) relojPanel = setTimeout(rehacer, 700); else rehacer();
    alCambiar();
  }

  // ---------------------------------------------------------------- A. columna de iconos y paneles
  function pintarColumna() {
    const c = $("colicon"); c.innerHTML = "";
    Object.keys(GRUPOS_ICO).forEach(id => {
      const b = document.createElement("button");
      b.type = "button"; b.dataset.p = id; b.title = t(GRUPOS_ICO[id][1]); b.setAttribute("aria-label", t(GRUPOS_ICO[id][1]));
      b.innerHTML = ic(GRUPOS_ICO[id][0]);
      b.onclick = () => (id === "props" ? abrirProps() : abrirPanel(id));   // Propiedades es una ventana en medio, no un panel
      c.appendChild(b);
    });
    const sep = document.createElement("div"); sep.className = "col-sep"; c.appendChild(sep);
    ATAJOS.forEach(([id, icono, txt]) => {
      const b = document.createElement("button");
      b.type = "button"; b.dataset.a = id; b.title = t(txt); b.setAttribute("aria-label", t(txt));
      b.innerHTML = ic(icono);
      b.onclick = () => {
        if (!Visor.abierto()) return;
        if (!esPdf) { aviso(t("orgSoloPdf")); return; }
        if (atajoAbierto(id)) { cerrarGrupo(); return; }   // otra vez el mismo: se cierra, como los de arriba
        aplicarHerramienta(id);   // abre su grupo con su subvista (o deja a la vista el botón); no cuenta como uso hasta que se aplique
      };
      c.appendChild(b);
    });
    // al final de la misma columna: buscar en el documento y el menú ⋮ (en el PC ya no hay cabecera con la lupa y los tres puntos)
    const sep2 = document.createElement("div"); sep2.className = "col-sep"; c.appendChild(sep2);
    [["buscar", "lupa", "buscar", () => (typeof cerrarBusqueda === "function" && !$("vbuscar").hidden ? cerrarBusqueda() : abrirBusqueda())],
     ["mas", null, "mas", e => menuVisor(e.currentTarget)]].forEach(([id, icono, txt, fn]) => {
      const b = document.createElement("button");
      b.type = "button"; b.dataset.x = id; b.title = t(txt); b.setAttribute("aria-label", t(txt));
      if (id === "mas") { b.textContent = "⋮"; b.setAttribute("aria-haspopup", "menu"); b.className = "col-mas"; } else b.innerHTML = ic(icono);
      b.onclick = fn;
      c.appendChild(b);
    });
    marcarColumna();
  }
  function marcarColumna() {
    $("colicon").querySelectorAll("button[data-p]").forEach(b => { b.classList.toggle("este", b.dataset.p === panel); b.setAttribute("aria-pressed", b.dataset.p === panel ? "true" : "false"); });
    const lupa = $("colicon").querySelector("button[data-x=buscar]");
    if (lupa) { const si = !$("vbuscar").hidden; lupa.classList.toggle("este", si); lupa.setAttribute("aria-pressed", si ? "true" : "false"); }
    $("colicon").querySelectorAll("button[data-a]").forEach(b => { const si = atajoAbierto(b.dataset.a); b.classList.toggle("este", si); b.setAttribute("aria-pressed", si ? "true" : "false"); });
  }
  /** ¿Está a la vista la subvista de este atajo (Marca de agua, Membrete…) en el panel de la derecha? */
  function atajoAbierto(id) {
    const h = HERRAMIENTAS[id];
    if (!h || !h.vista || $("bandeja").hidden || grupoAbierto !== h.grupo) return false;
    return (h.grupo === "convertir" ? cvVista : vistaGrupo[h.grupo]) === h.vista;
  }

  /** Abre el panel de un icono (otra vez el mismo lo cierra). «refresco»: solo vuelve a rellenar el que ya está abierto. */
  function abrirPanel(id, refresco) {
    if (!refresco) {
      if (panel === id) { cerrarPanel(); return; }
      if (typeof salirAnotar === "function") salirAnotar();   // como al pasar a otra pestaña: se sueltan las herramientas de Anotar
      if (grupoAbierto) cerrarGrupo();
    }
    panel = id;
    const tk = ++tokenPanel;
    $("caja-pcol").innerHTML = `<h2>${eh(t(GRUPOS_ICO[id][1]))}</h2><div id="pcol-cont"></div>`;
    $("pcol").hidden = false; marcarColumna();
    const cont = $("pcol-cont");
    (id === "indice" ? pintarIndice : id === "comentarios" ? (c, k) => pintarComentarios(c, () => k === tokenPanel) : (c, k) => pintarAdjuntos(c, () => k === tokenPanel))(cont, tk);
    if (!refresco) sincronizar();
  }
  function cerrarPanel() {
    panel = null; tokenPanel++;
    const p = $("pcol"); if (p) p.hidden = true;
    if ($("colicon")) marcarColumna();
  }

  // -------- índice (marcadores del PDF)
  async function destinoAPagina(d, dest) {
    try {
      if (typeof dest === "string") dest = await d.getDestination(dest);
      if (!Array.isArray(dest)) return -1;
      const r = dest[0];
      if (r && typeof r === "object") return await d.getPageIndex(r);
      return Number.isInteger(r) ? r : -1;
    } catch (e) { return -1; }
  }
  async function irAEntrada(d, it, alIr) {   // alIr: se llama antes de saltar (la caja del móvil se cierra)
    if (it.dest) { const i = await destinoAPagina(d, it.dest); if (i >= 0) { if (alIr) alIr(); Visor.irA(i); } }
    else if (it.url && /^https?:/i.test(it.url)) Plataforma.abrirEnlace(it.url);
  }
  /** Árbol plegable del índice. ctx (móvil): { alIr: se cierra la caja al ir a una página, despues: se repinta tras editar un marcador }. */
  function arbol(lista, d, nivel, editable, ctx = {}) {
    const raiz = document.createElement("div"); raiz.className = nivel ? "ind-hijos" : "ind-raiz";
    lista.forEach((it, k) => {
      const fila = document.createElement("div"); fila.className = "ind-fila";
      const car = document.createElement("button"); car.type = "button"; car.className = "ind-car";
      const b = document.createElement("button"); b.type = "button"; b.className = "ind-t"; b.textContent = it.title || "—";
      if (it.bold) b.style.fontWeight = "800";
      if (it.italic) b.style.fontStyle = "italic";
      b.onclick = () => irAEntrada(d, it, ctx.alIr);
      fila.append(car, b);
      if (nivel === 0 && editable) fila.appendChild(accionesIndice(k, it.title, lista.length, ctx.despues));   // paginas.js: subir, bajar, renombrar y borrar
      raiz.appendChild(fila);
      if (it.items && it.items.length) {
        const hijos = arbol(it.items, d, nivel + 1, editable, ctx); hijos.hidden = true;
        car.textContent = "▸";
        car.onclick = () => { hijos.hidden = !hijos.hidden; car.textContent = hijos.hidden ? "▸" : "▾"; };
        raiz.appendChild(hijos);
      } else car.style.visibility = "hidden";
    });
    return raiz;
  }
  async function pintarIndice(cont, tk) {
    const d = Visor.documento(); let out = null;
    if (d) { try { out = await d.getOutline(); } catch (e) { out = null; } }
    if (tk !== tokenPanel) return;
    cont.replaceChildren();
    if (esPdf) cont.appendChild(botonAnadirMarcador());   // paginas.js: marcador nuevo en la página actual
    if (!out || !out.length) { cont.insertAdjacentHTML("beforeend", `<p class="nota">${eh(t("pcSinIndice"))}</p>`); return; }
    cont.appendChild(arbol(out, d, 0, esPdf));
  }

  // -------- comentarios (anotaciones de todas las páginas)
  const TIPOS = { Text: "cmNota", Highlight: "cmResaltado", Underline: "cmSubrayado", Squiggly: "cmSubrayado", StrikeOut: "cmTachado", FreeText: "cmTexto",
    Ink: "cmDibujo", Square: "cmRect", Circle: "cmCirculo", Line: "cmLinea", Polygon: "cmOtro", PolyLine: "cmOtro", Stamp: "cmSello", Caret: "cmOtro", FileAttachment: "cmOtro" };
  /** Lista de anotaciones por página. vigente(): sigue valiendo el panel; alIr: se llama al tocar una (la caja del móvil se cierra). */
  async function pintarComentarios(cont, vigente, alIr) {
    const d = Visor.documento();
    if (!d) { cont.innerHTML = `<p class="nota">${eh(t("pcSinComentarios"))}</p>`; return; }
    cont.innerHTML = `<p class="nota">${eh(t("cargando"))}</p>`;
    let hay = false;
    for (let i = 0; i < d.numPages; i++) {
      let lista = [];
      try { lista = await (await d.getPage(i + 1)).getAnnotations(); } catch (e) { lista = []; }
      if (!vigente() || Visor.documento() !== d) return;   // se cerró el panel o cambió el documento
      lista = lista.filter(a => TIPOS[a.subtype] && !(a.annotationFlags & 2));   // sin enlaces, ventanitas ni campos de formulario
      if (lista.length) {
        if (!hay) { cont.replaceChildren(); hay = true; }
        const h = document.createElement("h3"); h.className = "com-pag"; h.textContent = t("pcPaginaN", i + 1); cont.appendChild(h);
        lista.forEach(a => {
          const b = document.createElement("button"); b.type = "button"; b.className = "com-item";
          const txt = (a.contentsObj && a.contentsObj.str) || a.contents || "", aut = (a.titleObj && a.titleObj.str) || "";
          b.innerHTML = `<b>${eh(t(TIPOS[a.subtype]))}</b>` + (txt ? `<span>${eh(txt)}</span>` : "") + (aut ? `<small>${eh(aut)}</small>` : "");
          b.onclick = () => { if (alIr) alIr(); Visor.irA(i); };
          cont.appendChild(b);
        });
      }
      if (i % 10 === 9) await new Promise(r => setTimeout(r, 0));
    }
    if (!hay && vigente()) cont.innerHTML = `<p class="nota">${eh(t("pcSinComentarios"))}</p>`;
  }

  // -------- propiedades: ventana centrada con el fondo oscurecido, como Ajustes (#propsdlg)
  let tokenProps = 0;
  function abrirProps() {
    $("prtit").textContent = t("pcProps");
    $("propsdlg").hidden = false;
    pintarPropsDlg();
  }
  function pintarPropsDlg() { const tk = ++tokenProps; pintarProps($("pcuerpo"), () => tk === tokenProps); }
  function cerrarProps() { tokenProps++; $("propsdlg").hidden = true; }
  const propsAbierta = () => !$("propsdlg").hidden;
  function fechaPdf(s) {
    const m = /^D:(\d{4})(\d\d)?(\d\d)?(\d\d)?(\d\d)?(\d\d)?(Z|[+-]\d\d)?'?(\d\d)?/.exec(s || "");
    if (!m) return s || "";
    const [, Y, Mo = "01", D = "01", H = "00", Mi = "00", S = "00", tz, tzm = "00"] = m;
    let ms = Date.UTC(+Y, +Mo - 1, +D, +H, +Mi, +S);
    if (tz && tz !== "Z") { const h = parseInt(tz, 10); ms -= (h * 60 + (h < 0 || tz[0] === "-" ? -1 : 1) * parseInt(tzm, 10)) * 60000; }
    try { return new Date(ms).toLocaleString(LOCALE(), { dateStyle: "medium", timeStyle: "short" }); } catch (e) { return new Date(ms).toLocaleString(); }
  }
  /** Datos del documento. alTerminar: se llama tras guardar o borrar el formulario; sinFormulario: solo la lista (PDF de solo lectura). */
  async function pintarProps(cont, vigente, alTerminar, sinFormulario) {
    const d = Visor.documento(); let info = {};
    if (d) { try { info = (await d.getMetadata()).info || {}; } catch (e) { info = {}; } }
    if (!vigente()) return;
    let prog = info.Creator || "";
    if (info.Producer && info.Producer !== prog) prog = prog ? `${prog} (${info.Producer})` : info.Producer;
    const filas = [   // título y autor van en el formulario de debajo
      ["prNombre", doc ? doc.nombre : ""], ["prPaginas", Visor.total() || ""], ["prTamPagina", textoTam(Visor.pagina()), "pr-tam"],
      ["prPrograma", prog],
      ["prCreado", fechaPdf(info.CreationDate)], ["prModificado", fechaPdf(info.ModDate)], ["prVersion", info.PDFFormatVersion]
    ];
    cont.innerHTML = `<dl class="props">` + filas.map(([k, v, id]) =>
      `<dt>${eh(t(k))}</dt><dd${id ? ` id="${id}"` : ""}>${eh(v == null || v === "" ? "—" : v)}</dd>`).join("") + `</dl>`;
    if (esPdf && Visor.abierto() && !sinFormulario) {   // datos editables (paginas.js)
      const f = document.createElement("div"); f.className = "dt-form";
      f.innerHTML = `<h3 class="ap-tit">${eh(t("hdDatos"))}</h3>`;
      cont.appendChild(f); formularioDatos(f, info, alTerminar);
    }
  }

  // ---------------------------------------------------------------- medidas de la página
  function medidasMm(i) {
    const g = Visor.tamPagina(i); if (!g) return null;
    const k = g.px ? 25.4 / 96 : 25.4 / 72;   // puntos PDF (o píxeles de una imagen) a milímetros
    return { w: g.w * k, h: g.h * k };
  }
  /** «210 × 297 mm (A4)» */
  function textoTam(i) {
    const m = medidasMm(i); if (!m) return "";
    const a = Math.min(m.w, m.h), b = Math.max(m.w, m.h);
    const e = ESTANDAR.find(x => Math.abs(a - x[1]) <= 2 && Math.abs(b - x[2]) <= 2);
    const nombre = e ? (e[0].startsWith("pc") ? t(e[0]) : e[0]) : "";
    return t("pcMm", Math.round(m.w), Math.round(m.h)) + (nombre ? ` (${nombre})` : "");
  }

  // ---------------------------------------------------------------- C. pastillas de abajo
  function pintarPastillas() {
    const p = $("pastillas");
    const hay = !!$("pil-n"), valor = hay ? $("pil-n").value : "";
    p.innerHTML =
      `<div class="pil pil-tam" id="pil-tam" title="${eh(t("pcTamPagina"))}"></div>` +
      `<div class="pil pil-pag"><span id="pil-lock" class="pil-lock" hidden></span><span>${eh(t("pcPagina"))}</span><input id="pil-n" type="text" inputmode="numeric" autocomplete="off" title="${eh(t("pcIrPagina"))}" aria-label="${eh(t("pcIrPagina"))}"><span id="pil-de"></span></div>` +
      `<div class="pil pil-zoom"><button type="button" id="pil-menos" title="${eh(t("zoomMenos"))}" aria-label="${eh(t("zoomMenos"))}">−</button>` +
      `<select id="pil-zoom" title="${eh(t("pcZoom"))}" aria-label="${eh(t("pcZoom"))}"><option value="act"></option>` +
      `<option value="ancho">${eh(t("pcZoomAncho"))}</option><option value="pagina">${eh(t("pcZoomPagina"))}</option>` +
      [50, 75, 100, 125, 150, 200].map(v => `<option value="${v}">${v} %</option>`).join("") + `</select>` +
      `<button type="button" id="pil-mas" title="${eh(t("zoomMas"))}" aria-label="${eh(t("zoomMas"))}">+</button></div>`;
    if (hay) $("pil-n").value = valor;
    const n = $("pil-n");
    const restaurar = () => { n.value = Visor.total() ? Visor.pagina() + 1 : ""; };
    n.onfocus = () => n.select();
    n.onblur = restaurar;
    n.onkeydown = e => {
      e.stopPropagation();   // que Escape, Ctrl+Z… no lleguen a los atajos del visor
      if (e.key === "Enter") {
        const k = parseInt(n.value, 10);
        if (k >= 1 && k <= Visor.total()) Visor.irA(k - 1);
        n.blur();
      } else if (e.key === "Escape") n.blur();
    };
    $("pil-menos").onclick = () => Visor.zoomMenos();
    $("pil-mas").onclick = () => Visor.zoomMas();
    $("pil-zoom").onchange = e => {
      const v = e.target.value; e.target.value = "act";
      if (v === "ancho" || v === "pagina") Visor.ajustar(v); else if (v !== "act") Visor.ponerZoomPct(+v);
      e.target.blur();
    };
  }

  /** Lo llama textoCabecera() al cambiar de página, de zoom o de documento. */
  function alCambiar() {
    if (!$("pil-n")) return;
    const total = Visor.total();
    $("pil-tam").textContent = textoTam(Visor.pagina());
    // lo que antes salía en la cabecera del visor: candado de protegido y «solo lectura»
    const lk = $("pil-lock"), cand = typeof proteccion !== "undefined" && proteccion, lec = typeof soloLectura !== "undefined" && soloLectura;
    lk.hidden = !(cand || lec); lk.innerHTML = lk.hidden ? "" : ic("candado", "cand") + (lec ? eh(t("prSoloLectura")) : "");
    $("pil-de").textContent = t("pcDe", total);
    if (document.activeElement !== $("pil-n")) $("pil-n").value = total ? Visor.pagina() + 1 : "";
    $("pil-zoom").options[0].textContent = new Intl.NumberFormat(LOCALE(), { style: "percent" }).format(Visor.zoomPct() / 100);
    const tam = $("pr-tam"); if (tam) tam.textContent = textoTam(Visor.pagina()) || "—";
    sincronizar();
  }

  // ---------------------------------------------------------------- B. barrita flotante
  function leerPos() {
    pos = null;
    if (AJ.barra === "sitio") return;
    try {
      const p = JSON.parse(localStorage.getItem(CLAVE_POS));
      if (p && /^[tb][lr]$/.test(p.c) && isFinite(p.x) && isFinite(p.y)) pos = { c: p.c, x: +p.x, y: +p.y };
    } catch (e) { pos = null; }
  }
  function guardarPos() {
    if (AJ.barra === "sitio") return;   // «siempre en su sitio»: no se recuerda
    try { localStorage.setItem(CLAVE_POS, JSON.stringify(pos)); } catch (e) { /* sin almacenamiento */ }
  }

  function pintarBarra() {
    const b = $("bflot"), vert = AJ.barraOri === "vertical";
    b.classList.toggle("vert", vert);   // en vertical: botones en columna y el asa arriba
    b.innerHTML = `<span class="asa" title="${eh(t("bfAsa"))}" aria-label="${eh(t("bfAsa"))}">${vert ? "⋯" : "⋮⋮"}</span>` +
      BOTONES.map(([id, icono, txt]) => (id === "resaltar" ? `<span class="bf-sep"></span>` : "") + `<button type="button" data-b="${id}" title="${eh(t(txt))}" aria-label="${eh(t(txt))}" aria-pressed="false">${ic(icono)}</button>`).join("");
    b.querySelectorAll("button").forEach(x => { x.onclick = () => pulsarBoton(x.dataset.b); });
    b.addEventListener("mousedown", e => { if (!e.target.closest(".asa")) e.preventDefault(); });   // pulsar un botón no deselecciona el texto
    const asa = b.querySelector(".asa");
    // Arrastrar: nada de leer medidas del DOM en cada movimiento (forzaba un reflow por evento) ni de tocar left/top (recalcula el
    // diseño de la página entera): las medidas se toman una vez al pulsar y la barra se mueve con transform, una vez por fotograma.
    asa.onpointerdown = e => {
      e.preventDefault(); asa.setPointerCapture(e.pointerId);
      const z = $("zona"), zr = z.getBoundingClientRect(), r = b.getBoundingClientRect(), f = zoomDoc();
      arrastre = { tipo: "barra", dx: e.clientX - r.left, dy: e.clientY - r.top, zl: zr.left, zt: zr.top, f,
        W: z.clientWidth, H: z.clientHeight, w: b.offsetWidth, h: b.offsetHeight, ex: e.clientX, ey: e.clientY, raf: 0 };
      asa.style.cursor = "grabbing";
    };
    const aplicarArrastre = () => {
      const a = arrastre; if (!a || a.tipo !== "barra") return;
      a.raf = 0;
      const x = clamp((a.ex - a.zl - a.dx) / a.f, 0, Math.max(0, a.W - a.w));
      const y = clamp((a.ey - a.zt - a.dy) / a.f, 0, Math.max(0, a.H - a.h));
      b.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      // se guarda relativa a la esquina más cercana: así aguanta que cambie el tamaño de la ventana
      const c = (y + a.h / 2 < a.H / 2 ? "t" : "b") + (x + a.w / 2 < a.W / 2 ? "l" : "r");
      pos = { c, x: Math.round(c[1] === "l" ? x : a.W - a.w - x), y: Math.round(c[0] === "t" ? y : a.H - a.h - y) };
    };
    asa.onpointermove = e => {
      if (!arrastre || arrastre.tipo !== "barra") return;
      arrastre.ex = e.clientX; arrastre.ey = e.clientY;
      if (!arrastre.raf) arrastre.raf = requestAnimationFrame(aplicarArrastre);
    };
    const soltar = () => {
      if (!arrastre || arrastre.tipo !== "barra") return;
      if (arrastre.raf) { cancelAnimationFrame(arrastre.raf); aplicarArrastre(); }
      arrastre = null; asa.style.cursor = ""; guardarPos();
    };
    asa.onpointerup = soltar; asa.onpointercancel = soltar;
    colocarBarra();
  }

  function colocarBarra() {
    const b = $("bflot"), z = $("zona"); if (!b || !z.clientWidth) return;
    const W = z.clientWidth, H = z.clientHeight, w = b.offsetWidth, h = b.offsetHeight, p = pos || POS_DEF;
    const x = p.c[1] === "l" ? p.x : W - w - p.x, y = p.c[0] === "t" ? p.y : H - h - p.y;
    b.style.transform = `translate3d(${clamp(x, 0, Math.max(0, W - w))}px, ${clamp(y, 0, Math.max(0, H - h))}px, 0)`;
  }

  const herrAnotar = () => (window.herrAnotarActual ? window.herrAnotarActual() : null);   // herramienta de Anotar en uso
  const elegirHerr = id => { if (window.elegirHerrAnotar) window.elegirHerrAnotar(id); };

  /** Marca en la barrita la herramienta en uso (la de Anotar/Firmar si hay una; si no, Seleccionar, Mano o Recortar). */
  function sincronizar() {
    if ($("colicon")) marcarColumna();   // los atajos de abajo se marcan según la subvista abierta
    const b = $("bflot"); if (!b) return;
    const a = herrAnotar(), enFirmar = grupoAbierto === "firmar";
    if ((a || enFirmar) && modo !== "sel") ponerModo("sel");   // al volver a Anotar o Firmar se suelta la mano o el recorte
    const marca = enFirmar ? null : a ? (ANOTAR.includes(a) ? a : null) : modo;   // con Firmar no se marca nada aquí; con una herramienta de Anotar solo si está en la barra
    b.querySelectorAll("button").forEach(x => {
      x.classList.toggle("este", x.dataset.b === marca); x.setAttribute("aria-pressed", x.dataset.b === marca ? "true" : "false");
      x.disabled = SOLO_PDF.includes(x.dataset.b) && !esPdf;
    });
  }

  /** Deja las herramientas de Anotar y Firmar y vuelve a seleccionar texto. */
  function soltarHerramientas() {
    const a = herrAnotar(); if (a) elegirHerr(a);   // elegir la misma la apaga
    cancelarColocacion();   // también un sello o una firma que esperan el clic
    if (grupoAbierto === "firmar" || grupoAbierto === "anotar") cerrarGrupo();   // y se cierra su panel de la derecha
  }
  function ponerModo(m) {
    modo = m;
    const area = $("area");
    area.classList.toggle("modo-mano", m === "mano"); area.classList.toggle("modo-recortar", m === "recortar");
    if (m !== "recortar" && arrastre && arrastre.tipo === "recorte") quitarRecorte();
    if (m === "recortar") aviso(t("rcAviso"));
    sincronizar();
  }

  function pulsarBoton(id) {
    if (!Visor.abierto()) return;
    if (id === "sel") { soltarHerramientas(); ponerModo("sel"); return; }
    if (id === "mano" || id === "recortar") { soltarHerramientas(); ponerModo(modo === id ? "sel" : id); return; }
    // resaltar, dibujar, texto y nota: la misma herramienta de Anotar que en la fila de arriba (pulsarla otra vez la apaga)
    ponerModo("sel");
    if (typeof usarDeFilaAnotar === "function") usarDeFilaAnotar(id);
    sincronizar();
  }

  // ---------------------------------------------------------------- mano y recorte (sobre #area)
  function alPulsar(e) {
    if (arrastre || e.button !== 0 || $("visor").hidden || e.target.closest("button, a, input, select")) return;   // un segundo dedo no empieza otro recuadro
    const area = $("area");
    if (modo === "mano" && e.pointerType !== "touch") {
      e.preventDefault(); area.setPointerCapture(e.pointerId);
      arrastre = { tipo: "mano", x: e.clientX, y: e.clientY, sl: area.scrollLeft, st: area.scrollTop };
      area.classList.add("agarrando");
    } else if (modo === "recortar") {
      const marco = e.target.closest ? e.target.closest(".pagina") : null;
      const i = marco ? Visor.indiceDePagina(marco) : -1;
      if (i < 0) return;
      e.preventDefault(); e.stopPropagation(); area.setPointerCapture(e.pointerId);
      const r = marco.getBoundingClientRect(), el = document.createElement("div");
      el.className = "crop-rect"; $("lienzo").appendChild(el);
      const ax = clamp((e.clientX - r.left) / r.width, 0, 1), ay = clamp((e.clientY - r.top) / r.height, 0, 1);
      arrastre = { tipo: "recorte", i, marco, r, ax, ay, fx0: ax, fy0: ay, fx1: ax, fy1: ay, el };
      dibujarRecorte();
    }
  }
  function alMover(e) {
    if (!arrastre) return;
    if (arrastre.tipo === "mano") {
      const area = $("area");
      area.scrollLeft = arrastre.sl - (e.clientX - arrastre.x); area.scrollTop = arrastre.st - (e.clientY - arrastre.y);
    } else if (arrastre.tipo === "recorte") {
      const a = arrastre, fx = clamp((e.clientX - a.r.left) / a.r.width, 0, 1), fy = clamp((e.clientY - a.r.top) / a.r.height, 0, 1);
      a.fx0 = Math.min(a.ax, fx); a.fx1 = Math.max(a.ax, fx); a.fy0 = Math.min(a.ay, fy); a.fy1 = Math.max(a.ay, fy);
      dibujarRecorte();
    }
  }
  function alSoltar() {
    if (!arrastre) return;
    if (arrastre.tipo === "mano") { arrastre = null; $("area").classList.remove("agarrando"); }
    else if (arrastre.tipo === "recorte") terminarRecorte();
  }
  function dibujarRecorte() {
    const a = arrastre, W = a.marco.offsetWidth, H = a.marco.offsetHeight, s = a.el.style;
    s.left = Math.round(a.marco.offsetLeft + a.fx0 * W) + "px"; s.top = Math.round(a.marco.offsetTop + a.fy0 * H) + "px";
    s.width = Math.round((a.fx1 - a.fx0) * W) + "px"; s.height = Math.round((a.fy1 - a.fy0) * H) + "px";
  }
  function quitarRecorte() { if (arrastre && arrastre.el) arrastre.el.remove(); arrastre = null; }

  async function terminarRecorte() {
    const a = arrastre; arrastre = null;
    if ((a.fx1 - a.fx0) * a.marco.offsetWidth < 12 || (a.fy1 - a.fy0) * a.marco.offsetHeight < 12) { a.el.remove(); return; }   // un clic suelto no recorta
    if (!esPdf) {   // imagen: se recorta la imagen entera al recuadro (nueva versión con deshacer)
      a.el.remove();
      if (await Imagenes.recortar(a.fx0, a.fy0, a.fx1, a.fy1)) { aviso(t("rcHecho")); ponerModo("sel"); }
      return;
    }
    const r = await dialogo({ titulo: t("rcTitulo"), texto: t("rcTexto"),
      botones: [{ texto: t("rcEsta"), valor: "esta", clase: "primario" }, { texto: t("rcTodas"), valor: "todas" }, { texto: t("cancelar"), valor: null }] });
    a.el.remove();
    if (r.boton !== "esta" && r.boton !== "todas") return;
    await recortar(a, r.boton === "todas");
  }

  /** Pone el CropBox (no toca el MediaBox) con las fracciones del recuadro, respetando el giro de cada página. */
  async function recortar(a, todas) {
    const hecho = await editarDoc((d) => {
      const indices = todas ? d.getPages().map((_, k) => k) : [a.i];
      indices.forEach(k => {
        const p = d.getPage(k), { aPdf, vw, vh } = conversorPagina(p);
        const p1 = aPdf(a.fx0 * vw, a.fy0 * vh), p2 = aPdf(a.fx1 * vw, a.fy1 * vh);
        const w = Math.abs(p1[0] - p2[0]), h = Math.abs(p1[1] - p2[1]);
        if (w >= 1 && h >= 1) p.setCropBox(Math.min(p1[0], p2[0]), Math.min(p1[1], p2[1]), w, h);
      });
    });
    if (hecho) { aviso(t("rcHecho")); ponerModo("sel"); }
  }

  /** Móvil: bandeja de Organizar → «Recortar a mano». Se cierra la bandeja y el dedo dibuja el recuadro (aviso corto al entrar). */
  function recortarManual() {
    if (!Visor.abierto()) return;
    if (grupoAbierto) cerrarGrupo();
    soltarHerramientas();
    ponerModo("recortar");   // ponerModo enseña el aviso rcAviso
  }

  /** Atrás/Escape: si hay mano o recorte activos, se vuelve a Seleccionar (true = se ha usado). */
  function soltarModo() { if (modo === "sel") return false; ponerModo("sel"); return true; }

  return { destinoAPagina, arbol, pintarComentarios, pintarProps, recortarManual, iniciar, pintar, nuevoDocumento, alAbrir, alCambiar, sincronizar, cerrarPanel, soltarModo, propsAbierta, cerrarProps };
})();
