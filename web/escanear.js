// Escanear: fotos de hojas → detección automática del contorno → esquinas ajustables → enderezado
// (perspectiva) con filtro Color / Gris / B/N → PDF. Todo en JS puro, sin librerías ni OCR.
// Para la cámara en directo (parte 2b) basta con llamar a escanearAnadirFoto(bytes|Blob) por cada foto.
const LADO_FUENTE_ESC = 3200;   // tope del lado mayor de la foto que se guarda en memoria
const LADO_SALIDA_ESC = 2500;   // tope del lado mayor de la hoja enderezada
const LADO_DETECCION = 480;     // tamaño al que se reduce la foto para buscar el contorno
let esc = null;                 // {hojas:[{nombre, fuente(canvas), esq:[[x,y]×4], filtro, mini}], tam, ed:índice|null}
let escOcupado = false;
const cederEsc = () => new Promise(ok => setTimeout(ok, 0));

// ---------------------------------------------------------------- geometría
const areaPoligono = p => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; };
const distEsc = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Ordena 4 puntos como: arriba-izq, arriba-der, abajo-der, abajo-izq. */
function ordenarEsquinas(p) {
  const s = p.map(q => q[0] + q[1]), d = p.map(q => q[0] - q[1]);
  const idx = f => f.indexOf(Math.max(...f)), idn = f => f.indexOf(Math.min(...f));
  return [p[idn(s)], p[idx(d)], p[idx(s)], p[idn(d)]];
}
/** Envolvente convexa (cadena monótona de Andrew). */
function envolvente(pts) {
  pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cruz = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const bajo = [], alto = [];
  for (const p of pts) { while (bajo.length >= 2 && cruz(bajo[bajo.length - 2], bajo[bajo.length - 1], p) <= 0) bajo.pop(); bajo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (alto.length >= 2 && cruz(alto[alto.length - 2], alto[alto.length - 1], p) <= 0) alto.pop(); alto.push(p); }
  bajo.pop(); alto.pop();
  return bajo.concat(alto);
}
function esConvexo(q) {
  let signo = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(z) < 1e-6) return false;
    if (signo && Math.sign(z) !== signo) return false;
    signo = Math.sign(z);
  }
  return true;
}

// ---------------------------------------------------------------- detección del contorno de la hoja
/** Umbral de Otsu sobre un histograma de 256 niveles. */
function umbralOtsu(hist, total) {
  let suma = 0; for (let i = 0; i < 256; i++) suma += i * hist[i];
  let sb = 0, wb = 0, mejor = 0, umbral = 128;
  for (let i = 0; i < 256; i++) {
    wb += hist[i]; if (!wb) continue;
    const wf = total - wb; if (!wf) break;
    sb += i * hist[i];
    const mb = sb / wb, mf = (suma - sb) / wf, v = wb * wf * (mb - mf) * (mb - mf);
    if (v > mejor) { mejor = v; umbral = i; }
  }
  return umbral;
}
/** Desenfoque de caja 3×3 sobre un gris (Uint8Array w×h). */
function desenfocar(g, w, h) {
  const o = new Uint8Array(g.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= h) continue;
      for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx < 0 || xx >= w) continue; s += g[yy * w + xx]; n++; } }
    o[y * w + x] = s / n;
  }
  return o;
}
/** Erosiona (v=1) o dilata (v=0) una máscara con vecindad de 4. */
function morfo(m, w, h, erosion) {
  const o = new Uint8Array(m.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const vec = [x > 0 ? m[i - 1] : (erosion ? 1 : 0), x < w - 1 ? m[i + 1] : (erosion ? 1 : 0), y > 0 ? m[i - w] : (erosion ? 1 : 0), y < h - 1 ? m[i + w] : (erosion ? 1 : 0)];
    o[i] = erosion ? (m[i] && vec[0] && vec[1] && vec[2] && vec[3] ? 1 : 0) : (m[i] || vec[0] || vec[1] || vec[2] || vec[3] ? 1 : 0);
  }
  return o;
}
/** Componente conexa más grande de la máscara (con los huecos rellenos). Devuelve {m, n} o null. */
function mayorComponente(m, w, h) {
  const etq = new Int32Array(m.length), pila = new Int32Array(m.length);
  let mejor = 0, mejorN = 0, n = 0;
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || etq[s]) continue;
    n++; let cnt = 0, sp = 0; pila[sp++] = s; etq[s] = n;
    while (sp) {
      const i = pila[--sp]; cnt++; const x = i % w, y = (i / w) | 0;
      if (x > 0 && m[i - 1] && !etq[i - 1]) { etq[i - 1] = n; pila[sp++] = i - 1; }
      if (x < w - 1 && m[i + 1] && !etq[i + 1]) { etq[i + 1] = n; pila[sp++] = i + 1; }
      if (y > 0 && m[i - w] && !etq[i - w]) { etq[i - w] = n; pila[sp++] = i - w; }
      if (y < h - 1 && m[i + w] && !etq[i + w]) { etq[i + w] = n; pila[sp++] = i + w; }
    }
    if (cnt > mejorN) { mejorN = cnt; mejor = n; }
  }
  if (!mejor) return null;
  const c = new Uint8Array(m.length); for (let i = 0; i < c.length; i++) c[i] = etq[i] === mejor ? 1 : 0;
  // rellenar huecos (el texto de la hoja): lo que no se alcanza desde el borde yendo por el exterior es interior
  const ext = new Uint8Array(m.length); let sp = 0;
  const poner = i => { if (!c[i] && !ext[i]) { ext[i] = 1; pila[sp++] = i; } };
  for (let x = 0; x < w; x++) { poner(x); poner((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { poner(y * w); poner(y * w + w - 1); }
  while (sp) {
    const i = pila[--sp], x = i % w, y = (i / w) | 0;
    if (x > 0) poner(i - 1); if (x < w - 1) poner(i + 1); if (y > 0) poner(i - w); if (y < h - 1) poner(i + w);
  }
  let total = 0; for (let i = 0; i < c.length; i++) { c[i] = ext[i] ? 0 : 1; total += c[i]; }
  return { m: c, n: total };
}
/** Del trozo más grande saca un cuadrilátero (extremos de la envolvente convexa) y lo puntúa; null si no vale. */
function cuadrilateroDe(m, w, h) {
  const comp = mayorComponente(m, w, h); if (!comp) return null;
  const frac = comp.n / (w * h);
  if (frac < 0.08 || frac > 0.97) return null;   // muy pequeño (ruido) o es el fondo entero
  const borde = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (comp.m[i] && (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !comp.m[i - 1] || !comp.m[i + 1] || !comp.m[i - w] || !comp.m[i + w])) borde.push([x, y]);
  }
  const env = envolvente(borde); if (env.length < 4) return null;
  const q = ordenarEsquinas(env);
  if (!esConvexo(q)) return null;
  const aq = areaPoligono(q), ae = areaPoligono(env);
  if (aq / (w * h) < 0.08 || aq / ae < 0.85) return null;   // el borde no se parece a un cuadrilátero
  return { q, puntos: aq / ae, area: aq };
}
/** Esquinas [[x,y]×4] de la hoja en el lienzo, o el lienzo entero con un pequeño margen si no se encuentra. */
function detectarHoja(cv) {
  const W = cv.width, H = cv.height, e = Math.min(1, LADO_DETECCION / Math.max(W, H));
  const w = Math.max(8, Math.round(W * e)), h = Math.max(8, Math.round(H * e));
  const pq = document.createElement("canvas"); pq.width = w; pq.height = h;
  const cx = pq.getContext("2d", { willReadFrequently: true }); cx.drawImage(cv, 0, 0, w, h);
  const d = cx.getImageData(0, 0, w, h).data; soltar(pq);
  let g = new Uint8Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = lumaCv(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
  g = desenfocar(desenfocar(g, w, h), w, h);
  const hist = new Uint32Array(256); g.forEach(v => hist[v]++);
  // un solo umbral (Otsu) no basta con hoja blanca sobre mesa clara: se prueban varios y gana el cuadrilátero más limpio
  const umbrales = new Set([umbralOtsu(hist, g.length)]);
  for (let u = 24; u <= 248; u += 14) umbrales.add(u);
  const grad = gradiente(g, w, h);
  let mejor = null;
  for (const u of umbrales) for (const invertir of [false, true]) {   // hoja clara sobre fondo oscuro, o al revés
    let m = new Uint8Array(g.length); for (let i = 0; i < m.length; i++) m[i] = (g[i] > u) !== invertir ? 1 : 0;
    m = morfo(morfo(m, w, h, true), w, h, false);   // apertura: quita ruido y puentes finos
    const r = cuadrilateroDe(m, w, h);
    if (!r) continue;
    r.borde = apoyoBorde(r.q, grad, w, h);   // el contorno de una hoja de verdad cae sobre un cambio fuerte de brillo
    if (!mejor || r.borde > mejor.borde) mejor = r;
  }
  if (mejor) return ordenarEsquinas(mejor.q.map(p => [Math.min(W, Math.max(0, p[0] / e)), Math.min(H, Math.max(0, p[1] / e))]));
  return esquinasPorDefecto(W, H);
}
/** Magnitud del gradiente (Sobel) de un gris w×h. */
function gradiente(g, w, h) {
  const o = new Float32Array(g.length);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1];
    const gy = g[i + w - 1] + 2 * g[i + w] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - w] - g[i - w + 1];
    o[i] = Math.hypot(gx, gy);
  }
  return o;
}
/** Media del gradiente a lo largo de los 4 lados (mirando ±2 px alrededor de cada punto). */
function apoyoBorde(q, grad, w, h) {
  let s = 0, n = 0;
  for (let k = 0; k < 4; k++) {
    const a = q[k], b = q[(k + 1) % 4], pasos = Math.max(4, Math.round(distEsc(a, b)));
    for (let j = 0; j <= pasos; j++) {
      const x = Math.round(a[0] + (b[0] - a[0]) * j / pasos), y = Math.round(a[1] + (b[1] - a[1]) * j / pasos);
      let m = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx, yy = y + dy; if (xx > 0 && yy > 0 && xx < w - 1 && yy < h - 1) m = Math.max(m, grad[yy * w + xx]);
      }
      s += m; n++;
    }
  }
  return n ? s / n : 0;
}
function esquinasPorDefecto(W, H) {
  const mx = W * 0.03, my = H * 0.03;
  return [[mx, my], [W - mx, my], [W - mx, H - my], [mx, H - my]];
}

// ---------------------------------------------------------------- enderezado (perspectiva) y filtros
/** Resuelve la homografía que lleva (0,0),(W,0),(W,H),(0,H) a las 4 esquinas q. Devuelve [a,b,c,d,e,f,g,h]. */
function homografia(W, H, q) {
  const dst = [[0, 0], [W, 0], [W, H], [0, H]], A = [], B = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = dst[i], [X, Y] = q[i];
    A.push([x, y, 1, 0, 0, 0, -X * x, -X * y]); B.push(X);
    A.push([0, 0, 0, x, y, 1, -Y * x, -Y * y]); B.push(Y);
  }
  for (let c = 0; c < 8; c++) {   // Gauss con pivote parcial
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
    for (let r = c + 1; r < 8; r++) { const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; B[r] -= f * B[c]; }
  }
  const s = new Array(8);
  for (let r = 7; r >= 0; r--) { let v = B[r]; for (let k = r + 1; k < 8; k++) v -= A[r][k] * s[k]; s[r] = v / A[r][r]; }
  return s;
}
/** Lienzo con la hoja enderezada. tope: lado mayor máximo. Por trozos de filas para no congelar la pantalla. */
async function enderezar(hoja, tope) {
  const q = hoja.esq, fu = hoja.fuente;
  let W = Math.max(distEsc(q[0], q[1]), distEsc(q[3], q[2])), H = Math.max(distEsc(q[0], q[3]), distEsc(q[1], q[2]));
  const e = Math.min(1, tope / Math.max(W, H, 1)); W = Math.max(8, Math.round(W * e)); H = Math.max(8, Math.round(H * e));
  const [a, b, c, d, f, g, hh, i8] = homografia(W, H, q);
  const sw = fu.width, sh = fu.height;
  const src = fu.getContext("2d").getImageData(0, 0, sw, sh).data;
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const cx = cv.getContext("2d"), img = cx.createImageData(W, H), o = img.data;
  const filasPorTrozo = Math.max(8, Math.floor(400000 / W));
  for (let y0 = 0; y0 < H; y0 += filasPorTrozo) {
    const y1 = Math.min(H, y0 + filasPorTrozo);
    for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) {
      const z = hh * x + i8 * y + 1, X = (a * x + b * y + c) / z, Y = (d * x + f * y + g) / z;
      const k = (y * W + x) * 4;
      if (X < 0 || Y < 0 || X > sw - 1 || Y > sh - 1) { o[k] = o[k + 1] = o[k + 2] = 255; o[k + 3] = 255; continue; }
      const x0 = X | 0, y0b = Y | 0, x1 = Math.min(sw - 1, x0 + 1), y1b = Math.min(sh - 1, y0b + 1), fx = X - x0, fy = Y - y0b;
      const p00 = (y0b * sw + x0) * 4, p10 = (y0b * sw + x1) * 4, p01 = (y1b * sw + x0) * 4, p11 = (y1b * sw + x1) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const s0 = src[p00 + ch] + (src[p10 + ch] - src[p00 + ch]) * fx, s1 = src[p01 + ch] + (src[p11 + ch] - src[p01 + ch]) * fx;
        o[k + ch] = s0 + (s1 - s0) * fy;
      }
      o[k + 3] = 255;
    }
    await cederEsc();
  }
  await aplicarFiltroEsc(img, W, H, hoja.filtro);
  cx.putImageData(img, 0, 0);
  return cv;
}
/** Filtro sobre el ImageData: color (blanqueo y contraste), gris o blanco y negro adaptativo. */
async function aplicarFiltroEsc(img, W, H, filtro) {
  const o = img.data, n = W * H;
  const gris = new Uint8Array(n);
  for (let i = 0; i < n; i++) gris[i] = lumaCv(o[i * 4], o[i * 4 + 1], o[i * 4 + 2]);
  if (filtro === "bn") {   // umbral adaptativo por media local (integral): las sombras no salen negras
    const W1 = W + 1, integ = new Float64Array(W1 * (H + 1));
    for (let y = 0; y < H; y++) { let fila = 0; for (let x = 0; x < W; x++) { fila += gris[y * W + x]; integ[(y + 1) * W1 + x + 1] = integ[y * W1 + x + 1] + fila; } }
    await cederEsc();
    const r = Math.max(7, Math.round(Math.max(W, H) / 16));
    for (let y = 0; y < H; y++) {
      const ya = Math.max(0, y - r), yb = Math.min(H, y + r + 1);
      for (let x = 0; x < W; x++) {
        const xa = Math.max(0, x - r), xb = Math.min(W, x + r + 1);
        const media = (integ[yb * W1 + xb] - integ[ya * W1 + xb] - integ[yb * W1 + xa] + integ[ya * W1 + xa]) / ((xb - xa) * (yb - ya));
        const v = gris[y * W + x] < media * 0.85 ? 0 : 255, k = (y * W + x) * 4;
        o[k] = o[k + 1] = o[k + 2] = v;
      }
    }
    return;
  }
  // punto negro y punto blanco por percentiles del brillo: el fondo pasa a blanco y el texto gana contraste
  const hist = new Uint32Array(256); gris.forEach(v => hist[v]++);
  const percentil = p => { let s = 0; const meta = n * p; for (let i = 0; i < 256; i++) { s += hist[i]; if (s >= meta) return i; } return 255; };
  const negro = percentil(0.02), blanco = Math.max(negro + 30, percentil(0.8));
  const k = 255 / (blanco - negro);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    if (filtro === "gris") { const v = Math.max(0, Math.min(255, (gris[i] - negro) * k)); o[p] = o[p + 1] = o[p + 2] = v; }
    else for (let ch = 0; ch < 3; ch++) o[p + ch] = Math.max(0, Math.min(255, (o[p + ch] - negro) * k));
  }
}

// ---------------------------------------------------------------- fotos y hojas
/** Pública: añade una foto (bytes o Blob) a la pantalla de escaneo y detecta su contorno. La usará también la cámara. */
async function escanearAnadirFoto(foto, nombre) {
  if (!esc) escanearAbrir(false);
  const blob = foto instanceof Blob ? foto : new Blob([foto]);
  let bmp;
  try { bmp = await createImageBitmap(blob, { imageOrientation: "from-image" }); } catch (e) { bmp = await createImageBitmap(blob); }
  const e = Math.min(1, LADO_FUENTE_ESC / Math.max(bmp.width, bmp.height));
  const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * e); cv.height = Math.round(bmp.height * e);
  const cx = cv.getContext("2d", { alpha: false, willReadFrequently: true });
  cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(bmp, 0, 0, cv.width, cv.height);
  bmp.close && bmp.close();
  await cederEsc();
  if (!esc) { soltar(cv); return; }   // mientras tanto salió de la pantalla
  const hoja = { nombre: nombre || t("escHoja", esc.hojas.length + 1), fuente: cv, esq: detectarHoja(cv), filtro: "color", mini: "" };
  esc.hojas.push(hoja);
  await hacerMini(hoja);
  if (esc && esc.ed == null) pintarEscanear();
}
async function hacerMini(hoja) {
  try { const c = await enderezar(hoja, 160); hoja.mini = c.toDataURL("image/jpeg", 0.7); soltar(c); } catch (e) { hoja.mini = ""; }
}
function liberarHojaEsc(h) { if (h.fuente) soltar(h.fuente); h.fuente = null; }
const escanearAbierto = () => !!esc;

/** Abre la pantalla; con elegir=true pide ya las fotos. */
function escanearAbrir(elegir = true) {
  if (esc) esc.hojas.forEach(liberarHojaEsc);
  esc = { hojas: [], tam: "a4", ed: null };
  pintarEscanear();
  mostrar("escanear");
  if (elegir) elegirFotosEsc();
}
function escanearCerrar() { if (esc) esc.hojas.forEach(liberarHojaEsc); esc = null; mostrar("inicio"); }
/** Botón atrás: del editor a la lista; de la lista, fuera. Siempre true (lo ha usado). */
function escanearAtras() {
  if (esc && esc.ed != null) { cerrarEditorEsc(); return true; }
  escanearCerrar(); return true;
}

async function elegirFotosEsc() {
  if (!esc || escOcupado) return;
  let l;
  try { l = await Plataforma.elegirArchivos({ multiple: true, tipos: ["image/jpeg", "image/png", "image/webp", "image/tiff", "image/heic", "image/heif"] }); }
  catch (e) { aviso(t("errAbrir")); return; }
  if (!esc || !l || !l.length) return;
  escOcupado = true; ocupado(true);
  try {
    for (let k = 0; k < l.length; k++) {
      progreso(t("escProcesandoFoto", k + 1, l.length));
      try {
        const partes = await Imagenes.paraPdf(await leerRef(l[k]));   // imagenes.js: TIFF por páginas y HEIC a JPEG
        for (const bytes of partes) await escanearAnadirFoto(bytes);
      } catch (e) { aviso(e && e.message === "heicNo" ? t("heicNo") : t("crFalla", l[k].nombre)); }
    }
  } finally { escOcupado = false; ocupado(false); }
  if (esc && esc.ed == null) pintarEscanear();
}

// ---------------------------------------------------------------- pantalla: lista de hojas
function pintarEscanear() {
  if (!esc) return;
  $("esctitulo").textContent = t("escanear");
  const cuerpo = $("esccuerpo");
  let h = "";
  if (!esc.hojas.length) h += `<div class="vacio">${eh(t("escVacio"))}</div>`;
  else {
    h += `<div class="tarjeta" id="esclista">` + esc.hojas.map((it, i) =>
      `<div class="fila" data-i="${i}">` +
      `<button class="esc-ver" data-a="edita" aria-label="${eh(t("escAjustar"))}">` +
      (it.mini ? `<img class="esc-mini" src="${it.mini}" alt="">` : `<span class="esc-mini"></span>`) +
      `<span class="info"><span class="t">${eh(it.nombre)}</span><span class="s">${eh(t("esc_" + it.filtro))}</span></span></button>` +
      `<button class="mas" data-a="sube" aria-label="${eh(t("crSubir"))}"${i === 0 ? " disabled" : ""}>↑</button>` +
      `<button class="mas" data-a="baja" aria-label="${eh(t("crBajar"))}"${i === esc.hojas.length - 1 ? " disabled" : ""}>↓</button>` +
      `<button class="mas" data-a="quita" aria-label="${eh(t("crQuitar"))}">✕</button></div>`).join("") + `</div>`;
  }
  h += `<div class="tarjeta">${campoCv("esc-tam", "crTamPag", [["imagen", t("crComoImagen")], ["a4", "A4"], ["carta", t("crCarta")]], esc.tam)}</div>`;
  h += `<div class="org-fila"><button id="esc-mas">${eh(t("crAnadir"))}</button>` +
    `<button id="esc-hacer" class="primario"${esc.hojas.length ? "" : " disabled"}>${eh(t("escCrear"))}</button></div>`;
  cuerpo.innerHTML = h;
  cuerpo.querySelectorAll("#esclista .fila").forEach(f => f.querySelectorAll("button").forEach(b => {
    b.onclick = () => {
      const i = +f.dataset.i, a = b.dataset.a;
      if (a === "edita") { abrirEditorEsc(i); return; }
      if (a === "quita") { liberarHojaEsc(esc.hojas[i]); esc.hojas.splice(i, 1); }
      else { const j = i + (a === "sube" ? -1 : 1); [esc.hojas[i], esc.hojas[j]] = [esc.hojas[j], esc.hojas[i]]; }
      pintarEscanear();
    };
  }));
  $("esc-tam").onchange = () => { esc.tam = $("esc-tam").value; };
  $("esc-mas").onclick = elegirFotosEsc;
  $("esc-hacer").onclick = () => { contarUso("escanear"); crearPdfEscaneo(); };
}

// ---------------------------------------------------------------- editor de esquinas
function abrirEditorEsc(i) {
  esc.ed = i;
  const hoja = esc.hojas[i], cuerpo = $("esccuerpo");
  $("esctitulo").textContent = hoja.nombre;
  cuerpo.innerHTML =
    `<div class="esc-lienzo" id="esc-lienzo"><div class="esc-foto" id="esc-foto">` +
    `<svg class="esc-svg" id="esc-svg" viewBox="0 0 ${hoja.fuente.width} ${hoja.fuente.height}" preserveAspectRatio="none"><polygon id="esc-poli"/></svg>` +
    [0, 1, 2, 3].map(k => `<div class="esc-tir" data-k="${k}"></div>`).join("") + `</div></div>` +
    `<div class="tarjeta">${campoCv("esc-filtro", "escFiltro", [["color", t("esc_color")], ["gris", t("esc_gris")], ["bn", t("esc_bn")]], hoja.filtro)}</div>` +
    `<div class="org-fila"><button id="esc-girar">${eh(t("escGirar"))}</button><button id="esc-auto">${eh(t("escAuto"))}</button></div>` +
    `<div class="org-fila"><button id="esc-hecho" class="primario">${eh(t("escHecho"))}</button></div>`;
  const foto = $("esc-foto");
  foto.insertBefore(hoja.fuente, foto.firstChild);   // el propio lienzo de la foto hace de imagen (se devuelve al salir)
  hoja.fuente.className = "esc-img";
  ponerTiradores(hoja);
  $("esc-filtro").onchange = () => { hoja.filtro = $("esc-filtro").value; };
  $("esc-auto").onclick = () => { hoja.esq = detectarHoja(hoja.fuente); ponerTiradores(hoja); };
  $("esc-girar").onclick = () => { girarHojaEsc(hoja); };
  $("esc-hecho").onclick = () => cerrarEditorEsc();
  cuerpo.querySelectorAll(".esc-tir").forEach(t => enlazarTirador(t, hoja));
}
/** Coloca el polígono y los tiradores según las esquinas (en % de la foto). */
function ponerTiradores(hoja) {
  const W = hoja.fuente.width, H = hoja.fuente.height;
  $("esc-poli").setAttribute("points", hoja.esq.map(p => p.join(",")).join(" "));
  document.querySelectorAll(".esc-tir").forEach(t => {
    const p = hoja.esq[+t.dataset.k]; t.style.left = (p[0] / W * 100) + "%"; t.style.top = (p[1] / H * 100) + "%";
  });
}
function enlazarTirador(el, hoja) {
  el.onpointerdown = e => {
    e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add("arrastra");
    const k = +el.dataset.k;
    el.onpointermove = ev => {
      const r = hoja.fuente.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height));
      hoja.esq[k] = [x * hoja.fuente.width, y * hoja.fuente.height];
      ponerTiradores(hoja);
    };
    el.onpointerup = el.onpointercancel = () => { el.onpointermove = el.onpointerup = el.onpointercancel = null; el.classList.remove("arrastra"); };
  };
}
/** Gira la foto 90° a la derecha y lleva las esquinas con ella. */
function girarHojaEsc(hoja) {
  const f = hoja.fuente, n = document.createElement("canvas"); n.width = f.height; n.height = f.width;
  const cx = n.getContext("2d", { alpha: false, willReadFrequently: true });
  cx.translate(n.width, 0); cx.rotate(Math.PI / 2); cx.drawImage(f, 0, 0);
  const H = f.height;
  hoja.esq = ordenarEsquinas(hoja.esq.map(p => [H - p[1], p[0]]));
  const lienzo = $("esc-foto"); lienzo.replaceChild(n, f);
  soltar(f); n.className = "esc-img"; hoja.fuente = n;
  $("esc-svg").setAttribute("viewBox", `0 0 ${n.width} ${n.height}`);
  ponerTiradores(hoja);
}
async function cerrarEditorEsc() {
  const hoja = esc.hojas[esc.ed];
  hoja.fuente.remove();   // sale del DOM antes de repintar
  hoja.fuente.className = "";
  esc.ed = null; $("esctitulo").textContent = t("escanear");
  escOcupado = true; ocupado(true); progreso(t("escProcesando"));
  try { await hacerMini(hoja); } finally { escOcupado = false; ocupado(false); }
  if (esc && esc.ed == null) pintarEscanear();
}

// ---------------------------------------------------------------- crear el PDF
async function crearPdfEscaneo() {
  if (!esc || escOcupado) return;
  if (!esc.hojas.length) { aviso(t("crMinImg")); return; }
  escOcupado = true; ocupado(true);
  try {
    const imgs = [];
    for (let k = 0; k < esc.hojas.length; k++) {
      progreso(t("escHojaX", k + 1, esc.hojas.length));
      const hoja = esc.hojas[k], cv = await enderezar(hoja, LADO_SALIDA_ESC);
      let blob = await aBlob(cv, "image/jpeg", 0.85);
      if (hoja.filtro === "bn") { const png = await aBlob(cv, "image/png"); if (png && blob && png.size < blob.size) blob = png; }   // el blanco y negro suele pesar menos en PNG
      soltar(cv);
      if (!blob) throw new Error("img");
      imgs.push(await aBytesBlob(blob));
    }
    const bytes = await imagenesAPdf(imgs, { tam: esc.tam, margen: 0 }, (k, n) => progreso(t("cvPagX", k, n)));
    await guardarYAbrirCreado(t("escNombre") + ".pdf", bytes);
    if (esc && $("escanear").hidden) { esc.hojas.forEach(liberarHojaEsc); esc = null; }   // se abrió el PDF: se sueltan las fotos
  } catch (e) { aviso(t("cvError")); }
  finally { escOcupado = false; ocupado(false); }
}
