// Nata PDF: «Quitar marcas y membretes» (bandeja «Anotar», vista «quitarmarca»).
// Quita DE VERDAD del PDF (no lo tapa) marcas de agua, membretes, encabezados y pies, números de página, logos, sellos, fondos e
// imágenes. Dos maneras de elegir: la lista de lo que se repite en varias páginas, y «Señalar en la página» (pulsar encima).
// Cómo: se recorre el contenido de cada página y cada cosa pintada (imagen, formulario, renglón de texto, dibujo, sombreado) es un
// «elemento» con su sitio y una firma de lo que es; lo que tiene la misma firma en varias páginas es lo que se repite. Los
// elementos se numeran en el orden del recorrido: al quitar se vuelve a recorrer igual y se borran las órdenes de los elegidos.
// El resto no se mueve: un texto quitado deja su hueco justo (un desplazamiento de TJ) y un trazo que además recorta sigue recortando.
// Las imágenes y contenidos que ya no usa nadie se borran del archivo.
// Límite: en una página escaneada, lo que va dentro de la foto no se puede quitar (se avisa).
// Se carga después de editartexto-borrar.js (ContenidoPdf), colorletra.js (anchos de las fuentes) y paginas.js, y antes de app.js.
// analizar y quitar no tocan la pantalla (se prueban en node con pdf-lib).
"use strict";

const QuitarMarca = (() => {
  const UNO = [1, 0, 0, 1, 0, 0];
  const PINTA = new Set(["f", "F", "f*", "B", "B*", "b", "b*", "S", "s"]), CAMINO = new Set(["m", "l", "c", "v", "y", "h", "re"]);
  const MUESTRA = new Set(["Tj", "TJ", "'", "\""]);
  const COLOCA = new Set(["Td", "TD", "Tm", "T*", "ET", "BT", "'", "\""]);   // tras ellas da igual dónde acabó el texto anterior
  const MAX_PROF = 6;
  const PISTAS = [[/water ?mark|marca de agua|filigran|wasserzeichen|aigua|água/i, "marca"], [/header|encabezado|membrete/i, "cabecera"],
    [/footer|pie de p/i, "pie"], [/background|fondo/i, "fondo"]];
  const pistaDe = txt => { const p = PISTAS.find(([re]) => re.test(txt || "")); return p ? p[1] : null; };

  // ---------------------------------------------------------------- utilidades
  function huella(b, h = 2166136261) {   // FNV-1a; de lo grande (imágenes) bastan el tamaño y tres trozos
    const mezcla = (i, f) => { for (; i < f; i++) h = Math.imul(h ^ b[i], 16777619); };
    const n = b.length;
    if (n <= 12288) mezcla(0, n);
    else { mezcla(0, 4096); mezcla((n >> 1) - 2048, (n >> 1) + 2048); mezcla(n - 4096, n); }
    return Math.imul(h ^ n, 16777619) >>> 0;
  }
  const aBytes = s => Uint8Array.from(s, c => c.charCodeAt(0));
  const aTexto = (b, i, f) => { let s = ""; for (; i < f; i++) s += String.fromCharCode(b[i]); return s; };
  const fmt = v => { const s = v.toFixed(4).replace(/0+$/, "").replace(/\.$/, ""); return s === "-0" ? "0" : s; };
  const nombreTk = v => v.replace(/#([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  const cajaDe = pts => { const x = pts.map(p => p[0]), y = pts.map(p => p[1]); return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]; };
  const corta = (a, b) => (b ? [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])] : a);
  const esquinas = c => [[c[0], c[1]], [c[2], c[1]], [c[2], c[3]], [c[0], c[3]]];
  const area = c => Math.max(0, c[2] - c[0]) * Math.max(0, c[3] - c[1]);

  /** Lo que hace falta del documento, con cachés por objeto (los formularios y fuentes se repiten en todas las páginas). */
  function motor(L, pdf) {
    const C = window.ContenidoPdf, ctx = pdf.context, N = s => L.PDFName.of(s);
    const num = (d, k) => { const v = d.lookup(N(k)); return v instanceof L.PDFNumber ? v.asNumber() : null; };
    const nombre = (d, k) => { const v = d.lookup(N(k)); return v instanceof L.PDFName ? v.decodeText() : null; };
    const lista = (d, k) => { const v = d.lookup(N(k)); return v instanceof L.PDFArray ? v.asArray().map(x => { const q = ctx.lookup(x); return q instanceof L.PDFNumber ? q.asNumber() : 0; }) : null; };
    const dic = (d, k) => { const v = d && d.lookup(N(k)); return v instanceof L.PDFDict ? v : null; };
    const U = { N, num, nombre };
    const bytes = st => (st instanceof L.PDFRawStream ? L.decodePDFRawStream(st).decode() : st.getUnencodedContents());
    const crudo = st => (st instanceof L.PDFRawStream ? st.contents : st.getUnencodedContents());
    const letras = new Map();    // diccionario de recursos → lector de fuentes (colorletra.js)
    const fuentes = res => { const f = dic(res, "Font") || res; if (!letras.has(f)) letras.set(f, ColorLetra.fuentes(L, U, res)); return letras.get(f); };
    const formas = new Map();
    /** Datos de un XObject: {st, tipo, firma, y si es formulario: ops, buf, res, caja, matriz, pinta (cuántas cosas pinta), pista}. */
    function objeto(ref, prof = 0) {
      const clave = String(ref);
      if (formas.has(clave)) return formas.get(clave);
      formas.set(clave, null);   // por si se llama a sí mismo
      let r = null;
      try {
        const st = ctx.lookup(ref), sub = st && st.dict ? nombre(st.dict, "Subtype") : null;
        if (sub === "Image") r = { st, tipo: "imagen", firma: "i" + huella(crudo(st)) + "x" + num(st.dict, "Width") + "x" + num(st.dict, "Height"), pista: capaPista(st.dict) };
        else if (sub === "Form") {
          const buf = bytes(st), ops = C.operaciones(buf), res = dic(st.dict, "Resources"), xo = dic(res, "XObject");
          let pinta = 0, h = huella(buf);
          for (const op of ops) {
            if (op.op === "Do" && op.args[0] && xo && prof < MAX_PROF) {
              const rf = xo.get(N(nombreTk(op.args[0].v || ""))), o = rf instanceof L.PDFRef ? objeto(rf, prof + 1) : null;
              pinta += o && o.tipo === "forma" ? o.pinta : 1;
              if (o) h = huella(aBytes(o.firma), h);
            } else if (PINTA.has(op.op) || MUESTRA.has(op.op) || op.op === "sh" || op.op === "BI" || op.op === "Do") pinta++;
          }
          const pi = dic(dic(st.dict, "PieceInfo"), "ADBE_CompoundType"), priv = pi && pi.lookup(N("Private"));
          r = { st, tipo: "forma", firma: "f" + h, ops, buf, res, caja: lista(st.dict, "BBox"), matriz: lista(st.dict, "Matrix") || UNO, pinta,
            pista: pistaDe(priv instanceof L.PDFName ? priv.decodeText() : "") || capaPista(st.dict), deAcrobat: !!pi };
        }
      } catch (e) { r = null; }
      formas.set(clave, r);
      return r;
    }
    /** Pista por el nombre de la capa (OCG) de un objeto o de unas propiedades de contenido marcado. */
    function capaPista(d) {
      let oc = dic(d, "OC"); if (!oc) return null;
      if (nombre(oc, "Type") === "OCMD") { const g = oc.lookup(N("OCGs")); oc = g instanceof L.PDFArray ? g.lookup(0) : g; }
      return oc instanceof L.PDFDict ? pistaCapa(oc) : null;
    }
    function pistaCapa(oc) {
      const n = oc.lookup(N("Name"));
      return n && typeof n.decodeText === "function" ? pistaDe(n.decodeText()) : null;
    }
    /** Pista de un BDC/BMC: /Artifact con /Subtype /Watermark, /Header…, o /OC con una capa que se llama así. */
    function pistaMarcado(op, buf, res) {
      const et = op.args[0] && op.args[0].t === "name" ? op.args[0].v : "", p = op.args[1];
      if (et !== "Artifact" && et !== "OC") return null;
      if (p && p.t === "dict") { const m = /\/Subtype\s*\/(\w+)/.exec(aTexto(buf, op.ini, op.fin)); return m ? pistaDe(m[1]) : null; }
      const pr = p && p.t === "name" ? dic(dic(res, "Properties"), nombreTk(p.v)) : null;
      if (!pr) return null;
      return et === "OC" ? pistaCapa(nombre(pr, "Type") === "OCMD" ? dic(pr, "OCGs") || pr : pr) : pistaDe(nombre(pr, "Subtype"));
    }
    /** /Contents de una página junto: {refs, buf} o null si no se sabe leer. */
    function contenido(nodo) {
      const c = nodo.get(N("Contents"));
      if (!c) return { refs: [], buf: new Uint8Array(0) };
      const o = ctx.lookup(c), partes = o instanceof L.PDFArray ? o.asArray() : [c];
      try {
        const bs = partes.map(r => bytes(ctx.lookup(r))), buf = new Uint8Array(bs.reduce((a, b) => a + b.length + 1, 0));
        let p = 0; bs.forEach(b => { buf.set(b, p); p += b.length; buf[p++] = 10; });
        return { refs: partes.concat(c instanceof L.PDFRef ? [c] : []).filter(r => r instanceof L.PDFRef), buf };
      } catch (e) { return null; }
    }
    return { L, C, N, ctx, num, nombre, lista, dic, crudo, fuentes, objeto, pistaMarcado, contenido };
  }

  // ---------------------------------------------------------------- recorrido
  /** Recorre un contenido. P = {cuenta (nº del siguiente elemento), areaPag, marco (caja de la página), ver(el), fuera: Set de números a quitar | null}.
   *  Devuelve null si no cambia nada, o {buf, quitadas: Set de nombres de XObject, usadas: Set, nuevas: Map nombre → ref}. */
  async function recorrer(M, P, buf, ops, res, ctm0, clip0, pista0, prof) {
    const { C, L, N } = M, { mul, aplica } = C;
    const xo = M.dic(res, "XObject"), fuenteDe = res ? M.fuentes(res) : async () => null;
    let gs = { ctm: ctm0, clip: clip0, Tc: 0, Tw: 0, th: 1, TL: 0, Ts: 0, fuente: null, tam: 0, Tr: 0, rel: "0 g", tra: "0 G" };
    const pila = [], marcas = [];
    let pista = pista0, Tm = UNO, Tlm = UNO;
    let camino = null;        // {ini: índice de la primera orden, pts, h} del trazo en construcción
    let recorte = false;      // W pendiente
    let ult = null;           // último renglón de texto: los trozos seguidos de la misma línea son el mismo elemento
    const cambios = new Map();   // índice de orden → texto que la sustituye
    const quitadas = new Set(), usadas = new Set(), nuevas = new Map();
    const n = (op, k) => { const x = op.args[k]; return x && x.t === "num" ? x.v : 0; };
    const nuevo = (tipo, firma, quad, mas) => {
      const c = cajaDe(quad), v = corta(corta(c, gs.clip), P.marco), entero = v[0] <= c[0] + 0.5 && v[1] <= c[1] + 0.5 && v[2] >= c[2] - 0.5 && v[3] >= c[3] - 0.5;
      const el = { n: P.cuenta++, tipo, firma, caja: v, quads: [entero ? quad : esquinas(v)], pista, visible: v[2] - v[0] > 0.2 || v[3] - v[1] > 0.2, ...mas };
      if (v[2] < v[0] || v[3] < v[1]) el.visible = false;
      ult = null;
      P.ver(el);
      return el;
    };
    const quitar = el => !!(P.fuera && P.fuera.has(el.n));
    const blanco = c => { const v = (c.match(/-?[\d.]+(?=\s)/g) || []).map(Number); return v.length === 4 ? v.every(x => x < 0.01) : v.length > 0 && !/scn?$/i.test(c.trim()) && v.every(x => x > 0.99) || (v.length === 3 && v.every(x => x > 0.99)); };
    const unidad = m => [[0, 0], [1, 0], [1, 1], [0, 1]].map(p => aplica(m, p[0], p[1]));
    const linea = (tx, ty) => { Tlm = mul([1, 0, 0, 1, tx, ty], Tlm); Tm = Tlm; };

    for (let k = 0; k < ops.length; k++) {
      const op = ops[k], w = op.op;
      if (CAMINO.has(w)) {
        if (!camino) camino = { ini: k, pts: [], h: 2166136261 };
        const v = op.args.map(x => (x.t === "num" ? x.v : 0));
        if (w === "re" && v.length >= 4) [[v[0], v[1]], [v[0] + v[2], v[1]], [v[0] + v[2], v[1] + v[3]], [v[0], v[1] + v[3]]].forEach(p => camino.pts.push(aplica(gs.ctm, p[0], p[1])));
        else for (let j = 0; j + 1 < v.length; j += 2) camino.pts.push(aplica(gs.ctm, v[j], v[j + 1]));
        camino.h = huella(buf.subarray(op.ini, op.fin), camino.h);
        continue;
      }
      if (w === "W" || w === "W*") { recorte = true; continue; }
      if (PINTA.has(w) || w === "n") {
        if (camino && camino.pts.length) {
          const c = cajaDe(camino.pts);
          if (w !== "n") {
            const rellena = !/^s$/i.test(w), traza = !/^f/i.test(w);
            const el = nuevo("trazo", "t" + huella(aBytes(w + (rellena ? gs.rel : "") + (traza ? gs.tra : "")), camino.h), esquinas(c),
              { blanco: (!rellena || blanco(gs.rel)) && (!traza || blanco(gs.tra)) });
            if (quitar(el)) {
              if (recorte) cambios.set(k, "n");   // el trazo también recorta lo que viene detrás: se queda, sin pintar
              else for (let j = camino.ini; j <= k; j++) if (ops[j].op !== "" && (CAMINO.has(ops[j].op) || j === k)) cambios.set(j, "");
            }
          }
          if (recorte) gs.clip = gs.clip ? corta(c, gs.clip) : c;
        }
        camino = null; recorte = false;
        continue;
      }
      switch (w) {
        case "q": pila.push({ ...gs }); break;
        case "Q": if (pila.length) gs = pila.pop(); break;
        case "cm": gs.ctm = mul([0, 1, 2, 3, 4, 5].map(j => n(op, j)), gs.ctm); break;
        case "BT": Tm = Tlm = UNO; break;
        case "Tc": gs.Tc = n(op, 0); break;
        case "Tw": gs.Tw = n(op, 0); break;
        case "Tz": gs.th = n(op, 0) / 100; break;
        case "TL": gs.TL = n(op, 0); break;
        case "Ts": gs.Ts = n(op, 0); break;
        case "Tr": gs.Tr = n(op, 0); break;
        case "Tf": gs.fuente = op.args[0] && op.args[0].t === "name" ? nombreTk(op.args[0].v) : null; gs.tam = n(op, 1); break;
        case "Td": linea(n(op, 0), n(op, 1)); break;
        case "TD": gs.TL = -n(op, 1); linea(n(op, 0), n(op, 1)); break;
        case "T*": linea(0, -gs.TL); break;
        case "Tm": Tm = Tlm = [0, 1, 2, 3, 4, 5].map(j => n(op, j)); break;
        case "g": case "rg": case "k": case "sc": case "scn": gs.rel = aTexto(buf, op.ini, op.fin); break;
        case "G": case "RG": case "K": case "SC": case "SCN": gs.tra = aTexto(buf, op.ini, op.fin); break;
        case "cs": gs.rel = aTexto(buf, op.ini, op.fin); break;
        case "CS": gs.tra = aTexto(buf, op.ini, op.fin); break;
        case "BMC": case "BDC": marcas.push(pista); ult = null; pista = M.pistaMarcado(op, buf, res) || pista; break;
        case "EMC": if (marcas.length) { pista = marcas.pop(); ult = null; } break;
        case "sh": {
          const el = nuevo("sombra", "s" + huella(buf.subarray(op.ini, op.fin)), esquinas(gs.clip || P.marco));
          if (quitar(el)) cambios.set(k, "");
          break;
        }
        case "BI": {
          // una máscara de 1×1 es un relleno liso (la usan los programas de escanear), no una imagen
          const liso = /\/(W|Width)\s+1\b/.test(aTexto(buf, op.ini, Math.min(op.fin, op.ini + 200))) && /\/(H|Height)\s+1\b/.test(aTexto(buf, op.ini, Math.min(op.fin, op.ini + 200)));
          const el = nuevo(liso ? "trazo" : "imagen", "b" + huella(buf.subarray(op.ini, op.fin)), unidad(gs.ctm), { blanco: liso && blanco(gs.rel) });
          if (quitar(el)) cambios.set(k, "");
          break;
        }
        case "Do": {
          const nm = op.args[0] && op.args[0].t === "name" ? nombreTk(op.args[0].v) : "", ref = xo ? xo.get(N(nm)) : null;
          const o = ref instanceof L.PDFRef ? M.objeto(ref) : null;
          if (!o) { usadas.add(nm); break; }
          if (o.tipo === "imagen") {
            const antes = pista; pista = pista || o.pista;
            const el = nuevo("imagen", o.firma, unidad(gs.ctm), { ref, gira: Math.abs(gs.ctm[1]) > 0.02 * Math.abs(gs.ctm[0]) && Math.abs(gs.ctm[0]) > 0.02 * Math.abs(gs.ctm[1]) });
            pista = antes;
            if (quitar(el)) { cambios.set(k, ""); quitadas.add(nm); } else usadas.add(nm);
            break;
          }
          const m = mul(o.matriz, gs.ctm), bb = o.caja && o.caja.length === 4 ? o.caja : [0, 0, 1, 1];
          const quad = esquinas(bb).map(p => aplica(m, p[0], p[1])), pf = pista || o.pista;
          // un formulario es un elemento entero (logo, marca…) salvo que sea grande y lleve muchas cosas: entonces es un envoltorio
          // de contenido y se mira dentro
          if (pf || o.deAcrobat || o.pinta <= 1 || area(corta(cajaDe(quad), P.marco)) < 0.4 * P.areaPag || prof >= MAX_PROF) {
            const antes = pista; pista = pf;
            const el = nuevo("forma", o.firma, quad, { ref, gira: Math.abs(m[1]) > 0.02 * Math.abs(m[0]) && Math.abs(m[0]) > 0.02 * Math.abs(m[1]) });
            pista = antes;
            if (o.pinta === 0) el.visible = false;
            if (quitar(el)) { cambios.set(k, ""); quitadas.add(nm); } else usadas.add(nm);
            break;
          }
          const rf = o.res || res, clip = gs.clip ? corta(cajaDe(quad), gs.clip) : cajaDe(quad);
          const r = await recorrer(M, P, o.buf, o.ops, rf, m, clip, pista, prof + 1);
          ult = null;
          if (!r) { usadas.add(nm); break; }
          // copia propia del formulario con lo suyo quitado (el original puede usarse en otras páginas)
          const d = o.st.dict.clone(M.ctx);
          ["Filter", "DecodeParms", "Length"].forEach(x => d.delete(N(x)));
          const rs = recursosSin(M, rf, r); if (rs) d.set(N("Resources"), rs);
          const st = M.ctx.flateStream(r.buf); d.entries().forEach(([a, b]) => { if (!st.dict.has(a)) st.dict.set(a, b); });
          let nn, j = 0; do nn = "NataSin" + (++j); while ((xo && xo.has(N(nn))) || nuevas.has(nn));
          nuevas.set(nn, M.ctx.register(st)); quitadas.add(nm); usadas.add(nn);
          cambios.set(k, "/" + nn + " Do");
          break;
        }
        default: break;
      }
      if (!MUESTRA.has(w)) continue;

      // ---- texto
      let pre = "";
      if (w === "\"") { gs.Tw = n(op, 0); gs.Tc = n(op, 1); pre = fmt(gs.Tw) + " Tw " + fmt(gs.Tc) + " Tc "; }
      if (w === "'" || w === "\"") { linea(0, -gs.TL); pre += "T* "; }
      const arg = op.args[op.args.length - 1], piezas = !arg ? [] : arg.t === "arr" ? arg.v : [arg];
      const fu = gs.fuente !== null ? await fuenteDe(gs.fuente) : null, paso = fu && fu.bytes ? fu.bytes : 0;
      let tx = 0, h = 2166136261, hay = false;
      for (const p of piezas) {
        if (p.t === "num") { tx -= p.v / 1000 * gs.tam * gs.th; continue; }
        if (p.t !== "str") continue;
        h = huella(p.b, h);
        if (!paso) { tx += p.b.length * 0.5 * gs.tam * gs.th; hay = hay || p.b.length > 0; continue; }
        for (let j = 0; j + paso <= p.b.length; j += paso) {
          const cod = paso === 1 ? p.b[j] : p.b[j] << 8 | p.b[j + 1], esp = paso === 1 && cod === 32;
          tx += (fu.ancho(cod) * gs.tam + gs.Tc + (esp ? gs.Tw : 0)) * gs.th;
          if (!esp) hay = true;
        }
      }
      const mt = mul(Tm, gs.ctm), al = gs.Ts - 0.22 * gs.tam, ar = gs.Ts + 0.9 * gs.tam;
      const quad = [[0, al], [tx, al], [tx, ar], [0, ar]].map(p => aplica(mt, p[0], p[1]));
      const p0 = aplica(mt, 0, gs.Ts), p1 = aplica(mt, tx, gs.Ts), largo = Math.hypot(mt[0], mt[1]) || 1, dir = [mt[0] / largo, mt[1] / largo];
      const alto = Math.abs(gs.tam) * (Math.hypot(mt[2], mt[3]) || 1), invisible = gs.Tr === 3 || gs.Tr === 7;
      Tm = mul([1, 0, 0, 1, tx, 0], Tm);
      let el = ult && ult.el;
      const sigue = el && ult.inv === invisible && Math.abs(ult.dir[0] * dir[0] + ult.dir[1] * dir[1] - 1) < 0.001 &&
        Math.abs((p0[0] - ult.p1[0]) * -dir[1] + (p0[1] - ult.p1[1]) * dir[0]) < 0.25 * alto &&
        Math.abs((p0[0] - ult.p1[0]) * dir[0] + (p0[1] - ult.p1[1]) * dir[1]) < 1.5 * alto;
      if (sigue) {
        const c = corta(corta(cajaDe(quad), gs.clip), P.marco);
        if (c[2] >= c[0] && c[3] >= c[1]) { el.quads.push(quad); el.caja = [Math.min(el.caja[0], c[0]), Math.min(el.caja[1], c[1]), Math.max(el.caja[2], c[2]), Math.max(el.caja[3], c[3])]; }
        el.hh = huella(aBytes(String(h)), el.hh); el.firma = "x" + el.hh; el.hay = el.hay || hay;
        if (hay && !invisible) el.visible = true;
      } else {
        el = nuevo("texto", "x" + h, quad, { hh: h, hay, alto, base: p0, gira: Math.abs(dir[0]) > 0.02 && Math.abs(dir[1]) > 0.02, recto: dir[0] > 0.98 });
        if (!hay || invisible) el.visible = false;
      }
      ult = { el, p1, dir, inv: invisible };
      if (quitar(el)) {
        const q = gs.tam * gs.th;
        let sig = k + 1; while (sig < ops.length && !COLOCA.has(ops[sig].op) && !MUESTRA.has(ops[sig].op)) sig++;
        const importa = sig < ops.length && (ops[sig].op === "Tj" || ops[sig].op === "TJ");   // lo siguiente empieza donde acaba esto
        if (importa && !paso) P.dudas++;   // fuente rara: no se sabe el hueco, y quitarlo movería lo de detrás
        else cambios.set(k, pre + (importa && q ? "[" + fmt(-tx * 1000 / q) + "] TJ" : ""));
      }
    }
    if (!cambios.size) return null;
    const trozos = [], nl = aBytes("\n");
    ops.forEach((op, k) => {
      const c = cambios.get(k), b = c === undefined ? buf.subarray(op.ini, op.fin) : c ? aBytes(c) : null;
      if (b && b.length) trozos.push(b, nl);
    });
    const salida = new Uint8Array(trozos.reduce((a, b) => a + b.length, 0));
    let p = 0; trozos.forEach(b => { salida.set(b, p); p += b.length; });
    return { buf: salida, quitadas, usadas, nuevas };
  }
  /** Recursos para el contenido cambiado: copia con los formularios nuevos y sin los XObject que ya no pinta. null = los mismos. */
  function recursosSin(M, res, r) {
    if (!res || (!r.quitadas.size && !r.nuevas.size)) return null;
    const { N, L } = M, xo = M.dic(res, "XObject"), rs = res.clone(M.ctx), x2 = xo ? xo.clone(M.ctx) : M.ctx.obj({});
    // un formulario sin recursos propios usa los de la página: entonces no se sabe si el nombre sigue haciendo falta
    const prestados = [...r.usadas].some(nm => { const f = xo && xo.get(N(nm)), o = f instanceof L.PDFRef ? M.objeto(f) : null; return !o || (o.tipo === "forma" && !o.res); } );
    if (!prestados || ![...r.usadas].some(nm => !r.nuevas.has(nm))) r.quitadas.forEach(nm => { if (!r.usadas.has(nm)) x2.delete(N(nm)); });
    r.nuevas.forEach((ref, nm) => x2.set(N(nm), ref));
    rs.set(N("XObject"), x2);
    return rs;
  }

  // ---------------------------------------------------------------- una página
  /** Punto de la página → fracción de la página tal como se ve (con su giro y su CropBox). */
  function aFracciones(pg) {
    const cb = pg.getCropBox(), giro = ((pg.getRotation().angle % 360) + 360) % 360, x0 = cb.x, y0 = cb.y, W = cb.width || 1, H = cb.height || 1;
    return { marco: [x0, y0, x0 + W, y0 + H], ancho: giro % 180 ? H : W, alto: giro % 180 ? W : H,
      f: ([x, y]) => giro === 90 ? [(y - y0) / H, (x - x0) / W] : giro === 180 ? [(x0 + W - x) / W, (y - y0) / H]
        : giro === 270 ? [(y0 + H - y) / H, (x0 + W - x) / W] : [(x - x0) / W, (y0 + H - y) / H] };
  }
  const ANOT = new Set(["Watermark", "Stamp"]);
  /** Elementos de una página: [{n, tipo, firma, quads (fracciones), caja (fracciones), pista, …}] o null si no se sabe leer. */
  async function elementos(M, pg) {
    const g = aFracciones(pg), c = M.contenido(pg.node), els = [];
    if (!c) return null;
    const P = { cuenta: 0, dudas: 0, marco: g.marco, areaPag: area(g.marco), fuera: null, ver: e => els.push(e) };
    try { await recorrer(M, P, c.buf, M.C.operaciones(c.buf), pg.node.Resources(), UNO, null, null, 0); } catch (e) { return null; }
    anotaciones(M, pg).forEach(({ k, dic, sub }) => {
      const r = M.lista(dic, "Rect"); if (!r || r.length < 4) return;
      const ap = M.dic(dic, "AP"), ref = ap && ap.get(M.N("N")), o = ref instanceof M.L.PDFRef ? M.objeto(ref) : null;
      els.push({ n: "a" + k, tipo: "anot", firma: "a" + (o ? o.firma : r.join()), caja: [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])],
        quads: [esquinas(r)], pista: sub === "Watermark" ? "marca" : null, visible: true });
    });
    els.forEach(e => {
      const A = e.caja.map((v, k) => Math.round((v - g.marco[k % 2]) / 2));   // sitio en la hoja sin girar: una página girada no cuenta como otro sitio
      e.quads = e.quads.map(q => q.map(g.f)); const a = g.f([e.caja[0], e.caja[1]]), b = g.f([e.caja[2], e.caja[3]]);
      e.caja = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
      if (e.base) { e.baseY = g.f(e.base)[1]; e.recto = Math.abs(e.quads[0][1][1] - e.quads[0][0][1]) < 0.004; }
      // una imagen o un logo son lo mismo estén donde estén; un texto o un trazo, solo si están en el mismo sitio
      e.clave = e.firma + (e.tipo === "texto" || e.tipo === "trazo" || e.tipo === "sombra" ? "@" + A.join() : "") + (e.pista ? "#" + e.pista : "");
      e.ancho = g.ancho; e.largo = g.alto;
    });
    return els;
  }
  function anotaciones(M, pg) {
    const a = M.dic ? pg.node.lookup(M.N("Annots")) : null, out = [];
    if (a instanceof M.L.PDFArray) for (let k = 0; k < a.size(); k++) {
      const dic = a.lookup(k), sub = dic instanceof M.L.PDFDict ? M.nombre(dic, "Subtype") : null;
      if (ANOT.has(sub)) out.push({ k, dic, sub });
    }
    return out;
  }

  // ---------------------------------------------------------------- lo que se repite
  /** ¿Qué es un grupo? «marca», «cabecera», «pie», «fondo» o null (algo repetido sin más), por las etiquetas del PDF o por su sitio. */
  function clase(e) {
    if (e.pista) return e.pista;
    const c = e.caja, a = area(c);
    if (e.gira && a > 0.02) return "marca";
    if (a > 0.85) return "fondo";
    if (c[3] < 0.16) return "cabecera";
    if (c[1] > 0.86) return "pie";
    return a > 0.12 && e.tipo !== "trazo" ? "marca" : null;
  }
  /** Analiza el documento. avance(k, n) puede devolver false para dejarlo. Devuelve null si se dejó, o
   *  {grupos: [{id, tipo, clase, pags: [..], items: [{pag, n, quads, caja}], pag (ejemplo)}], porClave: Map clave → items,
   *   escaneadas: [pag], dudosas: [pag]}. */
  async function analizar(L, pdf, avance) {
    const M = motor(L, pdf), paginas = pdf.getPages(), N = paginas.length;
    const porClave = new Map(), margen = new Map(), enteras = new Map(), dudosas = [];
    for (let i = 0; i < N; i++) {
      if (avance && await avance(i + 1, N) === false) return null;
      const els = await elementos(M, paginas[i]);
      if (!els) { dudosas.push(i); continue; }
      for (const e of els) {
        if (!e.visible) continue;
        const it = { pag: i, n: e.n, quads: e.quads, caja: e.caja };
        let g = porClave.get(e.clave);
        if (!g) { g = { el: e, items: [], pags: new Set() }; porClave.set(e.clave, g); }
        g.items.push(it); g.pags.add(i);
        if (e.tipo === "imagen" && area(e.caja) > 0.8) { if (!enteras.has(i)) enteras.set(i, e.clave); }
        if (e.tipo === "texto" && e.recto && e.caja[2] - e.caja[0] < 0.6) {   // encabezados, pies y números que cambian de una página a otra
          const zona = e.pista === "cabecera" || e.caja[3] < 0.09 ? "cabecera" : e.pista === "pie" || e.caja[1] > 0.91 ? "pie" : null;
          if (zona) {
            const k = zona + (e.pista ? "" : "@" + Math.round(e.baseY * e.largo) + "," + Math.round(e.alto));
            if (!margen.has(k)) margen.set(k, { zona, pista: !!e.pista, items: [], pags: new Set(), claves: new Set() });
            const m = margen.get(k); m.items.push(it); m.pags.add(i); m.claves.add(e.clave);
          }
        }
      }
    }
    const minimo = Math.min(10, Math.max(2, Math.ceil(N * 0.1)));
    let grupos = [...porClave.entries()].filter(([, g]) => (g.pags.size >= minimo || g.el.pista) && !g.el.blanco)
      .map(([id, g]) => ({ id, tipo: g.el.tipo, clase: clase(g.el), items: g.items, pags: [...g.pags], claves: [id], caja: g.el.caja,
        pista: g.el.pista, segura: g.el.pista === "marca" || (!!g.el.gira && g.pags.size >= 0.3 * N) }));   // segura: sale ya marcada
    // textos del margen que cambian: los que no han salido ya como repetidos, juntos en una sola propuesta por renglón
    const yaEn = new Set(grupos.map(g => g.id));
    margen.forEach((m, k) => {
      const nuevos = [...m.claves].filter(c => !yaEn.has(c) || m.pista);
      if (nuevos.length < 2 || (m.pista ? false : m.pags.size < Math.max(3, 0.25 * N))) return;
      const van = new Set(nuevos); grupos = grupos.filter(g => !(m.pista && van.has(g.id)));
      const items = nuevos.flatMap(c => porClave.get(c).items), pags = [...new Set(items.map(x => x.pag))].sort((a, b) => a - b);
      grupos.push({ id: "margen" + k, tipo: "cambia", clase: m.zona, items, pags, claves: nuevos });
    });
    grupos = juntar(juntarEtiquetados(grupos));
    grupos.forEach(g => { g.pags.sort((a, b) => a - b); });
    const orden = { marca: 0, fondo: 1, cabecera: 2, pie: 3 };
    grupos.sort((a, b) => (orden[a.clase] ?? 4) - (orden[b.clase] ?? 4) || b.pags.length - a.pags.length);
    const esc = [...enteras].filter(([, c]) => porClave.get(c).pags.size < minimo).map(([i]) => i);
    const sEsc = new Set(esc);
    grupos.forEach(g => { g.pag = g.pags.find(i => !sEsc.has(i)) ?? g.pags[0]; });   // la muestra, mejor de una página ligera
    return { grupos, porClave, escaneadas: esc, dudosas, M, paginas };
  }
  /** Acrobat guarda la misma marca (o encabezado) con pequeñas diferencias según la página: misma etiqueta, mismo tipo y mismo
   *  sitio en páginas distintas = una sola cosa en la lista. */
  function juntarEtiquetados(grupos) {
    const sal = [];
    for (const g of grupos) {
      const j = g.pista && g.tipo !== "cambia" && sal.find(x => x.pista === g.pista && x.tipo === g.tipo && x.caja.every((v, k) => Math.abs(v - g.caja[k]) < 0.03) && !g.pags.some(p => x.pags.includes(p)));
      if (!j) { sal.push(g); continue; }
      j.items = j.items.concat(g.items); j.claves = j.claves.concat(g.claves); j.pags = j.pags.concat(g.pags);
    }
    return sal;
  }
  /** Un logo dibujado o un pie con raya son muchos trazos y textos sueltos: los que salen en las mismas páginas y se tocan van juntos. */
  function juntar(grupos) {
    const suelto = g => (g.tipo === "trazo" || g.tipo === "texto" || g.tipo === "sombra") && g.items.length === g.pags.length;
    const s = grupos.filter(suelto), resto = grupos.filter(g => !suelto(g)), padre = s.map((_, i) => i);
    const raiz = i => { while (padre[i] !== i) i = padre[i] = padre[padre[i]]; return i; };
    const porPags = new Map();
    s.forEach((g, i) => { const k = g.pags.join() + "|" + (g.clase || ""); if (!porPags.has(k)) porPags.set(k, []); porPags.get(k).push(i); });
    const cerca = (a, b) => a[0] - 0.015 < b[2] && b[0] - 0.015 < a[2] && a[1] - 0.01 < b[3] && b[1] - 0.01 < a[3];
    porPags.forEach(l => {
      if (l.length > 1500) l.length = 1500;
      for (let x = 0; x < l.length; x++) for (let y = x + 1; y < l.length; y++) {
        const a = s[l[x]].items[0].caja, b = s[l[y]].items[0].caja;
        if (area(a) < 0.5 && area(b) < 0.5 && cerca(a, b)) padre[raiz(l[y])] = raiz(l[x]);
      }
    });
    const m = new Map();
    s.forEach((g, i) => {
      const r = raiz(i), j = m.get(r);
      if (!j) { m.set(r, g); return; }
      if (j.tipo !== g.tipo) j.tipo = "varios";
      j.items = j.items.concat(g.items); j.claves = j.claves.concat(g.claves);
    });
    return [...m.values(), ...resto];
  }

  // ---------------------------------------------------------------- quitar
  /** Quita del documento los elementos de sel (Map página → Set de números). Devuelve {paginas: [..], quitados, dudas}. */
  async function quitar(L, pdf, sel, avance) {
    const M = motor(L, pdf), { N, ctx } = M, paginas = pdf.getPages(), hechas = [], candidatos = new Set();
    let quitados = 0, dudas = 0, k = 0;
    const apuntar = (o, prof = 0) => {   // lo que cuelga de algo quitado: si no lo usa nadie más, fuera del archivo
      if (o instanceof L.PDFRef) { const c = String(o); if (candidatos.has(c) || prof > 40) return; candidatos.add(c); apuntar(ctx.lookup(o), prof + 1); }
      else if (o instanceof L.PDFDict) o.values().forEach(v => apuntar(v, prof + 1));
      else if (o instanceof L.PDFArray) o.asArray().forEach(v => apuntar(v, prof + 1));
      else if (o && o.dict) apuntar(o.dict, prof + 1);
    };
    for (const [i, fuera] of sel) {
      if (avance) await avance(++k, sel.size);
      const pg = paginas[i], nodo = pg.node, c = M.contenido(nodo);
      if (!c) { dudas++; continue; }
      const vistos = new Set(), P = { cuenta: 0, dudas: 0, marco: aFracciones(pg).marco, fuera, ver: e => { if (fuera.has(e.n)) { vistos.add(e.n); if (e.ref) refs.push(e.ref); } } };
      const refs = []; P.areaPag = area(P.marco);
      const res = nodo.Resources(), r = await recorrer(M, P, c.buf, M.C.operaciones(c.buf), res, UNO, null, null, 0);
      dudas += P.dudas;
      let hubo = false;
      if (r) {
        const env = new Uint8Array(r.buf.length + 4); env.set(aBytes("q\n")); env.set(r.buf, 2); env.set(aBytes("Q\n"), 2 + r.buf.length);
        // en lista: pdf-lib la da por hecha al añadir contenido después (números, firmas…) en el mismo documento
        nodo.set(N("Contents"), ctx.obj([ctx.register(ctx.flateStream(env))]));
        const rs = recursosSin(M, res, r); if (rs) nodo.set(N("Resources"), rs);
        pg.contentStream = undefined; pg.contentStreamRef = undefined;
        c.refs.forEach(x => candidatos.add(String(x))); refs.forEach(x => apuntar(x)); r.quitadas.forEach(nm => { const x = M.dic(res, "XObject"); if (x) apuntar(x.get(N(nm))); });
        quitados += vistos.size; hubo = true;
      }
      const an = nodo.lookup(N("Annots"));
      if (an instanceof L.PDFArray) for (let j = an.size() - 1; j >= 0; j--) if (fuera.has("a" + j)) { apuntar(an.get(j)); an.remove(j); quitados++; hubo = true; }
      if (hubo) hechas.push(i);
    }
    if (candidatos.size) {
      const vivos = alcanzables(L, ctx);
      candidatos.forEach(s => { if (!vivos.has(s)) { const [a, b] = s.split(" "); ctx.delete(L.PDFRef.of(+a, +b)); } });
    }
    return { paginas: hechas, quitados, dudas };
  }
  /** Referencias a las que se llega desde la raíz del documento. */
  function alcanzables(L, ctx) {
    const vistos = new Set(), T = ctx.trailerInfo, cola = [T.Root, T.Info, T.Encrypt, T.ID];
    while (cola.length) {
      const o = cola.pop();
      if (o instanceof L.PDFRef) { const s = String(o); if (!vistos.has(s)) { vistos.add(s); cola.push(ctx.lookup(o)); } }
      else if (o instanceof L.PDFDict) cola.push(...o.values());
      else if (o instanceof L.PDFArray) for (const v of o.asArray()) cola.push(v);
      else if (o && o.dict) cola.push(...o.dict.values());
    }
    return vistos;
  }

  // ---------------------------------------------------------------- pantalla
  // Lista de lo que se repite (con un recorte de cada cosa para reconocerla) + lo señalado a mano. Lo marcado se ve en rojo sobre
  // las páginas antes de quitarlo. El análisis vale para unos bytes: si el documento cambia (deshacer, otra herramienta) se repite.
  let an = null;                 // resultado de analizar + {bytes}
  let filas = [];                // [{id, tipo, clase, items, pags, pag, si, aMano, solo}]  solo = página (número) o null (todas)
  let turno = 0, senalando = false, encima = null, reloj = 0, firmaCapas = "", quitando = false;
  const cachePag = new Map();    // página → elementos (para señalar), del documento analizado
  const recortes = new Map();    // id de fila → canvas
  const vigente = () => !!an && an.bytes === bytesDoc;
  const hayVista = () => !!($("qm-lista") && $("qm-lista").isConnected) && !$("bandeja").hidden;
  const respirar = () => new Promise(r => setTimeout(r, 0));

  function formulario(c) {
    c.insertAdjacentHTML("beforeend",
      `<h3 class="cv-sub">${eh(t("qmTitulo"))}</h3><p class="nota">${eh(t("qmAyuda"))}</p>` +
      `<div class="org-fila"><button id="qm-senalar">${eh(t("qmSenalar"))}</button></div>` +
      `<p class="cl-rotulo">${eh(t("qmRepite"))}</p><div id="qm-lista" class="cl-lista"></div><p class="nota" id="qm-nota" hidden></p>` +
      campoPaginas("qm") +
      `<div class="org-fila"><button id="qm-ir" class="peligro" disabled>${eh(t("qmQuitar"))}</button></div>`);
    enlazarPaginas("qm");
    ["qm-pags", "qm-rango"].forEach(id => $(id).addEventListener("change", () => { firmaCapas = ""; pintarCapas(); }));
    $("qm-senalar").onclick = () => senalar(!senalando);
    $("qm-ir").onclick = aplicar;
    ponerReloj();
    marcarSenalar();
    if (vigente()) pintarLista(); else mirar();
  }
  function ponerReloj() { if (!reloj) reloj = setInterval(latido, 200); }
  /** Mantiene los recuadros en su sitio (zoom, páginas que se recolocan), vuelve a mirar si el documento cambia y recoge al cerrar. */
  function latido() {
    if (!hayVista() && !senalando) { clearInterval(reloj); reloj = 0; turno++; quitarCapas(); return; }
    if (senalando && ((esAncho() && !hayVista()) || $("visor").hidden || !Visor.abierto() || !esPdf)) { senalar(false); return; }
    if (quitando || ocupadoOrg) return;
    if (!vigente()) { if (hayVista() && mirando !== bytesDoc && esPdf) mirar(); return; }
    pintarCapas();
  }
  let mirando = null;   // bytes que se están analizando
  async function mirar() {
    const mi = ++turno, bytes = bytesDoc;
    mirando = bytes; an = null; filas = []; cachePag.clear(); recortes.clear(); quitarCapas();
    const l = $("qm-lista"); if (l) l.innerHTML = `<p class="nota">${eh(t("qmMirando"))}</p>`;
    if ($("qm-nota")) $("qm-nota").hidden = true;
    marcarBoton();
    let r = null, ult = performance.now();
    try {
      const L = await cargarPdfLib(), d = await docDe(bytes);
      r = await analizar(L, d, async (k, n) => {
        if (mi !== turno || bytes !== bytesDoc) return false;
        if (performance.now() - ult > 40) {   // sin parar la pantalla
          const p = $("qm-lista") && $("qm-lista").firstElementChild; if (p && n > 20) p.textContent = t("qmMirando") + " " + k + "/" + n;
          await respirar(); ult = performance.now();
        }
      });
    } catch (e) { r = undefined; }
    if (mi !== turno) return;
    if (r === null || bytes !== bytesDoc) { mirando = null; return; }   // cambió mientras tanto: el latido lo vuelve a mirar
    if (!r) { if ($("qm-lista")) $("qm-lista").innerHTML = `<p class="nota error">${eh(t("cvError"))}</p>`; return; }
    an = { ...r, bytes };
    filas = r.grupos.slice(0, 30).map(g => ({ ...g, si: g.segura, aMano: false, solo: null }));
    pintarLista();
  }
  const NOMBRES = { imagen: "qmImagen", forma: "qmLogo", texto: "qmTexto", cambia: "qmCambia", trazo: "qmDibujo", sombra: "qmDibujo", varios: "qmDibujo", anot: "qmSello" };
  const CLASES = { marca: "hdMarcaAgua", cabecera: "hdEncabezado", pie: "hdPie", fondo: "qmFondo" };
  const nombreFila = f => (f.clase ? t(CLASES[f.clase]) + " · " : "") + t(NOMBRES[f.tipo] || "qmDibujo");

  function pintarLista() {
    const l = $("qm-lista"); if (!l || !an) return;
    const orden = [...filas.filter(f => f.aMano), ...filas.filter(f => !f.aMano)];
    l.innerHTML = orden.length ? orden.map(f => {
      const k = filas.indexOf(f), una = f.pags.length === 1 || f.solo !== null;
      return `<div class="qm-fila"><button type="button" class="cl-color${f.si ? " marcado" : ""}" data-k="${k}" aria-pressed="${f.si}"><span class="qm-muestra"></span>` +
        `<span class="cl-nombre">${eh(nombreFila(f))}<small>${eh(t(una ? "clEnPagina" : "clEnPaginas", una ? (f.solo ?? f.pags[0]) + 1 : f.pags.length))}</small></span><span class="cl-marca" aria-hidden="true"></span></button>` +
        (f.aMano && f.pags.length > 1 ? campoCv("qm-d" + k, "clDonde", [["todas", t("qmTodas", f.pags.length)], ["una", t("qmUna", f.pag + 1)]], f.solo === null ? "todas" : "una") : "") + `</div>`;
    }).join("") : `<p class="nota">${eh(t("qmNada"))}</p>`;
    l.querySelectorAll(".cl-color").forEach(b => {
      const f = filas[+b.dataset.k], cv = recortes.get(f.id);
      if (cv) b.querySelector(".qm-muestra").appendChild(cv);
      b.onclick = () => {
        f.si = !f.si; b.classList.toggle("marcado", f.si); b.setAttribute("aria-pressed", f.si); marcarBoton(); firmaCapas = ""; pintarCapas();
        const pg = f.solo ?? (f.pags.includes(Visor.pagina()) ? null : f.pag);
        if (f.si && pg !== null && esAncho()) Visor.irA(pg);   // que se vea lo que se va a quitar
      };
    });
    filas.forEach((f, k) => { const s = $("qm-d" + k); if (s) s.onchange = () => { f.solo = s.value === "una" ? f.pag : null; pintarLista(); }; });
    const nota = $("qm-nota"), avisos = [];
    if (an.escaneadas.length) avisos.push(t("qmEscaneadas", an.escaneadas.length));
    if (an.dudosas.length) avisos.push(t("qmDudosas", an.dudosas.length));
    nota.textContent = avisos.join(" "); nota.hidden = !avisos.length;
    marcarBoton(); firmaCapas = ""; pintarCapas();
    pintarRecortes();
  }
  function marcarBoton() { const b = $("qm-ir"); if (b) b.disabled = !filas.some(f => f.si); }

  /** Recorte de cada cosa, sacado de la página pintada en pequeño (cada página de muestra se pinta una sola vez). */
  let pintandoRec = false;
  async function pintarRecortes() {
    if (pintandoRec) return;
    pintandoRec = true;
    const mi = turno;
    try {
      for (;;) {
        const f = filas.find(x => !recortes.has(x.id)), d = Visor.documento();
        if (!f || !d || mi !== turno || !vigente()) break;
        const van = filas.filter(x => !recortes.has(x.id) && x.pag === f.pag);
        let cv = null;
        try {
          const p = await d.getPage(f.pag + 1), v0 = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: Math.min(2, 1000 / Math.max(v0.width, v0.height)) });
          cv = document.createElement("canvas"); cv.width = Math.ceil(v.width); cv.height = Math.ceil(v.height);
          await p.render({ canvasContext: cv.getContext("2d", { alpha: false }), viewport: v, background: "#fff" }).promise;
        } catch (e) { cv = null; }
        for (const x of van) {
          const m = document.createElement("canvas"); m.width = 144; m.height = 96;
          recortes.set(x.id, m);
          if (!cv) continue;
          const its = x.items.filter(i => i.pag === x.pag), W = cv.width, H = cv.height;
          const una = x.tipo === "varios" || x.tipo === "cambia" ? its : its.slice(0, 1);
          let c = [Math.min(...una.map(i => i.caja[0])), Math.min(...una.map(i => i.caja[1])), Math.max(...una.map(i => i.caja[2])), Math.max(...una.map(i => i.caja[3]))];
          c = [c[0] * W - 4, c[1] * H - 4, c[2] * W + 4, c[3] * H + 4];
          const s = Math.min(144 / (c[2] - c[0]), 96 / (c[3] - c[1]), 2), w = 144 / s, h = 96 / s, x0 = (c[0] + c[2] - w) / 2, y0 = (c[1] + c[3] - h) / 2;
          const g = m.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 144, 96); g.drawImage(cv, x0, y0, w, h, 0, 0, 144, 96);
        }
        if (cv) { cv.width = 0; cv.height = 0; }
        if (mi === turno) document.querySelectorAll("#qm-lista .cl-color").forEach(b => { const y = filas[+b.dataset.k], m = y && recortes.get(y.id), h = b.querySelector(".qm-muestra"); if (m && !h.firstChild) h.appendChild(m); });
      }
    } finally { pintandoRec = false; }
    if (mi !== turno && vigente() && filas.some(x => !recortes.has(x.id))) pintarRecortes();
  }

  // ---- recuadros rojos sobre las páginas
  function quitarCapas() { document.querySelectorAll("#lienzo > .qm-capa").forEach(e => e.remove()); firmaCapas = ""; encima = null; }
  /** Páginas del campo «Páginas» sin avisar si el rango está a medias: entonces, todas. */
  function paginasVista() {
    const m = $("qm-pags") && $("qm-pags").value;
    if (m === "marcadas") return new Set(marcadas());
    const r = m === "rango" ? leerRangos($("qm-rango").value, Visor.total()) : null;
    return r ? new Set(r.flat()) : null;
  }
  function pintarCapas() {
    if (!vigente() || (!hayVista() && !senalando)) return;
    const lz = $("lienzo"), act = Visor.pagina(), f0 = [Visor.versionGeom(), act, turno, lz.offsetWidth, lz.offsetHeight].join();
    if (f0 === firmaCapas && (lz.querySelector(":scope > .qm-capa") || !filas.some(f => f.si))) return;
    lz.querySelectorAll(":scope > .qm-capa").forEach(e => e.remove()); firmaCapas = f0;
    const solo = paginasVista(), porPag = new Map();
    filas.forEach(f => { if (f.si) f.items.forEach(i => {
      if (Math.abs(i.pag - act) > 6 || (f.solo !== null ? i.pag !== f.solo : solo && !solo.has(i.pag))) return;   // solo las de alrededor
      if (!porPag.has(i.pag)) porPag.set(i.pag, []); porPag.get(i.pag).push(...i.quads);
    }); });
    porPag.forEach((qs, pag) => capa(pag, qs, "qm-capa"));
  }
  function capa(pag, quads, clase) {
    const g = Visor.geomPagina(pag); if (!g) return null;
    const e = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    e.setAttribute("class", clase); e.setAttribute("viewBox", "0 0 1000 1000"); e.setAttribute("preserveAspectRatio", "none");
    Object.assign(e.style, { left: g.el.offsetLeft + "px", top: g.el.offsetTop + "px", width: g.el.offsetWidth + "px", height: g.el.offsetHeight + "px" });
    e.innerHTML = `<path d="${quads.map(q => "M" + q.map(p => (p[0] * 1000).toFixed(1) + "," + (p[1] * 1000).toFixed(1)).join("L") + "Z").join("")}"/>`;
    $("lienzo").appendChild(e);
    return e;
  }

  // ---- señalar en la página
  function marcarSenalar() { const b = $("qm-senalar"); if (b) { b.classList.toggle("primario", senalando); b.textContent = t(senalando ? "qmSenalarFin" : "qmSenalar"); } }
  function senalar(si) {
    if (si === senalando) return;
    senalando = si;
    const f = si ? "addEventListener" : "removeEventListener";
    window[f]("pointerdown", alBajar, true); window[f]("click", alPulsar, true); window[f]("pointermove", alMover, true); window[f]("keydown", alTeclear, true);
    $("area").classList.toggle("qm-senalando", si);
    if (si) { ponerReloj(); aviso(esAncho() ? t("qmSenalarAviso") : t("qmSenalarAviso").split(". ")[0] + "."); if (!esAncho()) cerrarGrupo(); }
    else ponerEncima(null);
    marcarSenalar();
  }
  const paginaEn = e => { const m = e.target.closest && e.target.closest("#lienzo .pagina"); return m ? Visor.indiceDePagina(m) : -1; };
  const enArea = e => !!(e.target.closest && e.target.closest("#lienzo"));
  function alBajar(e) {   // que no empiece a seleccionar texto, dibujar ni mover la hoja con la mano (con el dedo, desplazarse sí)
    if (!enArea(e) || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.stopPropagation(); if (e.pointerType === "mouse") e.preventDefault();
  }
  function alTeclear(e) { if (e.key === "Escape" && !cierraDialogo && !cierraMenu) { e.preventDefault(); e.stopImmediatePropagation(); senalar(false); } }
  async function elementosDe(pag) {
    if (!vigente()) return null;
    if (!cachePag.has(pag)) { const a = an; cachePag.set(pag, elementos(a.M, a.paginas[pag]).catch(() => null)); if (cachePag.size > 30) cachePag.delete(cachePag.keys().next().value); }
    return cachePag.get(pag);
  }
  /** Lo que hay en un punto de la página: lo más pequeño de lo que se ve (la hoja entera solo si es un fondo que se repite). */
  async function enPunto(e) {
    const pag = paginaEn(e); if (pag < 0) return null;
    const r = Visor.geomPagina(pag).el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    const els = await elementosDe(pag); if (!els) return { pag, el: null };
    const mx = 4 / r.width, my = 4 / r.height, toca = q => {   // con 4 px de margen, para poder atinar a las rayas
      if (Math.abs(q[0][0] - q[1][0]) < 1e-6 || Math.abs(q[0][1] - q[1][1]) < 1e-6) { const c = cajaDe(q); return x >= c[0] - mx && x <= c[2] + mx && y >= c[1] - my && y <= c[3] + my; }
      return window.ContenidoPdf.dentro(q, [x, y]);
    };
    const tam = el => el.quads.reduce((a, q) => a + Math.abs(q.reduce((s, p, k) => { const z = q[(k + 1) % 4]; return s + p[0] * z[1] - z[0] * p[1]; }, 0)) / 2, 0);
    const van = els.filter(el => el.visible && !el.blanco && el.quads.some(toca)).map(el => ({ el, a: tam(el) })).sort((p, q) => p.a - q.a);
    const veces = el => { const g = an.porClave.get(el.clave); return g ? g.pags.size : 1; };
    const hoja = van.find(v => v.a > 0.8), v = van.find(z => z.a <= 0.8) || (hoja && (hoja.el.tipo !== "imagen" || !an.escaneadas.includes(pag)) && veces(hoja.el) > 1 ? hoja : null);
    return { pag, el: v ? v.el : null, foto: !v && !!hoja && hoja.el.tipo === "imagen" };
  }
  let moviendo = false;
  async function alMover(e) {
    if (moviendo || e.pointerType !== "mouse" || quitando) return;
    moviendo = true;
    try { const r = enArea(e) ? await enPunto(e) : null; if (senalando) ponerEncima(r && r.el ? r : null); } finally { moviendo = false; }
  }
  function ponerEncima(r) {
    const k = r ? r.pag + "|" + r.el.n : "";
    if (encima && encima.k === k && encima.e.isConnected) return;
    if (encima) encima.e.remove();
    const e = r ? capa(r.pag, r.el.quads, "qm-capa qm-encima") : null;
    encima = e ? { k, e } : null;
  }
  async function alPulsar(e) {
    if (!enArea(e)) return;
    e.preventDefault(); e.stopPropagation();
    if (quitando || ocupadoOrg) return;
    if (!vigente()) { aviso(t("qmMirando")); return; }
    const r = await enPunto(e);
    if (!r || !senalando || !vigente()) return;
    if (!r.el) { aviso(t(r.foto ? "qmFoto" : "qmAquiNada")); return; }
    const el = r.el;
    let f = filas.find(x => x.claves.includes(el.clave));
    if (f && f.si && (f.solo === null || f.solo === r.pag)) f.si = false;   // volver a pulsar lo desmarca
    else {
      if (!f) {
        const g = an.porClave.get(el.clave) || { items: [{ pag: r.pag, n: el.n, quads: el.quads, caja: el.caja }], pags: new Set([r.pag]) };
        f = { id: "m" + el.clave, tipo: el.tipo, clase: null, items: g.items, pags: [...g.pags], claves: [el.clave], solo: null };
        filas.push(f);
      }
      f.si = true; f.aMano = true; f.pag = r.pag; f.solo = null;
    }
    if (!esAncho()) { senalar(false); abrirVista("anotar", "quitarmarca"); } else pintarLista();
    const b = $("qm-lista") && $("qm-lista").querySelector(`[data-k="${filas.indexOf(f)}"]`); if (b) b.scrollIntoView({ block: "nearest" });
  }

  // ---- quitar
  async function aplicar() {
    if (quitando || ocupadoOrg || !vigente()) return;
    const idx = leerPaginas("qm"); if (!idx) return;
    const en = new Set(idx), sel = new Map();
    filas.forEach(f => { if (f.si) f.items.forEach(i => {
      if (f.solo !== null ? i.pag !== f.solo : !en.has(i.pag)) return;
      if (!sel.has(i.pag)) sel.set(i.pag, new Set()); sel.get(i.pag).add(i.n);
    }); });
    if (!sel.size) { aviso(t("hdNingunaPag")); return; }
    if (window.FirmaDigital && FirmaDigital.tieneByteRange(bytesDoc)) {   // cambiarlo rompe sus firmas digitales: se pregunta antes
      const r = await dialogo({ titulo: t("qmTitulo"), texto: t("lpFirmas"), botones: [{ texto: t("cancelar"), valor: null }, { texto: t("qmQuitar"), valor: "ok", clase: "peligro" }] });
      if (r.boton !== "ok" || !vigente()) return;
    }
    contarUso("quitarmarca");
    senalar(false); quitando = true; $("qm-ir").disabled = true; quitarCapas();
    let hecho = null;
    try {
      // entero: que lo quitado no siga dentro del archivo, en la versión de antes
      const ok = await editarDoc(async (d, L) => {
        hecho = await quitar(L, d, sel, async k => { if (k % 10 === 0) await respirar(); });
        return hecho.quitados ? undefined : false;
      }, { suave: true, entero: true, paginas: [...sel.keys()] });
      if (ok) aviso(t(hecho.paginas.length === 1 ? "qmHecho1" : "qmHecho", hecho.paginas.length) + (hecho.dudas ? " " + t("clParcial") : ""));
      else if (hecho) aviso(t("clParcial"));
    } finally { quitando = false; }
    if (hayVista()) mirar();
  }

  return { analizar, quitar, formulario };
})();
