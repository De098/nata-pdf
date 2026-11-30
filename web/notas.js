// Nata PDF: notas adhesivas (anotaciones PDF /Text).
// - En la página se ve el icono (lo pinta visor.js); al tocarlo se abre una notita de color pósit donde se lee y se escribe.
// - Sirve igual para las notas de otros programas: se cambia su /Contents (y el color, con un /AP nuevo).
// - Lista de todas las notas del documento (tocar una lleva a su página) y exportarlas a un .txt.
// Todo cambio va por editarDoc() (organizar.js): deshacer/rehacer común, «sin guardar» y pestañas.
"use strict";

(() => {
// colores de pósit (0..1, como en el PDF). Anotar los usa para la herramienta Nota con la clave «n_<nombre>».
const COLORES_NOTA = {
  amarillo: [1, 0.91, 0.48], rosa: [1, 0.7, 0.82], verde: [0.71, 0.92, 0.65],
  azul: [0.66, 0.83, 1], naranja: [1, 0.77, 0.54]
};
const hex = c => "#" + c.map(x => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, "0")).join("");
const f2 = x => (+x).toFixed(2);
const num = x => +(+x).toFixed(3);

let pop = null;            // la notita abierta: {el, guardar}
let ocupadoNo = false;

/** El nombre del color de pósit que corresponde a un color (null si no es ninguno: nota de otro programa con su propio color). */
function deposit(c) {
  if (!c) return "amarillo";
  let mejor = null, dm = 0.01;
  Object.entries(COLORES_NOTA).forEach(([n, v]) => {
    const d = v.reduce((s, x, i) => s + (x - c[i]) ** 2, 0);
    if (d < dm) { dm = d; mejor = n; }
  });
  return mejor;
}

// ---------------------------------------------------------------- la notita
/** Abre la notita junto a «ancla» (un DOMRect de la pantalla).
 *  o: {ancla, texto, color (nombre de COLORES_NOTA), nueva, soloLeer, info}. Devuelve una promesa con
 *  {texto, color} al cerrar con cambios, {borrar:true} si se borra, o null si no cambia nada. */
function notita(o) {
  cerrarNotita();
  return new Promise(res => {
    let color = o.color || null;   // null: se queda el color que traía (la notita sale en amarillo)
    const el = document.createElement("div");
    el.className = "nota-pop"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", t("anNotaTitulo"));
    el.innerHTML =
      `<div class="np-cab"><b>${eh(t("anNotaTitulo"))}</b>${o.info ? `<span>${eh(o.info)}</span>` : ""}</div>` +
      `<textarea class="np-texto" spellcheck="true" ${o.soloLeer ? "readonly" : ""} placeholder="${eh(t("noEscribe"))}"></textarea>` +
      (o.soloLeer ? "" :
        `<div class="np-col">` + Object.keys(COLORES_NOTA).map(n =>
          `<button type="button" data-c="${n}" class="${n === color ? "este" : ""}" style="background:${hex(COLORES_NOTA[n])}" title="${eh(t("anC_" + n))}" aria-label="${eh(t("anC_" + n))}"></button>`).join("") + `</div>`) +
      `<div class="np-bot">` +
        (o.nueva || o.soloLeer ? "" : `<button type="button" class="np-borrar" title="${eh(t("noBorrar"))}" aria-label="${eh(t("noBorrar"))}">${ic("borrar")}</button>`) +
        `<button type="button" class="np-listo primario">${eh(t(o.soloLeer ? "cerrar" : "noListo"))}</button></div>`;
    const ta = el.querySelector(".np-texto");
    ta.value = o.texto || "";
    const pintarColor = () => {
      el.style.setProperty("--np", hex(COLORES_NOTA[color || "amarillo"]));
      el.querySelectorAll(".np-col button").forEach(b => b.classList.toggle("este", b.dataset.c === color));
    };
    pintarColor();
    el.querySelectorAll(".np-col button").forEach(b => b.onclick = () => { color = b.dataset.c; pintarColor(); });

    const fin = r => {
      document.removeEventListener("pointerdown", fuera, true);
      document.removeEventListener("keydown", tecla, true);
      el.remove(); pop = null; res(r);
    };
    const guardar = () => {
      const texto = ta.value.replace(/\s+$/, "");
      if (o.soloLeer) return fin(null);
      if (!texto.trim()) return fin(null);   // vacía: una nueva no se crea; una que ya estaba se deja como estaba
      if (!o.nueva && texto === (o.texto || "") && color === o.color) return fin(null);
      fin({ texto, color });
    };
    const fuera = e => { if (!el.contains(e.target)) { e.stopPropagation(); e.preventDefault(); guardar(); } };   // ese toque solo cierra la notita
    const tecla = e => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); guardar(); }
      else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); guardar(); }
    };
    el.querySelector(".np-listo").onclick = guardar;
    const bb = el.querySelector(".np-borrar");
    if (bb) bb.onclick = async () => {
      document.removeEventListener("pointerdown", fuera, true);
      const r = await dialogo({ titulo: t("noBorrarTitulo"), botones: [{ texto: t("cancelar"), valor: null }, { texto: t("noBorrar"), valor: "si", clase: "peligro" }] });
      if (r.boton === "si") fin({ borrar: true });
      else setTimeout(() => document.addEventListener("pointerdown", fuera, true), 0);
    };

    document.body.appendChild(el);
    colocar(el, o.ancla);
    pop = { el, guardar };
    setTimeout(() => { document.addEventListener("pointerdown", fuera, true); document.addEventListener("keydown", tecla, true); }, 0);
    // en el móvil, abrir una nota que ya estaba no saca el teclado (se toca el texto para escribir)
    if (!o.soloLeer && (o.nueva || !matchMedia("(pointer: coarse)").matches)) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  });
}

/** Pone la notita al lado del icono sin salirse de la pantalla (en el móvil, abajo y a lo ancho, encima del teclado). */
function colocar(el, r) {
  const z = parseFloat(document.documentElement.style.zoom) || 1;
  const W = innerWidth / z, H = innerHeight / z;
  if (W < 600) { el.classList.add("abajo"); return; }
  const w = el.offsetWidth, h = el.offsetHeight;
  const a = r ? { l: r.left / z, t: r.top / z, r: r.right / z, b: r.bottom / z } : { l: W / 2, t: H / 3, r: W / 2, b: H / 3 };
  let x = a.r + 8, y = a.t;
  if (x + w > W - 8) x = a.l - w - 8;          // a la derecha del icono, o si no cabe a la izquierda
  if (x < 8) x = Math.max(8, Math.min(a.l, W - w - 8));
  if (y + h > H - 8) y = H - h - 8;
  el.style.left = x + "px"; el.style.top = Math.max(8, y) + "px";
}

function cerrarNotita() { if (pop) pop.guardar(); }

// ---------------------------------------------------------------- escribir en el PDF
function buscar(d, L, pag, ref) {
  const arr = d.getPage(pag).node.lookupMaybe(L.PDFName.of("Annots"), L.PDFArray); if (!arr) return null;
  for (let k = 0; k < arr.size(); k++) {
    const r = arr.get(k);
    if (r instanceof L.PDFRef && refDe(r) === ref) { const dic = arr.lookupMaybe(k, L.PDFDict); if (dic) return { arr, k, dic, ref: r }; }
  }
  return null;
}
// la referencia como la da pdf.js en annotation.id: «12R» o «12R3» si la generación no es 0
const refDe = r => r.objectNumber + "R" + (r.generationNumber ? r.generationNumber : "");
const nmDe = (dic, L) => { const v = dic.lookupMaybe(L.PDFName.of("NM"), L.PDFString, L.PDFHexString); return v ? v.decodeText() : null; };
function fechaPdf() {
  const d = new Date(), p = n => String(n).padStart(2, "0");
  return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

/** Apariencia del icono de la nota (la misma que hace Anotar). Sin girar: los lectores pintan las notas /Text
 *  siempre derechas aunque la página esté girada (la norma PDF las trata como NoRotate). */
function apNota(d, L, f, col) {
  const r = f.dic.lookup(L.PDFName.of("Rect"), L.PDFArray), n = [0, 1, 2, 3].map(i => r.lookup(i, L.PDFNumber).asNumber());
  const x0 = Math.min(n[0], n[2]), y0 = Math.min(n[1], n[3]), x1 = Math.max(n[0], n[2]), y1 = Math.max(n[1], n[3]);
  const w = x1 - x0, h = y1 - y0;
  const cont = `q 1 0 0 1 ${f2(x0)} ${f2(y0)} cm\n${col.map(f2).join(" ")} rg 0.5 0.5 ${f2(w - 1)} ${f2(h - 1)} re f 0.2 0.2 0.2 RG 1 w 0.5 0.5 ${f2(w - 1)} ${f2(h - 1)} re S\n` +
    [0.28, 0.5, 0.72].map(k => `1.2 w ${f2(w * 0.22)} ${f2(h * k)} m ${f2(w * 0.78)} ${f2(h * k)} l S`).join("\n") + "\nQ";
  return d.context.register(d.context.stream(cont, { Type: "XObject", Subtype: "Form", BBox: [x0, y0, x1, y1].map(num), Resources: {} }));
}

/** Cambia (o borra) la nota «ref» de la página «pag». cambio: {texto, color} o {borrar:true}. */
async function cambiarNota(pag, ref, cambio) {
  if (ocupadoNo) return false;
  ocupadoNo = true;
  let nm = null;
  const area = $("area"), st = area.scrollTop, sl = area.scrollLeft, pct = Visor.zoomPct();
  try {
    const ok = await editarDoc((d, L) => {
      const f = buscar(d, L, pag, ref); if (!f) return false;
      nm = nmDe(f.dic, L);
      if (cambio.borrar) {
        const popRef = f.dic.get(L.PDFName.of("Popup"));
        f.arr.remove(f.k); d.context.delete(f.ref);
        if (popRef instanceof L.PDFRef) {
          for (let k = f.arr.size() - 1; k >= 0; k--) if (f.arr.get(k) instanceof L.PDFRef && f.arr.get(k).toString() === popRef.toString()) f.arr.remove(k);
          d.context.delete(popRef);
        }
        return;
      }
      f.dic.set(L.PDFName.of("Contents"), L.PDFHexString.fromText(cambio.texto));
      f.dic.set(L.PDFName.of("M"), L.PDFString.of(fechaPdf()));
      const col = COLORES_NOTA[cambio.color];   // null: se deja el color que traía
      if (col) {
        f.dic.set(L.PDFName.of("C"), d.context.obj(col.map(num)));
        f.dic.set(L.PDFName.of("AP"), d.context.obj({ N: apNota(d, L, f, col) }));
      }
    }, { suave: true, paginas: [pag] });
    if (ok) {
      if (Visor.zoomPct() !== pct && Visor.ponerZoomPct) Visor.ponerZoomPct(pct);
      area.scrollTop = st; area.scrollLeft = sl;
      if (nm && window.anotarCambioNota) window.anotarCambioNota(nm, cambio);   // si es de esta sesión, Anotar pone al día su copia
      aviso(t(cambio.borrar ? "noBorrada" : "noGuardada"));
    }
    return ok;
  } finally { ocupadoNo = false; }
}
// ---------------------------------------------------------------- desde el visor
const fechaBonita = a => {
  const s = a && (a.modificationDate || a.creationDate);
  const m = s && /^(?:D:)?(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?/.exec(s);
  if (!m) return "";
  try { return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" }); } catch (e) { return ""; }
};
const autorDe = a => (a.titleObj && a.titleObj.str) || "";
const textoDe = a => (a.contentsObj && a.contentsObj.str) || "";
const colorPdfjs = a => (a.color && a.color.length === 3 ? [...a.color].map(x => x / 255) : null);

/** Lo llama visor.js al tocar el icono de una nota. a: la anotación de pdf.js; pag: índice de la página; boton: el icono. */
async function abrirDeVisor(a, pag, boton) {
  const soloLeer = typeof soloLectura !== "undefined" && soloLectura;
  const info = [autorDe(a), fechaBonita(a)].filter(Boolean).join(" · ");
  const color = deposit(colorPdfjs(a));
  const r = await notita({ ancla: boton.getBoundingClientRect(), texto: textoDe(a), color, soloLeer, info });
  if (!r) return;
  if (r.borrar) await cambiarNota(pag, a.id, { borrar: true });
  else {
    // si solo cambia el texto se deja el color que traía (aunque no sea de pósit)
    await cambiarNota(pag, a.id, { texto: r.texto, color: r.color === color ? null : r.color });
  }
}

/** Lo llama Anotar con la herramienta Nota: pide el texto de una nota nueva en «ancla». Devuelve {texto, color} o null. */
function escribirNueva(ancla, color) {
  return notita({ ancla, texto: "", color, nueva: true });
}

// ---------------------------------------------------------------- lista y exportar
async function leerTodas() {
  const d = Visor.documento(); if (!d) return [];
  const out = [];
  for (let i = 0; i < d.numPages; i++) {
    let lista = [];
    try { lista = await (await d.getPage(i + 1)).getAnnotations({ intent: "display" }); } catch (e) { lista = []; }
    lista.filter(a => a.annotationType === 1 && !(a.annotationFlags & 2)).forEach(a => out.push({ pag: i, a }));
  }
  return out;
}

async function abrirLista() {
  if (!Visor.abierto() || !esPdf) return;
  const notas = await leerTodas();
  abrirCaja(t("noLista"), (c, cerrar) => {
    if (!notas.length) { c.insertAdjacentHTML("beforeend", `<p class="nota">${eh(t("noNinguna"))}</p>`); return; }
    c.insertAdjacentHTML("beforeend", `<div class="org-fila"><button type="button" id="no-exportar">${ic("doc")}<span>${eh(t("noExportar"))}</span></button></div>`);
    $("no-exportar").onclick = () => exportar(notas);
    notas.forEach(({ pag, a }) => {
      const b = document.createElement("button"); b.type = "button"; b.className = "no-fila";
      const col = hex(colorPdfjs(a) || COLORES_NOTA.amarillo), txt = textoDe(a).trim() || "—";
      b.innerHTML = `<i style="background:${col}"></i><span><b>${eh(t("cmpPagina", pag + 1))}</b>` +
        `<span class="no-txt">${eh(txt.length > 140 ? txt.slice(0, 140) + "…" : txt)}</span></span>`;
      b.onclick = () => { cerrar(); Visor.irA(pag); };
      c.appendChild(b);
    });
  });
}

async function exportar(notas) {
  notas = notas || await leerTodas();
  if (!notas.length) { aviso(t("noNinguna")); return; }
  let txt = t("noTxtTitulo", (doc && doc.nombre) || "") + "\n";
  let pagAnt = -1;
  notas.forEach(({ pag, a }) => {
    if (pag !== pagAnt) { txt += "\n" + t("cmpPagina", pag + 1) + "\n"; pagAnt = pag; }
    const info = [autorDe(a), fechaBonita(a)].filter(Boolean).join(", ");
    txt += "- " + (textoDe(a).trim() || "—").replace(/\n/g, "\n  ") + (info ? `  (${info})` : "") + "\n";
  });
  const ref = await Plataforma.guardarComo(nombreBase() + "-" + t("noSufijo") + ".txt", new TextEncoder().encode(txt), "txt");
  if (ref || Plataforma.nombre === "web") aviso(t("cvGuardado"));
}

window.Notas = { COLORES: COLORES_NOTA, hex, abrirDeVisor, escribirNueva, abrirLista, exportar, cerrar: cerrarNotita, abierta: () => !!pop };
})();
