// Nata PDF: grupo «Organizar» de la bandeja del visor (girar, borrar, reordenar, extraer y dividir páginas) y guardado de los cambios.
// Usa pdf-lib (MIT, vendor/pdf-lib), que se carga SOLO la primera vez que hace falta. Se carga antes que app.js y usa sus ayudas
// ($, eh, t, dialogo, aviso, menu, doc, grupoAbierto, abrirGrupo, textoCabecera, cerrarBusqueda…) cuando se ejecuta.
"use strict";

let bytesDoc = null;        // bytes del documento abierto TAL COMO ESTÁ AHORA (con los cambios sin guardar)
let esPdf = false;          // false si lo abierto es una imagen
let sucio = false;          // hay cambios sin guardar
let selOrg = new Set();     // páginas marcadas (índices desde 0)
let promesaPdfLib = null, obsOrg = null, ocupadoOrg = false;

/** Ajustes a pdf-lib, una sola vez: guardar sin lo que ya no se usa y olvidar la lista de páginas al quitar una. */
function ajustarPdfLib(L) {
  if (!L || L.__ajustado) return L;
  L.__ajustado = true;
  const guardar = L.PDFDocument.prototype.save, quitar = L.PDFDocument.prototype.removePage;
  // al guardar no se escribe lo que ya no pertenece al documento (apartarSobras). o.conservar: escribirlo todo
  L.PDFDocument.prototype.save = async function (o) {
    const con = { ...(o || {}) };
    if (con.conservar) return guardar.call(this, con);
    // lo que save() haría por su cuenta antes de escribir, hecho ya: así se ve qué usa cada cosa
    if (con.updateFieldAppearances !== false) { const f = this.formCache && this.formCache.getValue(); if (f) f.updateFieldAppearances(); }
    con.updateFieldAppearances = false;
    await this.flush();
    const devolver = apartarSobras(this, L);
    try { return await guardar.call(this, con); }
    finally { if (devolver) devolver(); }
  };
  // pdf-lib no olvida su lista de páginas al quitar una: lo siguiente en el mismo documento caía en la página de al lado
  L.PDFDocument.prototype.removePage = function (i) { const r = quitar.call(this, i); this.pageCache.invalidate(); return r; };
  return L;
}
/**
 * pdf-lib escribe TODOS los objetos que tiene, también los que ya no usa nadie: tras borrar una página o quitar un adjunto, su contenido
 * seguía dentro del archivo (no se veía, pero se podía recuperar, y el PDF no bajaba de peso). Aparta lo que no se alcanza desde el
 * catálogo. Una página que ya no está en el documento no cuenta como alcanzada aunque la señale un enlace o un marcador (se quedan sin
 * destino, que es lo que son), y sus casillas de formulario se quitan de la lista de campos, que guarda lo escrito en ellas.
 * Devuelve la función que lo pone otra vez en su sitio («d» se sigue usando después de guardar), o null si no sobraba nada.
 */
function apartarSobras(d, L) {
  try {
    const ctx = d.context, N = n => L.PDFName.of(n), ti = ctx.trailerInfo, hojas = d.getPages();
    if (!hojas.length || !(ctx.lookup(ti.Root) instanceof L.PDFDict)) return null;
    const vivas = new Set(hojas.map(p => p.ref.tag)), objs = ctx.enumerateIndirectObjects();
    const fuera = new Set();   // páginas que ya no están en el documento
    for (const [ref, o] of objs) if (o instanceof L.PDFDict && o.get(N("Type")) === N("Page") && !vivas.has(ref.tag)) fuera.add(ref.tag);
    if (fuera.size) {
      const casillas = dic => { const a = dic.lookup(N("Annots")); return a instanceof L.PDFArray ? a.asArray().filter(x => x instanceof L.PDFRef).map(x => x.tag) : []; };
      const quedan = new Set(hojas.flatMap(p => casillas(p.node))), quitadas = new Set();
      for (const [ref, o] of objs) if (fuera.has(ref.tag)) casillas(o).forEach(x => { if (!quedan.has(x)) quitadas.add(x); });
      if (quitadas.size) podarCampos(d, L, quitadas);
    }
    const vistos = new Set(), pila = [];
    const meter = o => {
      if (!(o instanceof L.PDFRef)) { if (o) pila.push(o); return; }
      if (vistos.has(o.tag) || fuera.has(o.tag)) return;
      vistos.add(o.tag); pila.push(ctx.lookup(o));
    };
    [ti.Root, ti.Info, ti.Encrypt, ti.ID].forEach(meter);
    while (pila.length) {
      const o = pila.pop();
      if (o instanceof L.PDFDict) o.values().forEach(meter);
      else if (o instanceof L.PDFArray) o.asArray().forEach(meter);
      else if (o instanceof L.PDFStream) o.dict.values().forEach(meter);
    }
    const sobran = objs.filter(([ref]) => !vistos.has(ref.tag));
    if (!sobran.length) return null;
    sobran.forEach(([ref]) => ctx.indirectObjects.delete(ref));
    return () => sobran.forEach(([ref, o]) => { if (!ctx.indirectObjects.has(ref)) ctx.indirectObjects.set(ref, o); });
  } catch (e) { return null; }   // PDF con la estructura rota: se escribe todo, como antes
}
/** Borra de /AcroForm los campos cuyo widget se ha quitado de las páginas (si no, su valor seguiría guardado). quitadas: Set de tags. */
function podarCampos(d, L, quitadas) {
  const N = n => L.PDFName.of(n);
  const af = d.catalog.lookup(N("AcroForm")); if (!(af instanceof L.PDFDict)) return;
  const poda = (arr, vistos) => {
    if (vistos.has(arr)) return;
    vistos.add(arr);
    for (let k = arr.size() - 1; k >= 0; k--) {
      const ref = arr.get(k), o = arr.lookup(k);
      if (ref instanceof L.PDFRef && quitadas.has(ref.tag)) { arr.remove(k); continue; }
      const hijos = o instanceof L.PDFDict ? o.lookup(N("Kids")) : null;
      if (hijos instanceof L.PDFArray && hijos.size()) { poda(hijos, vistos); if (!hijos.size()) { quitadas.add(ref.tag); arr.remove(k); } }
    }
  };
  for (const k of ["Fields", "CO"]) { const l = af.lookup(N(k)); if (l instanceof L.PDFArray) poda(l, new Set()); }   // CO: orden de cálculo, también los señala
  if (af.has(N("XFA"))) af.delete(N("XFA"));   // la copia XFA del formulario repite todo lo escrito
}

function cargarPdfLib() {
  if (window.PDFLib) return Promise.resolve(ajustarPdfLib(window.PDFLib));
  if (promesaPdfLib) return promesaPdfLib;
  promesaPdfLib = new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = "vendor/pdf-lib/pdf-lib.min.js";
    s.onload = () => ok(ajustarPdfLib(window.PDFLib));
    s.onerror = () => { promesaPdfLib = null; no(new Error("pdflib")); };
    document.head.appendChild(s);
  });
  return promesaPdfLib;
}

const nombreBase = () => ((doc && doc.nombre) || "documento").replace(/\.(pdf|jpe?g|png|webp|tiff?|heic|heif)$/i, "");
const marcadas = () => Array.from(selOrg).sort((a, b) => a - b);
function ocupado(si) {
  ocupadoOrg = si;
  const sp = $("cargando").firstElementChild;
  if (sp) sp.textContent = si ? t("orgTrabajando") : t("cargando");
  $("cargando").hidden = !si;
}

// ---------------------------------------------------------------- pantalla del grupo
function herramientasOrganizar(c) {
  if (Visor.abierto() && !esPdf) { herramientasRecortarImagen(c); return; }
  if (!Visor.abierto() || !esPdf) { c.insertAdjacentHTML("beforeend", `<p class="nota">${eh(t("orgSoloPdf"))}</p>`); return; }
  const n = Visor.total();
  selOrg.forEach(i => { if (i >= n) selOrg.delete(i); });
  const b = (id, texto, clase = "") => `<button id="${id}" class="${clase}">${eh(texto)}</button>`;
  c.insertAdjacentHTML("beforeend",
    `<p class="nota">${eh(t("orgAyuda"))} <b id="org-cuenta"></b></p>` +
    `<div id="org-grid"></div>` +
    `<div class="org-fila">${b("org-todas", t("orgTodas"))}${b("org-ninguna", t("orgNinguna"))}</div>` +
    `<h3 class="ap-tit">${eh(t("hdPaginas"))}</h3>` +
    `<div class="org-fila">${b("org-izq", "↺ " + t("orgGirarIzq"))}${b("org-der", "↻ " + t("orgGirarDer"))}</div>` +
    `<div class="org-fila">${b("org-sube", "↑ " + t("orgSubir"))}${b("org-baja", "↓ " + t("orgBajar"))}</div>` +
    `<div class="org-fila">${b("org-borrar", t("orgBorrar"), "peligro")}${b("org-duplicar", t("orgDuplicar"))}</div>` +
    `<div class="org-fila">${b("org-blanco", t("orgBlanco"))}${b("org-invertir", t("orgInvertir"))}</div>` +
    `<div class="org-fila">${b("org-quitar-blancos", t("hdQuitarBlancos"))}</div>` +
    `<h3 class="ap-tit">${eh(t("igTitulo"))}</h3>` + formularioIgualar() +   // paginas.js
    `<h3 class="ap-tit">${eh(t("hdCortar"))}</h3>` +
    `<p class="nota">${eh(t("orgPartirNota"))}</p>` +
    `<div class="org-fila">${b("org-partir-ancho", t("orgPartirAncho"))}${b("org-partir-alto", t("orgPartirAlto"))}</div>` +
    `<p class="nota">${eh(t("orgRecortarNota"))}</p>` +
    `<div class="org-fila"><input class="texto" id="org-m-arriba" type="number" min="0" step="0.5" placeholder="${eh(t("orgMArriba"))}"><input class="texto" id="org-m-abajo" type="number" min="0" step="0.5" placeholder="${eh(t("orgMAbajo"))}"></div>` +
    `<div class="org-fila"><input class="texto" id="org-m-izq" type="number" min="0" step="0.5" placeholder="${eh(t("orgMIzq"))}"><input class="texto" id="org-m-der" type="number" min="0" step="0.5" placeholder="${eh(t("orgMDer"))}"></div>` +
    `<div class="org-fila">${b("org-m-igualar", t("orgMIguales"))}${b("org-recortar", t("orgRecortarBtn"), "primario")}</div>` +
    `<h3 class="ap-tit">${eh(t("hdDocumento"))}</h3>` +
    `<div class="org-fila">${b("org-datos", t("dtEditar"))}${b("org-indice", t("inAbrir"))}</div>` +
    `<h3 class="ap-tit">${eh(t("hdSepJunt"))}</h3>` +
    `<div class="org-fila">${b("org-extraer", t("orgExtraer"), "primario")}</div>` +
    `<p class="nota">${eh(t("orgDivRangos"))}</p>` +
    `<div class="org-fila"><input class="texto" id="org-rango" type="text" placeholder="${eh(t("orgRangoPH"))}">${b("org-div-rango", t("orgDividirBtn"))}</div>` +
    `<p class="nota">${eh(t("orgDivCada"))}</p>` +
    `<div class="org-fila"><input class="texto" id="org-cada" type="number" min="1" placeholder="${eh(t("orgNPH"))}">${b("org-div-cada", t("orgDividirBtn"))}</div>` +
    `<p class="nota">${eh(t("orgInterNota"))}</p>` +
    `<label class="calarma"><input type="checkbox" role="switch" id="org-inter-rev"><span>${eh(t("orgInterRev"))}</span></label>` +
    `<div class="org-fila">${b("org-intercalar", t("orgInterBtn"))}</div>` +
    `<p class="nota">${eh(t("cmpNota"))}</p>` +
    `<div class="org-fila">${b("org-comparar", t("cmpTitulo"))}</div>`);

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
  enlazarArrastreOrg(grid);

  $("org-todas").onclick = () => { for (let i = 0; i < n; i++) selOrg.add(i); marcarTodoEnCuadricula(); };
  $("org-ninguna").onclick = () => { selOrg.clear(); marcarTodoEnCuadricula(); };
  $("org-izq").onclick = () => { contarUso("girar"); girarMarcadas(-90); };
  $("org-der").onclick = () => { contarUso("girar"); girarMarcadas(90); };
  $("org-sube").onclick = () => { contarUso("reordenar"); moverMarcadas(-1); };
  $("org-baja").onclick = () => { contarUso("reordenar"); moverMarcadas(1); };
  $("org-borrar").onclick = () => { contarUso("borrar"); borrarMarcadas(); };
  $("org-extraer").onclick = () => { contarUso("extraer"); extraerMarcadas(); };
  $("org-blanco").onclick = () => { contarUso("blanco"); insertarBlanco(); };
  $("org-duplicar").onclick = () => { contarUso("duplicar"); duplicarMarcadas(); };
  $("org-invertir").onclick = () => { contarUso("invertir"); invertirOrden(); };
  $("org-quitar-blancos").onclick = () => { contarUso("quitarblancos"); buscarEnBlanco(); };   // paginas.js
  enlazarPaginas("ig"); $("org-igualar").onclick = igualarTamano;   // paginas.js
  $("org-datos").onclick = abrirDatosCaja; $("org-indice").onclick = () => { contarUso("indice"); abrirIndiceCaja(); };
  $("org-intercalar").onclick = () => { contarUso("intercalar"); intercalarConOtro($("org-inter-rev").checked); };
  $("org-comparar").onclick = compararConOtro;   // comparar.js
  $("org-partir-ancho").onclick = () => { contarUso("partir"); partirPaginas("ancho"); };
  $("org-partir-alto").onclick = () => { contarUso("partir"); partirPaginas("alto"); };
  $("org-m-igualar").onclick = () => {   // copia el primer margen que tenga valor a los 4
    const ids = ["org-m-arriba", "org-m-abajo", "org-m-izq", "org-m-der"];
    const v = (ids.map(i => $(i).value).find(x => x !== "") || "");
    ids.forEach(i => { $(i).value = v; });
  };
  $("org-recortar").onclick = () => { contarUso("recortar"); recortarMargenes(); };
  $("org-div-rango").onclick = () => { contarUso("dividir"); dividirPorRangos(); };
  $("org-div-cada").onclick = () => { contarUso("dividir"); dividirCadaN(); };
}

/** Imagen abierta: solo se puede recortar (márgenes en %; en el PC además con el recorte de la barrita flotante). Lo hace imagenes.js. */
function herramientasRecortarImagen(c) {
  const b = (id, texto, clase = "") => `<button id="${id}" class="${clase}">${eh(texto)}</button>`;
  c.insertAdjacentHTML("beforeend",
    `<h3 class="ap-tit">${eh(t("hdCortar"))}</h3><p class="nota">${eh(t("imgRecortarNota"))}</p>` +
    `<div class="org-fila"><input class="texto" id="org-m-arriba" type="number" min="0" max="90" step="1" placeholder="${eh(t("orgMArriba"))}"><input class="texto" id="org-m-abajo" type="number" min="0" max="90" step="1" placeholder="${eh(t("orgMAbajo"))}"></div>` +
    `<div class="org-fila"><input class="texto" id="org-m-izq" type="number" min="0" max="90" step="1" placeholder="${eh(t("orgMIzq"))}"><input class="texto" id="org-m-der" type="number" min="0" max="90" step="1" placeholder="${eh(t("orgMDer"))}"></div>` +
    `<div class="org-fila">${b("org-recortar", t("orgRecortarBtn"), "primario")}</div>` +
    `<p class="nota">${eh(t("anSoloImagen"))}</p>`);
  $("org-recortar").onclick = () => {
    const v = id => Math.max(0, parseFloat($(id).value) || 0);
    const a = v("org-m-arriba"), ab = v("org-m-abajo"), i = v("org-m-izq"), d = v("org-m-der");
    if (!(a || ab || i || d)) { aviso(t("orgRecorteMal")); return; }
    contarUso("recortar");
    Imagenes.recortarMargenes(a, ab, i, d);
  };
}

function contarMarcadas() { const e = $("org-cuenta"); if (e) e.textContent = t("orgMarcadas", selOrg.size, Visor.total()); }
function marcarTodoEnCuadricula() {
  $("org-grid").querySelectorAll(".org-pag").forEach(p => p.classList.toggle("marcada", selOrg.has(+p.dataset.i)));
  contarMarcadas();
}

// ---------------------------------------------------------------- reordenar arrastrando (Pointer Events: ratón y dedo)
// Ratón: se levanta al mover más de 6 px. Dedo: hay que mantener pulsado ~250 ms sin moverse (si no, es desplazamiento normal).
// Las demás miniaturas se apartan con un transform para dejar el hueco; al soltar se aplica el orden con UNA sola editarDoc.
function enlazarArrastreOrg(grid) {
  let e = null, bloqueaClic = false;
  grid.addEventListener("click", ev => { if (bloqueaClic) { ev.stopPropagation(); ev.preventDefault(); } }, true);
  grid.addEventListener("contextmenu", ev => { if (e && e.tactil) ev.preventDefault(); });
  // tras levantar con el dedo, el desplazamiento táctil se bloquea SOLO mientras dura el arrastre
  grid.addEventListener("touchmove", ev => { if (e && e.activo && ev.cancelable) ev.preventDefault(); }, { passive: false });

  function levantar() {
    clearTimeout(e.timer);
    const todas = Array.from(grid.querySelectorAll(".org-pag")), i0 = +e.pag.dataset.i;
    e.todas = todas;
    e.grupo = selOrg.has(i0) && selOrg.size > 1 ? marcadas().filter(i => i < todas.length) : [i0];
    e.rects = todas.map(p => ({ x: p.offsetLeft, y: p.offsetTop, w: p.offsetWidth, h: p.offsetHeight }));
    e.resto = todas.map((_, k) => k).filter(k => !e.grupo.includes(k));
    e.st0 = grid.scrollTop; e.ins = -1;
    e.hueco = document.createElement("div"); e.hueco.className = "org-hueco"; grid.appendChild(e.hueco);
    todas.forEach((p, k) => p.classList.add(e.grupo.includes(k) ? "arrastrando" : "aparta"));
    try { e.pag.setPointerCapture(e.id); } catch (x) { /* sin captura */ }
    e.activo = true; bloqueaClic = true;
    if (navigator.vibrate && e.tactil) try { navigator.vibrate(15); } catch (x) { /* sin vibración */ }
    e.raf = requestAnimationFrame(autodesplazar);
    actualizar();
  }

  /** Coloca lo levantado bajo el puntero y calcula en qué hueco caería. */
  function actualizar() {
    const gr = grid.getBoundingClientRect(), m = e.grupo.length;
    const dx = e.x - e.x0, dy = e.y - e.y0 + (grid.scrollTop - e.st0);
    e.grupo.forEach(k => { e.todas[k].style.transform = `translate(${dx}px,${dy}px)`; });
    const px = e.x - gr.left + grid.scrollLeft, py = e.y - gr.top + grid.scrollTop;
    // el hueco de la cuadrícula cuyo centro queda más cerca del puntero (soltar sobre una página = ocupar su puesto)
    let ins = 0, mejor = Infinity;
    e.rects.forEach((q, r) => { const d = Math.hypot(px - (q.x + q.w / 2), py - (q.y + q.h / 2)); if (d < mejor) { mejor = d; ins = r; } });
    ins = Math.min(ins, e.resto.length);
    if (ins === e.ins) return;
    e.ins = ins;
    e.resto.forEach((k, r) => {
      const a = e.rects[k], b = e.rects[r < ins ? r : r + m];
      e.todas[k].style.transform = `translate(${b.x - a.x}px,${b.y - a.y}px)`;
    });
    const h = e.rects[ins], st = e.hueco.style;
    st.left = h.x + "px"; st.top = h.y + "px"; st.width = h.w + "px"; st.height = h.h + "px";
  }

  function autodesplazar() {
    if (!e || !e.activo) return;
    const gr = grid.getBoundingClientRect(), borde = 36;
    let v = 0;
    if (e.y < gr.top + borde) v = -Math.ceil((gr.top + borde - e.y) / 4);
    else if (e.y > gr.bottom - borde) v = Math.ceil((e.y - (gr.bottom - borde)) / 4);
    if (v) { grid.scrollTop += Math.max(-18, Math.min(18, v)); actualizar(); }
    e.raf = requestAnimationFrame(autodesplazar);
  }

  function fin(aplicar) {
    const s = e; e = null;
    clearTimeout(s.timer); cancelAnimationFrame(s.raf);
    document.removeEventListener("pointermove", mover); document.removeEventListener("pointerup", soltar); document.removeEventListener("pointercancel", cancelar);
    if (!s.activo) return;
    try { s.pag.releasePointerCapture(s.id); } catch (x) { /* ya soltado */ }
    setTimeout(() => { bloqueaClic = false; }, 60);
    const orden = s.resto.slice(); orden.splice(s.ins, 0, ...s.grupo);
    const cambia = aplicar && orden.some((k, j) => k !== j);
    if (!cambia) {   // vuelve a su sitio
      s.todas.forEach(p => { p.classList.remove("arrastrando", "aparta"); p.style.transform = ""; }); s.hueco.remove(); return;
    }
    contarUso("reordenar");
    const sel = new Set(selOrg);
    editarDoc(d => {
      const pgs = orden.map(i => d.getPage(i));
      for (let k = pgs.length - 1; k >= 0; k--) d.removePage(k);
      pgs.forEach(p => d.addPage(p));
      // la selección sigue a sus páginas; si se arrastró una sin marcar, se mantiene lo que había
      return orden.map((i, j) => (sel.has(i) ? j : -1)).filter(j => j >= 0);
    }).then(ok => { if (!ok) { s.todas.forEach(p => { p.classList.remove("arrastrando", "aparta"); p.style.transform = ""; }); s.hueco.remove(); } });
  }
  const soltar = () => { if (e) fin(true); };
  const cancelar = () => { if (e) fin(false); };
  function mover(ev) {
    if (!e || ev.pointerId !== e.id) return;
    e.x = ev.clientX; e.y = ev.clientY;
    if (!e.activo) {
      const d = Math.hypot(e.x - e.x0, e.y - e.y0);
      if (!e.tactil && d > 6) levantar();
      else if (e.tactil && d > 8) fin(false);   // se movió antes de tiempo: es desplazamiento
      return;
    }
    ev.preventDefault();
    actualizar();
  }
  grid.addEventListener("pointerdown", ev => {
    if (e || ocupadoOrg || (ev.pointerType === "mouse" && ev.button !== 0)) return;
    const pag = ev.target.closest(".org-pag"); if (!pag) return;
    e = { pag, id: ev.pointerId, x0: ev.clientX, y0: ev.clientY, x: ev.clientX, y: ev.clientY, tactil: ev.pointerType !== "mouse", activo: false, timer: null };
    if (e.tactil) e.timer = setTimeout(() => { if (e && !e.activo) levantar(); }, 250);
    document.addEventListener("pointermove", mover); document.addEventListener("pointerup", soltar); document.addEventListener("pointercancel", cancelar);
  });
}

// ---------------------------------------------------------------- cambios en el documento
/** Aplica fn(pdfDoc, PDFLib) al documento, guarda en memoria y recarga el visor. fn puede devolver la nueva selección (array de índices). */
// ---------------------------------------------------------------- deshacer / rehacer (todas las herramientas)
// Cada cambio guarda la versión anterior ENTERA del documento (bytes + páginas marcadas + estado de Anotar), así
// deshacer y rehacer valen igual para Organizar, Firmar, Anotar y Convertir. Máximo 30 pasos hacia atrás.
// «sucio» se calcula comparando con la última versión guardada: si se deshace hasta ella, ya no hay cambios.
const hist = { atras: [], adelante: [], guardado: null };
const HIST_MAX = 30;
function fotoDoc() { return { bytes: bytesDoc, prot: proteccion, sel: [...selOrg], anotar: window.fotoAnotar ? window.fotoAnotar() : null }; }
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
    proteccion = v.prot || null;   // proteger.js: deshacer también devuelve la contraseña de antes
    bytesDoc = v.bytes; sucio = bytesDoc !== hist.guardado; refrescarSucio(); selOrg = new Set(v.sel);
    await Visor.abrir(bytesDoc.slice(), { tamAbrir: AJ.tamAbrir });
    Visor.limpiarBusqueda(); cerrarBusqueda();
    if (Visor.zoomPct() !== pct && Visor.ponerZoomPct) Visor.ponerZoomPct(pct);
    if (pag < Visor.total()) { area.scrollTop = st; area.scrollLeft = sl; } else Visor.irA(Visor.total() - 1);
    textoCabecera();
    if (window.ponerFotoAnotar) window.ponerFotoAnotar(v.anotar);
    if (grupoAbierto === "firmar" && vistaGrupo.firmar === "proteger") abrirGrupo("firmar");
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
    const d = await L.PDFDocument.load(bytesDoc, { updateMetadata: false });   // no reescribe Producer/ModDate (si no, «Borrar todos los datos» no duraría)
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

// ---------------------------------------------------------------- insertar, duplicar, invertir, intercalar, partir y recortar
const angPag = p => ((p.getRotation().angle % 360) + 360) % 360;
/** Páginas a las que afecta la acción: las marcadas o, si no hay ninguna, todas. */
const marcadasOTodas = () => selOrg.size ? marcadas() : Array.from({ length: Visor.total() }, (_, i) => i);

/** Rectángulo (en el espacio SIN girar de la página) que corresponde a una zona tal como se VE: u0..u1 desde la izquierda y
 *  v0..v1 desde arriba, en fracciones de 0 a 1 del ancho/alto visibles. Tiene en cuenta la rotación y el CropBox actual. */
function cajaVista(caja, rot, u0, v0, u1, v1) {
  const pt = (u, v) => {   // punto visto (u,v) → fracciones (a desde la izquierda, b desde abajo) de la página sin girar
    if (rot === 90) return [v, u];
    if (rot === 180) return [1 - u, v];
    if (rot === 270) return [1 - v, 1 - u];
    return [u, 1 - v];
  };
  const [a0, b0] = pt(u0, v0), [a1, b1] = pt(u1, v1);
  const x0 = Math.min(a0, a1), x1 = Math.max(a0, a1), y0 = Math.min(b0, b1), y1 = Math.max(b0, b1);
  return { x: caja.x + x0 * caja.width, y: caja.y + y0 * caja.height, w: (x1 - x0) * caja.width, h: (y1 - y0) * caja.height };
}

/** Página en blanco tras la última marcada (o al final), del tamaño de esa página tal como se ve. */
function insertarBlanco() {
  const n = Visor.total(), vecina = selOrg.size ? marcadas().pop() : n - 1;
  editarDoc(d => {
    const v = d.getPage(vecina), caja = v.getCropBox(), giro = angPag(v) % 180 !== 0;
    d.insertPage(vecina + 1, giro ? [caja.height, caja.width] : [caja.width, caja.height]);
    return [vecina + 1];
  });
}

/** Copia cada página marcada justo detrás de ella; las copias quedan marcadas. */
function duplicarMarcadas() {
  if (!hayMarcadas()) return;
  const sel = marcadas();
  editarDoc(async d => {
    for (let k = sel.length - 1; k >= 0; k--) { const [c] = await d.copyPages(d, [sel[k]]); d.insertPage(sel[k] + 1, c); }
    return sel.map((i, k) => i + k + 1);
  });
}

/** Invierte el orden de las marcadas entre sí, o de todo el documento si no hay ninguna. */
function invertirOrden() {
  const n = Visor.total(), sel = selOrg.size ? marcadas() : Array.from({ length: n }, (_, i) => i);
  if (sel.length < 2) { aviso(t("orgInvertirUna")); return; }
  editarDoc(d => {
    const pgs = sel.map(i => d.getPage(i));
    for (let k = sel.length - 1; k >= 0; k--) d.removePage(sel[k]);
    for (let k = 0; k < sel.length; k++) d.insertPage(sel[k], pgs[sel.length - 1 - k]);
  });
}

/** Elige otro PDF y lo intercala: 1.ª de este, 1.ª del otro, 2.ª… Las que sobran del más largo van al final. */
async function intercalarConOtro(alReves) {
  if (ocupadoOrg) return;
  let elegido;
  try { const l = await Plataforma.elegirArchivos({ multiple: false, tipos: ["application/pdf"] }); elegido = l && l[0]; }   // el mismo camino que «Unir varios PDF»
  catch (e) { aviso(t("errAbrir")); return; }
  if (!elegido) return;
  let otroBytes;
  try { otroBytes = await bytesSinClave(await leerRef(elegido), elegido.nombre); }   // proteger.js: pide la contraseña si la tiene
  catch (e) { if (!(e && e.message === "pdfClave")) aviso(t("orgInterError")); return; }
  editarDoc(async (d, L) => {
    let otro;
    try { otro = await L.PDFDocument.load(otroBytes); } catch (e) { aviso(t("orgInterError")); return false; }   // los cifrados fallan aquí
    const propias = d.getPages();
    let ajenas = await d.copyPages(otro, otro.getPageIndices());
    if (alReves) ajenas = ajenas.slice().reverse();
    const orden = [];
    for (let k = 0; k < Math.max(propias.length, ajenas.length); k++) {
      if (k < propias.length) orden.push(propias[k]);
      if (k < ajenas.length) orden.push(ajenas[k]);
    }
    for (let k = propias.length - 1; k >= 0; k--) d.removePage(k);
    orden.forEach(p => d.addPage(p));
    return [];
  });
}

/** Parte en dos las páginas marcadas (o todas): «ancho» = izquierda | derecha, «alto» = arriba | abajo (según se ven). */
function partirPaginas(modo) {
  const sel = marcadasOTodas();
  editarDoc(async d => {
    for (let k = sel.length - 1; k >= 0; k--) {
      const i = sel[k], p = d.getPage(i), caja = p.getCropBox(), rot = angPag(p);
      const [c] = await d.copyPages(d, [i]);
      d.insertPage(i + 1, c);
      const m1 = modo === "ancho" ? cajaVista(caja, rot, 0, 0, 0.5, 1) : cajaVista(caja, rot, 0, 0, 1, 0.5);
      const m2 = modo === "ancho" ? cajaVista(caja, rot, 0.5, 0, 1, 1) : cajaVista(caja, rot, 0, 0.5, 1, 1);
      p.setCropBox(m1.x, m1.y, m1.w, m1.h);
      c.setCropBox(m2.x, m2.y, m2.w, m2.h);
    }
    return sel.flatMap((i, k) => [i + k, i + k + 1]);
  });
}

/** Recorta los márgenes (mm) de las marcadas o de todas, moviendo el CropBox (el contenido no se toca). */
function recortarMargenes() {
  const mm = id => Math.max(0, parseFloat($(id).value) || 0) * 72 / 25.4;
  const arriba = mm("org-m-arriba"), abajo = mm("org-m-abajo"), izq = mm("org-m-izq"), der = mm("org-m-der");
  if (!(arriba || abajo || izq || der)) { aviso(t("orgRecorteMal")); return; }
  const sel = marcadasOTodas();
  editarDoc(d => {
    const cambios = [];
    for (const i of sel) {
      const p = d.getPage(i), caja = p.getCropBox(), rot = angPag(p);
      const dw = rot % 180 ? caja.height : caja.width, dh = rot % 180 ? caja.width : caja.height;   // tamaño tal como se ve
      if (izq + der >= dw - 10 || arriba + abajo >= dh - 10) { aviso(t("orgRecorteMal")); return false; }   // dejaría menos de 10 pt
      const r = cajaVista(caja, rot, izq / dw, arriba / dh, 1 - der / dw, 1 - abajo / dh);
      cambios.push([p, r]);
    }
    cambios.forEach(([p, r]) => p.setCropBox(r.x, r.y, r.w, r.h));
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
  if (bloqueaSoloLectura()) return false;
  if (window.vaciarAnotar) await window.vaciarAnotar();   // dibujo a mano pendiente de Anotar
  if (!doc || !bytesDoc) return false;
  // PDF que llegó de otra app (Brave…) y vive en una copia propia: se pregunta dónde guardarlo de verdad
  // (también un TIFF/HEIC convertido, doc.nuevo: el original no se toca)
  if (Plataforma.esCopia(doc.ref) || doc.nuevo) {
    try {
      const ref = await Plataforma.guardarComo(doc.nombre, await bytesParaGuardar(bytesDoc), Imagenes.tipoGuardado());   // bytesParaGuardar: vuelve a poner la contraseña
      if (!ref) return false;
      await pasarDocA(ref);
      sucio = false; hist.guardado = bytesDoc; refrescarSucio(); aviso(t("guardado")); return true;
    } catch (e) { aviso(t("errGuardar")); return false; }
  }
  try {
    await Plataforma.guardarArchivo(doc.ref == null ? { nombre: doc.nombre } : doc.ref, await bytesParaGuardar(bytesDoc));
    sucio = false; hist.guardado = bytesDoc; refrescarSucio(); aviso(t("guardado")); return true;
  } catch (e) { aviso(t("errGuardar")); return false; }
}

async function guardarCopiaCambios() {
  if (bloqueaSoloLectura()) return;
  if (window.vaciarAnotar) await window.vaciarAnotar();
  if (!doc || !bytesDoc) return;
  try {
    const deFuera = Plataforma.esCopia(doc.ref) || doc.nuevo;   // de otra app o convertido: el guardado pasa a ser el documento
    const tipo = Imagenes.tipoGuardado();
    const ref = await Plataforma.guardarComo(deFuera ? doc.nombre : nombreBase() + "_copia." + tipo, await bytesParaGuardar(bytesDoc), tipo);
    if (ref && deFuera) { await pasarDocA(ref); sucio = false; hist.guardado = bytesDoc; refrescarSucio(); }
    if (ref || Plataforma.nombre === "web") aviso(t("guardado"));
  } catch (e) { aviso(t("errGuardar")); }
}

/** El documento abierto (una copia propia de un archivo de otra app) pasa a ser el archivo recién guardado:
 *  Recientes apunta a él y la copia se borra. */
async function pasarDocA(ref) {
  const vieja = doc.ref, nombre = Plataforma.nombreGuardado(ref);
  const r = (await Plataforma.recientes()).find(x => x.ref === vieja);
  doc.ref = ref; doc.nombre = nombre; doc.nuevo = false;
  await Plataforma.anotarReciente(ref, { nombre, paginas: r ? r.paginas : Visor.total(), tipo: r ? r.tipo : (esPdf ? "pdf" : "imagen") });
  if (vieja !== ref) await Plataforma.quitarReciente(vieja, nombre);
  textoCabecera();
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
