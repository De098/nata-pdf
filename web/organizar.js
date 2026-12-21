// Nata PDF: grupo «Organizar» de la bandeja del visor (girar, borrar, reordenar, extraer y dividir páginas) y guardado de los cambios.
// Usa pdf-lib (MIT, vendor/pdf-lib), que se carga SOLO la primera vez que hace falta. Se carga antes que app.js y usa sus ayudas
// ($, eh, t, dialogo, aviso, menu, doc, grupoAbierto, abrirGrupo, textoCabecera, cerrarBusqueda…) cuando se ejecuta.
"use strict";

let bytesDoc = null;        // bytes del documento abierto TAL COMO ESTÁ AHORA (con los cambios sin guardar)
let esPdf = false;          // false si lo abierto es una imagen
let sucio = false;          // hay cambios sin guardar
let selOrg = new Set();     // páginas marcadas (índices desde 0)
let promesaPdfLib = null, obsOrg = null, ocupadoOrg = false;

/** pdf-lib, de serie, lee y guarda «a trocitos» (se para cada 50-100 objetos para no congelar la página): con un PDF grande eso
 *  multiplicaba por 4 lo que tarda cualquier cambio (una nota, un subrayado…). Se ponen las opciones rápidas por defecto. */
function pdfLibRapido(L) {
  if (!L || L.__rapido) return L;
  L.__rapido = true;
  const cargar = L.PDFDocument.load.bind(L.PDFDocument), guardar = L.PDFDocument.prototype.save;
  L.PDFDocument.load = (b, o) => cargar(b, { parseSpeed: Infinity, ...(o || {}) });
  // y al guardar no se escribe lo que ya no pertenece al documento (apartarSobras). o.conservar: escribirlo todo (Reparar)
  L.PDFDocument.prototype.save = async function (o) {
    const con = { objectsPerTick: Infinity, ...(o || {}) };
    if (con.conservar) return guardar.call(this, con);
    // lo que save() haría por su cuenta antes de escribir, hecho ya: así se ve qué usa cada cosa
    if (con.updateFieldAppearances !== false) { const f = this.formCache && this.formCache.getValue(); if (f) f.updateFieldAppearances(); }
    con.updateFieldAppearances = false;
    await this.flush();
    const devolver = apartarSobras(this, L);
    try { return await guardar.call(this, con); }
    finally { if (devolver) devolver(); }
  };
  // pdf-lib no olvida su lista de páginas al quitar una: si ya se había usado (girar, anotar…), lo siguiente que se hacía en el mismo
  // documento caía en la página de al lado, o en la borrada
  const quitar = L.PDFDocument.prototype.removePage;
  L.PDFDocument.prototype.removePage = function (i) { const r = quitar.call(this, i); this.pageCache.invalidate(); return r; };
  vigilarCambiosPdfLib(L);
  return L;
}

/**
 * pdf-lib escribe TODOS los objetos que tiene, también los que ya no usa nadie: tras borrar una página o quitar un adjunto, su contenido
 * seguía dentro del archivo (no se veía, pero se podía recuperar, y el PDF no bajaba de peso). Aparta lo que no se alcanza desde el
 * catálogo. Una página que ya no está en el documento no cuenta como alcanzada aunque la señale un enlace o un marcador (se quedan sin
 * destino, que es lo que son), y sus casillas de formulario se quitan de la lista de campos, que guarda lo escrito en ellas.
 * Devuelve la función que lo pone otra vez en su sitio («d» se sigue usando después de guardar), o null si no sobraba nada.
 */
const conSobras = new WeakSet();   // PDFDocument con objetos que no están en los bytes que se guardaron de él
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
    conSobras.add(d);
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

// ---------------------------------------------------------------- guardado incremental
// Un cambio suave (una anotación, una nota, un sello…) toca unos pocos objetos del PDF. Reescribir el documento entero con
// pdf-lib en cada trazo costaba cientos de ms con la ventana parada (un PDF de 26 MB en un portátil en ahorro de energía).
// En vez de eso se AÑADE al final solo lo que cambió: los objetos nuevos o modificados, una tabla xref con ellos y un trailer
// con /Prev a la anterior (la «actualización incremental» de la norma PDF, la que usa Acrobat). pdf.js y pdf-lib lo leen igual
// (gana la última definición de cada objeto). Al guardar en disco se escribe compactado (bytesCompactos): sin versiones viejas dentro.
// Qué cambió se sabe vigilando a pdf-lib: cada set/delete de un diccionario, push/insert/set/remove de un array y cada assign
// del contexto quedan apuntados; al guardar se escriben los objetos que se asignaron o que contienen algo tocado.
const TOC = { tocados: new WeakSet(), asignados: new WeakMap() };
function vigilarCambiosPdfLib(L) {
  const envolver = (C, metodos) => metodos.forEach(m => {
    const f = C.prototype[m];
    C.prototype[m] = function (...a) { TOC.tocados.add(this); return f.apply(this, a); };
  });
  envolver(L.PDFDict, ["set", "delete"]);
  envolver(L.PDFArray, ["push", "insert", "remove", "set"]);
  // Dibujar en una página (drawText, drawImage, drawLine…) añade órdenes a SU flujo de contenido, que pdf-lib reutiliza
  // de un dibujo al siguiente. pdf-lib guarda ese flujo ya comprimido la primera vez que lo escribe y «push» no lo
  // olvida: como el mismo PDFDocument sirve para el cambio siguiente (docListo), el segundo dibujo en la misma página
  // (la fecha tras la firma, otro sello…) se perdía, también al guardar entero. Se marca como tocado y se rehace.
  if (L.PDFContentStream) {
    const pushC = L.PDFContentStream.prototype.push;
    L.PDFContentStream.prototype.push = function (...a) {
      TOC.tocados.add(this);
      if (this.contentsCache && this.contentsCache.invalidate) this.contentsCache.invalidate();
      return pushC.apply(this, a);
    };
  }
  const asignar = L.PDFContext.prototype.assign;
  L.PDFContext.prototype.assign = function (ref, obj) {
    const s = TOC.asignados.get(this); if (s) s.add(ref);
    return asignar.call(this, ref, obj);
  };
}
/** Empieza a apuntar los cambios de d (lo de antes ya está en sus bytes, «b»). Los objetos nuevos tienen que llevar números que
 *  el archivo no use: pdf-lib no cuenta los «object streams» ni la tabla xref comprimida (no los mete en su contexto), así que su
 *  siguiente número podía coincidir con uno de ellos y, al añadirlo por partes, el PDF quedaba roto. Se empieza tras el /Size del archivo. */
function empezarCambios(d, b) {
  TOC.tocados = new WeakSet(); TOC.asignados.set(d.context, new Set());
  const n = b ? tamanoXref(b) : -1;
  if (n > 0 && d.context.largestObjectNumber < n - 1) d.context.largestObjectNumber = n - 1;
}
const tamXref = new WeakMap();
/** El /Size de la última xref de unos bytes (1 + el número de objeto más alto del archivo), o -1. */
function tamanoXref(b) {
  if (tamXref.has(b)) return tamXref.get(b);
  let n = -1;
  const x = ultimaXref(b);
  if (x >= 0) {
    const lat = (i, j) => new TextDecoder("latin1").decode(b.subarray(i, Math.min(b.length, j)));
    let cab = lat(x, x + 4096);
    if (/^\s*xref/.test(cab)) {
      // tabla de las de siempre: el trailer va detrás (20 bytes por objeto), se busca a trozos
      for (let i = x; i < b.length; i += 65536) {
        const tr = lat(Math.max(x, i - 16), i + 65536), k = tr.indexOf("trailer");
        if (k >= 0) { cab = lat(Math.max(x, i - 16) + k, Math.max(x, i - 16) + k + 4096); break; }
        if (i + 65536 >= b.length) cab = "";
      }
    } else { const k = cab.indexOf("stream"); if (k > 0) cab = cab.slice(0, k); }   // xref comprimida: /Size en su diccionario
    const m = /\/Size\s+(\d+)/.exec(cab); if (m) n = +m[1];
  }
  tamXref.set(b, n);
  return n;
}

const finXref = new WeakMap();   // bytes hechos aquí → dónde empieza su última xref (para no buscarla)
/** Posición de la última xref de unos bytes (lo que dice el último «startxref»), o -1. */
function ultimaXref(b) {
  if (finXref.has(b)) return finXref.get(b);
  const desde = Math.max(0, b.length - 2048);
  const cola = new TextDecoder("latin1").decode(b.subarray(desde));
  const k = cola.lastIndexOf("startxref"); if (k < 0) return -1;
  const m = /^startxref\s+(\d+)/.exec(cola.slice(k));
  const n = m ? +m[1] : -1;
  return n > 0 && n < b.length ? n : -1;
}

/** Bytes de «antes» + lo que cambió en d desde empezarCambios(d). null si no se puede hacer así (se guarda entero). */
async function guardarIncremental(d, L, antes) {
  const ctx = d.context, asignados = TOC.asignados.get(ctx), ti = ctx.trailerInfo;
  if (!asignados || !antes || ti.Encrypt || !ti.Root) return null;
  if (d.formCache && d.formCache.getValue && d.formCache.getValue()) return null;   // con formularios pdf-lib rehace apariencias al guardar
  const prev = ultimaXref(antes); if (prev < 0) return null;
  await d.flush();   // fuentes e imágenes incrustadas: pdf-lib las escribe en el contexto ahora
  const tocados = TOC.tocados;
  const tiene = (o, prof) => {
    if (!o || typeof o !== "object") return false;
    if (tocados.has(o)) return true;
    if (prof > 40) return false;
    if (o instanceof L.PDFDict) { for (const v of o.dict.values()) if (tiene(v, prof + 1)) return true; }
    else if (o instanceof L.PDFArray) { for (const v of o.array) if (tiene(v, prof + 1)) return true; }
    else if (o instanceof L.PDFStream) return tiene(o.dict, prof + 1);
    return false;
  };
  const objs = ctx.enumerateIndirectObjects().filter(([ref, o]) => asignados.has(ref) || tiene(o, 0));
  if (!objs.length) return null;
  objs.sort((a, b) => a[0].objectNumber - b[0].objectNumber);
  const enc = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
  const trozos = [], offs = [];
  let pos = antes.length;
  const poner = u => { trozos.push(u); pos += u.length; };
  if (antes[antes.length - 1] !== 10 && antes[antes.length - 1] !== 13) poner(enc("\n"));
  for (const [ref, o] of objs) {
    offs.push(pos);
    poner(enc(ref.objectNumber + " " + ref.generationNumber + " obj\n"));
    const tam = o.sizeInBytes(), u = new Uint8Array(tam); o.copyBytesInto(u, 0); poner(u);
    poner(enc("\nendobj\n"));
  }
  // tabla xref en subsecciones de números seguidos (cada entrada mide 20 bytes justos)
  const xref = pos; let s = "xref\n";
  for (let i = 0; i < objs.length;) {
    let j = i; while (j + 1 < objs.length && objs[j + 1][0].objectNumber === objs[j][0].objectNumber + 1) j++;
    s += objs[i][0].objectNumber + " " + (j - i + 1) + "\n";
    for (let k = i; k <= j; k++) s += String(offs[k]).padStart(10, "0") + " " + String(objs[k][0].generationNumber).padStart(5, "0") + " n\r\n";
    i = j + 1;
  }
  const tr = [`/Size ${ctx.largestObjectNumber + 1}`, `/Root ${ti.Root}`];
  if (ti.Info) tr.push(`/Info ${ti.Info}`);
  if (ti.ID) tr.push(`/ID ${ti.ID}`);
  tr.push(`/Prev ${prev}`);
  s += `trailer\n<< ${tr.join(" ")} >>\nstartxref\n${xref}\n%%EOF\n`;
  poner(enc(s));
  // Se escribe a continuación en el MISMO búfer si «antes» es lo último que hay en él y cabe (sin copiar los 26 MB ni pedir
  // memoria nueva en cada trazo); si no, búfer nuevo con holgura para los siguientes. Las versiones anteriores son vistas más
  // cortas del mismo búfer y no cambian: solo se escribe detrás de lo usado.
  let out;
  const buf = antes.buffer;
  if (antes.byteOffset === 0 && usadoBufer.get(buf) === antes.length && buf.byteLength >= pos) out = new Uint8Array(buf, 0, pos);
  else {
    const holgura = Math.min(8e6, Math.max(1e6, pos >> 4));
    out = new Uint8Array(new ArrayBuffer(pos + holgura), 0, pos);
    out.set(antes, 0);
  }
  let k = antes.length; for (const u of trozos) { out.set(u, k); k += u.length; }
  usadoBufer.set(out.buffer, pos);
  finXref.set(out, xref);
  incrementales.add(out);
  return out;
}
const usadoBufer = new WeakMap();   // búfer con holgura → hasta dónde está escrito (lo de más allá es libre)
const incrementales = new WeakSet();   // bytes con actualizaciones incrementales nuestras (se compactan al guardar en disco)
/** Lo que se escribe en disco: si lleva actualizaciones incrementales, reescrito entero (sin las versiones viejas de lo cambiado). */
async function bytesCompactos(b) {
  if (!b || !incrementales.has(b)) return b;
  if (typeof FirmaDigital !== "undefined" && FirmaDigital.tieneByteRange(b)) return b;   // PDF firmado: reescribirlo rompería sus firmas
  try {
    const L = await cargarPdfLib();
    const c = docListo && docListo.bytes === b ? docListo.d : await L.PDFDocument.load(b, { updateMetadata: false });
    return await c.save();
  } catch (e) { return b; }
}
function cargarPdfLib() {
  if (window.PDFLib) return Promise.resolve(pdfLibRapido(window.PDFLib));
  if (promesaPdfLib) return promesaPdfLib;
  promesaPdfLib = new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = "vendor/pdf-lib/pdf-lib.min.js";
    s.onload = () => ok(pdfLibRapido(window.PDFLib));
    s.onerror = () => { promesaPdfLib = null; no(new Error("pdflib")); };
    document.head.appendChild(s);
  });
  return promesaPdfLib;
}

const nombreBase = () => ((doc && doc.nombre) || "documento").replace(/\.(pdf|jpe?g|png|webp|tiff?|heic|heif)$/i, "");
const marcadas = () => Array.from(selOrg).sort((a, b) => a - b);
// «Trabajando…» oscurece toda la pantalla: si el cambio acaba enseguida, ese destello era un parpadeo más. Solo sale si tarda
// más de medio segundo (mientras, ocupadoOrg ya impide hacer otra cosa a la vez).
// Una ventana que no está a la vista (otro escritorio, detrás de otra en pestañas, minimizada) no recibe fotogramas, y pdf.js pinta
// las páginas a golpe de requestAnimationFrame: el OCR y compañía se quedaban parados hasta volver a ella (medido en WebKitGTK:
// 0 por segundo). Durante la espera común, si los fotogramas no llegan, se sigue sin ellos; así trabajan varias ventanas a la vez.
(() => {
  const pedir = window.requestAnimationFrame.bind(window), anular = window.cancelAnimationFrame.bind(window);
  const turnos = new Map();   // id propio (negativo) → {r: fotograma, t: reloj}
  let cont = 0, parada = false, sonda = false;
  const yaMismo = f => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); f(); }; c.port2.postMessage(0); };
  window.requestAnimationFrame = f => {
    if (!esperaComun) return pedir(f);
    const id = --cont, turno = { r: 0, t: 0 };
    const hacer = () => { if (!turnos.delete(id)) return; clearTimeout(turno.t); if (turno.r) anular(turno.r); f(performance.now()); };
    turnos.set(id, turno);
    if (!parada) {
      turno.r = pedir(hacer);
      turno.t = setTimeout(() => { parada = true; hacer(); }, 250);
    } else {
      if (!sonda) { sonda = true; pedir(() => { sonda = false; parada = false; }); }   // vuelve a estar a la vista
      if (document.hidden) yaMismo(hacer); else turno.t = setTimeout(hacer, 0);   // escondida, el navegador retrasa los relojes
    }
    return id;
  };
  window.cancelAnimationFrame = id => {
    const turno = turnos.get(id); if (!turno) { anular(id); return; }
    turnos.delete(id); clearTimeout(turno.t); if (turno.r) anular(turno.r);
  };
})();
let relojOcupado = 0, esperaComun = false;   // esperaComun: hay una espera en marcha, aunque el recuadro aún no haya salido
function ocupado(si) {
  ocupadoOrg = si; esperaComun = !!si;
  clearTimeout(relojOcupado);
  const sp = $("cargando").firstElementChild;
  if (!si) { $("cargando").hidden = true; if (sp) sp.textContent = t("cargando"); return; }
  relojOcupado = setTimeout(() => { if (!ocupadoOrg) return; if (sp && sp.textContent === t("cargando")) sp.textContent = t("orgTrabajando"); $("cargando").hidden = false; }, 500);   // si ya hay «Página X de Y», no se pisa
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
    `<div class="org-fila solo-movil">${b("org-recortar-mano", t("orgRecortarMano"))}</div>` +   // solo móvil: en el PC está «Recortar» de la barrita flotante
    `<p class="nota">${eh(t("orgAutoNota"))}</p>` +
    `<label class="cv-campo"><span>${eh(t("orgAutoMargen"))}</span><input id="org-auto-mm" type="number" min="0" step="0.5" inputmode="decimal" value="5"></label>` +
    `<div class="org-fila">${b("org-auto", t("orgAutoBtn"), "primario")}</div>` +
    `<h3 class="ap-tit">${eh(t("hdDocumento"))}</h3>` +
    `<div class="org-fila">${b("org-datos", t("dtEditar"))}${b("org-indice", t("inAbrir"))}</div>` +
    `<h3 class="ap-tit">${eh(t("hdSepJunt"))}</h3>` +
    `<div class="org-fila">${b("org-extraer", t("orgExtraer"), "primario")}</div>` +
    `<p class="nota">${eh(t("orgDivRangos"))}</p>` +
    `<div class="org-fila"><input class="texto" id="org-rango" type="text" placeholder="${eh(t("orgRangoPH"))}">${b("org-div-rango", t("orgDividirBtn"))}</div>` +
    `<p class="nota">${eh(t("orgDivCada"))}</p>` +
    `<div class="org-fila"><input class="texto" id="org-cada" type="number" min="1" placeholder="${eh(t("orgNPH"))}">${b("org-div-cada", t("orgDividirBtn"))}</div>` +
    `<p class="nota">${eh(t("tmNota"))}</p>` +
    `<div class="org-fila tm-fila">${[5, 10, 18, 20, 25].map(m => m === 18
      ? `<button class="org-tam recom" data-mb="18" title="${eh(t("tmGmail"))}">18 MB<small>Gmail</small></button>`
      : `<button class="org-tam" data-mb="${m}">${m} MB</button>`).join("")}</div>` +
    `<div class="org-fila"><input class="texto" id="org-tam" type="number" min="0.5" step="0.5" inputmode="decimal" placeholder="${eh(t("tmOtroPH"))}">${b("org-tam-btn", t("tmBtn"))}</div>` +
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
  $("org-recortar-mano").onclick = () => { contarUso("recortar"); VisorPc.recortarManual(); };   // visorpc.js: recuadro con el dedo
  $("org-auto").onclick = () => { contarUso("recortarsolo"); recortarSolo(); };
  $("org-div-rango").onclick = () => { contarUso("dividir"); dividirPorRangos(); };
  $("org-div-cada").onclick = () => { contarUso("dividir"); dividirCadaN(); };
  c.querySelectorAll(".org-tam").forEach(bt => { bt.onclick = () => { contarUso("tamano"); partirPorTamano(+bt.dataset.mb); }; });
  $("org-tam-btn").onclick = () => {
    const mb = parseFloat(String($("org-tam").value).replace(",", "."));
    if (!(mb >= 0.5)) { aviso(t("tmMal")); return; }
    contarUso("tamano"); partirPorTamano(mb);
  };
}

/** Imagen abierta: solo se puede recortar (márgenes en %; en el PC además con el recorte de la barrita flotante). Lo hace imagenes.js. */
function herramientasRecortarImagen(c) {
  const b = (id, texto, clase = "") => `<button id="${id}" class="${clase}">${eh(texto)}</button>`;
  c.insertAdjacentHTML("beforeend",
    `<h3 class="ap-tit">${eh(t("hdCortar"))}</h3><p class="nota">${eh(t("imgRecortarNota"))}</p>` +
    `<div class="org-fila"><input class="texto" id="org-m-arriba" type="number" min="0" max="90" step="1" placeholder="${eh(t("orgMArriba"))}"><input class="texto" id="org-m-abajo" type="number" min="0" max="90" step="1" placeholder="${eh(t("orgMAbajo"))}"></div>` +
    `<div class="org-fila"><input class="texto" id="org-m-izq" type="number" min="0" max="90" step="1" placeholder="${eh(t("orgMIzq"))}"><input class="texto" id="org-m-der" type="number" min="0" max="90" step="1" placeholder="${eh(t("orgMDer"))}"></div>` +
    `<div class="org-fila">${b("org-recortar", t("orgRecortarBtn"), "primario")}</div>` +
    `<div class="org-fila solo-movil">${b("org-recortar-mano", t("orgRecortarMano"))}</div>` +
    `<p class="nota">${eh(t("anSoloImagen"))}</p>`);
  $("org-recortar-mano").onclick = () => { contarUso("recortar"); VisorPc.recortarManual(); };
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
    // el ratón y getBoundingClientRect van en píxeles de la ventana; las miniaturas (offsetLeft, translate, scroll) en los de
    // la cuadrícula, que con la letra grande de Ajustes van agrandados: se pasa de unos a otros dividiendo por ese zoom
    const z = parseFloat(document.documentElement.style.zoom) || 1;
    const dx = (e.x - e.x0) / z, dy = (e.y - e.y0) / z + (grid.scrollTop - e.st0);
    e.grupo.forEach(k => { e.todas[k].style.transform = `translate(${dx}px,${dy}px)`; });
    const px = (e.x - gr.left) / z + grid.scrollLeft, py = (e.y - gr.top) / z + grid.scrollTop;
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
// suave: el cambio solo tocó el contenido de unas páginas (editarDoc con opc.suave); deshacerlo o rehacerlo también se hace
// así (Visor.recargar repinta solo esas páginas, sin «Trabajando…» ni volver a abrir el documento).
function apuntarCambio(suave) {
  hist.atras.push({ ...fotoDoc(), suave: suave || null }); if (hist.atras.length > HIST_MAX) hist.atras.shift();
  hist.adelante = [];
}
/** Tras un guardado incremental «nuevo» empieza por «viejo» entero: las versiones del historial que eran «viejo» (o un trozo
 *  del principio de su mismo búfer, de cambios incrementales anteriores) pasan a ser vistas de «nuevo». Así deshacer no
 *  guarda una copia ENTERA del PDF por cada trazo (30 pasos de un PDF de 26 MB eran ~800 MB de memoria): todas comparten búfer. */
function rebasarHistorial(viejo, nuevo) {
  const m = new Map();
  const v = b => {
    if (!b || b.buffer !== viejo.buffer || b.byteOffset !== viejo.byteOffset || b.length > viejo.length) return b;
    if (!m.has(b)) {
      const nv = nuevo.subarray(0, b.length); m.set(b, nv);
      if (incrementales.has(b)) incrementales.add(nv);
      if (finXref.has(b)) finXref.set(nv, finXref.get(b));
    }
    return m.get(b);
  };
  hist.atras.forEach(e => { e.bytes = v(e.bytes); });
  hist.adelante.forEach(e => { e.bytes = v(e.bytes); });
  hist.guardado = v(hist.guardado);
  if (typeof doc !== "undefined" && doc && doc.bates) doc.bates.bytes = v(doc.bates.bytes);
}
function reiniciarHistorial() { hist.atras = []; hist.adelante = []; hist.guardado = bytesDoc; }
const hayDeshacer = () => hist.atras.length > 0, hayRehacer = () => hist.adelante.length > 0;
let ocupadoHist = false;
async function moverHistorial(desde, hacia, nada) {
  if (window.vaciarAnotar) await window.vaciarAnotar();   // un trazo a medias cuenta como cambio antes de deshacer
  if (!doc || !bytesDoc || ocupadoOrg || ocupadoHist) return;
  if (!desde.length) { aviso(t(nada)); return; }
  const v = desde.pop();
  hacia.push({ ...fotoDoc(), suave: v.suave || null });
  ocupadoHist = true; if (!v.suave) ocupado(true);
  const sitioAntes = Visor.posicion();
  try {
    proteccion = v.prot || null;   // proteger.js: deshacer también devuelve la contraseña de antes
    bytesDoc = v.bytes; sucio = bytesDoc !== hist.guardado; refrescarSucio(); selOrg = new Set(v.sel);
    if (window.olvidarCensura) window.olvidarCensura();
    if (v.suave && await Visor.recargar(bytesDoc.slice(), { paginas: v.suave.paginas })) {
      textoCabecera();
      if (window.ponerFotoAnotar) window.ponerFotoAnotar(v.anotar);
      return;
    }
    if (v.suave) ocupado(true);
    await reabrirQuieto(bytesDoc, sitioAntes);
    textoCabecera();
    if (window.ponerFotoAnotar) window.ponerFotoAnotar(v.anotar);
    if (grupoAbierto === "firmar" && vistaGrupo.firmar === "proteger") abrirGrupo("firmar");
    if (grupoAbierto === "organizar") { const g = $("org-grid"), sc = g ? g.scrollTop : 0; abrirGrupo("organizar"); const g2 = $("org-grid"); if (g2) g2.scrollTop = sc; }
  } catch (e) { Visor.descongelar(true); aviso(t("orgError")); }
  finally { ocupadoHist = false; ocupado(false); }
}
const deshacerDoc = () => moverHistorial(hist.atras, hist.adelante, "nadaDeshacer");
const rehacerDoc = () => moverHistorial(hist.adelante, hist.atras, "nadaRehacer");

/** Aplica un cambio al PDF con pdf-lib y lo vuelve a mostrar. Devuelve true si el documento cambió.
 *  opc.suave: el cambio solo añade o cambia CONTENIDO de páginas (forma, sello, texto, anotación…), sin tocar su número, orden ni tamaño.
 *  Entonces no se tapa la pantalla con «Trabajando…» y el visor solo repinta en
 *  segundo plano las páginas de opc.paginas (índices; sin ellas, todas), sin volver a abrir el documento ni mover el zoom o el scroll.
 *  opc.sitio: si hay que volver a abrirlo, se queda donde se está mirando (zoom y scroll).
 *  opc.entero: con opc.suave, se guarda el PDF entero en vez de añadir lo cambiado al final (lo quitado no queda dentro).
 *  opc.diferir: solo se AÑADIÓ algo que ya se ve con su vista previa: el visor no repinta esas páginas todavía (Visor.recargar). */
let docListo = null;   // {bytes, d}: el PDFDocument de pdf-lib que corresponde a esos bytes (tras el último editarDoc o ya leído)
let leyendoDoc = null;   // {bytes, p}: lectura en marcha
/** El PDFDocument de pdf-lib de «bytes» (por defecto, el documento abierto). Leer un PDF grande con pdf-lib cuesta (163 ms de
 *  ventana parada con 26 MB en un portátil flojo): si son los bytes de ahora se lee UNA vez y lo comparten Anotar, Enlaces,
 *  Medir y editarDoc (que lo sigue usando para el siguiente cambio). Quien lo use solo para leer no debe cambiar nada.
 *  «poco a poco»: lectura en segundo plano a trocitos (sin tareas largas), para adelantarla sin que se note. */
async function docDe(bytes, pocoAPoco) {
  const b = bytes || bytesDoc; if (!b) return null;
  if (docListo && docListo.bytes === b) return docListo.d;
  if (leyendoDoc && leyendoDoc.bytes === b) return leyendoDoc.p;
  const L = await cargarPdfLib();
  if (docListo && docListo.bytes === b) return docListo.d;
  if (leyendoDoc && leyendoDoc.bytes === b) return leyendoDoc.p;
  const p = L.PDFDocument.load(b, { updateMetadata: false, ...(pocoAPoco ? { parseSpeed: 400 } : {}) });   // no reescribe Producer/ModDate (si no, «Borrar todos los datos» no duraría)
  if (b !== bytesDoc) return p;   // otros bytes (historial, otra pestaña): no se guardan
  leyendoDoc = { bytes: b, p };
  try {
    const d = await p;
    if (bytesDoc === b && !(docListo && docListo.bytes === b)) docListo = { bytes: b, d };
    return d;
  } finally { if (leyendoDoc && leyendoDoc.p === p) leyendoDoc = null; }
}
/** Adelanta la lectura con pdf-lib del documento abierto (al elegir Anotar): el primer trazo ya no espera a leer el PDF entero. */
function precargarDoc() { if (esPdf && bytesDoc) setTimeout(() => { docDe(bytesDoc, true).catch(() => {}); }, 50); }
async function editarDoc(fn, opc) {
  if (ocupadoOrg || !bytesDoc) return false;   // sin documento (cerrado mientras se respondía un diálogo): nada que cambiar
  const suave = !!(opc && opc.suave);
  if (suave) ocupadoOrg = true; else ocupado(true);
  let d = null, guardado = false;
  // d a medio cambiar (fn dijo que no o falló antes de guardar) no puede quedar como «ya leído» para el próximo cambio
  const tirar = () => { if (d && !guardado && docListo && docListo.d === d) docListo = null; };
  try {
    const L = await cargarPdfLib();
    // el documento ya leído del cambio anterior se aprovecha si nada ha tocado bytesDoc desde entonces (ahorra leer el PDF entero)
    d = await docDe(bytesDoc);
    docListo = null;   // se va a cambiar: ya no corresponde a bytesDoc (se vuelve a poner al acabar)
    empezarCambios(d, bytesDoc);
    const nueva = await fn(d, L);
    if (nueva === false) { tirar(); return false; }   // no había nada que hacer (d puede estar a medias: no se guarda para la próxima)
    // cambio suave: se añade al final solo lo que cambió (ver guardarIncremental); si no se puede, entero como siempre
    let salida = null;
    // opc.entero: censurar, limpiar o borrar datos: se repinta igual de suave, pero se guarda ENTERO, sin la versión de antes dentro
    if (suave && !opc.entero) { try { salida = await guardarIncremental(d, L, bytesDoc); } catch (e) { salida = null; } }
    const incremental = !!salida;
    if (!salida) salida = await d.save();
    // si se ha dejado algo fuera del archivo, d ya no es igual a sus bytes (un cambio siguiente podría usar una fuente que no está): se relee
    docListo = conSobras.has(d) && !incremental ? null : { bytes: salida, d }; guardado = true;
    const cuadricula = $("org-grid"), scroll = cuadricula ? cuadricula.scrollTop : 0;
    apuntarCambio(suave ? { paginas: opc.paginas } : null);
    if (incremental && salida.buffer !== bytesDoc.buffer) rebasarHistorial(bytesDoc, salida);   // en el mismo búfer ya lo comparten
    bytesDoc = salida; sucio = true; refrescarSucio();
    if (nueva) selOrg = new Set(nueva);
    if (window.olvidarCensura) window.olvidarCensura();
    if (suave && await Visor.recargar(salida.slice(), { paginas: opc.paginas, diferir: !!opc.diferir })) { textoCabecera(); return true; }
    // hay que volver a abrirlo (cambian páginas o tamaños): sin parpadeo y quedándose donde está la vista AHORA (no donde estaba al
    // empezar a guardar: entretanto se ha podido seguir bajando), con el mismo zoom
    await reabrirQuieto(salida, Visor.posicion());
    textoCabecera();
    if (grupoAbierto === "organizar") { abrirGrupo("organizar"); const g = $("org-grid"); if (g) g.scrollTop = scroll; }
    return true;
  } catch (e) { tirar(); Visor.descongelar(true); aviso(t("orgError")); return false; }
  finally { if (suave) ocupadoOrg = false; else ocupado(false); }
}
/** Vuelve a abrir el documento tras un cambio de páginas sin que parpadee: una foto de lo que se ve tapa el visor hasta que lo
 *  nuevo está pintado, y se mantienen el zoom y el sitio (si ahora hay menos páginas, se queda en la última). */
async function reabrirQuieto(bytes, sitio) {
  Visor.congelar();
  try {
    await Visor.abrir(bytes.slice(), { tamAbrir: AJ.tamAbrir });
    Visor.limpiarBusqueda(); cerrarBusqueda();
    const n = Visor.total();
    if (sitio && n) Visor.irAPosicion({ ...sitio, n, p: Math.min(sitio.p, n - 1), fy: sitio.p < n ? sitio.fy : 0 });
  } finally { Visor.descongelar(); }
}

function hayMarcadas() { if (selOrg.size) return true; aviso(t("orgNadaSel")); return false; }

function girarMarcadas(grados) {
  if (!hayMarcadas()) return;
  const sel = marcadas();
  return editarDoc((d, L) => {   // se devuelve la promesa: teclado.js espera a que la cuadrícula esté rehecha para volver a poner el foco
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
  return editarDoc(d => { sel.slice().reverse().forEach(i => d.removePage(i)); return []; });
}

/** Sube (-1) o baja (+1) las páginas marcadas «pasos» puestos (con Ctrl+↑/↓ una fila entera de la cuadrícula), conservando
 *  su orden entre sí. Cerca del borde se mueven lo que quepa. Devuelve una promesa con los puestos movidos (0 si ninguno). */
function moverMarcadas(dir, pasos = 1) {
  if (!hayMarcadas()) return Promise.resolve(0);
  let sel = marcadas();
  const n = Visor.total(), cabe = dir < 0 ? sel[0] : n - 1 - sel[sel.length - 1], veces = Math.min(pasos, cabe);
  if (veces <= 0) return Promise.resolve(0);   // ya están en el borde
  return Promise.resolve(editarDoc(d => {
    for (let v = 0; v < veces; v++) {
      (dir < 0 ? sel : sel.slice().reverse()).forEach(i => { const p = d.getPage(i); d.removePage(i); d.insertPage(i + dir, p); });
      sel = sel.map(i => i + dir);
    }
    return sel;
  })).then(r => r === false ? 0 : dir * veces);   // false: ocupado con otro cambio, no se movió nada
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

/** Blanco de alrededor de una página pintada: { arriba, abajo, izq, der } en fracciones del alto/ancho visibles, o null si está en blanco.
 *  Un punto oscuro solo cuenta si está en medio de 3 seguidos (en horizontal o en vertical): así no frena una mota suelta
 *  de un escaneo, pero sí cuenta un trazo fino (un número de página, una raya de 1 punto). */
function blancoDePagina(cv) {
  const w = cv.width, h = cv.height, px = cv.getContext("2d").getImageData(0, 0, w, h).data;
  const tinta = new Uint8Array(w * h);
  for (let i = 0, k = 0; i < tinta.length; i++, k += 4) if (0.299 * px[k] + 0.587 * px[k + 1] + 0.114 * px[k + 2] < 230) tinta[i] = 1;
  let y0 = h, y1 = -1, x0 = w, x1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!tinta[y * w + x]) continue;
    const i = y * w + x;
    const enRaya = (x > 0 && x < w - 1 && tinta[i - 1] && tinta[i + 1]) || (y > 0 && y < h - 1 && tinta[i - w] && tinta[i + w]);
    if (!enRaya) continue;
    if (y < y0) y0 = y; if (y > y1) y1 = y; if (x < x0) x0 = x; if (x > x1) x1 = x;
  }
  if (y1 < 0) return null;
  // dos puntos de más por cada lado (a 72 ppp, 1 punto = 1 pt ≈ 0,35 mm): el extremo de cada raya y el borde suave de una letra
  return { arriba: Math.max(0, y0 - 2) / h, abajo: Math.max(0, h - y1 - 3) / h, izq: Math.max(0, x0 - 2) / w, der: Math.max(0, w - x1 - 3) / w };
}

/** Recortar solo: mira dónde hay contenido en las marcadas (o en todas) y quita el mismo blanco en todas, dejando «margen» mm.
 *  Se usa el blanco más pequeño de cada lado entre todas las páginas, para que ninguna pierda nada y no cambie el sitio del texto. */
async function recortarSolo() {
  if (ocupadoCv || ocupadoOrg || !Visor.abierto() || !esPdf) return;
  const deja = Math.max(0, parseFloat(String($("org-auto-mm").value).replace(",", ".")) || 0) * 72 / 25.4;
  const sel = marcadasOTodas();
  const min = { arriba: Infinity, abajo: Infinity, izq: Infinity, der: Infinity };   // en puntos, tal como se ve
  let d = null, conTinta = 0;
  ocupadoCv = true; ocupado(true);
  try {
    d = await abrirParaConvertir();
    for (let k = 0; k < sel.length; k++) {
      progreso(t("cvPagX", k + 1, sel.length));
      const { cv, w, h } = await pintarPagina(d, sel[k], 72, false);
      const b = blancoDePagina(cv);
      soltar(cv);
      if (!b) continue;
      conTinta++;
      min.arriba = Math.min(min.arriba, b.arriba * h); min.abajo = Math.min(min.abajo, b.abajo * h);
      min.izq = Math.min(min.izq, b.izq * w); min.der = Math.min(min.der, b.der * w);
    }
  } catch (e) { aviso(t("cvError")); return; }
  finally { ocupadoCv = false; ocupado(false); if (d) d.destroy(); }
  if (!conTinta) { aviso(t("orgAutoVacias")); return; }
  const q = {}; for (const l in min) q[l] = Math.max(0, min[l] - deja);
  if (q.arriba < 1 && q.abajo < 1 && q.izq < 1 && q.der < 1) { aviso(t("orgAutoNada")); return; }
  const hecho = await editarDoc(dd => {
    let alguna = false;
    for (const i of sel) {
      const p = dd.getPage(i), caja = p.getCropBox(), rot = angPag(p);
      const dw = rot % 180 ? caja.height : caja.width, dh = rot % 180 ? caja.width : caja.height;
      if (q.izq + q.der >= dw - 10 || q.arriba + q.abajo >= dh - 10) continue;   // página en blanco más pequeña: se deja como está
      const r = cajaVista(caja, rot, q.izq / dw, q.arriba / dh, 1 - q.der / dw, 1 - q.abajo / dh);
      p.setCropBox(r.x, r.y, r.w, r.h); alguna = true;
    }
    return alguna ? undefined : false;
  });
  if (hecho) {
    const f = new Intl.NumberFormat(LOCALE(), { maximumFractionDigits: 1 }), mm = x => f.format(x * 25.4 / 72);
    aviso(t("orgAutoHecho", mm(q.arriba), mm(q.abajo), mm(q.izq), mm(q.der)));
  }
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

// ---------------------------------------------------------------- partir por tamaño (trozos de menos de X MB, p. ej. para el correo)
/** Va llenando cada trozo con páginas seguidas mientras el PDF resultante quepa en «mb» megas (1 MB = 1 000 000 bytes, a la baja
 *  para ir sobrados). Los recursos compartidos (letras, imágenes repetidas) van en cada trozo, así que el peso se mide guardando
 *  de verdad: se parte de la media de bytes por página y se ajusta subiendo o bajando y luego a medias, pocas pruebas por trozo.
 *  Una página que sola ya no cabe va sola en su trozo y se avisa. Antes de guardar se enseña la lista de trozos. */
async function partirPorTamano(mb) {
  if (ocupadoOrg || !Visor.abierto() || !esPdf || !bytesDoc) return;
  const lim = Math.floor(mb * 1e6), n = Visor.total();
  let trozos = [];
  ocupado(true);
  try {
    const L = await cargarPdfLib();
    const origen = await L.PDFDocument.load(bytesDoc, { ignoreEncryption: true, updateMetadata: false });
    const medir = async (a, b) => {   // páginas a..b (incluidas) → bytes del PDF
      const nuevo = await L.PDFDocument.create({ updateMetadata: false });
      const idx = []; for (let i = a; i <= b; i++) idx.push(i);
      (await nuevo.copyPages(origen, idx)).forEach(p => nuevo.addPage(p));
      return await nuevo.save();
    };
    const todo = await medir(0, n - 1);
    if (todo.length <= lim) { ocupado(false); aviso(t("tmCabe", formatoTam(todo.length), mb)); return; }
    let media = todo.length / n;
    for (let s = 0; s < n;) {
      progreso(t("cvPagX", s + 1, n));
      const cache = new Map();
      const cabe = async k => {   // ¿caben k páginas desde s?
        if (!cache.has(k)) cache.set(k, await medir(s, s + k - 1));
        return cache.get(k).length <= lim;
      };
      const resto = n - s;
      let k;
      if (!(await cabe(1))) k = 1;   // la página sola ya pasa del límite
      else {
        let bien = 1, mal = resto + 1;   // bien: cabe seguro; mal: no cabe seguro (resto + 1 = «más que todas»)
        let g = Math.max(1, Math.min(resto, Math.floor(lim / media * 0.95)));
        if (g > 1) { if (await cabe(g)) bien = g; else mal = g; }
        // galope desde lo que se sabe hasta encerrar el corte y luego a medias
        let paso = Math.max(1, Math.ceil(bien * 0.15));
        while (mal === resto + 1 && bien < resto) {
          const p = Math.min(resto, bien + paso);
          if (await cabe(p)) bien = p; else mal = p;
          paso *= 2;
        }
        paso = Math.max(1, Math.ceil(mal * 0.15));
        while (bien === 1 && mal > 2) {
          const p = Math.max(1, mal - paso);
          if (p === 1) break;
          if (await cabe(p)) bien = p; else mal = p;
          paso *= 2;
        }
        while (mal - bien > 1) {
          const p = (bien + mal) >> 1;
          if (await cabe(p)) bien = p; else mal = p;
        }
        k = bien;
      }
      const bytes = cache.get(k);
      trozos.push({ ini: s, fin: s + k - 1, bytes, grande: bytes.length > lim });
      if (k > 0) media = bytes.length / k;
      s += k;
    }
  } catch (e) { ocupado(false); aviso(t("orgError")); return; }
  ocupado(false);
  mostrarTrozos(trozos, mb);
}

function mostrarTrozos(trozos, mb) {
  const paginas = tr => tr.ini === tr.fin ? t("tmPag1", tr.ini + 1) : t("tmPags", tr.ini + 1, tr.fin + 1);
  const grandes = trozos.filter(tr => tr.grande);
  abrirCaja(t("tmTitulo", mb), (c, cerrar) => {
    c.insertAdjacentHTML("beforeend",
      `<p class="nota">${eh(t("tmResumen", trozos.length))}</p>` +
      `<ol class="tm-lista">${trozos.map((tr, i) =>
        `<li${tr.grande ? ' class="tm-grande"' : ""}><b>${eh(t("tmTrozo", i + 1))}</b> · ${eh(paginas(tr))} · ${eh(formatoTam(tr.bytes.length))}${tr.grande ? " ⚠" : ""}</li>`).join("")}</ol>` +
      (grandes.length ? `<p class="nota tm-aviso">${eh(t("tmGrande", grandes.map(tr => tr.ini + 1).join(", "), mb))}</p>` : "") +
      `<div class="org-fila"><button id="tm-guardar" class="primario">${eh(t("tmGuardar", trozos.length))}</button></div>`);
    $("tm-guardar").onclick = () => { cerrar(); guardarTrozos(trozos); };
  });
}

/** Pregunta dónde guardar cada trozo, de uno en uno (como dividir). Si se cancela uno, se paran los demás. */
async function guardarTrozos(trozos) {
  let hechos = 0;
  try {
    for (const tr of trozos) {
      const idx = []; for (let i = tr.ini; i <= tr.fin; i++) idx.push(i);
      const ref = await Plataforma.guardarComo(nombreBase() + "_" + etiquetaPartes(idx) + ".pdf", tr.bytes);
      if (!ref && Plataforma.nombre !== "web") break;   // cancelado
      hechos++;
    }
    if (hechos) aviso(t("orgDividido", hechos));
  } catch (e) { aviso(t("orgError")); }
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
/** Recuadros de Censurar dibujados pero sin aplicar: guardar o salir así dejaría lo tapado en el PDF, legible.
 *  Se ofrece aplicarlos. true = se puede seguir (aplicados, o se ha elegido seguir sin censurar). */
async function revisarCensura() {
  const n = window.censurasPendientes ? window.censurasPendientes() : 0;
  if (!n) return true;
  const r = await dialogo({ titulo: t("cenPendTitulo"), texto: t("cenPendTexto", n),
    botones: [{ texto: t("cancelar"), valor: null }, { texto: t("cenPendSeguir"), valor: "sin", clase: "peligro" }, { texto: t("cenAplicar"), valor: "aplicar", clase: "primario" }] });
  if (r.boton === "aplicar") return await window.aplicarCensuraYa();
  return r.boton === "sin";
}

// 13-dic (D): el original no se pierde nunca. «Guardar» no escribe encima del archivo que se abrió: guarda una copia
// «nombre_editado.pdf» a su lado (en el móvil, donde se elija) y se sigue trabajando en ella; desde ahí ya se guarda en la copia.
const copiasPropias = new Set();   // refs guardadas por la app en esta sesión: en ellas sí se puede escribir encima
const SUF_EDITADO = new RegExp("_(?:" + Object.values(TEXTOS).map(x => x.sufEditado).filter(Boolean).join("|") + ")(?: \\d+)?$", "i");
const partirNombre = nombre => { const m = /^(.*?)(\.[A-Za-z0-9]{1,5})?$/s.exec(nombre || "documento.pdf"); return [m[1], m[2] || ""]; };
const esCopiaEditada = (ref, nombre) => (ref != null && copiasPropias.has(ref)) || SUF_EDITADO.test(partirNombre(nombre)[0]);
/** Guarda los cambios de un documento sin tocar su original. Devuelve {ref, nombre, aparte} (aparte: se ha creado un archivo
 *  nuevo) o null si se cancela. */
async function guardarSinPisar(ref, nombre, bytes, tipo) {
  if (ref != null && esCopiaEditada(ref, nombre)) { await Plataforma.guardarArchivo(ref, bytes); return { ref, nombre, aparte: false }; }
  const [base, ext] = partirNombre(nombre);
  const limpio = base.replace(SUF_EDITADO, ""), nombreN = n => limpio + "_" + t("sufEditado") + (n > 1 ? " " + n : "") + ext;
  const nueva = (await Plataforma.guardarAlLado(ref, nombreN, bytes)) || (await Plataforma.guardarComo(nombreN(1), bytes, tipo));
  if (!nueva) return Plataforma.nombre === "web" ? { ref, nombre, aparte: false } : null;   // navegador: se ha descargado aparte
  copiasPropias.add(nueva);
  return { ref: nueva, nombre: Plataforma.nombreGuardado(nueva), aparte: true };
}

/** yaRevisado: confirmarSalir ya ha preguntado por la censura sin aplicar. */
async function guardarCambios(yaRevisado) {
  if (bloqueaSoloLectura()) return false;
  if (window.vaciarAnotar) await window.vaciarAnotar();   // dibujo a mano pendiente de Anotar
  if (yaRevisado !== true && !(await revisarCensura())) return false;
  if (!doc || !bytesDoc) return false;
  // la versión que se escribe: si mientras se guarda se sigue anotando (los trazos no bloquean), lo nuevo queda «sin guardar»
  const guardando = bytesDoc, d0 = doc;
  let aparte = null;   // nombre de la copia, si se acaba de crear
  // (si entretanto se ha cambiado de pestaña, el historial de ahora es de otro documento: ese no se toca)
  const yaGuardado = () => { if (doc === d0) { hist.guardado = guardando; sucio = bytesDoc !== guardando; refrescarSucio(); } aviso(aparte ? t("guardadoAparte", aparte) : t("guardado")); };
  // PDF que llegó de otra app (Brave…) y vive en una copia propia: se pregunta dónde guardarlo de verdad
  // (también un TIFF/HEIC convertido, doc.nuevo: el original no se toca)
  if (Plataforma.esCopia(doc.ref) || doc.nuevo) {
    try {
      const bates = esPdf && window.nombreBates ? nombreBates() : null;
      const ref = await Plataforma.guardarComo(bates ? bates + ".pdf" : doc.nombre, await bytesParaGuardar(guardando), Imagenes.tipoGuardado());   // bytesParaGuardar: vuelve a poner la contraseña
      if (!ref) return false;
      await pasarDocA(ref);
      yaGuardado(); return true;
    } catch (e) { aviso(t("errGuardar")); return false; }
  }
  try {
    const r = await guardarSinPisar(d0.ref, d0.nombre, await bytesParaGuardar(guardando), Imagenes.tipoGuardado());
    if (!r) return false;
    if (r.aparte) { aparte = r.nombre; await pasarDocA(r.ref, d0, true); }
    yaGuardado(); return true;
  } catch (e) { aviso(t("errGuardar")); return false; }
}

async function guardarCopiaCambios() {
  if (bloqueaSoloLectura()) return;
  if (window.vaciarAnotar) await window.vaciarAnotar();
  if (!(await revisarCensura())) return;
  if (!doc || !bytesDoc) return;
  const guardando = bytesDoc;   // como en guardarCambios: lo anotado mientras se guarda sigue «sin guardar»
  try {
    const deFuera = Plataforma.esCopia(doc.ref) || doc.nuevo;   // de otra app o convertido: el guardado pasa a ser el documento
    const tipo = Imagenes.tipoGuardado();
    const bates = esPdf && window.nombreBates ? nombreBates() : null;   // paginas.js: «ABC000001-ABC000045» si se ha puesto una Bates
    const ref = await Plataforma.guardarComo(bates ? bates + ".pdf" : deFuera ? doc.nombre : nombreBase() + "_copia." + tipo, await bytesParaGuardar(guardando), tipo);
    if (ref && deFuera) { await pasarDocA(ref); hist.guardado = guardando; sucio = bytesDoc !== guardando; refrescarSucio(); }
    if (ref || Plataforma.nombre === "web") aviso(t("guardado"));
  } catch (e) { aviso(t("errGuardar")); }
}

/** El documento abierto (una copia propia de un archivo de otra app) pasa a ser el archivo recién guardado:
 *  Recientes apunta a él y la copia se borra. conservar: el de antes es el original de la persona y sigue en Recientes. */
async function pasarDocA(ref, d = doc, conservar = false) {
  const vieja = d.ref, nombre = Plataforma.nombreGuardado(ref), idViejo = posId(d);
  copiasPropias.add(ref);
  const p = pests.find(x => posId(x) === idViejo);   // su pestaña también (si no, al volver a ella se leería el de antes)
  if (p) { p.ref = ref; p.nombre = nombre; p.nuevo = false; }
  const r = (await Plataforma.recientes()).find(x => x.ref === vieja);
  d.ref = ref; d.nombre = nombre; d.nuevo = false;
  await Plataforma.anotarReciente(ref, { nombre, paginas: r ? r.paginas : Visor.total(), tipo: r ? r.tipo : (esPdf ? "pdf" : "imagen") });
  if (vieja !== ref && !conservar) await Plataforma.quitarReciente(vieja, nombre);
  if (hayPestanas()) { pintarPestanas(); guardarPestanasDisco(); }
  textoCabecera();
}

/** true si se puede dejar el documento (sin cambios, guardados o descartados). */
async function confirmarSalir() {
  if (window.vaciarAnotar) await window.vaciarAnotar();
  if (!(await revisarCensura())) return false;
  if (!sucio) return true;
  const r = await dialogo({ titulo: t("salirTitulo"), texto: t("salirTexto"),
    botones: [{ texto: t("cancelar"), valor: null }, { texto: t("descartar"), valor: "descartar", clase: "peligro" }, { texto: t("guardar"), valor: "guardar", clase: "primario" }] });
  if (r.boton === "descartar") { sucio = false; refrescarSucio(); return true; }
  if (r.boton === "guardar") return await guardarCambios(true);
  return false;
}
