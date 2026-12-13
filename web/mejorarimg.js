// Nata PDF: «Mejorar las letras de las imágenes» (bandeja «Convertir», vista «mejorarimg»).
// Para PDF con el texto pegado como imagen a poca resolución (apuntes y presentaciones con recortes de pantalla): al acercarlo, las
// letras se ven a escalones o borrosas. Cada imagen se cambia por otra con 2, 3 o 4 veces más puntos y los bordes limpios.
// Sin inteligencia artificial, a propósito: no puede inventarse ni cambiar letras, números ni tildes. Cómo se hace:
//  1. se amplía con una curva suave (Mitchell), que quita los escalones;
//  2. el paso de un color a otro se estrecha, entre el más claro y el más oscuro que hay alrededor en la imagen original;
//  3. seguro: el resultado, reducido otra vez, tiene que dar la imagen original; lo que se desvía se corrige (sin esto, los trazos
//     más finos que un punto y las tildes pequeñas se borrarían).
// Donde hay foto (casi nada es liso) no se estrechan los bordes, y las imágenes sin letras ni dibujos nítidos se dejan como están.
// Se carga después de convertir.js, paginas.js y editartexto-borrar.js (ContenidoPdf), y antes de app.js. Las funciones de puntos
// (plan, ampliar, paleta) no tocan la pantalla y se prueban en node.
"use strict";

const MejorarImg = (() => {
  const PPP_META = 300;        // resolución a la que se quiere llegar (a 500 ppp de zoom no se distingue de 400 y pesa la mitad)
  const PPP_BASTA = 250;       // con esta o más ya se ve bien: no se toca
  const PX_MAX = 16e6;         // tope de puntos de la imagen nueva (memoria del móvil y tiempo de pintarla)
  const LADO_MIN = 24;         // más pequeñas son adornos
  const RADIO = 2, GANANCIA = 2.2, VUELTAS = 2;
  const FOTO_MAX = 2;          // máximo de veces que se amplía una imagen con muchos colores
  const CALIDAD_JPG = 0.85;    // calidad de las que se guardan como JPG
  const tope = (v, m) => (v < 0 ? 0 : v > m ? m : v);

  /** Cuántas veces ampliar una imagen de W × H puntos que se ve a «ppp»; 0 = dejarla. */
  function plan(W, H, ppp) {
    if (!(ppp > 0) || ppp >= PPP_BASTA || Math.max(W, H) < LADO_MIN || Math.min(W, H) < 6) return 0;
    let s = Math.min(4, Math.max(2, Math.round(PPP_META / ppp)));
    while (s > 1 && W * H * s * s > PX_MAX) s--;
    return s > 1 ? s : 0;
  }

  // ---------------------------------------------------------------- ampliar (puro)
  /** Pesos de Mitchell (B = C = 1/3) de los 4 puntos vecinos para cada una de las s posiciones dentro de un punto. */
  function fases(s) {
    const k = x => { x = Math.abs(x); return x < 1 ? (7 * x ** 3 - 12 * x * x + 16 / 3) / 6 : x < 2 ? (-7 / 3 * x ** 3 + 12 * x * x - 20 * x + 32 / 3) / 6 : 0; };
    return Array.from({ length: s }, (_, i) => { const p = (i + 0.5) / s - 0.5, b = Math.floor(p), f = p - b; return { b, f, p: [-1, 0, 1, 2].map(j => k(f - j)) }; });
  }
  /** Mínimo (o máximo) en un cuadro de lado 2·RADIO + 1, primero por filas y luego por columnas. */
  function extremo(src, W, H, mayor) {
    const a = new Uint8Array(W * H), b = new Uint8Array(W * H);
    const pasada = (de, a2, n, m, paso, salto) => {
      for (let l = 0; l < m; l++) for (let i = 0; i < n; i++) {
        const o = l * salto; let v = de[o + i * paso];
        for (let j = Math.max(0, i - RADIO), f = Math.min(n - 1, i + RADIO); j <= f; j++) { const q = de[o + j * paso]; if (mayor ? q > v : q < v) v = q; }
        a2[o + i * paso] = v;
      }
    };
    pasada(src, a, W, H, 1, W); pasada(a, b, H, W, W, 1);
    return b;
  }
  /** Las capturas de Windows traen las letras negras con un filo naranja y azul (ClearType), que ampliado se nota: esos puntos se
   *  pasan a gris. Solo los que forman un filo de 3 puntos o menos entre negro y blanco (o grises); los colores de verdad no se
   *  tocan. Cambia rgba; devuelve cuántos. */
  function quitarFilos(rgba, W, H) {
    const orig = rgba.slice(), color = k => Math.max(orig[k], orig[k + 1], orig[k + 2]) - Math.min(orig[k], orig[k + 1], orig[k + 2]) > 12;
    const luz = k => (orig[k] * 299 + orig[k + 1] * 587 + orig[k + 2] * 114) / 1000;
    let n = 0;
    for (let y = 0; y < H; y++) for (let x = 0, f = y * W * 4; x < W;) {
      if (!color(f + x * 4)) { x++; continue; }
      let z = x; while (z < W && color(f + z * 4)) z++;
      if (z - x <= 3 && x > 0 && z < W && Math.abs(luz(f + (x - 1) * 4) - luz(f + z * 4)) > 60) {
        for (let i = x; i < z; i++) { const k = f + i * 4; rgba[k] = rgba[k + 1] = rgba[k + 2] = Math.round(luz(k)); n++; }
      }
      x = z;
    }
    return n;
  }
  /** Cuánto de «texto o dibujo» (1) o de foto (0) hay alrededor de cada punto: en un texto, entre las letras todo es liso.
   *  Devuelve {peso, bordes: parte de los puntos que son bordes marcados de texto o dibujo}. */
  function zonas(luz, W, H) {
    const lo = extremo(luz, W, H, false), hi = extremo(luz, W, H, true), an = W + 1, suma = new Uint32Array(an * (H + 1)), R = 16;
    for (let y = 0; y < H; y++) for (let x = 0, f = 0; x < W; x++) {
      const i = y * W + x, g = Math.max(x ? Math.abs(luz[i] - luz[i - 1]) : 0, y ? Math.abs(luz[i] - luz[i - W]) : 0);
      f += g <= 6 ? 1 : 0; suma[(y + 1) * an + x + 1] = suma[y * an + x + 1] + f;
    }
    const peso = new Float32Array(W * H); let n = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - R), x1 = Math.min(W, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(H, y + R + 1), i = y * W + x;
      const liso = (suma[y1 * an + x1] - suma[y0 * an + x1] - suma[y1 * an + x0] + suma[y0 * an + x0]) / ((x1 - x0) * (y1 - y0));
      peso[i] = tope((liso - 0.2) / 0.2, 1);
      if (peso[i] > 0.5 && hi[i] - lo[i] > 64) n++;
    }
    return { peso, bordes: n / (W * H) };
  }
  /** Un canal ampliado s veces. src: W × H; devuelve Uint8Array de W·s × H·s. */
  function ampliarCanal(src, W, H, s, peso) {
    const w = W * s, h = H * s, ph = fases(s), lo = extremo(src, W, H, false), hi = extremo(src, W, H, true);
    const izq = new Int32Array(w), der = new Int32Array(w), fx = new Float32Array(w);
    for (let X = 0; X < w; X++) { const q = ph[X % s], x = (X / s | 0) + q.b; izq[X] = tope(x, W - 1); der[X] = tope(x + 1, W - 1); fx[X] = q.f; }
    const filas = new Float32Array(w * H);
    for (let y = 0; y < H; y++) for (let X = 0, o = y * W; X < w; X++) {
      const q = ph[X % s], x = (X / s | 0) + q.b, p = q.p;
      filas[y * w + X] = p[0] * src[o + tope(x - 1, W - 1)] + p[1] * src[o + izq[X]] + p[2] * src[o + der[X]] + p[3] * src[o + tope(x + 2, W - 1)];
    }
    const v = new Float32Array(w * h);
    for (let Y = 0; Y < h; Y++) {
      const q = ph[Y % s], y = (Y / s | 0) + q.b, p = q.p, f = q.f;
      const y0 = tope(y, H - 1) * W, y1 = tope(y + 1, H - 1) * W, r0 = tope(y - 1, H - 1) * w, r1 = y0 * s, r2 = y1 * s, r3 = tope(y + 2, H - 1) * w;
      for (let X = 0; X < w; X++) {
        let z = p[0] * filas[r0 + X] + p[1] * filas[r1 + X] + p[2] * filas[r2 + X] + p[3] * filas[r3 + X];
        const a0 = y0 + izq[X], b0 = y0 + der[X], a1 = y1 + izq[X], b1 = y1 + der[X], g = fx[X];
        const a = (lo[a0] * (1 - g) + lo[b0] * g) * (1 - f) + (lo[a1] * (1 - g) + lo[b1] * g) * f;
        const dif = (hi[a0] * (1 - g) + hi[b0] * g) * (1 - f) + (hi[a1] * (1 - g) + hi[b1] * g) * f - a;
        if (dif > 16) {
          let u = tope(((z - a) / dif - 0.5) * GANANCIA + 0.5, 1); u = u * u * (3 - 2 * u);
          z += (a + dif * u - z) * tope((dif - 16) / 32, 1) * peso[a0];
        }
        v[Y * w + X] = tope(z, 255);
      }
    }
    // el seguro: reducido otra vez tiene que dar el original
    const e = new Float32Array(W * H), s2 = s * s;
    for (let n = 0; n < VUELTAS; n++) {
      e.fill(0);
      for (let Y = 0; Y < h; Y++) for (let x = 0, k = Y * w, o = (Y / s | 0) * W; x < W; x++) { let z = 0; for (let i = 0; i < s; i++) z += v[k++]; e[o + x] += z; }
      for (let i = 0; i < e.length; i++) e[i] = src[i] - e[i] / s2;
      for (let Y = 0; Y < h; Y++) {
        const q = ph[Y % s], y = (Y / s | 0) + q.b, f = q.f, y0 = tope(y, H - 1) * W, y1 = tope(y + 1, H - 1) * W;
        for (let X = 0, k = Y * w; X < w; X++, k++) {
          const g = fx[X], c = (e[y0 + izq[X]] * (1 - g) + e[y0 + der[X]] * g) * (1 - f) + (e[y1 + izq[X]] * (1 - g) + e[y1 + der[X]] * g) * f;
          if (c) v[k] = tope(v[k] + c, 255);
        }
      }
    }
    const sal = new Uint8Array(w * h);
    for (let i = 0; i < sal.length; i++) sal[i] = v[i] + 0.5;
    return sal;
  }
  /** Amplía una imagen. rgba: 4 bytes por punto (la transparencia no se mira). Devuelve {w, h, n (1 gris, 3 color), canales} o
   *  null si no tiene letras ni dibujos nítidos que mejorar. */
  function ampliar(rgba, W, H, s) {
    const N = W * H, c = [new Uint8Array(N), new Uint8Array(N), new Uint8Array(N)], luz = new Uint8Array(N);
    let gris = true;
    for (let i = 0, k = 0; i < N; i++, k += 4) {
      const r = rgba[k], g = rgba[k + 1], b = rgba[k + 2];
      c[0][i] = r; c[1][i] = g; c[2][i] = b; luz[i] = (r * 299 + g * 587 + b * 114) / 1000;
      if (r !== g || g !== b) gris = false;
    }
    const z = zonas(luz, W, H);
    if (z.bordes < 0.003) return null;
    return { w: W * s, h: H * s, n: gris ? 1 : 3, canales: (gris ? [c[0]] : c).map(x => ampliarCanal(x, W, H, s, z.peso)) };
  }

  // ---------------------------------------------------------------- guardar con pocos colores (puro)
  /** Paleta para la imagen ampliada: los colores lisos del original, exactos, y unos pocos pasos intermedios para los bordes (con
   *  una docena se ven igual de suaves y ocupa menos de la mitad).
   *  Devuelve {colores: [[r, g, b]], idx: Uint8Array} o null si la imagen tiene demasiados colores (una foto). */
  function paleta(rgba, W, H, im) {
    const N = W * H, cuenta = new Map(), lisos = new Map(), ant = new Int32Array(W).fill(-1), baja = new Uint16Array(W), mas = (m, q) => m.set(q, (m.get(q) || 0) + 1);
    for (let y = 0, k = 0; y < H; y++) for (let x = 0, iz = -1, es = -1, va = 0; x < W; x++, k += 4) {
      const q = rgba[k] << 16 | rgba[k + 1] << 8 | rgba[k + 2];
      va = q === iz ? va + 1 : 0; baja[x] = q === ant[x] ? Math.min(baja[x] + 1, 999) : 0;
      // liso: un cuadro de 2 × 2 del mismo color, o una raya larga (más que una letra) aunque tenga un solo punto de grueso
      mas(cuenta, q); if ((va && baja[x] && q === es) || va > 24 || baja[x] > 24) mas(lisos, q);
      es = ant[x]; ant[x] = iz = q;
    }
    if (cuenta.size > 4000) return null;   // foto o JPG: con paleta saldrían motas
    let cubre = 0; cuenta.forEach(n => { if (n >= Math.max(2, N * 0.0005)) cubre += n; });
    if (cubre < N * 0.7) return null;
    const fr = [...lisos].filter(([, n]) => n >= Math.max(2, N * 0.0005)).sort((a, b) => b[1] - a[1]).slice(0, 160);
    if (!fr.length) return null;
    const col = fr.map(([q]) => [q >> 16, q >> 8 & 255, q & 255]), total = im.w * im.h, [R, G, B] = im.n === 1 ? [im.canales[0], im.canales[0], im.canales[0]] : im.canales;
    const caja = i => (R[i] >> 2) << 12 | (G[i] >> 2) << 6 | B[i] >> 2, hist = new Uint32Array(1 << 18), de = new Int16Array(1 << 18).fill(-1);
    for (let i = 0; i < total; i++) hist[caja(i)]++;
    const cajas = []; for (let q = 0; q < hist.length; q++) if (hist[q]) cajas.push(q);
    cajas.sort((a, b) => hist[b] - hist[a]);
    const paso = cuenta.size > 300 ? 200 : 900;   // con degradados, pasos más finos: si no, salen a franjas
    let peor = 0;
    for (const q of cajas) {
      const p = [(q >> 12) * 4 + 2, (q >> 6 & 63) * 4 + 2, (q & 63) * 4 + 2]; let m = 1e9, k = 0;
      for (let j = 0; j < col.length; j++) { const a = col[j][0] - p[0], b = col[j][1] - p[1], c = col[j][2] - p[2], d = a * a + b * b + c * c; if (d < m) { m = d; k = j; } }
      if (m > paso && col.length < 256) { k = col.length; col.push(p); } else if (m > 1500) peor += hist[q];
      de[q] = k;
    }
    if (peor > total * 0.002) return null;
    // dentro de una caja puede haber dos colores del original (blanco y casi blanco): el que coincide justo va a su sitio
    const justo = new Map(); fr.forEach(([q], k) => { const b = (q >> 18) << 12 | (q >> 10 & 63) << 6 | (q & 255) >> 2; if (!justo.has(b)) justo.set(b, []); justo.get(b).push([q, k]); });
    const doble = new Uint8Array(1 << 18); justo.forEach((l, b) => { if (l.length > 1) doble[b] = 1; });
    const idx = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      const b = caja(i); let k = de[b];
      if (doble[b]) { const q = R[i] << 16 | G[i] << 8 | B[i]; for (const [c, j] of justo.get(b)) if (c === q) { k = j; break; } }
      idx[i] = k;
    }
    return { colores: col, idx };
  }
  /** Índices de 8 bits → 4 bits por punto (cada fila empieza en byte nuevo). */
  function a4bits(idx, w, h) {
    const f = (w + 1) >> 1, s = new Uint8Array(f * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) s[y * f + (x >> 1)] |= idx[y * w + x] << (x & 1 ? 0 : 4);
    return s;
  }

  // ---------------------------------------------------------------- buscar las imágenes y a qué tamaño se ven
  /** Map ref → {st, W, H, an, al (lo más grande que se ve, en puntos)} de las imágenes de las páginas «idx», también dentro de formularios. */
  function buscar(L, pdf, idx) {
    const C = window.ContenidoPdf, U = utilesLib(L), N = U.N, ctx = pdf.context, sal = new Map(), leidos = new Map();
    const bytes = st => (st instanceof L.PDFRawStream ? L.decodePDFRawStream(st).decode() : st.getUnencodedContents());
    const nombreTk = v => v.replace(/#([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
    const dic = (d, k) => { const v = d && d.lookup(N(k)); return v instanceof L.PDFDict ? v : null; };
    const recorrer = (ops, res, ctm, prof) => {
      const xo = dic(res, "XObject"), pila = []; if (!xo) return;
      for (const op of ops) {
        if (op.op === "q") pila.push(ctm);
        else if (op.op === "Q") { if (pila.length) ctm = pila.pop(); }
        else if (op.op === "cm") { const m = op.args.map(a => a.v); if (m.length === 6 && m.every(Number.isFinite)) ctm = C.mul(m, ctm); }
        else if (op.op === "Do" && op.args[0]) {
          const ref = xo.get(N(nombreTk(String(op.args[0].v)))), st = ref instanceof L.PDFRef ? ctx.lookup(ref) : null;
          if (!(st instanceof L.PDFRawStream)) continue;
          const sub = U.nombre(st.dict, "Subtype");
          if (sub === "Image") {
            const W = U.num(st.dict, "Width"), H = U.num(st.dict, "Height"), an = Math.hypot(ctm[0], ctm[1]), al = Math.hypot(ctm[2], ctm[3]);
            if (!W || !H || !(an > 0) || !(al > 0)) continue;
            const y = sal.get(ref);
            if (!y) sal.set(ref, { st, W, H, an, al }); else { y.an = Math.max(y.an, an); y.al = Math.max(y.al, al); }
          } else if (sub === "Form" && prof < 6) {
            if (!leidos.has(ref)) { try { leidos.set(ref, C.operaciones(bytes(st))); } catch (e) { leidos.set(ref, []); } }
            const mt = st.dict.lookup(N("Matrix")), m = mt instanceof L.PDFArray ? mt.asArray().map(x => { const q = ctx.lookup(x); return q instanceof L.PDFNumber ? q.asNumber() : NaN; }) : null;
            recorrer(leidos.get(ref), dic(st.dict, "Resources") || res, m && m.length === 6 && m.every(Number.isFinite) ? C.mul(m, ctm) : ctm, prof + 1);
          }
        }
      }
    };
    const paginas = pdf.getPages();
    for (const i of idx) {
      try {
        const c = paginas[i].node.lookup(N("Contents")); if (!c) continue;
        const partes = (c instanceof L.PDFArray ? c.asArray().map(r => ctx.lookup(r)) : [c]).map(bytes);
        const buf = new Uint8Array(partes.reduce((a, b) => a + b.length + 1, 0)); let p = 0;
        partes.forEach(b => { buf.set(b, p); p += b.length; buf[p++] = 10; });
        recorrer(C.operaciones(buf), paginas[i].node.Resources(), [1, 0, 0, 1, 0, 0], 0);
      } catch (e) { /* página que no se sabe leer: sus imágenes se quedan como están */ }
    }
    return sal;
  }
  /** ¿Tiene más de 4000 colores distintos (foto, mapa, JPG)? Esas no ganan nada pasando de 2 veces más puntos y pesan muchísimo ampliadas. */
  function esFoto(rgba, W, H) {
    const vistos = new Set();
    for (let i = 0, k = 0, N = W * H; i < N; i++, k += 4) { vistos.add(rgba[k] << 16 | rgba[k + 1] << 8 | rgba[k + 2]); if (vistos.size > 4000) return true; }
    return false;
  }
  /** Las que se pueden cambiar: [{ref, st, W, H, s}], con la transparencia (SMask) como una imagen más. */
  function elegir(L, pdf, idx) {
    const U = utilesLib(L), N = U.N, todas = buscar(L, pdf, idx), sal = new Map();
    const vale = d => { const v = d.lookup(N("ImageMask")); return !(v instanceof L.PDFBool && v.asBoolean()) && !((U.num(d, "SMaskInData") || 0) !== 0) && !(d.lookup(N("Mask")) instanceof L.PDFArray); };
    todas.forEach((im, ref) => {
      if (!vale(im.st.dict)) return;
      const rs = im.st.dict.get(N("SMask")), sm = rs instanceof L.PDFRef ? pdf.context.lookup(rs) : null;
      if (sm && sm.dict && sm.dict.has(N("Matte"))) return;   // el color va mezclado con la transparencia: tienen que medir lo mismo
      const ppp = (W, H) => Math.min(W / im.an, H / im.al) * 72, s = plan(im.W, im.H, ppp(im.W, im.H)); if (s) sal.set(ref, { ref, st: im.st, W: im.W, H: im.H, s });
      if (sm instanceof L.PDFRawStream) {
        const W = U.num(sm.dict, "Width"), H = U.num(sm.dict, "Height"), z = W && H ? plan(W, H, ppp(W, H)) : 0, y = sal.get(rs);
        if (z && (!y || y.s < z)) sal.set(rs, { ref: rs, st: sm, W, H, s: z, mascara: true });
      }
    });
    return [...sal.values()];
  }

  // ---------------------------------------------------------------- cambiar las imágenes del documento
  const respirar = () => new Promise(r => setTimeout(r, 0));
  /** Cambia las imágenes de las páginas «idx» del PDFDocument. avance(k, n) avisa de por dónde va. Devuelve cuántas ha mejorado.
   *  empezar(n, mp), si se da, recibe cuántas son y los millones de puntos que salen; si devuelve false no se hace nada (null). */
  async function mejorar(L, pdf, idx, avance, empezar) {
    const van = elegir(L, pdf, idx), N = utilesLib(L).N, ctx = pdf.context;
    if (!van.length) return 0;
    if (empezar && !await empezar(van.length, van.reduce((a, im) => a + im.W * im.H * im.s * im.s, 0) / 1e6)) return null;
    // pdf.js lee los puntos (sabe de todos los formatos): copia con una página por imagen, a su tamaño y sin su transparencia
    const copia = await L.PDFDocument.create();
    const cp = L.PDFObjectCopier.for(ctx, copia.context);
    for (const im of van) {
      const d = im.st.dict.clone(ctx); ["SMask", "Mask", "Metadata", "OC", "StructParent", "Alternates"].forEach(k => d.delete(N(k)));
      const ref = copia.context.register(L.PDFRawStream.of(cp.copy(d), im.st.contents)), pg = copia.addPage([im.W, im.H]);
      pg.node.setXObject(N("Im0"), ref);
      pg.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(im.W, 0, 0, im.H, 0, 0), L.drawObject("Im0"), L.popGraphicsState());
    }
    const doc = await abrirBytesPdfjs(await copia.save({ useObjectStreams: false }));
    let hechas = 0, fallos = 0;
    try {
      for (let k = 0; k < van.length; k++) {
        avance(k + 1, van.length); await respirar();
        try { if (await cambiar(L, N, ctx, doc, k, van[k])) hechas++; } catch (e) { fallos++; }
      }
    } finally { doc.destroy(); }
    if (!hechas && fallos) throw new Error("imágenes");
    return hechas;
  }
  async function cambiar(L, N, ctx, doc, k, im) {
    const p = await doc.getPage(k + 1), v = p.getViewport({ scale: 1 }), cv = document.createElement("canvas");
    cv.width = im.W; cv.height = im.H;
    const cx = cv.getContext("2d", { alpha: false, willReadFrequently: true });
    await p.render({ canvasContext: cx, viewport: v, background: "#fff" }).promise;
    p.cleanup();
    const px = cx.getImageData(0, 0, im.W, im.H).data; soltar(cv);
    if (!im.mascara) quitarFilos(px, im.W, im.H);
    // letras sobre fondo liso (pocos colores) se amplían lo que diga el plan; lo que parece foto, como mucho al doble: a 3-4 veces pesa
    // 7-10 veces más y no se ve más nítido
    const r = ampliar(px, im.W, im.H, !im.mascara && im.s > FOTO_MAX && esFoto(px, im.W, im.H) ? FOTO_MAX : im.s);
    if (!r) return false;
    await respirar();
    let bytes, filtro = "FlateDecode", bits = 8, color;
    const pal = im.mascara ? null : paleta(px, im.W, im.H, r);
    if (pal) {
      if (pal.colores.length <= 16) bits = 4;
      bytes = await deflarCv(bits === 4 ? a4bits(pal.idx, r.w, r.h) : pal.idx);
      color = ctx.obj([N("Indexed"), N("DeviceRGB"), L.PDFNumber.of(pal.colores.length - 1), L.PDFHexString.of(pal.colores.flat().map(x => x.toString(16).padStart(2, "0")).join(""))]);
    } else if (im.mascara) {   // la transparencia siempre es gris y sin pérdida
      bytes = await deflarCv(r.canales[0]); color = N("DeviceGray");
    } else {   // muchos colores (letras sobre una foto, o un JPG): JPG
      const c2 = document.createElement("canvas"); c2.width = r.w; c2.height = r.h;
      const id = new ImageData(r.w, r.h), a = id.data, [R, G, B] = r.n === 1 ? [r.canales[0], r.canales[0], r.canales[0]] : r.canales;
      for (let i = 0, j = 0; i < R.length; i++, j += 4) { a[j] = R[i]; a[j + 1] = G[i]; a[j + 2] = B[i]; a[j + 3] = 255; }
      c2.getContext("2d", { alpha: false }).putImageData(id, 0, 0);
      const blob = await aBlob(c2, "image/jpeg", CALIDAD_JPG); soltar(c2);
      if (!blob) return false;
      bytes = await aBytesBlob(blob); filtro = "DCTDecode"; color = N("DeviceRGB");
    }
    const d = im.st.dict;
    ["DecodeParms", "Decode", "Intent"].forEach(q => d.delete(N(q)));
    d.set(N("Width"), L.PDFNumber.of(r.w)); d.set(N("Height"), L.PDFNumber.of(r.h)); d.set(N("BitsPerComponent"), L.PDFNumber.of(bits));
    d.set(N("ColorSpace"), color); d.set(N("Filter"), N(filtro)); d.set(N("Length"), L.PDFNumber.of(bytes.length));
    ctx.assign(im.ref, L.PDFRawStream.of(d, bytes));
    return true;
  }

  // ---------------------------------------------------------------- pantalla (vista «mejorarimg» de Convertir)
  function formulario(c) {
    botonVolverCv(c);
    c.insertAdjacentHTML("beforeend", `<h3 class="cv-sub">${eh(t("miTitulo"))}</h3><p class="nota">${eh(t("miAyuda"))}</p>` + campoPaginas("mi") +
      `<div class="org-fila"><button id="mi-ir" class="primario">${eh(t("miBoton"))}</button></div>`);
    enlazarPaginas("mi");
    $("mi-ir").onclick = ejecutar;
  }
  async function ejecutar() {
    if (ocupadoCv || ocupadoOrg || !Visor.abierto() || !esPdf) return;
    const idx = leerPaginas("mi"); if (!idx) return;
    if (!idx.length) { aviso(t("hdNingunaPag")); return; }
    const antes = bytesDoc;
    if (window.FirmaDigital && FirmaDigital.tieneByteRange(antes)) {   // cambiarlo rompe sus firmas digitales: se pregunta antes
      const r = await dialogo({ titulo: t("miTitulo"), texto: t("lpFirmas"), botones: [{ texto: t("cancelar"), valor: null }, { texto: t("miBoton"), valor: "ok", clase: "peligro" }] });
      if (r.boton !== "ok" || antes !== bytesDoc || ocupadoCv || ocupadoOrg) return;
    }
    contarUso("mejorarimg");
    ocupadoCv = true; ocupado(true);
    try {
      const L = await cargarPdfLib(), pdf = await L.PDFDocument.load(antes.slice(), { updateMetadata: false });
      let mp = 0, t0 = 0;
      const n = await mejorar(L, pdf, idx, (k, m) => progreso(t("cvImgX", k, m)), async (cuantas, puntos) => {
        if (!await avisarTarda("letras", puntos, t("miTitulo"), "tdImagenes", cuantas)) return false;
        Plataforma.pantallaEncendida(true);   // si el móvil se apaga a medias, el trabajo se para
        mp = puntos; t0 = performance.now();
        return true;
      });
      if (n === null) return;
      if (mp >= 10) anotarTarda("letras", mp, (performance.now() - t0) / 1000);
      if (!n) { aviso(t("miNada")); return; }
      const salida = await pdf.save({ useObjectStreams: true });
      await aplicarSalida(salida, t(n === 1 ? "miHecho1" : "miHecho", n, formatoTam(antes.length), formatoTam(salida.length)));
    } catch (e) { aviso(t("cvError")); }
    finally { Plataforma.pantallaEncendida(!!AJ.pantalla); ocupadoCv = false; ocupado(false); }
  }
  return { plan, quitarFilos, ampliar, paleta, esFoto, a4bits, elegir, mejorar, formulario };
})();
if (typeof module !== "undefined") module.exports = MejorarImg;
