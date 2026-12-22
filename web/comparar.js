// Nata PDF: «Comparar con otro PDF». Pantalla completa encima del visor que enseña qué cambia entre el documento abierto (A) y otro PDF (B).
// Dos modos: «Texto» (una columna con palabras añadidas en verde y quitadas en rojo) y «Lado a lado» (las páginas dibujadas con pdf.js,
// desplazamiento a la par y recuadros sobre las palabras que cambian). Se empareja la página i de A con la i de B. Solo mira:
// no toca bytesDoc ni el historial de deshacer. Se abre desde la bandeja de Organizar; se carga después de formularios.js.
"use strict";

const CMP_MAX_CELDAS = 4e6;   // tope de la tabla del diff por página (n·m); si se pasa, lo del medio se da por cambiado
let cmp = null;               // estado de la comparación abierta: {A, B, pags, cambian, modo, ...}

/** Devuelve true si la pantalla de comparar está abierta (lo usa window.atras para cerrarla con Escape / atrás). */
function compararAbierto() { return !!cmp; }

/** Saca las palabras de una página con su caja en el espacio de la vista: [{w, x, y, ancho, alto}] (px a escala 1). */
async function palabrasPagina(page) {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const out = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue;
    const [a, b, , , e, f] = it.transform, h = Math.hypot(a, b) || 1, ux = a / h, uy = b / h;
    const largo = it.width || 0, alto = (it.height || h) * 1.2, n = it.str.length;
    for (const m of it.str.matchAll(/\S+/g)) {
      const off = largo * m.index / n, wl = largo * m[0].length / n;
      const x0 = e + ux * off + uy * alto * 0.17, y0 = f + uy * off - ux * alto * 0.17;   // un poco por debajo de la línea base
      const p0 = vp.convertToViewportPoint(x0, y0), p1 = vp.convertToViewportPoint(x0 + ux * wl - uy * alto, y0 + uy * wl + ux * alto);
      out.push({ w: m[0], x: Math.min(p0[0], p1[0]), y: Math.min(p0[1], p1[1]), ancho: Math.abs(p1[0] - p0[0]), alto: Math.abs(p1[1] - p0[1]) });
    }
  }
  return out;
}

/** Diff por palabras (LCS). Devuelve [{t: "=" | "-" | "+", i, j}] (i índice en a, j índice en b). */
function diffPalabras(a, b) {
  const ops = [];
  let ini = 0;
  while (ini < a.length && ini < b.length && a[ini] === b[ini]) { ops.push({ t: "=", i: ini, j: ini }); ini++; }
  let fa = a.length, fb = b.length;
  while (fa > ini && fb > ini && a[fa - 1] === b[fb - 1]) { fa--; fb--; }
  const n = fa - ini, m = fb - ini;
  if (n * m > CMP_MAX_CELDAS) {   // página enorme: no se calcula, todo lo del medio cuenta como cambiado
    for (let i = ini; i < fa; i++) ops.push({ t: "-", i, j: -1 });
    for (let j = ini; j < fb; j++) ops.push({ t: "+", i: -1, j });
  } else {
    const L = new Uint16Array((n + 1) * (m + 1)), W = m + 1;
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
      L[i * W + j] = a[ini + i] === b[ini + j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[ini + i] === b[ini + j]) { ops.push({ t: "=", i: ini + i, j: ini + j }); i++; j++; }
      else if (j >= m || (i < n && L[(i + 1) * W + j] >= L[i * W + j + 1])) { ops.push({ t: "-", i: ini + i, j: -1 }); i++; }
      else { ops.push({ t: "+", i: -1, j: ini + j }); j++; }
    }
  }
  for (let k = 0; k < a.length - fa; k++) ops.push({ t: "=", i: fa + k, j: fb + k });
  return ops;
}

/** Elige el segundo PDF, lo abre con pdf.js y enseña la pantalla. */
async function compararConOtro() {
  if (cmp) return;
  const A = Visor.documento();
  if (!A) { aviso(t("cmpSoloPdf")); return; }
  let elegido;
  try { const l = await Plataforma.elegirArchivos({ multiple: false, tipos: ["application/pdf"] }); elegido = l && l[0]; }   // el mismo camino que «Intercalar»
  catch (e) { aviso(t("errAbrir")); return; }
  if (!elegido) return;
  let B;
  try {
    const bytes = await bytesSinClave(await leerRef(elegido), elegido.nombre);   // proteger.js: pide la contraseña si la tiene (en el PC)
    const pdfjs = await import("./vendor/pdfjs/pdf.min.mjs");
    B = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false,
      ...(location.protocol === "tauri:" ? { isOffscreenCanvasSupported: false, CanvasFactory: FabricaLienzos } : {}), // Linux/Mac (WebKit): mismo arreglo de imágenes que el visor
      cMapUrl: new URL("vendor/pdfjs/cmaps/", document.baseURI).href, cMapPacked: true,
      standardFontDataUrl: new URL("vendor/pdfjs/standard_fonts/", document.baseURI).href }).promise;
  } catch (e) { aviso(t("cmpNoAbre")); return; }
  contarUso("comparar");
  const ov = document.createElement("div");
  ov.id = "comparar"; ov.className = "cmp";
  ov.innerHTML = `<div class="cmp-cab"><button class="flecha-atras" id="cmp-volver">${eh(t("volver"))}</button><b class="cmp-tit">${eh(t("cmpTitulo"))}</b>` +
    `<div class="cmp-modo"><button data-m="texto" class="on">${eh(t("cmpTexto"))}</button><button data-m="lado">${eh(t("cmpLado"))}</button></div></div>` +
    `<div class="cmp-info" id="cmp-info"></div><div class="cmp-lista" id="cmp-lista"></div>` +
    `<div class="cmp-texto" id="cmp-texto"></div>` +
    `<div class="cmp-lado" id="cmp-lado" hidden><div class="cmp-panel" id="cmp-a"></div><div class="cmp-panel" id="cmp-b"></div></div>`;
  document.body.appendChild(ov);
  cmp = { A, B, nombreA: (typeof doc !== "undefined" && doc && doc.nombre) || "A", nombreB: elegido.nombre || "B", modo: "texto", ladoListo: false };
  $("cmp-volver").onclick = cerrarComparar;
  ov.querySelectorAll(".cmp-modo button").forEach(bt => { bt.onclick = () => ponerModoCmp(bt.dataset.m); });
  $("cmp-info").textContent = t("cmpComparando");
  try { await analizarComparacion(); } catch (e) { cerrarComparar(); aviso(t("cmpError")); return; }
  if (!cmp) return;
  pintarResumenCmp(); pintarTextoCmp(); pintarListaCmp();
}

function cerrarComparar() {
  const ov = $("comparar"); if (ov) ov.remove();
  if (cmp && cmp.obs) cmp.obs.disconnect();
  if (cmp && cmp.B) cmp.B.destroy();
  cmp = null;
}

/** Saca palabras de las dos y calcula el diff de cada página emparejada. */
async function analizarComparacion() {
  const nA = cmp.A.numPages, nB = cmp.B.numPages, n = Math.max(nA, nB);
  cmp.pags = []; cmp.hayTexto = false;
  for (let i = 0; i < n; i++) {
    const pa = i < nA ? await cmp.A.getPage(i + 1) : null, pb = i < nB ? await cmp.B.getPage(i + 1) : null;
    const wa = pa ? await palabrasPagina(pa) : [], wb = pb ? await palabrasPagina(pb) : [];
    if (wa.length || wb.length) cmp.hayTexto = true;
    const ops = diffPalabras(wa.map(x => x.w), wb.map(x => x.w));
    const cambia = !pa || !pb || ops.some(o => o.t !== "=");
    cmp.pags.push({ pa, pb, wa, wb, ops, cambia });
    if (!cmp) return;
  }
  cmp.cambian = cmp.pags.map((p, i) => (p.cambia ? i : -1)).filter(i => i >= 0);
}

function pintarResumenCmp() {
  const nA = cmp.A.numPages, nB = cmp.B.numPages;
  let s = cmp.cambian.length ? t("cmpCambian", cmp.cambian.length) : t("cmpIguales");
  if (nA !== nB) s = t("cmpDistinto", nA, nB) + " " + s;
  $("cmp-info").textContent = s;
}
function pintarListaCmp() {
  const c = $("cmp-lista");
  c.innerHTML = cmp.cambian.map(i => `<button data-p="${i}">${eh(t("cmpPagina", i + 1))}</button>`).join("");
  c.hidden = !cmp.cambian.length;
  c.querySelectorAll("button").forEach(bt => { bt.onclick = () => saltarCmp(+bt.dataset.p); });
}

function pintarTextoCmp() {
  const c = $("cmp-texto");
  if (!cmp.hayTexto) { c.innerHTML = `<p class="nota">${eh(t("cmpSinTexto"))}</p>`; return; }
  c.innerHTML = cmp.pags.map((p, i) => {
    let cuerpo;
    if (!p.pa || !p.pb) cuerpo = `<p class="cmp-aviso">${eh(t(p.pa ? "cmpSoloA" : "cmpSoloB"))}</p>`;
    cuerpo = (cuerpo || "") + (p.ops.length ? `<p class="cmp-p">${p.ops.map(o =>
      o.t === "=" ? eh(p.wa[o.i].w) : o.t === "-" ? `<del class="cmp-menos">${eh(p.wa[o.i].w)}</del>` : `<ins class="cmp-mas">${eh(p.wb[o.j].w)}</ins>`).join(" ")}</p>`
      : `<p class="nota">${eh(t("cmpPagSinTexto"))}</p>`);
    return `<section data-p="${i}" class="${p.cambia ? "cambia" : ""}"><h4>${eh(t("cmpPagina", i + 1))}</h4>${cuerpo}</section>`;
  }).join("");
}

function ponerModoCmp(m) {
  cmp.modo = m;
  document.querySelectorAll("#comparar .cmp-modo button").forEach(bt => bt.classList.toggle("on", bt.dataset.m === m));
  $("cmp-texto").hidden = m !== "texto"; $("cmp-lado").hidden = m !== "lado";
  if (m === "lado" && !cmp.ladoListo) { cmp.ladoListo = true; pintarLadoCmp(); }
}

function saltarCmp(i) {
  if (cmp.modo === "texto") {
    const s = document.querySelector(`#cmp-texto section[data-p="${i}"]`);
    if (s) $("cmp-texto").scrollTo({ top: s.offsetTop - 6 });
  } else {
    const e = $("cmp-a").children[i + 1];   // el primer hijo es la etiqueta del panel
    if (e) $("cmp-a").scrollTop = e.offsetTop - 30;
  }
}

/** Dibuja los dos paneles con las páginas (a lazo, al acercarse) y los recuadros de lo que cambia. */
function pintarLadoCmp() {
  const paneles = [["cmp-a", "pa", "wa", cmp.nombreA, "menos"], ["cmp-b", "pb", "wb", cmp.nombreB, "mas"]];
  const dpr = window.devicePixelRatio || 1;
  cmp.obs = new IntersectionObserver(es => es.forEach(en => {
    if (!en.isIntersecting) return;
    const el = en.target; cmp.obs.unobserve(el);
    const pg = el._pg, cv = document.createElement("canvas"), vp = pg.getViewport({ scale: el._esc * dpr });
    cv.width = Math.round(vp.width); cv.height = Math.round(vp.height); cv.style.width = "100%"; cv.style.height = "100%";
    el.insertBefore(cv, el.firstChild);
    pg.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise.catch(() => {});
  }), { root: null, rootMargin: "600px 0px" });
  paneles.forEach(([id, kp, kw, nombre, clase], lado) => {
    const pan = $(id), ancho = Math.max(120, pan.clientWidth - 20), otro = paneles[1 - lado][1];
    pan.innerHTML = `<div class="cmp-etiq">${eh((lado ? "B · " : "A · ") + nombre)}</div>`;
    cmp.pags.forEach((p, i) => {
      const pg = p[kp], d = document.createElement("div");
      d.className = "cmp-pag";
      if (!pg) {   // esta página no existe en este documento: hueco del tamaño de la otra
        const vo = p[otro].getViewport({ scale: 1 });
        d.classList.add("falta"); d.style.width = ancho + "px"; d.style.height = Math.round(ancho * vo.height / vo.width) + "px";
        d.innerHTML = `<span>${eh(t("cmpNoHay"))}</span>`;
      } else {
        const v1 = pg.getViewport({ scale: 1 }), esc = ancho / v1.width;
        d.style.width = ancho + "px"; d.style.height = Math.round(v1.height * esc) + "px";
        d._pg = pg; d._esc = esc;
        const marcar = w => { const r = document.createElement("i"); r.className = "cmp-" + clase;
          r.style.cssText = `left:${w.x * esc}px;top:${w.y * esc}px;width:${w.ancho * esc}px;height:${w.alto * esc}px`; d.appendChild(r); };
        if (!p[otro]) d.classList.add("toda-" + clase);   // la otra no tiene esta página: entera añadida/quitada
        else p.ops.forEach(o => { if (o.t === (lado ? "+" : "-")) marcar(p[kw][lado ? o.j : o.i]); });
        cmp.obs.observe(d);
      }
      const num = document.createElement("small"); num.textContent = i + 1; d.appendChild(num);
      pan.appendChild(d);
    });
  });
  // desplazamiento a la par: página + fracción dentro de ella; «mudo» evita que el movimiento forzado rebote
  const A = $("cmp-a"), B = $("cmp-b");
  const pos = pan => { const h = [...pan.children].slice(1); let k = 0; while (k + 1 < h.length && h[k + 1].offsetTop <= pan.scrollTop + 1) k++;
    return [k, (pan.scrollTop - h[k].offsetTop) / (h[k].offsetHeight || 1)]; };
  const poner = (pan, k, f) => { const h = pan.children[k + 1]; if (h) pan.scrollTop = h.offsetTop + f * h.offsetHeight; };
  let mudo = null;
  [[A, B], [B, A]].forEach(([o, d]) => o.addEventListener("scroll", () => {
    if (mudo === o) { mudo = null; return; }
    const [k, f] = pos(o), antes = d.scrollTop; mudo = d; poner(d, k, f);
    if (d.scrollTop === antes) mudo = null;   // no se movió: no habrá evento que apagar
  }, { passive: true }));
}
