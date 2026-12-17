// Nata PDF: todo con el teclado (0.8). Ideas sacadas de zathura, sioyek, Vimium, el visor de PDF de Firefox y Acrobat (F6).
//  1. Tab / Mayús+Tab (y F6) saltan de ZONA en zona: pestañas, cabecera, fila de herramientas, miniaturas, documento, barrita,
//     pastillas, panel y columna de iconos. Dentro de una barra se va con las flechas; en un panel con formulario, Tab va campo a campo
//     y al llegar al final pasa a la zona siguiente. Con una ventana encima (diálogo, Ajustes, paleta…) Tab da vueltas solo dentro de ella.
//  2. F = letras: sale una letra (o dos) encima de cada botón que se ve; al escribirla se pulsa (como Vimium o el «f» de zathura).
//  3. Teclas sueltas en el documento: J/K, N/P, G, A/E, +/−/0, 1…7 (barrita), /, I, M y ' (sitios recordados), S (anotaciones), F7 (cursor).
//  4. Cursor de texto (F7): seleccionar texto con flechas y Mayús, y resaltar/subrayar/tachar/copiar sin ratón.
//  5. Organizar páginas: flechas, Espacio marca, Ctrl+flechas mueve, R gira, Supr borra, Ctrl+A todas.
//  6. «?» enseña la lista de atajos. Ctrl+K (paleta) busca también estas acciones.
// Se carga el último: usa de los demás archivos $, t, eh, ic, aviso, dialogo, menu, cerrarMenu, abrirSelect, Visor, VisorPc, doc, esPdf,
// pests, activarPestana, irAjustes, abrirBusqueda, irAPagina, pantallaCompletaVisor, Presentacion, guardarCambios, guardarCopiaCambios,
// deshacerDoc, rehacerDoc, copiarTexto, selOrg, girarMarcadas, borrarMarcadas, moverMarcadas, y de anotar.js window.anotTeclado.
// Todo esto solo va con «Manejar solo con el teclado» puesto en Ajustes (AJ.soloTeclado). Sin él la app se maneja como en la 0.7:
// solo quedan los atajos con Ctrl (Ctrl+G, Ctrl+1…9, Ctrl+,), Intro en las filas de Recientes y las acciones de la paleta Ctrl+K.
"use strict";

const Teclado = (() => {
  const $q = (s, r = document) => Array.from(r.querySelectorAll(s));
  const FOCO = 'button, a[href], input:not([type="hidden"]), select, textarea, [tabindex], [contenteditable="true"], .pt[data-id]';
  const encendido = () => typeof AJ !== "undefined" && !!AJ.soloTeclado;
  const zoomDoc = () => parseFloat(document.documentElement.style.zoom) || 1;
  const enCampo = el => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) && !(el.tagName === "INPUT" && /^(checkbox|radio|button|submit|range|color|file)$/.test(el.type));
  const visible = el => {
    if (!el || !el.isConnected || !el.getClientRects().length) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none" && cs.opacity !== "0";
  };
  const NO_PARADA = ".pt-x";   // la X de cada pestaña: la pestaña se cierra con Supr
  const parada = el => !el.disabled && (el.tabIndex >= 0 || el.matches(".pt[data-id], .mini")) && !el.matches(NO_PARADA) && !el.closest("#lienzo");
  const enfocables = raiz => {
    const listaVisible = new Map();   // lista larga → ¿se ve? (sus cientos de páginas no se miran una a una: va mucho más rápido)
    return (raiz.matches && raiz.matches(FOCO) ? [raiz] : []).concat($q(FOCO, raiz)).filter(el => {
      if (!parada(el)) return false;
      const c = el.matches(".org-pag") && el.parentElement;
      if (!c) return visible(el);
      if (!listaVisible.has(c)) listaVisible.set(c, visible(c));
      return listaVisible.get(c);
    });
  };
  const vale = el => el && el.isConnected && visible(el) && !el.disabled;
  function enfocar(el) {
    if (!el) return;
    if (el.matches(".pt[data-id]") && !el.hasAttribute("tabindex")) el.tabIndex = -1;   // las pestañas son <div>: se pueden enfocar sin entrar en el Tab normal
    el.focus({ preventScroll: true });
    if (el.scrollIntoView && !el.closest("#area")) { (el.closest("#ajustes .campo, #propsdlg .campo, #acercadlg .campo") || el).scrollIntoView({ block: "nearest", inline: "nearest" }); sinLado(el); }   // fila entera con su marco
  }
  // ---- Escape vuelve a donde estabas (3-dic, lo pidió D): el puntero de dibujar, el cursor de texto, la búsqueda, el panel,
  // la notita y los diálogos recuerdan desde dónde se entró, y al salir con Escape el foco vuelve ahí y no al documento.
  /** Lo necesario para volver a un sitio: el elemento y, por si se ha vuelto a pintar, cómo encontrar otro igual. */
  function senas(el) {
    if (!el || el === document.body || el === $("area") || !el.isConnected) return null;
    const d = el.dataset || {};
    const sel = el.id ? "#" + CSS.escape(el.id) : d.h ? `[data-h="${CSS.escape(d.h)}"]` : d.p ? `#colicon button[data-p="${CSS.escape(d.p)}"]` : null;
    return { el, sel };
  }
  /** Foco al sitio guardado (o a uno igual que se haya pintado de nuevo); si ya no está, al documento. */
  function irAlOrigen(o) {
    let el = o && o.el;
    if (!(el && el.isConnected && visible(el))) el = o && o.sel ? $q(o.sel).find(visible) : null;
    if (el) enfocar(el); else if ($("area")) $("area").focus({ preventScroll: true });
  }
  // zonas que se cierran con Escape y dejan el foco perdido: al entrar en una se apunta de dónde se venía
  const ZONAS_VUELTA = "#vbuscar, #pcol, .nota-pop, #dialogo";
  let vuelta = null;   // {zona, el, sel}
  document.addEventListener("focusin", e => {
    const z = e.target.closest && e.target.closest(ZONAS_VUELTA);
    if (z && !(e.relatedTarget && z.contains(e.relatedTarget))) vuelta = { zona: z, ...(senas(e.relatedTarget) || {}) };
  }, true);
  /** Tras un Escape dentro de una de esas zonas: si la zona se ha cerrado y el foco se ha perdido, de vuelta a donde se estaba. */
  function trasEscape() {
    const act = document.activeElement, v = vuelta;
    if (!v || !act || !v.zona.contains(act)) return;
    setTimeout(() => {
      const a = document.activeElement;
      if (a && a !== document.body && visible(a)) return;   // la zona sigue abierta o el foco ya tiene sitio: nada
      if (vuelta === v) vuelta = null;
      irAlOrigen(v);
    }, 0);
  }
  /** scrollIntoView también desplaza de lado lo que tiene overflow-x: hidden (los paneles): se devuelve a su sitio. */
  function sinLado(el) {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement)
      if (p.scrollLeft && getComputedStyle(p).overflowX === "hidden") p.scrollLeft = 0;
  }

  // ---------------------------------------------------------------- capas y zonas
  /** La ventana que está encima (Tab no sale de ella) o null. */
  function capa() {
    if (!$("menu").hidden) return $("menu");
    const fc = $q(".fondo-caja, .nota-pop, .cmp, #esc-cam").filter(e => !e.hidden && visible(e));
    return fc.length ? fc[fc.length - 1] : null;
  }
  // zonas de cada pantalla, en el orden de Tab: barra = flechas dentro; form = Tab campo a campo; doc = el documento;
  // panel = por bloques (3-dic tarde, lo pidió D): cada lista larga (COMPACTAS) es un paso de Tab y todo lo demás del panel
  // seguido es OTRO paso; dentro de cada bloque se va con las flechas según la posición. Así en Organizar: Tab de las páginas
  // a «Marcar todas», con las flechas por todos los botones, Tab otra vez a la columna de la derecha y Mayús+Tab a las páginas.
  // Una zona puede juntar varias barras («a, b»). En el visor (3-dic, lo pidió D): arriba (pestañas + fila de herramientas, se
  // entra por «Páginas») → miniaturas si están abiertas → documento → barrita flotante → panel → derecha (columna de iconos y,
  // con las flechas, las pastillas de abajo). Mayús+Tab no para en la barrita («adelante»): de la derecha vuelve al documento.
  // Por todas las barras del marco se va con las flechas según donde está cada botón en la pantalla (ver vecino).
  const ZONAS = {
    visor: [["#pestanas, #visor .vcab, #grupos", "barra", "#bminis"], ["#vbuscar", "form"], ["#minis", "minis"], ["#area", "doc"],
      ["#bflot", "barra", null, "adelante"], ["#bandeja", "panel"], ["#pcol", "panel"], ["#colicon, #pastillas", "barra", "#colicon button"]],
    inicio: [["#pestanas", "barra"], ["#panelherr", "barra"], ["#inicio .vistas", "barra"], ["#filtro", "form"], ["#tgithub", "barra"], ["#hcards", "barra"],
      ["#babrir", "barra"], ["#lista", "barra"], ["#bfirma", "barra"]],
    crear: [["#crear .vcab", "barra"], ["#crcuerpo", "panel"]],
    escanear: [["#escanear .vcab", "barra"], ["#esccuerpo", "panel"]]
  };
  // listas largas: dentro de un panel cuentan como UN paso de Tab (pueden ser cientos de páginas); dentro, flechas
  const COMPACTAS = ["#org-grid", ".ind-raiz", "#crlista", "#esclista"];
  const compactaDe = el => el.closest && el.closest(COMPACTAS.join(","));
  const MARCO = "#pestanas, #visor .vcab, #grupos, #bflot, #pastillas, #colicon";   // barras del visor por las que se va con las flechas
  // en Inicio igual (3-dic, lo pidió D): las flechas van a lo que hay en esa dirección en la pantalla, aunque sea de otra barra
  const MARCO_INICIO = "#pestanas, #panelherr, #inicio .vistas, #filtro, #tgithub, #hcards, #babrir, #lista, #bfirma";
  const marco = () => ({ visor: MARCO, inicio: MARCO_INICIO })[pantalla()] || null;
  const pantalla = () => ["visor", "inicio", "crear", "escanear"].find(p => !$(p).hidden);

  /** ¿Hay algo enfocable en la zona? Para en el primero (no repasa cientos de miniaturas). */
  function hayEnfocable(raiz) {
    for (const el of raiz.querySelectorAll(FOCO)) if (parada(el) && visible(el)) return true;
    return false;
  }
  /** Las zonas de la pantalla sin mirar si tienen algo dentro (para saber en cuál está el foco, barato).
   *  {s, tipo, els: las barras que la forman, entrada: selector de por dónde se entra la primera vez, adelante: solo con Tab hacia delante} */
  function zonasCrudas() {
    const p = pantalla(); if (!p) return [];
    return ZONAS[p].map(([s, tipo, entrada, adelante]) => ({ s, tipo, entrada, adelante: adelante === "adelante", els: $q(s) })).filter(z => z.els.length);
  }
  function zonas() {
    return zonasCrudas().map(z => ({ ...z, els: z.els.filter(e => visible(e) && (z.tipo === "doc" ? Visor.abierto() : hayEnfocable(e))) })).filter(z => z.els.length);
  }
  const zonaDe = (zs, el) => zs.findIndex(z => z.els.some(e => e === el || e.contains(el)));
  const enfocablesZona = z => z.els.flatMap(enfocables);
  // zona → último elemento con foco (al volver a la zona se vuelve a él). WeakRef: una miniatura o una página de Organizar
  // ya quitadas no se quedan en memoria por estar aquí apuntadas (en un equipo de 4 GB con varios PDF se nota)
  const recordado = new Map();
  document.addEventListener("focusin", e => {
    if (!encendido()) return;
    const zs = zonasCrudas(), i = zonaDe(zs, e.target);
    if (i >= 0) recordado.set(zs[i].s, new WeakRef(e.target));
  });

  /** Lista de Tab de una zona con cada rejilla compacta reducida a un solo paso: la que tiene el foco, la última que lo tuvo o la primera. */
  const ultimaCompacta = new WeakMap();   // rejilla → último elemento suyo con foco (WeakMap: al rehacerse la rejilla, la vieja se libera)
  document.addEventListener("focusin", e => {
    if (!encendido()) return;
    const c = compactaDe(e.target); if (c) { ultimaCompacta.set(c, e.target); return; }
    const zs = zonasCrudas(), i = zonaDe(zs, e.target);
    if (i >= 0 && zs[i].tipo === "panel") { const bs = bloques(zs[i]), b = bs[bloqueDe(bs, e.target)]; if (b) ultimoBloque.set(b.els[0], new WeakRef(e.target)); }
  });
  function compactar(lista, act) {
    const out = [], vistas = new Set();
    lista.forEach(el => {
      const c = COMPACTAS.map(s => el.closest(s)).find(Boolean);
      if (!c) { out.push(el); return; }
      if (vistas.has(c)) return;
      vistas.add(c);
      const u = ultimaCompacta.get(c);
      out.push(c.contains(act) ? act : (vale(u) && c.contains(u) ? u : el));
    });
    return out;
  }

  /** Bloques de un panel en el orden de la pantalla: [{lista: compacta o null, els}] (lo que va seguido fuera de listas, junto). */
  function bloques(z) {
    const out = [];
    for (const el of enfocablesZona(z)) {
      const c = compactaDe(el) || null, u = out[out.length - 1];
      if (u && u.lista === c) u.els.push(el); else out.push({ lista: c, els: [el] });
    }
    return out;
  }
  const bloqueDe = (bs, el) => bs.findIndex(b => b.els.includes(el));
  /** Entra en un bloque: en una lista, a donde se dejó (o la marcada, o la primera); fuera, al primero (con Mayús+Tab, a donde se dejó). */
  function entrarBloque(b, atras) {
    if (b.lista) {
      const u = ultimaCompacta.get(b.lista);
      enfocar(vale(u) && b.els.includes(u) ? u : (b.els.find(el => el.matches(".este, .actual, [aria-current]")) || b.els[0]));
      return;
    }
    const r = ultimoBloque.get(b.els[0]) && ultimoBloque.get(b.els[0]).deref();
    enfocar(atras && vale(r) && b.els.includes(r) ? r : b.els[0]);
  }
  const ultimoBloque = new WeakMap();   // primer elemento de un bloque → WeakRef del último con foco en él

  function entrar(z, atras) {
    if (z.tipo === "doc") { $("area").focus({ preventScroll: true }); return; }
    if (z.tipo === "panel") { const bs = bloques(z); if (bs.length) entrarBloque(atras ? bs[bs.length - 1] : bs[0], atras); return; }
    const l = enfocablesZona(z);
    if (z.tipo === "form") { const c = compactar(l, null); enfocar(atras ? c[c.length - 1] : c[0]); return; }
    const r = recordado.get(z.s) && recordado.get(z.s).deref();
    if (vale(r) && z.els.some(e => e.contains(r)) && parada(r)) { enfocar(r); return; }
    const ent = z.entrada && document.querySelector(z.entrada);
    if (ent && l.includes(ent)) { enfocar(ent); return; }
    const marcado = l.find(el => el.matches(".este, .actual, .marcada, [aria-pressed='true'], [aria-selected='true']"));
    enfocar(marcado || l[0]);
  }

  /** Tab / F6: siguiente (o anterior) zona; dentro de un formulario o de una ventana, siguiente campo. */
  function tab(atras, saltarZona) {
    const act = document.activeElement;
    const ly = capa();
    if (ly) {
      const l = compactar(enfocables(ly), act);
      if (!l.length) return true;
      const i = l.indexOf(act);
      enfocar(l[i < 0 ? (atras ? l.length - 1 : 0) : (i + (atras ? -1 : 1) + l.length) % l.length]);
      return true;
    }
    const zs = zonas(); if (!zs.length) return false;
    const zi = zonaDe(zs, act);
    if (zi >= 0 && zs[zi].tipo === "panel" && !saltarZona) {   // de bloque en bloque y, desde el último, a la zona siguiente
      const bs = bloques(zs[zi]), i = bloqueDe(bs, act), j = i + (atras ? -1 : 1);
      if (i >= 0 && j >= 0 && j < bs.length) { entrarBloque(bs[j], atras); return true; }
    }
    if (zi >= 0 && zs[zi].tipo === "form" && !saltarZona) {
      const l = compactar(enfocablesZona(zs[zi]), act), i = l.indexOf(act), j = i + (atras ? -1 : 1);
      if (i >= 0 && j >= 0 && j < l.length) { enfocar(l[j]); return true; }
    }
    // visor: Mayús+Tab desde la fila de arriba para en la pestaña Inicio antes de dar la vuelta (3-dic, lo pidió D): así, yendo
    // hacia atrás, se llega a Inicio para cambiar de PDF (Intro la abre). Solo hacia atrás: con Tab hacia delante no se para ahí
    if (atras && !saltarZona && zi >= 0 && pantalla() === "visor" && zs[zi].s.startsWith("#pestanas")) {
      const ini = document.querySelector("#pestanas .pt-ini");
      if (ini && visible(ini) && act !== ini) { enfocar(ini); return true; }
    }
    let k;
    if (zi < 0) { const d = zs.findIndex(z => z.tipo === "doc"); k = d >= 0 ? d : (atras ? zs.length - 1 : 0); }
    else {
      k = zi;
      do k = (k + (atras ? -1 : 1) + zs.length) % zs.length; while (atras && zs[k].adelante && k !== zi);   // hacia atrás se salta la barrita
    }
    entrar(zs[k], atras);
    return true;
  }

  /** Flechas dentro de una barra (y de la columna de miniaturas, que además va a esa página). */
  function flechaEnBarra(e) {
    const act = document.activeElement;
    if (!act || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return false;
    const mc = marco();
    if (mc && act.closest && act.closest(mc)) return flechaEnMarco(e, act, mc);
    const zs = zonasCrudas(), zi = zonaDe(zs, act);
    if (zi >= 0 && zs[zi].tipo === "panel") return flechaEnPanel(e, act, zs[zi]);
    if (enCampo(act)) return false;
    if (zi < 0) return false;
    const z = zs[zi]; if (z.tipo !== "barra" && z.tipo !== "minis") return false;
    if (z.tipo === "minis" && e.key === "ArrowLeft") return false;   // a la izquierda de las miniaturas no hay nada
    if (z.tipo === "minis" && e.key === "ArrowRight") { $("area").focus({ preventScroll: true }); return true; }   // a la derecha, el documento
    const l = enfocablesZona(z), i = l.indexOf(act);
    let j = e.key === "Home" ? 0 : e.key === "End" ? l.length - 1 : i + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1);
    if (z.tipo === "minis") j = Math.max(0, Math.min(l.length - 1, j)); else j = (j + l.length) % l.length;
    const b = l[j]; if (!b) return false;
    enfocar(b);
    if (z.tipo === "minis") b.click();
    return true;
  }

  /** Flechas por las barras del visor (pestañas, fila de herramientas, barrita, pastillas y columna de la derecha) como se ven
   *  en la pantalla: abajo va a lo que está justo debajo, aunque sea de otra barra (de una pestaña a deshacer, del ⋮ al Índice…).
   *  A la izquierda y a la derecha solo dentro de la misma fila; al llegar al final da la vuelta en esa barra (en las pestañas,
   *  de «Buscar herramientas» a la pestaña del documento). En un cuadro de texto las flechas de los lados mueven el cursor
   *  hasta que está en el borde; en un desplegable las cuatro mueven (se abre con Intro). */
  function flechaEnMarco(e, act, mc) {
    const k = e.key;
    if (enCampo(act) && act.tagName !== "SELECT") {
      if (k === "Home" || k === "End") return false;
      if (k === "ArrowLeft" && !(act.selectionStart === 0 && act.selectionEnd === 0)) return false;
      if (k === "ArrowRight" && !(act.selectionStart === act.value.length && act.selectionEnd === act.value.length)) return false;
    }
    const barra = act.closest(mc), l = enfocables(barra);
    if (k === "Home" || k === "End") { const f = fila(l, act); enfocar(k === "Home" ? f[0] : f[f.length - 1]); return true; }
    // de la columna de la derecha a la izquierda: al panel abierto o a la barrita flotante del documento
    if (k === "ArrowLeft" && barra.id === "colicon") {
      const pn = ["pcol", "bandeja"].map($).find(p => p && visible(p) && hayEnfocable(p));
      if (pn) { entrar({ tipo: "panel", els: [pn] }); return true; }
      const b = enfocables($("bflot")); if (b.length) { enfocar(b[b.length - 1]); return true; }
    }
    // de «Páginas» hacia abajo: a la miniatura de la página que se ve
    if (k === "ArrowDown" && act.id === "bminis" && visible($("minis"))) {
      const zm = zonas().find(z => z.tipo === "minis"); if (zm) { entrar(zm); return true; }
    }
    // la flecha contraria deshace el último paso (de deshacer ↑ vuelve a la pestaña de la que se bajó, no a la más cercana)
    const contraria = { ArrowUp: "ArrowDown", ArrowDown: "ArrowUp", ArrowLeft: "ArrowRight", ArrowRight: "ArrowLeft" }[k];
    const u = ultimoPaso && ultimoPaso.a === act && ultimoPaso.k === contraria && ultimoPaso.de.deref();
    if (u && vale(u) && u.closest(mc)) { ultimoPaso = { de: new WeakRef(act), a: u, k }; enfocar(u); return true; }
    const todos = $q(mc).filter(visible).flatMap(enfocables);
    const v = vecino(act, k, todos);
    if (v) { ultimoPaso = { de: new WeakRef(act), a: v, k }; enfocar(v); return true; }
    if (k === "ArrowLeft" || k === "ArrowRight") {   // final de la fila: vuelta en la misma barra
      const f = fila(l, act);
      let d = k === "ArrowRight" ? f[0] : f[f.length - 1];
      if (k === "ArrowRight" && barra.id === "pestanas") d = l.find(el => el.matches(".pt[data-id].este")) || l.find(el => el.matches(".pt[data-id]")) || d;
      if (d && d !== act) enfocar(d);
    }
    return true;   // arriba o abajo sin nada: se queda donde está (no se escapa al documento)
  }
  let ultimoPaso = null;   // {de: WeakRef, a, k}: el último paso con flechas por el marco

  /** Flechas dentro de un bloque de un panel (Organizar, Índice, Crear…), según la posición en la pantalla; no salen del bloque
   *  (para eso Tab y Mayús+Tab). En un cuadro de texto mueven el cursor hasta que está en el borde; un desplegable se abre con Intro. */
  function flechaEnPanel(e, act, z) {
    const k = e.key;
    if (enCampo(act) && act.tagName !== "SELECT") {
      if (k === "Home" || k === "End") return false;
      const ini = act.selectionStart === 0 && act.selectionEnd === 0, fin = act.selectionStart === act.value.length && act.selectionEnd === act.value.length;
      const conCursor = act.selectionStart != null;   // los de número no tienen cursor que mirar: las flechas de los lados se quedan en él
      if (k === "ArrowLeft" && (!conCursor || !ini)) return false;
      if (k === "ArrowRight" && (!conCursor || !fin)) return false;
      if (act.tagName === "TEXTAREA" && ((k === "ArrowUp" && !ini) || (k === "ArrowDown" && !fin))) return false;
    }
    const bs = bloques(z), b = bs[bloqueDe(bs, act)]; if (!b) return false;
    if (k === "Home" || k === "End") { enfocar(k === "Home" ? b.els[0] : b.els[b.els.length - 1]); return true; }
    const v = vecino(act, k, b.els);
    if (v) enfocar(v);
    return true;   // sin nada en esa dirección se queda donde está
  }
  /** Los de la lista que están en la misma fila que el (se solapan en alto), de izquierda a derecha. */
  function fila(l, el) {
    const a = el.getBoundingClientRect();
    return l.filter(x => { const r = x.getBoundingClientRect(); return r.bottom > a.top + 2 && r.top < a.bottom - 2; })
      .sort((x, y) => x.getBoundingClientRect().left - y.getBoundingClientRect().left);
  }
  /** El más cercano en esa dirección. A los lados, solo en la misma fila; arriba y abajo, el que está más debajo/encima,
   *  prefiriendo lo que queda en la misma columna. */
  function vecino(act, k, todos) {
    const a = act.getBoundingClientRect(), acx = (a.left + a.right) / 2, acy = (a.top + a.bottom) / 2;
    let mejor = null, nota = Infinity;
    for (const el of todos) {
      if (el === act) continue;
      const r = el.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
      let hueco, lado, centro;
      if (k === "ArrowRight" || k === "ArrowLeft") {
        if (!(r.bottom > a.top + 2 && r.top < a.bottom - 2)) continue;   // otra fila
        if (k === "ArrowRight" ? r.left < a.right - 8 : r.right > a.left + 8) continue;
        hueco = k === "ArrowRight" ? r.left - a.right : a.left - r.right; lado = 0; centro = Math.abs(cy - acy);
      } else {
        if (k === "ArrowDown" ? r.top < a.bottom - 8 : r.bottom > a.top + 8) continue;
        hueco = k === "ArrowDown" ? r.top - a.bottom : a.top - r.bottom;
        lado = Math.max(0, r.left - a.right, a.left - r.right); centro = Math.abs(cx - acx);
      }
      const n = Math.max(0, hueco) + lado * 3 + centro * 0.3;
      if (n < nota) { nota = n; mejor = el; }
    }
    return mejor;
  }

  // ---------------------------------------------------------------- 2. letras encima de los botones (F)
  const ABC = "asdghjklqwertyuiopzxcvbnm";   // sin la f: la f cierra las letras
  let letras = null;   // {caja, objetivos: [{el, cod, et}], escrito}
  function abrirLetras() {
    const raiz = capa() || document.body;
    const W = innerWidth, H = innerHeight;
    const vistos = new Set();
    const cand = $q(FOCO + ", label.calarma", raiz).filter(el => {
      if (el.disabled || el.id === "area" || el.matches("label.calarma")) return false;   // de una etiqueta se usa su interruptor de dentro
      const r = el.getBoundingClientRect();   // lo que está fuera de la pantalla (cientos de miniaturas) se descarta sin mirar su estilo
      if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.right < 0 || r.top > H || r.left > W || !visible(el)) return false;
      const x = Math.min(W - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(H - 1, Math.max(0, r.top + r.height / 2));
      const encima = document.elementFromPoint(x, y);   // tapado por otra cosa (un panel encima, el menú…): no
      let ok = !!encima && (el === encima || el.contains(encima) || encima.contains(el));
      if (!ok && el.matches("input[type=checkbox], input[type=radio]")) ok = !!(encima && encima.closest("label") && encima.closest("label").contains(el));
      if (!ok || vistos.has(el)) return false;
      vistos.add(el); return true;
    });
    if (!cand.length) { aviso(t("tcNadaQuePulsar")); return; }
    const dos = cand.length > ABC.length;
    const cods = [];
    if (!dos) for (let i = 0; i < cand.length; i++) cods.push(ABC[i]);
    else for (const a of ABC) for (const b of ABC) { if (cods.length < cand.length) cods.push(a + b); }
    const caja = document.createElement("div"); caja.id = "tec-letras";
    const z = zoomDoc();
    const objetivos = cand.slice(0, cods.length).map((el, i) => {
      const r = el.getBoundingClientRect();
      const et = document.createElement("span"); et.className = "tec-letra"; et.textContent = cods[i].toUpperCase();
      et.style.left = Math.max(0, r.left / z - 4) + "px"; et.style.top = Math.max(0, r.top / z - 4) + "px";
      caja.appendChild(et);
      return { el, cod: cods[i], et };
    });
    document.body.appendChild(caja);
    letras = { caja, objetivos, escrito: "" };
  }
  function cerrarLetras() { if (letras) { letras.caja.remove(); letras = null; } }
  function teclaLetras(e) {
    if (e.key === "Escape" || (e.key.toLowerCase() === "f" && !letras.escrito)) { cerrarLetras(); return; }
    if (e.key === "Backspace") { letras.escrito = letras.escrito.slice(0, -1); }
    else if (e.key.length === 1 && ABC.includes(e.key.toLowerCase())) letras.escrito += e.key.toLowerCase();
    else return;
    const quedan = letras.objetivos.filter(o => o.cod.startsWith(letras.escrito));
    if (!quedan.length) { letras.escrito = ""; letras.caja.classList.add("tec-mal"); setTimeout(() => letras && letras.caja.classList.remove("tec-mal"), 250); }
    letras.objetivos.forEach(o => { const si = o.cod.startsWith(letras.escrito); o.et.hidden = !si; o.et.classList.toggle("tec-medio", si && !!letras.escrito); });
    const uno = quedan.find(o => o.cod === letras.escrito);
    if (uno) { cerrarLetras(); pulsar(uno.el); }
  }
  function pulsar(el) {
    if (el.tagName === "SELECT") { el.focus({ preventScroll: true }); if (typeof abrirSelect === "function") abrirSelect(el, true); return; }
    if (enCampo(el)) { el.focus(); if (el.select && el.type !== "number") el.select(); return; }
    enfocar(el);
    el.click();
  }

  // ---------------------------------------------------------------- 3. teclas del documento
  const marcas = new Map();   // documento → {letra: posición}
  let pendiente = null;       // «m» o «'» esperando la letra del sitio
  const claveDoc = () => (typeof doc !== "undefined" && doc ? String(doc.ref != null ? doc.ref : doc.nombre) : "");
  const area = () => $("area");
  /* Tecla mantenida (Av Pág, flechas…) en equipos lentos como el i3: el teclado repite unas 40 veces por segundo y, si el
   * equipo está pintando páginas, esas repeticiones se quedan en cola y se siguen cumpliendo después de soltar la tecla
   * («se queda pillado»). Una repetición que llega tarde o antes de que se haya pintado el salto anterior se descarta. */
  /* Ojo: GTK en Wayland (la torre) pone a todas las repeticiones la hora de la PRIMERA pulsación, así que a los 100 ms
   * todas parecían «atrasadas» y Av Pág mantenido solo bajaba una vez. Si la hora no avanza entre pulsación y repetición,
   * no se mira el retraso y basta con esperar a que se pinte el salto anterior. */
  let teclaEnCurso = null, pintadoTrasMover = true, horaFiable = true;
  function repeticionAtrasada() {
    const e = teclaEnCurso; if (!e || !e.repeat) return false;
    if (!pintadoTrasMover) return true;
    if (!horaFiable) return false;
    const retraso = performance.now() - e.timeStamp;   // si el sistema no da la hora bien, sale negativo y no cuenta
    return retraso > 100 && retraso < 60000;
  }
  function desplazar(dy, dx = 0) {
    if (repeticionAtrasada()) return;
    pintadoTrasMover = false;
    requestAnimationFrame(() => { pintadoTrasMover = true; });   // en un equipo rápido da tiempo entre repetición y repetición
    area().scrollBy({ top: dy, left: dx });
  }
  /** Salto de Re/Av Pág y Espacio: lo que se ve sin lo que tapan las barras flotantes de abajo,
   *  menos unas 3 líneas que se repiten para no perder el hilo (en pantallas bajas como la del i3 no se leía lo de abajo). */
  const pantallaDoc = () => {
    const a = area(), r = a.getBoundingClientRect();
    let tapado = 0;
    for (const el of document.querySelectorAll("#an-barra, #bflot")) {
      if (!visible(el)) continue;
      const b = el.getBoundingClientRect();
      if (b.bottom > r.top + r.height / 2 && b.top < r.bottom) tapado = Math.max(tapado, r.bottom - b.top);
    }
    return Math.max(80, a.clientHeight - tapado - 72);
  };
  function pagina(d) { Visor.irA(Visor.pagina() + d, false); }
  function barrita(n) { const b = $q("#bflot button")[n - 1]; if (b && !b.disabled) b.click(); }
  function panelColumna(id) { const b = document.querySelector(`#colicon button[data-p="${id}"]`); if (b && visible(b)) b.click(); }

  function teclaDocumento(e) {
    const k = e.key.length === 1 && !e.shiftKey ? e.key.toLowerCase() : e.key;   // con Bloq Mayús, J sigue siendo j
    if (pendiente) {
      const tipo = pendiente; pendiente = null;
      if (k.length !== 1 || !/[a-z0-9]/i.test(k)) return true;
      const m = marcas.get(claveDoc()) || {};
      if (tipo === "m") { m[k] = Visor.posicion(); marcas.set(claveDoc(), m); aviso(t("tcMarcaHecha", k)); }
      else if (m[k]) Visor.irAPosicion(m[k]);
      else aviso(t("tcMarcaNo", k));
      return true;
    }
    switch (k) {
      case "j": case "ArrowDown": desplazar(60); return true;
      case "k": case "ArrowUp": desplazar(-60); return true;
      case "h": case "ArrowLeft": desplazar(0, -60); return true;
      case "l": case "ArrowRight": desplazar(0, 60); return true;
      case " ": desplazar(e.shiftKey ? -pantallaDoc() : pantallaDoc()); return true;
      case "PageDown": desplazar(pantallaDoc()); return true;
      case "PageUp": desplazar(-pantallaDoc()); return true;
      case "n": pagina(1); return true;
      case "p": pagina(-1); return true;
      case "Home": Visor.irA(0); return true;
      case "End": Visor.irA(Visor.total() - 1); return true;
      case "g": irAPagina(); return true;
      case "+": Visor.zoomMas(); return true;
      case "-": Visor.zoomMenos(); return true;
      case "0": Visor.zoomA100(); return true;
      case "a": Visor.ajustar("ancho"); return true;
      case "e": Visor.ajustar("pagina"); return true;
      case "/": abrirBusqueda(); return true;
      case "i": panelColumna("indice"); return true;
      case "m": pendiente = "m"; aviso(t("tcMarcaAviso")); return true;
      case "'": case "`": pendiente = "'"; aviso(t("tcVolverAviso")); return true;
      case "s": case "S": recorrerAnot(k === "S" ? -1 : 1); return true;
    }
    if (/^[1-7]$/.test(k)) { barrita(+k); return true; }
    return false;
  }

  // anotaciones de la página con S: Intro abre su menú, Supr la borra (anotar.js), Escape la suelta
  let anotVista = null;   // {pag, lista, i}
  async function recorrerAnot(d) {
    if (!window.anotTeclado || !esPdf || !Visor.abierto()) return;
    const pag = Visor.pagina();
    const lista = await window.anotTeclado.lista(pag);
    if (!lista.length) { anotVista = null; aviso(t("tcSinAnot")); return; }
    let i = anotVista && anotVista.pag === pag ? anotVista.i + d : (d > 0 ? 0 : lista.length - 1);
    i = (i + lista.length) % lista.length;
    anotVista = { pag, lista, i };
    window.anotTeclado.marcar(lista[i].id);
    asomar(pag, lista[i].caja);
    aviso(t("tcAnotAviso", i + 1, lista.length));
  }
  /** Que la caja (fracciones de la página) se vea dentro del documento. */
  function asomar(pag, c) {
    const g = Visor.geomPagina(pag); if (!g) return;
    const r = g.el.getBoundingClientRect(), a = area().getBoundingClientRect();
    const top = r.top + c.y * r.height, bot = r.top + (c.y + c.h) * r.height;
    if (top < a.top + 20) desplazar(top - a.top - 40); else if (bot > a.bottom - 20) desplazar(bot - a.bottom + 40);
  }
  function menuAnot() {
    if (!anotVista || !window.anotTeclado || !window.anotTeclado.seleccionada()) return false;
    const { pag, lista, i } = anotVista, it = lista[i];
    const g = Visor.geomPagina(pag); if (!g) return false;
    const ops = window.anotTeclado.opciones(it.id); if (!ops || !ops.length) return false;
    const r = g.el.getBoundingClientRect(), x = r.left + (it.caja.x + it.caja.w / 2) * r.width, y = r.top + (it.caja.y + it.caja.h) * r.height;
    menu({ getBoundingClientRect: () => ({ left: x, right: x, top: y, bottom: y }) }, ops, true);
    const b = $("menu").querySelector("button:not(:disabled)"); if (b) b.focus();
    return true;
  }

  // ---------------------------------------------------------------- 4. cursor de texto (F7)
  let cursor = null;   // {div}
  function textosDePagina(pag) {
    const g = Visor.geomPagina(pag); if (!g) return [];
    const out = [];
    g.el.querySelectorAll(".textLayer").forEach(tl => {
      const w = document.createTreeWalker(tl, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) });
      for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n);
    });
    return out;
  }
  function entrarCursor() {
    if (!Visor.abierto() || !esPdf) { aviso(t("orgSoloPdf")); return; }
    VisorPc.soltarModo();   // con la mano o el recorte no se puede seleccionar texto
    const a = area().getBoundingClientRect();
    let nodos = [];
    for (let p = Visor.pagina(); p < Math.min(Visor.total(), Visor.pagina() + 3) && !nodos.length; p++) nodos = textosDePagina(p);
    if (!nodos.length) { aviso(t("tcSinTexto")); return; }
    const n = nodos.find(x => x.parentElement.getBoundingClientRect().top >= a.top) || nodos[0];
    getSelection().collapse(n, 0);
    cursor = { div: document.createElement("div"), origen: senas(document.activeElement) };
    cursor.div.className = "tec-cursor";
    document.body.appendChild(cursor.div);
    document.body.classList.add("tec-con-cursor");
    area().focus({ preventScroll: true });
    pintarCursor();
    aviso(t("tcCursorAviso"));
  }
  function salirCursor(dejarSeleccion) {
    if (!cursor) return;
    cursor.div.remove(); cursor = null;
    document.body.classList.remove("tec-con-cursor");
    if (!dejarSeleccion) { const s = getSelection(); if (s) s.removeAllRanges(); }
  }
  function pintarCursor() {
    const s = getSelection();
    if (!cursor || !s.focusNode || !s.focusNode.isConnected) { salirCursor(); return; }
    const r = document.createRange();
    try { r.setStart(s.focusNode, s.focusOffset); r.collapse(true); } catch (e) { return; }
    let rc = r.getClientRects()[0] || r.getBoundingClientRect();
    if (!rc || (!rc.height && s.focusNode.parentElement)) rc = s.focusNode.parentElement.getBoundingClientRect();
    const z = zoomDoc();
    Object.assign(cursor.div.style, { left: rc.left / z + "px", top: rc.top / z + "px", height: Math.max(10, rc.height) / z + "px" });
    const a = area().getBoundingClientRect();
    if (rc.top < a.top + 30) desplazar(rc.top - a.top - 60);
    else if (rc.bottom > a.bottom - 30) desplazar(rc.bottom - a.bottom + 60);
    requestAnimationFrame(() => {   // tras desplazar, el cursor se vuelve a poner en su sitio
      if (!cursor) return;
      const rr = r.getClientRects()[0] || (s.focusNode.parentElement && s.focusNode.parentElement.getBoundingClientRect());
      if (rr) Object.assign(cursor.div.style, { left: rr.left / z + "px", top: rr.top / z + "px" });
    });
  }
  async function teclaCursor(e) {
    const s = getSelection(), k = e.key;
    const mover = (dir, gran) => { s.modify(e.shiftKey ? "extend" : "move", dir, gran); pintarCursor(); };
    if (k === "Escape") { const o = cursor.origen; salirCursor(false); if (o) irAlOrigen(o); return true; }   // Escape: vuelta a donde se estaba
    if (k === "F7") { salirCursor(true); return true; }
    if (k === "ArrowLeft") { mover("backward", e.ctrlKey ? "word" : "character"); return true; }
    if (k === "ArrowRight") { mover("forward", e.ctrlKey ? "word" : "character"); return true; }
    if (k === "ArrowUp") { mover("backward", "line"); return true; }
    if (k === "ArrowDown") { mover("forward", "line"); return true; }
    if (k === "Home") { mover("backward", "lineboundary"); return true; }
    if (k === "End") { mover("forward", "lineboundary"); return true; }
    const marca = { r: "resaltar", s: "subrayar", t: "tachar" }[k.toLowerCase()];
    if (marca || k.toLowerCase() === "c") {
      if (s.isCollapsed || !String(s).trim()) { aviso(t("tcSelecciona")); return true; }
      if (k.toLowerCase() === "c") { copiarTexto(String(s)); aviso(t("tcCopiado")); return true; }
      const n = s.focusNode, o = s.focusOffset, origen = cursor.origen;
      salirCursor(true);
      if (window.marcarSeleccion) await window.marcarSeleccion(marca);
      if (n && n.isConnected) { getSelection().collapse(n, o); entrarCursorEn(n, o, origen); }
      return true;
    }
    return k.length === 1;   // el resto de letras no hacen nada mientras está el cursor
  }
  function entrarCursorEn(n, o, origen = null) {
    cursor = { div: document.createElement("div"), origen };
    cursor.div.className = "tec-cursor";
    document.body.appendChild(cursor.div);
    document.body.classList.add("tec-con-cursor");
    getSelection().collapse(n, o);
    pintarCursor();
  }

  // ---------------------------------------------------------------- 5. organizar páginas
  function teclaOrganizar(e) {
    const act = document.activeElement; if (!act || !act.matches(".org-pag")) return false;
    const grid = act.parentElement, l = $q(".org-pag", grid), i = l.indexOf(act), k = e.key;
    const cols = Math.max(1, l.filter(p => p.offsetTop === l[0].offsetTop).length);
    const ir = j => { const p = l[Math.max(0, Math.min(l.length - 1, j))]; if (p) enfocar(p); };
    const marcarSiNada = () => { if (!selOrg.size) { selOrg.add(i); act.classList.add("marcada"); if (typeof contarMarcadas === "function") contarMarcadas(); } };
    const volver = (j, prom) => Promise.resolve(prom).then(() => setTimeout(() => {
      const p = document.querySelector(`#org-grid .org-pag[data-i="${Math.max(0, j)}"]`); if (p) enfocar(p);
    }, 120));
    const flecha = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[k];
    if (flecha && (e.ctrlKey || e.metaKey)) {   // ←/→ un puesto, ↑/↓ una fila; el foco va con las marcadas (con la suya si es una de ellas)
      marcarSiNada();
      const guia = selOrg.has(i) ? i : Math.min(...selOrg);
      moverMarcadas(Math.sign(flecha), Math.abs(flecha)).then(d => volver(d ? guia + d : i));
      return true;
    }
    if (flecha) { ir(i + flecha); return true; }
    if (k === "Home") { ir(0); return true; }
    if (k === "End") { ir(l.length - 1); return true; }
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "a") { const b = $("org-todas"); if (b) b.click(); return true; }
    if (k === "Delete") { marcarSiNada(); volver(i, borrarMarcadas()); return true; }
    if (k.toLowerCase() === "r" && !e.ctrlKey) { marcarSiNada(); volver(i, girarMarcadas(e.shiftKey ? -90 : 90)); return true; }
    return false;
  }

  // ---------------------------------------------------------------- 5b. puntero de teclado para dibujar, escribir y poner notas (3-dic, lo pidió D)
  // Con una herramienta de Anotar que va con el ratón (dibujar, texto, nota, formas, enlace, censurar) sale un punto del color
  // elegido en medio de lo que se ve. Flechas lo mueven (Mayús = deprisa; dos a la vez = en diagonal), Espacio o Intro baja el
  // lápiz y otra vez lo sube (o mantener Espacio y soltar), en Texto y Nota lo pone ahí. Tab cambia de color, G de grosor.
  // Escape pregunta si se guarda lo hecho o se tira. Por dentro se mandan al documento los mismos «pointerdown/move/up» que el
  // ratón: así se reutiliza todo lo de anotar.js (trazos, formas, cuadro de texto y notas) sin repetirlo.
  const CON_PUNTERO = ["dibujar", "texto", "nota", "rect", "circulo", "flecha", "enlace", "editartexto", "censurar"];
  const ID_PUNTERO = 9471;   // pointerId inventado (no choca con el del ratón ni con los dedos)
  let pt = null;   // {herr, x, y (coordenadas de getBoundingClientRect), abajo, bajadoA, teclas:Set, raf, div, marcador, t0}
  function puntoInicial() {
    const a = area().getBoundingClientRect();
    let x = (a.left + a.right) / 2, y = (a.top + a.bottom) / 2;
    if (!paginaEn(x, y)) {   // en medio cae entre dos páginas: al centro de lo que se ve de la página actual
      const g = Visor.geomPagina(Visor.pagina());
      if (g) { const r = g.el.getBoundingClientRect(); x = Math.min(Math.max((r.left + r.right) / 2, a.left + 10), a.right - 10);
        y = (Math.max(r.top, a.top) + Math.min(r.bottom, a.bottom)) / 2; }
    }
    return [x, y];
  }
  /** La página (.pagina) que hay bajo ese punto, o null. */
  function paginaEn(x, y) {
    for (const el of document.elementsFromPoint(x, y)) { const p = el.closest && el.closest(".pagina"); if (p) return p; }
    return null;
  }
  function empezarPuntero(h) {
    if (pt) { pt.herr = h; pintarPuntero(); return; }
    const [x, y] = puntoInicial();
    pt = { herr: h, origen: senas(document.activeElement), x, y, abajo: false, bajadoA: 0, teclas: new Set(), raf: 0, t0: 0, div: document.createElement("div"),
      marcador: hist.atras.length ? hist.atras[hist.atras.length - 1] : null };
    pt.div.className = "tec-puntero"; pt.div.innerHTML = "<i></i><span></span>";
    document.body.appendChild(pt.div);
    area().focus({ preventScroll: true });
    pintarPuntero();
    aviso(t("tcPunteroAviso"));
  }
  function acabarPuntero() {
    if (!pt) return;
    if (pt.abajo) levantar();
    cancelAnimationFrame(pt.raf); pt.div.remove(); pt = null;
  }
  function pintarPuntero() {
    if (!pt) return;
    const st = window.anotTeclado && window.anotTeclado.estado();
    if (!st) { acabarPuntero(); return; }
    const z = zoomDoc();
    pt.div.style.left = pt.x / z + "px"; pt.div.style.top = pt.y / z + "px";
    pt.div.style.setProperty("--pc", st.conColor ? st.hex : "#3584e4");
    pt.div.classList.toggle("abajo", pt.abajo);
    pt.div.classList.toggle("cruz", st.toca);
    pt.div.dataset.g = st.grosor;
    pt.div.querySelector("span").textContent = st.conColor ? st.nombreColor : "";
  }
  function evento(tipo, el) {
    const ev = new PointerEvent(tipo, { bubbles: true, cancelable: true, composed: true, clientX: pt.x, clientY: pt.y, screenX: pt.x, screenY: pt.y,
      pointerId: ID_PUNTERO, pointerType: "pen", isPrimary: true, button: tipo === "pointermove" ? -1 : 0, buttons: tipo === "pointerup" ? 0 : 1 });
    (el || $("lienzo")).dispatchEvent(ev);
  }
  function bajar() {
    const st = window.anotTeclado && window.anotTeclado.estado(); if (!st) return;
    const pag = paginaEn(pt.x, pt.y);
    if (!pag) { aviso(t("tcPunteroFuera")); return; }
    evento("pointerdown", pag);
    if (st.toca) { evento("pointerup"); return; }   // texto y nota: se pone ahí (sale su cuadro)
    pt.abajo = true; pt.bajadoA = performance.now(); pintarPuntero();
  }
  function levantar() { if (!pt || !pt.abajo) return; pt.abajo = false; evento("pointerup"); pintarPuntero(); }
  /** Mueve el punto mientras haya flechas pulsadas (uno por fotograma: suave, y con dos flechas en diagonal). */
  function moverPuntero(ahora) {
    if (!pt) return;
    pt.raf = 0;
    const k = pt.teclas; if (!k.size) return;
    let dx = (k.has("ArrowRight") ? 1 : 0) - (k.has("ArrowLeft") ? 1 : 0), dy = (k.has("ArrowDown") ? 1 : 0) - (k.has("ArrowUp") ? 1 : 0);
    if (dx && dy) { dx *= 0.7071; dy *= 0.7071; }
    const tiempo = (ahora - pt.t0) / 1000;   // empieza despacio (para afinar) y acelera si se deja pulsada
    const v = (pt.rapido ? 9 : 1.6) * (1 + Math.min(2, Math.max(0, tiempo - 0.35) * 2.5));
    const a = area().getBoundingClientRect();
    let x = pt.x + dx * v, y = pt.y + dy * v;
    if (!pt.abajo) {   // con el lápiz arriba, al llegar al borde se desplaza el documento
      const m = 24;
      const sx = x < a.left + m ? x - (a.left + m) : x > a.right - m ? x - (a.right - m) : 0;
      const sy = y < a.top + m ? y - (a.top + m) : y > a.bottom - m ? y - (a.bottom - m) : 0;
      if (sx || sy) desplazar(sy * 2, sx * 2);
    }
    // con el lápiz abajo no se desplaza nada (el trazo va medido con la página quieta): el punto no sale de lo que se ve
    pt.x = Math.min(Math.max(x, a.left + 4), a.right - 4); pt.y = Math.min(Math.max(y, a.top + 4), a.bottom - 4);
    pintarPuntero();
    if (pt.abajo) evento("pointermove");
    pt.raf = requestAnimationFrame(moverPuntero);
  }
  function teclaPuntero(e) {
    const k = e.key;
    if (e.ctrlKey || e.metaKey || e.altKey) return false;   // Ctrl+Z y compañía siguen valiendo
    pt.rapido = e.shiftKey;
    if (/^Arrow/.test(k)) {
      if (!pt.teclas.size) pt.t0 = performance.now();
      pt.teclas.add(k);
      if (!pt.raf) pt.raf = requestAnimationFrame(moverPuntero);
      return true;
    }
    if (k === " " || k === "Enter") { if (!e.repeat) { if (pt.abajo) levantar(); else bajar(); } return true; }
    if (esTab(e)) { if (window.anotTeclado) window.anotTeclado.cambiarColor(e.shiftKey || k === "ISO_Left_Tab" ? -1 : 1); pintarPuntero(); return true; }
    if (k.toLowerCase() === "g") { if (window.anotTeclado) window.anotTeclado.cambiarGrosor(); pintarPuntero(); return true; }
    if (k === "Escape") { if (pt.abajo) levantar(); else salirPuntero(); return true; }
    if (k === "Shift") return true;
    return k.length === 1;   // las demás letras no hacen nada (no se escapan a las teclas del documento)
  }
  document.addEventListener("keyup", e => {
    if (!pt) return;
    pt.teclas.delete(e.key);
    if (e.key === "Shift") pt.rapido = false;
    // Espacio mantenido: al soltarlo se sube el lápiz (un toque corto lo deja abajo hasta el siguiente)
    if (e.key === " " && pt.abajo && performance.now() - pt.bajadoA > 350) levantar();
  }, true);
  window.addEventListener("blur", () => { if (pt) { pt.teclas.clear(); levantar(); } });
  /** Escape: si se ha hecho algo, ¿guardar o tirar? */
  let saliendo = false;
  async function salirPuntero() {
    if (saliendo) return;
    const marcador = pt.marcador;
    const hecho = (window.anotTeclado && window.anotTeclado.hayTinta()) || (hist.atras.length ? hist.atras[hist.atras.length - 1] : null) !== marcador;
    if (!hecho) { soltarHerr(); return; }
    saliendo = true;
    // 3-dic: el punto y el nombre del color («Amarillo») quedaban encima de la ventana y tapaban el botón del medio:
    // se esconden mientras se pregunta y vuelven si se sigue dibujando
    pt.div.hidden = true;
    const r = await dialogo({ titulo: t("tcPunteroGuardar"), texto: t("tcPunteroGuardarTexto"), botones: [
      { texto: t("descartar"), valor: "no", clase: "peligro" }, { texto: t("tcSeguir"), valor: null }, { texto: t("guardar"), valor: "si", clase: "primario" }] });
    saliendo = false;
    if (!pt) return;
    pt.div.hidden = false;
    if (r.boton === "si") { if (window.vaciarAnotar) await window.vaciarAnotar(); soltarHerr(); aviso(t("tcPunteroGuardado")); return; }
    if (r.boton !== "no") { area().focus({ preventScroll: true }); return; }   // seguir dibujando
    if (window.anotTeclado) window.anotTeclado.tirarTinta();
    if (window.vaciarAnotar) await window.vaciarAnotar();
    for (let n = 0; n < 60 && hist.atras.length && hist.atras[hist.atras.length - 1] !== marcador; n++) {
      const antes = hist.atras.length;
      await deshacerDoc();
      if (hist.atras.length >= antes) break;   // no ha podido deshacer (ocupado): no se insiste
    }
    soltarHerr();
    aviso(t("tcPunteroTirado"));
  }
  function soltarHerr() {
    const origen = pt && pt.origen;   // el botón de la herramienta (u otro sitio) desde el que se empezó
    acabarPuntero();
    const h = window.herrAnotarActual && window.herrAnotarActual();
    if (h && window.elegirHerrAnotar) window.elegirHerrAnotar(h);   // otra vez la misma = se suelta
    irAlOrigen(origen);   // sin sitio guardado (se empezó desde el documento), al documento
  }
  /** anotar.js: ha cambiado la herramienta (o se ha salido de Anotar). */
  window.alCambiarHerrAnotar = h => {
    if (h !== quitadoRaton) quitadoRaton = null;   // otra herramienta (o ninguna): el puntero de teclado vuelve a valer
    if (!encendido() || pantalla() !== "visor" || !Visor.abierto()) { acabarPuntero(); return; }
    if (h && h === quitadoRaton) return;   // 3-dic: se está usando con el ratón; antes el puntero volvía tras cada trazo
    if (h && CON_PUNTERO.includes(h)) {
      if (!pt || pt.herr !== h) setTimeout(() => { const a = window.herrAnotarActual && window.herrAnotarActual(); if (a === h) empezarPuntero(h); }, 0);
      else pintarPuntero();
    } else acabarPuntero();
  };
  // con el ratón de verdad el puntero de teclado se esconde (la herramienta sigue puesta y se usa con el ratón)
  // (y no vuelve a salir hasta que se cambia de herramienta o se vuelve a elegir la misma)
  let quitadoRaton = null;
  document.addEventListener("pointerdown", e => { if (pt && e.isTrusted && e.pointerType === "mouse") { quitadoRaton = pt.herr; acabarPuntero(); } }, true);

  // ---------------------------------------------------------------- 6. lista de atajos (?)
  function teclas() { const p = t("tcTeclas").split("|"); return { may: p[0], intro: p[1], supr: p[2], ini: p[3], fin: p[4], esp: p[5], flechas: p[6] }; }
  function abrirAyuda() {
    if ($("tec-ayuda")) { cerrarAyuda(); return; }
    const K = teclas();
    const kb = s => s.split(" / ").map(o => o.split(" · ").map(x => `<kbd>${eh(x)}</kbd>`).join(" ")).join(" / ");   // « / » = o; « · » = una y luego otra
    const sec = (tit, filas) => `<h3>${eh(t(tit))}</h3><table>${filas.map(([k, d]) => `<tr><td>${kb(k)}</td><td>${eh(t(d))}</td></tr>`).join("")}</table>`;
    const html =
      sec("tcSecMover", [["Tab / " + K.may + "+Tab", "tcAyTab"], [K.flechas, "tcAyFlechas"], [K.intro + " / " + K.esp, "tcAyIntro"], ["Esc", "tcAyEsc"],
        ["F", "tcAyF"], ["Ctrl+K", "tcAyK"], ["?", "tcAyAyuda"]]) +
      sec("tcSecGeneral", [["Ctrl+O", "abrirArchivo"], ["Ctrl+Tab", "tcAyPest"], ["Ctrl+1…9", "tcAyPestN"], ["Ctrl+W", "pestCerrar"], ["Ctrl+N", "ventanaOtra"], ["Ctrl+" + K.may + "+N", "ventanaNueva"], ["Ctrl+S", "guardar"],
        ["Ctrl+" + K.may + "+S", "guardarCopia"], ["Ctrl+Z / Ctrl+Y", "tcAyDeshacer"], ["Ctrl+,", "ajustes"], ["Alt+← / Alt+→", "tcAyAtras"]]) +
      sec("tcSecDoc", [["J / K", "tcAyJK"], [K.esp + " / " + K.may + "+" + K.esp, "tcAyEspacio"], ["N / P", "tcAyNP"], [K.ini + " / " + K.fin, "tcAyIniFin"],
        ["G / Ctrl+G", "irPaginaTitulo"], ["+ / − / 0", "tcAyZoom"], ["A / E", "tcAyAjuste"], ["/ / Ctrl+F", "buscar"], ["I", "pcIndice"],
        ["M · a-z", "tcMarcar"], ["' · a-z", "tcVolverMarca"], ["F11", AJ.f11 === "ventana" ? "vcMenu" : "cpMenu"], ["F5", "prMenu"]]) +
      sec("tcSecHerr", [["1 … 7", "tcAyBarrita"]]) +
      sec("tcSecTexto", [["F7", "tcCursor"], [K.may + "+" + K.flechas, "tcAySelec"], ["Ctrl+" + K.flechas, "tcAyPalabras"], ["R / S / T", "tcAyRST"], ["C", "tcAyCopiar"],
        ["S / " + K.may + "+S", "tcAnotSig"], [K.intro, "tcAyMenuAnot"], [K.supr, "anBorrar"]]) +
      sec("tcSecPaginas", [[K.flechas, "tcAyPagFlechas"], [K.esp, "tcAyPagMarcar"], ["Ctrl+" + K.flechas, "tcAyPagMover"], ["R / " + K.may + "+R", "tcAyPagGirar"],
        [K.supr, "tcAyPagBorrar"], ["Ctrl+A", "tcAyPagTodas"]]) +
      sec("tcSecPuntero", [[K.flechas, "tcAyPuntero"], [K.esp + " / " + K.intro, "tcAyPunteroEsp"], ["Tab / " + K.may + "+Tab", "tcAyPunteroTab"], ["G", "tcAyPunteroG"], ["Esc", "tcAyPunteroEsc"]]);
    const f = document.createElement("section");
    f.id = "tec-ayuda"; f.className = "fondo-caja";
    f.innerHTML = `<div class="caja"><h2>${eh(t("tcAtajos"))}</h2><div class="tec-ay-cuerpo">${html}</div>` +
      `<div class="apie"><button id="tec-ay-cerrar">${eh(t("cerrar"))}</button></div></div>`;
    document.body.appendChild(f);
    f.onclick = e => { if (e.target === f) cerrarAyuda(); };
    $("tec-ay-cerrar").onclick = cerrarAyuda;
    $("tec-ay-cerrar").focus();
  }
  function cerrarAyuda() { const f = $("tec-ayuda"); if (f) f.remove(); }
  /** Flechas, Re/Av Pág, Espacio, Inicio y Fin mueven la lista de atajos (el foco se queda en «Cerrar»). */
  function desplazarAyuda(k, may) {
    const c = document.querySelector("#tec-ayuda .tec-ay-cuerpo"); if (!c) return false;
    const linea = 40, pag = Math.max(linea, c.clientHeight - linea);
    const d = { ArrowDown: linea, ArrowUp: -linea, PageDown: pag, PageUp: -pag, " ": may ? -pag : pag, Home: -c.scrollHeight, End: c.scrollHeight }[k];
    if (d === undefined) return false;
    c.scrollBy({ top: d, behavior: "smooth" });
    return true;
  }

  // ---------------------------------------------------------------- acciones para la paleta (Ctrl+K)
  /** Acciones que no son herramientas, con su atajo: [{id, ic, nom, atajo, hacer}]. «q» ya normalizada; numero = página pedida. */
  function acciones(q, norm) {
    const enVisor = pantalla() === "visor" && Visor.abierto();
    const K = teclas(), on = encendido();
    const L = [
      ["irpag", "pagina", t("irPaginaTitulo"), "G", enVisor, () => irAPagina()],
      ["primera", "pagina", t("tcPrimera"), K.ini, enVisor, () => Visor.irA(0)],
      ["ultima", "pagina", t("tcUltima"), K.fin, enVisor, () => Visor.irA(Visor.total() - 1)],
      ["ancho", "ver", t("tcAncho"), "A", enVisor, () => Visor.ajustar("ancho")],
      ["entera", "ver", t("tcEntera"), "E", enVisor, () => Visor.ajustar("pagina")],
      ["zoom100", "ver", t("tcZoom100"), "0", enVisor, () => Visor.zoomA100()],
      ["buscar", "lupa", t("buscar"), "Ctrl+F", enVisor, () => abrirBusqueda()],
      ["completa", "completa", t("cpMenu"), AJ.f11 === "ventana" ? "" : "F11", enVisor, () => pantallaCompletaVisor(true)],   // con F11 en «ventana», la total va sin atajo
      ["ventana", "completa", t(ventanaCompleta ? "vcSalir" : "vcMenu"), "F11", AJ.f11 === "ventana", () => ventanaCompletaApp(!ventanaCompleta)],
      ["presentacion", "presentacion", t("prMenu"), "F5", enVisor && esPdf, () => Presentacion.abrir()],
      ["cursor", "cursor", t("tcCursor"), "F7", enVisor && esPdf, () => entrarCursor()],
      ["anot", "notaan", t("tcAnotSig"), "S", enVisor && esPdf, () => recorrerAnot(1)],
      ["indicep", "indice", t("pcIndice"), "I", enVisor && esPdf, () => panelColumna("indice")],
      ["comentp", "comentarios", t("pcComentarios"), "", enVisor && esPdf, () => panelColumna("comentarios")],
      ["adjp", "adjunto", t("adTitulo"), "", enVisor && esPdf, () => panelColumna("adjuntos")],
      ["deshacer", "deshacer", t("deshacer"), "Ctrl+Z", enVisor, () => deshacerDoc()],
      ["rehacer", "rehacer", t("rehacer"), "Ctrl+Y", enVisor, () => rehacerDoc()],
      ["guardar", "editar", t("guardar"), "Ctrl+S", enVisor, () => guardarCambios()],
      ["copia", "doc", t("guardarCopia"), "Ctrl+" + K.may + "+S", enVisor, () => guardarCopiaCambios()],
      ["abrir", "doc", t("abrirArchivo"), "Ctrl+O", true, () => elegirYAbrir()],
      ["otraventana", "doc", t("ventanaOtra"), "Ctrl+N", Plataforma.hayVentanas(), () => otraVentana()],
      ["letras", "cursor", t("tcLetras"), "F", true, () => setTimeout(abrirLetras, 60)],
      ["ajustes", "rueda", t("ajustes"), "Ctrl+,", true, () => irAjustes()],
      ["atajos", "rueda", t("tcAtajos"), "?", true, () => abrirAyuda()]
    ].filter(a => a[4]).map(([id, icono, nom, atajo, , hacer]) => ({ id, ic: icono, nom, atajo, hacer }))
      // sin el modo teclado: fuera lo que luego necesita sus teclas (cursor, anotaciones, letras, lista) y las teclas sueltas no se enseñan
      .filter(a => on || !["cursor", "anot", "letras", "atajos"].includes(a.id))
      .map(a => (on || /Ctrl|^F\d/.test(a.atajo) ? a : { ...a, atajo: "" }));
    if (!q) return [];
    const num = /^\d+$/.test(q) ? parseInt(q, 10) : 0;
    const out = L.filter(a => norm(a.nom).includes(q));
    if (enVisor && num >= 1 && num <= Visor.total()) out.unshift({ id: "irpagn", ic: "pagina", nom: t("tcIrPaginaN", num), atajo: "", hacer: () => Visor.irA(num - 1) });
    return out;
  }

  // ---------------------------------------------------------------- reparto de teclas
  function ocupado() {
    return (typeof Presentacion !== "undefined" && Presentacion.abierta()) || (window.anotMoviendo && window.anotMoviendo()) || !$("cargando").hidden;
  }
  const usado = e => { e.preventDefault(); e.stopImmediatePropagation(); };
  // Mayús+Tab en GTK es «ISO_Left_Tab»; según la versión de WebKitGTK llega así o como «Tab». Si se escapara, el navegador
  // haría su Tab normal (miniatura a miniatura, o a sitios que no se ven: el «Tab perdido»)
  const esTab = e => e.key === "Tab" || e.key === "ISO_Left_Tab" || e.keyCode === 9;

  /** Re/Av Pág mueven el PDF estés donde estés en el visor (barras, miniaturas, paneles, búsqueda), con el modo teclado
   *  y sin él, y sin quitar el foco de donde está (3-dic, lo pidió D). No en ventanas encima, en la rejilla de Organizar,
   *  en textos de varias líneas ni en desplegables, que usan esas teclas para lo suyo. */
  function pasarPagina(e) {
    const k = e.key; if (k !== "PageDown" && k !== "PageUp") return false;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
    if (letras || capa() || !$("ajustes").hidden || pantalla() !== "visor" || !Visor.abierto()) return false;
    const act = document.activeElement;
    const enDoc = !act || act === document.body || act === area() || (act.closest && act.closest("#area"));
    if (enDoc && encendido()) return false;   // en el documento con el modo teclado: lo de siempre (teclaDocumento, cursor)
    // el desplegable de zoom de abajo NO: se queda con el foco tras elegir «Ajustar al ancho» y Av Pág le cambiaba la opción (→ 50 %)
    if (act && (act.isContentEditable || (/^(TEXTAREA|SELECT)$/.test(act.tagName) && act.id !== "pil-zoom") || (act.matches && act.matches(".org-pag")))) return false;
    if (cursor) salirCursor(true);   // el foco ya no está en el documento: fuera el cursor, como con cualquier otra tecla
    desplazar(k === "PageDown" ? pantallaDoc() : -pantallaDoc());
    return true;
  }

  document.addEventListener("keydown", e => {
    if (e.isComposing || ocupado()) return;
    if (e.repeat && teclaEnCurso && e.key === teclaEnCurso.key) horaFiable = e.timeStamp !== teclaEnCurso.timeStamp;
    teclaEnCurso = e;
    if (pasarPagina(e)) { usado(e); return; }
    if (e.key === "Escape") trasEscape();
    const act = document.activeElement, k = e.key;
    const mod = e.ctrlKey || e.metaKey || e.altKey;
    if (!encendido()) {   // sin el modo teclado: solo los atajos con Ctrl y las filas de Recientes
      if (act && act.getAttribute && act.getAttribute("role") === "button" && act.tagName !== "BUTTON" && !mod && (k === "Enter" || k === " ")) { usado(e); act.click(); return; }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !capa()) atajoCtrl(e);
      return;
    }
    if (letras) { usado(e); teclaLetras(e); return; }

    if ($("tec-ayuda") && (k === "Escape" || (k === "?" && !enCampo(act)))) { usado(e); cerrarAyuda(); return; }
    if ($("tec-ayuda") && !mod && desplazarAyuda(k, e.shiftKey)) { usado(e); return; }   // leer la lista con el teclado, como un documento
    if (cursor && !(act === area() || (act && act.closest && act.closest("#area")))) salirCursor(true);   // el foco se ha ido a otro sitio (Tab, paleta…): fuera el cursor, que no se coma lo que se escribe
    if (cursor && teclaCursorSincrono(e)) return;
    if (pt && !capa() && $("ajustes").hidden && teclaPuntero(e)) { usado(e); return; }

    // Tab y F6: de zona en zona (también desde un cuadro de texto, para no quedarse atrapado)
    if ((esTab(e) && !e.ctrlKey && !e.metaKey && !e.altKey) || (k === "F6" && !mod)) {
      if (tab(e.shiftKey || k === "ISO_Left_Tab", k === "F6")) usado(e);
      return;
    }
    if (capa()) {   // con una ventana encima solo F (letras) y lo suyo
      if (k.toLowerCase() === "f" && !e.shiftKey && !mod && !enCampo(act) && capa() !== $("menu")) { usado(e); abrirLetras(); }
      return;
    }
    // pestañas (son <div>): Intro o Espacio la abren, Supr la cierra
    if (act && act.matches(".pt[data-id]") && !mod) {
      if (k === "Enter" || k === " ") { usado(e); act.click(); return; }
      if (k === "Delete") { usado(e); const x = act.querySelector("[data-cerrar]"); if (x) x.click(); return; }
    }
    // cosas que hacen de botón sin serlo (filas de recientes…): Intro o Espacio las pulsan
    if (act && act.getAttribute && act.getAttribute("role") === "button" && act.tagName !== "BUTTON" && !mod && (k === "Enter" || k === " ")) { usado(e); act.click(); return; }
    if (teclaOrganizar(e)) { usado(e); return; }
    if (!mod && flechaEnBarra(e)) { usado(e); return; }
    // Escape en una barra del visor o en las miniaturas: de vuelta al documento (la búsqueda y los paneles cierran con lo suyo)
    if (k === "Escape" && !mod && pantalla() === "visor" && Visor.abierto() && act && act.closest && act.closest(MARCO + ", #minis") && !enCampo(act)) {
      usado(e); area().focus({ preventScroll: true }); return;
    }

    if ((e.ctrlKey || e.metaKey) && !e.altKey) { atajoCtrl(e); return; }
    if (e.altKey || enCampo(act)) return;

    if (k === "F7" && pantalla() === "visor") { usado(e); entrarCursor(); return; }
    if (k === "?") { usado(e); abrirAyuda(); return; }
    if (k.toLowerCase() === "f" && !e.shiftKey) { usado(e); abrirLetras(); return; }   // también con Bloq Mayús

    if (pantalla() !== "visor" || !Visor.abierto() || !$("ajustes").hidden) return;
    // la anotación marcada con S: Intro (o la tecla de menú) abre su menú; Escape la suelta
    if (anotVista && window.anotTeclado && window.anotTeclado.seleccionada()) {
      if (k === "Enter" || k === "ContextMenu") { if (menuAnot()) { usado(e); return; } }
      if (k === "Escape") { usado(e); window.anotTeclado.soltar(); anotVista = null; return; }
    }
    // las teclas del documento valen con el foco en el documento o en ningún sitio; en una barra, las flechas y la barra espaciadora son de la barra
    const enDoc = !act || act === document.body || act === area() || act.closest("#area");
    if (!enDoc && (/^Arrow|^Page|^Home$|^End$/.test(k) || k === " " || k === "Enter")) return;
    if (enDoc && act !== area() && (/^Arrow|^Page/.test(k) || k === " ")) area().focus({ preventScroll: true });
    if (teclaDocumento(e)) usado(e);
  }, true);

  /** Atajos con Ctrl (valen con el modo teclado y sin él). */
  function atajoCtrl(e) {
    const k = e.key, p = pantalla();
    if (!$("ajustes").hidden) return;
    if (k.toLowerCase() === "g" && !e.shiftKey && p === "visor" && Visor.abierto()) { usado(e); irAPagina(); return; }
    if (k === "," && (p === "visor" || p === "inicio")) { usado(e); irAjustes(); return; }
    if (/^[1-9]$/.test(k) && typeof pests !== "undefined" && pests.length && (p === "visor" || p === "inicio")) {
      usado(e); const x = k === "9" ? pests[pests.length - 1] : pests[+k - 1]; if (x) activarPestana(x.id);
    }
  }
  // el cursor necesita respuesta en la misma tecla (preventDefault) aunque marcar sea asíncrono
  function teclaCursorSincrono(e) {
    const k = e.key;
    const propia = ["Escape", "F7", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(k) || (!e.ctrlKey && !e.metaKey && !e.altKey && k.length === 1);
    if (!propia) return false;
    usado(e);
    teclaCursor(e);
    return true;
  }
  // clic con el ratón: fuera el cursor de teclado y las letras
  document.addEventListener("pointerdown", () => { if (cursor) salirCursor(true); cerrarLetras(); }, true);
  // al mover la rueda las letras se quedarían fuera de su botón: se quitan (se vuelven a sacar con F)
  document.addEventListener("wheel", () => { if (letras) cerrarLetras(); }, { capture: true, passive: true });

  // dónde estaba el foco en cada pestaña (3-dic, lo pidió D): al volver con Ctrl+Tab (o con el ratón) se vuelve allí.
  // id de pestaña → {zona: "doc" | "minis" | "marco", el: WeakRef}. Lo de la fila de pestañas no cuenta (se vuelve a «Páginas»),
  // y mientras se cambia de pestaña no se apunta nada (el foco va y viene solo).
  const focoPest = new Map();
  document.addEventListener("focusin", e => {
    if (!encendido() || typeof pestActiva === "undefined" || !pestActiva || ocupadoPest || pantalla() !== "visor") return;
    const el = e.target;
    if (!el.closest || el.closest("#pestanas")) return;
    const zona = el === area() || el.closest("#area") ? "doc" : el.closest("#minis") ? "minis" : "marco";
    focoPest.set(pestActiva, { zona, el: new WeakRef(el) });
  });
  /** Pone el foco donde se dejó en la pestaña activa o, si no hay nada apuntado (o ya no se ve), en «Páginas». */
  function volverAlFoco() {
    if (capa() || !Visor.abierto() || pantalla() !== "visor") return;
    const f = typeof pestActiva !== "undefined" && pestActiva ? focoPest.get(pestActiva) : null;
    if (f && f.zona === "doc") { area().focus({ preventScroll: true }); return; }
    if (f && f.zona === "minis") { const zm = zonas().find(z => z.tipo === "minis"); if (zm) { entrar(zm); return; } }
    const el = f && f.zona === "marco" && f.el.deref();
    if (vale(el) && parada(el)) { enfocar(el); return; }
    const b = $("bminis");   // se empieza en «Páginas»; desde ahí, Tab al documento (o a las miniaturas si están abiertas)
    if (b && visible(b)) enfocar(b); else area().focus({ preventScroll: true });
  }
  /** pestanas.js: se ha cambiado (o cerrado) una pestaña. */
  function alCambiarPestana() {
    if (typeof pests !== "undefined") for (const id of focoPest.keys()) if (!pests.some(p => p.id === id)) focoPest.delete(id);
    if (!encendido() || pantalla() !== "visor") return;
    salirCursor(); acabarPuntero(); anotVista = null; pendiente = null; cerrarLetras();
    setTimeout(volverAlFoco, 60);   // después del focusout de abajo, que mandaría el foco al documento
  }

  // al abrir el visor (o volver a él) el teclado va adonde se dejó en esa pestaña («Páginas» la primera vez), si no estaba ya en otro sitio
  const alCambiarPantalla = () => {
    if (!encendido()) return;
    const act = document.activeElement;
    if (!$("visor").hidden && (!act || act === document.body || !visible(act) || act.closest("#inicio"))) setTimeout(volverAlFoco, 50);
    if ($("visor").hidden) { salirCursor(); acabarPuntero(); anotVista = null; }
  };
  new MutationObserver(alCambiarPantalla).observe($("visor"), { attributes: true, attributeFilter: ["hidden"] });
  // menús (⋮, «Más herramientas», desplegables…): al abrirse con el teclado el foco entra en la primera opción (dentro, flechas);
  // al cerrarse sin que la opción lleve el foco a otro sitio (Escape, o una opción que no abre nada) vuelve al botón que lo abrió
  let abridor = null, volverA = null;
  new MutationObserver(() => {
    if (!encendido()) return;
    const m = $("menu");
    if (!m.hidden) {
      abridor = typeof menuBoton !== "undefined" && menuBoton instanceof Element ? menuBoton : null;
      if (!m.contains(document.activeElement) && (!abridor || document.activeElement === abridor || document.activeElement === document.body)) {
        const b = m.querySelector("button.este:not(:disabled)") || m.querySelector("button:not(:disabled)");
        if (b) b.focus({ preventScroll: true });
      }
    } else { volverA = abridor; abridor = null; setTimeout(() => { volverA = null; }, 300); }
  }).observe($("menu"), { attributes: true, attributeFilter: ["hidden"] });
  // al cerrarse una ventana o un menú el foco se queda en nada: vuelve al botón del menú o, en el visor, al documento
  document.addEventListener("focusout", () => encendido() && setTimeout(() => {
    const act = document.activeElement;
    if ((act && act !== document.body) || capa() || letras) return;
    if (vale(volverA)) { enfocar(volverA); volverA = null; return; }
    if (pantalla() === "visor" && Visor.abierto()) area().focus({ preventScroll: true });
  }, 0));

  // al abrirse un panel a la derecha (Organizar, Marca de agua, Índice…) el teclado entra ya en él, en su primer bloque
  // (3-dic, lo pidió D): sin ir dándole al Tab hasta llegar. Solo cuando se abre o cambia de grupo/subvista, no en cada repintado.
  let clavePanel = "";
  function alPanel() {
    if (!encendido() || pantalla() !== "visor") { clavePanel = ""; return; }
    const b = $("bandeja"), p = $("pcol");
    const abierto = !b.hidden && visible(b) ? b : (p && !p.hidden && visible(p)) ? p : null;
    const h2 = abierto && abierto.querySelector("h2");
    const clave = abierto ? abierto.id + ":" + (typeof grupoAbierto !== "undefined" ? grupoAbierto : "") + ":" + (h2 ? h2.textContent : "") : "";
    if (clave === clavePanel) return;
    clavePanel = clave;
    if (abierto && !pt) entrarPanel(abierto, 0);
  }
  function entrarPanel(el, n) {
    setTimeout(() => {
      if (!el.isConnected || el.hidden || capa() || !$("ajustes").hidden || pt) return;
      if (el.contains(document.activeElement) && document.activeElement.id !== "hd-volver") return;   // ya está dentro
      if (!hayEnfocable(el)) { if (n < 10) entrarPanel(el, n + 1); return; }   // se rellena después (Índice, Adjuntos…)
      const bs = bloques({ tipo: "panel", els: [el] }); if (!bs.length) return;
      // en una subvista lo primero es la flecha de volver: se empieza en lo que viene después
      const b0 = bs[0], i = b0.els[0] && b0.els[0].id === "hd-volver" ? 1 : 0;
      if (!b0.lista && b0.els[i]) enfocar(b0.els[i]); else if (bs[1] && i) entrarBloque(bs[1]); else entrarBloque(b0);
      el.scrollTop = 0;
    }, n ? 100 : 40);
  }
  ["bandeja", "pcol"].forEach(id => { const el = $(id); if (el) new MutationObserver(alPanel).observe(el, { attributes: true, attributeFilter: ["hidden"] }); });
  ["caja-bandeja", "caja-pcol"].forEach(id => { const el = $(id); if (el) new MutationObserver(alPanel).observe(el, { childList: true }); });

  // nombre de los iconos sin texto (columna de la derecha y demás barras con solo icono): con el teclado no hay ratón que deje
  // ver su «title», así que al pararse un momento en uno sale su nombre al lado (3-dic, lo pidió D). En la columna de la derecha,
  // a su izquierda; en las demás, debajo.
  let globo = null, relojGlobo = 0;
  function quitarGlobo() { clearTimeout(relojGlobo); if (globo) { globo.remove(); globo = null; } }
  document.addEventListener("focusin", e => {
    quitarGlobo();
    if (!encendido()) return;
    const el = e.target;
    if (!el.matches || !el.matches("button[title], button[aria-label]") || capa()) return;
    if ((el.textContent || "").trim()) return;   // ya enseña su nombre
    const nom = el.getAttribute("title") || el.getAttribute("aria-label"); if (!nom) return;
    relojGlobo = setTimeout(() => {
      if (document.activeElement !== el || !visible(el)) return;
      const r = el.getBoundingClientRect(), z = zoomDoc();
      globo = document.createElement("div"); globo.className = "tec-globo"; globo.textContent = nom;
      document.body.appendChild(globo);
      const w = globo.offsetWidth * z, h = globo.offsetHeight * z;
      let x, y;
      if (el.closest("#colicon")) { x = r.left - w - 8; y = r.top + (r.height - h) / 2; globo.classList.add("izq"); }
      else { x = Math.min(Math.max(4, r.left + (r.width - w) / 2), innerWidth - w - 4); y = r.bottom + 6; if (y + h > innerHeight - 4) y = r.top - h - 6; }
      globo.style.left = Math.max(4, x) / z + "px"; globo.style.top = Math.max(4, y) / z + "px";
    }, 700);
  });
  document.addEventListener("focusout", quitarGlobo);
  document.addEventListener("pointerdown", quitarGlobo, true);
  document.addEventListener("wheel", quitarGlobo, { capture: true, passive: true });

  /** app.js (aplicarAjustes): se ha puesto o quitado el modo teclado. */
  let antes = encendido();   // app.js ya ha leído los ajustes (iniciar) antes de cargarse este archivo
  function alAjustes() {
    const on = encendido();
    if (on === antes) return;
    antes = on;
    if (!on) { cerrarLetras(); salirCursor(); acabarPuntero(); cerrarAyuda(); anotVista = null; pendiente = null; recordado.clear(); focoPest.clear(); $q("#minis .mini").forEach(b => b.removeAttribute("tabindex")); return; }
    $q("#minis .mini").forEach(b => { b.tabIndex = -1; });
    aviso(t("tcModoAviso"));
    if (pantalla() === "visor" && Visor.abierto() && $("ajustes").hidden) area().focus({ preventScroll: true });
  }

  return { acciones, abrirAyuda, abrirLetras, entrarCursor, alAjustes, alCambiarPestana, encendido };
})();
