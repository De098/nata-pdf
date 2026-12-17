// Visor de PDF e imágenes con pdf.js (build «legacy», para WebView viejos).
// - Páginas seguidas con desplazamiento vertical, dibujadas PEREZOSAMENTE: las que caen hasta una pantalla por arriba
//   y por abajo; se liberan (canvas a 0 y capa de texto fuera) al alejarse más de 2,5 pantallas (margen para no
//   repintar al ir y volver), así un PDF de 300 páginas no revienta la memoria.
// - Fluidez: escuchas táctiles pasivas (el móvil desplaza sin esperar al JS), cada página se pinta aparte y se pone
//   entera al terminar, la capa de texto espera a que se pare el desplazamiento y al cambiar el zoom se queda la
//   imagen vieja estirada hasta que llega la nueva (sin parpadeo en blanco).
// - Zoom: pellizco (móvil), Ctrl+rueda y botones (PC). Nitidez según devicePixelRatio (con tope de píxeles por página).
// - Capa de texto de pdf.js: se puede seleccionar y copiar. Búsqueda en todo el documento con resalte.
// - pdf.js se carga con import() dinámico (así este archivo sigue siendo un script normal).
const Visor = (() => {
  const MARGEN = 12, HUECO = 10;            // px alrededor de las páginas y entre ellas
  const ZOOM_MIN = 0.1, ZOOM_MAX = 8;   // relativos a «página entera» (= 100 %)
  const MAX_PIXELES = 16e6;                  // tope de píxeles de un canvas (el móvil se quedaría sin memoria)
  const MINI_ANCHO = 120;                    // ancho de las miniaturas (PC)
  const BANDA_PX = 5e6;                      // por encima de estos píxeles de pantalla una página se pinta solo por TROZOS (lo visible y algo más)
  const BAJA_PX = 1.2e6;                     // una página pintada por trozos lleva debajo la página entera en baja calidad (con ese número de píxeles): al desplazarse deprisa no se ve el blanco
  const MINI_MAX_ALTO = 260;                 // alto máximo de una miniatura: una página muy alta (una imagen larga) no ocupa media columna

  let pdfjs = null;
  let cb = {};                               // llamadas hacia fuera: pagina(i, n), zoom(pct)
  let cont = null, lienzo = null, minis = null;
  let doc = null, modo = null, urlImagen = null;
  let P = [];                                // por página: {w, h, el, vivo, token, tarea, capa, txt, items, offs, mini}
  let zoom = 1, baseEsc = 1, escAncho = 1, tamAbrir = "ancho";
  let encogido = null, zoomAntes = 1;   // zoom puesto solo al abrir un panel (para no cortar la hoja) y el que había antes
  // hueco con el que se calculó la base y tamaño de la ventana en ese momento: si solo cambia el hueco por dentro
  // (panel de la columna derecha, miniaturas…) la hoja NO cambia de tamaño; se recalcula si cambia la ventana
  // (se mide por fuera, con la barra de desplazamiento: así que salga o se vaya la barra sí reajusta)
  let ref = { w: 0, h: 0, vw: 0, vh: 0 };
  let actual = 0, desde = 0, hasta = -1, pendiente = false;
  const LECTURA = 0.33;                      // la página «actual» es la que cruza esta línea (fracción del alto de la vista)
  let fijo = null;                           // ver fijar()
  let verGeom = 0;                           // sube cada vez que puede cambiar dónde están las páginas (las capas de Anotar se recolocan solo entonces)
  let cola = [], activos = 0;
  let tops = [], altoTotal = 0;
  let arriba = 12;                           // px por encima de la primera página: MARGEN + el hueco libre (ver recolocar)
  // Vista de libro: pliegos de dos páginas (desplazamiento vertical igual). filaTop[i] = arriba de la fila de la página i
  // (en una sola columna es tops[i]); tops[i] es dónde empieza de verdad la página (centrada en su fila).
  let libro = { on: false, portada: true, rtl: false }, filaTop = [], anchoCont = 0;
  const enLibro = () => libro.on && modo === "pdf" && P.length > 1;
  let busq = { token: 0, res: [], k: -1, texto: "" };
  let miniObs = null, miniCola = Promise.resolve();
  let ultimoScroll = 0;
  let anim = null;                           // animación de zoom de los botones: {raf, z}
  let gesto = null;                          // zoom en curso (pellizco, Ctrl+rueda o botones): ver abrirGesto()
  // pantallas por arriba/abajo: se pintan / se conservan. En modo ligero (equipo lento: ver ponerLigero) se pinta solo
  // media pantalla por delante y por detrás y se guarda menos (en 4 GB de memoria también ayuda)
  const pintarK = () => (ligero ? 0.5 : 1), guardarK = () => (ligero ? 1.5 : 2.5);
  // Modo ligero (equipos de 4 hilos o menos, o el interruptor «Equipo lento» de Ajustes): menos páginas por delante,
  // menos nitidez a zoom alto, miniaturas cuando el documento está quieto y sin animación de zoom
  let ligero = false;
  // páginas que se pintan a la vez: UNA. pdf.js tiene un solo hilo de trabajo, así que dos a la vez solo competían por él y por
  // el hilo de la ventana (medido en WebKitGTK con 2 núcleos lentos: menos tirones al desplazarse y nada peor en equipos buenos)
  const A_LA_VEZ = 1;
  // PC: las páginas ya pintadas se CONSERVAN aunque te alejes (hasta este tope de píxeles de lienzo, ~4 bytes cada uno: unos
  // 190 MB), y con el documento quieto se pintan por adelantado las de alrededor (ver adelantar). Un PDF escaneado a 600 ppp
  // (el Libro Blanco del i3: páginas de 4961×7016) tarda unos 4 s por página en el i3; antes, al alejarse más de 1,5 pantallas
  // la página se soltaba y al volver eran otros 4 s en blanco. En el móvil se queda como estaba (memoria más justa).
  const CACHE_PX = location.protocol === "tauri:" ? 48e6 : 0, ADELANTO_PAGS = 20;

  // pdf.js y su hilo de trabajo se cargan UNA vez para toda la app (visor, Anotar, Convertir, Comparar, EPUB, pestañas…).
  // Sin pasarle «worker», pdf.js arranca un hilo nuevo por cada documento (y vuelve a leer su programa de 1,4 MB): eso pasaba
  // al abrir, en cada trazo de Anotar, en cada cambio (recargar) y en cada herramienta. Con el hilo propio pasado en «worker»,
  // el destroy() de cada documento NO lo cierra (solo cierra los hilos que crea él mismo).
  let promesaPdfjs = null, hilo = null;
  function cargarPdfjs() {
    if (!promesaPdfjs) promesaPdfjs = (async () => {
      const m = await import("./vendor/pdfjs/pdf.min.mjs");
      if (!m.GlobalWorkerOptions.workerSrc) m.GlobalWorkerOptions.workerSrc = await urlWorkerPdfjs();
      pdfjs = m;
      return m;
    })().catch(e => { promesaPdfjs = null; throw e; });
    return promesaPdfjs;
  }
  /** El hilo compartido (se rehace si alguien lo cerrase). */
  function hiloPdfjs() {
    if (!hilo || hilo.destroyed) hilo = new pdfjs.PDFWorker({ name: "nata" });
    return hilo;
  }
  /** Lienzos auxiliares de pdf.js (ver opcionesPdfjs): como los suyos, pero al reutilizar uno se cambia por otro nuevo. */
  class FabricaLienzos {
    constructor({ ownerDocument = globalThis.document } = {}) { this.d = ownerDocument; }
    create(w, h) {
      if (w <= 0 || h <= 0) throw new Error("Invalid canvas size");
      const c = this.d.createElement("canvas"); c.width = w; c.height = h;
      return { canvas: c, context: c.getContext("2d", { willReadFrequently: true }) };
    }
    reset(cc, w, h) {
      if (cc.canvas) { cc.canvas.width = 0; cc.canvas.height = 0; }
      const n = this.create(w, h); cc.canvas = n.canvas; cc.context = n.context;
    }
    destroy(cc) {
      if (cc.canvas) { cc.canvas.width = 0; cc.canvas.height = 0; }
      cc.canvas = null; cc.context = null;
    }
  }
  /** PC de Linux/Mac: ¿las imágenes sin ImageBitmap (camino lento)? Solo hace falta con gráficas Intel antiguas como la del i3
   *  (ver opcionesPdfjs); lo dice la parte nativa (grafica_antigua en main.rs). Mientras no contesta, lo de la vez anterior y, la
   *  primera vez, por si acaso, sí. Una versión vieja de la parte nativa sin esa orden: también sí, como antes. */
  let sinBitmap = location.protocol === "tauri:";
  if (sinBitmap) {
    try { if (localStorage.getItem("nata.graficaAntigua") === "0") sinBitmap = false; } catch (e) { /* sin almacén: sí */ }
    try {
      window.__TAURI__.core.invoke("grafica_antigua").then(v => {
        sinBitmap = v !== false;
        try { localStorage.setItem("nata.graficaAntigua", sinBitmap ? "1" : "0"); } catch (e) { /* no pasa nada */ }
      }, () => { sinBitmap = true; });
    } catch (e) { /* sin Tauri: se queda */ }
  }
  /** Opciones de getDocument de toda la app (con el hilo compartido). Llamar después de cargarPdfjs(). */
  const opcionesPdfjs = (bytes, clave) => ({
    data: bytes, isEvalSupported: false, password: clave || undefined, worker: hiloPdfjs(),
    // PC de Linux/Mac (WebKit), dos cosas para que las imágenes salgan bien con la gráfica de por medio (10-dic, el i3: Intel
    // HD 4000, WebKitGTK 2.52; probado allí con las 83 págs. del Libro Blanco contra el mismo PDF pintado sin gráfica):
    // - un lienzo auxiliar NUEVO para cada imagen (FabricaLienzos): pdf.js reutiliza el mismo para las del mismo tamaño y
    //   WebKit pintaba la anterior («AE8» en los 8 rótulos AE1…AE8, «F2 F2 F4 F4…», párrafos que faltaban). Siempre: no cuesta;
    // - SOLO con gráficas Intel antiguas (sinBitmap), las imágenes NO van como ImageBitmap: uno ya pintado en una página salía
    //   mal en las siguientes (logos y marca de agua repetidos y fuera de sitio, títulos mordidos o aplastados). Ese camino
    //   es lento: cada página escaneada para la ventana el doble (17-dic, medido: 85 → 166 ms) y el desplazamiento da tirones.
    // El lienzo de la página sigue pintando con la gráfica (quitársela entera iba lento).
    // - y con el resto de gráficas, los JPEG los descomprime WebKit (JPEG_NATIVO): mucho más rápido que pdf.js.
    ...(location.protocol === "tauri:" ? { CanvasFactory: FabricaLienzos, ...(sinBitmap ? { isOffscreenCanvasSupported: false, isImageDecoderSupported: false } : { isImageDecoderSupported: true }) } : {}),
    cMapUrl: new URL("vendor/pdfjs/cmaps/", document.baseURI).href, cMapPacked: true,
    standardFontDataUrl: new URL("vendor/pdfjs/standard_fonts/", document.baseURI).href
  });
  window.cargarPdfjs = cargarPdfjs; window.opcionesPdfjs = opcionesPdfjs;
  /** Al arrancar, con la app parada: deja pdf.js y su hilo listos, así el primer PDF abre antes. */
  function precalentar() {
    const ya = () => cargarPdfjs().then(() => hiloPdfjs()).catch(() => { /* se reintenta al abrir */ });
    if (window.requestIdleCallback) requestIdleCallback(ya, { timeout: 3000 }); else setTimeout(ya, 800);
  }
  /** JPEG descomprimidos por WebKit (17-dic). pdf.js descomprime los JPEG con su propio código en JavaScript: una página escaneada
   *  a 600 ppp (4961×7016) le cuesta segundos en un portátil (en el i5, igual que el i7: ~56 s para pintar 47 páginas del Libro
   *  Blanco; al bajar deprisa las páginas tardaban 2-6 s en salir). pdf.js ya sabe usar un descompresor nativo si existe
   *  ImageDecoder (WebCodecs), que WebKit no tiene: aquí se le da uno hecho con createImageBitmap, que es lo único que pdf.js le
   *  pide (isTypeSupported, decode().image y close). Además sale YA REDUCIDO a JPEG_MAX_PX como mucho: si no, pdf.js lo reduce a
   *  mitades en el hilo de la ventana (35 → 9 → 2 Mpx) y cada página escaneada la paraba ~0,7 s en el i5. 12 Mpx son ~350 ppp en
   *  un A4: de sobra para leer, acercar y el OCR (que pinta a 300). Para eso pdf.js tiene que tomar el tamaño de la imagen nueva
   *  y no el del PDF (cambio de una línea al cargar su programa, en urlWorkerPdfjs; si en otra versión de pdf.js no estuviera, no
   *  se reduce). Solo JPEG; los que llevan EXIF se dejan a pdf.js (WebKit los giraría según su orientación, y en un PDF no
   *  cuenta), igual que si algo falla. Se enciende por documento con isImageDecoderSupported (opcionesPdfjs): no con gráficas
   *  antiguas, porque devuelve ImageBitmap. */
  const JPEG_MAX_PX = 12e6;
  const JPEG_NATIVO = `if (typeof ImageDecoder === "undefined" && typeof createImageBitmap === "function") {
  const MAX = self.NATA_JPEG_REDUCIR ? (self.NATA_JPEG_MAX || ${JPEG_MAX_PX}) : Infinity;
  // ancho y alto del JPEG (null si lleva EXIF o no se entiende: entonces lo hace pdf.js)
  const medir = d => { for (let i = 2; i + 9 < d.length && d[i] === 255;) { const m = d[i + 1];
    if (m === 0xE1 && d[i + 4] === 0x45 && d[i + 5] === 0x78 && d[i + 6] === 0x69 && d[i + 7] === 0x66) return null;
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { h: (d[i + 5] << 8) | d[i + 6], w: (d[i + 7] << 8) | d[i + 8] };
    if (m === 0xDA || m === 0xD9) return null; i += 2 + ((d[i + 2] << 8) | d[i + 3]); } return null; };
  globalThis.ImageDecoder = class {
    static isTypeSupported(t) { return Promise.resolve(t === "image/jpeg"); }
    constructor({ data, type }) {
      const t = type === "image/jpeg" ? medir(data) : null;
      if (!t || !(t.w > 0) || !(t.h > 0)) this.p = Promise.reject(new Error("no"));
      else {
        const k = Math.min(1, Math.sqrt(MAX / (t.w * t.h))), b = new Blob([data], { type });
        this.p = k < 1 ? createImageBitmap(b, { resizeWidth: Math.max(1, Math.round(t.w * k)), resizeHeight: Math.max(1, Math.round(t.h * k)), resizeQuality: "high" }) : createImageBitmap(b);
      }
      this.p.catch(() => {});
    }
    async decode() { return { image: await this.p }; }
    close() {}
  };
}
`;
  /** El programa del hilo de pdf.js con JPEG_NATIVO delante y su imagen tomada con el tamaño que de verdad tiene (ver JPEG_NATIVO). */
  function hiloConJpegNativo(programa) {
    const de = "return i?{data:null,width:e,height:t,bitmap:i,interpolate:this.interpolate}:null";
    const ok = programa.includes(de);
    if (ok) programa = programa.replace(de, "return i?{data:null,width:i.width||e,height:i.height||t,bitmap:i,interpolate:this.interpolate}:null");
    return `self.NATA_JPEG_REDUCIR = ${ok};\n` + JPEG_NATIVO + programa;
  }
  /** Dirección del worker de pdf.js. En el PC de Linux/Mac (Tauri sirve la web con su propio protocolo «tauri://») WebKit no siempre
   *  deja crear un worker desde ahí; pdf.js entonces se queda SIN worker y hace todo en el hilo de la ventana (imágenes lentísimas,
   *  miniaturas que no salen). Un worker creado desde un blob: sí funciona, así que ahí se descarga el script y se le da como blob.
   *  Si algo falla se usa la dirección de siempre (y pdf.js tiene su propio respaldo). */
  async function urlWorkerPdfjs() {
    const directa = new URL("vendor/pdfjs/pdf.worker.min.mjs", document.baseURI).href;
    if (location.protocol !== "tauri:") return directa;
    try {
      const r = await fetch(directa);
      if (!r.ok) return directa;
      return URL.createObjectURL(new Blob([hiloConJpegNativo(await r.text())], { type: "text/javascript" }));
    } catch (e) { return directa; }
  }
  window.urlWorkerPdfjs = urlWorkerPdfjs;   // convertir.js abre pdf.js aparte con el mismo worker
  // WebKitGTK (PC): sin aceleración fiable por GPU, los lienzos grandes son muy lentos; allí se pinta a menos resolución
  const SOFT = location.protocol === "tauri:";
  const DPR_MAX = SOFT ? 2 : 3;
  const esc = () => baseEsc * zoom;
  const opcionesDoc = opcionesPdfjs;

  // ---------------------------------------------------------------- inicio y apertura
  /** Enlaza el visor con la página: contenedor con scroll, lienzo (donde van las páginas) y columna de miniaturas. */
  function iniciar(o) {
    cont = o.contenedor; lienzo = o.lienzo; minis = o.miniaturas || null; cb = o.alCambiar || {};
    cont.addEventListener("scroll", () => { if (!empujando) { ultimoScroll = performance.now(); clearTimeout(tRevisar); tRevisar = setTimeout(revisarVisibles, 600); } if (!pendiente && !gesto) { pendiente = true; requestAnimationFrame(() => { pendiente = false; actualizar(); }); } }, { passive: true });
    gestos();
    if (minis) { let rafM = 0; minis.addEventListener("scroll", () => { if (!rafM) rafM = requestAnimationFrame(() => { rafM = 0; minisVisibles(); }); }, { passive: true }); }
    let anchoPrev = 0, altoPrev = 0, t = null, fx = null, cabia = false;
    new ResizeObserver(() => {
      verGeom++;
      const a = cont.clientWidth;
      if (!doc && modo !== "imagen") return;
      const h = cont.clientHeight, cambioAlto = h !== altoPrev; altoPrev = h;
      // solo cambió el alto (una barra que sale o se va, el teclado del móvil…): la hoja no cambia, pero sí el hueco libre
      // de arriba y abajo (centrada si cabe entera)
      if (a === 0 || a === anchoPrev) { if (a) { if (cambioAlto && P.length) recolocar(true); else actualizar(); } return; }
      // qué parte del documento estaba en el centro a lo ancho (0,5 si cabía entero): se mantiene en el centro
      if (fx == null && anchoPrev && P.length) {
        cabia = anchoCont + 2 * MARGEN <= anchoPrev + 1;   // las líneas se veían enteras de izquierda a derecha
        fx = cabia ? 0.5 : (cont.scrollLeft + anchoPrev / 2) / Math.max(1, anchoCont + 2 * MARGEN);
      }
      anchoPrev = a; clearTimeout(t); t = setTimeout(() => {
        calcularBase(); recolocar(true);
        // Abrir un panel (o estrechar la ventana) no cambia la hoja... salvo que entonces se corte: si antes se veía
        // entera a lo ancho, se encoge lo justo para seguir entera (en una pantalla vertical si no quedaba cortada por
        // los dos lados). Al volver a haber sitio recupera el tamaño de antes, si no se ha tocado el zoom entretanto.
        // Con zoom de cerca (ya cortada antes) se queda igual, centrada.
        const libre = cont.clientWidth - 2 * MARGEN;
        if (cabia && anchoCont > libre) {
          if (encogido == null || zoom !== encogido) zoomAntes = zoom;
          zoom = limitar(zoom * (libre - 2) / anchoCont); encogido = zoom; recolocar(true);
        } else if (encogido != null && zoom === encogido && zoomAntes > zoom) {
          zoom = limitar(Math.min(zoomAntes, zoom * (libre - 2) / anchoCont));
          encogido = zoom < zoomAntes ? zoom : null; recolocar(true);
        }
        if (fx != null) { const sobra = cont.scrollWidth - cont.clientWidth; if (sobra > 0) cont.scrollLeft = Math.max(0, Math.min(sobra, fx * cont.scrollWidth - cont.clientWidth / 2)); }
        fx = null;
      }, 120);
    }).observe(cont);
  }

  /** Tipo por los primeros bytes: pdf, jpg, png, webp, tiff, heic o null. */
  function tipoPorBytes(b) {
    if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "pdf";
    if (b[0] === 0xFF && b[1] === 0xD8) return "jpg";
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return "png";
    if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return "webp";
    // TIFF («II*\0» o «MM\0*») y HEIC/HEIF (caja «ftyp» con una marca de la familia): el visor no los pinta, los convierte imagenes.js antes
    if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2A && b[3] === 0) || (b[0] === 0x4D && b[1] === 0x4D && b[2] === 0 && b[3] === 0x2A)) return "tiff";
    if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70 && ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1", "heif"].includes(String.fromCharCode(b[8], b[9], b[10], b[11]))) return "heic";
    return null;
  }

  let cifradoPdf = false;   // el PDF abierto está cifrado (con contraseña o solo con permisos)
  /** Abre un PDF o una imagen. Devuelve {paginas, tipo, cifrado}. Lanza Error("clave") con clave "pdfClave" o "formato". */
  async function abrir(bytes, ajustes = {}) {
    cerrar(); cifradoPdf = false;
    const ret = ajustes.retenido && ajustes.retenido.doc && !ajustes.retenido.doc.destroyed ? ajustes.retenido : null;   // pestañas: el documento ya cargado de pdf.js
    tamAbrir = ajustes.tamAbrir || "ancho";
    const tipo = tipoPorBytes(bytes);
    if (!tipo || tipo === "tiff" || tipo === "heic") throw new Error("formato");
    if (tipo === "pdf" && ret) {
      doc = ret.doc; modo = "pdf"; cifradoPdf = ret.cifrado;
      P = ret.tam.map(t => ({ w: t.w, h: t.h }));
    } else if (tipo === "pdf") {
      await cargarPdfjs();
      try {
        doc = await pdfjs.getDocument(opcionesDoc(bytes, ajustes.clave)).promise;
      } catch (e) { throw new Error(e && e.name === "PasswordException" ? "pdfClave" : "formato"); }
      modo = "pdf";
      try { const md = await doc.getMetadata(); cifradoPdf = !!(md && md.info && md.info.EncryptFilterName); } catch (e) { cifradoPdf = false; }   // de verdad cifrado (no solo «/Encrypt» suelto)
      const p1 = await doc.getPage(1); const v = p1.getViewport({ scale: 1 });
      P = Array.from({ length: doc.numPages }, () => ({ w: v.width, h: v.height }));
      tamanosEnSegundoPlano();
    } else {
      modo = "imagen";
      urlImagen = URL.createObjectURL(new Blob([bytes], { type: "image/" + (tipo === "jpg" ? "jpeg" : tipo) }));
      const dim = await new Promise((ok, no) => { const im = new Image(); im.onload = () => ok({ w: im.naturalWidth, h: im.naturalHeight }); im.onerror = () => no(new Error("formato")); im.src = urlImagen; });
      P = [dim];
    }
    zoom = 1; actual = 0; encogido = null;
    crearMarcos();
    const anchoAntes = cont.clientWidth;
    calcularBase(); zoom = zoomInicial(); recolocar(false);
    // con las páginas puestas sale la barra de desplazamiento y el hueco encoge: se vuelve a encajar (si no, la hoja
    // quedaba unos px más ancha que el hueco, descentrada y con barra horizontal)
    if (cont.clientWidth !== anchoAntes) { calcularBase(); zoom = zoomInicial(); recolocar(false); }
    cont.scrollTop = arriba - MARGEN; cont.scrollLeft = 0;   // la hoja arriba (el hueco libre de encima queda para bajarla)
    crearMiniaturas();
    actualizar();
    cb.abierto && cb.abierto();
    return { paginas: P.length, tipo: modo === "pdf" ? "pdf" : "imagen", cifrado: modo === "pdf" && cifradoPdf };
  }

  /** Cambio de CONTENIDO de algunas páginas (una forma, un sello, texto, una anotación…) sin cambiar cuántas hay, su orden ni su tamaño.
   *  En vez de rehacerlo todo (cerrar, volver a abrir y pintar de cero, con parpadeo), se cambia el documento de pdf.js por el nuevo y
   *  solo se repintan, en segundo plano, las páginas indicadas: la imagen vieja se queda hasta que la nueva está lista y entonces se
   *  cambia el lienzo de golpe. Zoom, desplazamiento, búsqueda y el resto de páginas y miniaturas no se tocan.
   *  ajustes.paginas: índices que cambiaron (sin ellos, todas). Devuelve false si no se pudo (entonces hay que usar abrir).
   *  ajustes.diferir: el cambio solo AÑADE cosas que ya se ven con su vista previa (Anotar): las páginas ya pintadas NO se vuelven
   *  a pintar enteras (con imágenes grandes es lo más lento en un equipo flojo); la vista previa pasa a ser parte de la página
   *  (se va con ella) y solo se rehacen notas, enlaces y texto de los cuadros. La página se pinta de verdad, ya con lo nuevo
   *  dentro, la próxima vez que haga falta por otra cosa (zoom, alejarse y volver, deshacer…). */
  async function recargar(bytes, ajustes = {}) {
    if (modo !== "pdf" || !doc || !P.length) return false;
    let nuevo;
    try { nuevo = await pdfjs.getDocument(opcionesDoc(bytes)).promise; } catch (e) { return false; }
    if (nuevo.numPages !== P.length || modo !== "pdf") { try { nuevo.destroy(); } catch (e) { /* nada */ } return false; }
    const viejo = doc; doc = nuevo;
    const lista = ajustes.paginas && ajustes.paginas.length ? [...new Set(ajustes.paginas)].filter(i => P[i]) : P.map((_, i) => i);
    lista.forEach(i => {
      const p = P[i];
      p.norm = null; p.items = null; p.mk = null; p.mc = null;   // el texto de la búsqueda de esa página puede haber cambiado
      if (p.mini && p.mini.firstChild) miniCaducada(i);   // la miniatura nueva sustituirá a la vieja (sin prisa: ver miniCaducada)
      // fuera de la zona que se ve (o sin pintar): se pintará al volver a ella, ya con el contenido nuevo. Las vistas previas de
      // Anotar viven en su capa (no en la página) y liberar() no las quita: se quitan aquí para que no queden duplicadas.
      const quitarPrevias = () => lienzo.querySelectorAll(`.previa-edicion[data-pag="${i}"]`).forEach(x => x.remove());
      const soltar = () => { liberar(i); quitarPrevias(); };
      if (!p.vivo) { if (p.viejo || p.tarea) liberar(i); quitarPrevias(); return; }
      if (i < desde || i > hasta) { soltar(); return; }
      if (ajustes.diferir && !p.tarea && !p.viejo && !p.refrescar && p.el.querySelector(":scope > canvas") && diferir(i)) return;
      p.refrescar = true; p.rehacer = true;
      if (!cola.includes(i)) cola.push(i);
    });
    P.forEach((p, i) => { if (!lista.includes(i) && p.tarea) { /* una página sin cambios que se estaba pintando con el documento viejo */ liberar(i); } });
    actualizar();   // vuelve a poner en cola lo que se soltó y arranca el pintado
    setTimeout(() => { try { viejo.destroy(); } catch (e) { /* ya destruido */ } }, 1500);   // las tareas que aún tuviera en marcha acaban solas
    cb.abierto && cb.abierto(true);   // true: solo cambió el contenido (los paneles se rehacen sin prisa)
    return true;
  }

  /** recargar() con «diferir»: las vistas previas de la página i (en la capa de Anotar) se pasan a un SVG dentro de la propia
   *  página, encima del lienzo; se quitan cuando la página se pinta de nuevo (dibujar) o al liberarla (ya traerá lo nuevo).
   *  Sin vistas previas (se quitaron por un repintado entretanto) no se aplaza: devuelve false y se pinta como siempre. */
  function diferir(i) {
    const p = P[i];
    const previas = [...lienzo.querySelectorAll(`.previa-edicion[data-pag="${i}"]`)].filter(x => x.ownerSVGElement && !x.closest(".previa-pagina"));
    if (!previas.length) return false;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "previa-edicion previa-pagina");
    svg.setAttribute("viewBox", previas[0].ownerSVGElement.getAttribute("viewBox") || `0 0 ${p.pw} ${p.ph}`);
    svg.setAttribute("preserveAspectRatio", "none");
    previas.forEach(x => svg.appendChild(x));
    const lienzos = p.el.querySelectorAll(":scope > canvas");
    lienzos[lienzos.length - 1].after(svg);   // encima de la página pintada y debajo de la capa de texto (se puede seguir seleccionando)
    p.diferida = true;
    // notas, cuadros de texto y enlaces sí salen del documento nuevo (se pueden tocar y seleccionar ya)
    const mi = p.token, d = doc;
    d.getPage(i + 1).then(page => {
      if (!p.vivo || p.token !== mi || doc !== d) return;
      pintarNotas(page, page.getViewport({ scale: esc() }), p, mi, true);
    }).catch(() => {});
    return true;
  }

  /** Como cerrar() pero SIN destruir el documento de pdf.js: lo devuelve para volver a abrirlo al instante con
   *  abrir(bytes, { retenido }). Quien lo guarda debe llamar a destruirRetenido() cuando ya no lo necesite. Solo PDF; null si no. */
  function soltar() {
    if (modo !== "pdf" || !doc) return null;
    const h = { doc, cifrado: cifradoPdf, tam: P.map(p => ({ w: p.w, h: p.h })) };
    doc = null; cerrar();
    return h;
  }
  function destruirRetenido(h) { if (h && h.doc) { try { h.doc.destroy(); } catch (e) { /* ya destruido */ } h.doc = null; } }

  /** Libera todo: se llama al volver al inicio. */
  function cerrar() {
    fijo = null;
    if (anim) { cancelAnimationFrame(anim.raf); anim = null; }
    if (gesto) { clearTimeout(gesto.t); cancelAnimationFrame(gesto.raf); gesto = null; }
    if (lienzo) quitarPrevia();
    busq.token++; busq = { token: busq.token, res: [], k: -1, texto: "" };
    P.forEach((p, i) => { if (p.vivo) liberar(i); });
    if (miniObs) { miniObs.disconnect(); miniObs = null; }
    clearTimeout(minisReloj); minisPend.clear();
    if (lienzo) lienzo.replaceChildren();
    if (minis) minis.replaceChildren();
    if (doc) { doc.destroy(); doc = null; }
    if (urlImagen) { URL.revokeObjectURL(urlImagen); urlImagen = null; }
    P = []; modo = null; cola = []; tops = []; filaTop = []; desde = 0; hasta = -1;
  }

  /** Los PDF pueden mezclar tamaños de página: se leen en segundo plano y se recoloca sin saltos. */
  async function tamanosEnSegundoPlano() {
    const d = doc;
    for (let i = 1; i < P.length; i += 25) {
      let cambio = false;
      for (let j = i; j < Math.min(i + 25, P.length); j++) {
        try {
          const v = (await d.getPage(j + 1)).getViewport({ scale: 1 });
          if (doc !== d) return;
          if (P[j].w !== v.width || P[j].h !== v.height) { P[j].w = v.width; P[j].h = v.height; cambio = true; tamMini(j); }
        } catch (e) { return; }
      }
      // tocar el scroll a mitad de un deslizamiento lo frena en seco: solo si de verdad hay páginas de otro tamaño
      if (cambio) recolocar(true);
      await new Promise(r => setTimeout(r, 0));
    }
  }

  // ---------------------------------------------------------------- medidas
  function crearMarcos() {
    lienzo.replaceChildren();
    P.forEach((p, i) => {
      const el = document.createElement("div");
      el.className = "pagina"; el.dataset.n = i + 1;
      p.el = el; p.lejos = false; p.vivo = false; p.viejo = false; p.token = 0; p.gen = 0; p.tarea = null; p.capa = null; p.banda = false; p.region = null; p.refrescar = false; p.diferida = false;
    });
    montarMarcos();
  }
  /** Filas de la vista de libro: [[0], [1, 2], [3, 4]…] con la portada sola, [[0, 1], [2, 3]…] sin ella. */
  function filasLibro() {
    const f = []; let i = 0;
    if (libro.portada) { f.push([0]); i = 1; }
    for (; i < P.length; i += 2) f.push(i + 1 < P.length ? [i, i + 1] : [i]);
    return f;
  }
  /** Pone los marcos en el lienzo: seguidos (una columna) o en pliegos de dos. Lo que no son páginas (capas de
   *  Anotar, Enlaces…) se queda detrás tal cual. Los canvas ya pintados se mueven con su marco. */
  function montarMarcos() {
    const otros = [...lienzo.children].filter(e => !e.classList.contains("pagina") && !e.classList.contains("pliego"));
    const lib = enLibro(), nodos = [];
    lienzo.classList.toggle("libro", lib); lienzo.classList.toggle("libro-rtl", lib && libro.rtl);
    if (!lib) P.forEach(p => { p.el.classList.remove("izq", "der"); p.el.style.marginTop = ""; nodos.push(p.el); });
    else filasLibro().forEach((fila, k) => {
      const pl = document.createElement("div"); pl.className = "pliego";
      // la portada va en la columna de la derecha (como al abrir un libro); la última suelta, en la de la izquierda
      fila.forEach((i, j) => { const der = fila.length === 2 ? j === 1 : (libro.portada && k === 0); P[i].el.classList.toggle("der", der); P[i].el.classList.toggle("izq", !der); pl.appendChild(P[i].el); });
      nodos.push(pl);
    });
    lienzo.replaceChildren(...nodos, ...otros);
    verGeom++;
  }

  /** Escala base (zoom 1 = 100 %): SIEMPRE «página entera», elija lo que elija la persona; «ajustar al ancho» es otro zoom
   *  (escAncho / baseEsc, p. ej. 160 %). Así el 100 % es siempre el mismo y no cambia al pasar de un ajuste a otro.
   *  Se mide con el hueco de referencia, que solo se renueva si cambió la ventana (o con «forzar», al elegir el ajuste a mano). */
  function calcularBase(forzar) {
    if (!P.length) return;
    const w = cont.offsetWidth, h = cont.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    if (cont.clientWidth > 0 && (forzar || !ref.w || vw !== ref.vw || vh !== ref.vh)) ref = { w, h, vw, vh };
    // a lo ancho cuenta la barra vertical de ahora (y los bordes); a lo alto, SOLO los bordes: la barra horizontal va y
    // viene (sale un momento al abrir) y, si se restaba, el 100 % cambiaba al quitarse y la hoja acababa 26 px más ancha
    // que el hueco (descentrada y con barra horizontal)
    const barraV = w - cont.clientWidth, barraH = 2 * cont.clientTop;
    const aw = Math.max(100, (ref.w || w) - barraV - 2 * MARGEN), ah = Math.max(100, (ref.h || h) - barraH - 2 * MARGEN);
    const anchoMax = Math.max(...P.map(p => p.w));
    const porAncho = enLibro() ? (aw - HUECO - 2) / (2 * anchoMax) : aw / anchoMax;   // en libro, 2 px de holgura: al redondear las dos páginas no asoma la barra horizontal
    baseEsc = Math.min(porAncho, ah / P[0].h);
    escAncho = porAncho;   // «ajustar al ancho» y el doble toque
  }
  /** El zoom que toca según «Tamaño al abrir»: 1 (página entera) o el que deja las páginas a lo ancho. */
  const zoomInicial = () => (tamAbrir === "pagina" ? 1 : limitar(escAncho / baseEsc));

  /** Pone el tamaño de cada marco y calcula las posiciones. Con «conservar» mantiene lo que se ve arriba. */
  function recolocar(conservar, sinActualizar) {
    if (!P.length) return;
    let ancla = 0, frac = 0;
    if (fijo && (performance.now() > fijo.hasta || fijo.n !== P.length)) fijo = null;
    if (conservar && tops.length) { ancla = paginaEn(cont.scrollTop); frac = (cont.scrollTop - tops[ancla]) / Math.max(1, P[ancla].ph || 1); }
    const e = esc(); let y = 0;
    // las páginas se centran: si al ancho disponible le sobra un número impar de píxeles, la página queda a medio
    // píxel y se ve un poco borrosa. Se ajusta el ancho en 1 px para que el sobrante sea par.
    if (enLibro()) {
      // pliegos: dos columnas del ancho de la página más ancha, cada página pegada al lomo y centrada en su fila
      // (con margen entero, no con align-items, para que tops[] cuadre al píxel con lo que se ve)
      P.forEach(p => { p.pw = Math.max(1, Math.round(p.w * e)); p.ph = Math.max(1, Math.round(p.h * e)); });
      const col = Math.max(...P.map(p => p.pw)), libre = cont.clientWidth - 2 * MARGEN;
      let hueco = HUECO; if (libre > 2 * col + hueco + 1 && (libre - 2 * col - hueco) % 2) hueco += 1;   // sin medio píxel: nítido
      anchoCont = 2 * col + hueco;
      tops = new Array(P.length); filaTop = new Array(P.length);
      const pls = lienzo.querySelectorAll(":scope > .pliego");
      filasLibro().forEach((fila, k) => {
        const alto = Math.max(...fila.map(i => P[i].ph));
        if (pls[k]) { pls[k].style.gridTemplateColumns = col + "px " + col + "px"; pls[k].style.columnGap = hueco + "px"; }
        fila.forEach(i => {
          const p = P[i], m = (alto - p.ph) >> 1;
          p.el.style.width = p.pw + "px"; p.el.style.height = p.ph + "px"; p.el.style.marginTop = m + "px";
          p.el.style.setProperty("--scale-factor", e); p.el.style.setProperty("--total-scale-factor", e);
          tops[i] = y + m; filaTop[i] = y;
        });
        y += alto + HUECO;
      });
    } else {
      const ref = Math.max(cont.clientWidth - 2 * MARGEN, ...P.map(p => Math.round(p.w * e)));
      tops = P.map(p => {
        let w = Math.max(1, Math.round(p.w * e)); const h = Math.max(1, Math.round(p.h * e));
        if ((ref - w) % 2) w += 1;
        p.pw = w; p.ph = h;
        p.el.style.width = w + "px"; p.el.style.height = h + "px";
        p.el.style.setProperty("--scale-factor", e); p.el.style.setProperty("--total-scale-factor", e);
        const t = y; y += h + HUECO; return t;
      });
      filaTop = tops; anchoCont = Math.max(...P.map(p => p.pw));
    }
    // hueco libre arriba y abajo: si todo cabe en la pantalla (una imagen apaisada, por ejemplo) se centra en vertical;
    // si no cabe, se puede bajar la primera página (o subir la última) hasta un 40 % de la pantalla, para no tener que
    // mirar siempre el borde de arriba pegado al techo
    const alto = y - HUECO, sitio = ch => alto + 2 * MARGEN <= ch ? Math.floor((ch - alto - 2 * MARGEN) / 2) : Math.round(ch * 0.4);
    let ch = cont.clientHeight, libre = sitio(ch);
    lienzo.style.paddingTop = lienzo.style.paddingBottom = (MARGEN + libre) + "px";
    // con el relleno nuevo puede salir o irse una barra de desplazamiento y cambiar el alto útil: se mide otra vez
    if (cont.clientHeight !== ch) { ch = cont.clientHeight; libre = sitio(ch); lienzo.style.paddingTop = lienzo.style.paddingBottom = (MARGEN + libre) + "px"; }
    arriba = MARGEN + libre;
    for (let i = 0; i < tops.length; i++) { tops[i] += arriba; if (filaTop !== tops) filaTop[i] += arriba; }
    altoTotal = alto + 2 * arriba; verGeom++;
    if (conservar) {
      // justo tras fijar() (pantalla completa, presentación): se mantiene la línea de lectura, no el borde de arriba
      const y = fijo ? Math.max(0, tops[fijo.i] + fijo.f * P[fijo.i].ph - LECTURA * cont.clientHeight) : tops[ancla] + frac * P[ancla].ph;
      if (Math.abs(cont.scrollTop - y) >= 1) cont.scrollTop = y;
    }
    // si cambió la escala, lo dibujado ya no vale (pero la imagen vieja se queda estirada hasta que llegue la nueva)
    P.forEach((p, i) => { if (p.vivo && (p.escDibujada !== e || p.anchoDibujado !== p.pw)) caducar(i); });
    if (!sinActualizar) actualizar();
    cb.zoom && cb.zoom(Math.round(zoom * 100));
  }

  /** La ventana va a cambiar de tamaño (pantalla completa, presentación): durante «ms» los cambios de tamaño mantienen el punto
   *  del documento que está en la línea de lectura (la que decide la página «actual»), no el borde de arriba. Así, al agrandarse
   *  la hoja, la página en la que estás sigue siendo la misma al entrar y al salir. */
  function fijar(ms = 1500) {
    if (!P.length || !tops.length || !cont.clientHeight) { fijo = null; return; }
    const y = cont.scrollTop + LECTURA * cont.clientHeight, i = paginaEn(y);
    fijo = { i, f: (y - tops[i]) / Math.max(1, P[i].ph), hasta: performance.now() + ms, n: P.length };
  }

  /** Índice de la página que contiene la posición y (en px de scroll); en la vista de libro, la primera de su fila. */
  function paginaEn(y) {
    let a = 0, b = P.length - 1;
    while (a < b) { const m = (a + b + 1) >> 1; if (filaTop[m] <= y) a = m; else b = m - 1; }
    while (a > 0 && filaTop[a - 1] === filaTop[a]) a--;
    return a;
  }
  /** Última página de la fila de i (en una columna, la propia i). */
  function finFila(i) { while (i + 1 < P.length && filaTop[i + 1] === filaTop[i]) i++; return i; }

  // ---------------------------------------------------------------- dibujo perezoso
  function actualizar() {
    if (!P.length || !cont.clientHeight) return;
    const H = cont.clientHeight, y0 = cont.scrollTop, y1 = y0 + H;
    const kp = pintarK(), kg = guardarK();
    desde = paginaEn(Math.max(0, y0 - kp * H)); hasta = finFila(paginaEn(y1 + kp * H));
    const gDesde = paginaEn(Math.max(0, y0 - kg * H)), gHasta = finFila(paginaEn(y1 + kg * H));
    // la «actual» es la que cruza el primer tercio de la pantalla (la línea de lectura)
    const n = paginaEn(y0 + H * LECTURA);
    if (n !== actual || cb.primera !== true) { actual = n; cb.primera = true; cb.pagina && cb.pagina(actual, P.length); soltarMarca(); }
    cb.mover && cb.mover();
    const fuera = [];
    P.forEach((p, i) => {
      if (p.adelanto) return;   // se está pintando por adelantado: sigue (si hace falta sitio para lo que se ve, se para abajo)
      if (p.tarea && (i < desde || i > hasta)) liberar(i);   // se estaba pintando y ya salió de la zona: no gastar tiempo en ella
      else if ((p.vivo || p.viejo) && (i < gDesde || i > gHasta)) fuera.push(i);
    });
    conservar(fuera);
    // capas de texto (cientos de letras invisibles por página) de las páginas que quedan lejos: fuera (display: none). Con 25
    // páginas guardadas el i3 bajaba de ~45 a ~20 fotogramas por segundo al desplazarse aunque no se viesen; y solo escondidas
    // (visibility) WebKit las seguía colocando: cada página nueva tardaba el doble en pintarse (saltar 40 páginas: de 1,5 a
    // 3,9 s en el i3). Lo que mide en ellas se ocupa: resaltar quita «lejos» antes de medir, y la selección se vuelve a pintar
    // cuando una página vuelve a estar cerca (sin su capa no salía el azul).
    let volvio = false;
    P.forEach((p, i) => { const l = i < desde || i > hasta; if (!!p.lejos !== l) { p.lejos = l; p.el.classList.toggle("lejos", l); if (!l) volvio = true; } });
    if (volvio && !pintaPend) { const s = window.getSelection(); if (s && s.rangeCount && !s.isCollapsed) pintaPend = requestAnimationFrame(pintarSeleccion); }
    for (let i = desde; i <= hasta; i++) {
      const p = P[i];
      verBaja(p, i);
      if (!p.vivo) { if (!cola.includes(i)) cola.push(i); }
      // página pintada por trozos y lo que se ve (o está a punto de verse) ya no cabe en el trozo: se repinta el trozo
      else if (p.banda && !p.viejo && !p.tarea && !p.refrescar && !cubierta(p, i)) { p.refrescar = true; if (!cola.includes(i)) cola.push(i); }
    }
    cola.sort((x, y) => Math.abs(x - actual) - Math.abs(y - actual));
    // lo que se ve espera a una página que se estaba pintando por adelantado: se para (lo que se ve va primero)
    if (cola.length && activos) P.forEach((p, i) => { if (p.adelanto && p.vivo && i !== actual && (i < desde || i > hasta)) liberar(i); });
    bombear();
    programarAdelanto();
  }
  /** Páginas pintadas que quedan fuera de la zona de guardar: las más cercanas a la actual se conservan mientras quepan en
   *  CACHE_PX; el resto (y las que no sirven: estiradas de otra escala, por trozos o a medio pintar) se sueltan. */
  function conservar(fuera) {
    if (!fuera.length) return;
    fuera.sort((x, y) => Math.abs(x - actual) - Math.abs(y - actual));
    let px = 0;
    for (const i of fuera) {
      const p = P[i];
      if (CACHE_PX && p.vivo && !p.viejo && !p.banda && !p.tarea && !p.refrescar && p.px && px + p.px <= CACHE_PX && Math.abs(i - actual) <= ADELANTO_PAGS * 2) px += p.px;
      else liberar(i);
    }
  }

  /** Con el documento quieto y nada que pintar a la vista, se pinta UNA página más alrededor de la actual (primero las de
   *  abajo, que es hacia donde se suele leer), hasta ADELANTO_PAGS por cada lado o hasta llenar CACHE_PX. Así, al volver
   *  atrás o avanzar deprisa, la página ya está. Si mientras tanto hace falta una de las que se ven, se para (actualizar). */
  let tAdelanto = 0;
  function programarAdelanto() {
    if (!CACHE_PX || tAdelanto) return;
    tAdelanto = setTimeout(adelantar, 350);
  }
  function adelantar() {
    tAdelanto = 0;
    if (!CACHE_PX || modo !== "pdf" || !doc || !P.length || !cont.clientHeight || !cont.offsetParent) return;
    if (gesto || anim || activos || cola.length || foto || document.hidden) { programarAdelanto(); return; }
    const espera = 600 - (performance.now() - ultimoScroll);   // que lleve un rato quieto: si salta enseguida, no tiene que esperar a una adelantada
    if (espera > 0) { tAdelanto = setTimeout(adelantar, espera + 20); return; }
    let px = 0;
    P.forEach(p => { if (p.vivo && p.px) px += p.px; });
    const f = Math.min(window.devicePixelRatio || 1, ligero ? 1.5 : DPR_MAX);
    for (let d = 1; d <= ADELANTO_PAGS; d++) {
      for (const i of [actual + d, actual - d]) {
        const p = P[i];
        if (!p || p.vivo || p.viejo || p.tarea || (p.fallos || 0) > 2) continue;
        const est = Math.round(p.pw * f) * Math.round(p.ph * f);
        if (est > (ligero ? BANDA_PX / 2 : BANDA_PX)) return;   // zoom alto (por trozos): no se adelanta nada
        if (px + est > CACHE_PX) return;
        p.adelanto = true; activos++;
        dibujar(i, false, false).catch(() => {}).finally(() => { p.adelanto = false; activos--; bombear(); programarAdelanto(); });
        return;
      }
    }
  }

  function bombear() {
    while (!gesto && activos < A_LA_VEZ && cola.length) {
      const i = cola.shift(), p = P[i];
      if (i < desde || i > hasta || (p.vivo && !p.refrescar)) continue;
      activos++;
      const rehacer = p.rehacer; p.rehacer = false;
      dibujar(i, p.vivo && p.refrescar, rehacer).catch(() => {}).finally(() => { activos--; bombear(); });
    }
  }

  /** Parte de la página i (en px de CSS, coordenadas de la página) que cae dentro de la ventana ensanchada kv veces
   *  su alto por arriba y por abajo y kh veces su ancho por los lados. Puede salir vacía (w o h <= 0). */
  function trozoVisible(i, kv, kh) {
    const p = P[i], H = cont.clientHeight, W = cont.clientWidth;
    const izq = p.el.offsetLeft, arr = tops[i];
    const x0 = Math.max(0, Math.floor(cont.scrollLeft - kh * W - izq)), x1 = Math.min(p.pw, Math.ceil(cont.scrollLeft + W + kh * W - izq));
    const y0 = Math.max(0, Math.floor(cont.scrollTop - kv * H - arr)), y1 = Math.min(p.ph, Math.ceil(cont.scrollTop + H + kv * H - arr));
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  /** El fondo en baja calidad (escalado a toda la página) cuesta mucho de pintar en cada fotograma sin gráfica (WebKitGTK:
   *  de 59 a 42 fotogramas por segundo a 1920×1080): se esconde mientras el trozo bueno cubra todo lo que se ve. */
  function verBaja(p, i) {
    const b = p.el.querySelector(":scope > canvas.baja"); if (!b) return;
    let tapada = false;
    if (p.banda && p.region && !p.viejo) {
      const n = trozoVisible(i, 0, 0), r = p.region;
      tapada = n.w <= 0 || n.h <= 0 || (n.x >= r.x && n.y >= r.y && n.x + n.w <= r.x + r.w && n.y + n.h <= r.y + r.h);
    }
    const v = tapada ? "hidden" : "";
    if (b.style.visibility !== v) b.style.visibility = v;
  }
  /** ¿El trozo pintado de la página i cubre lo que se ve ahora (con un pequeño margen)? */
  function cubierta(p, i) {
    if (!p.region) return true;
    const n = trozoVisible(i, 0.25, 0.15), r = p.region;
    if (n.w <= 0 || n.h <= 0) return true;
    return n.x >= r.x && n.y >= r.y && n.x + n.w <= r.x + r.w && n.y + n.h <= r.y + r.h;
  }

  /** Pinta la página i. Si falla por algo que no sea una cancelación nuestra (WebKit sin memoria para otro lienzo, el hilo de pdf.js
   *  ocupado o cerrado…), la página NO se queda «pintada» en blanco para siempre: se marca sin pintar y se reintenta en un momento. */
  async function dibujar(i, refrescar, rehacer) {
    const p = P[i];
    p.dibujando = true;
    try { await dibujarYa(i, refrescar, rehacer); }
    catch (er) {
      p.tarea = null;
      if (!p.vivo) return;
      if (!refrescar || !p.el.querySelector(":scope > canvas")) { p.vivo = false; p.token++; }   // sin nada que enseñar: a la cola otra vez
      p.fallos = (p.fallos || 0) + 1;
      if (p.fallos <= 6) setTimeout(() => { if (P[i] === p) actualizar(); }, 150 * p.fallos);
    } finally { p.dibujando = false; }
  }
  /** Al pararse el desplazamiento: ninguna página a la vista se queda en blanco. Si alguna figura como pintada pero no tiene
   *  lienzo ni se está pintando (un pintado perdido al saltar deprisa con Re/Av Pág), vuelve a la cola. */
  let tRevisar = 0;
  /** WebKitGTK con gráfica (el i7, Intel UHD 620 en GNOME Wayland): una página que se termina de pintar justo después de
   *  desplazarse deprisa a veces no sale en pantalla (el compositor no se entera del lienzo nuevo) hasta el siguiente
   *  desplazamiento o zoom. Cuando el desplazamiento lleva un rato quieto se da un empujón de 1 px y vuelta: lo mismo que
   *  arreglaba moviendo un poco la rueda, pero sin que se note. Solo en el PC y solo poco después de desplazarse. */
  let tEmpujon = 0, empujando = false;
  function empujar() {
    if (!SOFT || tEmpujon || performance.now() - ultimoScroll > 3000) return;
    const mira = () => {
      const r = 200 - (performance.now() - ultimoScroll);
      if (r > 0) { tEmpujon = setTimeout(mira, r + 10); return; }
      tEmpujon = 0;
      if (gesto || anim || !P.length || !cont.clientHeight) return;
      const y = cont.scrollTop, d = y >= cont.scrollHeight - cont.clientHeight - 1 ? -1 : 1;
      if (y + d < 0) return;   // no hay sitio para moverse: todo cabe
      empujando = true; cont.scrollTop = y + d;
      requestAnimationFrame(() => { if (Math.abs(cont.scrollTop - (y + d)) < 0.5) cont.scrollTop = y; requestAnimationFrame(() => { empujando = false; }); });
    };
    tEmpujon = setTimeout(mira, 60);
  }
  function revisarVisibles() {
    tRevisar = 0;
    if (!P.length || !cont.clientHeight || gesto || modo !== "pdf") return;
    const a = paginaEn(cont.scrollTop), b = finFila(paginaEn(cont.scrollTop + cont.clientHeight));
    let algo = false;
    for (let i = a; i <= b; i++) {
      const p = P[i];
      if (p.vivo && !p.dibujando && !p.tarea && !p.refrescar && !p.el.querySelector(":scope > canvas:not(.baja)")) { p.vivo = false; p.token++; algo = true; }
    }
    if (algo) actualizar();
  }
  async function dibujarYa(i, refrescar, rehacer) {
    const p = P[i]; if (!refrescar) p.vivo = true;
    if (p.diferida && modo === "pdf") rehacer = true;   // tenía vistas previas de un cambio aplazado: se quitan al poner lo nuevo
    p.refrescar = false;
    const mi = refrescar ? p.token : ++p.token, mg = ++p.gen, e = esc(); p.escDibujada = e; p.anchoDibujado = p.pw;
    if (modo === "imagen") {
      const im = new Image(); im.decoding = "async"; im.src = urlImagen; im.draggable = false; im.alt = "";   // decodificar fuera del hilo principal
      p.el.replaceChildren(im); return;
    }
    const page = await doc.getPage(i + 1);
    if (!p.vivo || p.token !== mi || p.gen !== mg) return;
    const vp = page.getViewport({ scale: e });
    let f = Math.min(window.devicePixelRatio || 1, ligero ? 1.5 : DPR_MAX);
    // modo ligero a zoom alto (más de 2 veces el ancho): letra algo menos nítida a cambio de pintar la mitad de píxeles
    if (ligero && e > escAncho * 2) f *= 0.7;
    // páginas enormes (zoom alto): solo se pinta el trozo que se ve y un margen, no los millones de píxeles de toda la página
    const banda = p.pw * f * p.ph * f > (ligero ? BANDA_PX / 2 : BANDA_PX);
    let r = { x: 0, y: 0, w: p.pw, h: p.ph };
    if (banda) {
      r = trozoVisible(i, 0.8, 0.4);
      if (r.w <= 0 || r.h <= 0) r = { x: 0, y: 0, w: Math.min(p.pw, cont.clientWidth), h: Math.min(p.ph, cont.clientHeight) };
      r.w = Math.max(1, r.w); r.h = Math.max(1, r.h);
    }
    const maxPx = ligero ? MAX_PIXELES / 3 : MAX_PIXELES;
    while (f > 0.5 && r.w * f * r.h * f > maxPx) f -= 0.25;
    // se pinta en un canvas fuera de la página y se pone entero al acabar (sin ver media página ni un hueco en blanco).
    // El canvas mide justo el marco × píxeles de pantalla: así no se reescala al mostrarlo y el texto sale nítido.
    const cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(r.w * f)); cv.height = Math.max(1, Math.round(r.h * f));
    const sx = banda ? p.pw * f / vp.width : cv.width / vp.width, sy = banda ? p.ph * f / vp.height : cv.height / vp.height;
    p.tarea = page.render({ canvasContext: cv.getContext("2d", { alpha: false }), viewport: vp, transform: [sx, 0, 0, sy, -r.x * f, -r.y * f], background: "#fff" });
    try { await p.tarea.promise; }
    catch (er) { cv.width = 0; cv.height = 0; if (p.vivo && p.token === mi && p.gen === mg) throw er; return; }   // cancelada al liberar: nada; si no, se reintenta
    if (!p.vivo || p.token !== mi || p.gen !== mg) { cv.width = 0; cv.height = 0; return; }
    p.tarea = null; p.fallos = 0;
    if (banda) {
      // en porcentajes: si la página cambia de tamaño (zoom) el trozo viejo se estira con ella hasta que llegue el nuevo
      cv.className = "banda";
      Object.assign(cv.style, { left: 100 * r.x / p.pw + "%", top: 100 * r.y / p.ph + "%", width: 100 * r.w / p.pw + "%", height: 100 * r.h / p.ph + "%" });
    }
    p.el.querySelectorAll(":scope > canvas:not(.baja), :scope > img").forEach(c => { if (c.tagName === "CANVAS") { c.width = 0; c.height = 0; } c.remove(); });
    const baja = p.el.querySelector(":scope > canvas.baja");
    if (baja) baja.after(cv); else p.el.prepend(cv);   // el fondo en baja calidad queda siempre debajo del trozo bueno
    p.viejo = false; p.banda = banda; p.region = banda ? r : null; p.px = cv.width * cv.height;
    // página entera pintada: lo que pdf.js tiene preparado para dibujarla (las imágenes ya descodificadas: 140 MB una página
    // escaneada a 600 ppp) ya no hace falta. Si se pinta por trozos se queda: cada trozo nuevo lo vuelve a usar.
    if (!banda) page.cleanup();
    verBaja(p, i); empujar();
    if (banda && (!baja || rehacer)) fondoBaja(i, page, mi);
    else if (!banda && baja) { baja.width = 0; baja.height = 0; baja.remove(); }   // ya cabe entera: no hace falta
    if (rehacer) {   // recargar(): el contenido de la página cambió; se quitan las capas viejas (texto, notas, enlaces y las vistas previas de lo recién puesto)
      p.diferida = false;
      if (p.capa) { try { p.capa.cancel(); } catch (er) { /* ya terminada */ } p.capa = null; }
      p.el.querySelectorAll(":scope > .textLayer, :scope > .sel-pintada, :scope > .resalte-pintado, :scope > .nota-pdf, :scope > .texto-anot, :scope > .enlace-pdf, :scope > .previa-edicion").forEach(x => x.remove());
      lienzo.querySelectorAll(`.previa-edicion[data-pag="${i}"]`).forEach(x => x.remove());   // formas y trazos de Anotar (viven en su capa, no en la página)
      capaTexto(i, page, vp, e, mi);
    // la capa de texto son cientos de elementos: se monta cuando se para el desplazamiento (sin ocupar el hueco de pintado)
    } else if (!refrescar) capaTexto(i, page, vp, e, mi);
  }

  /** Página pintada por trozos: debajo del trozo bueno se pone la página ENTERA a poca resolución, que se ve (borrosa) mientras
   *  llega el trozo nuevo al desplazarse deprisa. «cambiar»: ya había uno (el contenido cambió): el nuevo lo sustituye al estar listo. */
  async function fondoBaja(i, page, mi) {
    const p = P[i];
    const v1 = page.getViewport({ scale: 1 });
    const k = Math.min(esc(), Math.sqrt(BAJA_PX / (v1.width * v1.height))), vp = page.getViewport({ scale: k });
    const cv = document.createElement("canvas"); cv.className = "baja";
    cv.width = Math.max(1, Math.round(vp.width)); cv.height = Math.max(1, Math.round(vp.height));
    try { await page.render({ canvasContext: cv.getContext("2d", { alpha: false }), viewport: vp, background: "#fff" }).promise; }
    catch (er) { cv.width = 0; cv.height = 0; return; }
    if (!p.vivo || p.token !== mi || !p.banda) { cv.width = 0; cv.height = 0; return; }   // mientras tanto se liberó o ya cabe entera
    p.el.querySelectorAll(":scope > canvas.baja").forEach(c => { c.width = 0; c.height = 0; c.remove(); });
    p.el.prepend(cv); verBaja(p, i); empujar();
  }

  async function capaTexto(i, page, vp, e, mi) {
    const p = P[i];
    await quieto();
    if (!p.vivo || p.token !== mi) return;
    // capa de texto (seleccionar y copiar, y resalte de la búsqueda)
    const div = document.createElement("div");
    div.className = "textLayer"; div.style.setProperty("--scale-factor", e); div.style.setProperty("--total-scale-factor", e);
    p.el.appendChild(div);
    try {
      const contenido = await page.getTextContent();
      if (!p.vivo || p.token !== mi) { div.remove(); return; }
      letraDelPdf(contenido);
      const capa = new pdfjs.TextLayer({ textContentSource: contenido, container: div, viewport: vp });
      p.capa = capa; await capa.render();
      // página pintada por adelantado: su capa está escondida («lejos») y así todo mide cero; se enseña lo justo para medirla
      if (p.lejos) p.el.classList.remove("lejos");
      rellenarHuecosTexto(capa.textDivs);
      if (p.lejos) p.el.classList.add("lejos");
      // «fin de contenido» (como el visor de pdf.js): al arrastrar por zonas en blanco la selección no salta al final de la hoja
      const fin = document.createElement("div"); fin.className = "endOfContent"; div.appendChild(fin);
      if (p.vivo && p.token === mi) resaltar(i);
    } catch (er) { /* sin texto: no pasa nada */ }
    if (p.vivo && p.token === mi) pintarNotas(page, vp, p, mi);
  }

  /** La capa de texto de pdf.js mide cada trozo con una letra del sistema y luego lo estira hasta la anchura que dice el PDF.
   *  En un trozo largo (una línea justificada entera) cada letra mide distinto que en el PDF y lo de en medio sale corrido:
   *  el amarillo de la búsqueda empezaba antes de la palabra o se dejaba la última letra (el i3 tiene pocas letras
   *  instaladas y se notaba mucho). Al pintar la página, pdf.js ya ha cargado en el navegador la letra que trae el PDF
   *  (con el nombre fontName): si con ella los trozos miden lo que dice el PDF mejor que con la del sistema, se usa esa, con
   *  la del sistema de respaldo. Si no está cargada o mide peor (PDF con letras raras), se queda como estaba. */
  function letraDelPdf(tc) {
    if (!tc || !tc.styles || !tc.items || !document.fonts) return;
    const cargadas = new Set();
    document.fonts.forEach(f => { if (f.status === "loaded") cargadas.add(f.family.replace(/^["']|["']$/g, "")); });
    if (!cargadas.size) return;
    const ctx = (letraDelPdf.cv ||= document.createElement("canvas")).getContext("2d");
    const error = (fam, trozos) => {   // la mediana de cuánto se aleja cada trozo de su anchura en el PDF
      ctx.font = `100px ${fam}`;
      const e = trozos.map(([s, ancho, tam]) => { const w = ctx.measureText(s).width * tam / 100; return w > 0 ? Math.abs(Math.log(ancho / w)) : 9; });
      return e.sort((a, b) => a - b)[e.length >> 1];
    };
    for (const [nombre, st] of Object.entries(tc.styles)) {
      if (!cargadas.has(nombre) || st.vertical) continue;
      const trozos = [];
      for (const it of tc.items) {
        if (it.fontName !== nombre || !it.str || it.str.trim().length < 3) continue;
        const t = it.transform, tam = Math.hypot(t[2], t[3]);
        if (Math.abs(t[1]) > 1e-3 || Math.abs(t[2]) > 1e-3 || !(tam > 0) || !(it.width > 0)) continue;   // solo texto recto
        trozos.push([it.str, it.width, tam]);
        if (trozos.length >= 40) break;
      }
      if (!trozos.length) continue;
      const propia = `"${nombre}", ${st.fontFamily}`;
      if (error(propia, trozos) < error(st.fontFamily, trozos)) st.fontFamily = propia;
    }
  }

  /** Aun con la letra del PDF, en las líneas justificadas el hueco de más va unas veces entre letras y otras entre palabras,
   *  y pdf.js lo reparte por igual: el amarillo puede quedar medio carácter corrido. Por eso sus dos bordes se arriman a la
   *  tinta de verdad del dibujo de la página: «caja» en coordenadas de la página; «ini»/«fin»: qué hay antes y después de lo
   *  encontrado (espacio = borde de palabra, se busca un hueco ancho; otra cosa = un hueco de al menos 1 píxel). */
  function arrimarATinta(p, rp, k, caja, ini, fin) {
    const h = caja.b - caja.t; if (!(h > 2)) return;
    const t = caja.t + h * 0.2, b = caja.b - h * 0.2, x0 = caja.l - h * 0.7, x1 = caja.r + h * 0.7;
    // el canvas que tiene dibujado ese trozo (el bueno; si no, el de baja calidad)
    const cvs = [...p.el.querySelectorAll(":scope > canvas")].filter(c => c.width > 0).sort((a, c) => a.classList.contains("baja") - c.classList.contains("baja"));
    for (const cv of cvs) {
      const cr = cv.getBoundingClientRect(); if (!(cr.width > 0)) continue;
      const sx = cv.width / cr.width, sy = cv.height / cr.height;
      const X0 = Math.round((rp.left + x0 * k - cr.left) * sx), X1 = Math.round((rp.left + x1 * k - cr.left) * sx);
      const Y0 = Math.round((rp.top + t * k - cr.top) * sy), Y1 = Math.round((rp.top + b * k - cr.top) * sy);
      if (X0 < 0 || Y0 < 0 || X1 > cv.width || Y1 > cv.height || X1 - X0 < 4 || Y1 - Y0 < 1) continue;   // no lo tiene entero
      let px;
      try { px = cv.getContext("2d").getImageData(X0, Y0, X1 - X0, Y1 - Y0).data; } catch (er) { return; }
      const W = X1 - X0, H = Y1 - Y0, lum = new Float32Array(W * H);
      for (let n = 0; n < W * H; n++) lum[n] = px[4 * n] * 0.3 + px[4 * n + 1] * 0.59 + px[4 * n + 2] * 0.11;
      const fondo = Float32Array.from(lum).sort()[(W * H) >> 1];   // lo que más hay es el fondo (blanco o el color del recuadro)
      const tinta = new Uint8Array(W);
      for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if (Math.abs(lum[y * W + x] - fondo) > 70) { tinta[x] = 1; break; }
      const aPag = X => ((X0 + X) / sx + cr.left - rp.left) / k;   // columna del canvas → x de la página
      const deP = x => (rp.left + x * k - cr.left) * sx - X0;      // x de la página → columna del canvas
      const ancho = Math.max(2, Math.round(h * 0.14 * k * sx)), margen = h * 0.06, maxMover = h * 0.6 * k * sx;
      const limpio = (a, z) => { if (a < 0 || z >= W) return false; for (let x = a; x <= z; x++) if (tinta[x]) return false; return true; };
      const cerca = (obj, vale) => { let mejor = -1; for (let x = 0; x < W; x++) if (vale(x) && (mejor < 0 || Math.abs(x - obj) < Math.abs(mejor - obj))) mejor = x; return mejor >= 0 && Math.abs(mejor - obj) <= maxMover ? mejor : -1; };
      const gi = ini === " " || !ini ? ancho : 1, gf = fin === " " || !fin ? ancho : 1;
      const xi = ini === null ? -1 : cerca(deP(caja.l), x => tinta[x] && limpio(x - gi, x - 1));
      const xf = fin === null ? -1 : cerca(deP(caja.r), x => tinta[x] && limpio(x + 1, x + gf));
      const l = xi >= 0 ? aPag(xi) - margen : caja.l, r = xf >= 0 ? aPag(xf + 1) + margen : caja.r;
      if (r - l > (caja.r - caja.l) * 0.4) { caja.l = l; caja.r = r; }
      return;
    }
  }

  /** La selección de pdf.js sale a trozos (huecos entre palabras y entre negrita y normal) porque cada span pinta solo su texto.
   *  El texto es transparente, así que se ensancha cada span hasta tocar al siguiente de su misma línea (solo se estira su escala
   *  horizontal, no cambia la posición ni lo que se copia). Primero se mide todo y luego se escribe, para no forzar el diseño por span. */
  function rellenarHuecosTexto(spans) {
    if (!spans || spans.length < 2) return;
    const r = spans.map(s => (s.isConnected && s.textContent ? s.getBoundingClientRect() : null));
    const cambios = [];
    for (let k = 0; k < spans.length - 1; k++) {
      const a = r[k], b = r[k + 1];
      if (!a || !b || a.width < 1 || a.height < 1) continue;
      const solape = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (solape < Math.min(a.height, b.height) * 0.6) continue;   // otra línea
      const hueco = b.left - a.right;
      if (hueco > 0.2 && hueco < a.height * 1.5) cambios.push([spans[k], (a.width + hueco) / a.width]);
    }
    cambios.forEach(([s, f]) => { s.style.transform = (s.style.transform ? s.style.transform + " " : "") + `scaleX(${f.toFixed(4)})`; });
  }

  /* ---- Selección de texto pintada por renglones ----
   * El azul del navegador va span a span: cada trozo con su altura (negrita, otra letra), rayas más oscuras donde dos se pisan
   * (es semitransparente) y huecos donde no llegan. Se esconde ese azul (CSS) y se pinta aquí: un rectángulo por renglón,
   * todos de la misma altura, y los renglones seguidos se juntan sin raya ni hueco entre ellos (como un procesador de textos).
   * Además, mientras se arrastra, el «fin de contenido» se mueve detrás del span donde está el extremo de la selección
   * (el mismo truco del visor de pdf.js): así, al pasar por blanco entre renglones o al margen, no se marca media hoja de golpe. */
  let rangoPrevio = null, pintaPend = 0;
  const capasDe = () => (lienzo ? [...lienzo.querySelectorAll(".textLayer")] : []);
  let arrastrando = false;
  function soltarFin(capa) {
    const fin = capa.querySelector(".endOfContent");
    if (fin && fin !== capa.lastChild) capa.appendChild(fin);
    capa.classList.remove("selecting");
  }
  function moverFin(sel) {
    if (!arrastrando) return;   // solo con el ratón o el dedo apretados (con el teclado no hace falta)
    const capas = capasDe();
    if (!sel || !sel.rangeCount) { capas.forEach(soltarFin); rangoPrevio = null; return; }
    const rg = sel.getRangeAt(0);
    capas.forEach(c => { if (rg.intersectsNode(c)) c.classList.add("selecting"); else soltarFin(c); });
    // ¿se está moviendo el principio o el final? (al arrastrar hacia atrás cambia el principio)
    const alPrincipio = rangoPrevio && (rg.compareBoundaryPoints(Range.END_TO_END, rangoPrevio) === 0
      || rg.compareBoundaryPoints(Range.START_TO_END, rangoPrevio) === 0);
    let ancla = alPrincipio ? rg.startContainer : rg.endContainer;
    if (ancla.nodeType === Node.TEXT_NODE) ancla = ancla.parentNode;
    const capa = ancla && ancla.parentElement && ancla.parentElement.closest(".textLayer");
    const fin = capa && capa.querySelector(".endOfContent");
    if (fin && ancla !== fin && ancla.parentElement === capa) capa.insertBefore(fin, alPrincipio ? ancla : ancla.nextSibling);
    rangoPrevio = rg.cloneRange();
  }
  /** Cajas sueltas (una por trozo de texto, con alturas distintas) → renglones parejos {t, b, seg:[{l, r}]}: lo usan la
   *  selección y el amarillo de la búsqueda, para que los dos salgan como una franja uniforme y no a escalones. */
  function renglones(cajas) {
    // 1) renglones: cajas que se solapan en vertical al menos la mitad de la más baja
    cajas.sort((a, b) => a.t - b.t || a.l - b.l);
    const lineas = [];
    cajas.forEach(c => {
      const h = c.b - c.t;
      const L = lineas.find(L => Math.min(L.b, c.b) - Math.max(L.t, c.t) >= Math.min(h, L.b - L.t) * 0.5);
      if (L) { L.t = Math.min(L.t, c.t); L.b = Math.max(L.b, c.b); L.c.push(c); } else lineas.push({ t: c.t, b: c.b, c: [c] });
    });
    // 2) dentro del renglón, trozos seguidos se juntan (huecos de palabra); un hueco grande (otra columna) los separa
    lineas.forEach(L => {
      const alto = L.b - L.t; L.c.sort((a, b) => a.l - b.l); L.seg = [];
      L.c.forEach(c => { const u = L.seg[L.seg.length - 1]; if (u && c.l - u.r <= alto * 1.2) u.r = Math.max(u.r, c.r); else L.seg.push({ l: c.l, r: c.r }); });
    });
    // 3) renglones seguidos que se tocan casi: se encuentran a medio camino (sin hueco blanco ni franja doble)
    lineas.sort((a, b) => a.t - b.t);
    for (let n = 0; n < lineas.length - 1; n++) {
      const A = lineas[n], B = lineas[n + 1], hueco = B.t - A.b, alto = Math.min(A.b - A.t, B.b - B.t);
      const enfrente = A.seg.some(a => B.seg.some(b => Math.min(a.r, b.r) > Math.max(a.l, b.l)));
      if (enfrente && hueco < alto * 0.8) { const m = (A.b + B.t) / 2; A.b = m; B.t = m; }
    }
    return lineas;
  }
  /** Capa con un rectángulo por renglón (clase "sel-pintada" = azul de la selección, "resalte-pintado" = amarillo de la búsqueda). */
  function capaPintada(clase, lineas) {
    const capa = document.createElement("div"); capa.className = clase;
    lineas.forEach(L => L.seg.forEach(s => {
      const d = document.createElement("div"), t = Math.round(L.t), l = Math.floor(s.l);
      d.style.cssText = `left:${l}px;top:${t}px;width:${Math.ceil(s.r) - l}px;height:${Math.round(L.b) - t}px`;
      capa.appendChild(d);
    }));
    return capa;
  }
  function pintarSeleccion() {
    pintaPend = 0;
    if (!lienzo) return;
    lienzo.querySelectorAll(".sel-pintada").forEach(x => x.remove());
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return;
    const rg = sel.getRangeAt(0);
    capasDe().forEach(capa => {
      if (!rg.intersectsNode(capa) || /^(90|270)$/.test(capa.dataset.mainRotation || "")) return;   // girada: se queda el azul normal
      const pag = capa.parentElement, rp = pag.getBoundingClientRect();
      const k = rp.width / (pag.offsetWidth || rp.width) || 1;   // la hoja puede ir estirada (zoom con la imagen vieja)
      const cajas = [];
      capa.querySelectorAll(":scope > span").forEach(s => {
        if (!s.textContent || !rg.intersectsNode(s)) return;
        const ini = s.contains(rg.startContainer), fin = s.contains(rg.endContainer);
        let lista;
        if (!ini && !fin) lista = [s.getBoundingClientRect()];   // span entero (con el ensanche hasta el siguiente)
        else {
          const r2 = document.createRange(); r2.selectNodeContents(s);
          if (ini) r2.setStart(rg.startContainer, rg.startOffset);
          if (fin) r2.setEnd(rg.endContainer, rg.endOffset);
          lista = [...r2.getClientRects()];
        }
        lista.forEach(b => { if (b.width > 0.5 && b.height > 0.5)
          cajas.push({ l: (b.left - rp.left) / k, r: (b.right - rp.left) / k, t: (b.top - rp.top) / k, b: (b.bottom - rp.top) / k }); });
      });
      if (!cajas.length) return;
      const lineas = renglones(cajas);
      capa.before(capaPintada("sel-pintada", lineas));   // debajo de la capa de texto, encima de la imagen de la hoja
    });
  }
  document.addEventListener("selectionchange", () => {
    const sel = window.getSelection();
    moverFin(sel);
    if (!pintaPend) pintaPend = requestAnimationFrame(pintarSeleccion);
  });
  document.addEventListener("pointerdown", e => {
    const c = e.target.closest && e.target.closest(".textLayer");
    if (c) { c.classList.add("selecting"); arrastrando = true; rangoPrevio = null; }
  }, true);
  const acabarArrastre = () => { if (!arrastrando) return; arrastrando = false; capasDe().forEach(soltarFin); rangoPrevio = null; };
  document.addEventListener("pointerup", acabarArrastre, true);
  window.addEventListener("blur", acabarArrastre);

  /** Las notas (anotaciones /Text) pdf.js no las pinta en el lienzo: se pone su icono encima y al tocarlo se lee el texto. */
  async function pintarNotas(page, vp, p, mi, quitarAntes) {
    let lista;
    try { lista = await page.getAnnotations({ intent: "display" }); } catch (er) { return; }
    if (!p.vivo || p.token !== mi) return;
    if (quitarAntes) p.el.querySelectorAll(":scope > .nota-pdf, :scope > .texto-anot, :scope > .enlace-pdf").forEach(x => x.remove());   // se cambian de golpe, sin parpadeo
    lista.filter(a => a.annotationType === 1 && !(a.annotationFlags & 2)).forEach(a => {   // 1 = Text (nota); bandera 2 = oculta
      // El icono va en píxeles ENTEROS y un poco más grande que su sitio (tapa del todo el que pdf.js pinta en la hoja
      // con la apariencia /AP; antes asomaba por un borde o se veían los dos a medio píxel, y según el zoom salía raro).
      // El borde es de CSS (1 px siempre, nítido) y las rayas con grosor fijo de pantalla, no estiradas con el zoom.
      const [x0, y0, x1, y1] = vp.convertToViewportRectangle(a.rect);
      const l = Math.floor(Math.min(x0, x1)) - 1, tp = Math.floor(Math.min(y0, y1)) - 1;
      const lado = Math.max(16, Math.ceil(Math.min(Math.abs(x1 - x0), Math.abs(y1 - y0))) + 2);
      const c = a.color && a.color.length === 3 ? `rgb(${a.color[0]},${a.color[1]},${a.color[2]})` : "#ffdc1a";
      const b = document.createElement("button");
      b.className = "nota-pdf"; b.title = t("anNotaTitulo"); b.setAttribute("aria-label", t("anNotaTitulo"));
      Object.assign(b.style, { left: l + "px", top: tp + "px", width: lado + "px", height: lado + "px", backgroundColor: c });
      const gr = lado < 26 ? 1.5 : lado < 48 ? 2 : 3;   // grosor de las rayas en px de pantalla
      b.innerHTML = `<svg viewBox="0 0 20 20" preserveAspectRatio="none" aria-hidden="true">` +
        `<path d="M4 5.5H16M4 10H16M4 14.5H12" fill="none" stroke="#333" stroke-width="${gr}" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
      const texto = (a.contentsObj && a.contentsObj.str) || "";
      b.onclick = e => {
        e.stopPropagation();
        if (window.Notas) Notas.abrirDeVisor(a, page.pageNumber - 1, b);   // notita para leer y escribir (notas.js)
        else dialogo({ titulo: t("anNotaTitulo"), texto: texto || "—", botones: [{ texto: t("cerrar"), valor: null, clase: "primario" }] });
      };
      p.el.appendChild(b);
    });
    // cuadros de texto (/FreeText): su texto, invisible y encima, para poder seleccionarlo y copiarlo como el del propio PDF
    lista.filter(a => a.annotationType === 3 && !(a.annotationFlags & 2)).forEach(a => {
      const lineas = Array.isArray(a.textContent) && a.textContent.length ? a.textContent : null;
      const texto = lineas ? lineas.join("\n") : ((a.contentsObj && a.contentsObj.str) || "");
      if (!texto.trim()) return;
      const [x0, y0, x1, y1] = vp.convertToViewportRectangle(a.rect);
      const alto = Math.abs(y1 - y0), n = lineas ? lineas.length : 1;
      const da = a.defaultAppearanceData && a.defaultAppearanceData.fontSize;
      const tam = da ? da * vp.scale : Math.max(6, (alto - 4 * vp.scale) / (n * 1.2));
      const el = document.createElement("div");
      el.className = "texto-anot"; el.textContent = texto;
      Object.assign(el.style, { left: Math.min(x0, x1) + "px", top: Math.min(y0, y1) + "px", width: Math.abs(x1 - x0) + "px", height: alto + "px",
        fontSize: tam + "px", padding: `${2 * vp.scale}px ${3 * vp.scale}px`, whiteSpace: lineas ? "pre" : "normal" });
      p.el.appendChild(el);
    });
    // enlaces (/Link): una capa transparente encima que lleva a la web/correo (preguntando antes) o a la página de destino
    lista.filter(a => a.annotationType === 2 && !(a.annotationFlags & 2)).forEach(a => {
      const url = a.url || a.unsafeUrl || "";
      if (!url && a.dest == null && !a.action) return;
      const [x0, y0, x1, y1] = vp.convertToViewportRectangle(a.rect);
      const el = document.createElement("div");
      el.className = "enlace-pdf";
      el.title = url ? url.replace(/^mailto:/i, "") : t("enlIr");
      Object.assign(el.style, { left: Math.min(x0, x1) + "px", top: Math.min(y0, y1) + "px", width: Math.abs(x1 - x0) + "px", height: Math.abs(y1 - y0) + "px" });
      el.onclick = e => { e.stopPropagation(); seguirEnlace(url, a.dest, a.action); };
      p.el.appendChild(el);
    });
  }

  /** Pulsar un enlace: fuera de la app (solo web y correo, preguntando antes) o a otra página del documento. */
  async function seguirEnlace(url, dest, accion) {
    if (url) {
      if (!/^(https?:\/\/|mailto:)/i.test(url)) { aviso(t("enlNoAbre")); return; }
      const r = await dialogo({ titulo: t("enlAbrirTitulo"), texto: url.replace(/^mailto:/i, ""),
        botones: [{ texto: t("cancelar"), valor: null }, { texto: t("enlAbrir"), valor: "ok", clase: "primario" }] });
      if (r.boton === "ok") Plataforma.abrirEnlace(url);
      return;
    }
    if (!doc) return;
    let i = -1;
    try {
      if (accion) {
        const act = actual;
        i = { FirstPage: 0, LastPage: P.length - 1, NextPage: act + 1, PrevPage: act - 1 }[accion];
        if (i === undefined) i = -1;
      } else {
        const d = typeof dest === "string" ? await doc.getDestination(dest) : dest;
        if (Array.isArray(d) && d.length) i = typeof d[0] === "number" ? d[0] : await doc.getPageIndex(d[0]);
      }
    } catch (e) { i = -1; }
    if (i >= 0 && i < P.length) irA(i); else aviso(t("enlNoAbre"));
  }

  /** Espera a que el desplazamiento lleve un rato quieto. */
  function quieto() {
    return new Promise(ok => { const mira = () => { const r = 180 - (performance.now() - ultimoScroll); if (r <= 0) ok(); else setTimeout(mira, r + 10); }; mira(); });
  }
  function vaciarCanvas(p) { p.el.querySelectorAll("canvas").forEach(c => { c.width = 0; c.height = 0; }); }
  /** Para lo que se esté pintando y quita la capa de texto y las notas (para volver a pintar o para liberar). */
  function parar(p) {
    p.vivo = false; p.token++; p.refrescar = false; p.rehacer = false; p.banda = false; p.region = null;
    try { if (p.tarea) p.tarea.cancel(); } catch (e) { /* ya terminada */ }
    p.tarea = null;
    if (p.capa) { try { p.capa.cancel(); } catch (e) { /* ya terminada */ } p.capa = null; }
  }
  /** La escala cambió: se queda solo la imagen vieja (se estira con el marco) hasta que se pinte la nueva. */
  function caducar(i) {
    const p = P[i]; parar(p);
    p.el.querySelectorAll(".textLayer, .sel-pintada, .resalte-pintado, .nota-pdf, .texto-anot, .enlace-pdf").forEach(e => e.remove());
    p.viejo = !!p.el.querySelector("canvas, img");
  }
  function liberar(i) {
    const p = P[i]; parar(p); p.viejo = false; p.px = 0;
    vaciarCanvas(p);
    p.el.replaceChildren();
    if (doc) doc.getPage(i + 1).then(pg => pg.cleanup()).catch(() => {});
  }

  // ---------------------------------------------------------------- zoom y gestos
  // A lo ancho el zoom va SIEMPRE desde el centro de lo que se ve (la hoja no se escapa hacia un lado);
  // a lo alto se queda la línea que había bajo el ratón o los dedos.
  /** Cambia el zoom relativo (1 = base) manteniendo fijo el punto (cx, cy) de la ventana. */
  // El punto se fija por página (qué página y en qué fracción de ella), no por píxeles de todo el documento: los huecos
  // entre páginas no crecen con el zoom y las páginas estrechas van centradas, así que escalar la posición entera
  // daba un salto (decenas de px a mitad de un PDF largo). «anc» ({i, fx, fy}) es ese punto si ya se midió al empezar un gesto.
  function ponerZoom(z, cx, cy, anc) {
    z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
    if (!P.length) { zoom = z; return; }
    if (cx == null) { cx = cont.clientWidth / 2; cy = cont.clientHeight / 2; }
    if (!anc) anc = puntoDePagina(cx, cy);
    const p = P[anc.i];
    zoom = z; recolocar(false, true);
    // todo en el mismo fotograma: tamaños nuevos (los canvas viejos se estiran) y posición nueva, sin saltos
    cont.scrollLeft = p.el.offsetLeft + anc.fx * p.pw - cx;
    cont.scrollTop = tops[anc.i] + anc.fy * p.ph - cy;
    actualizar();
  }
  const limitar = z => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
  /** Qué página hay bajo el punto (cx, cy) de la ventana y en qué fracción de ella. */
  function puntoDePagina(cx, cy) {
    let i = paginaEn(cont.scrollTop + cy);
    // en un pliego, la página de su fila que cae más cerca del punto (por los lados)
    const x = cont.scrollLeft + cx, dx = j => Math.max(0, P[j].el.offsetLeft - x, x - P[j].el.offsetLeft - P[j].pw);
    for (let j = i + 1; j <= finFila(i); j++) if (dx(j) < dx(i)) i = j;
    const p = P[i];
    return { i, fy: (cont.scrollTop + cy - tops[i]) / p.ph, fx: (cont.scrollLeft + cx - p.el.offsetLeft) / p.pw };
  }

  // Un «gesto» de zoom (pellizco, Ctrl+rueda, botones) NO toca las páginas mientras dura: solo mueve una transformación
  // CSS del lienzo entero (translate + scale, en la GPU) en cada fotograma. El punto del documento que estaba bajo los
  // dedos (ax, ay) se mantiene bajo (cx, cy), que sigue a los dedos; el desplazamiento propio del navegador se compensa
  // leyendo el scroll real en cada fotograma. Al terminar se cambia el tamaño real de las páginas y el scroll de una vez.
  function abrirGesto(cx, cy) {
    const g = { f: 1, cx, cy, ax: cont.scrollLeft + cx, ay: cont.scrollTop + cy, z0: zoom, raf: 0, t: 0, anim: false, ...puntoDePagina(cx, cy) };
    gesto = g;
    lienzo.style.willChange = "transform"; lienzo.style.transformOrigin = "0 0";
    return g;
  }
  function aplicarGesto(g) {
    let ax = g.ax, cx = g.cx;
    // si a ese tamaño las páginas siguen cabiendo a lo ancho, al confirmar quedarán centradas: se escala desde el centro
    if (anchoCont * g.f + 2 * MARGEN <= cont.clientWidth) { ax = lienzo.offsetWidth / 2; cx = cont.clientWidth / 2; }
    const tx = cx + cont.scrollLeft - g.f * ax, ty = g.cy + cont.scrollTop - g.f * g.ay;
    lienzo.style.transform = "translate3d(" + tx + "px," + ty + "px,0) scale(" + g.f + ")";
    cb.zoom && cb.zoom(Math.round(g.z0 * g.f * 100));
  }
  function pedirGesto(g) {
    if (g.raf) return;
    g.raf = requestAnimationFrame(() => { g.raf = 0; if (gesto === g) aplicarGesto(g); });
  }
  function cerrarGesto() {
    const g = gesto; if (!g) return;
    gesto = null; clearTimeout(g.t); cancelAnimationFrame(g.raf);
    quitarPrevia();
    if (Math.abs(g.f - 1) > 0.005) ponerZoom(g.z0 * g.f, g.cx, g.cy, g); else actualizar();
  }
  function quitarPrevia() { lienzo.style.transform = ""; lienzo.style.transformOrigin = ""; lienzo.style.willChange = ""; }

  /** Botones y teclado: el cambio se anima (escala CSS durante 160 ms) y al final se pinta nítido. */
  function animarZoom(z, cy) {
    if (!P.length) return;
    if (gesto && !gesto.anim) return;                  // hay un pellizco o una rueda en curso
    z = limitar(z);
    if (ligero && !gesto) { ponerZoom(z, cont.clientWidth / 2, cy == null ? cont.clientHeight / 2 : cy); return; }   // de golpe, sin 10 fotogramas de escala CSS
    const g = gesto || abrirGesto(cont.clientWidth / 2, cy == null ? cont.clientHeight / 2 : cy); g.anim = true;
    const f0 = g.f, f1 = z / g.z0, t0 = performance.now(), D = 160;
    if (anim) cancelAnimationFrame(anim.raf);
    anim = { z, raf: 0 };
    const paso = ahora => {
      if (gesto !== g) return;
      const k = Math.min(1, (ahora - t0) / D), s = 1 - Math.pow(1 - k, 3);
      g.f = f0 + (f1 - f0) * s;
      aplicarGesto(g);
      if (k < 1) { anim.raf = requestAnimationFrame(paso); return; }
      anim = null; cerrarGesto();
    };
    anim.raf = requestAnimationFrame(paso);
  }
  const zoomDestino = () => (anim ? anim.z : zoom);
  const zoomMas = () => animarZoom(zoomDestino() * 1.25);
  const zoomMenos = () => animarZoom(zoomDestino() / 1.25);
  const zoomA100 = () => animarZoom(1);
  /** Doble clic / doble toque: si se ve de lejos (más pequeño que a lo ancho), se pone a lo ancho, con la línea
   *  tocada quieta a lo alto. Si ya está a lo ancho o más grande no hace nada (el doble clic sigue eligiendo palabras). */
  function dobleToque(cy) {
    if (!P.length || gesto) return false;
    const z = escAncho / baseEsc;
    if (zoom >= z * 0.98) return false;
    animarZoom(z, cy); return true;
  }

  function gestos() {
    const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    // doble clic (ratón) y doble toque (dedo) por pares de «click»: en el WebView el doble toque no siempre da dblclick.
    // Solo sobre la hoja o el fondo, nunca con una herramienta de Anotar puesta (Medir cierra áreas con doble toque)
    // ni sobre notas, enlaces o recuadros colocados encima.
    // Con ratón solo cuenta el fondo gris (fuera de la hoja): sobre la hoja el doble clic queda para marcar palabras.
    // Con el dedo vale también la hoja, porque ahí las palabras se marcan manteniendo pulsado.
    let clic1 = null, tipoPuntero = "mouse";
    cont.addEventListener("pointerdown", e => { tipoPuntero = e.pointerType || "mouse"; }, { passive: true });
    cont.addEventListener("click", e => {
      const ahora = performance.now(), prev = clic1; clic1 = { t: ahora, x: e.clientX, y: e.clientY };
      if (!prev || ahora - prev.t > 350 || Math.hypot(e.clientX - prev.x, e.clientY - prev.y) > 30) return;
      clic1 = null;
      if (window.herrAnotarActual && window.herrAnotarActual()) return;
      const o = e.target;
      const fondo = o === cont || o === lienzo || o.classList.contains("pliego");
      const hoja = o.classList.contains("pagina") || !!o.closest(".textLayer") || (o.tagName === "CANVAS" && !!o.closest(".pagina"));
      const conRaton = (e.pointerType || tipoPuntero) === "mouse";
      if (!(fondo || (hoja && !conRaton))) return;
      const r = cont.getBoundingClientRect();
      if (dobleToque(e.clientY - r.top)) { const sel = window.getSelection(); if (sel) sel.removeAllRanges(); }
    });
    let d0 = 0;
    const centro = e => { const [a, b] = e.touches, r = cont.getBoundingClientRect(); return [(a.clientX + b.clientX) / 2 - r.left, (a.clientY + b.clientY) / 2 - r.top]; };
    cont.addEventListener("touchstart", e => {
      if (e.touches.length === 2 && P.length) {
        if (gesto) { if (!gesto.anim) return; if (anim) { cancelAnimationFrame(anim.raf); anim = null; } cerrarGesto(); }
        d0 = dist(e.touches[0], e.touches[1]);
        if (d0 < 1) return;
        abrirGesto(cont.clientWidth / 2, centro(e)[1]);   // a lo ancho siempre desde el centro; a lo alto, donde los dedos
      }
    }, { passive: true });
    // PASIVA a propósito: una escucha que puede cancelar hace que el navegador espere al JS antes de empezar cada
    // desplazamiento con un dedo, y si está pintando una página va a trompicones. El zoom propio del navegador ya lo
    // quita touch-action: pan-x pan-y, y si los dos dedos desplazan algo, la transformación lo compensa en cada fotograma.
    cont.addEventListener("touchmove", e => {
      if (e.touches.length < 2) return;
      const g = gesto; if (!g || g.anim || !(d0 >= 1)) return;
      g.f = Math.min(ZOOM_MAX / g.z0, Math.max(ZOOM_MIN / g.z0, dist(e.touches[0], e.touches[1]) / d0));
      g.cy = centro(e)[1];
      pedirGesto(g);
    }, { passive: true });
    const fin = e => { if (gesto && !gesto.anim && !gesto.rueda && e.touches.length < 2) cerrarGesto(); };
    cont.addEventListener("touchend", fin, { passive: true });
    cont.addEventListener("touchcancel", fin, { passive: true });

    // Ctrl + rueda (PC) y pellizco del touchpad (llega como rueda con Ctrl): transformación continua y se confirma
    // 150 ms después de la última vuelta; como el punto ya está fijado no hay salto al confirmar.
    // Sin Ctrl, en un PDF fuera de la vista de libro: la rueda NO mueve de lado (ni el desplazamiento automático con
    // Ctrl + botón central, ni el touchpad en diagonal); de lado solo con la barra de abajo. Se aprovecha lo vertical y
    // no sube al gesto de atrás/adelante de app.js, que si no saltaría a Inicio o a otra pestaña.
    cont.addEventListener("wheel", e => {
      if (e.ctrlKey || !e.deltaX || modo !== "pdf" || enLibro()) return;
      e.preventDefault(); e.stopPropagation();
      const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? cont.clientHeight : 1;
      if (e.deltaY) cont.scrollTop += e.deltaY * k;
    }, { passive: false });
    cont.addEventListener("wheel", e => {
      if (!e.ctrlKey || !P.length) return;
      e.preventDefault();
      if (gesto && !gesto.rueda) { if (!gesto.anim) return; if (anim) { cancelAnimationFrame(anim.raf); anim = null; } cerrarGesto(); }
      if (!gesto) { const r = cont.getBoundingClientRect(); abrirGesto(cont.clientWidth / 2, e.clientY - r.top).rueda = true; }   // a lo ancho, desde el centro
      const g = gesto;
      // la rueda del ratón da saltos grandes (±100); el pellizco del touchpad, valores pequeños y con decimales
      const k = Math.abs(e.deltaY) < 20 ? 0.01 : 0.0015;
      g.f = Math.min(ZOOM_MAX / g.z0, Math.max(ZOOM_MIN / g.z0, g.f * Math.exp(-e.deltaY * k)));
      pedirGesto(g);
      clearTimeout(g.t); g.t = setTimeout(() => { if (gesto === g) cerrarGesto(); }, 150);
    }, { passive: false });
  }

  // ---------------------------------------------------------------- navegación
  function irA(i, suave) {
    if (!P.length) return;
    i = Math.min(P.length - 1, Math.max(0, i));
    cont.scrollTo({ top: Math.max(0, filaTop[i] - MARGEN), behavior: suave ? "smooth" : "auto" });
  }
  /** Vista de libro: {on, portada, rtl} (lo que no se pase se queda). Si cambia algo con un PDF abierto, se vuelve
   *  a montar sin perder la página en la que se está (el zoom vuelve a la base, como al cambiar el ajuste). */
  function ponerLibro(o) {
    const nuevo = { ...libro, ...o };
    if (nuevo.on === libro.on && nuevo.portada === libro.portada && nuevo.rtl === libro.rtl) return;
    const antes = enLibro(); libro = nuevo;
    if (!P.length || (!antes && !enLibro())) return;   // una imagen o una página sola: no cambia nada
    const pag = actual;
    if (gesto) { if (anim) { cancelAnimationFrame(anim.raf); anim = null; } clearTimeout(gesto.t); cancelAnimationFrame(gesto.raf); gesto = null; quitarPrevia(); }
    montarMarcos(); calcularBase(true); zoom = zoomInicial(); recolocar(false, true);
    cont.scrollLeft = 0; irA(pag); actualizar();
  }
  /** Cambia «ajustar al ancho / página entera» sin tocar el documento abierto. */
  function ajustar(modoAjuste) { tamAbrir = modoAjuste; calcularBase(true); zoom = zoomInicial(); recolocar(true); }

  // ---------------------------------------------------------------- miniaturas (columna de PC)
  function crearMiniaturas() {
    if (!minis || !P.length) return;
    minis.replaceChildren();
    if (miniObs) miniObs.disconnect();
    miniObs = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { miniObs.unobserve(en.target); dibujarMini(+en.target.dataset.i); } }), { root: minis, rootMargin: ligero ? "0px" : "300px" });
    P.forEach((p, i) => {
      const b = document.createElement("button");
      b.className = "mini"; b.dataset.i = i; b.type = "button"; if (typeof AJ !== "undefined" && AJ.soloTeclado) b.tabIndex = -1;   // modo teclado: se entra con Tab una vez y dentro, flechas (teclado.js)
      b.setAttribute("aria-label", t("paginaDe", i + 1, P.length));
      const caja = document.createElement("div"); caja.className = "mini-hoja";
      const n = document.createElement("span"); n.textContent = i + 1;
      b.append(caja, n); p.mini = caja; p.miniIntentos = 0; p.miniEnCola = false; tamMini(i);
      b.onclick = () => { marcarMiniatura(i, false); irA(i); };
      minis.appendChild(b); miniObs.observe(b);
    });
    marca = -1;
    setTimeout(minisVisibles, 400); setTimeout(minisVisibles, 2500);   // por si IntersectionObserver no avisó
  }
  function tamMini(i) {
    const p = P[i]; if (!p || !p.mini) return;
    const alto = MINI_ANCHO * p.h / p.w, k = Math.min(1, MINI_MAX_ALTO / alto);   // aspecto intacto; solo se achica si es muy alta
    p.mini.style.width = Math.round(MINI_ANCHO * k) + "px"; p.mini.style.height = Math.round(alto * k) + "px";
  }
  // Las miniaturas se pintan con su propio «intent» (print): así no comparten la lista de dibujo de pdf.js con las
  // páginas grandes, que se cancelan y se liberan sin parar al desplazarse (las miniaturas salían en blanco en el i7).
  // Si una falla o se atasca (8 s; 20 en WebKitGTK), se vuelve a intentar al rato (hasta 5 veces); el resto de la cola no se para.
  function dibujarMini(i, forzar) {
    const p = P[i]; if (!p || !p.mini || (p.mini.firstChild && !forzar)) return;
    if (modo === "imagen") { const im = new Image(); im.src = urlImagen; im.alt = ""; p.mini.appendChild(im); return; }
    if (p.miniEnCola) return;   // ya está esperando su turno (el respaldo de minisVisibles puede pedirla varias veces)
    p.miniEnCola = true;
    const d = doc, caja = p.mini;
    miniCola = miniCola.then(async () => {
      let tarea = null, reloj = 0;
      try {
        if (doc !== d || p.mini !== caja || (caja.firstChild && !forzar)) return;
        if (ligero) await calma();   // equipo lento: primero las páginas; las miniaturas cuando el documento está quieto
        if (doc !== d || p.mini !== caja || (caja.firstChild && !forzar)) return;
        if (!forzar && copiarMini(i, caja)) return;
        const page = await d.getPage(i + 1), f = Math.min(dprLetra(), ligero ? 1 : 3);   // la columna de miniaturas va con el zoom de la letra (120 px de ancho: hasta ×3 sigue siendo poco)
        const vp = page.getViewport({ scale: MINI_ANCHO / page.getViewport({ scale: 1 }).width });
        const cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round(vp.width * f)); cv.height = Math.max(1, Math.round(vp.height * f));
        cv.style.width = "100%"; cv.style.height = "100%";
        tarea = page.render({ canvasContext: cv.getContext("2d", { alpha: false }), viewport: vp, intent: "print",
          transform: [f, 0, 0, f, 0, 0], background: "#fff" });
        await Promise.race([tarea.promise, new Promise((_, no) => { reloj = setTimeout(() => no(new Error("atascada")), SOFT ? 20000 : 8000); })]);   // en WebKitGTK sin worker tarda más
        clearTimeout(reloj);
        if (doc !== d || p.mini !== caja) { cv.width = 0; cv.height = 0; return; }
        caja.replaceChildren(cv);
        if (!p.banda) page.cleanup();   // suelta las imágenes descodificadas para la miniatura (no si la página se pinta por trozos)
      } catch (e) {
        clearTimeout(reloj);
        try { if (tarea) tarea.cancel(); } catch (er) { /* ya terminada */ }
        if (doc === d && p.mini === caja && ++p.miniIntentos <= 5) setTimeout(() => dibujarMini(i, forzar), 800 * p.miniIntentos);
      } finally { p.miniEnCola = false; }
    });
  }
  /** Miniatura sacada de la página grande ya pintada entera (reducir un lienzo cuesta nada; volver a pintarla, lo mismo que la
   *  página: en un escaneo a 600 ppp, segundos). false si la página no está pintada entera y al día. */
  function copiarMini(i, caja) {
    const p = P[i], g = p && p.el.querySelector(":scope > canvas:not(.baja):not(.banda)");
    if (!p || !g || !g.width || !p.vivo || p.viejo || p.banda || p.tarea || p.refrescar || p.diferida) return false;
    const f = Math.min(dprLetra(), ligero ? 1 : 3), cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(MINI_ANCHO * f)); cv.height = Math.max(1, Math.round(MINI_ANCHO * f * g.height / g.width));
    cv.style.width = "100%"; cv.style.height = "100%";
    const c = cv.getContext("2d", { alpha: false });
    c.imageSmoothingQuality = "high"; c.drawImage(g, 0, 0, cv.width, cv.height);
    caja.replaceChildren(cv);
    return true;
  }
  /** Espera a que no se esté pintando ninguna página ni haya desplazamiento ni zoom en los últimos 600 ms (máx. 15 s). */
  async function calma() {
    const t0 = performance.now();
    while (performance.now() - t0 < 15000) {
      if (!(activos - P.filter(p => p.adelanto).length) && !cola.length && !gesto && performance.now() - ultimoScroll > 600) return;   // pintar por adelantado no cuenta
      await new Promise(r => setTimeout(r, 250));
    }
  }
  /** Pone o quita el modo ligero. Al quitarlo se repinta lo que se ve con la nitidez de siempre. */
  function ponerLigero(on) {
    on = !!on; if (on === ligero) return;
    ligero = on;
    if (!P.length || modo !== "pdf") return;
    P.forEach((p, i) => { if (p.vivo) caducar(i); });
    actualizar();
  }
  // Repintar una miniatura cuesta lo mismo que pintar la página (sus imágenes) aunque salga pequeña: tras un cambio no se rehace
  // en el momento sino cuando se lleva 1,5 s sin cambiar nada (anotando seguido no se repinta cada trazo); con el panel cerrado,
  // al volver a verla (minisVisibles).
  let minisPend = new Set(), minisReloj = 0;
  function miniCaducada(i) {
    minisPend.add(i); clearTimeout(minisReloj);
    minisReloj = setTimeout(() => {
      const l = [...minisPend]; minisPend.clear();
      l.forEach(j => {
        const p = P[j]; if (!p || !p.mini || !p.mini.firstChild) return;
        if (minis && minis.offsetParent) dibujarMini(j, true); else p.miniVieja = true;
      });
    }, 1500);
  }
  /** Respaldo de IntersectionObserver (que en WebKitGTK a veces no avisa con un «root» con scroll propio): se miran a mano las
   *  miniaturas que caen dentro de la columna (y 300 px más) y se pintan las que falten. Se llama al crearlas y al desplazar la columna. */
  function minisVisibles() {
    if (!minis || !minis.offsetParent || !P.length) return;
    const r = minis.getBoundingClientRect();
    Array.prototype.forEach.call(minis.children, (b, i) => {
      const q = b.getBoundingClientRect();
      if (q.bottom >= r.top - 300 && q.top <= r.bottom + 300) { if (P[i] && P[i].miniVieja) { P[i].miniVieja = false; dibujarMini(i, true); } else dibujarMini(i); }
    });
  }
  // La marca de la columna de miniaturas NO sigue al documento (quedaba feo que el panel fuese detrás del scroll):
  // solo sale al abrir el panel con «Páginas» (en la página en la que estás) o al pulsar una miniatura, y se quita
  // en cuanto el documento pasa a otra página. Durante el salto que provoca la propia marca (400 ms) no se quita.
  // Al centrarla se mueve solo la columna de miniaturas (nunca con scrollIntoView: en WebKit movía también otros
  // contenedores y hacía parpadear el panel en el i7).
  let marca = -1, marcaDesde = 0, marcarRaf = 0;
  function soltarMarca() {
    if (marca < 0 || actual === marca || performance.now() - marcaDesde < 400) return;
    marca = -1;
    if (minis) minis.querySelectorAll(".mini.actual").forEach(m => m.classList.remove("actual"));
  }
  function marcarMiniatura(i, centrar) {
    if (!minis) return;
    minis.querySelectorAll(".mini.actual").forEach(m => m.classList.remove("actual"));
    const m = minis.children[i];
    if (!m) { marca = -1; return; }
    marca = i; marcaDesde = performance.now();
    m.classList.add("actual");
    if (!centrar) return;
    cancelAnimationFrame(marcarRaf);
    marcarRaf = requestAnimationFrame(() => {
      const mm = minis.children[marca];
      if (!mm || !minis.offsetParent) return;
      const r = mm.getBoundingClientRect(), c = minis.getBoundingClientRect();
      minis.scrollTop += Math.round(r.top - c.top - (c.height - r.height) / 2);
    });
  }
  /** Marca (y centra en el panel) la página en la que estás; se llama al abrir el panel con «Páginas». */
  function marcarActual() { crearMiniaturasSiHaceFalta(); marcarMiniatura(actual, true); setTimeout(minisVisibles, 60); }

  // ---------------------------------------------------------------- búsqueda de texto
  // Texto de cada página preparado para buscar: sin mayúsculas ni tildes (NFKD: también separa ligaduras «ﬁ» → «fi»), los
  // espacios seguidos como uno solo y las palabras partidas con guion a final de línea vueltas a juntar («mine-» + «ría»).
  // p.norm es ese texto y p.mk / p.mc dicen, para cada letra de p.norm, de qué trozo (span de la capa de texto) y de qué
  // letra de ese trozo sale: así el resalte cae justo sobre lo encontrado aunque quitar tildes cambie las posiciones.
  const normLetra = ch => ch.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const esPalabra = ch => !!ch && /[\p{L}\p{N}]/u.test(ch);
  const esCifra = ch => !!ch && /\p{N}/u.test(ch);
  /** La búsqueda escrita, normalizada igual que el texto de las páginas. */
  const normBuscar = s => Array.from(String(s)).map(normLetra).join("").replace(/\s+/g, " ").trim();
  async function textoDe(i) {
    const p = P[i]; if (p.norm != null) return p.norm;
    const c = await (await doc.getPage(i + 1)).getTextContent();
    const items = [], mk = [], mc = []; let s = "";
    const poner = (txt, k, ci) => { s += txt; for (let n = 0; n < txt.length; n++) { mk.push(k); mc.push(ci); } };   // una por unidad de s (los emojis y otros signos raros ocupan dos)
    for (const it of c.items) {
      if (typeof it.str !== "string") continue;           // marcas de contenido: no son texto
      const k = items.length; items.push(it.str);
      let ci = 0;
      for (const ch of it.str) {
        if (/\s/.test(ch)) { if (s && s[s.length - 1] !== " ") poner(" ", k, ci); }
        else poner(normLetra(ch), k, ci);
        ci += ch.length;
      }
      if (it.hasEOL) {
        // guion de fin de línea pegado a una letra: se quita y la palabra sigue en la línea de abajo (tras una cifra no: «2020-/2021»).
        // Se mira en s y no en it.str: pdf.js suele mandar el salto de línea en un trozo vacío aparte
        if (/[-\u00ad\u2010]$/.test(s) && esPalabra(s[s.length - 2]) && !esCifra(s[s.length - 2])) { s = s.slice(0, -1); mk.pop(); mc.pop(); }
        else if (s && s[s.length - 1] !== " ") poner(" ", k, it.str.length);
      }
    }
    p.items = items; p.mk = mk; p.mc = mc; p.norm = s;
    return s;
  }

  /** Busca en TODAS las páginas. progreso(pct) mientras avanza. Devuelve el número de resultados y salta al primero.
   *  Sin distinguir mayúsculas ni tildes, y por defecto desde el principio de una palabra («balast» encuentra «balasto»,
   *  pero «last» no, ni «minería» encuentra «mineral») y números enteros («762» no encuentra «17», «1762» ni «7620»);
   *  con «Buscar también dentro de las palabras» en Ajustes, cualquier trozo. */
  async function buscar(texto, progreso) {
    const mi = ++busq.token; limpiarResalte();
    const dentro = typeof AJ !== "undefined" && !!AJ.buscarDentro;
    busq = { token: mi, res: [], k: -1, texto: normBuscar(texto), escrito: texto, dentro };
    const q = busq.texto;
    if (!doc || !q) return 0;
    for (let i = 0; i < P.length; i++) {
      const s = await textoDe(i);
      if (busq.token !== mi) return 0;                    // otra búsqueda ha empezado
      for (let k = s.indexOf(q); k >= 0; k = s.indexOf(q, k + 1)) {
        const fin = k + q.length;
        // por defecto tiene que empezar donde empieza una palabra, pero puede acabar a mitad de ella para ir encontrando
        // mientras se escribe («balast» → «balasto»); si acaba en cifra, el número tiene que ser entero («762» ≠ «7620»)
        if (!dentro && ((esPalabra(q[0]) && esPalabra(s[k - 1])) || (esCifra(q[q.length - 1]) && esPalabra(s[fin])))) continue;
        busq.res.push({ pag: i, ini: k, fin });
      }
      if (progreso && i % 5 === 0) progreso(Math.round(100 * i / P.length));
      if (i % 5 === 0) await new Promise(r => setTimeout(r, 0));
    }
    if (busq.res.length) saltarA(0);
    return busq.res.length;
  }
  /** Lo escrito en la búsqueda que hay hecha (para saber si al pulsar Intro hay que buscar de nuevo o pasar al siguiente). */
  const textoBuscado = () => (busq.res.length || busq.texto ? busq.escrito : null);
  const buscaDentro = () => !!busq.dentro;
  function saltarA(k) {
    const n = busq.res.length; if (!n) return;
    busq.k = (k + n) % n;
    const r = busq.res[busq.k];
    limpiarResalte();   // la marca del resultado anterior (puede estar en otra página)
    busq.llevar = true;   // al marcarlo, se deja a la vista (una vez: no cada vez que su página se vuelva a pintar)
    irA(r.pag);
    if (P[r.pag].vivo && P[r.pag].capa) resaltar(r.pag);   // si no está dibujada, se marcará al terminar de dibujarse su capa de texto
    cb.resultado && cb.resultado(busq.k + 1, n);
  }
  const siguienteResultado = () => saltarA(busq.k + 1);
  const anteriorResultado = () => saltarA(busq.k - 1);
  const numResultados = () => busq.res.length;
  const indiceResultado = () => busq.k + 1;

  /** Quita el amarillo: los trozos marcados vuelven a ser un solo texto, como los dejó pdf.js. */
  function quitarResalte(raiz) {
    if (!raiz) return;
    raiz.querySelectorAll(".textLayer .con-resalte").forEach(d => { d.textContent = d._txtOriginal; d.classList.remove("con-resalte"); });
    raiz.querySelectorAll(".resalte-pintado").forEach(x => x.remove());
    raiz.querySelectorAll(".textLayer.pinta-resalte").forEach(c => c.classList.remove("pinta-resalte"));
  }
  function limpiarResalte() { quitarResalte(lienzo); }
  function limpiarBusqueda() { busq.token++; busq = { token: busq.token, res: [], k: -1, texto: "" }; limpiarResalte(); }

  /** Marca el resultado actual si está en la página i y, justo después de saltar a él, lo deja a la vista. Solo se pinta de
   *  amarillo lo encontrado, no el trozo de texto entero que lo contiene (antes «762» marcaba también el «17» y el «7» que
   *  iban en el mismo trozo): el span se parte en antes / <span class="resalte"> / después, sin tocar su posición ni escala.
   *  La búsqueda es ESTADO (busq): se vuelve a aplicar cada vez que la capa de texto de una página se rehace (al pintarla por
   *  primera vez, al volver a ella, tras un zoom o tras un cambio de Anotar). Solo toca la página i: antes limpiaba TODAS, y
   *  cualquier otra página que acabase su capa de texto después borraba la marca del resultado (se veía un momento y se iba). */
  function resaltar(i) {
    const p = P[i]; if (!p) return;
    quitarResalte(p.el);
    const r = busq.res[busq.k]; if (!r || r.pag !== i || !p.capa) return;
    if (p.lejos) { p.lejos = false; p.el.classList.remove("lejos"); }   // sin capa de texto colocada no se puede medir (actualizar la vuelve a quitar si sigue lejos)
    if (!p.mk) {   // un cambio (Anotar…) tiró el texto guardado de la página: se vuelve a leer y se marca entonces
      const tk = busq.token, capa = p.capa;
      textoDe(i).then(() => { if (busq.token === tk && p.capa === capa) resaltar(i); }).catch(() => {});
      return;
    }
    // de cada trozo, desde qué letra hasta cuál
    const tramos = new Map();
    for (let j = r.ini; j < r.fin; j++) {
      if (p.norm[j] === " ") continue;   // los espacios entre trozos no se marcan
      const k = p.mk[j], c = p.mc[j], tr = tramos.get(k);
      const largo = String.fromCodePoint(p.items[k].codePointAt(c) || 32).length;
      if (!tr) tramos.set(k, [c, c + largo]); else { tr[0] = Math.min(tr[0], c); tr[1] = Math.max(tr[1], c + largo); }
    }
    let primero = null;
    for (const [k, [a, b]] of tramos) {
      const d = p.capa.textDivs[k], txt = p.items[k];
      if (!d || d.textContent !== txt) continue;
      d._txtOriginal = txt; d.classList.add("con-resalte");
      const m = document.createElement("span"); m.className = "resalte"; m.textContent = txt.slice(a, b);
      d.replaceChildren(...[txt.slice(0, a), m, txt.slice(b)].filter(x => x !== ""));
      if (!primero) primero = m;
    }
    // el amarillo de cada trozo sale con la altura de su letra (a escalones, con rayas entre palabras): igual que la selección,
    // se pinta aparte por renglones parejos y el del trozo se esconde (pinta-resalte). Páginas giradas: se queda el del trozo.
    const capaDiv = p.el.querySelector(":scope > .textLayer");
    if (primero && capaDiv && !/^(90|270)$/.test(capaDiv.dataset.mainRotation || "")) {
      const pag = p.el, rp = pag.getBoundingClientRect(), k = rp.width / (pag.offsetWidth || rp.width) || 1, cajas = [];
      capaDiv.querySelectorAll("span.resalte").forEach(m => [...m.getClientRects()].forEach(b => { if (b.width > 0.5 && b.height > 0.5)
        cajas.push({ l: (b.left - rp.left) / k, r: (b.right - rp.left) / k, t: (b.top - rp.top) / k, b: (b.bottom - rp.top) / k }); }));
      // los bordes de lo encontrado se arriman a la tinta (los de en medio, en un salto de línea, no: null)
      if (cajas.length) {
        const antes = p.norm[r.ini - 1], despues = p.norm[r.fin];
        const borde = ch => (ch === undefined || ch === " " ? " " : ch);
        try {
          if (cajas.length === 1) arrimarATinta(p, rp, k, cajas[0], borde(antes), borde(despues));
          else { arrimarATinta(p, rp, k, cajas[0], borde(antes), null); arrimarATinta(p, rp, k, cajas[cajas.length - 1], null, borde(despues)); }
        } catch (er) { /* sin dibujo a mano: se queda como estaba */ }
      }
      if (cajas.length) { capaDiv.before(capaPintada("resalte-pintado", renglones(cajas))); capaDiv.classList.add("pinta-resalte"); }
    }
    if (primero && busq.llevar) {
      busq.llevar = false;
      const cr = cont.getBoundingClientRect(), pr = primero.getBoundingClientRect();
      if (pr.top < cr.top + 40 || pr.bottom > cr.bottom - 40) cont.scrollTop += pr.top - cr.top - cr.height / 3;
    }
  }

  /** Dibuja la página i (0..n-1) en un canvas de «ancho» px de CSS (para la cuadrícula de Organizar). Devuelve el canvas o null. */
  function miniatura(i, ancho) {
    const d = doc;
    if (!d || modo !== "pdf") return Promise.resolve(null);
    const r = miniCola.then(async () => {
      if (doc !== d) return null;
      try {
        const page = await d.getPage(i + 1), f = Math.min(dprLetra(), 2);
        const vp = page.getViewport({ scale: ancho / page.getViewport({ scale: 1 }).width });
        const cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.floor(vp.width * f)); cv.height = Math.max(1, Math.floor(vp.height * f));
        cv.style.width = Math.round(vp.width) + "px"; cv.style.height = Math.round(vp.height) + "px";
        await page.render({ canvasContext: cv.getContext("2d"), viewport: vp, transform: [f, 0, 0, f, 0, 0] }).promise;
        page.cleanup();
        return doc === d ? cv : null;
      } catch (e) { return null; }
    });
    miniCola = r.then(() => {}, () => {});
    return r;
  }

  /** Dónde está la vista (para recordarla al volver a abrir el mismo documento). */
  function posicion() {
    if (!P.length || !tops.length) return null;
    const i = paginaEn(cont.scrollTop), p = P[i];
    return { p: i, fy: Math.max(-arriba / p.ph, (cont.scrollTop - tops[i]) / p.ph), x: cont.scrollLeft / Math.max(1, lienzo.offsetWidth), z: zoom, zb: 2, n: P.length };   // zb 2: zoom contado desde «página entera»
  }
  /** Vuelve a una posición guardada con posicion() (si el documento sigue teniendo esas páginas). */
  function irAPosicion(o) {
    if (!o || !P.length || o.n !== P.length || !(o.p >= 0 && o.p < P.length)) return;
    zoom = o.zb === 2 ? limitar(+o.z || 1) : zoomInicial();   // las guardadas antes contaban el 100 % de otra forma
    recolocar(false, true);
    cont.scrollLeft = (+o.x || 0) * lienzo.offsetWidth;
    cont.scrollTop = Math.max(0, tops[o.p] + Math.min(1, +o.fy || 0) * P[o.p].ph);   // fy puede ser negativo: el margen de arriba de la primera página
    actualizar();
  }

  /** Foto de lo que se ve, encima del visor, para cambios que obligan a volver a abrir el documento (girar, borrar, recortar,
   *  deshacerlos…): abrir() vacía el lienzo y pinta de cero, y sin la foto se veía un instante el fondo vacío (parpadeo).
   *  congelar() la pone justo antes de abrir; descongelar() la quita en cuanto las páginas que se ven ya están pintadas
   *  (o a los 3 s como mucho, o enseguida si algo falla). La foto no recibe clics: lo de debajo ya se puede usar. */
  let foto = null;
  function congelar() {
    quitarFoto();
    if (!P.length || !cont || !cont.clientWidth || !cont.clientHeight) return;
    const padre = cont.parentElement, r = cont.getBoundingClientRect(), rp = padre.getBoundingClientRect(), k = window.devicePixelRatio || 1;
    const cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(r.width * k)); cv.height = Math.max(1, Math.round(r.height * k));
    const g = cv.getContext("2d", { alpha: false });
    g.scale(k, k);
    g.fillStyle = getComputedStyle(cont).backgroundColor || "#e9e8e9"; g.fillRect(0, 0, r.width, r.height);
    const dentro = b => b.width > 0 && b.height > 0 && b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom;
    for (const p of P) {
      if (!p.el) continue;
      const b = p.el.getBoundingClientRect(); if (!dentro(b)) continue;
      g.fillStyle = "#fff"; g.fillRect(b.left - r.left, b.top - r.top, b.width, b.height);
      for (const c of p.el.querySelectorAll("canvas, img")) {   // img: una imagen abierta (no PDF)
        const bc = c.getBoundingClientRect();
        if (!(c.width || c.naturalWidth) || (c.tagName === "IMG" && !c.complete) || !dentro(bc) || getComputedStyle(c).visibility === "hidden") continue;
        try { g.drawImage(c, bc.left - r.left, bc.top - r.top, bc.width, bc.height); } catch (e) { /* lienzo soltado */ }
      }
    }
    Object.assign(cv.style, { position: "absolute", left: (r.left - rp.left) + "px", top: (r.top - rp.top) + "px", width: r.width + "px", height: r.height + "px", zIndex: 4, pointerEvents: "none" });
    cv.className = "foto-visor";
    padre.appendChild(cv);
    foto = { cv, hasta: Date.now() + 3000, raf: 0 };
  }
  function quitarFoto() {
    if (!foto) return;
    cancelAnimationFrame(foto.raf); foto.cv.remove(); soltarLienzo(foto.cv); foto = null;
  }
  const soltarLienzo = c => { c.width = c.height = 0; };
  /** Quita la foto cuando lo que se ve ya está pintado (al momento si «ya»). */
  function descongelar(ya) {
    if (!foto) return;
    if (ya || !P.length) { quitarFoto(); return; }
    const mirar = () => {
      if (!foto) return;
      const y0 = cont.scrollTop, y1 = y0 + cont.clientHeight, a = paginaEn(y0), b = finFila(paginaEn(y1));
      let listo = true;
      for (let i = a; i <= b && listo; i++) { const p = P[i]; const im = p && p.el.querySelector("img");
        if (!p || !p.vivo || p.tarea || p.refrescar || !(p.el.querySelector("canvas") || (im && im.complete && im.naturalWidth))) listo = false; }
      if (listo || Date.now() > foto.hasta) quitarFoto(); else foto.raf = requestAnimationFrame(mirar);
    };
    foto.raf = requestAnimationFrame(mirar);
  }

  /** Bytes del PDF abierto (para compartir/guardar cuando no hay ref). */
  async function bytesPdf() { return doc ? await doc.getData() : null; }

  return {
    iniciar, precalentar, abrir, recargar, congelar, descongelar, cerrar, soltar, destruirRetenido, irA, marcarActual, ajustar, ponerLibro, ponerLigero, enLigero: () => ligero, enLibro, bytesPdf, miniatura, posicion, irAPosicion, tipoPorBytes,
    zoomMas, zoomMenos, zoomA100, ponerZoomPct: pct => ponerZoom(pct / 100), fijar, relayout: () => { calcularBase(); recolocar(true); crearMiniaturasSiHaceFalta(); setTimeout(minisVisibles, 60); }, repintar,
    buscar, siguienteResultado, anteriorResultado, numResultados, indiceResultado, limpiarBusqueda, textoBuscado, buscaDentro,
    geomPagina: i => (P[i] ? { el: P[i].el, w: P[i].w, h: P[i].h } : null),   // marco en pantalla y tamaño en puntos (con giro) de la página i
    documento: () => (modo === "pdf" ? doc : null),   // el documento de pdf.js (índice, anotaciones, metadatos); null si es una imagen
    tamPagina: i => (P[i] ? { w: P[i].w, h: P[i].h, px: modo === "imagen" } : null),   // puntos PDF (o píxeles si es una imagen)
    indiceDePagina: el => P.findIndex(p => p.el === el),
    versionGeom: () => verGeom,
    pagina: () => actual, total: () => P.length, zoomPct: () => Math.round(zoom * 100), abierto: () => P.length > 0
  };
  function crearMiniaturasSiHaceFalta() { if (minis && P.length && !minis.children.length) crearMiniaturas(); }
  /** Vuelve a pintar todas las páginas y miniaturas. WebKitGTK (PC) y el WebView de Android pueden tirar el dibujo de los
   *  canvas mientras el visor está escondido (al ir a Ajustes): al volver se veían el PDF y las miniaturas en blanco. */
  function repintar() {
    if (!P.length) return;
    P.forEach((p, i) => { if (p.vivo || p.viejo || p.tarea) liberar(i); });
    cola.length = 0;
    if (minis && minis.children.length) crearMiniaturas();
    actualizar();
  }
})();
