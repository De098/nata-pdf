// Nata PDF: sacar las tablas a una hoja de cálculo (.csv que abren Excel, LibreOffice Calc y Google Sheets). Va en la bandeja «Convertir»
// (vista «tablas»), junto a «Sacar el texto». Solo sirve con PDF que tienen texto (no con escaneados).
// Cómo encuentra las tablas, con el texto y su posición que da pdf.js: junta los trozos en líneas por su altura, parte cada línea en
// celdas donde hay un hueco ancho, y un bloque de 2 o más líneas seguidas con varias celdas es una tabla. Las columnas de cada tabla
// salen de los huecos en blanco que la cruzan de arriba abajo, así una celda que falta en una fila no descoloca las demás.
// Se carga después de convertir.js y antes de app.js. tablasDePagina y aCsv no tocan la pantalla (se prueban en node).
"use strict";

const Tablas = (() => {
  /** items: [{str, x, y, w, h}] (y hacia arriba, como en el PDF). Devuelve las líneas: [{y, h, celdas:[{x0, x1, txt}]}] de arriba abajo. */
  function lineas(items) {
    const its = items.filter(i => i.str && i.str.trim() && i.h > 0).sort((a, b) => b.y - a.y || a.x - b.x);
    const res = [];
    for (const it of its) {
      const l = res.find(r => Math.abs(r.y - it.y) < Math.max(r.h, it.h) * 0.5);
      if (l) l.items.push(it); else res.push({ y: it.y, h: it.h, items: [it] });
    }
    res.sort((a, b) => b.y - a.y);
    for (const l of res) {
      l.items.sort((a, b) => a.x - b.x);
      const celdas = [];
      for (const it of l.items) {
        const c = celdas[celdas.length - 1], hueco = c ? it.x - c.x1 : Infinity;
        if (c && hueco < Math.max(l.h, it.h) * 1.1) {   // hueco de una letra o menos: misma celda
          c.txt += (hueco > it.h * 0.15 && !/\s$/.test(c.txt) && !/^\s/.test(it.str) ? " " : "") + it.str;
          c.x1 = Math.max(c.x1, it.x + it.w);
        } else celdas.push({ x0: it.x, x1: it.x + it.w, txt: it.str });
      }
      celdas.forEach(c => { c.txt = c.txt.replace(/\s+/g, " ").trim(); });
      l.celdas = celdas; delete l.items;
    }
    return res;
  }

  /** Tablas de una página: [[fila, fila…]] con cada fila [texto de cada columna]. todo: también las líneas sueltas (una columna). */
  function tablasDePagina(items, todo) {
    const ls = lineas(items), bloques = [];
    let actual = null;
    ls.forEach((l, i) => {
      const varias = l.celdas.length >= 2;
      const pegada = actual && i > 0 && (ls[i - 1].y - l.y) < Math.max(ls[i - 1].h, l.h) * 3;   // sin un hueco grande entre líneas
      if (varias && actual && pegada) actual.push(l);
      else if (varias) { actual = [l]; bloques.push(actual); }
      else if (actual && pegada && l.celdas.length === 1 && i + 1 < ls.length && ls[i + 1].celdas.length >= 2) actual.push(l);   // fila con una sola celda en medio de la tabla
      else { actual = null; if (todo) bloques.push([l]); }
    });
    return bloques.filter(b => todo || b.length >= 2).map(columnas);
  }

  /** Reparte las celdas de un bloque en columnas según los huecos que lo cruzan entero. */
  function columnas(bloque) {
    const tramos = bloque.flatMap(l => l.celdas.map(c => [c.x0, c.x1])).sort((a, b) => a[0] - b[0]);
    const unidos = [];
    for (const [a, b] of tramos) {
      const u = unidos[unidos.length - 1];
      if (u && a <= u[1] + 1) u[1] = Math.max(u[1], b); else unidos.push([a, b]);
    }
    // cada tramo unido es una columna; una celda va a la columna donde cae su centro
    return bloque.map(l => {
      const fila = new Array(unidos.length).fill("");
      for (const c of l.celdas) {
        const m = (c.x0 + c.x1) / 2;
        let k = unidos.findIndex(u => m >= u[0] - 1 && m <= u[1] + 1);
        if (k < 0) k = 0;
        fila[k] = fila[k] ? fila[k] + " " + c.txt : c.txt;
      }
      return fila;
    });
  }

  /** Lista de tablas → texto CSV (con BOM para que Excel lea bien los acentos). Entre tabla y tabla, una línea en blanco. */
  function aCsv(tablas, sep) {
    const campo = v => (/["\r\n]/.test(v) || v.includes(sep) || /^\s|\s$/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
    return "﻿" + tablas.map(t => t.map(f => f.map(campo).join(sep)).join("\r\n")).join("\r\n\r\n") + "\r\n";
  }

  /** Trozos de texto de una página de pdf.js en coordenadas de la página (sin los girados). */
  async function itemsDePagina(d, i) {
    const p = await d.getPage(i + 1), tc = await p.getTextContent();
    const res = [];
    for (const it of tc.items) {
      if (!it.str) continue;
      const [a, b, c, dd, e, f] = it.transform;
      if (Math.abs(b) > 0.01 || Math.abs(c) > 0.01) continue;   // texto girado: no forma parte de una tabla normal
      res.push({ str: it.str, x: e, y: f, w: it.width, h: it.height || Math.abs(dd) || Math.abs(a) });
    }
    p.cleanup();
    return res;
  }

  // ---------------------------------------------------------------- pantalla (vista «tablas» de Convertir)
  function formulario(c) {
    botonVolverCv(c);
    const sepDef = (typeof LOCALE === "function" && /^(en)/.test(LOCALE())) ? "," : ";";
    c.insertAdjacentHTML("beforeend", `<h3 class="cv-sub">${eh(t("tbTitulo"))}</h3><p class="nota">${eh(t("tbAyuda"))}</p>` +
      campoCv("tb-sep", "tbSeparador", [[";", t("tbPuntoComa")], [",", t("tbComa")]], sepDef) +
      campoPaginasCv("tb") + interruptor("tb-todo", "tbTodo", false) +
      `<div class="org-fila"><button id="tb-ir" class="primario">${eh(t("tbBoton"))}</button></div>`);
    $("tb-pags").onchange = () => { $("tb-rango").hidden = $("tb-pags").value !== "rango"; };
    $("tb-ir").onclick = () => { contarUso("tablas"); sacar(); };
  }
  async function sacar() {
    if (ocupadoCv || ocupadoOrg || !Visor.abierto() || !esPdf) return;
    const n = Visor.total(), modo = $("tb-pags").value;
    let idx;
    if (modo === "todas") idx = Array.from({ length: n }, (_, i) => i);
    else if (modo === "marcadas") idx = marcadas().filter(i => i < n);
    else { const r = leerRangos($("tb-rango").value, n); if (!r) { aviso(t("orgRangoMal", n)); return; } idx = [...new Set(r.flat())].sort((a, b) => a - b); }
    if (!idx.length) { aviso(t("hdNingunaPag")); return; }
    const sep = $("tb-sep").value, todo = $("tb-todo").checked;
    ocupadoCv = true; ocupado(true);
    let d = null, tablas = [], conTexto = false;
    try {
      d = await abrirParaConvertir();
      for (let k = 0; k < idx.length; k++) {
        progreso(t("cvPagX", k + 1, idx.length));
        const its = await itemsDePagina(d, idx[k]);
        if (its.length) conTexto = true;
        tablas.push(...tablasDePagina(its, todo));
      }
    } catch (e) { aviso(t("cvError")); return; }
    finally { ocupadoCv = false; ocupado(false); if (d) d.destroy(); }
    if (!conTexto) { aviso(t("tbSinTexto")); return; }
    if (!tablas.length) { aviso(t("tbNinguna")); return; }
    const bytes = new TextEncoder().encode(aCsv(tablas, sep));
    try {
      const ref = await Plataforma.guardarComo(nombreBase() + ".csv", bytes, "csv");
      if (ref || Plataforma.nombre === "web") aviso(t("tbHecho", tablas.length));
    } catch (e) { aviso(t("errGuardar")); }
  }
  return { lineas, tablasDePagina, aCsv, itemsDePagina, formulario };
})();
if (typeof module !== "undefined") module.exports = Tablas;
