// Nata PDF: «Poner imagen» (Anotar → Dibujar). Se elige una foto o un logo, sale en el recuadro arrastrable de firmar.js
// (moverla, agrandarla y girarla de 90 en 90) y con ✓ se escribe en el PDF con pdf-lib, en esa página o en el mismo sitio
// de todas, de las marcadas o de un rango. Las JPG van tal cual (idénticas al original), las PNG también, y lo demás
// (WebP, GIF, BMP, TIFF…) pasa a PNG con su transparencia; una HEIC se pasa antes a JPG.
// Las últimas 3 usadas y las favoritas (hasta 12) se guardan en IndexedDB, ya preparadas para el PDF, con una miniatura.
// Se carga después de paginas.js (campoCv, leerPaginas, enlazarPaginas, hdSub…) y de firmar.js (empezarColocar, conversorPagina).
"use strict";

const PI_CLAVE = "nata.ponerimg", PI_ULTIMAS = 3, PI_FAVORITAS = 12;
const PI_VISTA = 800, PI_MINI = 160;   // lado mayor de la vista previa del recuadro y de la miniatura de la lista

// ---------------------------------------------------------------- almacén (IndexedDB: localStorage se queda corto para fotos)
const PiAlmacen = (() => {
  let bd = null;
  function abrir() {
    if (bd) return bd;
    bd = new Promise((ok, mal) => {
      const r = indexedDB.open("nata-imagenes", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("imagenes", { keyPath: "id" });
      r.onsuccess = () => ok(r.result);
      r.onerror = () => { bd = null; mal(r.error); };
    });
    return bd;
  }
  async function hacer(modo, f) {
    const b = await abrir();
    return new Promise((ok, mal) => {
      const tx = b.transaction("imagenes", modo), st = tx.objectStore("imagenes"), r = f(st);
      tx.oncomplete = () => ok(r && r.result); tx.onerror = () => mal(tx.error);
    });
  }
  return {
    todas: () => hacer("readonly", st => st.getAll()).then(l => l || []),
    leer: id => hacer("readonly", st => st.get(id)),
    guardar: reg => hacer("readwrite", st => st.put(reg)),
    borrar: id => hacer("readwrite", st => st.delete(id))
  };
})();

/** Huella de los bytes (FNV-1a de 32 bits + largo) para no guardar dos veces la misma imagen. */
function huellaImg(b) {
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) { h ^= b[i]; h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16) + "-" + b.length;
}

function leerAjustesPi() { try { return { opac: "1", ...JSON.parse(localStorage.getItem(PI_CLAVE) || "{}") }; } catch (e) { return { opac: "1" }; } }
function guardarAjustesPi(a) { try { localStorage.setItem(PI_CLAVE, JSON.stringify(a)); } catch (e) { /* sin almacenamiento */ } }

// ---------------------------------------------------------------- preparar la imagen para el PDF
/** Bytes de cualquier imagen → {datos, png} listos para embedJpg/embedPng. Lanza Error("heicNo") o Error("formato"). */
async function prepararImagenPdf(bytes) {
  let tipo = Visor.tipoPorBytes(bytes);
  if (tipo === "heic") { bytes = await Plataforma.heicAJpeg(bytes); tipo = Visor.tipoPorBytes(bytes); }
  if (tipo === "tiff") { bytes = (await Imagenes.paginasTiff(bytes))[0].bytes; tipo = Visor.tipoPorBytes(bytes); }
  if (tipo === "png") return { datos: bytes, png: true };
  if (tipo === "jpg") return orientacionExif(bytes) === 1 ? { datos: bytes, png: false } : { datos: (await imagenPorCanvas(bytes)).bytes, png: false };
  // WebP, GIF, BMP…: lo que sepa pintar el motor web, a PNG con su transparencia
  let bmp;
  try { bmp = await createImageBitmap(new Blob([bytes])); } catch (e) { throw new Error("formato"); }
  const cv = document.createElement("canvas"); cv.width = bmp.width; cv.height = bmp.height;
  cv.getContext("2d").drawImage(bmp, 0, 0); bmp.close && bmp.close();
  const b = await aBlob(cv, "image/png"); soltar(cv);
  if (!b) throw new Error("formato");
  return { datos: await aBytesBlob(b), png: true };
}

/** Imagen ya preparada → {vista (dataURL ≤ 800 px), mini (dataURL ≤ 160 px), asp}. */
async function vistasImagen(datos, png) {
  const bmp = await createImageBitmap(new Blob([datos], { type: png ? "image/png" : "image/jpeg" }));
  const w = bmp.width, h = bmp.height;
  const hacer = lado => {
    const k = Math.min(1, lado / Math.max(w, h)), cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
    cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
    const url = cv.toDataURL(png ? "image/png" : "image/jpeg", 0.85); soltar(cv);
    return url;
  };
  const r = { vista: hacer(PI_VISTA), mini: hacer(PI_MINI), asp: w / h };
  bmp.close && bmp.close();
  return r;
}

/** Vista previa girada (90, 180 o 270 grados en el sentido de las agujas del reloj), guardada en el propio elemento. */
function vistaGirada(item) {
  if (!item.vistas) item.vistas = { 0: item.vista };
  if (item.vistas[item.giro]) return Promise.resolve(item.vistas[item.giro]);
  return new Promise(ok => {
    const im = new Image();
    im.onload = () => {
      const w = im.naturalWidth, h = im.naturalHeight, lado = item.giro % 180 !== 0, cv = document.createElement("canvas");
      cv.width = lado ? h : w; cv.height = lado ? w : h;
      const cx = cv.getContext("2d");
      cx.translate(cv.width / 2, cv.height / 2); cx.rotate(item.giro * Math.PI / 180); cx.drawImage(im, -w / 2, -h / 2);
      item.vistas[item.giro] = cv.toDataURL(item.png ? "image/png" : "image/jpeg", 0.85); soltar(cv);
      ok(item.vistas[item.giro]);
    };
    im.onerror = () => ok(item.vista);
    im.src = item.vista;
  });
}

// ---------------------------------------------------------------- la subvista de Anotar
function formularioPonerImagen(c) {
  const a = leerAjustesPi();
  c.insertAdjacentHTML("beforeend",
    hdSub("pi", "piTitulo") + `<p class="nota">${eh(t("piAyuda"))}</p>` +
    `<div class="org-fila"><button id="pi-elegir" class="primario">${eh(t("piElegir"))}</button></div>` +
    campoCv("pi-opac", "hdOpacidad", [["1", "100 %"], ["0.75", "75 %"], ["0.5", "50 %"], ["0.25", "25 %"]], a.opac) +
    campoCv("pi-pags", "piPonerEn", [["una", t("piUna")], ["todas", t("cvTodas")], ...(selOrg.size ? [["marcadas", t("cvMarcadas", selOrg.size)]] : []), ["rango", t("cvRango")]], "una") +
    `<input class="texto" id="pi-rango" type="text" placeholder="${eh(t("cvRangoPH"))}" hidden>` +
    hdTit("piFavoritas") + `<div id="pi-fav"></div>` +
    hdTit("piUltimas") + `<div id="pi-ult"></div>`);
  enlazarPaginas("pi");
  $("pi-opac").onchange = () => guardarAjustesPi({ ...leerAjustesPi(), opac: $("pi-opac").value });
  $("pi-elegir").onclick = elegirImagenPoner;
  pintarListasPi();
}

async function pintarListasPi() {
  let l;
  try { l = await PiAlmacen.todas(); } catch (e) { l = null; }
  const fav = $("pi-fav"), ult = $("pi-ult");
  if (!fav || !fav.isConnected) return;
  if (!l) { fav.innerHTML = ult.innerHTML = `<p class="nota">${eh(t("piSinAlmacen"))}</p>`; return; }
  const fila = r =>
    `<div class="org-fila fir-fila"><span class="fir-mini"><img alt="" src="${r.mini}"></span>` +
    `<button data-poner="${r.id}" class="primario">${eh(t("piPoner"))}</button>` +
    `<button data-fav="${r.id}" class="pi-peq pi-estrella${r.fav ? " este" : ""}" title="${eh(t(r.fav ? "piQuitarFav" : "piFav"))}" aria-label="${eh(t(r.fav ? "piQuitarFav" : "piFav"))}">${r.fav ? "★" : "☆"}</button>` +
    `<button data-borrar="${r.id}" class="peligro pi-peq" title="${eh(t("borrar"))}" aria-label="${eh(t("borrar"))}">✕</button></div>`;
  const favs = l.filter(r => r.fav).sort((x, y) => x.alta - y.alta), ults = l.filter(r => !r.fav).sort((x, y) => y.uso - x.uso);
  fav.innerHTML = favs.length ? favs.map(fila).join("") : `<p class="nota">${eh(t("piSinFav"))}</p>`;
  ult.innerHTML = ults.length ? ults.map(fila).join("") : `<p class="nota">${eh(t("piNinguna"))}</p>`;
  for (const cont of [fav, ult]) {
    cont.querySelectorAll("[data-poner]").forEach(b => b.onclick = async () => {
      const r = await PiAlmacen.leer(b.dataset.poner).catch(() => null);
      if (r) ponerImagenDe(r);
    });
    cont.querySelectorAll("[data-fav]").forEach(b => b.onclick = async () => {
      const r = await PiAlmacen.leer(b.dataset.fav).catch(() => null); if (!r) return;
      if (!r.fav && l.filter(x => x.fav).length >= PI_FAVORITAS) { aviso(t("piMaxFav", PI_FAVORITAS)); return; }
      r.fav = !r.fav; r.alta = Date.now();
      try { await PiAlmacen.guardar(r); await podarUltimas(); } catch (e) { /* sin almacenamiento */ }
      pintarListasPi();
    });
    cont.querySelectorAll("[data-borrar]").forEach(b => b.onclick = async () => {
      const r = l.find(x => x.id === b.dataset.borrar);
      if (!(await confirmarBorrar(t("cbImagen"), r && r.mini))) return;   // app.js
      try { await PiAlmacen.borrar(b.dataset.borrar); } catch (e) { /* sin almacenamiento */ }
      pintarListasPi();
    });
  }
}

/** Deja solo las 3 últimas que no son favoritas. */
async function podarUltimas() {
  const l = (await PiAlmacen.todas()).filter(r => !r.fav).sort((x, y) => y.uso - x.uso);
  for (const r of l.slice(PI_ULTIMAS)) await PiAlmacen.borrar(r.id);
}

async function elegirImagenPoner() {
  let el;
  try {
    const l = await Plataforma.elegirArchivos({ multiple: false, tipos: ["image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp", "image/tiff", "image/heic", "image/heif"] });
    el = l && l[0];
  } catch (e) { aviso(t("errAbrir")); return; }
  if (!el) return;
  let reg;
  try {
    const { datos, png } = await prepararImagenPdf(await leerRef(el));
    const v = await vistasImagen(datos, png);
    reg = { id: huellaImg(datos), datos, png, ...v, fav: false, alta: Date.now(), uso: Date.now() };
  } catch (e) { aviso(e && e.message === "heicNo" ? t("heicNo") : t("hdImgMal")); return; }
  try { const ya = await PiAlmacen.leer(reg.id); if (ya) reg.fav = ya.fav, reg.alta = ya.alta; } catch (e) { /* sin almacenamiento */ }
  ponerImagenDe(reg);
}

/** Recuerda la imagen como usada y empieza a colocarla (toque en la página → recuadro). */
async function ponerImagenDe(reg) {
  const modo = $("pi-pags") ? $("pi-pags").value : "una";
  let paginas = null;
  if (modo !== "una") {
    paginas = leerPaginas("pi");
    if (!paginas) return;
    if (!paginas.length) { aviso(t("hdNingunaPag")); return; }
  }
  reg.uso = Date.now();
  try { await PiAlmacen.guardar(reg); await podarUltimas(); } catch (e) { /* sin almacenamiento: se pone igual, solo no se recuerda */ }
  contarUso("ponerimg");
  empezarColocar({ tipo: "imagen", datos: reg.datos, png: reg.png, vista: reg.vista, asp: reg.asp, giro: 0,
    opac: +($("pi-opac") ? $("pi-opac").value : leerAjustesPi().opac) || 1, paginas });
}

// ---------------------------------------------------------------- recuadro (lo llama firmar.js)
/** Gira 90° el recuadro de la imagen en el sentido de las agujas del reloj, sin moverle el centro. */
async function girarCajaImagen() {
  const g = caja && Visor.geomPagina(caja.pag); if (!g) return;
  const W = g.el.offsetWidth, H = g.el.offsetHeight, it = caja.item;
  it.giro = (it.giro + 90) % 360;
  caja.asp = it.asp = 1 / caja.asp;
  const cx = (caja.fx + caja.fw / 2) * W, cy = (caja.fy + caja.fh / 2) * H;
  let w = caja.fh * H, h = caja.fw * W;
  const k = Math.min(1, W / w, H / h); w *= k; h *= k;
  caja.fw = w / W; caja.fh = h / H;
  caja.fx = Math.min(Math.max(0, cx / W - caja.fw / 2), 1 - caja.fw);
  caja.fy = Math.min(Math.max(0, cy / H - caja.fh / 2), 1 - caja.fh);
  colocarCaja();
  const src = await vistaGirada(it), img = caja && caja.el.querySelector(".fir-cont img");
  if (img && caja.item === it) img.src = src;
}

/** Escribe la imagen en la página donde se colocó o, en el mismo sitio (en proporción), en las páginas elegidas. */
async function fijarImagenPag(d, L, item, pag, fx, fy, fw) {
  let img;
  try { img = item.png ? await d.embedPng(item.datos) : await d.embedJpg(item.datos); } catch (e) { aviso(t("hdImgMal")); return false; }
  const r = item.giro, idx = item.paginas || [pag];
  for (const i of idx) {
    const p = d.getPage(i), { aPdf, vw, vh, giro } = conversorPagina(p);
    let w = fw * vw, h = w / item.asp;                       // recuadro tal como se ve
    if (h > vh) { h = vh; w = h * item.asp; }
    if (w > vw) { w = vw; h = w / item.asp; }
    const u = Math.min(Math.max(0, fx * vw), vw - w), v = Math.min(Math.max(0, fy * vh), vh - h);
    // esquina de la imagen que pdf-lib toma de origen (la de abajo a la izquierda de la imagen sin girar), tal como se ve
    const [ou, ov] = r === 90 ? [u, v] : r === 180 ? [u + w, v] : r === 270 ? [u + w, v + h] : [u, v + h];
    const [x, y] = aPdf(ou, ov), lado = r % 180 !== 0;
    const op = { x, y, width: lado ? h : w, height: lado ? w : h, rotate: L.degrees(giro - r) };
    if (item.opac < 1) op.opacity = item.opac;
    p.drawImage(img, op);
  }
  item.hechas = idx.length;
}
