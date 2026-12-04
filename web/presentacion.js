// Nata PDF: modo presentación. Una página cada vez, lo más grande que quepa, a pantalla completa.
// - Pasar: flechas, Av/Re Pág, espacio, Intro, rueda del ratón, clic o toque en la mitad derecha/izquierda y deslizar el dedo.
//   Inicio/Fin = primera/última. Escape o atrás (Android) = salir y el visor se queda en la página a la que se llegó.
// - Se pinta con pdf.js en un canvas a la medida de la pantalla; la siguiente y la anterior se dejan preparadas.
// - Fondo claro como el resto de la app (oscuro si está puesta la hoja oscura). La cuenta «3 / 20» y el ✕ se esconden solos.
// - Solo PDF. Se carga después de adjuntos.js y antes de visorpc.js. Usa $, t, ic, aviso, AJ, esPdf y Plataforma.
"use strict";

const Presentacion = (() => {
  let caja = null, lienzo = null, cuenta = null;
  let pag = 0, total = 0, token = 0;
  let listos = new Map();          // página → {cv, w, h} ya pintada para la medida actual
  let medida = "";                 // «ancho×alto×ppp» con el que están pintadas las de listos
  let tOcultar = 0, toque = null, tRueda = 0;

  function abierta() { return !!caja; }

  function abrir() {
    if (caja || !Visor.abierto()) return;
    if (!esPdf || !Visor.documento()) { aviso(t("orgSoloPdf")); return; }
    total = Visor.total(); pag = Visor.pagina();
    caja = document.createElement("div");
    caja.id = "presenta";
    caja.className = AJ.hojaOscura ? "oscura" : "";
    caja.innerHTML = `<canvas></canvas><div class="pr-cuenta"></div>` +
      `<button class="pr-cerrar" type="button" title="${t("prSalir")}" aria-label="${t("prSalir")}">✕</button>`;
    lienzo = caja.querySelector("canvas"); cuenta = caja.querySelector(".pr-cuenta");
    caja.querySelector(".pr-cerrar").onclick = e => { e.stopPropagation(); cerrar(); };
    caja.addEventListener("pointerdown", alPulsar);
    caja.addEventListener("pointerup", alSoltar);
    caja.addEventListener("pointercancel", () => { toque = null; });
    caja.addEventListener("pointermove", () => mostrarControles());
    caja.addEventListener("wheel", alRueda, { passive: false });
    caja.addEventListener("contextmenu", e => e.preventDefault());
    document.body.appendChild(caja);
    document.addEventListener("keydown", alTecla, true);
    window.addEventListener("resize", alCambiarTam);
    document.addEventListener("fullscreenchange", alSalirCompleta);
    Plataforma.pantallaEncendida(true);
    Visor.fijar();   // el visor de detrás se agranda con la ventana: que no cambie de página
    Plataforma.pantallaCompleta(true);
    // móvil: si la página es apaisada (diapositivas), se tumba la pantalla; al salir vuelve a girar libre
    Visor.documento().getPage(pag + 1).then(p => { const v = p.getViewport({ scale: 1 }); if (caja && v.width > v.height) Plataforma.orientacion("horizontal"); }).catch(() => {});
    if (typeof contarUso === "function") contarUso("presentacion");
    mostrarControles();
    ir(pag);
  }

  function cerrar() {
    if (!caja) return;
    token++;
    document.removeEventListener("keydown", alTecla, true);
    window.removeEventListener("resize", alCambiarTam);
    document.removeEventListener("fullscreenchange", alSalirCompleta);
    clearTimeout(tOcultar);
    soltarTodas();
    caja.remove(); caja = lienzo = cuenta = null;
    // primero a la página a la que se llegó y se fija: la ventana cambia de tamaño después y no tiene que moverla
    if (Visor.abierto()) { Visor.irA(Math.min(pag, Visor.total() - 1)); Visor.fijar(); }
    Plataforma.pantallaCompleta(typeof completaDeseada === "function" && completaDeseada());   // si venía de pantalla completa (o F11), sigue así
    Plataforma.pantallaEncendida(!!AJ.pantalla);   // como estaba en el visor
    Plataforma.orientacion("libre");
  }

  // ---------------------------------------------------------------- pintar
  function claveMedida() { return caja.clientWidth + "x" + caja.clientHeight + "x" + dprLetra(); }

  function soltarTodas() { listos.forEach(o => { o.cv.width = 0; o.cv.height = 0; }); listos.clear(); }

  /** Pinta la página i en un canvas aparte a la medida de la pantalla (o lo devuelve si ya está). */
  async function preparar(i, tk) {
    if (listos.has(i)) return listos.get(i);
    const d = Visor.documento(); if (!d) return null;
    const page = await d.getPage(i + 1);
    if (tk !== token) return null;
    const W = caja.clientWidth, H = caja.clientHeight;
    const base = page.getViewport({ scale: 1 });
    const esc = Math.min(W / base.width, H / base.height);
    let f = Math.min(dprLetra(), 3);   // con la letra grande la página sale agrandada: más píxeles para que no quede borrosa
    while (f > 1 && base.width * esc * f * base.height * esc * f > 16e6) f -= 0.25;
    const vp = page.getViewport({ scale: esc * f });
    const cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(vp.width)); cv.height = Math.max(1, Math.round(vp.height));
    try { await page.render({ canvasContext: cv.getContext("2d", { alpha: false }), viewport: vp, background: "#fff" }).promise; }
    catch (e) { cv.width = 0; cv.height = 0; return null; }
    if (tk !== token) { cv.width = 0; cv.height = 0; return null; }
    const o = { cv, w: vp.width / f, h: vp.height / f };
    listos.set(i, o);
    return o;
  }

  async function ir(i) {
    if (!caja) return;
    pag = Math.max(0, Math.min(total - 1, i));
    cuenta.textContent = pag + 1 + " / " + total;
    const m = claveMedida();
    if (m !== medida) { soltarTodas(); medida = m; }
    const tk = ++token;
    const o = await preparar(pag, tk);
    if (!o || tk !== token || !caja) return;
    lienzo.width = o.cv.width; lienzo.height = o.cv.height;
    lienzo.getContext("2d", { alpha: false }).drawImage(o.cv, 0, 0);
    lienzo.style.width = o.w + "px"; lienzo.style.height = o.h + "px";
    // solo se guardan la actual y sus vecinas; se preparan la siguiente y la anterior
    listos.forEach((v, k) => { if (Math.abs(k - pag) > 1) { v.cv.width = 0; v.cv.height = 0; listos.delete(k); } });
    if (pag + 1 < total) await preparar(pag + 1, tk);
    if (tk === token && pag > 0) await preparar(pag - 1, tk);
  }

  // navegador: si se sale de la pantalla completa con su propio Escape, se sale también de la presentación
  function alSalirCompleta() { if (!document.fullscreenElement) { if (typeof ventanaCompleta !== "undefined") ventanaCompleta = false; cerrar(); if (typeof enCompleta !== "undefined" && enCompleta) pantallaCompletaVisor(false); } }

  let tTam = 0;
  function alCambiarTam() { clearTimeout(tTam); tTam = setTimeout(() => { if (caja) ir(pag); }, 150); }

  // ---------------------------------------------------------------- controles
  function mostrarControles() {
    if (!caja) return;
    caja.classList.add("ver");
    clearTimeout(tOcultar);
    tOcultar = setTimeout(() => { if (caja) caja.classList.remove("ver"); }, 2000);
  }

  function siguiente() { if (pag < total - 1) ir(pag + 1); }
  function anterior() { if (pag > 0) ir(pag - 1); }

  function alTecla(e) {
    e.stopPropagation();   // mientras se presenta, ningún atajo del visor (Ctrl+Z, buscar…) actúa por debajo
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    let hecho = true;
    if (k === "ArrowRight" || k === "ArrowDown" || k === "PageDown" || k === " " || k === "Enter" || k === "n") siguiente();
    else if (k === "ArrowLeft" || k === "ArrowUp" || k === "PageUp" || k === "Backspace" || k === "p") anterior();
    else if (k === "Home") ir(0);
    else if (k === "End") ir(total - 1);
    else if (k === "Escape" || k === "F5") cerrar();
    else hecho = false;
    if (hecho) e.preventDefault();
  }

  function alRueda(e) {
    e.preventDefault();
    if (Date.now() - tRueda < 250 || Math.abs(e.deltaY) < 4) return;   // un paso de rueda (o un gesto del touchpad) = una página
    tRueda = Date.now();
    (e.deltaY > 0 ? siguiente : anterior)();
  }

  function alPulsar(e) {
    if (e.target.closest(".pr-cerrar")) return;
    toque = { x: e.clientX, y: e.clientY, t: Date.now() };
  }
  function alSoltar(e) {
    if (!toque) return;
    const dx = e.clientX - toque.x, dy = e.clientY - toque.y;
    toque = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) { (dx < 0 ? siguiente : anterior)(); return; }   // deslizar
    if (Math.abs(dx) > 12 || Math.abs(dy) > 12) return;
    if (e.button !== undefined && e.button > 0) return;
    mostrarControles();
    (e.clientX < caja.clientWidth / 3 ? anterior : siguiente)();
  }

  return { abrir, cerrar, abierta };
})();
