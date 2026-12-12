// Nata PDF: borra DE VERDAD del contenido de una página los glifos que caen dentro de unas cajas (lo usa «Editar texto», editartexto.js).
// window.borrarTextoEnCajas(dd, L, pagina, cajas) -> async {quitados, ok}. dd = PDFDocument de pdf-lib, L = pdf-lib, pagina = PDFPage,
// cajas = cuadriláteros [[x,y]×4] en el espacio de usuario de la página (el mismo de it.transform de getTextContent de pdf.js).
// Recorre el /Contents con un tokenizador de contenido PDF, sigue el estado gráfico y de texto (CTM, Tm, Tc, Tw, Tz, Ts, TL, Tf)
// y sustituye cada glifo cuyo centro cae dentro de una caja por un desplazamiento numérico equivalente de TJ, para que los siguientes no se muevan.
// Devuelve ok:false SIN tocar nada si no se fía: filtro desconocido, fuente sin anchos o con CMap raro, Type3, contenido compartido
// con otra página, documento cifrado o cualquier excepción. El texto de los Form XObjects (Do) no se toca.
(() => {
"use strict";

const ALTO_CENTRO = 0.3;   // el «centro» de un glifo: a 0,3 veces el tamaño sobre la línea base
const WINANSI_ALTO = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ";   // 0x80–0x9F de WinAnsi (el resto coincide con Latin-1)
const ESTANDAR = {   // nombre de /BaseFont de las 14 fuentes estándar -> StandardFonts de pdf-lib
  "Helvetica": "Helvetica", "Helvetica-Bold": "HelveticaBold", "Helvetica-Oblique": "HelveticaOblique", "Helvetica-BoldOblique": "HelveticaBoldOblique",
  "Times-Roman": "TimesRoman", "Times-Bold": "TimesRomanBold", "Times-Italic": "TimesRomanItalic", "Times-BoldItalic": "TimesRomanBoldItalic",
  "Courier": "Courier", "Courier-Bold": "CourierBold", "Courier-Oblique": "CourierOblique", "Courier-BoldOblique": "CourierBoldOblique"
};
const medidoresStd = new Map();   // fuente estándar ya incrustada en un documento aparte, solo para medir

class NoFiable extends Error {}
const no = m => { throw new NoFiable(m); };

// ---------------------------------------------------------------- tokenizador de contenido PDF
const ES_ESPACIO = c => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
const ES_DELIM = c => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
const RE_NUM = /^[+-]?(\d+\.?\d*|\.\d+)$/;

/** Lector de tokens. Tokens: {t:"num",v} {t:"name",v} {t:"str",b} {t:"arr",v} {t:"dict"} {t:"op",v} o null al acabar. */
function lector(buf) {
  let i = 0;
  const n = buf.length;
  const saltar = () => {
    for (;;) {
      while (i < n && ES_ESPACIO(buf[i])) i++;
      if (i < n && buf[i] === 37) { while (i < n && buf[i] !== 10 && buf[i] !== 13) i++; } else break;
    }
  };
  const cadena = () => {   // literal: ( ya consumido
    const out = [];
    let prof = 1;
    while (i < n) {
      const c = buf[i++];
      if (c === 92) {   // escape
        const d = buf[i++];
        if (d === undefined) break;
        if (d === 110) out.push(10); else if (d === 114) out.push(13); else if (d === 116) out.push(9);
        else if (d === 98) out.push(8); else if (d === 102) out.push(12);
        else if (d >= 48 && d <= 55) {
          let v = d - 48, k = 1;
          while (k < 3 && buf[i] >= 48 && buf[i] <= 55) { v = v * 8 + buf[i++] - 48; k++; }
          out.push(v & 255);
        } else if (d === 13) { if (buf[i] === 10) i++; }   // «\» al final de línea: continuación
        else if (d === 10) { /* continuación */ }
        else out.push(d);
      } else if (c === 40) { prof++; out.push(c); }
      else if (c === 41) { if (--prof === 0) return new Uint8Array(out); out.push(c); }
      else if (c === 13) { if (buf[i] === 10) i++; out.push(10); }   // fin de línea dentro de la cadena = LF
      else out.push(c);
    }
    no("cadena sin cerrar");
  };
  const hex = () => {   // < ya consumido
    const out = [];
    let alto = -1;
    while (i < n) {
      const c = buf[i++];
      if (c === 62) { if (alto >= 0) out.push(alto << 4); return new Uint8Array(out); }
      if (ES_ESPACIO(c)) continue;
      const v = c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1;
      if (v < 0) no("hex raro");
      if (alto < 0) alto = v; else { out.push(alto << 4 | v); alto = -1; }
    }
    no("hex sin cerrar");
  };
  const siguiente = () => {
    saltar();
    if (i >= n) return null;
    const c = buf[i];
    if (c === 40) { i++; return { t: "str", b: cadena() }; }
    if (c === 60) {
      if (buf[i + 1] === 60) {   // diccionario: se lee entero y se guarda solo que hubo uno
        i += 2;
        for (;;) {
          saltar();
          if (i >= n) no("dict sin cerrar");
          if (buf[i] === 62 && buf[i + 1] === 62) { i += 2; return { t: "dict" }; }
          if (!siguiente()) no("dict sin cerrar");
        }
      }
      i++; return { t: "str", b: hex() };
    }
    if (c === 91) {
      i++;
      const v = [];
      for (;;) {
        saltar();
        if (i >= n) no("array sin cerrar");
        if (buf[i] === 93) { i++; return { t: "arr", v }; }
        const x = siguiente();
        if (!x) no("array sin cerrar");
        v.push(x);
      }
    }
    if (c === 93 || c === 62 || c === 41 || c === 123 || c === 125) { i++; return { t: "op", v: String.fromCharCode(c) }; }   // sueltos: se copian tal cual
    if (c === 47) {
      i++;
      const ini = i;
      while (i < n && !ES_ESPACIO(buf[i]) && !ES_DELIM(buf[i])) i++;
      return { t: "name", v: aTexto(buf, ini, i) };
    }
    const ini = i;
    while (i < n && !ES_ESPACIO(buf[i]) && !ES_DELIM(buf[i])) i++;
    const s = aTexto(buf, ini, i);
    if (RE_NUM.test(s)) return { t: "num", v: parseFloat(s) };
    return { t: "op", v: s };
  };
  return { siguiente, pos: () => i, ir: p => { i = p; }, saltar, buf };
}

/** Parte el contenido en operaciones {op, args, ini, fin}: ini..fin son los bytes originales (operandos + operador; con BI, la imagen entera). */
function operaciones(buf) {
  const lec = lector(buf), ops = [];
  let args = [], ini = -1;
  for (;;) {
    lec.saltar();
    const p0 = lec.pos();
    const tk = lec.siguiente();
    if (!tk) break;
    if (ini < 0) ini = p0;
    if (tk.t !== "op") { args.push(tk); continue; }
    if (tk.v === "BI") {   // imagen en línea: diccionario hasta ID, datos y EI
      const dic = [];
      for (;;) {
        const x = lec.siguiente();
        if (!x) no("BI sin ID");
        if (x.t === "op" && x.v === "ID") break;
        dic.push(x);
      }
      let p = lec.pos();
      if (ES_ESPACIO(buf[p])) p++;
      let largo = -1;
      for (let k = 0; k + 1 < dic.length; k++) if (dic[k].t === "name" && (dic[k].v === "L" || dic[k].v === "Length") && dic[k + 1].t === "num") largo = dic[k + 1].v;
      let fin = -1;
      if (largo >= 0) {   // con /L se sabe dónde acaba; se comprueba que ahí viene EI
        let q = p + largo;
        while (q < buf.length && ES_ESPACIO(buf[q])) q++;
        if (buf[q] === 69 && buf[q + 1] === 73 && (q + 2 >= buf.length || ES_ESPACIO(buf[q + 2]) || ES_DELIM(buf[q + 2]))) fin = q + 2;
      }
      if (fin < 0) {
        for (let q = p; q + 1 < buf.length; q++) {
          if (buf[q] === 69 && buf[q + 1] === 73 && (q === p || ES_ESPACIO(buf[q - 1])) && (q + 2 >= buf.length || ES_ESPACIO(buf[q + 2]))) {
            // que lo que sigue parezca contenido y no datos binarios
            let bien = true;
            for (let r = q + 2; r < Math.min(buf.length, q + 12); r++) if (buf[r] > 127 || (buf[r] < 32 && !ES_ESPACIO(buf[r]))) { bien = false; break; }
            if (bien) { fin = q + 2; break; }
          }
        }
      }
      if (fin < 0) no("imagen en línea sin EI");
      lec.ir(fin);
      ops.push({ op: "BI", args: [], ini, fin });
    } else {
      ops.push({ op: tk.v, args, ini, fin: lec.pos() });
    }
    args = []; ini = -1;
  }
  if (args.length) ops.push({ op: "", args, ini, fin: buf.length });   // operandos huérfanos al final: se copian
  return ops;
}

// ---------------------------------------------------------------- matrices (convención de filas de PDF: primero A, luego B)
const mul = (A, B) => [A[0] * B[0] + A[1] * B[2], A[0] * B[1] + A[1] * B[3], A[2] * B[0] + A[3] * B[2], A[2] * B[1] + A[3] * B[3],
  A[4] * B[0] + A[5] * B[2] + B[4], A[4] * B[1] + A[5] * B[3] + B[5]];
const aplica = (M, x, y) => [x * M[0] + y * M[2] + M[4], x * M[1] + y * M[3] + M[5]];
/** ¿Está el punto dentro del cuadrilátero (convexo, en cualquier sentido)? */
function dentro(q, p) {
  let pos = false, neg = false;
  for (let k = 0; k < 4; k++) {
    const a = q[k], b = q[(k + 1) % 4];
    const c = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    if (c > 0) pos = true; else if (c < 0) neg = true;
  }
  return !(pos && neg);
}

// ---------------------------------------------------------------- fuentes
const num = (L, o) => (o && o instanceof L.PDFNumber ? o.asNumber() : null);
const nombreDe = (L, o) => (o instanceof L.PDFName ? o.decodeText() : null);

async function medirEstandar(L, clave) {
  if (!medidoresStd.has(clave)) medidoresStd.set(clave, await (await L.PDFDocument.create()).embedFont(L.StandardFonts[clave]));
  return medidoresStd.get(clave);
}

/** Lo que hace falta de una fuente: bytes por código y ancho (milésimas) de cada código. */
async function leerFuente(L, dic) {
  const sub = nombreDe(L, dic.lookup(L.PDFName.of("Subtype")));
  if (sub === "Type0") {
    const enc = dic.lookup(L.PDFName.of("Encoding"));
    const en = nombreDe(L, enc);
    if (en !== "Identity-H") no("CMap no identidad");
    const desc = dic.lookup(L.PDFName.of("DescendantFonts"), L.PDFArray);
    const cid = desc.lookup(0, L.PDFDict);
    const dw = num(L, cid.lookup(L.PDFName.of("DW"))) ?? 1000;
    const W = new Map();
    const w = cid.lookup(L.PDFName.of("W"));
    if (w instanceof L.PDFArray) {
      let k = 0;
      const n = w.size();
      while (k < n) {
        const c1 = num(L, w.lookup(k));
        const sig = w.lookup(k + 1);
        if (c1 === null || !sig) no("W raro");
        if (sig instanceof L.PDFArray) {
          for (let j = 0; j < sig.size(); j++) W.set(c1 + j, num(L, sig.lookup(j)) ?? 0);
          k += 2;
        } else {
          const c2 = num(L, sig), ww = num(L, w.lookup(k + 2));
          if (c2 === null || ww === null) no("W raro");
          for (let c = c1; c <= c2; c++) W.set(c, ww);
          k += 3;
        }
      }
    }
    return { bytes: 2, ancho: c => (W.has(c) ? W.get(c) : dw) };
  }
  if (sub !== "Type1" && sub !== "TrueType" && sub !== "MMType1") no("tipo de fuente " + sub);
  const wd = dic.lookup(L.PDFName.of("Widths"));
  if (wd instanceof L.PDFArray) {
    const primero = num(L, dic.lookup(L.PDFName.of("FirstChar"))) ?? 0;
    let falta = 0;
    const fd = dic.lookup(L.PDFName.of("FontDescriptor"));
    if (fd instanceof L.PDFDict) falta = num(L, fd.lookup(L.PDFName.of("MissingWidth"))) ?? 0;
    const arr = [];
    for (let k = 0; k < wd.size(); k++) arr.push(num(L, wd.lookup(k)) ?? 0);
    return { bytes: 1, ancho: c => (c >= primero && c - primero < arr.length ? arr[c - primero] : falta) };
  }
  // sin /Widths: solo las 14 estándar, medidas con pdf-lib
  const base = (nombreDe(L, dic.lookup(L.PDFName.of("BaseFont"))) || "").replace(/^[A-Z]{6}\+/, "");
  const clave = ESTANDAR[base];
  if (!clave) no("fuente sin anchos: " + base);
  const f = await medirEstandar(L, clave);
  const cache = new Map();
  return { bytes: 1, ancho: c => {
    if (cache.has(c)) return cache.get(c);
    const ch = c >= 0x80 && c <= 0x9F ? WINANSI_ALTO[c - 0x80] : String.fromCharCode(c);
    let w;
    try { if (c < 32) no("código de control"); w = f.widthOfTextAtSize(ch, 1000); } catch (e) { if (e instanceof NoFiable) throw e; no("letra sin ancho"); }
    cache.set(c, w);
    return w;
  } };
}

// ---------------------------------------------------------------- contenido de la página
function bytesDeStream(L, st) {
  if (st instanceof L.PDFRawStream) {
    const f = st.dict.lookup(L.PDFName.of("Filter"));
    let nombres = [];
    if (f instanceof L.PDFName) nombres = [f.decodeText()];
    else if (f instanceof L.PDFArray) nombres = Array.from({ length: f.size() }, (_, k) => nombreDe(L, f.lookup(k)));
    else if (f) no("filtro raro");
    if (nombres.some(x => x !== "FlateDecode" && x !== "Fl")) no("filtro no soportado: " + nombres.join(","));
    return L.decodePDFRawStream(st).decode();
  }
  if (st instanceof L.PDFStream) return st.getUnencodedContents();   // creado por pdf-lib en esta sesión
  no("contenido que no es un flujo");
}

const fmt = v => { const s = (Math.round(v * 1000) / 1000).toFixed(3).replace(/0+$/, "").replace(/\.$/, ""); return s === "-0" ? "0" : s; };
const hexDe = b => "<" + Array.from(b, x => x.toString(16).padStart(2, "0")).join("") + ">";
const aBytes = s => Uint8Array.from(s, c => c.charCodeAt(0));
const aTexto = (buf, ini, fin) => { let s = ""; for (; ini < fin; ini++) s += String.fromCharCode(buf[ini]); return s; };

/** Pasa por el contenido y devuelve {salida (Uint8Array), quitados}. */
async function reescribir(L, buf, recursos, cajas) {
  const ops = operaciones(buf);
  const fuentes = new Map();   // nombre del recurso -> fuente leída
  const dicFuentes = recursos ? recursos.lookupMaybe(L.PDFName.of("Font"), L.PDFDict) : null;
  const fuenteDe = async nombre => {
    if (fuentes.has(nombre)) return fuentes.get(nombre);
    const d = dicFuentes && dicFuentes.lookupMaybe(L.PDFName.of(nombre), L.PDFDict);
    if (!d) no("fuente " + nombre + " no encontrada");
    const f = await leerFuente(L, d);
    fuentes.set(nombre, f);
    return f;
  };
  let gs = { ctm: [1, 0, 0, 1, 0, 0], Tc: 0, Tw: 0, Tz: 100, TL: 0, Ts: 0, fuente: null, tam: 0 };
  const pila = [];
  let Tm = [1, 0, 0, 1, 0, 0], Tlm = [1, 0, 0, 1, 0, 0];
  const trozos = [];
  const nl = aBytes("\n");
  let quitados = 0, cambiado = false;
  const a = (op, k) => { const x = op.args[k]; return x && x.t === "num" ? x.v : no("operando raro en " + op.op); };

  const tdesp = (tx, ty) => { Tlm = mul([1, 0, 0, 1, tx, ty], Tlm); Tm = Tlm; };

  /** Procesa un Tj/TJ: lista de piezas [{s:bytes}|{n:número}]. Devuelve {piezas|null (sin cambios)}. */
  const mostrar = async piezas => {
    if (!gs.fuente) no("texto sin fuente");
    const f = await fuenteDe(gs.fuente);
    const th = gs.Tz / 100, tam = gs.tam;
    let tx = 0, hubo = false;
    const sal = [];
    const poner = x => {
      const u = sal[sal.length - 1];
      if (x.n !== undefined && u && u.n !== undefined) u.n += x.n;
      else if (x.s && u && u.s) { const c = new Uint8Array(u.s.length + x.s.length); c.set(u.s); c.set(x.s, u.s.length); u.s = c; }
      else sal.push(x.n !== undefined ? { n: x.n } : { s: x.s });
    };
    for (const p of piezas) {
      if (p.n !== undefined) { tx -= p.n / 1000 * tam * th; poner(p); continue; }
      const b = p.s, paso = f.bytes;
      if (b.length % paso) no("cadena de longitud rara");
      for (let k = 0; k < b.length; k += paso) {
        const cod = paso === 2 ? b[k] << 8 | b[k + 1] : b[k];
        const w0 = f.ancho(cod);
        const tw = paso === 1 && cod === 32 ? gs.Tw : 0;
        const adv = (w0 / 1000 * tam + gs.Tc + tw) * th;
        const centro = aplica(mul(Tm, gs.ctm), tx + w0 / 1000 * tam * th / 2, gs.Ts + ALTO_CENTRO * tam);
        if (tam !== 0 && cajas.some(q => dentro(q, centro))) {
          hubo = true;
          if (!(paso === 1 && cod === 32)) quitados++;
          poner({ n: -(w0 + (gs.Tc + tw) * 1000 / tam) });
        } else poner({ s: b.subarray(k, k + paso) });
        tx += adv;
      }
    }
    Tm = mul([1, 0, 0, 1, tx, 0], Tm);
    return hubo ? sal : null;
  };
  const comoTJ = sal => "[" + sal.map(x => (x.n !== undefined ? fmt(x.n) : hexDe(x.s))).join(" ") + "] TJ";

  for (const op of ops) {
    let nuevo = null;   // texto sustituto de esta operación
    switch (op.op) {
      case "q": pila.push({ ...gs, ctm: gs.ctm.slice() }); break;
      case "Q": if (pila.length) gs = pila.pop(); break;
      case "cm": gs.ctm = mul([a(op, 0), a(op, 1), a(op, 2), a(op, 3), a(op, 4), a(op, 5)], gs.ctm); break;
      case "BT": Tm = [1, 0, 0, 1, 0, 0]; Tlm = Tm; break;
      case "Tc": gs.Tc = a(op, 0); break;
      case "Tw": gs.Tw = a(op, 0); break;
      case "Tz": gs.Tz = a(op, 0); break;
      case "TL": gs.TL = a(op, 0); break;
      case "Ts": gs.Ts = a(op, 0); break;
      case "Tf": {
        const nm = op.args[0];
        if (!nm || nm.t !== "name") no("Tf raro");
        gs.fuente = nm.v; gs.tam = a(op, 1);
        break;
      }
      case "Td": tdesp(a(op, 0), a(op, 1)); break;
      case "TD": gs.TL = -a(op, 1); tdesp(a(op, 0), a(op, 1)); break;
      case "T*": tdesp(0, -gs.TL); break;
      case "Tm": Tm = Tlm = [a(op, 0), a(op, 1), a(op, 2), a(op, 3), a(op, 4), a(op, 5)]; break;
      case "Tj": case "'": case "\"": {
        const s = op.args[op.args.length - 1];
        if (!s || s.t !== "str") no("Tj raro");
        let pre = "";
        if (op.op === "\"") {
          gs.Tw = a(op, 0); gs.Tc = a(op, 1);
          pre = fmt(gs.Tw) + " Tw " + fmt(gs.Tc) + " Tc ";
        }
        if (op.op !== "Tj") tdesp(0, -gs.TL);
        const sal = await mostrar([{ s: s.b }]);
        if (sal) nuevo = pre + (op.op === "Tj" ? "" : "T* ") + comoTJ(sal);
        break;
      }
      case "TJ": {
        const ar = op.args[op.args.length - 1];
        if (!ar || ar.t !== "arr") no("TJ raro");
        const piezas = ar.v.map(x => (x.t === "num" ? { n: x.v } : x.t === "str" ? { s: x.b } : no("TJ con algo raro")));
        const sal = await mostrar(piezas);
        if (sal) nuevo = comoTJ(sal);
        break;
      }
      default: break;
    }
    if (nuevo !== null) { trozos.push(aBytes(nuevo), nl); cambiado = true; }
    else if (op.fin > op.ini) { trozos.push(buf.subarray(op.ini, op.fin), nl); }
  }
  let total = 0;
  trozos.forEach(t => { total += t.length; });
  const salida = new Uint8Array(total);
  let p = 0;
  trozos.forEach(t => { salida.set(t, p); p += t.length; });
  return { salida, quitados, cambiado };
}

/** Lector del contenido, para otras herramientas (quitarmarca.js). */
window.ContenidoPdf = { operaciones, mul, aplica, dentro };

/** Borra los glifos cuyo centro cae dentro de alguna caja. Devuelve {quitados, ok}; con ok:false la página queda como estaba. */
window.borrarTextoEnCajas = async (dd, L, pagina, cajas) => {
  try {
    if (dd.isEncrypted) return { quitados: 0, ok: false };
    const nodo = pagina.node, ctx = nodo.context;
    const N = x => L.PDFName.of(x);
    const cont = nodo.get(N("Contents"));
    if (!cont) return { quitados: 0, ok: true };
    const objCont = ctx.lookup(cont);
    // los flujos del contenido (con sus referencias, para borrar los viejos después)
    const refs = [], flujos = [];
    if (objCont instanceof L.PDFArray) {
      for (let k = 0; k < objCont.size(); k++) { refs.push(objCont.get(k)); flujos.push(objCont.lookup(k)); }
    } else { refs.push(cont); flujos.push(objCont); }
    if (!refs.every(r => r instanceof L.PDFRef)) no("contenido directo");
    // si otra página usa el mismo flujo, cambiarlo la cambiaría a ella también
    const mias = new Set(refs.map(r => r.toString()));
    for (const otra of dd.getPages()) {
      if (otra === pagina) continue;
      const c2 = otra.node.get(N("Contents"));
      if (!c2) continue;
      const lista = c2 instanceof L.PDFRef ? [c2] : c2 instanceof L.PDFArray ? Array.from({ length: c2.size() }, (_, k) => c2.get(k)) : [];
      if (lista.some(r => mias.has(String(r)))) no("contenido compartido");
      if (c2 instanceof L.PDFRef && ctx.lookup(c2) instanceof L.PDFArray) {
        const ar = ctx.lookup(c2);
        for (let k = 0; k < ar.size(); k++) if (mias.has(String(ar.get(k)))) no("contenido compartido");
      }
    }
    const partes = flujos.map(st => bytesDeStream(L, st));
    let largo = 0;
    partes.forEach(x => { largo += x.length + 1; });
    const buf = new Uint8Array(largo);
    let p = 0;
    partes.forEach(x => { buf.set(x, p); p += x.length; buf[p++] = 10; });
    const recursos = nodo.Resources();   // pdf-lib la busca también en el árbol de páginas
    const r = await reescribir(L, buf, recursos, cajas);
    if (!r.cambiado) return { quitados: 0, ok: true };
    // q ... Q: lo que se añada después (el texto nuevo) parte del estado gráfico por defecto aunque el contenido de antes no cerrara sus q
    const env = new Uint8Array(r.salida.length + 6);
    env.set(aBytes("q\n")); env.set(r.salida, 2); env.set(aBytes("\nQ\n"), 2 + r.salida.length);
    const nuevo = ctx.register(ctx.flateStream(env));
    nodo.set(N("Contents"), ctx.obj([nuevo]));
    // pdf-lib guarda en la PDFPage el flujo donde ya escribió antes: ese acaba de borrarse, que no lo siga usando
    pagina.contentStream = undefined; pagina.contentStreamRef = undefined;
    refs.forEach(rf => ctx.delete(rf));   // los flujos viejos no deben quedar sueltos en el archivo con el texto dentro
    return { quitados: r.quitados, ok: true };
  } catch (e) {
    if (!(e instanceof NoFiable)) console.warn("borrarTextoEnCajas:", e);
    return { quitados: 0, ok: false };
  }
};
})();
