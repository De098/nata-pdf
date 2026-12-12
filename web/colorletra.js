// Nata PDF: «Cambiar el color de la letra» (bandeja «Convertir», vista «colorletra»).
// Sale la lista de colores que usa el TEXTO del documento (o solo de la página que se está viendo); se elige uno y el color
// nuevo, y se cambia SOLO la letra: los recuadros, rayas, fondos o dibujos de ese mismo color se quedan como estaban
// (ejemplo: un temario con los títulos en morado, que fotocopiado sale mal, y una franja morada arriba de cada página).
// Cómo: se recorre el contenido de cada página (y de sus formularios, Form XObjects) siguiendo el color de relleno y de trazo;
// justo antes de cada orden que pinta texto con el color elegido se pone el color nuevo y, antes de la siguiente orden que
// pinte otra cosa, se vuelve a poner el de antes. Nada más se toca (ni posiciones, ni fuentes, ni imágenes).
// Colores que entiende: gris, RGB, CMYK (también ICCBased y Cal*) y tintas planas (Separation) de función exponencial.
// El texto invisible (el de los escaneados con OCR) no cuenta. Se deshace como cualquier otro cambio (aplicarSalida).
// Se pueden marcar VARIOS colores a la vez (naranja, morado y azul → negro de una vez).
// «Lo que has seleccionado»: solo la letra que cae dentro de lo seleccionado en el visor. Para eso se sigue la posición de cada
// letra (matrices cm/Tm/Td, tamaño, Tc/Tw/Tz/Ts y los anchos de la fuente); si una orden de texto queda a medias, se parte en
// trozos (cada uno con su color) sin mover nada, porque cada trozo empieza donde acababa el anterior.
// Se carga después de convertir.js (usa utilesLib, aStrBin, aBytesBin, deflarCv, cmykARgb, aplicarSalida) y antes de app.js.
// analizar y cambiar no tocan la pantalla (se pueden probar en node con pdf-lib).
"use strict";

const ColorLetra = (() => {
  const hex2 = v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0");
  const aHex = ([r, g, b]) => hex2(r) + hex2(g) + hex2(b);
  const fmt = v => { const s = (Math.round(v * 1000) / 1000).toFixed(3).replace(/0+$/, "").replace(/\.$/, ""); return s === "-0" ? "0" : s; };
  const SEGUROS = new Set(["BT", "ET", "Td", "TD", "Tm", "T*", "Tc", "Tw", "Tz", "TL", "Tf", "Ts", "Tr", "cm", "w", "J", "j", "M", "d", "ri", "i",
    "gs", "BMC", "BDC", "EMC", "MP", "DP", "BX", "EX", "d0", "d1"]);
  // (las de trazar, m l c re…, no están: entre trazar y pintar no puede ir un cambio de color, así que se vuelve antes de empezar)
  const MUESTRA = new Set(["Tj", "TJ", "'", "\""]);
  const RELLENO_TR = [true, false, true, true, true, false, true, false];   // ¿usa el relleno según Tr (0-7)? 3 y 7 = invisible
  const TRAZO_TR = [false, true, true, false, false, true, true, false];

  // ---------------------------------------------------------------- espacios de color
  // n = componentes, ini = color al elegir el espacio con cs/CS (negro; en tinta plana, la tinta entera), aRgb = a RGB de 0 a 1
  const GRIS = { n: 1, ini: [0], aRgb: c => [c[0], c[0], c[0]] }, RGB = { n: 3, ini: [0, 0, 0], aRgb: c => c.slice(0, 3) };
  const CMYK = { n: 4, ini: [0, 0, 0, 1], aRgb: c => cmykARgb(c[0], c[1], c[2], c[3]) };
  const numerosDe = (L, arr) => arr instanceof L.PDFArray ? arr.asArray().map(x => { const q = arr.context.lookup(x); return q instanceof L.PDFNumber ? q.asNumber() : 0; }) : null;
  /** Lector de espacios de color de unos recursos: nombre → {n, ini, aRgb(comps)} o null si no se sabe. */
  function espacios(L, U, res) {
    const N = U.N, dic = res && res.lookupMaybe(N("ColorSpace"), L.PDFDict), cache = new Map();
    const numeros = arr => numerosDe(L, arr);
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

  // ---------------------------------------------------------------- posición de las letras (solo para «lo seleccionado»)
  const UNO = [1, 0, 0, 1, 0, 0];
  /** m1 × m2 (matrices de PDF [a b c d e f]). */
  const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
  const punto = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const TEXTO0 = { tc: 0, tw: 0, th: 1, tl: 0, fuente: null, fs: 0, rise: 0 };   // estado de texto de partida

  // Anchos de las 14 letras estándar (las que no traen /Widths): se miden con pdf-lib en un documento vacío aparte.
  let docPatron = null;
  const tablas = new Map();
  function tablaEstandar(L, base) {
    const b = base.replace(/^[A-Z]{6}\+/, ""), neg = /Bold|Black|Heavy|Semibold/i.test(b), cur = /Italic|Oblique/i.test(b);
    if (/Courier|Mono/i.test(b)) return Promise.resolve(new Array(256).fill(0.6));
    const nom = /Symbol/i.test(b) ? "Symbol" : /Zapf|Dingbat/i.test(b) ? "ZapfDingbats"
      : /Times|Roman|Georgia|Serif/i.test(b) && !/Sans/i.test(b) ? (neg && cur ? "Times-BoldItalic" : neg ? "Times-Bold" : cur ? "Times-Italic" : "Times-Roman")
      : (neg && cur ? "Helvetica-BoldOblique" : neg ? "Helvetica-Bold" : cur ? "Helvetica-Oblique" : "Helvetica");
    if (!tablas.has(nom)) tablas.set(nom, (async () => {
      if (!docPatron) docPatron = await L.PDFDocument.create();
      const f = await docPatron.embedFont(nom), tb = [];
      for (let c = 0; c < 256; c++) { try { tb[c] = f.widthOfTextAtSize(String.fromCharCode(c), 1000) / 1000; } catch (e) { tb[c] = 0.5; } }
      return tb;
    })().catch(() => new Array(256).fill(0.5)));
    return tablas.get(nom);
  }
  /** Lector de fuentes de unos recursos: nombre → {bytes: 1 | 2 | null (no se sabe partir), ancho(código) en em} o null. */
  function fuentes(L, U, res) {
    const N = U.N, dic = res && res.lookupMaybe(N("Font"), L.PDFDict), cache = new Map();
    const numDe = x => { const q = x instanceof L.PDFRef ? dic.context.lookup(x) : x; return q instanceof L.PDFNumber ? q.asNumber() : 0; };
    async function leer(f) {
      if (!(f instanceof L.PDFDict)) return null;
      const sub = U.nombre(f, "Subtype");
      if (sub === "Type0") {   // CID: solo Identity-H/V (2 bytes por letra); otras tablas de códigos no se parten
        const enc = U.nombre(f, "Encoding");
        if (enc !== "Identity-H" && enc !== "Identity-V") return { bytes: null };
        const dfs = f.lookup(N("DescendantFonts")), df = dfs instanceof L.PDFArray ? dfs.lookup(0) : null;
        const dw = df instanceof L.PDFDict && U.num(df, "DW") !== null ? U.num(df, "DW") : 1000;
        const sueltos = new Map(), tramos = [], W = df instanceof L.PDFDict ? df.lookup(N("W")) : null;
        if (W instanceof L.PDFArray) {
          const a = W.asArray();
          for (let k = 0; k + 1 < a.length;) {
            const c = numDe(a[k]), s = W.lookup(k + 1);
            if (s instanceof L.PDFArray) { (numerosDe(L, s) || []).forEach((w, j) => sueltos.set(c + j, w)); k += 2; }
            else { tramos.push([c, numDe(a[k + 1]), numDe(a[k + 2])]); k += 3; }
          }
        }
        return { bytes: 2, ancho: c => { if (sueltos.has(c)) return sueltos.get(c) / 1000; const t = tramos.find(r => c >= r[0] && c <= r[1]); return (t ? t[2] : dw) / 1000; } };
      }
      const fc = U.num(f, "FirstChar") || 0, ws = numerosDe(L, f.lookup(N("Widths")));
      const fd = f.lookup(N("FontDescriptor")), mw = fd instanceof L.PDFDict ? U.num(fd, "MissingWidth") || 0 : 0;
      let escala = 0.001;
      if (sub === "Type3") { const fm = numerosDe(L, f.lookup(N("FontMatrix"))); if (fm && fm.length === 6) escala = Math.abs(fm[0]); }
      if (ws && ws.length) return { bytes: 1, ancho: c => { const w = ws[c - fc]; return (w === undefined ? mw : w) * escala; } };
      const tb = await tablaEstandar(L, U.nombre(f, "BaseFont") || "");
      return { bytes: 1, ancho: c => (tb[c] === undefined ? 0.5 : tb[c]) };
    }
    return async nombre => {
      if (!cache.has(nombre)) { let r = null; try { r = await leer(dic && dic.lookup(N(nombre))); } catch (e) { r = null; } cache.set(nombre, r); }
      return cache.get(nombre);
    };
  }
  /** Bytes de una cadena del contenido (literal con sus escapes o hexadecimal). */
  function bytesDe(s) {
    if (s[0] === "<") {
      let h = s.slice(1, -1).replace(/[^0-9a-fA-F]/g, ""); if (h.length % 2) h += "0";
      let r = ""; for (let k = 0; k < h.length; k += 2) r += String.fromCharCode(parseInt(h.substr(k, 2), 16));
      return r;
    }
    const ESC = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };
    let r = "", k = 1;
    const fin = s[s.length - 1] === ")" ? s.length - 1 : s.length;
    while (k < fin) {
      const c = s[k];
      if (c === "\r") { r += "\n"; k += s[k + 1] === "\n" ? 2 : 1; continue; }
      if (c !== "\\") { r += c; k++; continue; }
      const d = s[k + 1]; k += 2;
      if (d === undefined) break;
      if (ESC[d]) r += ESC[d];
      else if (d === "\r") { if (s[k] === "\n") k++; }
      else if (d === "\n") { /* salto de línea partido: nada */ }
      else if (/[0-7]/.test(d)) { let o = d; while (o.length < 3 && /[0-7]/.test(s[k])) o += s[k++]; r += String.fromCharCode(parseInt(o, 8) & 255); }
      else r += d;
    }
    return r;
  }
  const aHexStr = b => "<" + [...b].map(c => c.charCodeAt(0).toString(16).padStart(2, "0")).join("") + ">";

  // ---------------------------------------------------------------- recorrido de un flujo de contenido
  /** Recorre el contenido (texto binario). o = {espacioDe, viejos: Set de hex, nuevo:[r,g,b] | null, rel, tra, tr, contar(hex, n),
   *  form(nombre, rel, tra, tr, ctm, texto) → async nombre nuevo | null, y para «lo seleccionado»: sel = {dentro(x, y) con x, y del
   *  espacio de la página}, fuente(nombre) → async métrica, ctm, texto}. Con nuevo = null solo cuenta. Devuelve {txt, cambiado, fiable}. */
  async function recorrer(txt, o) {
    const sal = [];
    let pos = 0, ult = 0, toks = [], cambiado = false, fiable = true;
    let rel = o.rel, tra = o.tra, tr = o.tr || 0;
    let ctm = o.ctm || UNO, ts = o.texto || TEXTO0, tm = UNO, tlm = UNO;   // posición (solo se usa con sel)
    const pila = [];
    let ponF = false, ponS = false;   // ¿está puesto ahora mismo el color nuevo en el relleno / trazo?
    const ws = c => c === " " || c === "\n" || c === "\r" || c === "\t" || c === "\f" || c === "\0";
    const delim = c => "()<>[]{}/%".includes(c);
    // con salto de línea delante: en los PDF compactos («0 Tc(hola)Tj») lo de antes acaba pegado y salía «Tc1 0 0 rg» (texto perdido)
    const meter = (en, texto) => { sal.push(txt.slice(ult, en), "\n", texto); ult = en; cambiado = true; };
    const vuelta = c => (c.csTxt ? c.csTxt + " " : "") + c.colTxt;
    /** Lo que hay que escribir para volver al color de verdad (y lo apunta como ya vuelto). */
    const textoVuelta = () => {
      // un color con nombre de recurso que viene de fuera (formulario) puede no existir aquí: entonces no se sabe volver
      if ((ponF && rel.nombrado === "fuera") || (ponS && tra.nombrado === "fuera")) { fiable = false; }
      const s = "\n" + (ponF ? vuelta(rel) + "\n" : "") + (ponS ? vuelta(tra) + "\n" : "");
      ponF = ponS = false;
      return s;
    };
    const restaurar = en => { if (ponF || ponS) meter(en, textoVuelta()); };
    const sigLinea = (tx, ty) => { tlm = mul([1, 0, 0, 1, tx, ty], tlm); tm = tlm; };
    /** Letras de una orden de texto: [{k:"g", b: bytes, d: ¿dentro de lo seleccionado?} | {k:"n", t: número tal cual}]. Mueve tm. */
    const letras = async T => {
      const fu = o.sel && ts.fuente !== null ? await o.fuente(ts.fuente) : null;
      const M = mul(tm, ctm), alto = ts.rise + 0.3 * ts.fs;
      const dentro = x => { const [px, py] = punto(M, x, alto); return o.sel.dentro(px, py); };
      const res = [];
      if (!o.sel) { T.forEach(t => { if (t.k === "s") res.push({ k: "g", b: bytesDe(txt.slice(t.a, t.b)), d: true }); }); return res; }
      if (!fu || !fu.bytes) {   // no se sabe dónde cae cada letra: decide el principio de la orden
        const d = dentro(ts.fs * 0.25);
        T.forEach(t => { if (t.k === "s") res.push({ k: "g", b: bytesDe(txt.slice(t.a, t.b)), d }); else if (t.k === "n") res.push({ k: "n", t: txt.slice(t.a, t.b) }); });
        return res;
      }
      let x = 0;
      for (const t of T) {
        if (t.k === "n") { x -= t.v / 1000 * ts.fs * ts.th; res.push({ k: "n", t: txt.slice(t.a, t.b) }); continue; }
        if (t.k !== "s") continue;
        const b = bytesDe(txt.slice(t.a, t.b));
        for (let j = 0; j + fu.bytes <= b.length; j += fu.bytes) {
          const cb = b.substr(j, fu.bytes), cod = fu.bytes === 1 ? cb.charCodeAt(0) : cb.charCodeAt(0) * 256 + cb.charCodeAt(1);
          const w0 = fu.ancho(cod);
          res.push({ k: "g", b: cb, d: dentro(x + w0 * ts.fs * ts.th / 2) });
          x += (w0 * ts.fs + ts.tc + (fu.bytes === 1 && cod === 32 ? ts.tw : 0)) * ts.th;
        }
      }
      tm = mul([1, 0, 0, 1, x, 0], tm);
      return res;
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
        const nums = T.filter(t => t.k === "n");
        if (o.sel && (w === "'" || w === "\"")) {   // ' y " pasan antes al renglón siguiente (" además pone Tw y Tc)
          if (w === "\"" && nums.length >= 2) ts = { ...ts, tw: nums[0].v, tc: nums[1].v };
          sigLinea(0, -ts.tl);
        }
        const usaF = RELLENO_TR[tr], usaS = TRAZO_TR[tr];
        let piezas = null, n;
        if (o.sel) { piezas = await letras(w === "TJ" ? T : T.filter(t => t.k === "s")); n = piezas.filter(p => p.k === "g" && p.d).length; }
        else n = T.reduce((a, t) => a + (t.k === "s" ? t.n : 0), 0);
        if (o.contar && n) { if (usaF && rel.hex) o.contar(rel.hex, n); if (usaS && tra.hex) o.contar(tra.hex, n); }
        if (o.nuevo) {
          const alguno = n > 0 || !piezas, todos = !piezas || piezas.every(p => p.k !== "g" || p.d) || (w === "\"" && nums.length < 2);
          const quiereF = alguno && usaF && o.viejos.has(rel.hex), quiereS = alguno && usaS && o.viejos.has(tra.hex);
          const [r, g, b] = o.nuevo.map(fmt);
          const ponerNuevo = () => {
            let s = "";
            if (quiereF && !ponF) { s += `${r} ${g} ${b} rg\n`; ponF = true; }
            if (quiereS && !ponS) { s += `${r} ${g} ${b} RG\n`; ponS = true; }
            return s;
          };
          const sobra = (ponF && !quiereF && usaF) || (ponS && !quiereS && usaS);
          if (todos || !(quiereF || quiereS)) {
            if (sobra) restaurar(empieza);
            const poner = ponerNuevo();
            if (poner) meter(empieza, poner);
          } else {
            // la orden queda a medias: se parte en trozos [..] TJ seguidos, cada uno con su color
            let sale = sobra ? textoVuelta() : "";
            if (w === "'") sale += "T*\n";
            else if (w === "\"") sale += `${txt.slice(nums[0].a, nums[0].b)} Tw ${txt.slice(nums[1].a, nums[1].b)} Tc T*\n`;
            const grupos = [];
            let sueltos = [];   // números (huecos del TJ) que aún no tienen grupo
            for (const p of piezas) {
              if (p.k === "n") { if (grupos.length) grupos[grupos.length - 1].it.push(p.t); else sueltos.push(p.t); continue; }
              let gr = grupos[grupos.length - 1];
              if (!gr || gr.d !== p.d) { gr = { d: p.d, it: sueltos }; sueltos = []; grupos.push(gr); }
              const u = gr.it[gr.it.length - 1];
              if (u && typeof u === "object") u.b += p.b; else gr.it.push({ b: p.b });
            }
            for (const gr of grupos) {
              if (gr.d) sale += ponerNuevo(); else if (ponF || ponS) sale += textoVuelta();
              sale += "[" + gr.it.map(x => typeof x === "object" ? aHexStr(x.b) : x).join(" ") + "] TJ\n";
            }
            meter(empieza, sale); ult = pos;
          }
        }
        continue;
      }
      if (SEGUROS.has(w)) {
        if (w === "Tr") { const x = T[T.length - 1]; if (x && x.k === "n") tr = Math.max(0, Math.min(7, Math.round(x.v))); }
        if (o.sel) {   // seguir dónde cae el texto
          const v = T.filter(t => t.k === "n").map(t => t.v), u = v[v.length - 1], hay = u !== undefined;
          if (w === "BT") tm = tlm = UNO;
          else if (w === "Td" && v.length >= 2) sigLinea(v[v.length - 2], u);
          else if (w === "TD" && v.length >= 2) { ts = { ...ts, tl: -u }; sigLinea(v[v.length - 2], u); }
          else if (w === "Tm" && v.length >= 6) tm = tlm = v.slice(-6);
          else if (w === "T*") sigLinea(0, -ts.tl);
          else if (w === "Tc" && hay) ts = { ...ts, tc: u };
          else if (w === "Tw" && hay) ts = { ...ts, tw: u };
          else if (w === "Tz" && hay) ts = { ...ts, th: u / 100 };
          else if (w === "TL" && hay) ts = { ...ts, tl: u };
          else if (w === "Ts" && hay) ts = { ...ts, rise: u };
          else if (w === "Tf") { const nm = T.find(t => t.k === "/"); ts = { ...ts, fuente: nm ? nm.v : null, fs: hay ? u : 0 }; }
          else if (w === "cm" && v.length >= 6) ctm = mul(v.slice(-6), ctm);
        }
        continue;
      }
      // cualquier otra orden (pinta, guarda estado o cambia el color): antes, el color de verdad
      if (w === "Q") { ponF = ponS = false; const s = pila.pop(); if (s) [rel, tra, tr, ctm, ts] = s; continue; }
      restaurar(empieza);
      if (w === "q") pila.push([rel, tra, tr, ctm, ts]);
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
          const nuevo = await o.form(nm.v, rel, tra, tr, ctm, ts);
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

  /** Recorre las páginas idx. nuevo = null: solo cuenta los colores. sel (opcional) = Map página → [[x, y, an, al]…] en fracciones
   *  de la página vista (como window.seleccionAnotar de anotar.js): solo cuenta la letra que cae dentro.
   *  Devuelve {colores: Map hex → {n, pags:Set}, cambiadas, dudosas}. */
  async function recorrerDoc(L, pdf, idx, viejos, nuevo, avance, sel) {
    const U = utilesLib(L), N = U.N, ctx = pdf.context, paginas = pdf.getPages();
    const colores = new Map();
    let cambiadas = 0, dudosas = 0, pagActual = 0;
    const contar = (hex, n) => { const c = colores.get(hex) || { n: 0, pags: new Set() }; c.n += n; c.pags.add(pagActual); colores.set(hex, c); };
    const copias = new Map();   // formulario + color de partida → ref de su copia cambiada (o null)
    /** Apunta la copia en la lista de recursos xo (cada página suele tener la suya: si no se apunta, la cabecera o el logo
     *  desaparece de esa página) y devuelve el nombre que tiene en ella. */
    const apuntar = (xo, ref) => {
      for (let k = 1; ; k++) {
        const nm = "NataLetra" + k, hay = xo.get(N(nm));
        if (!hay) xo.set(N(nm), ref); else if (String(hay) !== String(ref)) continue;
        return nm;
      }
    };
    let selPag = null;   // {dentro(x, y)} de la página que se está recorriendo
    const formulario = async (res, nombre, rel, tra, tr, ctm, texto, prof) => {
      const xo = res && res.lookupMaybe(N("XObject"), L.PDFDict), ref = xo && xo.get(N(nombre));
      if (!(ref instanceof L.PDFRef) || prof > 6) return null;
      const clave = ref.toString() + "|" + rel.hex + "|" + tra.hex + "|" + tr + "|" + (nuevo ? "c" : "a") + (sel ? "|" + pagActual + "|" + ctm.join(",") + "|" + JSON.stringify(texto) : "");
      if (nuevo && copias.has(clave)) {
        const c = copias.get(clave);
        return c ? apuntar(xo, c) : null;
      }
      const st = ctx.lookup(ref);
      if (!(st instanceof L.PDFRawStream) || U.nombre(st.dict, "Subtype") !== "Form") return null;
      let datos; try { datos = L.decodePDFRawStream(st).decode(); } catch (e) { dudosas++; return null; }
      const resF = st.dict.lookupMaybe(N("Resources"), L.PDFDict) || res;
      const fuera = c => (c.nombrado ? { ...c, nombrado: "fuera" } : c);
      const mt = numerosDe(L, st.dict.lookup(N("Matrix"))), ctmF = mt && mt.length === 6 ? mul(mt, ctm) : ctm;
      const r = await recorrer(aStrBin(datos), { espacioDe: espacios(L, U, resF), viejos, nuevo, rel: fuera(rel), tra: fuera(tra), tr, contar,
        sel: selPag, fuente: selPag ? fuentes(L, U, resF) : null, ctm: ctmF, texto,
        form: (nm, a, b, t, m, tx) => formulario(resF, nm, a, b, t, m, tx, prof + 1) });
      let copia = null;
      if (nuevo && r.cambiado) {
        if (!r.fiable) dudosas++;
        else {
          // copia propia del formulario (el original puede usarse en otras páginas o en otro color)
          const dic = st.dict.clone(ctx), comp = await deflarCv(aBytesBin(r.txt));
          dic.set(N("Filter"), N("FlateDecode")); dic.delete(N("DecodeParms")); dic.set(N("Length"), L.PDFNumber.of(comp.length));
          copia = ctx.register(L.PDFRawStream.of(dic, comp));
        }
      }
      copias.set(clave, copia);
      return copia ? apuntar(xo, copia) : null;
    };
    const hechos = new Map();   // contenido compartido entre páginas: ref de los flujos → ref del nuevo
    let ult = performance.now();
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k]; pagActual = i;
      if (performance.now() - ult > 40) { await new Promise(r => setTimeout(r, 0)); ult = performance.now(); }   // sin parar la pantalla en documentos largos
      if (avance) avance(k + 1, idx.length);
      const nodo = paginas[i].node, res = nodo.Resources();
      selPag = null;
      if (sel) {
        const cajas = sel.get(i) || [];
        if (!cajas.length) continue;
        const pg = paginas[i], cb = pg.getCropBox(), giro = ((pg.getRotation().angle % 360) + 360) % 360;
        const x0 = cb.x, y0 = cb.y, W = cb.width || 1, H = cb.height || 1, x1 = x0 + W, y1 = y0 + H;
        const aFrac = (x, y) => giro === 90 ? [(y - y0) / H, (x - x0) / W] : giro === 180 ? [(x1 - x) / W, (y - y0) / H]
          : giro === 270 ? [(y1 - y) / H, (x1 - x) / W] : [(x - x0) / W, (y1 - y) / H];
        selPag = { dentro: (x, y) => { const [fx, fy] = aFrac(x, y); return cajas.some(q => fx >= q[0] && fx <= q[0] + q[2] && fy >= q[1] && fy <= q[1] + q[3]); } };
      }
      const c = contenido(L, ctx, nodo);
      if (!c) { dudosas++; continue; }
      if (!c.refs.length) continue;
      const clave = c.refs.join(",");
      if (nuevo && !sel && hechos.has(clave)) { const h = hechos.get(clave); if (h) { nodo.set(N("Contents"), ctx.obj([h])); cambiadas++; } continue; }
      const r = await recorrer(c.txt, { espacioDe: espacios(L, U, res), viejos, nuevo, rel: inicial(false), tra: inicial(true), tr: 0, contar,
        sel: selPag, fuente: selPag ? fuentes(L, U, res) : null, ctm: UNO, texto: TEXTO0,
        form: (nm, a, b, t, m, tx) => formulario(res, nm, a, b, t, m, tx, 0) });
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

  /** Colores del texto de las páginas idx (o de lo seleccionado, sel), de más a menos letras: [{hex, n, pags:[...]}]. */
  async function analizar(L, pdf, idx, avance, sel) {
    const r = await recorrerDoc(L, pdf, idx, null, null, avance, sel);
    return [...r.colores].map(([hex, c]) => ({ hex, n: c.n, pags: [...c.pags].sort((a, b) => a - b) })).sort((a, b) => b.n - a.n);
  }
  /** Cambia la letra de los colores viejos (hex o lista de hex) a nuevo ([r,g,b] de 0 a 1) en las páginas idx (y, con sel, solo
   *  la que cae dentro de lo seleccionado). Devuelve {cambiadas, dudosas}. */
  async function cambiar(L, pdf, idx, viejos, nuevo, avance, sel) {
    const v = new Set(typeof viejos === "string" ? [viejos] : viejos);
    const r = await recorrerDoc(L, pdf, idx, v, nuevo, avance, sel);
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
  // elegidos = colores marcados (se pueden marcar varios); null = aún sin mirar (se marca el primero que no es negro)
  let elegidos = null, nuevoHex = "000000", donde = "todo", trabajando = false, analisis = 0, caja = null;

  // ---- lo seleccionado en el visor: se guarda al seleccionar (al pulsar luego en la bandeja la selección puede perderse)
  let selGuardada = null, docSel = null, relojSel = 0, toqueEnLienzo = false;
  const enLienzo = n => { const el = n && (n.nodeType === 1 ? n : n.parentElement); return !!(el && el.closest("#lienzo")); };
  /** ¿Hay texto de las páginas seleccionado ahora mismo? */
  function haySeleccionViva() {
    const s = window.getSelection();
    return !!(s && s.rangeCount && !s.isCollapsed && s.toString().trim() && enLienzo(s.getRangeAt(0).commonAncestorContainer));
  }
  function guardarSel() {
    const antes = selGuardada;
    if (haySeleccionViva() && window.seleccionAnotar) {
      const sp = window.seleccionAnotar();   // anotar.js: cajas de cada renglón seleccionado, por página
      if (sp && sp.porPag.size) { selGuardada = sp.porPag; docSel = bytesDoc; }
    } else if (toqueEnLienzo && window.getSelection().isCollapsed) selGuardada = null;   // un toque suelto en la hoja la quita
    if (antes === selGuardada) return;
    if (selGuardada) donde = "seleccion"; else if (donde === "seleccion") donde = "todo";
    if (caja && caja.isConnected && $("cl-donde")) { caja.innerHTML = ""; formulario(caja); }
  }
  document.addEventListener("selectionchange", () => { clearTimeout(relojSel); relojSel = setTimeout(guardarSel, 250); });
  document.addEventListener("pointerdown", e => { toqueEnLienzo = enLienzo(e.target); }, true);
  /** Lo seleccionado guardado, si sigue siendo del documento que hay (tras cambiarle el color también vale). */
  const seleccion = () => (selGuardada && docSel && (docSel === bytesDoc || hechoPorMi.has(bytesDoc)) ? selGuardada : null);
  const hechoPorMi = new WeakSet();   // documentos que salen de cambiar el color: la selección sigue valiendo

  /** Abre la herramienta para lo seleccionado (clic derecho sobre el texto seleccionado). */
  function abrirConSeleccion() {
    clearTimeout(relojSel); guardarSel();
    if (seleccion()) donde = "seleccion";
    cvVista = "colorletra"; abrirGrupo("convertir");
  }

  function formulario(c) {
    caja = c;
    if (haySeleccionViva()) { clearTimeout(relojSel); guardarSel(); }
    const sel = seleccion();
    if (donde === "seleccion" && !sel) donde = "todo";
    botonVolverCv(c);
    c.insertAdjacentHTML("beforeend",
      `<h3 class="cv-sub">${eh(t("clTitulo"))}</h3><p class="nota">${eh(t("clAyuda"))}</p>` +
      campoCv("cl-donde", "clDonde", [["todo", t("clTodo")], ["pagina", t("clPagina")], ...(sel ? [["seleccion", t("clSeleccion")]] : [])], donde) +
      (sel ? "" : `<p class="nota">${eh(t("clPista"))}</p>`) +
      `<p class="cl-rotulo">${eh(t("clColorAhora"))}</p><p class="nota cl-varios">${eh(t("clVarios"))}</p>` +
      `<div id="cl-lista" class="cl-lista"><p class="nota">${eh(t("clMirando"))}</p></div>` +
      `<p class="cl-rotulo">${eh(t("clColorNuevo"))}</p><div class="cl-nuevos">` +
      NUEVOS.map(([h, n]) => `<button type="button" class="cl-nuevo" data-hex="${h}" title="${eh(t(n))}"><span class="cl-muestra" style="background:#${h}"></span><span>${eh(t(n))}</span></button>`).join("") +
      `<label class="cl-nuevo cl-otro" title="${eh(t("clOtro"))}"><input type="color" id="cl-otro" value="#${nuevoHex}"><span>${eh(t("clOtro"))}</span></label></div>` +
      `<div class="org-fila"><button id="cl-ir" class="primario" disabled>${eh(t("clCambiar"))}</button></div>`);
    $("cl-donde").onchange = () => { donde = $("cl-donde").value; elegidos = null; mirar(); };
    c.querySelectorAll(".cl-nuevo[data-hex]").forEach(b => { b.onclick = () => { nuevoHex = b.dataset.hex; marcarNuevo(); }; });
    $("cl-otro").oninput = () => { nuevoHex = $("cl-otro").value.slice(1).toLowerCase(); marcarNuevo(); };
    $("cl-ir").onclick = () => { contarUso("colorletra"); aplicar(); };
    marcarNuevo();
    mirar();
  }
  const paginasDonde = () => {
    const sel = donde === "seleccion" && seleccion();
    if (sel) return [...sel.keys()].filter(i => i < Visor.total()).sort((a, b) => a - b);
    return donde === "pagina" ? [Math.max(0, Math.min(Visor.total() - 1, Visor.pagina()))] : Array.from({ length: Visor.total() }, (_, i) => i);
  };
  const selDonde = () => (donde === "seleccion" && seleccion()) || null;
  /** Los colores marcados que de verdad cambian (el que ya es el nuevo no cuenta). */
  const aCambiar = () => [...(elegidos || [])].filter(h => h !== nuevoHex);
  function marcarNuevo() {
    document.querySelectorAll(".cl-nuevo").forEach(b => b.classList.toggle("marcado", b.dataset.hex ? b.dataset.hex === nuevoHex : !NUEVOS.some(([h]) => h === nuevoHex)));
    const ir = $("cl-ir"); if (ir) ir.disabled = !aCambiar().length;
  }
  async function mirar() {
    const mi = ++analisis, lista = $("cl-lista");
    if (!lista) return;
    lista.innerHTML = `<p class="nota">${eh(t("clMirando"))}</p>`;
    let res;
    try {
      const L = await cargarPdfLib();
      const pdf = await L.PDFDocument.load(bytesDoc.slice(), { updateMetadata: false });
      res = await analizar(L, pdf, paginasDonde(), null, selDonde());
    } catch (e) { res = null; }
    if (mi !== analisis || !$("cl-lista")) return;
    if (!res) { lista.innerHTML = `<p class="nota error">${eh(t("cvError"))}</p>`; return; }
    if (!res.length) { lista.innerHTML = `<p class="nota">${eh(t(donde === "seleccion" ? "clSinTextoSel" : "clSinTexto"))}</p>`; elegidos = new Set(); marcarNuevo(); return; }
    if (elegidos) elegidos = new Set([...elegidos].filter(h => res.some(x => x.hex === h)));
    else elegidos = new Set([(res.find(x => nombreColor(x.hex) !== "clNegro") || res[0]).hex]);
    lista.innerHTML = res.map(x => {
      const pags = donde === "pagina" ? "" : " · " + t(x.pags.length === 1 ? "clEnPagina" : "clEnPaginas", x.pags.length === 1 ? x.pags[0] + 1 : x.pags.length);
      return `<button type="button" class="cl-color" data-hex="${x.hex}" aria-pressed="false"><span class="cl-muestra" style="background:#${x.hex}"></span>` +
        `<span class="cl-nombre">${eh(t(nombreColor(x.hex)))}<small>#${x.hex.toUpperCase()} · ${eh(t("clLetras", x.n))}${eh(pags)}</small></span>` +
        `<span class="cl-marca" aria-hidden="true"></span></button>`;
    }).join("");
    lista.querySelectorAll(".cl-color").forEach(b => { b.onclick = () => {
      const h = b.dataset.hex;
      if (elegidos.has(h)) elegidos.delete(h); else elegidos.add(h);
      marcarElegido();
    }; });
    marcarElegido();
  }
  function marcarElegido() {
    document.querySelectorAll(".cl-color").forEach(b => { const si = !!elegidos && elegidos.has(b.dataset.hex); b.classList.toggle("marcado", si); b.setAttribute("aria-pressed", si); });
    marcarNuevo();
  }
  async function aplicar() {
    const viejos = aCambiar();
    if (trabajando || !viejos.length || ocupadoCv) return;
    trabajando = true; ocupadoCv = true; ocupado(true);
    try {
      const L = await cargarPdfLib();
      const pdf = await L.PDFDocument.load(bytesDoc.slice(), { updateMetadata: false });
      const nuevo = [0, 2, 4].map(k => parseInt(nuevoHex.slice(k, k + 2), 16) / 255);
      const r = await cambiar(L, pdf, paginasDonde(), viejos, nuevo, (k, n) => progreso(t("clTitulo") + " " + k + "/" + n), selDonde());
      if (!r.cambiadas) { aviso(t(r.dudosas ? "clNoSe" : "clNada")); return; }
      const salida = await pdf.save({ useObjectStreams: true });
      if (selDonde()) hechoPorMi.add(salida);
      elegidos = new Set([nuevoHex]);
      await aplicarSalida(salida, t("clHecho") + (r.dudosas ? " " + t("clParcial") : ""));
      if ($("cl-lista")) mirar();
    } catch (e) { aviso(t("cvError")); }
    finally { trabajando = false; ocupadoCv = false; ocupado(false); }
  }

  return { analizar, cambiar, nombreColor, formulario, abrirConSeleccion, haySeleccionViva, fuentes };   // fuentes: también quitarmarca.js
})();
