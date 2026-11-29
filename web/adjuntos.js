// Nata PDF: archivos adjuntos del PDF (EmbeddedFiles y anotaciones FileAttachment): lista con nombre y tamaño y «Sacar» cada uno.
// Solo se ven (añadir adjuntos no está). En el PC es un panel de la columna de iconos (visorpc.js); en el móvil, una caja del menú ⋮.
// Se carga después de paginas.js (usa abrirCaja, formatoTam) y antes de visorpc.js.
"use strict";

/** Adjuntos del PDF abierto: [{nombre, bytes}] (sin duplicados). Lee con pdf.js. */
async function listarAdjuntos() {
  const d = Visor.documento(); if (!d) return [];
  const res = [], vistos = new Set();
  const anadir = a => {
    if (!a || !a.content) return;
    const nombre = String(a.filename || "adjunto").replace(/[\\/:*?"<>|\r\n]+/g, "_") || "adjunto";
    const clave = nombre + ":" + a.content.length;
    if (vistos.has(clave)) return;
    vistos.add(clave); res.push({ nombre, bytes: a.content });
  };
  try { const ad = await d.getAttachments(); if (ad) Object.values(ad).forEach(anadir); } catch (e) { /* sin árbol de nombres */ }
  for (let i = 0; i < d.numPages; i++) {   // anotaciones «clip» de las páginas
    if (Visor.documento() !== d) return [];
    try { (await (await d.getPage(i + 1)).getAnnotations()).forEach(a => { if (a.subtype === "FileAttachment") anadir(a.file); }); } catch (e) { /* página rara */ }
    if (i % 20 === 19) await new Promise(r => setTimeout(r, 0));
  }
  return res;
}

/** Guarda un adjunto con «Guardar como» (tipo genérico: la extensión sale de su nombre). */
async function sacarAdjunto(a) {
  try {
    const ref = await Plataforma.guardarComo(a.nombre, a.bytes, "bin");
    if (ref || Plataforma.nombre === "web") aviso(t("adSacado"));
  } catch (e) { aviso(t("errGuardar")); }
}

/** Rellena «cont» con la lista de adjuntos. vigente(): false si el panel ya se cerró o cambió el documento. */
async function pintarAdjuntos(cont, vigente = () => true) {
  cont.innerHTML = `<p class="nota">${eh(t("cargando"))}</p>`;
  const lista = esPdf && Visor.abierto() ? await listarAdjuntos() : [];
  if (!vigente()) return;
  if (!lista.length) { cont.innerHTML = `<p class="nota">${eh(t("adNinguno"))}</p>`; return; }
  cont.replaceChildren();
  lista.forEach(a => {
    const f = document.createElement("div"); f.className = "fila";
    f.innerHTML = ic("doc") + `<div class="info"><div class="t">${eh(a.nombre)}</div><div class="s">${eh(formatoTam(a.bytes.length))}</div></div>` +
      `<button class="ad-sacar" type="button" title="${eh(t("adSacar"))}">${eh(t("adSacar"))}</button>`;
    f.querySelector("button").onclick = () => sacarAdjunto(a);
    cont.appendChild(f);
  });
}

/** Móvil: caja con la lista (menú ⋮ del visor). */
function abrirAdjuntosCaja() {
  if (!Visor.abierto()) return;
  const vivo = () => !$("dialogo").hidden;
  abrirCaja(t("adTitulo"), c => { pintarAdjuntos(c, vivo); });
}
