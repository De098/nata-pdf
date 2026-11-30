// Nata PDF: contraseñas. Abrir PDF cifrados, guardarlos otra vez con su contraseña y la herramienta «Contraseña» (grupo Firmar y rellenar).
// En el PC (Plataforma.puedeCifrar) el PDF se descifra al abrirlo y todas las herramientas trabajan con bytes normales; la contraseña
// y los permisos se guardan SOLO en memoria (proteccion) y se vuelven a cifrar justo antes de escribir (bytesParaGuardar).
// En el móvil y el navegador no hay cifrado: un PDF con contraseña o con permisos se abre en «solo lectura» (soloLectura).
// Se carga antes de app.js; usa de él $, eh, t, ic, aviso, dialogo, de organizar.js apuntarCambio, bytesDoc, etc., y de paginas.js hdSub y abrirVista.
"use strict";

const PERMISOS_PROT = ["imprimir", "imprimir_bien", "modificar", "copiar", "anotar", "formularios", "montar"];
let proteccion = null;      // {clave, clave_dueno, permisos:{…}} del documento a la vista (null = sin protección); solo en memoria
let soloLectura = false;    // móvil/navegador: PDF protegido que solo se puede leer
let modoFormProt = false;   // la herramienta enseña el formulario aunque ya haya protección («Cambiar contraseña»)

/** true si los bytes parecen un PDF con el nombre /Encrypt (búsqueda directa, sin pasar el archivo a texto). */
function tieneEncrypt(bytes) {
  if (!bytes || bytes.length < 8 || bytes[0] !== 0x25 || bytes[1] !== 0x50 || bytes[2] !== 0x44 || bytes[3] !== 0x46) return false;   // «%PDF»
  const pat = [0x45, 0x6E, 0x63, 0x72, 0x79, 0x70, 0x74];   // «Encrypt»
  const fin = bytes.length - pat.length;
  for (let i = bytes.indexOf(0x2F); i >= 0 && i < fin; i = bytes.indexOf(0x2F, i + 1)) {
    let k = 0; while (k < pat.length && bytes[i + 1 + k] === pat[k]) k++;
    if (k === pat.length) return true;
  }
  return false;
}

/** Pide la contraseña con el diálogo de la app. Devuelve el texto, o null si se cancela. malaAntes: ya falló una. */
async function pedirClave(nombre, malaAntes) {
  const cargando = $("cargando"), estaba = !cargando.hidden;
  cargando.hidden = true;   // la capa de «Abriendo…» tapa los diálogos
  try {
    const r = await dialogo({ titulo: t("prPedirTitulo"), texto: t("prPedirTexto", nombre || ""), error: malaAntes ? t("prMala") : null,
      campo: { valor: "", tipo: "password", ojo: true },
      botones: [{ texto: t("cancelar"), valor: null }, { texto: t("prAbrir"), valor: "ok", clase: "primario" }] });
    return r.boton === "ok" ? r.valor : null;
  } finally { cargando.hidden = !estaba; }
}

/** Opciones de cifrarPdf a partir de una protección. Si no se sabe la contraseña de permisos (PDF abierto de un archivo: qpdf no dice
 *  si la que se puso era la de abrir o la de permisos) y hay algo prohibido, se pone una al azar para que los permisos se sigan
 *  respetando en otros programas; si todo está permitido, vale la misma de abrir. */
function opcionesCifrado(p) {
  const todo = PERMISOS_PROT.every(k => p.permisos[k] !== false);
  let dueno = p.clave_dueno || (todo ? p.clave : "");
  if (!dueno) {
    if (!p.duenoAzar) p.duenoAzar = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, "0")).join("");
    dueno = p.duenoAzar;
  }
  return { clave: p.clave, clave_dueno: dueno, ...p.permisos };
}
const soloPermisos = p => { const o = {}; PERMISOS_PROT.forEach(k => { o[k] = p[k] !== false; }); return o; };

/** Descifra un PDF cifrado pidiendo la contraseña las veces que haga falta (antes prueba con «» y con previa).
 *  Devuelve {bytes, proteccion}. Lanza Error("pdfClave") si se cancela, o el error de qpdf si el archivo está dañado. */
async function descifrarPidiendo(bytes, nombre, previa) {
  let permisos = null, clave = "";
  const probar = async c => { permisos = await Plataforma.permisosPdf(bytes, c); clave = c; };
  try { await probar(""); }
  catch (e) {
    if (!e || e.message !== "claveMala") throw e;
    let ok = false;
    if (previa) { try { await probar(previa.clave); ok = true; } catch (e2) { if (!e2 || e2.message !== "claveMala") throw e2; } }
    for (let intento = 0; !ok; intento++) {
      const c = await pedirClave(nombre, intento > 0);
      if (c === null) throw new Error("pdfClave");
      try { await probar(c); ok = true; } catch (e2) { if (!e2 || e2.message !== "claveMala") throw e2; }
    }
  }
  if (!permisos) return { bytes, proteccion: null };   // falso aviso: no estaba cifrado de verdad
  const limpio = await Plataforma.descifrarPdf(bytes, clave);
  return { bytes: limpio, proteccion: { clave, clave_dueno: previa && previa.clave === clave ? previa.clave_dueno : "", permisos: soloPermisos(permisos) } };
}

/** Prepara los bytes de un documento recién leído. previa: protección ya conocida (pestaña releída).
 *  Devuelve {bytes, proteccion, soloLectura}. En el móvil no toca nada: cargarEnVisor pide la contraseña si pdf.js la pide y deja en
 *  solo lectura lo que pdf.js diga que está cifrado. */
async function prepararProtegido(bytes, nombre, previa) {
  // móvil: lo decide pdf.js al abrirlo (Visor.abrir → cifrado), así un «/Encrypt» suelto dentro de un PDF normal no lo bloquea
  if (!Plataforma.puedeCifrar || !tieneEncrypt(bytes)) return { bytes, proteccion: null, soloLectura: false };
  const r = await descifrarPidiendo(bytes, nombre, previa);
  return { bytes: r.bytes, proteccion: r.proteccion, soloLectura: false };
}

/** Bytes de OTRO PDF (unir, intercalar) sin contraseña. Si se cancela lanza Error("pdfClave"). En el móvil los devuelve tal cual. */
async function bytesSinClave(bytes, nombre) {
  if (!Plataforma.puedeCifrar || !tieneEncrypt(bytes)) return bytes;
  return (await descifrarPidiendo(bytes, nombre, null)).bytes;
}

/** Bytes que se escriben al guardar, compartir o hacer copia: el documento entero vuelve a cifrarse con su contraseña y permisos.
 *  Los bytes en memoria (bytesDoc, historial) siguen sin cifrar. Las salidas nuevas (extraer, dividir…) NO pasan por aquí. */
async function bytesParaGuardar(bytes) {
  if (esPdf && bytes) bytes = await bytesCompactos(bytes);   // sin las actualizaciones incrementales de los cambios suaves (organizar.js)
  if (!proteccion || !esPdf || !bytes) return bytes;
  return await Plataforma.cifrarPdf(bytes, opcionesCifrado(proteccion));
}

/** Solo lectura (móvil): avisa y devuelve true para que quien llama no haga nada. */
function bloqueaSoloLectura() {
  if (!soloLectura) return false;
  aviso(t("prSoloLecturaAviso"));
  return true;
}

// ---------------------------------------------------------------- herramienta «Contraseña» (Firmar y rellenar, solo PC)
const campoClave = (id, clave) =>
  `<label class="cv-campo"><span>${eh(t(clave))}</span><span class="campo-clave"><input class="texto" id="${id}" type="password" autocomplete="off" spellcheck="false">` +
  `<button type="button" class="ojo" data-ojo="${id}" title="${eh(t("prVer"))}" aria-label="${eh(t("prVer"))}">${ic("ver")}</button></span></label>`;
const interruptor = (id, clave, marcado) =>
  `<div class="campo"><label class="calarma"><span>${eh(t(clave))}</span><input type="checkbox" role="switch" id="${id}"${marcado ? " checked" : ""}></label></div>`;   // como en Ajustes

/** Aplica un cambio de protección como un cambio más del documento (deshacer lo revierte; queda «sin guardar»). */
async function cambiarProteccion(nueva) {
  if (window.vaciarAnotar) await window.vaciarAnotar();
  if (!doc || !bytesDoc || ocupadoOrg) return;
  apuntarCambio();
  bytesDoc = bytesDoc.slice();   // otra copia: así «sucio» (se compara con hist.guardado) sale bien aunque los bytes sean los mismos
  proteccion = nueva; sucio = true;
  refrescarSucio(); textoCabecera();
}

function resumenPermisos(p) {
  const si = x => (x ? t("prSi") : t("prNo"));
  return `<ul class="pr-lista"><li>${eh(t("prPermImprimir"))}: ${eh(si(p.imprimir))}</li><li>${eh(t("prPermCopiar"))}: ${eh(si(p.copiar))}</li>` +
    `<li>${eh(t("prPermModificar"))}: ${eh(si(p.modificar))}</li><li>${eh(t("prPermAnotar"))}: ${eh(si(p.anotar))}</li></ul>`;
}

function formularioProteger(c) {
  const verForm = !proteccion || modoFormProt;
  modoFormProt = false;
  c.insertAdjacentHTML("beforeend", hdSub("p", "prTitulo"));
  if (!verForm) {
    c.insertAdjacentHTML("beforeend", `<p class="nota">${eh(t("prProtegidoAviso"))}</p>` + resumenPermisos(proteccion.permisos) +
      `<div class="org-fila"><button id="pr-cambiar">${eh(t("prCambiar"))}</button><button id="pr-quitar" class="peligro">${eh(t("prQuitar"))}</button></div>`);
    $("pr-cambiar").onclick = () => { modoFormProt = true; abrirGrupo("firmar"); };
    $("pr-quitar").onclick = async () => {
      const r = await dialogo({ titulo: t("prQuitarTitulo"), texto: t("prQuitarTexto"),
        botones: [{ texto: t("cancelar"), valor: null }, { texto: t("prQuitar"), valor: "ok", clase: "peligro" }] });
      if (r.boton !== "ok") return;
      await cambiarProteccion(null);
      aviso(t("prQuitada")); abrirGrupo("firmar");
    };
    return;
  }
  const p = proteccion ? proteccion.permisos : {};
  const dueno = proteccion && proteccion.clave_dueno && proteccion.clave_dueno !== proteccion.clave ? proteccion.clave_dueno : "";
  const activo = k => p[k] !== false;
  c.insertAdjacentHTML("beforeend", `<p class="nota">${eh(t("prAyuda"))}</p>` +
    campoClave("pr-c1", "prClave") + campoClave("pr-c2", "prRepetir") +
    `<p class="nota"><b>${eh(t("prPermisos"))}</b></p><div class="grupo">` +
    interruptor("pr-imprimir", "prPermImprimir", activo("imprimir")) + interruptor("pr-copiar", "prPermCopiar", activo("copiar")) +
    interruptor("pr-modificar", "prPermModificar", activo("modificar")) + interruptor("pr-anotar", "prPermAnotar", activo("anotar")) + `</div>` +
    `<details class="pr-mas"><summary>${eh(t("prMas"))}</summary><p class="nota">${eh(t("prMasAyuda"))}</p>${campoClave("pr-dueno", "prClaveDueno")}</details>` +
    `<div class="org-fila"><button id="pr-aplicar" class="primario">${eh(t("prProteger"))}</button></div>`);
  if (dueno) { $("pr-dueno").value = dueno; c.querySelector(".pr-mas").open = true; }
  c.querySelectorAll("[data-ojo]").forEach(b => b.onclick = () => { const i = $(b.dataset.ojo); i.type = i.type === "password" ? "text" : "password"; });
  $("pr-aplicar").onclick = async () => {
    const c1 = $("pr-c1").value, c2 = $("pr-c2").value, cd = $("pr-dueno").value;
    if (!c1) { aviso(t("prVacia")); return; }
    if (c1 !== c2) { aviso(t("prNoCoinciden")); return; }
    const imp = $("pr-imprimir").checked, cop = $("pr-copiar").checked, mod = $("pr-modificar").checked, ano = $("pr-anotar").checked;
    await cambiarProteccion({ clave: c1, clave_dueno: cd || c1,
      permisos: { imprimir: imp, imprimir_bien: imp, modificar: mod, copiar: cop, anotar: ano, formularios: ano, montar: mod } });
    aviso(t("prSeGuardara")); abrirGrupo("firmar");
  };
}
