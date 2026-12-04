// Nata PDF: modo lectura (solo en el móvil, diseño estrecho). El texto del PDF se recoloca en párrafos con letra grande
// y se puede leer en voz alta con el motor de voz del sistema (Plataforma.voz).
// - Se saca el texto con pdf.js (getTextContent), página a página sin bloquear: primero desde la página actual hasta el final
//   y después las anteriores (se añaden por arriba sin mover lo que se está leyendo).
// - Líneas → párrafos: se agrupa por posición; nuevo párrafo si la separación vertical es claramente mayor, si hay sangría
//   o si la línea anterior acaba una frase y se queda corta; las palabras partidas con guion a final de línea se unen;
//   la letra claramente más grande es un título. No se unen párrafos entre páginas ni se ordenan columnas (orden del PDF).
// - Voz: párrafo a párrafo; el que suena se resalta y se desplaza a la vista; tocar uno salta a él; Pausa recuerda dónde se quedó.
// - Al salir, el visor se queda en la página que se estaba leyendo (o la primera que se ve).
// - Solo PDF y solo móvil. Se carga después de presentacion.js. Usa $, t, ic, aviso, AJ, esPdf, esAncho y Plataforma.
"use strict";

const Lectura = (() => {
  const TAMS = [16, 18, 20, 22, 24, 28, 32, 36];   // tamaños de letra (px) de A− / A+ y de Ajustes
  let caja = null, cuerpo = null, texto = null, btnLeer = null;
  let doc = null, total = 0, token = 0;
  let actual = null;          // párrafo (elemento) que se lee o desde el que se seguirá
  let leyendo = false, tokenVoz = 0;
  let cargaFin = true;        // ya está todo el texto sacado (o se ha parado la carga)
  let sinTexto = 0, hayTexto = false, idiomaDoc = null;
  const tamCuerpo = new Map();   // tamaño de letra del PDF (redondeado) → caracteres: el más habitual es el cuerpo

  function abierta() { return !!caja; }

  const tamLetra = () => { const n = parseInt(AJ.lecturaLetra, 10); return TAMS.includes(n) ? n : 20; };
  const oscuro = () => AJ.hojaOscura || document.documentElement.dataset.tema === "oscuro";

  function abrir() {
    if (caja || !Visor.abierto() || esAncho()) return;
    if (!esPdf || !Visor.documento()) { aviso(t("orgSoloPdf")); return; }
    doc = Visor.documento(); total = Visor.total();
    const pag0 = Visor.pagina();
    tamCuerpo.clear(); sinTexto = 0; hayTexto = false; cargaFin = false; actual = null; leyendo = false; idiomaDoc = null;
    caja = document.createElement("div");
    caja.id = "lectura";
    caja.className = oscuro() ? "oscura" : "";
    const play = `<svg viewBox="0 0 24 24" aria-hidden="true"><path class="lec-play" d="M7,4.5 L19,12 L7,19.5 Z"/><path class="lec-pausa" d="M7,5 V19 M17,5 V19"/></svg>`;
    caja.innerHTML =
      `<div class="lec-barra"><button type="button" class="flecha-atras lec-atras" title="${t("lecSalir")}" aria-label="${t("lecSalir")}"></button>` +
      `<span class="lec-esp"></span>` +
      `<button type="button" class="lec-menos" title="${t("lecMenos")}" aria-label="${t("lecMenos")}">A−</button>` +
      `<button type="button" class="lec-mas" title="${t("lecMas")}" aria-label="${t("lecMas")}">A+</button>` +
      `<button type="button" class="lec-parar" title="${t("lecParar")}" aria-label="${t("lecParar")}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg></button>` +
      `<button type="button" class="lec-leer" title="${t("lecLeer")}" aria-label="${t("lecLeer")}">${play}</button></div>` +
      `<div class="lec-cuerpo"><div class="lec-texto"></div><p class="lec-estado">${t("lecCargando")}</p></div>`;
    cuerpo = caja.querySelector(".lec-cuerpo"); texto = caja.querySelector(".lec-texto"); btnLeer = caja.querySelector(".lec-leer");
    caja.querySelector(".lec-atras").onclick = cerrar;
    caja.querySelector(".lec-menos").onclick = () => cambiarTam(-1);
    caja.querySelector(".lec-mas").onclick = () => cambiarTam(1);
    caja.querySelector(".lec-parar").onclick = parar;
    btnLeer.onclick = alLeer;
    if (!Plataforma.voz.disponible()) { btnLeer.hidden = true; caja.querySelector(".lec-parar").hidden = true; }
    texto.addEventListener("click", alToque);
    caja.style.setProperty("--lec-tam", tamLetra() + "px");
    document.body.appendChild(caja);
    document.addEventListener("keydown", alTecla, true);
    if (typeof contarUso === "function") contarUso("lectura");
    Visor.fijar();
    cargar(pag0, ++token);
    // el idioma de la voz: el del documento si lo trae en sus metadatos (dc:language)
    doc.getMetadata().then(m => { const l = m && m.metadata && m.metadata.get && m.metadata.get("dc:language"); if (/^[a-z]{2,3}([-_][A-Za-z]{2,4})?$/.test(l || "")) idiomaDoc = l.replace("_", "-"); }).catch(() => {});
  }

  function cerrar() {
    if (!caja) return;
    token++; tokenVoz++;
    const pag = paginaVisible();
    Plataforma.voz.parar();
    document.removeEventListener("keydown", alTecla, true);
    caja.remove(); caja = cuerpo = texto = btnLeer = null; actual = null; leyendo = false; doc = null;
    Plataforma.pantallaEncendida(!!AJ.pantalla);
    if (Visor.abierto() && pag != null) { Visor.irA(Math.min(pag, Visor.total() - 1)); Visor.fijar(); }
  }

  /** Página (0…) del párrafo que se lee o, si no se lee, del primero que se ve. */
  function paginaVisible() {
    const p = leyendo && actual ? actual : primeroVisible();
    return p ? parseInt(p.dataset.pag, 10) : null;
  }
  function parrafos() { return texto ? Array.from(texto.querySelectorAll("[data-p]")) : []; }
  function primeroVisible() {
    const tope = cuerpo.getBoundingClientRect().top + 4;
    return parrafos().find(p => p.getBoundingClientRect().bottom > tope) || null;
  }

  // ---------------------------------------------------------------- texto
  /** Carga desde la página pag0 hasta el final y luego las anteriores; cede el hilo entre páginas. */
  async function cargar(pag0, tk) {
    const orden = [];
    for (let i = pag0; i < total; i++) orden.push([i, false]);
    for (let i = pag0 - 1; i >= 0; i--) orden.push([i, true]);
    for (const [i, antes] of orden) {
      if (tk !== token) return;
      let ps = [];
      try { ps = await paginaAParrafos(i); } catch (e) { ps = []; }
      if (tk !== token) return;
      if (ps.length) hayTexto = true; else sinTexto++;
      if (!hayTexto && sinTexto >= 10) break;   // diez páginas seguidas sin texto: escaneado, no se sigue
      if (ps.length) añadirPagina(i, ps, antes);
      await new Promise(r => setTimeout(r, 0));
    }
    if (tk !== token) return;
    cargaFin = true;
    caja.querySelector(".lec-estado").textContent = hayTexto ? "" : t("lecSinTexto");
    if (hayTexto) caja.querySelector(".lec-estado").hidden = true;
  }

  function añadirPagina(i, ps, antes) {
    const div = document.createElement("div");
    div.className = "lec-pag";
    const sep = document.createElement("div");
    sep.className = "lec-sep"; sep.textContent = t("lecPagina", i + 1);
    div.appendChild(sep);
    for (const p of ps) {
      const e = document.createElement(p.titulo ? "h2" : "p");
      e.textContent = p.txt; e.dataset.p = "1"; e.dataset.pag = i;
      div.appendChild(e);
    }
    if (antes) {   // por arriba: se compensa el scroll para que lo que se ve no se mueva
      const h0 = cuerpo.scrollHeight;
      texto.insertBefore(div, texto.firstChild);
      cuerpo.scrollTop += cuerpo.scrollHeight - h0;
    } else texto.appendChild(div);
    const est = caja.querySelector(".lec-estado");
    if (est && hayTexto) est.hidden = true;
  }

  const redond = n => Math.round(n * 2) / 2;
  function cuerpoTam() { let mejor = 0, tam = 10; tamCuerpo.forEach((c, k) => { if (c > mejor) { mejor = c; tam = k; } }); return tam; }
  const mediana = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

  /** Sale del getTextContent de una página: líneas (por posición) y de ahí los párrafos [{txt, titulo}]. */
  async function paginaAParrafos(i) {
    const page = await doc.getPage(i + 1);
    const c = await page.getTextContent();
    page.cleanup();
    // 1) líneas: elementos seguidos sobre la misma línea base
    const lineas = [];
    let L = null, ult = null;
    for (const it of c.items) {
      if (typeof it.str !== "string" || !it.transform) continue;
      const tam = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10;
      const x = it.transform[4], y = it.transform[5];
      if (!it.str.trim() && !L) continue;
      const nueva = !L || Math.abs(y - L.y) > 0.3 * Math.max(tam, L.tam) || x < ult.x - 2 * tam;
      if (nueva) { L = { txt: "", x, y, tam: 0, car: 0, xFin: x }; lineas.push(L); ult = null; }
      if (ult) {
        const hueco = x - (ult.x + ult.w);
        if (hueco > tam * 0.2 && !/\s$/.test(L.txt) && !/^\s/.test(it.str)) L.txt += " ";
      }
      L.txt += it.str;
      const n = it.str.trim().length;
      if (n) { L.car += n; L.tam = Math.max(L.tam, tam); const k = redond(tam); tamCuerpo.set(k, (tamCuerpo.get(k) || 0) + n); }
      ult = { x, w: it.width || 0 };
      L.xFin = x + (it.width || 0);
    }
    const ls = lineas.map(l => ({ ...l, txt: l.txt.replace(/\s+/g, " ").trim() })).filter(l => l.txt);
    if (!ls.length) return [];
    // 2) medidas de la página
    const cuerpoT = cuerpoTam();
    const gaps = [];
    for (let k = 1; k < ls.length; k++) { const g = ls[k - 1].y - ls[k].y; if (g > 0 && g < 3 * ls[k].tam) gaps.push(g); }
    const tipico = mediana(gaps) || cuerpoT * 1.2;
    const largas = ls.filter(l => l.txt.length > 30);
    const margen = Math.min(...(largas.length ? largas : ls).map(l => l.x));
    const derecha = Math.max(...ls.map(l => l.xFin));
    const esTitulo = l => l.tam >= cuerpoT * 1.2 && l.txt.length < 200;
    // 3) párrafos
    const ps = [];
    let cur = null, prev = null;
    for (const l of ls) {
      const tit = esTitulo(l);
      let corta = false;
      if (cur && !cur.titulo && !tit && prev) {
        const gap = prev.y - l.y;
        const sangria = l.x > margen + l.tam * 0.8 && l.x < margen + l.tam * 4 && prev.x <= margen + l.tam * 0.3;
        const finFrase = /[.!?:»"”)]$/.test(prev.txt) && prev.xFin < margen + (derecha - margen) * 0.75;
        corta = gap > tipico * 1.45 || sangria || finFrase;
      }
      const sigue = cur && cur.titulo === tit && !corta && (!tit || Math.abs(cur.tam - l.tam) < 0.5);
      if (sigue) {
        // palabra partida con guion a final de línea → se une sin espacio (si sigue en minúscula)
        if (/[\p{L}]-$/u.test(cur.txt) && /^\p{Ll}/u.test(l.txt)) cur.txt = cur.txt.slice(0, -1) + l.txt;
        else cur.txt += " " + l.txt;
      } else { cur = { txt: l.txt, titulo: tit, tam: l.tam }; ps.push(cur); }
      prev = l;
    }
    return ps;
  }

  // ---------------------------------------------------------------- aspecto
  function cambiarTam(d) {
    const k = Math.max(0, Math.min(TAMS.length - 1, TAMS.indexOf(tamLetra()) + d));
    if (TAMS[k] === tamLetra()) return;
    const ref = leyendo && actual ? actual : primeroVisible();
    const desde = ref ? ref.getBoundingClientRect().top : 0;
    AJ.lecturaLetra = String(TAMS[k]); guardarAjustes();
    caja.style.setProperty("--lec-tam", TAMS[k] + "px");
    if (ref) cuerpo.scrollTop += ref.getBoundingClientRect().top - desde;   // el mismo párrafo se queda donde estaba
  }

  function alTecla(e) {
    e.stopPropagation();
    if (e.key === "Escape") { cerrar(); e.preventDefault(); }
  }

  // ---------------------------------------------------------------- voz
  function pintarBoton() {
    if (!btnLeer) return;
    btnLeer.classList.toggle("sonando", leyendo);
    const tx = t(leyendo ? "lecPausa" : "lecLeer");
    btnLeer.title = tx; btnLeer.setAttribute("aria-label", tx);
  }
  function resaltar(p) {
    caja.querySelectorAll(".lec-ahora").forEach(e => e.classList.remove("lec-ahora"));
    if (!p) return;
    p.classList.add("lec-ahora");
    const r = p.getBoundingClientRect(), c = cuerpo.getBoundingClientRect();
    if (r.top < c.top + 8 || r.bottom > c.bottom - 8) cuerpo.scrollTop += r.top - c.top - c.height * 0.2;
  }

  function alLeer() {
    if (leyendo) { pausar(); return; }
    if (!actual || !texto.contains(actual)) actual = primeroVisible() || parrafos()[0];
    if (!actual) { aviso(t(cargaFin ? "lecSinTexto" : "lecCargando")); return; }
    leer();
  }
  function pausar() {
    tokenVoz++; leyendo = false; Plataforma.voz.parar(); pintarBoton();
    Plataforma.pantallaEncendida(!!AJ.pantalla);
  }
  function parar() {
    pausar(); actual = null; if (caja) resaltar(null);
  }
  /** Tocar un párrafo: si se está leyendo, se salta a él; si no, es desde donde empezará la lectura. */
  function alToque(e) {
    const p = e.target.closest("[data-p]");
    if (!p) return;
    actual = p; resaltar(null); p.classList.add("lec-ahora");
    if (leyendo) { tokenVoz++; Plataforma.voz.parar(); leer(); }
  }

  const sig = p => { const l = parrafos(), k = l.indexOf(p); return k >= 0 ? l[k + 1] || null : null; };

  /** Trozos de como mucho ~3000 caracteres, cortados en un punto (el motor de voz de Android rechaza textos muy largos). */
  function trozos(s) {
    const r = [];
    while (s.length > 3000) {
      let k = s.lastIndexOf(". ", 3000); if (k < 1000) k = s.lastIndexOf(" ", 3000); if (k < 1) k = 3000;
      r.push(s.slice(0, k + 1)); s = s.slice(k + 1).trim();
    }
    if (s) r.push(s);
    return r;
  }

  async function leer() {
    const tk = ++tokenVoz;
    leyendo = true; pintarBoton();
    Plataforma.pantallaEncendida(true);
    const idioma = idiomaDoc || (typeof LOCALE === "function" ? LOCALE() : "es");
    const velocidad = parseFloat(AJ.vozVelocidad) || 1;
    try {
      while (tk === tokenVoz && actual) {
        resaltar(actual);
        for (const tr of trozos(actual.textContent)) {
          if (tk !== tokenVoz) return;
          await Plataforma.voz.hablar(tr, { idioma, velocidad });
        }
        if (tk !== tokenVoz) return;
        let s = sig(actual);
        while (!s && !cargaFin && tk === tokenVoz) { await new Promise(r => setTimeout(r, 200)); s = sig(actual); }   // aún se está sacando el texto
        if (tk !== tokenVoz) return;
        if (!s) break;
        actual = s;
      }
    } catch (e) {
      if (tk !== tokenVoz) return;
      aviso(t(e.message === "idioma" ? "lecVozIdioma" : e.message === "motor" ? "lecVozMotor" : "lecVozError"));
    }
    if (tk === tokenVoz) {   // se acabó el texto (o falló): vuelve al principio de la lectura
      leyendo = false; pintarBoton(); Plataforma.pantallaEncendida(!!AJ.pantalla);
      if (actual && !sig(actual) && cargaFin) { resaltar(null); actual = null; }
    }
  }

  return { abrir, cerrar, abierta, TAMS };
})();
