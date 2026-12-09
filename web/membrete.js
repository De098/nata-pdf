// Nata PDF: «Membrete» (Anotar → En todas las páginas). Se elige un PDF (el papel con membrete de una empresa, una plantilla…)
// y su página se pone DETRÁS del contenido de las páginas elegidas (o delante, con su interruptor), sin rasterizar:
// la página del membrete entra como objeto de formulario (embedPage) y se dibuja encajada sin deformar y centrada.
// Si el membrete tiene dos páginas o más, la 1.ª va en la primera página elegida y la 2.ª en todas las demás (como las cartas).
// Los 3 últimos usados y hasta 12 favoritos se guardan en IndexedDB («nata-membretes») con una miniatura.
// Se carga después de paginas.js (campoCv, leerPaginas, aplicarEnPaginas, interruptor…), de ponerimagen.js (huellaImg)
// y de convertir.js (abrirBytesPdfjs, pintarPagina).
"use strict";

const MB_CLAVE = "nata.membrete", MB_ULTIMOS = 3, MB_FAVORITOS = 12, MB_MINI = 160;

const MbAlmacen = (() => {
  let bd = null;
  function abrir() {
    if (bd) return bd;
    bd = new Promise((ok, mal) => {
      const r = indexedDB.open("nata-membretes", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("membretes", { keyPath: "id" });
      r.onsuccess = () => ok(r.result);
      r.onerror = () => { bd = null; mal(r.error); };
    });
    return bd;
  }
  async function hacer(modo, f) {
    const b = await abrir();
    return new Promise((ok, mal) => {
      const tx = b.transaction("membretes", modo), st = tx.objectStore("membretes"), r = f(st);
      tx.oncomplete = () => ok(r && r.result); tx.onerror = () => mal(tx.error);
    });
  }
  return {
    todos: () => hacer("readonly", st => st.getAll()).then(l => l || []),
    leer: id => hacer("readonly", st => st.get(id)),
    guardar: reg => hacer("readwrite", st => st.put(reg)),
    borrar: id => hacer("readwrite", st => st.delete(id))
  };
})();

// pos: dónde va el membrete si no tiene la forma de la página y sobra hueco (arriba, centro o abajo; por defecto arriba, como un membrete)
function leerAjustesMb() { const b = { delante: false, pos: "arriba" }; try { return { ...b, ...JSON.parse(localStorage.getItem(MB_CLAVE) || "{}") }; } catch (e) { return b; } }
function guardarAjustesMb(a) { try { localStorage.setItem(MB_CLAVE, JSON.stringify(a)); } catch (e) { /* sin almacenamiento */ } }

// ---------------------------------------------------------------- la subvista de Anotar
function formularioMembrete(c) {
  const a = leerAjustesMb();
  c.insertAdjacentHTML("beforeend",
    hdSub("mb", "mbTitulo") + `<p class="nota">${eh(t("mbAyuda"))}</p>` +
    interruptor("mb-delante", "mbDelante", a.delante) +
    campoCv("mb-pos", "hdPosVert", [["arriba", t("hdArriba")], ["centro", t("hdCentro")], ["abajo", t("hdAbajo")]], a.pos) +
    campoPaginas("mb") +
    `<div class="org-fila"><button id="mb-elegir" class="primario">${eh(t("mbElegir"))}</button></div>` +
    hdTit("mbFavoritos") + `<div id="mb-fav"></div>` +
    hdTit("mbUltimos") + `<div id="mb-ult"></div>`);
  enlazarPaginas("mb");
  $("mb-delante").onchange = () => guardarAjustesMb({ ...leerAjustesMb(), delante: $("mb-delante").checked });
  $("mb-pos").onchange = () => guardarAjustesMb({ ...leerAjustesMb(), pos: $("mb-pos").value });
  $("mb-elegir").onclick = elegirMembrete;
  pintarListasMb();
}

async function pintarListasMb() {
  let l;
  try { l = await MbAlmacen.todos(); } catch (e) { l = null; }
  const fav = $("mb-fav"), ult = $("mb-ult");
  if (!fav || !fav.isConnected) return;
  if (!l) { fav.innerHTML = ult.innerHTML = `<p class="nota">${eh(t("mbSinAlmacen"))}</p>`; return; }
  const fila = r =>
    `<div class="org-fila fir-fila"><span class="fir-mini">${r.mini ? `<img alt="" src="${r.mini}">` : ""}</span>` +
    `<span class="mb-nombre" title="${eh(r.nombre)}">${eh(r.nombre)}${r.paginas > 1 ? `<small>${eh(t("mbDosPag"))}</small>` : ""}</span>` +
    `<button data-poner="${r.id}" class="primario">${eh(t("piPoner"))}</button>` +
    `<button data-fav="${r.id}" class="pi-peq pi-estrella${r.fav ? " este" : ""}" title="${eh(t(r.fav ? "piQuitarFav" : "piFav"))}" aria-label="${eh(t(r.fav ? "piQuitarFav" : "piFav"))}">${r.fav ? "★" : "☆"}</button>` +
    `<button data-borrar="${r.id}" class="peligro pi-peq" title="${eh(t("borrar"))}" aria-label="${eh(t("borrar"))}">✕</button></div>`;
  const favs = l.filter(r => r.fav).sort((x, y) => x.alta - y.alta), ults = l.filter(r => !r.fav).sort((x, y) => y.uso - x.uso);
  fav.innerHTML = favs.length ? favs.map(fila).join("") : `<p class="nota">${eh(t("mbSinFav"))}</p>`;
  ult.innerHTML = ults.length ? ults.map(fila).join("") : `<p class="nota">${eh(t("mbNinguno"))}</p>`;
  for (const cont of [fav, ult]) {
    cont.querySelectorAll("[data-poner]").forEach(b => b.onclick = async () => {
      const r = await MbAlmacen.leer(b.dataset.poner).catch(() => null);
      if (r) ponerMembrete(r);
    });
    cont.querySelectorAll("[data-fav]").forEach(b => b.onclick = async () => {
      const r = await MbAlmacen.leer(b.dataset.fav).catch(() => null); if (!r) return;
      if (!r.fav && l.filter(x => x.fav).length >= MB_FAVORITOS) { aviso(t("piMaxFav", MB_FAVORITOS)); return; }
      r.fav = !r.fav; r.alta = Date.now();
      try { await MbAlmacen.guardar(r); await podarMembretes(); } catch (e) { /* sin almacenamiento */ }
      pintarListasMb();
    });
    cont.querySelectorAll("[data-borrar]").forEach(b => b.onclick = async () => {
      const r = l.find(x => x.id === b.dataset.borrar);
      if (!(await confirmarBorrar(t("cbMembrete", r ? r.nombre : ""), r && r.mini))) return;   // app.js
      try { await MbAlmacen.borrar(b.dataset.borrar); } catch (e) { /* sin almacenamiento */ }
      pintarListasMb();
    });
  }
}

/** Deja solo los 3 últimos que no son favoritos. */
async function podarMembretes() {
  const l = (await MbAlmacen.todos()).filter(r => !r.fav).sort((x, y) => y.uso - x.uso);
  for (const r of l.slice(MB_ULTIMOS)) await MbAlmacen.borrar(r.id);
}

/** Miniatura (dataURL ≤ 160 px) de la primera página del membrete; null si pdf.js no puede pintarla. */
async function miniMembrete(bytes) {
  let d = null;
  try {
    d = await abrirBytesPdfjs(bytes.slice());
    const { cv } = await pintarPagina(d, 0, 40);
    const k = Math.min(1, MB_MINI / Math.max(cv.width, cv.height)), m = document.createElement("canvas");
    m.width = Math.max(1, Math.round(cv.width * k)); m.height = Math.max(1, Math.round(cv.height * k));
    m.getContext("2d").drawImage(cv, 0, 0, m.width, m.height);
    const url = m.toDataURL("image/jpeg", 0.85); soltar(cv); soltar(m);
    return url;
  } catch (e) { return null; }
  finally { if (d) d.destroy(); }
}

async function elegirMembrete() {
  let el;
  try { const l = await Plataforma.elegirArchivos({ multiple: false, tipos: ["application/pdf"] }); el = l && l[0]; }
  catch (e) { aviso(t("errAbrir")); return; }
  if (!el) return;
  let bytes, paginas;
  try {
    bytes = await leerRef(el);
    const L = await cargarPdfLib(), src = await L.PDFDocument.load(bytes, { updateMetadata: false });   // los cifrados fallan aquí
    paginas = src.getPageCount();
  } catch (e) { aviso(e && /encrypt/i.test(e.message || e.name || "") ? t("mbCifrado") : t("mbMal")); return; }
  if (!paginas) { aviso(t("mbMal")); return; }
  const reg = { id: huellaImg(bytes), nombre: (el.nombre || "").replace(/\.pdf$/i, "") || t("mbTitulo"), datos: bytes, paginas,
    mini: await miniMembrete(bytes), fav: false, alta: Date.now(), uso: Date.now() };
  try { const ya = await MbAlmacen.leer(reg.id); if (ya) reg.fav = ya.fav, reg.alta = ya.alta; } catch (e) { /* sin almacenamiento */ }
  ponerMembrete(reg);
}

/** Matriz [a b c d e f] que lleva el formulario de la página «sp» del membrete a la página «p», encajado sin deformar tal como se ven:
 *  centrado a lo ancho y, si sobra alto (un membrete más apaisado que la hoja), arriba, en el centro o abajo según «pos». */
function matrizMembrete(sp, p, pos) {
  const scb = sp.getCropBox(), sg = ((sp.getRotation().angle % 360) + 360) % 360, scw = scb.width, sch = scb.height;
  const svw = sg % 180 ? sch : scw, svh = sg % 180 ? scw : sch;
  const { aPdf, vw, vh } = conversorPagina(p);
  const s = Math.min(vw / svw, vh / svh), ou = (vw - svw * s) / 2, ov = (vh - svh * s) * (pos === "abajo" ? 1 : pos === "centro" ? 0.5 : 0);
  // punto del formulario (origen en la esquina del CropBox del membrete) → punto visto del membrete → punto visto de la página → PDF
  const f = (x, y) => {
    const [u, v] = sg === 90 ? [y, x] : sg === 180 ? [scw - x, y] : sg === 270 ? [sch - y, scw - x] : [x, sch - y];
    return aPdf(ou + u * s, ov + v * s);
  };
  const o = f(0, 0), ex = f(1, 0), ey = f(0, 1);
  return [ex[0] - o[0], ex[1] - o[1], ey[0] - o[0], ey[1] - o[1], o[0], o[1]].map(x => +x.toFixed(6));
}

/** Pone el membrete en las páginas elegidas (detrás o delante del contenido), como un cambio más del documento. */
async function ponerMembrete(reg) {
  if (!Visor.abierto() || !esPdf) return;
  const delante = $("mb-delante") ? $("mb-delante").checked : leerAjustesMb().delante;
  const pos = $("mb-pos") ? $("mb-pos").value : leerAjustesMb().pos;
  let vacio = false;
  const hecho = await aplicarEnPaginas("mb", "membrete", async (d, L, idx) => {
    const N = n => L.PDFName.of(n);
    let src;
    try { src = await L.PDFDocument.load(reg.datos, { updateMetadata: false }); } catch (e) { aviso(t("mbMal")); return false; }
    const fuentes = [src.getPage(0)];
    if (src.getPageCount() > 1) fuentes.push(src.getPage(1));
    const embs = [];
    for (const sp of fuentes) {
      const cb = sp.getCropBox();
      try { const e = await d.embedPage(sp, { left: cb.x, bottom: cb.y, right: cb.x + cb.width, top: cb.y + cb.height }); await e.embed(); embs.push({ e, sp }); }
      catch (e) { embs.push(null); }   // página del membrete sin contenido
    }
    if (!embs.some(Boolean)) { vacio = true; return false; }
    let q = null, Q = null;   // para ir delante: el contenido de antes va entre q y Q, así no le cambia nada al membrete
    for (let k = 0; k < idx.length; k++) {
      const m = embs[k === 0 ? 0 : embs.length - 1];
      if (!m) continue;
      const p = d.getPage(idx[k]), nombre = p.node.newXObject("NataMb", m.e.ref);
      const nuevo = d.context.register(d.context.stream(`q ${matrizMembrete(m.sp, p, pos).join(" ")} cm ${nombre} Do Q`));
      const crudo = p.node.get(N("Contents"));
      let viejos = [];
      if (crudo instanceof L.PDFRef) { const o = d.context.lookup(crudo); viejos = o instanceof L.PDFArray ? o.asArray() : [crudo]; }
      else if (crudo instanceof L.PDFArray) viejos = crudo.asArray();
      let lista;
      if (!viejos.length) lista = [nuevo];
      else if (delante) {
        if (!q) { q = d.context.register(d.context.stream("q")); Q = d.context.register(d.context.stream("Q")); }
        lista = [q, ...viejos, Q, nuevo];
      } else lista = [nuevo, ...viejos];
      p.node.set(N("Contents"), d.context.obj(lista));
    }
  });
  if (vacio) { aviso(t("mbVacio")); return; }
  if (!hecho) return;
  reg.uso = Date.now();
  try { await MbAlmacen.guardar(reg); await podarMembretes(); } catch (e) { /* sin almacenamiento: se pone igual, solo no se recuerda */ }
  pintarListasMb();
  if (!delante) aviso(t("hdAplicadoN", hecho.length) + " " + t("mbNotaDetras"));
}
