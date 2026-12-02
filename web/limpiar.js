// Nata PDF: «Limpiar antes de enviar». Quita lo que no se ve y puede molestar o delatar al mandar un PDF: código JavaScript y acciones
// automáticas, archivos adjuntos, enlaces a fuera, datos del documento (autor, programa, fechas, metadatos XMP) y restos (miniaturas
// guardadas, datos privados de otros programas). Va en la bandeja «Firmar» (sección «Proteger», junto a la contraseña) y es un cambio
// más del documento (deshacer lo revierte). pdfa.js usa limpiarDoc para quitar el código y los adjuntos.
// Se carga después de organizar.js y antes de app.js. limpiarDoc no toca la pantalla (se prueba en node).
"use strict";

const Limpiar = (() => {
  const ACCIONES_MALAS = new Set(["JavaScript", "Launch", "ImportData", "Rendition", "Sound", "Movie", "RichMediaExecute", "SubmitForm", "ResetForm", "Hide", "SetOCGState", "Trans", "GoTo3DView"]);
  const ENLACES_FUERA = new Set(["URI", "Launch", "GoToR", "GoToE", "SubmitForm"]);
  const OPCIONES = ["js", "adjuntos", "enlaces", "datos", "restos"];
  const OPC_DEF = { js: true, adjuntos: true, enlaces: false, datos: true, restos: true };

  /** Limpia el PDFDocument «d» según o ({js, adjuntos, enlaces, datos, restos}). Devuelve cuántas cosas quitó de cada tipo.
   *  o.paraPdfA: además quita las acciones que PDF/A no admite (aunque no sean código). */
  function limpiarDoc(L, d, o) {
    const N = n => L.PDFName.of(n), ctx = d.context, cat = d.catalog;
    const cuenta = { js: 0, adjuntos: 0, enlaces: 0, datos: 0, restos: 0 };
    const nombre = (dic, k) => { const v = dic.lookupMaybe(N(k), L.PDFName); return v ? v.decodeText() : ""; };
    const esAccionMala = a => a instanceof L.PDFDict && (ACCIONES_MALAS.has(nombre(a, "S")) && (o.paraPdfA || ["JavaScript", "Launch", "ImportData", "Rendition", "RichMediaExecute"].includes(nombre(a, "S"))));
    const dicts = () => ctx.enumerateIndirectObjects().map(([, x]) => x).filter(x => x instanceof L.PDFDict);
    const nombresCat = cat.lookupMaybe(N("Names"), L.PDFDict);

    if (o.js) {
      if (nombresCat && nombresCat.has(N("JavaScript"))) { nombresCat.delete(N("JavaScript")); cuenta.js++; }
      const todos = [cat, ...dicts(), ...d.getPages().map(p => p.node)];
      for (const x of todos) {
        if (x.has(N("AA"))) { x.delete(N("AA")); cuenta.js++; }   // acciones al abrir, al cerrar, al pasar el ratón, cálculos de formularios…
        for (const k of ["A", "OpenAction", "Next"]) {
          const v = x.lookup(N(k));
          if (esAccionMala(v)) { x.delete(N(k)); cuenta.js++; }
          else if (v instanceof L.PDFArray && k === "Next") {
            for (let i = v.size() - 1; i >= 0; i--) if (esAccionMala(v.lookup(i))) { v.remove(i); cuenta.js++; }
          }
        }
        if (nombre(x, "S") === "JavaScript" && x.has(N("JS"))) { x.delete(N("JS")); }   // acción suelta que nadie usa ya: sin código
      }
      // acroform: formularios XFA (llevan su propio código) fuera; queda el AcroForm normal
      const af = cat.lookupMaybe(N("AcroForm"), L.PDFDict);
      if (af && af.has(N("XFA"))) { af.delete(N("XFA")); cuenta.js++; }
    }
    if (o.adjuntos) {
      if (nombresCat && nombresCat.has(N("EmbeddedFiles"))) {
        const arbol = nombresCat.lookup(N("EmbeddedFiles"));
        cuenta.adjuntos += Math.max(1, contarHojas(L, arbol));
        nombresCat.delete(N("EmbeddedFiles"));
      }
      for (const k of ["AF", "Collection"]) if (cat.has(N(k))) cat.delete(N(k));
    }
    // anotaciones de cada página: adjuntos (FileAttachment) y enlaces a fuera
    if (o.adjuntos || o.enlaces || o.paraPdfA) {
      for (const p of d.getPages()) {
        const arr = p.node.lookupMaybe(N("Annots"), L.PDFArray); if (!arr) continue;
        for (let k = arr.size() - 1; k >= 0; k--) {
          const a = arr.lookupMaybe(k, L.PDFDict); if (!a) continue;
          const sub = nombre(a, "Subtype");
          let quitar = false;
          if (o.adjuntos && sub === "FileAttachment") { quitar = true; cuenta.adjuntos++; }
          else if (o.paraPdfA && ["Sound", "Movie", "Screen", "3D", "RichMedia", "TrapNet"].includes(sub)) quitar = true;
          else if (o.enlaces && sub === "Link") {
            const acc = a.lookup(N("A"));
            if (acc instanceof L.PDFDict && ENLACES_FUERA.has(nombre(acc, "S"))) { quitar = true; cuenta.enlaces++; }
          }
          if (quitar) arr.remove(k);
        }
        // /Annots se queda aunque esté vacía: pdf-lib la necesita para añadir campos o anotaciones en el mismo documento
      }
    }
    if (o.datos) {
      const info = ctx.lookup(ctx.trailerInfo.Info);
      if (info instanceof L.PDFDict) {
        for (const k of info.keys()) { if (k.decodeText() !== "Title") { info.delete(k); cuenta.datos++; } }
      }
      if (cat.has(N("Metadata"))) { cat.delete(N("Metadata")); cuenta.datos++; }
      for (const p of d.getPages()) if (p.node.has(N("Metadata"))) { p.node.delete(N("Metadata")); cuenta.datos++; }
    }
    if (o.restos) {
      for (const p of d.getPages()) for (const k of ["Thumb", "PieceInfo", "LastModified"]) if (p.node.has(N(k))) { p.node.delete(N(k)); cuenta.restos++; }
      for (const k of ["PieceInfo", "SpiderInfo", "Perms", "Legal"]) if (cat.has(N(k))) { cat.delete(N(k)); cuenta.restos++; }
    }
    return cuenta;
  }
  /** Hojas de un árbol de nombres (/Names de dos en dos, bajando por /Kids). */
  function contarHojas(L, nodo, prof = 0) {
    if (!(nodo instanceof L.PDFDict) || prof > 20) return 0;
    let n = 0;
    const nm = nodo.lookup(L.PDFName.of("Names")); if (nm instanceof L.PDFArray) n += nm.size() >> 1;
    const kids = nodo.lookup(L.PDFName.of("Kids"));
    if (kids instanceof L.PDFArray) for (let i = 0; i < kids.size(); i++) n += contarHojas(L, kids.lookup(i), prof + 1);
    return n;
  }

  // ---------------------------------------------------------------- pantalla (subvista «limpiar» del grupo Firmar)
  const CLAVE = "nata.limpiar";
  const leer = () => { try { return { ...OPC_DEF, ...JSON.parse(localStorage.getItem(CLAVE) || "{}") }; } catch (e) { return { ...OPC_DEF }; } };
  function formulario(c) {
    const o = leer();
    c.insertAdjacentHTML("beforeend", `<h3 class="cv-sub">${eh(t("lpTitulo"))}</h3><p class="nota">${eh(t("lpAyuda"))}</p><div class="grupo">` +
      OPCIONES.map(k => interruptor("lp-" + k, "lp_" + k, o[k])).join("") + `</div>` +
      `<div class="org-fila"><button id="lp-ir" class="primario">${eh(t("lpBoton"))}</button></div>`);
    $("lp-ir").onclick = aplicar;
  }
  async function aplicar() {
    const o = {}; OPCIONES.forEach(k => { o[k] = $("lp-" + k).checked; });
    try { localStorage.setItem(CLAVE, JSON.stringify(o)); } catch (e) { /* nada */ }
    if (!OPCIONES.some(k => o[k])) { aviso(t("lpNadaElegido")); return; }
    if (window.FirmaDigital && FirmaDigital.tieneByteRange(bytesDoc)) {   // cambiarlo rompe sus firmas digitales: se pregunta antes
      const r = await dialogo({ titulo: t("lpTitulo"), texto: t("lpFirmas"),
        botones: [{ texto: t("cancelar"), valor: null }, { texto: t("lpBoton"), valor: "ok", clase: "peligro" }] });
      if (r.boton !== "ok") return;
    }
    contarUso("limpiar");
    let cuenta = null;
    const ok = await editarDoc((d, L) => {
      cuenta = limpiarDoc(L, d, o);
      if (!OPCIONES.some(k => cuenta[k])) return false;
    }, { suave: true, entero: true, sitio: true });   // no cambia páginas ni tamaños: sin reabrir ni parpadeo
    if (!cuenta) return;
    if (!ok) { aviso(t("lpNada")); return; }
    const partes = OPCIONES.filter(k => cuenta[k]).map(k => t("lpHecho_" + k, cuenta[k]));
    aviso(t("lpHecho", partes.join(", ")));
  }
  return { limpiarDoc, formulario, OPC_DEF };
})();
if (typeof module !== "undefined") module.exports = Limpiar;
