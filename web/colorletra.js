// Nata PDF: «Cambiar el color de la letra» (bandeja «Convertir», vista «colorletra»).
// Sale la lista de colores que usa el TEXTO del documento (o solo de la página que se está viendo); se elige uno y el color
// nuevo, y se cambia SOLO la letra: los recuadros, rayas, fondos o dibujos de ese mismo color se quedan como estaban
// (ejemplo: un temario con los títulos en morado, que fotocopiado sale mal, y una franja morada arriba de cada página).
// Cómo: se recorre el contenido de cada página (y de sus formularios, Form XObjects) siguiendo el color de relleno y de trazo;
// justo antes de cada orden que pinta texto con el color elegido se pone el color nuevo y, antes de la siguiente orden que
// pinte otra cosa, se vuelve a poner el de antes. Nada más se toca (ni posiciones, ni fuentes, ni imágenes).
// Colores que entiende: gris, RGB, CMYK (también ICCBased y Cal*) y tintas planas (Separation) de función exponencial.
// El texto invisible (el de los escaneados con OCR) no cuenta. Se deshace como cualquier otro cambio (aplicarSalida).
// Se carga después de convertir.js (usa utilesLib, aStrBin, aBytesBin, deflarCv, cmykARgb, aplicarSalida) y antes de app.js.
// analizar y cambiar no tocan la pantalla (se pueden probar en node con pdf-lib).
"use strict";

const ColorLetra = (() => {
  const hex2 = v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0");
  const aHex = ([r, g, b]) => hex2(r) + hex2(g) + hex2(b);
  const fmt = v => { const s = (Math.round(v * 1000) / 1000).toFixed(3).replace(/0+$/, "").replace(/\.$/, ""); return s === "-0" ? "0" : s; };
  const SEGUROS = new Set(["BT", "ET", "Td", "TD", "Tm", "T*", "Tc", "Tw", "Tz", "TL", "Tf", "Ts", "Tr", "cm", "w", "J", "j", "M", "d", "ri", "i",
    "gs", "m", "l", "c", "v", "y", "h", "re", "BMC", "BDC", "EMC", "MP", "DP", "BX", "EX", "d0", "d1"]);
  const MUESTRA = new Set(["Tj", "TJ", "'", "\""]);
  const RELLENO_TR = [true, false, true, true, true, false, true, false];   // ¿usa el relleno según Tr (0-7)? 3 y 7 = invisible
  const TRAZO_TR = [false, true, true, false, false, true, true, false];

  // ---------------------------------------------------------------- espacios de color
  // n = componentes, ini = color al elegir el espacio con cs/CS (negro; en tinta plana, la tinta entera), aRgb = a RGB de 0 a 1
  const GRIS = { n: 1, ini: [0], aRgb: c => [c[0], c[0], c[0]] }, RGB = { n: 3, ini: [0, 0, 0], aRgb: c => c.slice(0, 3) };
  const CMYK = { n: 4, ini: [0, 0, 0, 1], aRgb: c => cmykARgb(c[0], c[1], c[2], c[3]) };
  /** Lector de espacios de color de unos recursos: nombre → {n, ini, aRgb(comps)} o null si no se sabe. */
  function espacios(L, U, res) {
    const N = U.N, dic = res && res.lookupMaybe(N("ColorSpace"), L.PDFDict), cache = new Map();
    const numeros = arr => arr instanceof L.PDFArray ? arr.asArray().map(x => { const q = arr.context.lookup(x); return q instanceof L.PDFNumber ? q.asNumber() : 0; }) : null;
    const dispositivo = nm => ({
      DeviceGray: GRIS, G: GRIS, CalGray: GRIS, DeviceRGB: RGB, RGB, CalRGB: RGB, DeviceCMYK: CMYK, CMYK
    }[nm] || null);
    const desdeObjeto = o => {
      if (o instanceof L.PDFName) return dispositivo(o.decodeText());
      if (!(o instanceof L.PDFArray) || !o.size()) return null;
      const p = o.lookup(0), nom = p instanceof L.PDFName ? p.decodeText() : "";
      if (nom === "CalRGB" || nom === "CalGray") return dispositivo(nom);
      if (nom === "ICCBased") {
        const s = o.lookup(1), nn = s && s.dict ? U.num(s.dict, "N") : 0;
        return nn === 1 ? dispositivo("DeviceGray") : nn === 3 ? dispositivo("DeviceRGB") : nn === 4 ? dispositivo("DeviceCMYK") : null;
      }
      if (nom === "Separation" && o.size() >= 4) {   // tinta plana: color alternativo por una función exponencial (tipo 2)
        const alt = desdeObjeto(o.lookup(2)), f = o.lookup(3), fd = f instanceof L.PDFDict ? f : f && f.dict;   // función directa o en flujo
        if (!alt || !(fd instanceof L.PDFDict) || U.num(fd, "FunctionType") !== 2) return null;
        const c0 = numeros(fd.lookup(N("C0"))) || [0], c1 = numeros(fd.lookup(N("C1"))) || [1], e = U.num(fd, "N") || 1;
        if (c0.length !== alt.n || c1.length !== alt.n) return null;
        return { n: 1, ini: [1], aRgb: c => { const t = Math.pow(Math.max(0, Math.min(1, c[0])), e); return alt.aRgb(c0.map((a, k) => a + t * (c1[k] - a))); } };
      }
      return null;   // Indexed, Lab, DeviceN, Pattern…: no se toca
    };
    return nombre => {
      if (cache.has(nombre)) return cache.get(nombre);
      let r = dispositivo(nombre);
      if (!r && nombre !== "Pattern" && dic) r = desdeObjeto(dic.lookup(N(nombre)));
      cache.set(nombre, r);
      return r;
    };
  }
  /** Estado de partida de un canal (relleno o trazo): negro en DeviceGray. orden = lo que hay que escribir para volver a él. */
  const inicial = trazo => ({ esp: GRIS, csTxt: "", colTxt: trazo ? "0 G" : "0 g", hex: "000000", nombrado: false });

  // ---------------------------------------------------------------- recorrido de un flujo de contenido
  /** Recorre el contenido (texto binario). o = {espacioDe, hexViejo, nuevo:[r,g,b] | null, rel, tra, tr, contar(hex, n),
   *  form(nombre, rel, tra, tr) → async nombre nuevo | null}. Con nuevo = null solo cuenta. Devuelve {txt, cambiado, fiable}. */
  async function recorrer(txt, o) {
    const sal = [];
    let pos = 0, ult = 0, toks = [], cambiado = false, fiable = true;
    let rel = o.rel, tra = o.tra, tr = o.tr || 0;
    const pila = [];
    let ponF = false, ponS = false;   // ¿está puesto ahora mismo el color nuevo en el relleno / trazo?
    const ws = c => c === " " || c === "\n" || c === "\r" || c === "\t" || c === "\f" || c === "\0";
    const delim = c => "()<>[]{}/%".includes(c);
    const meter = (en, texto) => { sal.push(txt.slice(ult, en), texto); ult = en; cambiado = true; };
    const vuelta = c => (c.csTxt ? c.csTxt + " " : "") + c.colTxt;
    const restaurar = en => {
      if (!ponF && !ponS) return;
      // un color con nombre de recurso que viene de fuera (formulario) puede no existir aquí: entonces no se sabe volver
      if ((ponF && rel.nombrado === "fuera") || (ponS && tra.nombrado === "fuera")) { fiable = false; }
      meter(en, "\n" + (ponF ? vuelta(rel) + "\n" : "") + (ponS ? vuelta(tra) + "\n" : ""));
      ponF = ponS = false;
    };
    const ponerColor = (c, nombre, nums, trazo) => {   // tras cs/sc/scn/g/rg/k: nuevo estado del canal
      if (nombre !== undefined) {
        const esp = o.espacioDe(nombre);
        c = { esp, csTxt: "/" + nombre.replace(/[^!-~]|[()<>[\]{}/%#]/g, ch => "#" + ch.charCodeAt(0).toString(16).padStart(2, "0")) + (trazo ? " CS" : " cs"),
          colTxt: "", nombrado: true, hex: null };
        if (esp) c.hex = aHex(esp.aRgb(esp.ini));
        return c;
      }
      return { ...c, colTxt: nums.txt, hex: c.esp && nums.v.length === c.esp.n ? aHex(c.esp.aRgb(nums.v)) : null };
    };
    while (pos < txt.length) {
      const ch = txt[pos];
      if (ws(ch)) { pos++; continue; }
      if (ch === "%") { while (pos < txt.length && txt[pos] !== "\n" && txt[pos] !== "\r") pos++; continue; }
      const ini = pos;
      if (ch === "(") {
        let p = 1, n = 0; pos++;
        while (pos < txt.length && p) { const d = txt[pos]; if (d === "\\") pos++; else if (d === "(") p++; else if (d === ")") p--; pos++; n++; }
        toks.push({ k: "s", a: ini, b: pos, n: Math.max(0, n - 1) }); continue;
      }
      if (ch === "<" && txt[pos + 1] === "<") { pos += 2; toks.push({ k: "p", a: ini, b: pos }); continue; }
      if (ch === ">" && txt[pos + 1] === ">") { pos += 2; toks.push({ k: "p", a: ini, b: pos }); continue; }
      if (ch === "<") { while (pos < txt.length && txt[pos] !== ">") pos++; pos++; toks.push({ k: "s", a: ini, b: pos, n: Math.floor((pos - ini - 2) / 2) }); continue; }
      if ("[]{}>)".includes(ch)) { pos++; toks.push({ k: "p", a: ini, b: pos }); continue; }
      if (ch === "/") {
        pos++; while (pos < txt.length && !ws(txt[pos]) && !delim(txt[pos])) pos++;
        toks.push({ k: "/", a: ini, b: pos, v: txt.slice(ini + 1, pos).replace(/#([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))) });
        continue;
      }
      while (pos < txt.length && !ws(txt[pos]) && !delim(txt[pos])) pos++;
      const w = txt.slice(ini, pos);
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) { toks.push({ k: "n", a: ini, b: pos, v: parseFloat(w) }); continue; }
      if (w === "true" || w === "false" || w === "null") { toks.push({ k: "p", a: ini, b: pos }); continue; }
      // ---- operador
      const T = toks, empieza = T.length ? T[0].a : ini;
      toks = [];
      if (w === "BI") {   // imagen en línea (puede ser una máscara pintada con el color de relleno): se salta entera
        restaurar(empieza);
        const m = /[\s]ID[\s]/g; m.lastIndex = pos; const r = m.exec(txt);
        let fin = txt.length;
        if (r) { const e = /[\s]EI(?=[\s]|$)/g; e.lastIndex = r.index + r[0].length; const re = e.exec(txt); if (re) fin = re.index + re[0].length; }
        pos = fin; continue;
      }
      if (MUESTRA.has(w)) {
        const usaF = RELLENO_TR[tr], usaS = TRAZO_TR[tr];
        const n = T.reduce((a, t) => a + (t.k === "s" ? t.n : 0), 0);
        if (o.contar && n) { if (usaF && rel.hex) o.contar(rel.hex, n); if (usaS && tra.hex) o.contar(tra.hex, n); }
        if (o.nuevo) {
          const quiereF = usaF && rel.hex === o.hexViejo, quiereS = usaS && tra.hex === o.hexViejo;
          if ((ponF && !quiereF && usaF) || (ponS && !quiereS && usaS)) restaurar(empieza);
          const [r, g, b] = o.nuevo.map(fmt);
          let poner = "";
          if (quiereF && !ponF) { poner += `${r} ${g} ${b} rg\n`; ponF = true; }
          if (quiereS && !ponS) { poner += `${r} ${g} ${b} RG\n`; ponS = true; }
          if (poner) meter(empieza, poner);
        }
        continue;
      }
      if (SEGUROS.has(w)) {
        if (w === "Tr") { const x = T[T.length - 1]; if (x && x.k === "n") tr = Math.max(0, Math.min(7, Math.round(x.v))); }
        continue;
      }
      // cualquier otra orden (pinta, guarda estado o cambia el color): antes, el color de verdad
      if (w === "Q") { ponF = ponS = false; const s = pila.pop(); if (s) [rel, tra, tr] = s; continue; }
      restaurar(empieza);
      if (w === "q") pila.push([rel, tra, tr]);
      else if (w === "g" || w === "G" || w === "rg" || w === "RG" || w === "k" || w === "K") {
        const nn = { g: 1, rg: 3, k: 4 }[w.toLowerCase()], nums = T.filter(t => t.k === "n").slice(-nn);
        const esp = o.espacioDe({ 1: "DeviceGray", 3: "DeviceRGB", 4: "DeviceCMYK" }[nn]);
        const c = { esp, csTxt: "", colTxt: txt.slice(nums.length ? nums[0].a : ini, pos), nombrado: false,
          hex: nums.length === nn ? aHex(esp.aRgb(nums.map(t => t.v))) : null };
        if (w === w.toLowerCase()) rel = c; else tra = c;
      } else if (w === "cs" || w === "CS") {
        const nm = T[T.length - 1];
        if (nm && nm.k === "/") { const c = ponerColor(null, nm.v, null, w === "CS"); if (w === "cs") rel = c; else tra = c; }
      } else if (w === "sc" || w === "scn" || w === "SC" || w === "SCN") {
        const trazo = w !== w.toLowerCase(), cur = trazo ? tra : rel;
        const nums = []; for (let k = T.length - 1; k >= 0 && T[k].k === "n"; k--) nums.unshift(T[k]);
        const c = T.length && T[T.length - 1].k === "/"   // patrón: no es un color liso
          ? { ...cur, colTxt: txt.slice(T[0].a, pos), hex: null }
          : ponerColor(cur, undefined, { txt: txt.slice(T.length ? T[0].a : ini, pos), v: nums.map(t => t.v) }, trazo);
        if (trazo) tra = c; else rel = c;
      } else if (w === "Do" && o.form) {
        const nm = T[T.length - 1];
        if (nm && nm.k === "/") {
          const nuevo = await o.form(nm.v, rel, tra, tr);
          if (nuevo) { meter(nm.a, "/" + nuevo); ult = nm.b; }
        }
      }
    }
    restaurar(txt.length);   // que lo que venga detrás (contenido añadido luego) no herede el color nuevo
    sal.push(txt.slice(ult));
    return { txt: cambiado ? sal.join("") : txt, cambiado, fiable };
  }

  // ---------------------------------------------------------------- documento
  /** Bytes de los flujos de un /Contents (o null si alguno no se sabe leer). */
  function contenido(L, ctx, nodo) {
    const c = nodo.get(L.PDFName.of("Contents"));
    if (!c) return { refs: [], txt: "" };   // página vacía
    let refs = [];
    if (c instanceof L.PDFRef) { const o = ctx.lookup(c); refs = o instanceof L.PDFArray ? o.asArray() : [c]; }
    else if (c instanceof L.PDFArray) refs = c.asArray();
    if (!refs.length || !refs.every(r => r instanceof L.PDFRef)) return null;
    const partes = [];
    for (const r of refs) {
      const st = ctx.lookup(r);
      try {
        if (st instanceof L.PDFRawStream) partes.push(L.decodePDFRawStream(st).decode());
        else if (st instanceof L.PDFStream) partes.push(st.getUnencodedContents());
        else return null;
      } catch (e) { return null; }
    }
    return { refs, txt: partes.map(aStrBin).join("\n") };
  }

  /** Recorre las páginas idx. nuevo = null: solo cuenta los colores. Devuelve {colores: Map hex → {n, pags:Set}, cambiadas, dudosas}. */
  async function recorrerDoc(L, pdf, idx, hexViejo, nuevo, avance) {
    const U = utilesLib(L), N = U.N, ctx = pdf.context, paginas = pdf.getPages();
    const colores = new Map();
    let cambiadas = 0, dudosas = 0, pagActual = 0;
    const contar = (hex, n) => { const c = colores.get(hex) || { n: 0, pags: new Set() }; c.n += n; c.pags.add(pagActual); colores.set(hex, c); };
    const copias = new Map();   // formulario + color de partida → nombre del recurso de su copia cambiada (o null)
    let nCopia = 0;
    const formulario = async (res, nombre, rel, tra, tr, prof) => {
      const xo = res && res.lookupMaybe(N("XObject"), L.PDFDict), ref = xo && xo.get(N(nombre));
      if (!(ref instanceof L.PDFRef) || prof > 6) return null;
      const clave = ref.toString() + "|" + rel.hex + "|" + tra.hex + "|" + tr + "|" + (nuevo ? "c" : "a");
      if (nuevo && copias.has(clave)) return copias.get(clave);
      const st = ctx.lookup(ref);
      if (!(st instanceof L.PDFRawStream) || U.nombre(st.dict, "Subtype") !== "Form") return null;
      let datos; try { datos = L.decodePDFRawStream(st).decode(); } catch (e) { dudosas++; return null; }
      const resF = st.dict.lookupMaybe(N("Resources"), L.PDFDict) || res;
      const fuera = c => (c.nombrado ? { ...c, nombrado: "fuera" } : c);
      const r = await recorrer(aStrBin(datos), { espacioDe: espacios(L, U, resF), hexViejo, nuevo, rel: fuera(rel), tra: fuera(tra), tr, contar,
        form: (nm, a, b, t) => formulario(resF, nm, a, b, t, prof + 1) });
      let nombreNuevo = null;
      if (nuevo && r.cambiado) {
        if (!r.fiable) dudosas++;
        else {
          // copia propia del formulario (el original puede usarse en otras páginas o en otro color)
          const dic = st.dict.clone(ctx), comp = await deflarCv(aBytesBin(r.txt));
          dic.set(N("Filter"), N("FlateDecode")); dic.delete(N("DecodeParms")); dic.set(N("Length"), L.PDFNumber.of(comp.length));
          const nref = ctx.register(L.PDFRawStream.of(dic, comp));
          do nombreNuevo = "NataLetra" + (++nCopia); while (xo.has(N(nombreNuevo)));
          xo.set(N(nombreNuevo), nref);
        }
      }
      copias.set(clave, nombreNuevo);
      return nombreNuevo;
    };
    const hechos = new Map();   // contenido compartido entre páginas: ref de los flujos → ref del nuevo
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k]; pagActual = i;
      if (avance) avance(k + 1, idx.length);
      const nodo = paginas[i].node, res = nodo.Resources();
      const c = contenido(L, ctx, nodo);
      if (!c) { dudosas++; continue; }
      if (!c.refs.length) continue;
      const clave = c.refs.join(",");
      if (nuevo && hechos.has(clave)) { const h = hechos.get(clave); if (h) { nodo.set(N("Contents"), ctx.obj([h])); cambiadas++; } continue; }
      const r = await recorrer(c.txt, { espacioDe: espacios(L, U, res), hexViejo, nuevo, rel: inicial(false), tra: inicial(true), tr: 0, contar,
        form: (nm, a, b, t) => formulario(res, nm, a, b, t, 0) });
      if (!nuevo) continue;
      let nref = null;
      if (r.cambiado) {
        // flujo NUEVO para la página (el viejo puede ser de otra página que no se cambia)
        nref = ctx.register(ctx.flateStream(aBytesBin(r.txt)));
        nodo.set(N("Contents"), ctx.obj([nref]));
        paginas[i].contentStream = undefined; paginas[i].contentStreamRef = undefined;
        cambiadas++;
      }
      hechos.set(clave, nref);
    }
    if (nuevo && cambiadas) {   // los flujos viejos que ya no usa ninguna página fuera del archivo
      const usados = new Set();
      paginas.forEach(p => { const c = p.node.get(N("Contents")); const lista = c instanceof L.PDFArray ? c.asArray() : [c];
        lista.forEach(x => { if (x instanceof L.PDFRef) { usados.add(x.toString()); const o = ctx.lookup(x); if (o instanceof L.PDFArray) o.asArray().forEach(y => usados.add(String(y))); } }); });
      for (const clave of hechos.keys()) if (hechos.get(clave)) clave.split(",").forEach(s => {
        if (usados.has(s)) return;
        const [num, gen] = s.split(" "); ctx.delete(L.PDFRef.of(+num, +gen));
      });
    }
    return { colores, cambiadas, dudosas };
  }

  /** Colores del texto de las páginas idx, de más a menos letras: [{hex, n, pags:[...]}]. */
  async function analizar(L, pdf, idx, avance) {
    const r = await recorrerDoc(L, pdf, idx, null, null, avance);
    return [...r.colores].map(([hex, c]) => ({ hex, n: c.n, pags: [...c.pags].sort((a, b) => a - b) })).sort((a, b) => b.n - a.n);
  }
  /** Cambia la letra de color hexViejo a nuevo ([r,g,b] de 0 a 1) en las páginas idx. Devuelve {cambiadas, dudosas}. */
  async function cambiar(L, pdf, idx, hexViejo, nuevo, avance) {
    const r = await recorrerDoc(L, pdf, idx, hexViejo, nuevo, avance);
    return { cambiadas: r.cambiadas, dudosas: r.dudosas };
  }

  // ---------------------------------------------------------------- nombre aproximado de un color
  function nombreColor(hex) {
    const v = [0, 2, 4].map(k => parseInt(hex.slice(k, k + 2), 16) / 255);
    const mx = Math.max(...v), mn = Math.min(...v), l = (mx + mn) / 2, d = mx - mn;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    if (mx < 0.16) return "clNegro";
    if (s < 0.18 || d < 0.08) return l > 0.92 ? "clBlanco" : "clGris";
    let h = 0;
    if (mx === v[0]) h = ((v[1] - v[2]) / d + 6) % 6; else if (mx === v[1]) h = (v[2] - v[0]) / d + 2; else h = (v[0] - v[1]) / d + 4;
    h *= 60;
    if (h < 15 || h >= 345) return l > 0.7 ? "clRosa" : "clRojo";
    if (h < 45) return l < 0.4 ? "clMarron" : "clNaranja";
    if (h < 70) return l < 0.35 ? "clMarron" : "clAmarillo";
    if (h < 165) return "clVerde";
    if (h < 255) return "clAzul";
    if (h < 300) return "clMorado";
    return l > 0.65 ? "clRosa" : "clMorado";
  }

  // ---------------------------------------------------------------- bandeja
  const NUEVOS = [["000000", "clNegro"], ["404040", "clGrisOscuro"], ["1a3a7a", "clAzulOscuro"], ["8b1a1a", "clRojoOscuro"]];
  let elegido = null, nuevoHex = "000000", donde = "todo", trabajando = false, analisis = 0;

  function formulario(c) {
    botonVolverCv(c);
    c.insertAdjacentHTML("beforeend",
      `<h3 class="cv-sub">${eh(t("clTitulo"))}</h3><p class="nota">${eh(t("clAyuda"))}</p>` +
      campoCv("cl-donde", "clDonde", [["todo", t("clTodo")], ["pagina", t("clPagina")]], donde) +
      `<p class="cl-rotulo">${eh(t("clColorAhora"))}</p><div id="cl-lista" class="cl-lista"><p class="nota">${eh(t("clMirando"))}</p></div>` +
      `<p class="cl-rotulo">${eh(t("clColorNuevo"))}</p><div class="cl-nuevos">` +
      NUEVOS.map(([h, n]) => `<button type="button" class="cl-nuevo" data-hex="${h}" title="${eh(t(n))}"><span class="cl-muestra" style="background:#${h}"></span><span>${eh(t(n))}</span></button>`).join("") +
      `<label class="cl-nuevo cl-otro" title="${eh(t("clOtro"))}"><input type="color" id="cl-otro" value="#${nuevoHex}"><span>${eh(t("clOtro"))}</span></label></div>` +
      `<div class="org-fila"><button id="cl-ir" class="primario" disabled>${eh(t("clCambiar"))}</button></div>`);
    $("cl-donde").onchange = () => { donde = $("cl-donde").value; elegido = null; mirar(); };
    c.querySelectorAll(".cl-nuevo[data-hex]").forEach(b => { b.onclick = () => { nuevoHex = b.dataset.hex; marcarNuevo(); }; });
    $("cl-otro").oninput = () => { nuevoHex = $("cl-otro").value.slice(1).toLowerCase(); marcarNuevo(); };
    $("cl-ir").onclick = () => { contarUso("colorletra"); aplicar(); };
    marcarNuevo();
    mirar();
  }
  const paginasDonde = () => donde === "pagina" ? [Math.max(0, Math.min(Visor.total() - 1, Visor.pagina()))] : Array.from({ length: Visor.total() }, (_, i) => i);
  function marcarNuevo() {
    document.querySelectorAll(".cl-nuevo").forEach(b => b.classList.toggle("marcado", b.dataset.hex ? b.dataset.hex === nuevoHex : !NUEVOS.some(([h]) => h === nuevoHex)));
    const ir = $("cl-ir"); if (ir) ir.disabled = !elegido || elegido === nuevoHex;
  }
  async function mirar() {
    const mi = ++analisis, caja = $("cl-lista");
    if (!caja) return;
    caja.innerHTML = `<p class="nota">${eh(t("clMirando"))}</p>`;
    let res;
    try {
      const L = await cargarPdfLib();
      const pdf = await L.PDFDocument.load(bytesDoc.slice(), { updateMetadata: false });
      res = await analizar(L, pdf, paginasDonde());
    } catch (e) { res = null; }
    if (mi !== analisis || !$("cl-lista")) return;
    if (!res) { caja.innerHTML = `<p class="nota error">${eh(t("cvError"))}</p>`; return; }
    if (!res.length) { caja.innerHTML = `<p class="nota">${eh(t("clSinTexto"))}</p>`; elegido = null; marcarNuevo(); return; }
    if (!res.some(x => x.hex === elegido)) elegido = (res.find(x => nombreColor(x.hex) !== "clNegro") || res[0]).hex;
    caja.innerHTML = res.map(x => {
      const pags = donde === "pagina" ? "" : " · " + t(x.pags.length === 1 ? "clEnPagina" : "clEnPaginas", x.pags.length === 1 ? x.pags[0] + 1 : x.pags.length);
      return `<button type="button" class="cl-color" data-hex="${x.hex}"><span class="cl-muestra" style="background:#${x.hex}"></span>` +
        `<span class="cl-nombre">${eh(t(nombreColor(x.hex)))}<small>#${x.hex.toUpperCase()} · ${eh(t("clLetras", x.n))}${eh(pags)}</small></span></button>`;
    }).join("");
    caja.querySelectorAll(".cl-color").forEach(b => { b.onclick = () => { elegido = b.dataset.hex; marcarElegido(); }; });
    marcarElegido();
  }
  function marcarElegido() {
    document.querySelectorAll(".cl-color").forEach(b => b.classList.toggle("marcado", b.dataset.hex === elegido));
    marcarNuevo();
  }
  async function aplicar() {
    if (trabajando || !elegido || ocupadoCv) return;
    trabajando = true; ocupadoCv = true; ocupado(true);
    try {
      const L = await cargarPdfLib();
      const pdf = await L.PDFDocument.load(bytesDoc.slice(), { updateMetadata: false });
      const nuevo = [0, 2, 4].map(k => parseInt(nuevoHex.slice(k, k + 2), 16) / 255);
      const r = await cambiar(L, pdf, paginasDonde(), elegido, nuevo, (k, n) => progreso(t("clTitulo") + " " + k + "/" + n));
      if (!r.cambiadas) { aviso(t(r.dudosas ? "clNoSe" : "clNada")); return; }
      const salida = await pdf.save({ useObjectStreams: true });
      elegido = nuevoHex;
      await aplicarSalida(salida, t("clHecho") + (r.dudosas ? " " + t("clParcial") : ""));
      if ($("cl-lista")) mirar();
    } catch (e) { aviso(t("cvError")); }
    finally { trabajando = false; ocupadoCv = false; ocupado(false); }
  }

  return { analizar, cambiar, nombreColor, formulario };
})();
