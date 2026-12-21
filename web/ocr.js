// Nata PDF: «Reconocer texto (OCR)». Convierte un PDF escaneado (o con páginas que son imágenes) en un PDF con texto que se puede
// buscar, seleccionar y copiar: el mismo documento, con las mismas imágenes, más una capa de texto invisible (modo de dibujo 3)
// colocada encima de cada palabra, como hacen ocrmypdf o Stirling PDF. Todo sin internet: el reconocimiento lo hace Tesseract.js
// (vendor/tesseract/, Apache-2.0) con los modelos de español (spa: tessdata_best en enteros; spr: tessdata_fast) e inglés (tessdata_fast) copiados en local.
// Va en la bandeja «Convertir» (vista «ocr»). Se guarda como un PDF nuevo («_ocr.pdf»), igual que «Pasar a PDF/A».
// Cómo funciona: cada página se pinta con pdf.js (≈300 ppp, con tope para no agotar la memoria del móvil), Tesseract devuelve las
// palabras con su recuadro en píxeles, y aquí se pasan a puntos del PDF (con el giro de la página y su CropBox, que pdf.js da en
// page.view y page.rotate) y se escriben con pdf-lib con Helvetica (WinAnsi: vale para español e inglés).
// Se carga después de convertir.js y paginas.js y antes de app.js. Las funciones puras (geometría, capa de texto) no tocan la
// pantalla ni el DOM y se prueban en node.
"use strict";

const Ocr = (() => {
  const RUTA = "vendor/tesseract/";
  const PPP = 300;             // resolución a la que se pinta cada página
  const LADO_MAX = 4200;       // tope del lado mayor del lienzo en píxeles (A4 a 300 ppp son 3508): más agotaría la memoria del móvil
  const CONF_MIN = 25;         // palabras con menos confianza (%) se descartan: casi siempre son manchas
  const MIN_LETRAS_CON_TEXTO = 10;   // una página con tantas letras o más ya «tiene texto»
  const ASC_DESC = 0.925;      // en Helvetica, ascendente (0,718) + descendente (0,207): altura de una línea con altas y bajas
  const HUECO_MIN = 0.2;       // hueco mínimo entre palabras (veces el tamaño de letra): pdf.js y poppler separan a partir de 0,1
  const CONF_HUECO = 80;       // en la segunda lectura (zonas con tinta que la primera no leyó) solo valen las palabras con esta confianza o más
  const CELDA = 48, TINTA_CELDA = 12, GRIS_TINTA = 150, HUECOS_MAX = 30;   // cuadrícula de búsqueda de tinta sin leer: lado, puntos de tinta que hacen falta, gris que cuenta como tinta, tope de zonas
  const ESCALAS = [1.25, 1.5, 1.75], ACUERDO = 3, CIFRAS_MAX = 400;   // repaso de las cifras: tamaños a los que se relee cada una, cuántas tienen que coincidir y tope por página
  const IDIOMAS = ["spa", "eng", "spa+eng"];
  const CLAVE = "nata.ocr";
  // ejes de la página sin girar, en el sentido en que se ve la página: «ex» hacia la derecha de la pantalla, «up» hacia arriba
  const EJES = { 0: { ex: [1, 0], up: [0, 1] }, 90: { ex: [0, 1], up: [-1, 0] }, 180: { ex: [-1, 0], up: [0, -1] }, 270: { ex: [0, -1], up: [1, 0] } };

  // ---------------------------------------------------------------- geometría y capa de texto (puro)
  const normalizaGiro = r => ((Math.round((+r || 0) / 90) * 90) % 360 + 360) % 360;

  /** Geometría de una página de pdf.js: view = [x0, y0, x1, y1] (CropBox recortada a MediaBox) y rotate = giro en grados. */
  function geometria(view, rotate) {
    const [x0, y0, x1, y1] = view, rot = normalizaGiro(rotate);
    const an = Math.abs(x1 - x0), al = Math.abs(y1 - y0);
    return { x0: Math.min(x0, x1), y0: Math.min(y0, y1), W: an, H: al, rot, vw: rot % 180 ? al : an, vh: rot % 180 ? an : al };   // vw × vh: tamaño de la página tal como se ve
  }
  /** Punto (vx, vy) de la página tal como se ve (en puntos, origen arriba a la izquierda, y hacia abajo) → punto del PDF. */
  function aPdf(g, vx, vy) {
    switch (g.rot) {
      case 90: return [g.x0 + vy, g.y0 + vx];
      case 180: return [g.x0 + g.W - vx, g.y0 + vy];
      case 270: return [g.x0 + g.W - vy, g.y0 + g.H - vx];
      default: return [g.x0 + vx, g.y0 + g.H - vy];
    }
  }
  /** Letras que Helvetica (WinAnsi) sabe escribir: se cambian las ligaduras y se quitan las demás sin fallar. */
  function textoEscribible(set, s) {
    s = String(s).replace(/ﬁ/g, "fi").replace(/ﬂ/g, "fl").replace(/ﬀ/g, "ff").replace(/[   ]/g, " ")
      .replace(/[‐‑−]/g, "-");
    let r = "";
    for (const ch of s) if (set.has(ch.codePointAt(0)) && ch.codePointAt(0) >= 32) r += ch;
    return r.trim();
  }
  /** El número romano II leído con eles («Il Plan», «ll Plan»): en español e inglés no hay ninguna palabra suelta así. */
  const romanos = s => String(s).replace(/(?<![\p{L}\p{N}'’])(?:Il|lI|ll)(?![\p{L}\p{N}'’])/gu, "II");
  /** Altura del texto de una línea (en píxeles) y su línea base en el punto x (en píxeles). */
  function medidasLinea(ln) {
    const bb = ln.bbox, rh = ln.rowAttributes && ln.rowAttributes.rowHeight;
    const alto = Math.max(1, (rh > 0 && rh < (bb.y1 - bb.y0) * 1.6 ? rh : bb.y1 - bb.y0));
    const b = ln.baseline;
    let base = null;
    if (b && isFinite(b.x0) && isFinite(b.x1) && b.x1 > b.x0 && isFinite(b.y0) && isFinite(b.y1) && b.has_baseline !== false) {
      const pend = (b.y1 - b.y0) / (b.x1 - b.x0);
      if (Math.abs(pend) < 0.2) base = x => b.y0 + pend * (x - b.x0);   // hasta ≈11° de inclinación; más es ruido
    }
    if (!base) { const desc = (ln.rowAttributes && ln.rowAttributes.descenders) || alto * 0.2; const y = bb.y1 - Math.min(desc, alto * 0.3); base = () => y; }
    return { alto, base };
  }

  /**
   * Escribe en la página «pagina» de pdf-lib las palabras reconocidas como texto invisible. bloques: data.blocks de Tesseract;
   * px × py: tamaño en píxeles de la imagen reconocida; g: geometría de la página (geometria()); fuente: fuente de pdf-lib (Helvetica).
   * Devuelve cuántas palabras ha escrito.
   */
  function capaDeTexto(L, pagina, fuente, set, g, px, py, bloques) {
    const ex = EJES[g.rot].ex, up = EJES[g.rot].up;
    const ex1 = px / g.vw, ey1 = py / g.vh;   // píxeles por punto en cada eje
    const clave = (pagina.setFont(fuente), pagina.fontKey);
    const ops = [L.pushGraphicsState(), L.beginText(), L.setTextRenderingMode(L.TextRenderingMode.Invisible)];
    let n = 0;
    for (const bl of bloques || []) for (const pa of bl.paragraphs || []) for (const ln of pa.lines || []) {
      const { alto, base } = medidasLinea(ln);
      const tam = Math.max(1, alto / ey1 / ASC_DESC);   // tamaño de letra en puntos
      /** Escribe txt ocupando de x0 a x1 (píxeles) sobre la línea base. Devuelve si lo ha escrito. */
      const poner = (txt, x0, x1, tzMin) => {
        const natural = fuente.widthOfTextAtSize(txt, tam);
        const ancho = (x1 - x0) / ex1;
        if (!(natural > 0) || !(ancho > 0)) return false;
        const tz = Math.min(500, Math.max(tzMin, 100 * ancho / natural));
        // dirección del texto según la inclinación de la línea base (en píxeles y hacia abajo → en la pantalla y hacia arriba)
        const yb0 = base(x0), yb1 = base(x1);
        let fi = Math.atan2(-(yb1 - yb0) / ey1, (x1 - x0) / ex1);
        if (Math.abs(fi) < 0.01) fi = 0;   // medio grado no se nota, y pdf.js parte en trozos y pega renglones si el texto no va recto
        const co = Math.cos(fi), si = Math.sin(fi);
        const a = co * ex[0] + si * up[0], b = co * ex[1] + si * up[1];
        const c = -si * ex[0] + co * up[0], d = -si * ex[1] + co * up[1];
        const [X, Y] = aPdf(g, x0 / ex1, yb0 / ey1);
        ops.push(L.setFontAndSize(clave, tam), L.PDFOperator.of("Tz", [L.PDFNumber.of(+tz.toFixed(2))]),
          L.setTextMatrix(+a.toFixed(5), +b.toFixed(5), +c.toFixed(5), +d.toFixed(5), +X.toFixed(2), +Y.toFixed(2)), L.showText(fuente.encodeText(txt)));
        return true;
      };
      // Entre palabra y palabra va un espacio de verdad: sin él cada programa adivina por la distancia si son dos, y las que
      // Tesseract da muy juntas salían pegadas («factoresque») al copiar o buscar. Y como pdf.js (el visor de la app) no hace caso
      // de los espacios sueltos y solo mira el hueco, se deja siempre un hueco mínimo: la palabra acaba un pelín antes si hace falta
      const hueco = HUECO_MIN * tam * ex1;   // píxeles
      const van = (ln.words || []).filter(w => w.confidence >= CONF_MIN && w.bbox.x1 > w.bbox.x0)
        .map(w => ({ txt: textoEscribible(set, romanos(w.text)), x0: w.bbox.x0, x1: w.bbox.x1 })).filter(w => w.txt);
      van.forEach((w, k) => {
        const sig = van[k + 1];
        // a veces Tesseract da un recuadro que abarca también las palabras siguientes: nunca más allá de donde empieza la próxima
        const fin = sig && sig.x0 > w.x0 ? Math.min(w.x1, Math.max(sig.x0 - hueco, (w.x0 + sig.x0) / 2)) : w.x1;
        if (poner(w.txt, w.x0, fin, 8)) n++;
        if (sig) poner(" ", fin, Math.max(sig.x0, fin + 1), 1);
      });
    }
    ops.push(L.endText(), L.popGraphicsState());
    if (n) pagina.pushOperators(...ops);
    return n;
  }

  // ---------------------------------------------------------------- limpiar la imagen que ve el OCR (puro)
  /**
   * Tesseract lee las barras de las gráficas como letras («MINI INS IS…») y se salta muchas celdas oscuras con letra clara. Aquí las
   * zonas macizas oscuras se pasan a negativo: las barras quedan en blanco y la letra clara, en negro. Solo es para reconocer: la
   * página no se toca. g: grises (an × al) a ≈300 ppp. Devuelve otra matriz, o null si no hay nada que cambiar.
   */
  function limpiar(g, an, al) {
    const N = an * al, R = 4, LADO = 2 * R + 1, OSC = 140, LARGO = 130, ALTO_HUECO = 120, F = R + 2, BARRA = 34, BLANCO = 256;
    const W1 = an + 1, I = new Uint32Array(W1 * (al + 1));
    for (let y = 0; y < al; y++) for (let x = 0, f = 0; x < an; x++) { if (g[y * an + x] < OSC) f++; I[(y + 1) * W1 + x + 1] = I[y * W1 + x + 1] + f; }
    // 1) corazón de las zonas macizas: puntos con todo el cuadro de alrededor oscuro (un trazo de letra normal no llega)
    const est = new Uint8Array(N); let hay = false;
    for (let y = R; y < al - R; y++) for (let x = R; x < an - R; x++) {
      const a = (y - R) * W1 + x - R, b = (y + R + 1) * W1 + x - R;
      if (I[b + LADO] - I[b] - I[a + LADO] + I[a] === LADO * LADO) { est[y * an + x] = 1; hay = true; }
    }
    if (!hay) return null;
    const pila = new Int32Array(N), base = new Int16Array(N).fill(-1);
    /** Recorre la mancha de puntos con est === de que sale de s (los deja en «a»). Quedan en pila[0..n). */
    const mancha = (s, de, a) => {
      let n = 1, x0 = an, x1 = 0, y0 = al, y1 = 0; pila[0] = s; est[s] = a;
      for (let k = 0; k < n; k++) {
        const p = pila[k], x = p % an, y = (p - x) / an;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && est[p - 1] === de) { est[p - 1] = a; pila[n++] = p - 1; }
        if (x < an - 1 && est[p + 1] === de) { est[p + 1] = a; pila[n++] = p + 1; }
        if (y > 0 && est[p - an] === de) { est[p - an] = a; pila[n++] = p - an; }
        if (y < al - 1 && est[p + an] === de) { est[p + an] = a; pila[n++] = p + an; }
      }
      return { n, x0, x1, y0, y1 };
    };
    let alguna = false;
    for (let s = 0; s < N; s++) if (est[s] === 1) {
      const m = mancha(s, 1, 2);
      const ancho = m.x1 - m.x0 + LADO, alto = m.y1 - m.y0 + LADO;
      if (Math.max(ancho, alto) < LARGO && !(ancho >= 50 && ancho > alto * 2)) continue;   // trazo de un título grande (las barras cortas de gráfica sí)
      let suma = 0; for (let k = 0; k < m.n; k++) suma += g[pila[k]];
      const b = alto < BARRA ? BLANCO : Math.round(suma / m.n);   // en una barra tan baja no cabe letra: se borra entera
      for (let k = 0; k < m.n; k++) base[pila[k]] = b;
      alguna = true;
    }
    if (!alguna) return null;
    // 2) se ensancha hasta el borde real de la zona (en cada dirección, a los dos lados)
    const ensanchar = (ini, paso, n) => {
      for (let k = 0, b = -1, d = 0, p = ini; k < n; k++, p += paso) { if (base[p] >= 0) { b = base[p]; d = F; est[p] = 2; } else if (d > 0) { d--; pila[k] = b; est[p] = 3; } else est[p] = 0; }
      for (let k = n - 1, b = -1, d = 0, p = ini + paso * (n - 1); k >= 0; k--, p -= paso) { if (est[p] === 2) { b = base[p]; d = F; } else if (d > 0) { d--; base[p] = b; } else if (est[p] === 3) base[p] = pila[k]; }
    };
    for (let y = 0; y < al; y++) ensanchar(y * an, 1, an);
    for (let x = 0; x < an; x++) ensanchar(x, an, al);
    // 3) huecos encerrados en la zona (las letras claras y lo que las rodea); uno muy alto es el interior de un marco: no se toca
    for (let p = 0; p < N; p++) est[p] = base[p] >= 0 ? 9 : 0;
    for (let s = 0; s < N; s++) if (est[s] === 0) {
      const m = mancha(s, 0, 1);
      if (m.y1 - m.y0 >= ALTO_HUECO || !m.x0 || !m.y0 || m.x1 === an - 1 || m.y1 === al - 1) continue;
      const b = base[s - 1]; for (let k = 0; k < m.n; k++) base[pila[k]] = b;
    }
    // 4) el borde que da a lo de fuera ya es papel: en negativo quedaría una raya alrededor, que el OCR lee como letras
    const orilla = (ini, paso, n, de, a) => {
      for (const s of [1, -1]) for (let k = 0, d = 0, p = s > 0 ? ini : ini + paso * (n - 1); k < n; k++, p += paso * s) {
        if (est[p] === de || (de === 5 && est[p] === 6)) d = F - R + 2; else if (d > 0) { d--; if (est[p] === 7) est[p] = a; }
      }
    };
    for (let p = 0; p < N; p++) est[p] = base[p] >= 0 ? 7 : 5;
    for (let y = 0; y < al; y++) orilla(y * an, 1, an, 5, 6);
    for (let x = 0; x < an; x++) orilla(x, an, al, 5, 8);
    const r = new Uint8Array(g);
    for (let p = 0; p < N; p++) if (base[p] === BLANCO || est[p] === 6 || est[p] === 8) r[p] = 255;
    else if (base[p] >= 0) r[p] = 255 - Math.min(255, Math.max(0, Math.round((g[p] - base[p]) * 255 / (255 - base[p]))));
    return r;
  }
  /**
   * Blanquea los fondos grises claros y lisos (filas de tabla, recuadros): con parte de la página en gris, Tesseract a veces toma el
   * recuadro entero por una mancha y se salta su letra. Solo cuenta como fondo lo que llena un cuadro de 9 × 9: la letra gris clara
   * sobre blanco no se toca. Cambia r y devuelve si ha cambiado algo.
   */
  function blanquearFondos(r, an, al) {
    const N = an * al, LADO = 9, ANCHO = 16, MIN = 190, MAX = 251;
    const f = new Uint8Array(N), col = new Uint16Array(an); let hay = false;
    for (let y = 0; y < al; y++) for (let x = 0, fila = 0; x < an; x++) {
      const p = y * an + x, v = r[p];
      col[x] = v >= MIN && v <= MAX ? col[x] + 1 : 0;
      fila = col[x] >= LADO ? fila + 1 : 0;
      if (fila >= LADO) { f[p - 4 * an - 4] = r[p - 4 * an - 4]; hay = true; }
    }
    if (!hay) return false;
    // el tono del fondo se lleva a los puntos de al lado (entre letra y letra), en horizontal y en vertical
    const llevar = (ini, paso, n) => {
      for (const s of [1, -1]) for (let k = 0, b = 0, d = 0, p = s > 0 ? ini : ini + paso * (n - 1); k < n; k++, p += paso * s) {
        if (f[p] && f[p] !== b) { b = f[p]; d = ANCHO; } else if (f[p]) d = Math.max(d - 1, f[p] === r[p] ? ANCHO : 0); else if (d > 0) { d--; f[p] = b; }
      }
    };
    for (let y = 0; y < al; y++) llevar(y * an, 1, an);
    for (let x = 0; x < an; x++) llevar(x, an, al);
    for (let p = 0; p < N; p++) if (f[p]) r[p] = Math.min(255, Math.round(r[p] * 255 / f[p]));
    return true;
  }
  /** Pasa limpiar() y blanquearFondos() al lienzo ya pintado. Si falta memoria o algo falla, se reconoce la página tal cual. */
  function limpiarLienzo(cx, an, al) {
    try {
      const im = cx.getImageData(0, 0, an, al), d = im.data, g = new Uint8Array(an * al);
      for (let p = 0, q = 0; p < g.length; p++, q += 4) g[p] = (d[q] * 77 + d[q + 1] * 150 + d[q + 2] * 29) >> 8;
      const neg = limpiar(g, an, al), r = neg || g;
      if (!blanquearFondos(r, an, al) && !neg) return;
      for (let p = 0, q = 0; p < r.length; p++, q += 4) d[q] = d[q + 1] = d[q + 2] = r[p];
      cx.putImageData(im, 0, 0);
    } catch (e) { /* se queda como estaba */ }
  }


  // ---------------------------------------------------------------- segunda lectura de lo que la primera se dejó (puro)
  const solape = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const areaCaja = a => Math.max(0, a.x1 - a.x0) * Math.max(0, a.y1 - a.y0);
  const palabrasDe = bloques => { const o = []; for (const bl of bloques || []) for (const pa of bl.paragraphs || []) for (const ln of pa.lines || []) for (const w of ln.words || []) o.push(w); return o; };
  /**
   * Con la segmentación automática, Tesseract a veces se salta zonas enteras (columnas de cifras cortas, etiquetas en celdas de color):
   * se buscan en la imagen los rectángulos con tinta que ningún recuadro de palabra cubre. gris: grises (an × al); bloques: data.blocks.
   * Devuelve [{x0, y0, x1, y1}] (como mucho HUECOS_MAX, los de más tinta primero).
   */
  function huecos(gris, an, al, bloques) {
    const cub = new Uint8Array(an * al);
    for (const w of palabrasDe(bloques)) {
      if (!(w.confidence >= CONF_MIN)) continue;
      const x0 = Math.max(0, Math.floor(w.bbox.x0) - 3), x1 = Math.min(an, Math.ceil(w.bbox.x1) + 3), y0 = Math.max(0, Math.floor(w.bbox.y0) - 3), y1 = Math.min(al, Math.ceil(w.bbox.y1) + 3);
      for (let y = y0; y < y1; y++) if (x1 > x0) cub.fill(1, y * an + x0, y * an + x1);
    }
    const gx = Math.ceil(an / CELDA), gy = Math.ceil(al / CELDA), cuenta = new Uint16Array(gx * gy);
    for (let y = 0; y < al; y++) for (let x = 0, p = y * an, f = (y / CELDA | 0) * gx; x < an; x++, p++) if (!cub[p] && gris[p] < GRIS_TINTA) cuenta[f + (x / CELDA | 0)]++;
    const cal = new Uint8Array(gx * gy), res = [];
    for (let i = 0; i < cal.length; i++) cal[i] = cuenta[i] >= TINTA_CELDA ? 1 : 0;
    for (let s = 0; s < cal.length; s++) if (cal[s] === 1) {
      const pila = [s]; cal[s] = 2; let x0 = gx, x1 = 0, y0 = gy, y1 = 0, tinta = 0;
      while (pila.length) {
        const p = pila.pop(), x = p % gx, y = p / gx | 0;
        tinta += cuenta[p]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) {   // vecinos: hasta dos celdas en horizontal (entre palabras)
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < gx && ny < gy && cal[ny * gx + nx] === 1) { cal[ny * gx + nx] = 2; pila.push(ny * gx + nx); }
        }
      }
      res.push({ x0: Math.max(0, (x0 - 1) * CELDA), y0: Math.max(0, (y0 - 1) * CELDA), x1: Math.min(an, (x1 + 2) * CELDA), y1: Math.min(al, (y1 + 2) * CELDA), tinta });
    }
    return res.sort((a, b) => b.tinta - a.tinta).slice(0, HUECOS_MAX).map(({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 }));
  }
  /** Los bloques de la lectura de un recorte, pasados a las coordenadas de la página (desplazados dx, dy) y sin las palabras flojas
   *  o que ya estaban leídas (exist: palabras de la primera lectura). Devuelve bloques o [] si no queda nada. */
  function bloquesDeHueco(bloques, dx, dy, exist) {
    const mover = bb => ({ ...bb, x0: bb.x0 + dx, x1: bb.x1 + dx, y0: bb.y0 + dy, y1: bb.y1 + dy });
    const buenas = exist.filter(w => w.confidence >= CONF_MIN).map(w => w.bbox), out = [];
    for (const bl of bloques || []) for (const pa of bl.paragraphs || []) for (const ln of pa.lines || []) {
      const ws = [];
      for (const w of ln.words || []) {
        if (!(w.confidence >= CONF_HUECO)) continue;
        const bb = mover(w.bbox);
        if (buenas.some(b => solape(b, bb) > 0.2 * areaCaja(bb))) continue;
        ws.push({ ...w, bbox: bb });
      }
      if (!ws.length) continue;
      const b = ln.baseline, base = b ? { ...b, x0: b.x0 + dx, x1: b.x1 + dx, y0: b.y0 + dy, y1: b.y1 + dy } : b;
      for (const w of ws) buenas.push(w.bbox);
      out.push({ paragraphs: [{ lines: [{ ...ln, words: ws, bbox: mover(ln.bbox), baseline: base }] }] });
    }
    return out;
  }

  // ---------------------------------------------------------------- Tesseract.js (carga local, sin red)
  let promesaScript = null;
  function cargarScript() {
    if (window.Tesseract) return Promise.resolve();
    if (!promesaScript) promesaScript = new Promise((ok, mal) => {
      const s = document.createElement("script");
      s.src = new URL(RUTA + "tesseract.min.js", document.baseURI).href;
      s.onload = ok; s.onerror = () => mal(new Error("tesseract.js")); document.head.appendChild(s);
    }).catch(e => { promesaScript = null; throw e; });
    return promesaScript;
  }
  /** ¿Entiende este dispositivo las instrucciones SIMD de WebAssembly? (el núcleo SIMD va bastante más rápido) */
  function haySimd() {
    try {
      return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
    } catch (e) { return false; }
  }
  /** Crea el hilo de Tesseract con todo leído de rutas locales (script, núcleo wasm y modelos); sin caché de IndexedDB. */
  async function crearHilo(idiomas) {
    await cargarScript();
    const base = new URL(RUTA, document.baseURI).href;
    const o = {
      workerPath: base + "worker.min.js",
      corePath: base + (haySimd() ? "tesseract-core-simd-lstm.wasm.js" : "tesseract-core-lstm.wasm.js"),   // un archivo concreto: así no busca variantes que no se incluyen
      langPath: base + "lang", gzip: Plataforma.nombre !== "android", cacheMethod: "none"
    };
    // Android: al hacer el APK, Gradle descomprime los .gz de los assets y les quita la extensión (quedan spa.traineddata y
    // eng.traineddata): allí se piden sin .gz, que si no no se encuentran y el OCR falla siempre
    if (location.protocol === "tauri:") {   // como el worker de pdf.js (visor.js): en el PC de Linux/Mac se crea desde un blob
      try {
        const r = await fetch(o.workerPath);
        if (r.ok) { o.workerPath = URL.createObjectURL(new Blob([await r.text()], { type: "text/javascript" })); o.workerBlobURL = false; }
      } catch (e) { /* se usa la dirección normal */ }
    }
    // si no puede cargar el modelo, Tesseract solo lo cuenta por errorHandler y createWorker no termina nunca: el recuadro se
    // quedaba en «Página 1 de 1» sin decir nada
    const fallo = new Promise((_, mal) => { o.errorHandler = e => mal(new Error("tesseract: " + e)); });
    // el español va con dos modelos: cada uno duda justo donde el otro acierta (el preciso lee «REIG» por «RFIG»; el rápido, «123» por
    // «T23»), y Tesseract se queda en cada palabra con la lectura más segura
    const h = await Promise.race([Tesseract.createWorker(idiomas.replace("spa", "spa+spr").split("+"), 1, o), fallo]);
    // PSM 3 (automático): con el de por defecto de tesseract.js (un solo bloque) las tablas y las diapositivas con varias zonas salían casi vacías
    await h.setParameters({ user_defined_dpi: String(PPP), tessedit_pageseg_mode: "3" });
    return h;
  }

  // ---------------------------------------------------------------- pintar una página para reconocerla
  /** Pinta la página (de pdf.js) a ≈300 ppp; devuelve {blob PNG, px, py, gris (los mismos puntos en gris)}. Sin anotaciones (annotationMode 0, como censurar.js): los campos
   *  de formulario y las notas ya tienen su texto; si se pintasen, ese texto saldría repetido en la capa invisible. */
  async function pintar(p) {
    const v0 = p.getViewport({ scale: 1 });
    let esc = PPP / 72;
    const mayor = Math.max(v0.width, v0.height) * esc;
    if (mayor > LADO_MAX) esc *= LADO_MAX / mayor;
    const v = p.getViewport({ scale: esc });
    const cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.ceil(v.width)); cv.height = Math.max(1, Math.ceil(v.height));
    try {
      const cx = cv.getContext("2d", { alpha: false });
      await p.render({ canvasContext: cx, viewport: v, background: "#fff", annotationMode: 0 }).promise;
      limpiarLienzo(cx, cv.width, cv.height);
      const blob = await aBlob(cv, "image/png");
      return { blob, px: cv.width, py: cv.height, gris: grisDe(cx, cv.width, cv.height) };
    } finally { cv.width = cv.height = 0; }
  }
  function grisDe(cx, an, al) {
    const d = cx.getImageData(0, 0, an, al).data, g = new Uint8Array(an * al);
    for (let p = 0, q = 0; p < g.length; p++, q += 4) g[p] = (d[q] * 77 + d[q + 1] * 150 + d[q + 2] * 29) >> 8;
    return g;
  }
  /** Un trozo de la imagen en gris (rectángulo h) como PNG. */
  async function recorte(gris, an, h) {
    const w = h.x1 - h.x0, al = h.y1 - h.y0, cv = document.createElement("canvas");
    cv.width = w; cv.height = al;
    try {
      const im = new ImageData(w, al), d = im.data;
      for (let y = 0; y < al; y++) for (let x = 0, p = (h.y0 + y) * an + h.x0, q = y * w * 4; x < w; x++, p++, q += 4) { d[q] = d[q + 1] = d[q + 2] = gris[p]; d[q + 3] = 255; }
      cv.getContext("2d").putImageData(im, 0, 0);
      return await aBlob(cv, "image/png");
    } finally { cv.width = cv.height = 0; }
  }
  /** Lee otra vez las zonas con tinta que la primera lectura se dejó, con el modo de «texto suelto» (PSM 11). Devuelve bloques nuevos
   *  (en coordenadas de la página) para añadir a los de la primera. Si algo falla, devuelve lo que lleve. */
  async function segundaLectura(hilo, im, bloques) {
    const extra = [];
    try {
      const hs = huecos(im.gris, im.px, im.py, bloques);
      if (!hs.length) return extra;
      const exist = palabrasDe(bloques);
      // dos modos: «texto suelto» (11) y «un bloque» (6); el segundo recoge las cifras sueltas de una columna (un 4 o un 9 solos), que el primero se salta
      for (const psm of ["11", "6"]) {
        await hilo.setParameters({ tessedit_pageseg_mode: psm });
        for (const h of hs) {
          if (h.x1 - h.x0 < 8 || h.y1 - h.y0 < 8) continue;
          const r = await hilo.recognize(await recorte(im.gris, im.px, h), {}, { blocks: true });
          extra.push(...bloquesDeHueco(r.data.blocks, h.x0, h.y0, exist.concat(palabrasDe(extra))));
        }
      }
    } catch (e) { /* se queda con lo leído */ }
    try { await hilo.setParameters({ tessedit_pageseg_mode: "3" }); } catch (e) { /* hilo ya cerrado */ }
    return extra;
  }
  /** Lo que más se repite en las relecturas de una cifra, si de verdad convence: n relecturas iguales entre sí, distintas de la primera
   *  lectura y todavía con alguna cifra. Si no, null: ante la duda se queda lo que se leyó primero. */
  function acuerdo(leido, otras, n) {
    const votos = new Map();
    const signo = /[%€$]/.exec(leido);   // el símbolo no puede perderse, ni quedar en medio de un número
    for (const o of otras) if (o) votos.set(o, (votos.get(o) || 0) + 1);
    if (votos.has(leido)) return null;
    for (const [txt, v] of votos) if (v >= n && /\p{N}/u.test(txt) && !/\s|[%€$]\p{N}/u.test(txt) && (!signo || txt.includes(signo[0]))) return txt;
    return null;
  }
  /** Un trozo de la imagen ampliado, con margen blanco alrededor, como PNG. */
  async function recorteAmpliado(gris, an, h, esc) {
    const w = h.x1 - h.x0, al = h.y1 - h.y0, M = 20, cv = document.createElement("canvas"), c2 = document.createElement("canvas");
    cv.width = w; cv.height = al; c2.width = Math.round(w * esc) + 2 * M; c2.height = Math.round(al * esc) + 2 * M;
    try {
      const im = new ImageData(w, al), d = im.data;
      for (let y = 0; y < al; y++) for (let x = 0, p = (h.y0 + y) * an + h.x0, q = y * w * 4; x < w; x++, p++, q += 4) { d[q] = d[q + 1] = d[q + 2] = gris[p]; d[q + 3] = 255; }
      cv.getContext("2d").putImageData(im, 0, 0);
      const cx = c2.getContext("2d", { alpha: false });
      cx.fillStyle = "#fff"; cx.fillRect(0, 0, c2.width, c2.height); cx.imageSmoothingQuality = "high";
      cx.drawImage(cv, M, M, w * esc, al * esc);
      return await aBlob(c2, "image/png");
    } finally { cv.width = cv.height = c2.width = c2.height = 0; }
  }
  /** Relee suelta, a varios tamaños, cada palabra con cifras: una cifra equivocada no se nota al leer, así que se comprueban todas.
   *  Cambia w.text en los bloques y devuelve cuántas ha cambiado. */
  async function repasarCifras(hilo, im, bloques) {
    let n = 0;
    try {
      const ws = palabrasDe(bloques).filter(w => w.confidence >= CONF_MIN && /\p{N}/u.test(w.text) && w.bbox.y1 - w.bbox.y0 >= 8 && w.bbox.y1 - w.bbox.y0 <= 120 && w.bbox.x1 - w.bbox.x0 <= 900).slice(0, CIFRAS_MAX);
      if (!ws.length) return 0;
      await hilo.setParameters({ tessedit_pageseg_mode: "7" });
      for (const w of ws) {
        const b = w.bbox, h = { x0: Math.max(0, Math.floor(b.x0) - 4), y0: Math.max(0, Math.floor(b.y0) - 4), x1: Math.min(im.px, Math.ceil(b.x1) + 4), y1: Math.min(im.py, Math.ceil(b.y1) + 4) };
        const otras = [];
        for (const esc of ESCALAS) otras.push(((await hilo.recognize(await recorteAmpliado(im.gris, im.px, h, esc), {}, { text: true })).data.text || "").trim());
        const mejor = acuerdo(w.text, otras, ACUERDO);
        if (mejor) { w.text = mejor; n++; }
      }
    } catch (e) { /* se queda con lo leído */ }
    try { await hilo.setParameters({ tessedit_pageseg_mode: "3" }); } catch (e) { /* hilo ya cerrado */ }
    return n;
  }
  // ---------------------------------------------------------------- «1ª» leído «12» y «0 €» leído «DE» (puro)
  /** Un recorte de la página en blanco y negro: {w, al, tinta, dentro (papel encerrado, como el hueco de una «o»), letras: manchas de
   *  izquierda a derecha [{x0, x1, y0, y1, n}]}. Fuera las rayas de tabla y los restos de otros renglones. null si no se ve nada. */
  function formas(gris, an, h) {
    const w = h.x1 - h.x0, al = h.y1 - h.y0, N = w * al; if (w < 6 || al < 10) return null;
    let lo = 255, hi = 0;
    const g = new Uint8Array(N);
    for (let y = 0, q = 0; y < al; y++) for (let x = 0, p = (h.y0 + y) * an + h.x0; x < w; x++, p++, q++) { const v = g[q] = gris[p]; if (v < lo) lo = v; if (v > hi) hi = v; }
    if (hi - lo < 60) return null;
    const corte = (lo + hi) / 2, tinta = new Uint8Array(N), visto = new Uint8Array(N), pila = [];
    for (let q = 0; q < N; q++) tinta[q] = g[q] < corte ? 1 : 0;
    const llenar = (s, de, diagonal) => {
      const r = { x0: w, x1: 0, y0: al, y1: 0, n: 0, ps: [] }; pila.push(s); visto[s] = 1;
      while (pila.length) {
        const p = pila.pop(), x = p % w, y = (p - x) / w; r.n++; r.ps.push(p);
        if (x < r.x0) r.x0 = x; if (x >= r.x1) r.x1 = x + 1; if (y < r.y0) r.y0 = y; if (y >= r.y1) r.y1 = y + 1;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if ((!dx && !dy) || (dx && dy && !diagonal)) continue;
          const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= al) continue;
          const q = ny * w + nx; if (tinta[q] === de && !visto[q]) { visto[q] = 1; pila.push(q); }
        }
      }
      return r;
    };
    const todas = [], dentro = new Uint8Array(N);
    for (let p = 0; p < N; p++) if (!visto[p]) {
      const de = tinta[p], r = llenar(p, de, !!de);
      if (de) todas.push(r); else if (r.x0 > 0 && r.y0 > 0 && r.x1 < w && r.y1 < al) r.ps.forEach(q => { dentro[q] = 1; });
    }
    // ni las rayas de la tabla (de lado a lado del recorte, o de arriba abajo por un borde)
    const raya = r => (r.x1 - r.x0 >= w * 0.9 && r.y1 - r.y0 <= al * 0.2) || (r.y1 - r.y0 === al && r.x1 - r.x0 <= w * 0.2 && (r.x0 <= 2 || r.x1 >= w - 2));
    const mayor = Math.max(0, ...todas.filter(r => !raya(r)).map(r => r.y1 - r.y0)), letras = [];
    for (const r of todas) {
      const resto = r.y1 - r.y0 < mayor * 0.35 && (r.y0 === 0 || r.y1 === al);
      if (raya(r) || resto || r.n < 3) r.ps.forEach(q => { tinta[q] = 0; }); else letras.push(r);
    }
    return letras.length ? { w, al, tinta, dentro, letras: letras.sort((a, b) => a.x0 - b.x0) } : null;
  }
  /**
   * Tesseract lee casi siempre como cifras la «ª» y la «º» de los ordinales («1ª» → «12», «2ª» → «22» o «24»). Se mira el dibujo, no la lectura ni diccionarios: si lo último de la palabra va levantado del renglón, arriba del
   * todo, y tiene un hueco cerrado dentro, es una «ª» o una «º» (el hueco de la «ª» cae abajo; el de la «º», en el centro). Se mira columna a columna, porque
   * muchas veces toca a la cifra de al lado.
   * f: formas(). Devuelve el texto bueno o null si está bien como está.
   */
  function ordinal(txt, f) {
    const m = /^(\d{1,2})[\p{N}%?*]$/u.exec(txt);
    if (!m || !f) return null;
    const { w, al, tinta, dentro } = f;
    const arr = new Int16Array(w).fill(al), aba = new Int16Array(w).fill(-1);   // primera y última fila con tinta de cada columna
    for (let y = 0; y < al; y++) for (let x = 0; x < w; x++) if (tinta[y * w + x]) { if (y < arr[x]) arr[x] = y; aba[x] = y; }
    const suelo = Math.max(...aba), techo = Math.min(...arr), alto = suelo - techo + 1;
    if (alto < 10) return null;
    let x1 = w; while (x1 > 0 && aba[x1 - 1] < 0) x1--;
    let x0 = x1; while (x0 > 0 && aba[x0 - 1] <= suelo - alto * 0.15) x0--;   // lo levantado, desde el final hacia atrás (los huecos, también)
    for (let x = x1 - 1; x > x0; x--) if (aba[x] < 0) { x0 = x + 1; break; }   // si hay un hueco en blanco, solo lo de detrás (el final de un 3 también queda en alto)
    if (x1 - x0 < alto * 0.25 || x0 < alto * 0.12) return null;   // muy estrecho (el brazo de un 4) o no hay cifra delante
    // la letra en sí, sin la raya de debajo que llevan algunas
    const fila = y => { for (let x = x0; x < x1; x++) if (tinta[y * w + x]) return true; return false; };
    let y0 = techo; while (y0 < suelo && !fila(y0)) y0++;
    let y1 = y0; while (y1 <= suelo && fila(y1)) y1++;
    if (y0 - techo > alto * 0.25 || y1 - y0 < alto * 0.25) return null;
    let hueco = 0, centro = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (dentro[y * w + x]) { hueco++; centro += y + 0.5; }
    if (hueco < 2) return null;   // un 2 pequeño (potencia, llamada de nota) o un 7: no se toca
    return m[1] + ((centro / hueco - y0) / (y1 - y0) < 0.58 ? "º" : "ª");
  }
  const CERO_EURO = /^(?:00|00€|0E|DE|De|D€|O€)$/;
  /** Lo mismo con el «0 €» de las tablas de precios, que sale «DE», «De», «D€», «00» o «00€»: son dos letras igual de altas, la primera un
   *  redondel cerrado sin el palo recto de la «D» y la segunda abierta. Solo se llama si en el renglón hay más precios en euros. */
  function esCeroEuro(txt, f) {
    if (!CERO_EURO.test(txt) || !f || f.letras.length !== 2) return false;
    const { w, dentro, tinta, letras: [a, b] } = f, alto = a.y1 - a.y0, ancho = a.x1 - a.x0;
    if (alto < 10 || ancho < 5 || b.y1 - b.y0 < alto * 0.85 || b.y1 - b.y0 > alto * 1.2) return false;
    const cuenta = (de, x0, x1, y0, y1) => { let n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) n += de[y * w + x]; return n; };
    const hueco = r => cuenta(dentro, r.x0, r.x1, r.y0, r.y1), ha = hueco(a);
    if (ha < alto * ancho * 0.08 || hueco(b) > ha * 0.15) return false;
    // las dos esquinas de la izquierda: con tinta en una «D», vacías en un «0»
    const ex = Math.max(1, Math.round(ancho * 0.16)), ey = Math.max(1, Math.round(alto * 0.1));
    return cuenta(tinta, a.x0, a.x0 + ex, a.y0, a.y0 + ey) + cuenta(tinta, a.x0, a.x0 + ex, a.y1 - ey, a.y1) <= ex * ey * 0.3;
  }
  /** Pasa ordinal() y esCeroEuro() por las palabras de los bloques (cambia w.text). Devuelve cuántas ha cambiado. */
  function repasarSignos(im, bloques) {
    let n = 0;
    const forma = w => { const b = w.bbox; return formas(im.gris, im.px, { x0: Math.max(0, Math.floor(b.x0) - 2), y0: Math.max(0, Math.floor(b.y0) - 2), x1: Math.min(im.px, Math.ceil(b.x1) + 2), y1: Math.min(im.py, Math.ceil(b.y1) + 2) }); };
    for (const bl of bloques || []) for (const pa of bl.paragraphs || []) for (const ln of pa.lines || []) {
      const ws = ln.words || [], precios = ws.some(w => /\d ?€$/.test(w.text) || w.text === "€");
      for (const w of ws) {
        let r = null;
        if (/^\d{1,2}[\p{N}%?*]$/u.test(w.text) && w.confidence >= CONF_MIN) r = ordinal(w.text, forma(w));
        if (!r && precios && CERO_EURO.test(w.text) && esCeroEuro(w.text, forma(w))) r = "0€";
        if (r) { w.text = r; n++; }
      }
    }
    return n;
  }
  /** El texto de la página tal como queda después de los repasos (data.text de Tesseract es de antes: al copiarlo o guardarlo en .txt
   *  salían las cifras sin corregir). Un renglón por línea y una línea en blanco entre párrafos. */
  const textoDeBloques = bloques => (bloques || []).map(bl => (bl.paragraphs || []).map(pa => (pa.lines || [])
    .map(ln => (ln.words || []).map(w => w.text).join(" ")).join("\n")).join("\n\n")).join("\n\n");
  /** ¿La página ya tiene texto de verdad? */
  async function tieneTexto(p) {
    const tc = await p.getTextContent();
    let n = 0;
    for (const it of tc.items) { n += (it.str || "").replace(/\s/g, "").length; if (n >= MIN_LETRAS_CON_TEXTO) return true; }
    return false;
  }

  // ---------------------------------------------------------------- pantalla (vista «ocr» de Convertir)
  const leer = () => { try { return { idioma: IDIOMA === "es" || IDIOMA === "ca" ? "spa" : "eng", saltar: true, ...JSON.parse(localStorage.getItem(CLAVE) || "{}") }; } catch (e) { return { idioma: "spa", saltar: true }; } };
  function formulario(c) {
    botonVolverCv(c);
    const o = leer();
    const idioma = IDIOMAS.includes(o.idioma) ? o.idioma : "spa";
    c.insertAdjacentHTML("beforeend", `<h3 class="cv-sub">${eh(t("ocTitulo"))}</h3><p class="nota">${eh(t("ocAyuda"))}</p>` +
      (proteccion ? `<p class="nota">${eh(t("ocClave"))}</p>` : "") +
      campoCv("oc-idioma", "ocIdioma", [["spa", t("ocSpa")], ["eng", t("ocEng")], ["spa+eng", t("ocAmbos")]], idioma) +
      campoPaginas("oc") +
      `<div class="grupo">${interruptor("oc-saltar", "ocSaltar", o.saltar)}</div>` +
      `<div class="org-fila"><button id="oc-ir" class="primario">${eh(t("ocBoton"))}</button></div>`);
    enlazarPaginas("oc");
    $("oc-ir").onclick = () => {
      const pags = leerPaginas("oc"); if (!pags) return;
      if (!pags.length) { aviso(t("ocSinPaginas")); return; }
      const op = { idioma: $("oc-idioma").value, saltar: $("oc-saltar").checked };
      try { localStorage.setItem(CLAVE, JSON.stringify(op)); } catch (e) { /* sin almacenamiento */ }
      contarUso("ocr");
      ejecutar({ ...op, paginas: pags });
    };
  }

  /** Reconoce el documento abierto y guarda «nombre_ocr.pdf». o: {idioma, saltar, paginas:[índices desde 0]}.
   *  Mientras tanto sale el recuadro de espera común de la app («Página X de Y», el mismo de «Mejorar las letras de las imágenes»):
   *  no tiene botón ni se cierra al pulsar fuera, Escape o atrás; el resultado se guarda en un archivo aparte y el original no se toca. */
  async function ejecutar(o) {
    if (!Visor.abierto() || !esPdf || ocupadoCv || ocupadoOrg) return;
    ocupadoCv = true; ocupado(true);
    let hilo = null, pdfjsDoc = null, abrir = null;
    const cerrarHilo = h => { try { Promise.resolve(h.terminate()).catch(() => { /* ya cerrado */ }); } catch (e) { /* ya cerrado */ } };
    try {
      const base = sucio ? await bytesCompactos(bytesDoc) : bytesDoc;
      const L = await cargarPdfLib();
      const dest = await L.PDFDocument.load(base.slice(), { updateMetadata: false });
      pdfjsDoc = await abrirBytesPdfjs(base.slice());
      // primero se mira qué páginas hay que reconocer de verdad: con esa cuenta se avisa de lo que puede tardar
      const van = [];
      let saltadas = 0, palabras = 0;
      for (const i of o.paginas) {
        if (o.saltar) {
          const p = await pdfjsDoc.getPage(i + 1);
          try { if (await tieneTexto(p)) { saltadas++; continue; } } finally { p.cleanup(); }
        }
        van.push(i);
      }
      if (van.length && !await avisarTarda("ocr", van.length, t("ocTitulo"), "tdPaginas", van.length)) return;
      if (van.length) progreso(t("cvPagX", 1, van.length));
      Plataforma.pantallaEncendida(true);   // si el móvil se apaga a medias, el trabajo se para
      const fuente = await dest.embedFont(L.StandardFonts.Helvetica);
      const set = new Set(fuente.getCharacterSet());
      // Tesseract (y sus modelos, varios MB) solo se carga cuando hay una página que reconocer de verdad
      const asegurarHilo = async () => { if (!hilo) hilo = await crearHilo(o.idioma); };
      const hechas = [], textos = [];
      const pdfPaginas = dest.getPages(), t0 = performance.now();
      for (let k = 0; k < van.length; k++) {
        const i = van[k];
        progreso(t("cvPagX", k + 1, van.length));
        const p = await pdfjsDoc.getPage(i + 1);
        try {
          await asegurarHilo();
          const im = await pintar(p);
          const r = await hilo.recognize(im.blob, {}, { text: true, blocks: true });
          const extra = await segundaLectura(hilo, im, r.data.blocks);
          const todos = extra.length ? r.data.blocks.concat(extra) : r.data.blocks;
          await repasarCifras(hilo, im, todos);
          repasarSignos(im, todos);
          im.gris = null;
          const g = geometria(p.view, p.rotate);
          const n = capaDeTexto(L, pdfPaginas[i], fuente, set, g, im.px, im.py, todos);
          const masTexto = extra.map(b => palabrasDe([b]).map(w => w.text).join(" ")).join("\n");
          if (n) { hechas.push(i); palabras += n; textos.push(t("cvPagTxt", i + 1) + "\n\n" + romanos(textoDeBloques(r.data.blocks).trim() + (masTexto ? "\n" + masTexto : ""))); }
        } finally { p.cleanup(); }
      }
      if (van.length >= 3) anotarTarda("ocr", van.length, (performance.now() - t0) / 1000);   // con una o dos páginas no dice mucho
      if (!hechas.length) { ocupado(false); aviso(saltadas ? t("ocTodasConTexto") : t("ocNadaReconocido")); return; }
      progreso(t("ocGuardando"));
      const salida = await dest.save({ useObjectStreams: false, updateFieldAppearances: false });
      ocupado(false);
      const ref = await Plataforma.guardarComo(nombreBase() + "_ocr.pdf", salida, "pdf");
      if (!ref && Plataforma.nombre !== "web") return;
      const nombre = ref ? Plataforma.nombreGuardado(ref) : null;
      if (ref) await Plataforma.anotarReciente(ref, { nombre, paginas: dest.getPageCount(), tipo: "pdf" });   // en pantalla sigue el de antes: que el nuevo se encuentre
      const txt = textos.join("\n\n") + "\n";
      const r = await dialogo({ titulo: t("ocHechoTitulo"), texto: t("ocHecho", hechas.length, palabras) + (saltadas ? " " + t("ocSaltadas", saltadas) : "") + (ref ? " " + t("ocDonde", nombre) : ""),
        botones: [{ texto: t("ocCopiar"), valor: "copiar" }, { texto: t("ocGuardarTxt"), valor: "txt" }, { texto: t("aceptar"), valor: "ok", clase: ref ? "" : "primario" },
          ...(ref ? [{ texto: t("pestAbrir"), valor: "abrir", clase: "primario" }] : [])] });
      if (r.boton === "abrir") abrir = { ref, nombre };
      else if (r.boton === "copiar") { copiarTexto(txt); aviso(t("ocCopiado")); }
      else if (r.boton === "txt") {
        const ref2 = await Plataforma.guardarComo(nombreBase() + "_ocr.txt", new TextEncoder().encode(txt), "txt");
        if (ref2 || Plataforma.nombre === "web") aviso(t("cvGuardado"));
      }
    } catch (e) {
      ocupado(false);
      aviso(t("ocError"));
    } finally {
      if (hilo) cerrarHilo(hilo);
      if (pdfjsDoc) { try { pdfjsDoc.destroy(); } catch (e) { /* ya cerrado */ } }
      Plataforma.pantallaEncendida(!!AJ.pantalla);   // como estaba en el visor
      ocupadoCv = false; ocupado(false);
    }
    if (abrir) await abrirDocumento(abrir.ref, abrir.nombre);   // ya sin nada en marcha: si no, no dejaría cambiar de pestaña
  }
  return { geometria, aPdf, capaDeTexto, textoEscribible, medidasLinea, limpiar, blanquearFondos, romanos, formulario, ejecutar, IDIOMAS, crearHilo, pintar, limpiarLienzo, huecos, bloquesDeHueco, segundaLectura, formas, ordinal, esCeroEuro, textoDeBloques };
})();
if (typeof module !== "undefined") module.exports = Ocr;
