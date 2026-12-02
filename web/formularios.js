// Nata PDF: crear campos de formulario (AcroForm) dentro del PDF: texto, varias líneas, casilla, lista desplegable y botón de opción.
// Se abre como subvista «crearform» de la bandeja de Firmar. El campo se coloca con el recuadro de firmar.js (tipo «campo»,
// que a diferencia de los demás NO guarda la proporción) y se escribe con pdf-lib por editarDoc() (deshacer común).
// También lista los campos que ya hay, con «Mover» y «Borrar». Se carga después de firmar.js.
"use strict";

const TIPOS_CAMPO = ["texto", "multi", "casilla", "lista", "opcion"];
// tamaño inicial en puntos [ancho, alto]
const TAM_CAMPO = { texto: [160, 20], multi: [200, 60], casilla: [14, 14], lista: [120, 20], opcion: [14, 14] };
const COLOR_BORDE_CAMPO = [0x78 / 255, 0x85 / 255, 0x8f / 255];   // gris #78858F
const COLOR_FONDO_CAMPO = [0.98, 0.98, 0.99];
let estadoCF = { tipo: "texto", grupo: "", valor: "" };   // lo último elegido, para poner el siguiente campo deprisa
let camposCF = null;                                      // campos que hay ahora en el PDF (se vuelve a leer al abrir la subvista)
let tokenCF = 0;

/** Los cuadrados (casilla y botón de opción) no cambian de proporción al estirar. */
const esCuadradoCF = sub => sub === "casilla" || sub === "opcion";

/** Lee los campos del PDF: [{nombre, tipo, opciones, pag, vista:{fx,fy,fw,fh}|null}]. */
async function leerCamposCF() {
  const L = await cargarPdfLib();
  const d = await L.PDFDocument.load(bytesDoc, { updateMetadata: false });
  const paginas = d.getPages(), refsPag = paginas.map(p => {
    const s = new Set(), an = p.node.Annots();
    if (an) for (let i = 0; i < an.size(); i++) s.add(String(an.get(i)));
    return s;
  });
  return d.getForm().getFields().map(f => {
    let tipo = "otro", opciones = [];
    if (f instanceof L.PDFTextField) tipo = f.isMultiline() ? "multi" : "texto";
    else if (f instanceof L.PDFCheckBox) tipo = "casilla";
    else if (f instanceof L.PDFDropdown) { tipo = "lista"; opciones = f.getOptions(); }
    else if (f instanceof L.PDFRadioGroup) { tipo = "opcion"; opciones = f.getOptions(); }
    else if (f instanceof L.PDFOptionList) { tipo = "lista"; opciones = f.getOptions(); }
    let pag = -1, vista = null;
    const w = f.acroField.getWidgets()[0];
    if (w) {
      const ref = String(d.context.getObjectRef(w.dict));
      pag = refsPag.findIndex(s => s.has(ref));
      if (pag >= 0) vista = rectAVistaCF(paginas[pag], w.getRectangle());
    }
    return { nombre: f.getName(), tipo, opciones, pag, vista };
  });
}

/** Rectángulo del PDF (sin girar) → fracciones de la página tal como se ve (inverso de conversorPagina). */
function rectAVistaCF(pagina, r) {
  const cb = pagina.getCropBox ? pagina.getCropBox() : pagina.getMediaBox();
  const { vw, vh, giro } = conversorPagina(pagina), cw = cb.width, ch = cb.height;
  const aVista = (X, Y) => {
    const x = X - cb.x, y = Y - cb.y;
    if (giro === 90) return [y, x];
    if (giro === 180) return [cw - x, y];
    if (giro === 270) return [ch - y, cw - x];
    return [x, ch - y];
  };
  const a = aVista(r.x, r.y), b = aVista(r.x + r.width, r.y + r.height);
  const u = Math.min(a[0], b[0]), v = Math.min(a[1], b[1]), w = Math.abs(a[0] - b[0]), h = Math.abs(a[1] - b[1]);
  const fw = Math.min(1, w / vw), fh = Math.min(1, h / vh);
  return { fx: Math.min(Math.max(0, u / vw), 1 - fw), fy: Math.min(Math.max(0, v / vh), 1 - fh), fw, fh };
}

/** Nombre automático que no choca con ninguno del PDF: Texto1, Casilla2… */
function nombreLibreCF(prefijo) {
  const usados = new Set((camposCF || []).map(f => f.nombre));
  let n = 1; while (usados.has(prefijo + n)) n++;
  return prefijo + n;
}
const limpiaNombreCF = s => String(s).replace(/[.\r\n\t]+/g, "_").trim();

// ---------------------------------------------------------------- la subvista
function formularioCrearCampos(c) {
  if (soloLectura) { c.insertAdjacentHTML("beforeend", `<p class="nota">${eh(t("prSoloLecturaAviso"))}</p>`); return; }
  c.insertAdjacentHTML("beforeend",
    hdSub("cf", "cfTitulo") + `<p class="nota">${eh(t("cfAyuda"))}</p>` +
    campoCv("cf-tipo", "cfTipo", TIPOS_CAMPO.map(k => [k, t("cfT_" + k)]), estadoCF.tipo) +
    `<div id="cf-cuerpo"></div>` +
    hdSub("cf2", "cfExistentes") + `<div id="cf-lista"><p class="nota">${eh(t("cfLeyendo"))}</p></div>`);
  const mi = ++tokenCF;
  $("cf-tipo").onchange = () => { estadoCF.tipo = $("cf-tipo").value; pintarCuerpoCF(); };
  pintarCuerpoCF();
  leerCamposCF().then(l => {
    if (mi !== tokenCF || !$("cf-lista")) return;
    camposCF = l; pintarCuerpoCF(); pintarListaCF();
  }).catch(() => { if (mi === tokenCF && $("cf-lista")) $("cf-lista").innerHTML = `<p class="nota">${eh(t("cfNinguno"))}</p>`; });
}

/** Los datos del tipo elegido y el botón «Colocar». */
function pintarCuerpoCF() {
  const cu = $("cf-cuerpo"); if (!cu) return;
  const sub = estadoCF.tipo, grupos = (camposCF || []).filter(f => f.tipo === "opcion");
  let h = "";
  if (sub === "opcion") {
    h += campoCv("cf-grupo", "cfGrupo", [["", t("cfGrupoNuevo")], ...grupos.map(g => [g.nombre, g.nombre])], grupos.some(g => g.nombre === estadoCF.grupo) ? estadoCF.grupo : "") +
      `<div id="cf-nuevo">${campoTexto("cf-nombre", "cfGrupoNombre", nombreLibreCF(t("cfPre_grupo")))}</div>` +
      campoTexto("cf-valor", "cfValor", estadoCF.valor || t("cfPre_valor") + 1);
  } else {
    h += campoTexto("cf-nombre", "cfNombre", nombreLibreCF(t("cfPre_" + sub)));
    if (sub === "lista") h += `<label class="cv-campo"><span>${eh(t("cfOpciones"))}</span><textarea id="cf-ops" class="texto" rows="4"></textarea></label>`;
  }
  h += `<div class="org-fila"><button id="cf-poner" class="primario">${eh(t("cfColocar"))}</button></div>`;
  cu.innerHTML = h;
  if (sub === "opcion") {
    const aj = () => {
      const g = $("cf-grupo").value; $("cf-nuevo").hidden = !!g;
      if (g) { const o = grupos.find(x => x.nombre === g).opciones; let n = o.length + 1; while (o.includes(t("cfPre_valor") + n)) n++; $("cf-valor").value = t("cfPre_valor") + n; }
    };
    $("cf-grupo").onchange = aj; aj();
  }
  $("cf-poner").onclick = colocarCampoCF;
}

async function colocarCampoCF() {
  if (bloqueaSoloLectura()) return;
  if (!camposCF) { try { camposCF = await leerCamposCF(); } catch (e) { camposCF = []; } }
  const sub = estadoCF.tipo, it = { tipo: "campo", sub, ancho: TAM_CAMPO[sub][0], alto: TAM_CAMPO[sub][1] };
  const existe = n => camposCF.find(f => f.nombre === n);
  if (sub === "opcion") {
    const g = $("cf-grupo").value, valor = limpiaNombreCF($("cf-valor").value);
    const nombre = g || limpiaNombreCF($("cf-nombre").value);
    if (!nombre || !valor) { aviso(t("cfNombreVacio")); return; }
    const ya = existe(nombre);
    if (ya && ya.tipo !== "opcion") { aviso(t("cfGrupoNoVale")); return; }
    if (ya && ya.opciones.includes(valor)) { aviso(t("cfValorExiste")); return; }
    if (!g && ya) { aviso(t("cfNombreExiste")); return; }
    Object.assign(it, { nombre, valor }); estadoCF.grupo = nombre; estadoCF.valor = "";
  } else {
    const nombre = limpiaNombreCF($("cf-nombre").value);
    if (!nombre) { aviso(t("cfNombreVacio")); return; }
    if (existe(nombre)) { aviso(t("cfNombreExiste")); return; }
    it.nombre = nombre;
    if (sub === "lista") {
      it.ops = $("cf-ops").value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      if (!it.ops.length) { aviso(t("cfSinOpciones")); return; }
    }
  }
  contarUso("crearform"); empezarColocar(it);
}

function pintarListaCF() {
  const cont = $("cf-lista"); if (!cont) return;
  if (!camposCF.length) { cont.innerHTML = `<p class="nota">${eh(t("cfNinguno"))}</p>`; return; }
  cont.innerHTML = `<div class="grupo fir-campos">` + camposCF.map((f, i) =>
    `<div class="cf-fila"><span class="cf-nom"><b>${eh(f.nombre)}</b><small>${eh(t("cfT_" + f.tipo))}${f.pag >= 0 ? " · " + eh(t("cfPagina", f.pag + 1)) : ""}</small></span>` +
    `<button data-bo="${i}" class="peligro">${eh(t("cfBorrar"))}</button><button data-mv="${i}"${f.vista ? "" : " disabled"}>${eh(t("cfMover"))}</button></div>`).join("") + `</div>`;
  cont.querySelectorAll("[data-bo]").forEach(b => b.onclick = () => borrarCampoCF(camposCF[+b.dataset.bo]));
  cont.querySelectorAll("[data-mv]").forEach(b => b.onclick = () => moverCampoCF(camposCF[+b.dataset.mv]));
}

async function borrarCampoCF(f) {
  if (bloqueaSoloLectura()) return;
  const ok = await editarDoc((d) => {
    const form = d.getForm(), campo = form.getFieldMaybe(f.nombre);
    if (!campo) return false;
    form.removeField(campo);   // en los botones de opción se va el grupo entero
  }, { suave: true });
  if (ok) aviso(t("cfBorrado"));
}

/** Pone el recuadro de colocación sobre el campo, en su sitio y con su tamaño. */
async function moverCampoCF(f) {
  if (bloqueaSoloLectura() || !f.vista) return;
  cancelarColocacion(); cerrarGrupo();
  Visor.irA(f.pag);
  await new Promise(r => setTimeout(r, 350));   // da tiempo a que el visor llegue a la página
  const g = Visor.geomPagina(f.pag); if (!g) return;
  const sub = f.tipo === "otro" ? "texto" : f.tipo;
  caja = null;
  crearCaja({ tipo: "campo", sub, nombre: f.nombre, mover: true, asp: 1, ancho: f.vista.fw * g.w, alto: f.vista.fh * g.h, pos: f.vista }, f.pag, 0, 0);
}

// ---------------------------------------------------------------- escribir en el PDF
/** Crea el campo (o mueve el que ya hay) en el recuadro (u, v, w, h) de la página tal como se ve. Lo llama fijarCaja() de firmar.js. */
async function fijarCampo(d, L, item, pagina, u, v, w, h) {
  const { aPdf, giro } = conversorPagina(pagina), form = d.getForm();
  if (item.mover) {   // se cambia solo el rectángulo del primer widget: el cuadro que ocupa en el PDF sin girar
    const campo = form.getFieldMaybe(item.nombre); if (!campo) return false;
    const a = aPdf(u, v), b = aPdf(u + w, v + h);
    campo.acroField.getWidgets()[0].setRectangle({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), width: Math.abs(a[0] - b[0]), height: Math.abs(a[1] - b[1]) });
    try { campo.markAsDirty(); } catch (e) { /* sin repintar el aspecto */ }
    return;
  }
  const sub = item.sub, esRadio = sub === "opcion", previo = form.getFieldMaybe(item.nombre);
  if (previo && !(esRadio && previo instanceof L.PDFRadioGroup)) { aviso(t(esRadio ? "cfGrupoNoVale" : "cfNombreExiste")); return false; }
  const font = await d.embedFont(L.StandardFonts.Helvetica), [x, y] = aPdf(u, v + h);   // esquina inferior izquierda vista
  const op = {
    x, y, width: w, height: h, rotate: L.degrees(giro), font, borderWidth: 1,   // el campo gira con la página: el texto se lee derecho
    borderColor: L.rgb(...COLOR_BORDE_CAMPO), backgroundColor: L.rgb(...COLOR_FONDO_CAMPO), textColor: L.rgb(...TINTA_PDF)
  };
  if (sub === "texto" || sub === "multi") {
    const f = form.createTextField(item.nombre);
    if (sub === "multi") f.enableMultiline();
    f.addToPage(pagina, op);
    if (sub === "multi") f.setFontSize(11);   // el tamaño de letra se pone DESPUÉS de colocarlo (hasta entonces no hay /DA)
  } else if (sub === "casilla") form.createCheckBox(item.nombre).addToPage(pagina, op);
  else if (sub === "lista") {
    const f = form.createDropdown(item.nombre); f.addOptions(item.ops); f.addToPage(pagina, op); f.setFontSize(10);
  } else (previo || form.createRadioGroup(item.nombre)).addOptionToPage(item.valor, pagina, op);
}
