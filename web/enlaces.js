// Nata PDF: herramienta «Enlace» del grupo Anotar. Crea anotaciones /Link de verdad (a una web, a un correo o a otra página del PDF):
//  · arrastrando un recuadro sobre la página (anotar.js llama a enlaceNuevo al soltar),
//  · o con texto seleccionado ANTES de elegir la herramienta (se enlaza justo ese texto, con /QuadPoints por línea),
//  · o de una vez con «Buscar direcciones»: las webs y correos escritos en el texto que aún no tienen enlace.
// Con la herramienta puesta se ven TODOS los enlaces del PDF (también los que no hizo Nata PDF): tocar uno lo edita (cambiar destino
// o borrar) y arrastrarlo lo mueve. Opcionalmente el enlace se ve con un recuadro o subrayado azul (apariencia /AP propia).
// Todo cambio va por editarDoc() (organizar.js): deshacer/rehacer común, «sin guardar» y pestañas.
// Se carga después de anotar.js y censurar.js (usa de este último TextoPaginas para recorrer el texto de las páginas).
(() => {
"use strict";

const ESTILOS = ["invisible", "recuadro", "subrayado"];
const AZUL = [0.1, 0.36, 0.85];
const CLAVE_ESTILO = "nata.enlaces.estilo";
let estilo = (() => { try { const v = localStorage.getItem(CLAVE_ESTILO); return ESTILOS.includes(v) ? v : "invisible"; } catch (e) { return "invisible"; } })();
let enlaces = [], leidoDe = null, leyendo = null;   // enlaces del PDF actual (se releen cuando cambia bytesDoc)
let ultSel = null, tSel = 0;                       // última selección de texto en las páginas (el toque en un botón del móvil puede quitarla)
let ocupadoEn = false;
const num = x => +(+x).toFixed(3), f2 = x => (+x).toFixed(2);
const herrActual = () => (window.herrAnotarActual ? window.herrAnotarActual() : null);
const refrescar = () => { if (window.refrescarAnotar) window.refrescarAnotar(); };

// ---------------------------------------------------------------- leer los enlaces del PDF
/** Destino de un /Link (su /A o su /Dest) → {tipo:"web"|"correo"|"pagina"|"otro", url?, destPag?}. */
function destinoDe(d, L, dic, refsPag) {
  const nom = n => L.PDFName.of(n);
  let dest = dic.lookup(nom("Dest"));
  const acc = dic.lookupMaybe(nom("A"), L.PDFDict);
  if (acc) {
    const s = acc.lookupMaybe(nom("S"), L.PDFName), sn = s ? s.decodeText() : "";
    if (sn === "URI") {
      const u = acc.lookupMaybe(nom("URI"), L.PDFString, L.PDFHexString), url = u ? u.decodeText() : "";
      return /^mailto:/i.test(url) ? { tipo: "correo", url } : { tipo: "web", url };
    }
    if (sn === "GoTo") dest = acc.lookup(nom("D"));
    else return { tipo: "otro" };
  }
  if (dest instanceof L.PDFName || dest instanceof L.PDFString || dest instanceof L.PDFHexString) dest = destinoConNombre(d, L, dest);
  if (dest instanceof L.PDFDict) dest = dest.lookup(nom("D"));
  if (dest instanceof L.PDFArray && dest.size()) {
    const p = dest.get(0);
    if (p instanceof L.PDFRef) { const i = refsPag.indexOf(String(p)); if (i >= 0) return { tipo: "pagina", destPag: i }; }
    if (p instanceof L.PDFNumber) return { tipo: "pagina", destPag: p.asNumber() };
  }
  return { tipo: "otro" };
}
/** Destinos con nombre: /Dests del catálogo (PDF 1.1) o el árbol /Names /Dests. */
function destinoConNombre(d, L, n) {
  const nombre = n instanceof L.PDFName ? n.decodeText() : n.decodeText(), cat = d.catalog;
  const viejo = cat.lookupMaybe(L.PDFName.of("Dests"), L.PDFDict);
  if (viejo) { const v = viejo.lookup(L.PDFName.of(nombre)); if (v) return v; }
  const names = cat.lookupMaybe(L.PDFName.of("Names"), L.PDFDict), raiz = names && names.lookupMaybe(L.PDFName.of("Dests"), L.PDFDict);
  let vueltas = 0;
  const buscar = nodo => {
    if (!nodo || ++vueltas > 2000) return null;
    const ns = nodo.lookupMaybe(L.PDFName.of("Names"), L.PDFArray);
    if (ns) for (let k = 0; k + 1 < ns.size(); k += 2) {
      const c = ns.lookup(k); if (c && c.decodeText && c.decodeText() === nombre) return ns.lookup(k + 1);
    }
    const hijos = nodo.lookupMaybe(L.PDFName.of("Kids"), L.PDFArray);
    if (hijos) for (let k = 0; k < hijos.size(); k++) { const r = buscar(hijos.lookupMaybe(k, L.PDFDict)); if (r) return r; }
    return null;
  };
  return buscar(raiz);
}

async function leerEnlaces() {
  const bytes = bytesDoc;
  if (leidoDe === bytes) return enlaces;
  if (leyendo && leyendo.bytes === bytes) return leyendo.p;
  const p = (async () => {
    const out = [];
    try {
      const L = await cargarPdfLib(), d = await L.PDFDocument.load(bytes, { updateMetadata: false });
      const paginas = d.getPages(), refsPag = paginas.map(pg => String(pg.ref));
      paginas.forEach((pagina, pag) => {
        const arr = pagina.node.lookupMaybe(L.PDFName.of("Annots"), L.PDFArray); if (!arr) return;
        for (let k = 0; k < arr.size(); k++) {
          try {
            const ref = arr.get(k); if (!(ref instanceof L.PDFRef)) continue;
            const dic = arr.lookupMaybe(k, L.PDFDict); if (!dic) continue;
            const st = dic.lookupMaybe(L.PDFName.of("Subtype"), L.PDFName); if (!st || st.decodeText() !== "Link") continue;
            const r = dic.lookupMaybe(L.PDFName.of("Rect"), L.PDFArray); if (!r || r.size() < 4) continue;
            const n = [0, 1, 2, 3].map(i => r.lookup(i, L.PDFNumber).asNumber());
            const v = rectAVistaCF(pagina, { x: Math.min(n[0], n[2]), y: Math.min(n[1], n[3]), width: Math.abs(n[2] - n[0]), height: Math.abs(n[3] - n[1]) });   // formularios.js
            if (!(v.fw > 0 && v.fh > 0)) continue;
            out.push({ ref: ref.objectNumber + " " + ref.generationNumber, pag, x: v.fx, y: v.fy, w: v.fw, h: v.fh, ...destinoDe(d, L, dic, refsPag) });
          } catch (er) { /* enlace raro: se ignora */ }
        }
      });
    } catch (e) { /* sin enlaces */ }
    if (bytes === bytesDoc) { enlaces = out; leidoDe = bytes; }
    return out;
  })();
  leyendo = { bytes, p };
  try { return await p; } finally { if (leyendo && leyendo.p === p) leyendo = null; }
}

// ---------------------------------------------------------------- pintar los enlaces (solo con la herramienta puesta)
window.enlacesPintar = () => {
  const lz = $("lienzo"); if (!lz) return;
  lz.querySelectorAll(".enl-capa").forEach(e => e.remove());
  if (herrActual() !== "enlace" || !esPdf || !Visor.abierto()) return;
  if (leidoDe !== bytesDoc) { leerEnlaces().then(() => { if (herrActual() === "enlace") window.enlacesPintar(); }); return; }
  const porPag = new Map();
  enlaces.forEach(l => { if (!porPag.has(l.pag)) porPag.set(l.pag, []); porPag.get(l.pag).push(l); });
  porPag.forEach((lista, pag) => {
    const g = Visor.geomPagina(pag); if (!g) return;
    const cp = document.createElement("div");
    cp.className = "enl-capa"; cp.dataset.pag = pag;
    Object.assign(cp.style, { left: g.el.offsetLeft + "px", top: g.el.offsetTop + "px", width: g.el.offsetWidth + "px", height: g.el.offsetHeight + "px" });
    lista.forEach(l => {
      const el = document.createElement("div");
      el.className = "enl-caja";
      Object.assign(el.style, { left: l.x * 100 + "%", top: l.y * 100 + "%", width: l.w * 100 + "%", height: l.h * 100 + "%" });
      el.title = descripcion(l);
      el.onpointerdown = e => tocarEnlace(e, l, el);
      cp.appendChild(el);
    });
    lz.appendChild(cp);
  });
};
const descripcion = l => l.tipo === "pagina" ? t("enlAPagina", l.destPag + 1) : l.tipo === "correo" ? l.url.replace(/^mailto:/i, "") : l.tipo === "web" ? l.url : t("enlOtro");

/** Un toque (sin moverse) edita el enlace; un arrastre lo mueve. */
function tocarEnlace(e, l, el) {
  if (ocupadoEn || (e.pointerType === "mouse" && e.button !== 0)) return;
  e.preventDefault(); e.stopPropagation();
  try { el.setPointerCapture(e.pointerId); } catch (er) { /* sin captura */ }
  const g = Visor.geomPagina(l.pag); if (!g) return;
  const W = g.el.offsetWidth, H = g.el.offsetHeight, x0 = e.clientX, y0 = e.clientY;
  let dx = 0, dy = 0, movido = false;
  el.onpointermove = m => {
    if (Math.abs(m.clientX - x0) + Math.abs(m.clientY - y0) > 6) movido = true;
    if (!movido) return;
    dx = Math.min(Math.max((m.clientX - x0) / W, -l.x), 1 - l.x - l.w); dy = Math.min(Math.max((m.clientY - y0) / H, -l.y), 1 - l.y - l.h);
    el.style.transform = `translate(${dx * W}px, ${dy * H}px)`;
  };
  el.onpointerup = el.onpointercancel = ev => {
    el.onpointermove = el.onpointerup = el.onpointercancel = null;
    if (ev.type === "pointercancel") { el.style.transform = ""; return; }
    if (!movido) { editarEnlace(l); return; }
    moverEnlace(l, dx, dy).then(ok => { if (!ok) el.style.transform = ""; });
  };
}

// ---------------------------------------------------------------- opciones (barrita del PC y panel del móvil)
window.enlacesOpciones = () =>
  `<div class="enl-opc"><div class="cen-est" role="group" aria-label="${eh(t("enlEstilo"))}">` +
  ESTILOS.map(e => `<button type="button" data-enl="estilo" data-v="${e}" class="${e === estilo ? "este" : ""}">${eh(t("enlE_" + e))}</button>`).join("") + `</div>` +
  `<button type="button" data-enl="buscar">${eh(t("enlBuscar"))}</button></div>`;
window.enlacesEnlazar = cont => {
  cont.querySelectorAll("[data-enl]").forEach(b => b.onclick = () => {
    if (b.dataset.enl === "estilo") {
      estilo = b.dataset.v;
      try { localStorage.setItem(CLAVE_ESTILO, estilo); } catch (e) { /* sin almacenamiento */ }
      refrescar();
    } else if (b.dataset.enl === "buscar") buscarDirecciones();
  });
};

// ---------------------------------------------------------------- pedir el destino
/** Ventana con Web / Correo / Página y el dato. prev = enlace que se edita (sale «Borrar»). Devuelve {tipo, url?, destPag?}, {borrar:true} o null. */
function pedirDestino(prev, sugerido) {
  const n = Visor.documento() ? Visor.documento().numPages : 1;
  let tipo = prev && ["web", "correo", "pagina"].includes(prev.tipo) ? prev.tipo : "web";
  const valores = { web: "", correo: "", pagina: "1" };
  if (prev && prev.tipo === "web") valores.web = prev.url;
  if (prev && prev.tipo === "correo") valores.correo = prev.url.replace(/^mailto:/i, "").replace(/\?.*$/, "");
  if (prev && prev.tipo === "pagina") valores.pagina = String(prev.destPag + 1);
  if (!prev && sugerido) {   // el texto seleccionado ya es una dirección: se propone
    const s = sugerido.trim();
    if (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(s)) { tipo = "correo"; valores.correo = s; }
    else if (/^(https?:\/\/|www\.)\S+$/i.test(s)) valores.web = s;
  }
  return new Promise(res => {
    const caja = $("caja-dialogo");
    caja.innerHTML = `<h2>${eh(t(prev ? "enlEditar" : "enlNuevo"))}</h2>` +
      `<div class="cen-est enl-tipos" role="group">` + ["web", "correo", "pagina"].map(k => `<button type="button" data-tipo="${k}">${eh(t("enlT_" + k))}</button>`).join("") + `</div>` +
      `<input class="texto" id="enl-valor"><p class="nota error" id="enl-error" hidden></p>` +
      (prev && prev.tipo === "otro" ? `<p class="nota">${eh(t("enlOtroAviso"))}</p>` : "") +
      `<div class="botones">${prev ? `<button data-b="borrar" class="peligro">${eh(t("enlBorrar"))}</button>` : ""}` +
      `<button data-b="no">${eh(t("cancelar"))}</button><button data-b="ok" class="primario">${eh(t("aceptar"))}</button></div>`;
    const campo = $("enl-valor"), err = $("enl-error");
    const ponerTipo = k => {
      if (tipo !== k) valores[tipo] = campo.value;
      tipo = k;
      caja.querySelectorAll("[data-tipo]").forEach(b => b.classList.toggle("este", b.dataset.tipo === k));
      campo.type = k === "pagina" ? "number" : k === "correo" ? "email" : "url";
      if (k === "pagina") { campo.min = 1; campo.max = n; } else { campo.removeAttribute("min"); campo.removeAttribute("max"); }
      campo.placeholder = t("enlPH_" + k, n);
      campo.value = valores[k]; err.hidden = true; campo.focus(); campo.select();
    };
    const cerrar = r => { $("dialogo").hidden = true; cierraDialogo = null; res(r); };
    const aceptar = () => {
      const v = campo.value.trim();
      let r = null;
      if (tipo === "web") {
        const u = /^https?:\/\//i.test(v) ? v : "https://" + v;
        if (/^https?:\/\/[^\s/?#]+\.[^\s/?#]+\S*$/i.test(u) && !/\s/.test(v)) r = { tipo, url: u };
      } else if (tipo === "correo") {
        const c = v.replace(/^mailto:/i, "");
        if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c)) r = { tipo, url: "mailto:" + c };
      } else if (/^\d+$/.test(v) && +v >= 1 && +v <= n) r = { tipo, destPag: +v - 1 };
      if (!r) { err.textContent = t("enlMal_" + tipo, n); err.hidden = false; campo.focus(); return; }
      cerrar(r);
    };
    caja.querySelectorAll("[data-tipo]").forEach(b => b.onclick = () => ponerTipo(b.dataset.tipo));
    caja.querySelectorAll("[data-b]").forEach(b => b.onclick = () => {
      if (b.dataset.b === "ok") aceptar(); else cerrar(b.dataset.b === "borrar" ? { borrar: true } : null);
    });
    campo.onkeydown = e => { if (e.key === "Enter") aceptar(); };
    $("dialogo").onclick = e => { if (e.target === $("dialogo")) cerrar(null); };
    cierraDialogo = () => cerrar(null);
    $("dialogo").hidden = false;
    ponerTipo(tipo);
  });
}

// ---------------------------------------------------------------- escribir en el PDF
function anotsDe(pagina, L) {
  let a = pagina.node.lookupMaybe(L.PDFName.of("Annots"), L.PDFArray);
  if (!a) { a = pagina.doc.context.obj([]); pagina.node.set(L.PDFName.of("Annots"), a); }
  return a;
}
/** /A (web o correo) o /Dest (página) en el diccionario del enlace; quita lo que hubiera antes. */
function ponerDestino(d, L, dic, dest) {
  dic.delete(L.PDFName.of("A")); dic.delete(L.PDFName.of("Dest"));
  if (dest.tipo === "pagina") {
    const p = d.getPage(dest.destPag), giro = ((p.getRotation().angle % 360) + 360) % 360, cb = p.getCropBox();
    // a lo alto de la página sin cambiar el zoom; si la página está girada, «página entera» (el alto sería otro eje)
    dic.set(L.PDFName.of("Dest"), giro ? d.context.obj([p.ref, "Fit"]) : d.context.obj([p.ref, "XYZ", null, num(cb.y + cb.height), null]));
  } else {
    // /URI es ASCII: lo que no lo sea va con %XX, y en hexadecimal para que un paréntesis suelto no rompa el PDF
    const url = dest.url.replace(/[^\x21-\x7e]+/g, encodeURIComponent);
    const hex = Array.from(url, c => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
    dic.set(L.PDFName.of("A"), d.context.obj({ Type: "Action", S: "URI", URI: L.PDFHexString.of(hex) }));
  }
}
const nuevoId = () => "nata-enl-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** Crea un enlace en la página pag. cajas = recuadros [x, y, w, h] en fracciones de la página vista (uno por línea si es texto). */
function escribirEnlace(d, L, pag, cajas, dest, conQuads) {
  const pagina = d.getPage(pag), ctx = d.context, { aPdf, vw, vh } = conversorPagina(pagina);   // firmar.js
  const V = (fx, fy) => aPdf(fx * vw, fy * vh);
  const quads = [], pts = [];
  let cont = "";
  cajas.forEach(([x, y, w, h]) => {
    const TL = V(x, y), TR = V(x + w, y), BL = V(x, y + h), BR = V(x + w, y + h);
    quads.push(...TL, ...TR, ...BL, ...BR); pts.push(TL, TR, BL, BR);
    if (estilo === "recuadro") cont += `${f2(TL[0])} ${f2(TL[1])} m ${f2(TR[0])} ${f2(TR[1])} l ${f2(BR[0])} ${f2(BR[1])} l ${f2(BL[0])} ${f2(BL[1])} l h S\n`;
    else if (estilo === "subrayado") cont += `${f2(BL[0])} ${f2(BL[1])} m ${f2(BR[0])} ${f2(BR[1])} l S\n`;
  });
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(num);
  const datos = { Type: "Annot", Subtype: "Link", Rect: rect, F: 4, NM: L.PDFString.of(nuevoId()), P: pagina.ref, Border: [0, 0, 0], H: "I" };
  if (conQuads) datos.QuadPoints = quads.map(num);
  if (cont) {   // la línea se dibuja en la apariencia (así se ve igual en todos los lectores); /Border a 0 para que nadie pinte otra encima
    const ap = ctx.register(ctx.stream(`1 w ${AZUL.map(f2).join(" ")} RG\n` + cont, { Type: "XObject", Subtype: "Form", BBox: rect, Resources: {} }));
    datos.AP = { N: ap }; datos.C = AZUL.map(num);
  }
  const dic = ctx.obj(datos);
  ponerDestino(d, L, dic, dest);
  anotsDe(pagina, L).push(ctx.register(dic));
}

/** Busca el enlace (por su ref) en /Annots de su página. */
function buscar(d, L, l) {
  const arr = d.getPage(l.pag).node.lookupMaybe(L.PDFName.of("Annots"), L.PDFArray); if (!arr) return null;
  for (let k = 0; k < arr.size(); k++) {
    const ref = arr.get(k);
    if (ref instanceof L.PDFRef && ref.objectNumber + " " + ref.generationNumber === l.ref) { const dic = arr.lookupMaybe(k, L.PDFDict); if (dic) return { arr, k, dic, ref }; }
  }
  return null;
}

/** editarDoc conservando el zoom y el sitio (editarDoc salta al principio de la página). */
async function cambiar(fn) {
  if (ocupadoEn) return false;
  ocupadoEn = true;
  const area = $("area"), st = area.scrollTop, sl = area.scrollLeft, pct = Visor.zoomPct();
  try {
    const ok = await editarDoc(fn);
    if (ok) {
      if (Visor.zoomPct() !== pct && Visor.ponerZoomPct) Visor.ponerZoomPct(pct);
      area.scrollTop = st; area.scrollLeft = sl;
      leidoDe = null; refrescar();
    }
    return ok;
  } finally { ocupadoEn = false; }
}

// ---------------------------------------------------------------- acciones
/** Lo llama anotar.js al soltar un arrastre con la herramienta: a y b son las dos esquinas, en fracciones de la página. */
window.enlaceNuevo = async (pag, a, b) => {
  if (ocupadoEn || bloqueaSoloLectura()) return;
  const caja = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])];
  const dest = await pedirDestino(null);
  if (!dest || dest.borrar) return;
  if (await cambiar((d, L) => escribirEnlace(d, L, pag, [caja], dest, false))) aviso(t("enlHecho"));
};

/** Al elegir la herramienta: si hay texto seleccionado en las páginas (ahora o hace un momento), se enlaza ese texto. */
window.enlaceAlElegir = async () => {
  let s = window.seleccionAnotar ? window.seleccionAnotar() : null;
  if (!s && ultSel && Date.now() - tSel < 20000 && ultSel.bytes === bytesDoc) s = ultSel;
  ultSel = null;
  if (!s || !s.porPag.size) { aviso(t("enlAviso")); return; }
  if (bloqueaSoloLectura()) return;
  const dest = await pedirDestino(null, s.texto);
  try { window.getSelection().removeAllRanges(); } catch (e) { /* nada */ }
  if (!dest || dest.borrar) return;
  if (await cambiar((d, L) => { s.porPag.forEach((quads, pag) => escribirEnlace(d, L, pag, quads, dest, true)); })) aviso(t("enlHecho"));
};
// se recuerda la última selección del texto de las páginas: en el móvil, abrir la bandeja para elegir la herramienta puede quitarla
let tmSel = 0;
document.addEventListener("selectionchange", () => {
  clearTimeout(tmSel);
  tmSel = setTimeout(() => {
    const s = window.seleccionAnotar && esPdf && Visor.abierto() ? window.seleccionAnotar() : null;
    if (s && s.porPag.size) { ultSel = { ...s, bytes: bytesDoc }; tSel = Date.now(); }
  }, 150);
});

async function editarEnlace(l) {
  if (bloqueaSoloLectura()) return;
  const dest = await pedirDestino(l);
  if (!dest) return;
  if (dest.borrar) {
    if (await cambiar((d, L) => {
      const f = buscar(d, L, l); if (!f) return false;
      f.arr.remove(f.k); d.context.delete(f.ref);
    })) aviso(t("enlBorrado"));
    return;
  }
  if (await cambiar((d, L) => { const f = buscar(d, L, l); if (!f) return false; ponerDestino(d, L, f.dic, dest); })) aviso(t("enlCambiado"));
}

/** Mueve el enlace (dx, dy en fracciones de la página vista): /Rect y /QuadPoints; la apariencia sigue al /Rect sola. */
async function moverEnlace(l, dx, dy) {
  if (bloqueaSoloLectura()) return false;
  return await cambiar((d, L) => {
    const f = buscar(d, L, l); if (!f) return false;
    const { aPdf, vw, vh } = conversorPagina(d.getPage(l.pag)), O = aPdf(0, 0), P = aPdf(dx * vw, dy * vh), ex = P[0] - O[0], ey = P[1] - O[1];
    for (const nombre of ["Rect", "QuadPoints"]) {
      const arr = f.dic.lookupMaybe(L.PDFName.of(nombre), L.PDFArray); if (!arr) continue;
      for (let k = 0; k < arr.size(); k++) { const v = arr.lookupMaybe(k, L.PDFNumber); if (v) arr.set(k, L.PDFNumber.of(num(v.asNumber() + (k % 2 ? ey : ex)))); }
    }
  });
}

// ---------------------------------------------------------------- buscar direcciones escritas sin enlace
const R_WEB = /\b(?:https?:\/\/|www\.)[^\s<>"«»“”]+/gi;
const R_CORREO = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
/** Direcciones de una línea: [{ini, fin, url}] sin solaparse. */
function direccionesDe(str) {
  const res = [];
  let m;
  R_WEB.lastIndex = 0;
  while ((m = R_WEB.exec(str))) {
    let s = m[0];
    while (/[.,;:!?'’]$/.test(s) || (/\)$/.test(s) && (s.match(/\(/g) || []).length < (s.match(/\)/g) || []).length)) s = s.slice(0, -1);   // la puntuación del final no es de la dirección
    if (!/\.[^\s.]{2,}/.test(s.replace(/^https?:\/\//i, ""))) continue;
    res.push({ ini: m.index, fin: m.index + s.length, url: /^www\./i.test(s) ? "https://" + s : s });
  }
  R_CORREO.lastIndex = 0;
  while ((m = R_CORREO.exec(str))) {
    const a = m.index, b = a + m[0].length;
    if (res.some(r => a < r.fin && b > r.ini)) continue;
    res.push({ ini: a, fin: b, url: "mailto:" + m[0] });
  }
  return res;
}
const solapa = (a, b) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 && w * h > 0.4 * Math.min(a.w * a.h, b.w * b.h);
};

async function buscarDirecciones() {
  if (ocupadoEn || !Visor.abierto() || !esPdf || !window.TextoPaginas || bloqueaSoloLectura()) return;
  const ya = await leerEnlaces(), nuevos = [];
  let hayTexto = 0;
  ocupadoEn = true; ocupado(true);
  try {
    hayTexto = await window.TextoPaginas.recorrerTexto((pag, lineas, vp) => lineas.forEach(lin => direccionesDe(lin.str).forEach(r => {
      const c = window.TextoPaginas.cajaDeRango(lin, r.ini, r.fin, vp); if (!c) return;
      if (ya.some(l => l.pag === pag && solapa(l, c)) || nuevos.some(n => n.pag === pag && solapa(n.c, c))) return;   // ya tiene enlace
      nuevos.push({ pag, c, url: r.url });
    })));
  } catch (e) { aviso(t("cvError")); return; }
  finally { ocupadoEn = false; ocupado(false); }
  if (!hayTexto) { aviso(t("enlSinTexto")); return; }
  if (!nuevos.length) { aviso(t("enlNingunaDir")); return; }
  const r = await dialogo({ titulo: t("enlBuscar"), texto: t("enlEncontradas", nuevos.length) + "\n\n" + nuevos.slice(0, 6).map(n => "• " + n.url.replace(/^mailto:/i, "")).join("\n") + (nuevos.length > 6 ? "\n…" : ""),
    botones: [{ texto: t("cancelar"), valor: null }, { texto: t("enlCrear"), valor: "ok", clase: "primario" }] });
  if (r.boton !== "ok") return;
  if (await cambiar((d, L) => nuevos.forEach(n => escribirEnlace(d, L, n.pag, [[n.c.x, n.c.y, n.c.w, n.c.h]], { tipo: /^mailto:/i.test(n.url) ? "correo" : "web", url: n.url }, true)))) aviso(t("enlCreados", nuevos.length));
}

window.enlacesOcupado = () => ocupadoEn;
})();
