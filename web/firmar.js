// Nata PDF: grupo «Firmar y rellenar» de la bandeja del visor (formularios, firma dibujada, texto, fecha y marcas ✓/✗).
// Se carga después de organizar.js y antes de app.js: reutiliza de él cargarPdfLib(), editarDoc(), bytesDoc, esPdf y el guardado,
// y de app.js las ayudas ($, eh, t, aviso, grupoAbierto, abrirGrupo, cerrarGrupo, LOCALE…) cuando se ejecuta.
// Las cosas que se ponen en la página se colocan en un recuadro arrastrable sobre el visor y, al fijarlas, se escriben con pdf-lib.
"use strict";

const TINTA = "#241f31";                 // color del trazo, del texto y de las marcas (el del texto de la app)
const TINTA_PDF = [0x24 / 255, 0x1f / 255, 0x31 / 255];
const MAX_FIRMAS = 3, CLAVE_FIRMAS = "nata.firmas";
const ALTO_LINEA = 1.2;                  // la caja de un texto mide 1,2 veces su tamaño de letra

let lienzoFirma = null, trazoActivo = false, hayTrazo = false;   // recuadro de dibujo de la firma
let tokenForm = 0;                       // para descartar la lectura de campos si la bandeja ya se rehízo
let colocando = null;                    // elemento elegido a la espera de que se toque la página: {tipo, texto?, png?, asp}
let caja = null;                         // recuadro de colocación activo: {item, pag, fx, fy, fw, fh, asp, el, …}
let rafCaja = 0;

// ---------------------------------------------------------------- firmas guardadas (localStorage, como los recientes y los ajustes)
function leerFirmas() {
  try { const l = JSON.parse(localStorage.getItem(CLAVE_FIRMAS)); return Array.isArray(l) ? l.filter(x => typeof x === "string").slice(0, MAX_FIRMAS) : []; }
  catch (e) { return []; }
}
function escribirFirmas(l) { try { localStorage.setItem(CLAVE_FIRMAS, JSON.stringify(l)); } catch (e) { /* sin almacenamiento */ } }

// ---------------------------------------------------------------- pantalla del grupo
function herramientasFirmar(c) {
  cancelarColocacion();
  if (!Visor.abierto() || !esPdf) { c.insertAdjacentHTML("beforeend", `<p class="nota">${eh(t("orgSoloPdf"))}</p>`); return; }
  if (vistaGrupo.firmar && rellenarVistaGrupo("firmar", c)) return;   // subvista (Sellos), en paginas.js
  const b = (id, texto, clase = "") => `<button id="${id}" class="${clase}">${eh(texto)}</button>`;
  c.insertAdjacentHTML("beforeend",
    `<h3 class="ap-tit">${eh(t("hdFirmar"))}</h3>` +
    `<p class="nota"><b>${eh(t("firFirma"))}</b> ${eh(t("firDibuja"))}</p>` +
    `<canvas id="fir-lienzo" width="600" height="220"></canvas>` +
    `<div class="org-fila">${b("fir-borrar", t("firLimpiar"))}${b("fir-guardar", t("firGuardarFirma"), "primario")}</div>` +
    `<div id="fir-lista"></div>` +
    `<p class="nota"><b>${eh(t("firPonerTitulo"))}</b></p>` +
    `<div class="org-fila"><input class="texto" id="fir-texto" type="text" placeholder="${eh(t("firTextoPH"))}">${b("fir-poner-texto", t("firPonerTexto"))}</div>` +
    `<div class="org-fila">${b("fir-fecha", t("firFecha", fechaHoy()))}</div>` +
    `<div class="org-fila">${b("fir-si", "✓", "fir-marca")}${b("fir-no", "✗", "fir-marca")}</div>` +
    FirmaDigital.seccionBandeja() +   // firma con certificado (.p12), firmadigital.js
    `<h3 class="ap-tit">${eh(t("hdSellos"))}</h3>` +
    `<div class="org-fila">${b("fir-sellos", t("hdPonerSello"))}</div>` +
    `<h3 class="ap-tit">${eh(t("prSeccion"))}</h3>` + (Plataforma.puedeCifrar && proteccion ? `<p class="nota">${eh(t("prProtegidoCorto"))}</p>` : "") +
      `<div class="org-fila">${Plataforma.puedeCifrar ? b("fir-proteger", t(proteccion ? "prCambiarCorto" : "prPonerCorto")) : ""}${b("fir-limpiar", t("lpBotonBandeja"))}</div>` +   // limpiar.js
    `<h3 class="ap-tit">${eh(t("hdForms"))}</h3>` +
    (soloLectura ? "" : `<div class="org-fila">${b("fir-crearform", t("cfCrear"))}</div>`) +
    `<div id="fir-form"><p class="nota">${eh(t("firBuscando"))}</p></div>`);

  prepararLienzoFirma();
  pintarListaFirmas();
  $("fir-borrar").onclick = limpiarLienzoFirma;
  $("fir-guardar").onclick = () => { contarUso("firma"); guardarFirma(); };
  $("fir-poner-texto").onclick = () => {
    const tx = $("fir-texto").value.trim();
    if (!tx) { aviso(t("firSinTexto")); return; }
    contarUso("ponertexto"); empezarColocar({ tipo: "texto", texto: tx });
  };
  $("fir-fecha").onclick = () => contarUso("fecha") || empezarColocar({ tipo: "texto", texto: fechaHoy() });
  if ($("fir-crearform")) $("fir-crearform").onclick = () => { contarUso("crearform"); abrirVista("firmar", "crearform"); };
  $("fir-sellos").onclick = () => abrirVista("firmar", "sellos");
  FirmaDigital.enlazarBandeja();
  $("fir-limpiar").onclick = () => abrirVista("firmar", "limpiar");
  if ($("fir-proteger")) $("fir-proteger").onclick = () => { contarUso("proteger"); abrirVista("firmar", "proteger"); };
  $("fir-si").onclick = () => contarUso("marcas") || empezarColocar({ tipo: "si" });
  $("fir-no").onclick = () => contarUso("marcas") || empezarColocar({ tipo: "no" });
  leerFormulario();
}

/** Fecha de hoy con el formato del idioma activo (sin espacios raros que Helvetica no tiene). */
function fechaHoy() {
  let s;
  try { s = new Date().toLocaleDateString(LOCALE()); } catch (e) { s = new Date().toLocaleDateString(); }
  return s.replace(/[   ]/g, " ");
}

// ---------------------------------------------------------------- 1. formularios (AcroForm)
async function leerFormulario() {
  const mi = ++tokenForm, cont = $("fir-form");
  try {
    const L = await cargarPdfLib();
    const d = await L.PDFDocument.load(bytesDoc);
    if (mi !== tokenForm || !cont.isConnected) return;
    const campos = d.getForm().getFields().filter(f =>
      f instanceof L.PDFTextField || f instanceof L.PDFCheckBox || f instanceof L.PDFRadioGroup || f instanceof L.PDFDropdown || f instanceof L.PDFOptionList);
    if (!campos.length) { cont.innerHTML = `<p class="nota">${eh(t("firSinCampos"))}</p>`; return; }
    let h = `<div class="grupo fir-campos">`;
    campos.forEach(f => {
      const nom = eh(f.getName()), dn = `data-n="${nom}"`;
      if (f instanceof L.PDFTextField) {
        const v = f.getText() || "";
        // varias líneas: en un cuadro de una sola se perdían los saltos (el salto tras <textarea> es del HTML: no cuenta como texto)
        h += f.isMultiline()
          ? `<label class="cv-campo"><span>${nom}</span><textarea class="texto" rows="3" data-k="txt" ${dn}${f.isReadOnly() ? " disabled" : ""}>\n${eh(v)}</textarea></label>`
          : `<label class="campo"><span>${nom}</span><input class="valor" type="text" data-k="txt" ${dn} value="${eh(v)}"${f.isReadOnly() ? " disabled" : ""}></label>`;
      } else if (f instanceof L.PDFCheckBox) {
        h += `<label class="campo calarma"><span>${nom}</span><input type="checkbox" role="switch" data-k="chk" ${dn}${f.isChecked() ? " checked" : ""}${f.isReadOnly() ? " disabled" : ""}></label>`;
      } else {   // botones de opción, desplegables y listas: se elige una opción
        let sel = ""; try { const s = f.getSelected(); sel = Array.isArray(s) ? (s[0] || "") : (s || ""); } catch (e) { /* sin selección */ }
        const ops = f.getOptions();
        h += `<label class="campo"><span>${nom}</span><select data-k="sel" ${dn}${f.isReadOnly() ? " disabled" : ""}><option value="">${eh(t("firSinElegir"))}</option>` +
          ops.map(o => `<option value="${eh(o)}"${o === sel ? " selected" : ""}>${eh(o)}</option>`).join("") + `</select></label>`;
      }
    });
    h += `</div><label class="calarma"><input type="checkbox" role="switch" id="fir-aplanar"><span>${eh(t("firAplanar"))}</span></label>` +
      `<div class="org-fila"><button id="fir-aplicar" class="primario">${eh(t("firAplicar"))}</button></div>`;
    cont.innerHTML = h;
    cont.querySelectorAll("[data-k]").forEach(e => { e.antes = valorCampo(e); });   // para escribir luego solo lo que se cambie
    $("fir-aplicar").onclick = () => { contarUso("formulario"); aplicarFormulario(); };
  } catch (e) { if (mi === tokenForm && cont.isConnected) cont.innerHTML = `<p class="nota">${eh(t("firSinCampos"))}</p>`; }
}

const valorCampo = e => (e.dataset.k === "chk" ? e.checked : e.value);
async function aplicarFormulario() {
  // solo lo cambiado: reescribirlo todo estropeaba campos sin tocar (una lista con varias opciones marcadas se quedaba con la primera)
  const valores = Array.from(document.querySelectorAll("#fir-form [data-k]")).filter(e => !e.disabled && valorCampo(e) !== e.antes)
    .map(e => ({ k: e.dataset.k, n: e.dataset.n, v: valorCampo(e) }));
  const aplanar = $("fir-aplanar").checked;
  let fallos = 0;
  const hecho = await editarDoc((d, L) => {
    const form = d.getForm();
    valores.forEach(x => {
      try {
        const f = form.getField(x.n);
        if (x.k === "txt") f.setText(x.v);
        else if (x.k === "chk") { if (x.v) f.check(); else f.uncheck(); }
        else if (x.v) f.select(x.v);
        else f.clear();   // «Sin elegir»
      } catch (e) { fallos++; }
    });
    if (aplanar) form.flatten();
  }, { suave: true });   // el visor pinta los campos como imagen: basta repintar, sin reabrir ni parpadeo
  if (!hecho) return;   // editarDoc ya avisó del error
  aviso(fallos ? t("firAplicadoFallos", fallos) : t("firAplicado"));
  if (grupoAbierto === "firmar") abrirGrupo("firmar");   // vuelve a leer los campos (si se aplanó, ya no hay)
}

// ---------------------------------------------------------------- 2. dibujar y guardar la firma
function prepararLienzoFirma() {
  const cv = lienzoFirma = $("fir-lienzo"), cx = cv.getContext("2d");
  hayTrazo = false; trazoActivo = false;
  cx.lineWidth = 5; cx.lineCap = "round"; cx.lineJoin = "round"; cx.strokeStyle = TINTA;
  const punto = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
  cv.onpointerdown = e => {
    e.preventDefault(); cv.setPointerCapture(e.pointerId); trazoActivo = true; hayTrazo = true;
    const [x, y] = punto(e); cx.beginPath(); cx.moveTo(x, y); cx.lineTo(x + 0.01, y); cx.stroke();   // un toque deja un punto
  };
  cv.onpointermove = e => { if (!trazoActivo) return; e.preventDefault(); const [x, y] = punto(e); cx.lineTo(x, y); cx.stroke(); cx.beginPath(); cx.moveTo(x, y); };
  const fin = () => { trazoActivo = false; };
  cv.onpointerup = fin; cv.onpointercancel = fin;
}
function limpiarLienzoFirma() { if (!lienzoFirma) return; lienzoFirma.getContext("2d").clearRect(0, 0, lienzoFirma.width, lienzoFirma.height); hayTrazo = false; }

/** Recorta el dibujo a su caja (con un margen) y lo devuelve como PNG transparente en dataURL, o null si está vacío. */
function recortarFirma() {
  const cv = lienzoFirma, w = cv.width, h = cv.height, px = cv.getContext("2d").getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const m = 6; x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(w - 1, x1 + m); y1 = Math.min(h - 1, y1 + m);
  const o = document.createElement("canvas"); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
  o.getContext("2d").drawImage(cv, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
  return o.toDataURL("image/png");
}

function guardarFirma() {
  if (!hayTrazo) { aviso(t("firVacia")); return; }
  const png = recortarFirma();
  if (!png) { aviso(t("firVacia")); return; }
  const l = leerFirmas();
  if (l.length >= MAX_FIRMAS) { aviso(t("firMax", MAX_FIRMAS)); return; }
  l.push(png); escribirFirmas(l); limpiarLienzoFirma(); pintarListaFirmas(); aviso(t("firGuardada"));
}

function pintarListaFirmas() {
  const cont = $("fir-lista"), l = leerFirmas();
  if (!l.length) { cont.innerHTML = `<p class="nota">${eh(t("firNinguna"))}</p>`; return; }
  cont.innerHTML = l.map((src, i) =>
    `<div class="org-fila fir-fila"><span class="fir-mini"><img alt="" src="${src}"></span>` +
    `<button data-borrar="${i}" class="peligro">${eh(t("borrar"))}</button><button data-poner="${i}" class="primario">${eh(t("firPonerFirma"))}</button></div>`).join("");
  cont.querySelectorAll("[data-poner]").forEach(bt => bt.onclick = () => {
    const src = leerFirmas()[+bt.dataset.poner]; if (!src) return;
    contarUso("firma");
    const im = new Image();
    im.onload = () => empezarColocar({ tipo: "firma", png: src, asp: im.naturalWidth / im.naturalHeight });
    im.src = src;
  });
  cont.querySelectorAll("[data-borrar]").forEach(bt => bt.onclick = async () => {
    const src = leerFirmas()[+bt.dataset.borrar]; if (!src) return;
    if (!(await confirmarBorrar(t("cbFirma"), src))) return;   // app.js: «¿Seguro que quieres borrarlo?» con la firma a la vista
    const l2 = leerFirmas(), k = l2.indexOf(src); if (k >= 0) { l2.splice(k, 1); escribirFirmas(l2); }
    if ($("fir-lista") && $("fir-lista").isConnected) pintarListaFirmas();
  });
}

// ---------------------------------------------------------------- 3. colocar en la página
/** Se cierra la bandeja y se espera un toque en la página (o Esc para cancelar). */
async function empezarColocar(item) {
  if (item.tipo === "texto") {   // se mide el texto con la fuente real del PDF; si Helvetica no lo admite, se avisa ya
    try {
      const L = await cargarPdfLib();
      const dd = await L.PDFDocument.create(), f = await dd.embedFont(L.StandardFonts.Helvetica);
      item.asp = f.widthOfTextAtSize(item.texto, 100) / (100 * ALTO_LINEA);
    } catch (e) { aviso(t("firCaracteres")); return; }
  } else if (item.tipo === "sello") {   // el sello mide su texto en negrita más el margen del recuadro (paginas.js)
    try { item.asp = await proporcionSello(item.texto); } catch (e) { aviso(t("firCaracteres")); return; }
  } else if (item.tipo !== "firma" && item.tipo !== "imagen") item.asp = 1;   // la imagen trae su proporción (ponerimagen.js)
  cancelarColocacion();
  colocando = item;
  cerrarGrupo();
  if (item.tipo === "sello") iniciarFantasma(item);   // con ratón, el sello se ve (semitransparente) donde se va a poner
  aviso(t("firToca"));
  $("area").addEventListener("click", alTocarPagina, true);
}

// ---- vista previa del sello: sigue al ratón mientras se espera el clic (Escape, cambiar de herramienta o el clic la quitan)
let fantasma = null;   // {el, item, raf, ev}
function iniciarFantasma(item) {
  quitarFantasma();
  const el = document.createElement("div");
  el.className = "fir-cont fir-sello fir-fantasma"; el.textContent = item.texto; el.hidden = true;
  el.style.color = el.style.borderColor = `rgb(${item.color.map(x => Math.round(x * 255)).join(",")})`;
  $("lienzo").appendChild(el);
  fantasma = { el, item, raf: 0, ev: null };
  $("area").addEventListener("pointermove", moverFantasma);
  $("area").addEventListener("pointerleave", ocultarFantasma);
}
function quitarFantasma() {
  if (!fantasma) return;
  cancelAnimationFrame(fantasma.raf); fantasma.el.remove();
  $("area").classList.remove("vista-sello");
  $("area").removeEventListener("pointermove", moverFantasma);
  $("area").removeEventListener("pointerleave", ocultarFantasma);
  fantasma = null;
}
function ocultarFantasma() { if (fantasma) { fantasma.el.hidden = true; $("area").classList.remove("vista-sello"); } }
function moverFantasma(e) {
  if (!fantasma || e.pointerType === "touch") return;   // con el dedo no hay «cursor» que seguir
  fantasma.ev = { cx: e.clientX, cy: e.clientY, t: e.target };
  if (!fantasma.raf) fantasma.raf = requestAnimationFrame(pintarFantasma);
}
function pintarFantasma() {
  const f = fantasma; if (!f) return; f.raf = 0;
  const marco = f.ev.t.closest ? f.ev.t.closest(".pagina") : null, i = marco ? Visor.indiceDePagina(marco) : -1, g = i >= 0 ? Visor.geomPagina(i) : null;
  if (!g) { ocultarFantasma(); return; }
  // mismo tamaño y mismo reparto que tendrá el recuadro al hacer clic (crearCaja / colocarCaja)
  const W = g.el.offsetWidth, H = g.el.offsetHeight, r = g.el.getBoundingClientRect();
  const fw = Math.min(22 * ALTO_SELLO * f.item.asp / g.w, 0.9), fh = fw * W / (f.item.asp * H);
  const fx = Math.min(Math.max(0, (f.ev.cx - r.left) / r.width - fw / 2), 1 - fw), fy = Math.min(Math.max(0, (f.ev.cy - r.top) / r.height - fh / 2), 1 - fh);
  const s = f.el.style, c = fh * H / ALTO_SELLO;
  s.left = Math.round(g.el.offsetLeft + fx * W) + "px"; s.top = Math.round(g.el.offsetTop + fy * H) + "px";
  s.width = Math.round(fw * W) + "px"; s.height = Math.round(fh * H) + "px";
  s.fontSize = c + "px"; s.borderWidth = Math.max(1, c * 0.09) + "px"; s.borderRadius = c * 0.35 + "px";
  f.el.hidden = false; $("area").classList.add("vista-sello");
}

function alTocarPagina(e) {
  if (!colocando || (caja && caja.el.contains(e.target))) return;
  const marco = e.target.closest ? e.target.closest(".pagina") : null;
  if (!marco) return;
  const i = Visor.indiceDePagina(marco);
  if (i < 0) return;
  e.preventDefault(); e.stopPropagation();
  const item = colocando; colocando = null;
  $("area").removeEventListener("click", alTocarPagina, true);
  quitarFantasma();
  crearCaja(item, i, e.clientX, e.clientY);
}

/** Cancela tanto la espera del toque como un recuadro ya puesto. */
function cancelarColocacion() {
  colocando = null;
  $("area").removeEventListener("click", alTocarPagina, true);
  quitarFantasma();
  if (caja) { cancelAnimationFrame(rafCaja); caja.el.remove(); caja = null; }
}
// Escape y el botón atrás la cancelan desde window.atras (app.js): con un oyente propio, después atras() se iba además del documento

function crearCaja(item, pag, cx, cy) {
  const g = Visor.geomPagina(pag); if (!g) return;
  const W = g.el.offsetWidth, H = g.el.offsetHeight, r = g.el.getBoundingClientRect();
  // tamaño inicial en fracciones de la página: firma ≈ 28 % del ancho; texto de 14 pt; marca de 28 pt
  let fw, fh;
  if (item.tipo === "firma") fw = Math.min(0.28, 200 / g.w);
  else if (item.tipo === "imagen") fw = Math.min(0.4, 240 / g.w, 0.6 * g.h * item.asp / g.w);   // ≈ 40 % del ancho, sin pasar del 60 % del alto
  else if (item.tipo === "texto") fw = 14 * ALTO_LINEA * item.asp / g.w;
  else if (item.tipo === "sello") fw = 22 * ALTO_SELLO * item.asp / g.w;   // cuerpo de letra de 22 pt
  else if (item.tipo === "campo") fw = item.ancho / g.w;   // campo de formulario: ancho y alto propios (formularios.js)
  else fw = 28 / g.w;
  fw = Math.min(fw, 0.9);
  fh = item.tipo === "campo" ? Math.min(item.alto / g.h, 0.9) : fw * W / (item.asp * H);
  let fx = Math.min(Math.max(0, (cx - r.left) / r.width - fw / 2), 1 - fw), fy = Math.min(Math.max(0, (cy - r.top) / r.height - fh / 2), 1 - fh);
  if (item.pos) ({ fx, fy, fw, fh } = item.pos);   // mover un campo: parte de su sitio y tamaño

  const el = document.createElement("div");
  el.className = "fir-caja";
  el.innerHTML = `<div class="fir-cont"></div><button class="fir-asa" title="${eh(t("firTamano"))}" aria-label="${eh(t("firTamano"))}"></button>` +
    `<div class="fir-barra">` + (item.tipo === "imagen" ? `<button class="fir-girar" title="${eh(t("piGirar"))}" aria-label="${eh(t("piGirar"))}">↻</button>` : "") +
    `<button class="fir-ok primario" title="${eh(t("firFijar"))}" aria-label="${eh(t("firFijar"))}">✓</button>` +
    `<button class="fir-no peligro" title="${eh(t("cancelar"))}" aria-label="${eh(t("cancelar"))}">✕</button></div>`;
  const cont = el.firstChild;
  if (item.tipo === "firma") cont.innerHTML = `<img alt="" draggable="false" src="${item.png}">`;
  else if (item.tipo === "imagen") { cont.innerHTML = `<img alt="" draggable="false" src="${item.vista}">`; if (item.opac < 1) cont.firstChild.style.opacity = item.opac; }
  else if (item.tipo === "texto") { cont.className = "fir-cont fir-texto"; cont.textContent = item.texto; }
  else if (item.tipo === "campo") {   // vista previa según el tipo: recuadro con el nombre, ✓, ○ o ▾
    cont.className = "fir-cont fir-campo fir-campo-" + item.sub;
    cont.innerHTML = item.sub === "casilla" ? "✓" : item.sub === "opcion" ? "○" : `<span>${eh(item.nombre)}</span>` + (item.sub === "lista" ? "<i>▾</i>" : "");
  } else if (item.tipo === "sello") {
    cont.className = "fir-cont fir-sello"; cont.textContent = item.texto;
    cont.style.color = cont.style.borderColor = `rgb(${item.color.map(x => Math.round(x * 255)).join(",")})`;
  } else cont.innerHTML = item.tipo === "si"
    ? `<svg viewBox="0 0 100 100"><polyline points="8,55 38,88 92,12" fill="none" stroke="${TINTA}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/></svg>`
    : `<svg viewBox="0 0 100 100"><path d="M10,10 L90,90 M90,10 L10,90" fill="none" stroke="${TINTA}" stroke-width="12" stroke-linecap="round"/></svg>`;
  $("lienzo").appendChild(el);
  caja = { item, pag, fx, fy, fw, fh, asp: item.asp, el, esc: 0 };
  colocarCaja();

  // arrastrar el recuadro
  el.onpointerdown = e => {
    if (e.target.closest(".fir-barra") || e.target.closest(".fir-asa")) return;
    e.preventDefault(); el.setPointerCapture(e.pointerId);
    const gg = Visor.geomPagina(caja.pag), x0 = e.clientX, y0 = e.clientY, fx0 = caja.fx, fy0 = caja.fy;
    el.onpointermove = m => {
      caja.fx = Math.min(Math.max(0, fx0 + (m.clientX - x0) / gg.el.offsetWidth), 1 - caja.fw);
      caja.fy = Math.min(Math.max(0, fy0 + (m.clientY - y0) / gg.el.offsetHeight), 1 - caja.fh);
      colocarCaja();
    };
    el.onpointerup = el.onpointercancel = () => { el.onpointermove = null; };
  };
  // cambiar de tamaño con el asa (se conserva la proporción)
  const asa = el.querySelector(".fir-asa");
  asa.onpointerdown = e => {
    e.preventDefault(); e.stopPropagation(); asa.setPointerCapture(e.pointerId);
    const gg = Visor.geomPagina(caja.pag), W2 = gg.el.offsetWidth, H2 = gg.el.offsetHeight, x0 = e.clientX, y0 = e.clientY, fw0 = caja.fw, fh0 = caja.fh;
    asa.onpointermove = m => {
      if (caja.item.tipo === "campo" && !esCuadradoCF(caja.item.sub)) {   // un campo cambia de ancho y de alto por separado
        caja.fw = Math.min(Math.max(0.02, fw0 + (m.clientX - x0) / W2), 1 - caja.fx);
        caja.fh = Math.min(Math.max(0.01, fh0 + (m.clientY - y0) / H2), 1 - caja.fy);
        colocarCaja(); return;
      }
      let fw2 = Math.max(0.03, fw0 + (m.clientX - x0) / W2);
      fw2 = Math.min(fw2, 1 - caja.fx, (1 - caja.fy) * H2 * caja.asp / W2);   // que no se salga de la página
      caja.fw = fw2; caja.fh = fw2 * W2 / (caja.asp * H2);
      colocarCaja();
    };
    asa.onpointerup = asa.onpointercancel = () => { asa.onpointermove = null; };
  };
  el.querySelector(".fir-no").onclick = cancelarColocacion;
  el.querySelector(".fir-ok").onclick = fijarCaja;
  if (item.tipo === "imagen") el.querySelector(".fir-girar").onclick = girarCajaImagen;   // ponerimagen.js
  vigilarCaja();
}

/** Pone el recuadro en pantalla según sus fracciones de página (así sigue en su sitio al cambiar el zoom). */
function colocarCaja() {
  const g = caja && Visor.geomPagina(caja.pag); if (!g) return;
  const W = g.el.offsetWidth, H = g.el.offsetHeight, s = caja.el.style;
  s.left = Math.round(g.el.offsetLeft + caja.fx * W) + "px"; s.top = Math.round(g.el.offsetTop + caja.fy * H) + "px";
  s.width = Math.round(caja.fw * W) + "px"; s.height = Math.round(caja.fh * H) + "px";
  if (caja.item.tipo === "texto") caja.el.firstChild.style.fontSize = (caja.fh * H / ALTO_LINEA) + "px", caja.el.firstChild.style.lineHeight = (caja.fh * H) + "px";
  if (caja.item.tipo === "campo") caja.el.firstChild.style.fontSize = Math.max(7, Math.min(caja.fh * H * 0.6, 14, caja.fw * W * 0.8)) + "px";
  if (caja.item.tipo === "sello") {   // letra, borde y esquinas en proporción al alto del recuadro
    const s = caja.fh * H / ALTO_SELLO, cs = caja.el.firstChild.style;
    cs.fontSize = s + "px"; cs.borderWidth = Math.max(1, s * 0.09) + "px"; cs.borderRadius = s * 0.35 + "px";
  }
  caja.el.classList.toggle("fir-abajo", g.el.offsetTop + caja.fy * H < 56);   // si no cabe arriba, los botones van debajo
  caja.esc = W;
}
/** Mientras hay recuadro: si cambia el zoom lo recoloca, y si la página desaparece (se cerró el documento) lo quita. */
function vigilarCaja() {
  cancelAnimationFrame(rafCaja);
  const paso = () => {
    if (!caja) return;
    const g = Visor.geomPagina(caja.pag);
    if (!g || !g.el.isConnected || !caja.el.isConnected) { cancelarColocacion(); return; }
    if (g.el.offsetWidth !== caja.esc) colocarCaja();
    rafCaja = requestAnimationFrame(paso);
  };
  rafCaja = requestAnimationFrame(paso);
}

// ---------------------------------------------------------------- pantalla → puntos del PDF
/**
 * Devuelve la función (u, v) → [x, y] que lleva un punto de la página tal como se VE (origen arriba a la izquierda, y hacia abajo,
 * ya girada) a coordenadas del PDF (origen abajo a la izquierda de la caja visible, sin girar), más el tamaño visto (vw, vh) y el giro.
 */
function conversorPagina(pagina) {
  const cb = pagina.getCropBox ? pagina.getCropBox() : pagina.getMediaBox();
  const giro = ((pagina.getRotation().angle % 360) + 360) % 360, cw = cb.width, ch = cb.height;
  const vw = giro % 180 ? ch : cw, vh = giro % 180 ? cw : ch;
  const aPdf = (u, v) => {
    let x, y;
    if (giro === 90) { x = v; y = u; }
    else if (giro === 180) { x = cw - u; y = v; }
    else if (giro === 270) { x = cw - v; y = ch - u; }
    else { x = u; y = ch - v; }
    return [cb.x + x, cb.y + y];
  };
  return { aPdf, vw, vh, giro };
}

/** Copia de lo que hay en el recuadro, pegada a la página (en %, así sigue a la página si cambia el zoom). La quita el visor al repintar. */
function ponerPrevia(c) {
  const g = Visor.geomPagina(c.pag); if (!g || !c.el.firstChild) return null;
  const prev = c.el.firstChild.cloneNode(true);
  prev.classList.add("previa-edicion"); prev.dataset.pag = c.pag;
  Object.assign(prev.style, { position: "absolute", left: 100 * c.fx + "%", top: 100 * c.fy + "%", width: 100 * c.fw + "%", height: 100 * c.fh + "%", zIndex: 3 });
  g.el.appendChild(prev);
  return prev;
}

async function fijarCaja() {
  if (!caja) return;
  const { item, pag, fx, fy, fw, fh } = caja;
  if (item.alFijar) { cancelarColocacion(); await item.alFijar({ pag, fx, fy, fw, fh }); return; }   // firma digital: el recuadro solo dice dónde va
  // lo recién puesto se queda a la vista, pegado a la página, hasta que el visor termine de repintarla (el visor lo quita): se ve al instante
  const previa = item.tipo === "campo" ? null : ponerPrevia(caja);
  cancelarColocacion();
  // un campo de formulario (nuevo o movido de otra página) o una imagen en varias páginas: se repintan todas las que se ven
  const suave = { suave: true, paginas: item.tipo === "campo" || (item.tipo === "imagen" && item.paginas) ? undefined : [pag] };
  const ok = await editarDoc(async (d, L) => {
    const pagina = d.getPage(pag), { aPdf, vw, vh, giro } = conversorPagina(pagina);
    const u = fx * vw, v = fy * vh, w = fw * vw, h = fh * vh;
    if (item.tipo === "campo") return await fijarCampo(d, L, item, pagina, u, v, w, h);   // formularios.js
    if (item.tipo === "imagen") return await fijarImagenPag(d, L, item, pag, fx, fy, fw);   // ponerimagen.js
    const rotate = L.degrees(giro);   // el contenido queda derecho tal como se ve en pantalla
    const color = L.rgb(TINTA_PDF[0], TINTA_PDF[1], TINTA_PDF[2]);
    if (item.tipo === "firma") {
      const bin = atob(item.png.split(",")[1]), bytes = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
      const img = await d.embedPng(bytes), [x, y] = aPdf(u, v + h);   // esquina inferior izquierda vista
      pagina.drawImage(img, { x, y, width: w, height: h, rotate });
    } else if (item.tipo === "texto") {
      const font = await d.embedFont(L.StandardFonts.Helvetica), size = h / ALTO_LINEA;
      const [x, y] = aPdf(u, v + h / 2 + 0.33 * size);                    // línea base del texto
      pagina.drawText(item.texto, { x, y, size, font, color, rotate });
    } else if (item.tipo === "sello") {
      await dibujarSello(d, L, pagina, u, v, w, h, item);   // paginas.js
    } else {
      const P = (a, b) => { const [x, y] = aPdf(u + a * w, v + b * h); return { x, y }; };
      const lineas = item.tipo === "si"
        ? [[0.08, 0.55, 0.38, 0.88], [0.38, 0.88, 0.92, 0.12]]
        : [[0.1, 0.1, 0.9, 0.9], [0.9, 0.1, 0.1, 0.9]];
      const grosor = Math.min(w, h) * 0.12;
      lineas.forEach(([a, b, c, e]) => pagina.drawLine({ start: P(a, b), end: P(c, e), thickness: grosor, color,
        lineCap: L.LineCapStyle ? L.LineCapStyle.Round : undefined }));
    }
  }, suave);
  if (!ok && previa) previa.remove();   // no se pudo: lo recién puesto no debe quedarse en la página
  if (ok && item.tipo === "imagen" && item.paginas) aviso(t("hdAplicadoN", item.hechas));
  if (ok && item.tipo === "campo") { aviso(t(item.mover ? "cfMovido" : "cfHecho")); abrirVista("firmar", "crearform"); }   // listo para el siguiente
}
