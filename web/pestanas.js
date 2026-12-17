// Pestañas de documentos y paleta Ctrl+K (solo en el PC; en Android todo sigue con un único documento).
// El documento de la pestaña ACTIVA vive en las variables globales de siempre (doc, bytesDoc, esPdf, sucio, selOrg y hist);
// cada pestaña guarda su copia cuando se deja: {id, ref, nombre, tipo, bytes, esPdf, sucio, selOrg, hist}.
// Cada pestaña conserva su documento cargado (p.visor = PDFDocumentProxy de pdf.js, y los bytes): cambiar de pestaña no relee nada.
// Solo las pestañas recién restauradas al arrancar (sin bytes) se leen del disco al activarlas. Al cerrar la pestaña se destruye.
// Usa de app.js: doc, mostrar, cargarEnVisor, textoCabecera, HERRAMIENTAS…; de organizar.js: hist, confirmarSalir…

const PEST_CLAVE = "nata.pestanas";
const pests = [];            // pestañas de documentos, en orden
let pestActiva = null;       // id de la pestaña activa; null = pestaña Inicio
let ocupadoPest = false;     // se está cambiando de pestaña
let contPest = 0;
let cierraPaleta = null;     // función que cierra la paleta Ctrl+K (null = cerrada)

const hayPestanas = () => Plataforma.nombre !== "android";
const pestanaPorId = id => pests.find(p => p.id === id) || null;
const pestanaActual = () => (pestActiva ? pestanaPorId(pestActiva) : null);
function nuevaPestana(ref, nombre, tipo, esNueva) {
  return { id: "p" + (++contPest), ref, nombre, tipo, bytes: null, esPdf: tipo !== "imagen", sucio: false, selOrg: new Set(), hist: null, esNueva: !!esNueva };
}

// ---------------------------------------------------------------- estado de cada pestaña
/** Copia el estado del documento a la pestaña activa. */
function guardarEstadoPestana() {
  const p = pestanaActual(); if (!p || !doc) return;
  p.nuevo = !!doc.nuevo; p.nombre = doc.nombre;   // nuevo: TIFF/HEIC convertido, sin guardar (nombre ya con la extensión nueva)
  p.proteccion = proteccion; p.bytes = bytesDoc; p.esPdf = esPdf; p.sucio = sucio; p.selOrg = selOrg;
  p.hist = { atras: hist.atras, adelante: hist.adelante, guardado: hist.guardado };
}

/** Deja el documento que hay a la vista: apunta su posición, guarda su estado en la pestaña y cierra todo lo que depende de él.
 *  guardar=false al cerrar la pestaña (el estado se descarta). */
async function dejarDocumento(guardar = true) {
  if (!doc) return;
  // lo dibujado a mano en Anotar se escribe en bytesDoc ANTES de copiar el estado; lo ya confirmado ya está dentro
  if (window.vaciarAnotar) await window.vaciarAnotar();
  clearTimeout(tPos); guardarPosicion();
  if (guardar) guardarEstadoPestana();
  if (typeof cancelarColocacion === "function") cancelarColocacion();
  if (typeof salirAnotar === "function") salirAnotar();
  cerrarGrupo(); cerrarBusqueda(); Visor.limpiarBusqueda();
  VisorPc.soltarModo(); VisorPc.cerrarPanel();
  cvVista = null; vistaGrupo.anotar = vistaGrupo.firmar = null;
  const p = pestanaActual();
  // la pestaña conserva su documento cargado (pdf.js + bytes + estado): volver a ella es instantáneo, sin releer ni parsear
  if (guardar && p) { Visor.destruirRetenido(p.visor); p.visor = Visor.soltar(); }
}

/** Deja las variables globales como si no hubiera ningún documento. */
function vaciarDocumentoGlobal() {
  Visor.cerrar(); doc = null; proteccion = null; soloLectura = false; bytesDoc = null; esPdf = false; sucio = false; selOrg = new Set(); reiniciarHistorial();
}

function quitarPestana(p) { Visor.destruirRetenido(p.visor); p.visor = null; const i = pests.indexOf(p); if (i >= 0) pests.splice(i, 1); }

/** Cambia a la pestaña id (null = Inicio). Sin protecciones: usar activarPestana. */
async function irAPestana(id) {
  if (id === pestActiva) {
    const pantalla = id ? "visor" : "inicio";
    if (pantallaActiva() !== pantalla) mostrar(pantalla);
    return;
  }
  if (id === null) {
    await dejarDocumento();
    vaciarDocumentoGlobal();
    pestActiva = null;
    mostrar("inicio"); pintarRecientes();
    return;
  }
  const p = pestanaPorId(id); if (!p) return;
  let bytes = p.bytes;
  if (!bytes) {   // pestaña soltada o recién restaurada: se lee del disco antes de dejar la actual
    try { bytes = await Plataforma.leerArchivo(p.ref == null ? { nombre: p.nombre } : p.ref); }
    catch (e) { aviso(t("errAbrir")); quitarPestana(p); return; }
  }
  // copia: mientras se carga, el visor avisa de la página nueva y refrescarSucio() no debe pisar el estado guardado
  const est = p.bytes && p.hist ? { esPdf: p.esPdf, sucio: p.sucio, selOrg: p.selOrg, hist: p.hist, nuevo: !!p.nuevo, proteccion: p.proteccion || null } : null;
  await dejarDocumento();
  pestActiva = id;
  mostrar("visor");
  try {
    const ret = est && p.visor ? p.visor : null; p.visor = null;   // el documento vuelve al visor (si falla, se destruye abajo)
    const info = await cargarEnVisor(bytes, p.ref, p.nombre, est, p.proteccion, ret);
    p.tipo = info.tipo; p.nombre = doc.nombre; p.nuevo = !!doc.nuevo;
    if (p.esNueva) { p.esNueva = false; await Plataforma.anotarReciente(p.ref, { nombre: p.nombre, paginas: info.paginas, tipo: info.tipo }); pintarRecientes(); }
  } catch (e) {
    vaciarDocumentoGlobal(); quitarPestana(p); pestActiva = null;
    mostrar("inicio");
    aviso(textoErrorAbrir(e));
  }
}

/** Activa una pestaña (null = Inicio). Devuelve false si no se ha podido porque había otra operación en curso. */
async function activarPestana(id) {
  if (ocupadoPest || ocupadoOrg || ocupadoHist || (window.anotarOcupado && window.anotarOcupado())) return false;
  ocupadoPest = true;
  if (id) $("cargando").hidden = false;
  try { await irAPestana(id); }
  finally { ocupadoPest = false; $("cargando").hidden = true; pintarPestanas(); guardarPestanasDisco(); avisarTecladoPestana(); }
  return true;
}

/** Abre un documento en el PC: activa su pestaña si ya estaba abierto, y si no crea una nueva. */
async function abrirEnPestana(ref, nombre) {
  const id = posId({ ref, nombre });
  const ex = pests.find(p => posId(p) === id);
  if (ex) { await activarPestana(ex.id); return; }
  const p = nuevaPestana(ref, nombre, null, true);
  pests.push(p);
  if (!(await activarPestana(p.id))) { quitarPestana(p); pintarPestanas(); }
}

/** Cierra una pestaña; con cambios sin guardar pregunta con el mismo diálogo de siempre (confirmarSalir). */
async function cerrarPestana(id) {
  const p = pestanaPorId(id); if (!p || ocupadoPest) return;
  if (id !== pestActiva && p.sucio) {   // las preguntas del diálogo guardan el documento a la vista: se va primero a esa pestaña
    await activarPestana(id);
    if (pestActiva !== id) return;
  }
  if (id === pestActiva && !(await confirmarSalir())) return;
  if (ocupadoPest) return;
  ocupadoPest = true;
  try {
    const i = pests.indexOf(p), eraActiva = id === pestActiva;
    if (eraActiva) { await dejarDocumento(false); vaciarDocumentoGlobal(); pestActiva = null; }
    Visor.destruirRetenido(p.visor); p.visor = null;
    pests.splice(i, 1);
    if (eraActiva) {
      const sig = pests[i] || pests[i - 1];
      if (sig) { $("cargando").hidden = false; await irAPestana(sig.id); }
      if (pestActiva === null) { mostrar("inicio"); pintarRecientes(); }   // no queda ninguna (o no se ha podido leer)
    }
  } finally { ocupadoPest = false; $("cargando").hidden = true; pintarPestanas(); guardarPestanasDisco(); avisarTecladoPestana(); }
}
/** Otra ventana vacía de la app (PC), para trabajar con varios documentos a la vez: cada una va por su cuenta. */
async function otraVentana() {
  if (!Plataforma.hayVentanas()) return;
  try { await Plataforma.ventanaNueva(null); } catch (e) { aviso(t("ventanaError")); }
}
/** Saca el documento de una pestaña a una ventana nueva (PC), p. ej. para tenerlo en otro monitor.
 *  Con cambios sin guardar primero se pregunta, igual que al cerrar la pestaña (guardar o descartar). */
async function aVentanaNueva(id) {
  await sacarPestana(id, ref => Plataforma.ventanaNueva(ref));
}
/** Saca una pestaña arrastrada a otra ventana (PC): cierra la pestaña (con cambios sin guardar pregunta antes, igual que
 *  al cerrarla) y luego hacer(ref). Si falla, el documento vuelve a su pestaña. Devuelve false si no se ha sacado. */
async function sacarPestana(id, hacer) {
  const p = pestanaPorId(id); if (!p || ocupadoPest || !Plataforma.hayVentanas()) return false;
  if (p.ref == null || p.nuevo || (id === pestActiva && doc && doc.nuevo)) { aviso(t("ventanaSinArchivo")); return false; }
  await cerrarPestana(id);
  const ref = p.ref, nombre = p.nombre;   // después de cerrarla: si se han guardado los cambios, ahora es la copia
  if (pestanaPorId(id)) return false;   // ha cancelado (cambios sin guardar)
  try { await hacer(ref); }
  catch (e) { aviso(t("ventanaError")); abrirEnPestana(ref, nombre); return false; }
  return true;
}

/** Pestaña soltada encima del documento de su propia ventana: el documento se abre en una ventana nueva a ese lado
 *  («izquierda», «derecha» o «abajo»). En Sway e i3 la ventana se parte en dos; en Windows se reparten el sitio;
 *  en GNOME sale donde la ponga el escritorio. */
function soltarAlLado(id, lado) {
  return sacarPestana(id, ref => Plataforma.ventanaNueva(ref, { junto: Plataforma.estaVentana(), lado }));
}

/** Pestaña soltada fuera de la ventana (PC): en la barra de pestañas de otra ventana de la app se junta con las suyas;
 *  encima de su documento, ventana nueva a su lado; en otro sitio, ventana nueva (en Sway e i3, en ese monitor).
 *  fx, fy: dónde se soltó, en fracción del ancho y alto de esta ventana; barra: alto de la barra de pestañas (px). */
async function soltarFuera(id, fx, fy, barra) {
  const p = pestanaPorId(id); if (!p || ocupadoPest || !Plataforma.hayVentanas()) return;
  let lugar = null;
  try { lugar = await Plataforma.dondeSuelta(fx, fy, barra); } catch (e) { lugar = null; }
  const destino = lugar && lugar.destino;
  const sola = pests.length === 1;   // la única pestaña de esta ventana (principal o extra)
  if (sola && !destino && !(lugar && lugar.junto)) return;   // sacarla a otra ventana nueva sería lo mismo que quedarse aquí
  const hecho = await sacarPestana(id, ref => destino ? Plataforma.pasarAVentana(destino, ref) : Plataforma.ventanaNueva(ref, lugar));
  // como en los navegadores: la ventana que se queda sin documentos se cierra, también la principal (se está
  // juntando todo en otra ventana; la app sigue abierta con esa)
  if (hecho && sola) Plataforma.cerrarEstaVentana();
}

/** De qué lado va la ventana nueva según dónde cae el puntero en el documento (nx, ny de 0 a 1).
 *  Igual que lado_de() de main.rs: tercio izquierdo → izquierda; abajo en medio → abajo; el resto → derecha. */
function ladoDe(nx, ny) { return nx < 0.35 ? "izquierda" : (ny > 0.75 && nx < 0.65 ? "abajo" : "derecha"); }

/** Arrastrar una pestaña con el ratón (PC), como en los navegadores:
 *  - en la barra de pestañas (y un poco por debajo) cambia de sitio;
 *  - bajándola encima del documento se sombrea la mitad donde irá y, al soltar, se abre en una ventana nueva a ese lado
 *    (soltarAlLado; solo si hay más de una pestaña);
 *  - soltada fuera de la ventana, soltarFuera.
 *  Con el botón pulsado la ventana sigue recibiendo el ratón aunque salga de ella, así se sabe dónde se suelta. */
function enlazarArrastrePestanas(nav) {
  const MARGEN = 28;   // px bajo la barra que aún cuentan como barra
  let arr = null, trasArrastre = false, zona = null;
  const fuera = e => e.clientX < 0 || e.clientY < 0 || e.clientX >= innerWidth || e.clientY >= innerHeight;
  // dónde está el puntero: barra (cambiar de sitio), partir (con su lado), fuera, o nada (no se puede partir)
  const sitio = e => {
    if (fuera(e)) return { tipo: "fuera" };
    const y0 = nav.getBoundingClientRect().bottom;
    if (e.clientY < y0 + MARGEN) return { tipo: "barra" };
    if (!Plataforma.hayVentanas() || pests.length < 2) return { tipo: "nada" };
    const lado = ladoDe(e.clientX / innerWidth, (e.clientY - y0) / Math.max(1, innerHeight - y0));
    return { tipo: "partir", lado, y0 };
  };
  // la mitad de la ventana donde irá el documento, sombreada
  const pintarZona = s => {
    if (!s || s.tipo !== "partir") { if (zona) zona.hidden = true; return; }
    if (!zona) { zona = document.createElement("div"); zona.id = "zona-partir"; document.body.appendChild(zona); }
    const m = 8, an = innerWidth, al = innerHeight - s.y0;
    const r = s.lado === "izquierda" ? [m, s.y0 + m, an / 2 - 1.5 * m, al - 2 * m]
      : s.lado === "derecha" ? [an / 2 + m / 2, s.y0 + m, an / 2 - 1.5 * m, al - 2 * m]
      : [m, s.y0 + al / 2 + m / 2, an - 2 * m, al / 2 - 1.5 * m];
    Object.assign(zona.style, { left: r[0] + "px", top: r[1] + "px", width: r[2] + "px", height: r[3] + "px" });
    zona.hidden = false;
  };
  nav.addEventListener("click", e => { if (trasArrastre) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  // el arrastre propio del navegador (de un texto seleccionado en la barra) cortaría este con «pointercancel»
  nav.addEventListener("dragstart", e => e.preventDefault());
  nav.addEventListener("pointerdown", e => {
    if (e.button !== 0 || e.pointerType === "touch" || e.target.closest("[data-cerrar]")) return;
    const pt = e.target.closest(".pt[data-id]"); if (!pt) return;
    arr = { id: pt.dataset.id, x0: e.clientX, y0: e.clientY, activo: false, el: pt, pid: e.pointerId };
  });
  // movimiento y soltar, en toda la ventana: bajando deprisa, el primer movimiento ya cae fuera de la barra
  addEventListener("pointermove", e => {
    if (!arr || e.pointerId !== arr.pid) return;
    if (!arr.activo) {
      if (Math.hypot(e.clientX - arr.x0, e.clientY - arr.y0) < 8) return;
      arr.activo = true;
      try { nav.setPointerCapture(e.pointerId); } catch (er) {}
      arr.el.classList.add("arrastrando"); nav.classList.add("con-arrastre");
    }
    e.preventDefault();
    const s = sitio(e);
    arr.el.classList.toggle("fuera", s.tipo === "partir" || (s.tipo === "fuera" && Plataforma.hayVentanas()));
    pintarZona(s);
    if (s.tipo !== "barra") return;
    // en la barra: la pestaña se pone donde está el ratón (pasando la mitad de la vecina)
    const lista = arr.el.parentNode;
    for (const otra of lista.querySelectorAll(".pt[data-id]")) {
      if (otra === arr.el) continue;
      const r = otra.getBoundingClientRect(), mitad = r.left + r.width / 2;
      const antes = arr.el.compareDocumentPosition(otra) & Node.DOCUMENT_POSITION_PRECEDING;
      if (antes && e.clientX < mitad && e.clientX > r.left) { lista.insertBefore(arr.el, otra); break; }
      if (!antes && e.clientX > mitad && e.clientX < r.right) { lista.insertBefore(arr.el, otra.nextSibling); break; }
    }
  });
  const terminar = (e, cancelado) => {
    if (!arr || e.pointerId !== arr.pid) return;
    const a = arr; arr = null;
    if (!a.activo) return;
    trasArrastre = true; setTimeout(() => { trasArrastre = false; }, 0);   // el clic que viene detrás no cambia de pestaña
    nav.classList.remove("con-arrastre");
    pintarZona(null);
    const s = cancelado ? null : sitio(e), barra = nav.getBoundingClientRect().bottom;
    // el orden nuevo de la barra pasa a la lista de pestañas
    const orden = [...nav.querySelectorAll(".pt-lista .pt[data-id]")].map(el => el.dataset.id);
    if (!cancelado) pests.sort((x, y) => orden.indexOf(x.id) - orden.indexOf(y.id));
    pintarPestanas(); guardarPestanasDisco();
    if (!s) return;
    // 17-dic (i7): soltada en la barra = también se abre, como en los navegadores. Con el touchpad el clic suele moverse
    // unos píxeles, contaba como arrastre y la pestaña no se abría (desde Inicio parecía que no se podía volver al PDF).
    if (s.tipo === "barra" || s.tipo === "nada") { if (a.id !== pestActiva) activarPestana(a.id); return; }
    if (s.tipo === "partir") soltarAlLado(a.id, s.lado);
    else if (s.tipo === "fuera" && Plataforma.hayVentanas()) soltarFuera(a.id, e.clientX / innerWidth, e.clientY / innerHeight, barra);
  };
  addEventListener("pointerup", e => terminar(e, false));
  addEventListener("pointercancel", e => terminar(e, true));
}

/** Clic derecho en una pestaña: ventana nueva y cerrar. */
function menuPestana(id, punto) {
  if (!pestanaPorId(id)) return;
  menu(punto, [
    { texto: t("ventanaNueva"), icono: "doc", desactivado: !Plataforma.hayVentanas(), accion: () => aVentanaNueva(id) },
    { texto: t("pestCerrar"), accion: () => cerrarPestana(id) }
  ], true);
}

/** teclado.js: el foco vuelve a donde se dejó en la pestaña que queda a la vista. */
function avisarTecladoPestana() { if (typeof Teclado !== "undefined") Teclado.alCambiarPestana(); }

/** Pestaña siguiente o anterior contando Inicio (delta = 1 o -1). */
function pestanaVecina(delta) {
  const ids = [null, ...pests.map(p => p.id)];
  const i = ids.indexOf(pestActiva);
  activarPestana(ids[(i + delta + ids.length) % ids.length]);
}

// ---------------------------------------------------------------- reabrir al arrancar
function guardarPestanasDisco() {
  if (Plataforma.ventanaExtra && Plataforma.ventanaExtra()) return;   // solo la ventana principal recuerda sus pestañas
  const con = pests.filter(p => p.ref != null);
  const act = pestanaActual();
  const datos = { lista: con.map(p => ({ ref: p.ref, nombre: p.nombre, tipo: p.tipo })), activa: act ? con.indexOf(act) : -1 };
  try { localStorage.setItem(PEST_CLAVE, JSON.stringify(datos)); } catch (e) { /* sin almacenamiento */ }
}
/** Crea las pestañas guardadas SIN leer los archivos y carga solo la activa. true si había algo que reabrir. */
async function restaurarPestanas() {
  if (!hayPestanas() || !AJ.pestanas || (Plataforma.ventanaExtra && Plataforma.ventanaExtra())) return false;
  let g = null;
  try { g = JSON.parse(localStorage.getItem(PEST_CLAVE) || "null"); } catch (e) { g = null; }
  if (!g || !Array.isArray(g.lista) || !g.lista.length) return false;
  g.lista.forEach(x => { if (x && x.ref != null) pests.push(nuevaPestana(x.ref, x.nombre, x.tipo, false)); });
  if (!pests.length) return false;
  pintarPestanas();
  if (g.activa >= 0 && pests[g.activa]) await activarPestana(pests[g.activa].id);
  return true;
}

// ---------------------------------------------------------------- barra de pestañas
function pintarPestanas() {
  const nav = $("pestanas"); if (!nav) return;
  const p0 = pantallaBase();   // con Ajustes abierto encima, la barra sigue a la vista
  nav.hidden = !(hayPestanas() && (p0 === "inicio" || p0 === "visor"));
  if (nav.hidden) return;
  const lista = nav.querySelector(".pt-lista");
  const scroll = lista ? lista.scrollLeft : 0;
  const hoja = p => {
    const sucia = p.id === pestActiva ? sucio : p.sucio;
    return `<div class="pt${p.id === pestActiva ? " este" : ""}${sucia ? " sucia" : ""}" data-id="${p.id}" title="${eh(p.nombre)}">` +
      ic(p.tipo === "imagen" ? "imagen" : "doc") + `<span class="pt-n">${eh(p.nombre)}</span><span class="pt-p">•</span>` +
      `<button class="pt-x" data-cerrar="${p.id}" title="${eh(t("pestCerrar"))}" aria-label="${eh(t("pestCerrar"))}">✕</button></div>`;
  };
  nav.innerHTML = `<button class="pt pt-ini${pestActiva === null ? " este" : ""}" data-inicio="1">${ic("inicio")}<span class="pt-n">${eh(t("o_inicio"))}</span></button>` +
    `<div class="pt-lista">${pests.map(hoja).join("")}</div>` +
    `<button class="pt-mas" data-abrir="1" title="${eh(t("abrirArchivo"))}">＋ ${eh(t("pestAbrir"))}</button>` +
    `<span class="pt-sp"></span>` +
    `<button class="pt-buscar" data-paleta="1">${eh(t("pestBuscar"))}<kbd>${/Mac/.test(navigator.platform) ? "⌘K" : "Ctrl+K"}</kbd></button>`;
  const l2 = nav.querySelector(".pt-lista");
  l2.scrollLeft = scroll;
  const act = l2.querySelector(".pt.este");
  if (act) act.scrollIntoView({ inline: "nearest", block: "nearest" });   // la activa siempre se ve
}

/** Pone o quita el «•» de la pestaña activa sin repintar toda la barra (se llama cada vez que cambia «sucio»). */
function refrescarSucio() {
  if (typeof refrescarBotonesHist === "function") refrescarBotonesHist();   // deshacer/rehacer de la fila de arriba (PC)
  const p = pestanaActual(); if (!p || !doc || posId(doc) !== posId(p)) return;   // a medio cambiar de pestaña, los globales aún son de la otra
  p.sucio = sucio;
  const el = document.querySelector(`#pestanas .pt[data-id="${p.id}"]`);
  if (el) el.classList.toggle("sucia", !!sucio);
}

// ---------------------------------------------------------------- cerrar la ventana con cambios sin guardar
/** Pestañas con cambios: la activa según los globales (sucio) y las demás según su copia. [{p (null si no hay pestaña), nombre}] */
function documentosSucios() {
  const l = [];
  if (doc && sucio) l.push({ p: pestanaActual(), nombre: doc.nombre });
  pests.forEach(p => { if (p.id !== pestActiva && p.sucio && p.bytes) l.push({ p, nombre: p.nombre }); });
  return l;
}
const hayCambiosSinGuardar = () => documentosSucios().length > 0;

/** true si se puede cerrar la ventana: sin cambios, o el usuario los guardó o eligió cerrar sin guardar. */
async function confirmarCerrarVentana() {
  if (window.vaciarAnotar) await window.vaciarAnotar();   // un trazo a medias cuenta como cambio
  const sucios = documentosSucios();
  if (!sucios.length) return true;
  const uno = sucios.length === 1;
  const botones = [{ texto: t("cancelar"), valor: null }, { texto: t("cerrarSinGuardar"), valor: "cerrar", clase: "peligro" },
    { texto: uno ? t("guardar") : t("guardarTodo"), valor: "guardar", clase: "primario" }];
  const r = await dialogo({ titulo: t("salirTitulo"), texto: uno ? t("salirTexto") : t("cerrarVariosTexto", sucios.length, sucios.map(x => x.nombre).join(", ")), botones });
  if (r.boton === "cerrar") return true;
  if (r.boton !== "guardar") return false;
  for (const x of sucios) {
    const esActiva = !x.p || x.p.id === pestActiva;
    if (esActiva) { if (!(await guardarCambios())) return false; }
    else {   // pestaña de fondo: se guardan sus bytes sin activarla
      try {
        let b = x.p.esPdf ? await bytesCompactos(x.p.bytes) : x.p.bytes;
        if (x.p.esPdf && x.p.proteccion) b = await Plataforma.cifrarPdf(b, opcionesCifrado(x.p.proteccion));   // si no, perdía la contraseña
        const r = await guardarSinPisar(x.p.ref, x.p.nombre, b, x.p.esPdf ? "pdf" : partirNombre(x.p.nombre)[1].slice(1).toLowerCase().replace("jpeg", "jpg"));
        if (!r) return false;
        if (r.aparte) {
          const rec = (await Plataforma.recientes()).find(y => y.ref === x.p.ref);
          x.p.ref = r.ref; x.p.nombre = r.nombre; x.p.nuevo = false;
          await Plataforma.anotarReciente(r.ref, { nombre: r.nombre, paginas: x.p.visor && x.p.visor.numPages || (rec ? rec.paginas : 1), tipo: x.p.tipo });
        }
        x.p.sucio = false; if (x.p.hist) x.p.hist.guardado = x.p.bytes;
      }
      catch (e) { aviso(t("errGuardar")); return false; }
    }
  }
  return true;
}

function enlazarPestanas() {
  Plataforma.alPedirCerrar(confirmarCerrarVentana, hayCambiosSinGuardar);
  const nav = $("pestanas");
  nav.addEventListener("click", e => {
    const x = e.target.closest("[data-cerrar]");
    if (x) { cerrarPestana(x.dataset.cerrar); return; }
    if (e.target.closest("[data-abrir]")) { elegirYAbrir(); return; }
    if (e.target.closest("[data-paleta]")) { abrirPaleta(); return; }
    if (e.target.closest("[data-inicio]")) { if (pestActiva !== null && pantallaActiva() === "visor") irAInicioPestana(); else activarPestana(null); return; }   // como la flecha de atrás: «adelante» vuelve al PDF
    const pt = e.target.closest(".pt[data-id]");
    if (pt) activarPestana(pt.dataset.id);
  });
  enlazarArrastrePestanas(nav);
  nav.addEventListener("contextmenu", e => {
    const pt = e.target.closest(".pt[data-id]"); if (!pt) return;
    e.preventDefault();
    // con el teclado (tecla Menú, Mayús+F10) no hay ratón: el menú sale debajo de la pestaña
    const conRaton = e.clientX || e.clientY;
    menuPestana(pt.dataset.id, conRaton ? { getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }) }
      : { getBoundingClientRect: () => { const r = pt.getBoundingClientRect(); return { left: r.left, right: r.left, top: r.bottom, bottom: r.bottom }; } });
  });
  nav.addEventListener("mousedown", e => { if (e.button === 1) e.preventDefault(); });   // sin el autodesplazamiento de la rueda
  nav.addEventListener("auxclick", e => {
    if (e.button !== 1) return;
    const pt = e.target.closest(".pt[data-id]");
    if (pt) { e.preventDefault(); cerrarPestana(pt.dataset.id); }
  });
  // atajos (Cmd en Mac igual que Ctrl): Ctrl+K paleta · Ctrl+Tab / Ctrl+Mayús+Tab pestañas · Ctrl+W cerrar · Ctrl+O abrir
  // · Ctrl+N otra ventana (también mientras esta trabaja) · Ctrl+Mayús+N la pestaña a la vista a una ventana nueva
  document.addEventListener("keydown", e => {
    if (!hayPestanas() || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (e.key.toLowerCase() === "n" && !e.shiftKey && Plataforma.hayVentanas()) { e.preventDefault(); if (!e.repeat) otraVentana(); return; }
    const pa = pantallaActiva(); if (pa !== "inicio" && pa !== "visor") return;
    const k = e.key.toLowerCase();
    if (k === "k" && !e.shiftKey) { e.preventDefault(); if (cierraPaleta) cierraPaleta(); else if (!cierraMenu && !cierraDialogo) abrirPaleta(); return; }
    if (cierraMenu || cierraDialogo || cierraPaleta) return;
    if (e.key === "Tab") { e.preventDefault(); pestanaVecina(e.shiftKey ? -1 : 1); }
    else if (k === "w" && !e.shiftKey) { e.preventDefault(); if (pestActiva) cerrarPestana(pestActiva); }
    else if (k === "o" && !e.shiftKey) { e.preventDefault(); elegirYAbrir(); }
    else if (k === "n" && e.shiftKey) { e.preventDefault(); if (pestActiva) aVentanaNueva(pestActiva); }
  });
}

// ---------------------------------------------------------------- paleta Ctrl+K
const normBusca = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

async function abrirPaleta() {
  if (!hayPestanas() || cierraPaleta || cierraMenu || cierraDialogo) return;
  const fondo = $("paleta"), inp = $("pq"), cont = $("pres");
  let recientes = [];
  try { recientes = await Plataforma.recientes(); } catch (e) { recientes = []; }
  let filas = [], marcada = 0;

  const calcular = () => {
    const q = normBusca(inp.value.trim());
    const ids = q ? Object.keys(HERRAMIENTAS).filter(id => normBusca(t(HERRAMIENTAS[id].nom)).includes(q) || normBusca(t(HERRAMIENTAS[id].grupo)).includes(q)) : masUsadas();
    const herr = ids.map(id => ({ k: "herr", id }));
    const docs = [];
    if (q) pests.forEach(p => { if (normBusca(p.nombre).includes(q)) docs.push({ k: "pestana", p }); });
    const abiertos = new Set(pests.map(p => posId(p)));
    recientes.filter(r => !abiertos.has(String(r.ref != null ? r.ref : "nombre:" + r.nombre)) || !q)
      .filter(r => !q || normBusca(r.nombre).includes(q)).slice(0, q ? 8 : 5).forEach(r => docs.push({ k: "reciente", r }));
    const acc = (typeof Teclado !== "undefined" ? Teclado.acciones(q, normBusca) : []).map(a => ({ k: "acc", a }));   // teclado.js: ir a página, zoom, cursor…
    const pagN = acc.length && acc[0].a.id === "irpagn" ? [acc.shift()] : [];   // un número: «Ir a la página N» lo primero
    return { herr: pagN.concat(herr), acc, docs };
  };
  const pintar = () => {
    const { herr, acc, docs } = calcular();
    filas = [...herr, ...acc, ...docs];
    if (marcada >= filas.length) marcada = Math.max(0, filas.length - 1);
    let i = 0, h = "";
    const fila = (icono, nombre, sub) => `<button class="pa-fila${i === marcada ? " marcada" : ""}" data-i="${i++}">${ic(icono)}<span class="pa-t">${eh(nombre)}</span><small>${eh(sub)}</small></button>`;
    if (herr.length) h += `<div class="pa-sec">${eh(t("paletaHerr"))}</div>` + herr.map(x => (x.k === "acc" ? fila(x.a.ic, x.a.nom, x.a.atajo) : fila(HERRAMIENTAS[x.id].ic, t(HERRAMIENTAS[x.id].nom), t(HERRAMIENTAS[x.id].grupo)))).join("");
    if (acc.length) h += `<div class="pa-sec">${eh(t("tcAcciones"))}</div>` + acc.map(x => fila(x.a.ic, x.a.nom, x.a.atajo)).join("");
    if (docs.length) h += `<div class="pa-sec">${eh(t("paletaDocs"))}</div>` + docs.map(x => x.k === "pestana"
      ? fila(x.p.tipo === "imagen" ? "imagen" : "doc", x.p.nombre, t("paletaAbierto"))
      : fila(x.r.tipo === "imagen" ? "imagen" : "doc", x.r.nombre, fechaCorta(x.r.fecha))).join("");
    if (!filas.length) h = `<div class="vacio">${eh(t("paletaNada"))}</div>`;
    cont.innerHTML = h;
    const m = cont.querySelector(".pa-fila.marcada"); if (m) m.scrollIntoView({ block: "nearest" });
  };
  const elegir = x => {
    cierraPaleta();
    if (x.k === "acc") { x.a.hacer(); return; }
    if (x.k === "herr") {
      const h = HERRAMIENTAS[x.id];
      if (doc && !$("visor").hidden && h.grupo !== "crear") { contarUso(x.id); aplicarHerramienta(x.id); }
      else usarHerramienta(x.id);   // en Inicio: pide documento (o abre Crear) y cuenta el uso
    } else if (x.k === "pestana") activarPestana(x.p.id);
    else abrirReciente(x.r);
  };

  cierraPaleta = () => { fondo.hidden = true; cierraPaleta = null; inp.oninput = inp.onkeydown = fondo.onclick = cont.onclick = cont.onmousemove = null; };
  fondo.onclick = e => { if (e.target === fondo) cierraPaleta(); };
  cont.onclick = e => { const b = e.target.closest(".pa-fila"); if (b) elegir(filas[+b.dataset.i]); };
  cont.onmousemove = e => {
    const b = e.target.closest(".pa-fila");
    if (b && +b.dataset.i !== marcada) { cont.querySelector(".pa-fila.marcada")?.classList.remove("marcada"); marcada = +b.dataset.i; b.classList.add("marcada"); }
  };
  inp.oninput = () => { marcada = 0; pintar(); };
  inp.onkeydown = e => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (filas.length) { marcada = (marcada + (e.key === "ArrowDown" ? 1 : -1) + filas.length) % filas.length; pintar(); }
    } else if (e.key === "Enter") { e.preventDefault(); if (filas[marcada]) elegir(filas[marcada]); }
  };
  inp.value = ""; marcada = 0;
  fondo.hidden = false;
  pintar();
  inp.focus();
}
