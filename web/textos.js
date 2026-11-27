// Todos los textos visibles de Nata PDF (español e inglés). El nombre «Nata PDF» es igual en todos los idiomas.
// Uso: t("clave") o t("clave", a, b) → sustituye {0}, {1}…
const TEXTOS = {
  es: {
    nombre: "Nata PDF",
    abrir: "Abrir PDF o imagen", abrirOpcion: "Abrir", quitarReciente: "Quitar de recientes",
    recientes: "Recientes", sinRecientes: "Aún no has abierto nada.", sinCoincidencias: "Nada coincide.",
    filtrar: "Filtrar recientes", ajustes: "Ajustes", crear: "Crear",
    unir: "Unir varios PDF", deImagenes: "PDF desde imágenes",
    proximaVersion: "Llegará en la próxima versión",
    paginas: "{0} páginas", unaPagina: "1 página", imagen: "imagen",
    paginaDe: "Página {0} de {1}", volver: "Volver", buscar: "Buscar en el documento", buscarPlaceholder: "Buscar texto…",
    resultados: "{0} de {1}", sinResultados: "Sin resultados", buscando: "Buscando… {0} %",
    anterior: "Anterior", siguiente: "Siguiente", cerrar: "Cerrar", mas: "Más opciones",
    irPagina: "Ir a la página…", irPaginaTitulo: "Ir a la página", irPaginaTexto: "Número de página (1 a {0})",
    compartir: "Compartir", guardar: "Guardar", guardarCopia: "Guardar copia como…",
    noCompartir: "No se puede compartir desde aquí.",
    organizar: "Organizar", anotar: "Anotar", firmar: "Firmar y rellenar", convertir: "Convertir",
    zoomMenos: "Alejar", zoomMas: "Acercar", miniaturas: "Páginas",
    aceptar: "Aceptar", cancelar: "Cancelar", ir: "Ir",
    cargando: "Abriendo…", errAbrir: "No se ha podido abrir el archivo.", errPdfClave: "Este PDF tiene contraseña; de momento no se puede abrir.",
    errReciente: "No se puede volver a abrir ese archivo. Ábrelo de nuevo desde el selector.",
    // ajustes
    aj_general: "General", aj_idioma: "Idioma", aj_tema: "Tema", aj_letra: "Tamaño de letra", aj_alAbrir: "Al abrir la app",
    aj_inicio: "Inicio", aj_nRecientes: "Recientes que se ven", aj_borrarRecientes: "Borrar la lista de recientes",
    aj_visor: "Visor", aj_tamAbrir: "Tamaño al abrir", aj_pantalla: "Pantalla siempre encendida",
    aj_acerca: "Acerca de", aj_version: "Versión", aj_codigo: "Código fuente y licencia GPL-3.0",
    o_sistema: "Del sistema", o_es: "Español", o_en: "English", o_claro: "Claro", o_oscuro: "Oscuro",
    o_normal: "Normal", o_grande: "Grande", o_muyGrande: "Muy grande",
    o_inicio: "Inicio", o_ultimo: "Último documento", o_ancho: "Ajustar al ancho", o_pagina: "Página entera",
    borrarTitulo: "Borrar recientes", borrarTexto: "Se quitarán todos los archivos de la lista. Los archivos no se borran.", borrar: "Borrar",
    borrada: "Lista borrada.",
    // bandeja de herramientas (se rellenarán en próximas versiones)
    trabajando: "Llegará en la próxima versión"
  },
  en: {
    nombre: "Nata PDF",
    abrir: "Open PDF or image", abrirOpcion: "Open", quitarReciente: "Remove from recents",
    recientes: "Recent", sinRecientes: "You haven't opened anything yet.", sinCoincidencias: "No matches.",
    filtrar: "Filter recent files", ajustes: "Settings", crear: "Create",
    unir: "Merge PDFs", deImagenes: "PDF from images",
    proximaVersion: "Coming in the next version",
    paginas: "{0} pages", unaPagina: "1 page", imagen: "image",
    paginaDe: "Page {0} of {1}", volver: "Back", buscar: "Search in document", buscarPlaceholder: "Search text…",
    resultados: "{0} of {1}", sinResultados: "No results", buscando: "Searching… {0}%",
    anterior: "Previous", siguiente: "Next", cerrar: "Close", mas: "More options",
    irPagina: "Go to page…", irPaginaTitulo: "Go to page", irPaginaTexto: "Page number (1 to {0})",
    compartir: "Share", guardar: "Save", guardarCopia: "Save a copy as…",
    noCompartir: "Sharing isn't available here.",
    organizar: "Organize", anotar: "Annotate", firmar: "Sign & fill", convertir: "Convert",
    zoomMenos: "Zoom out", zoomMas: "Zoom in", miniaturas: "Pages",
    aceptar: "OK", cancelar: "Cancel", ir: "Go",
    cargando: "Opening…", errAbrir: "The file couldn't be opened.", errPdfClave: "This PDF is password-protected; it can't be opened yet.",
    errReciente: "That file can't be reopened. Open it again from the picker.",
    aj_general: "General", aj_idioma: "Language", aj_tema: "Theme", aj_letra: "Text size", aj_alAbrir: "When the app opens",
    aj_inicio: "Home", aj_nRecientes: "Recent files shown", aj_borrarRecientes: "Clear the recent list",
    aj_visor: "Viewer", aj_tamAbrir: "Size on open", aj_pantalla: "Keep screen on",
    aj_acerca: "About", aj_version: "Version", aj_codigo: "Source code and GPL-3.0 licence",
    o_sistema: "System", o_es: "Español", o_en: "English", o_claro: "Light", o_oscuro: "Dark",
    o_normal: "Normal", o_grande: "Large", o_muyGrande: "Extra large",
    o_inicio: "Home", o_ultimo: "Last document", o_ancho: "Fit width", o_pagina: "Whole page",
    borrarTitulo: "Clear recents", borrarTexto: "All files will be removed from the list. The files themselves are not deleted.", borrar: "Clear",
    borrada: "List cleared.",
    trabajando: "Coming in the next version"
  }
};

let IDIOMA = "es";

/** Fija el idioma ("sistema", "es" o "en"). */
function ponerIdioma(ajuste) {
  let l = ajuste;
  if (l !== "es" && l !== "en") l = (navigator.language || "es").toLowerCase().startsWith("es") ? "es" : "en";
  IDIOMA = l;
  document.documentElement.lang = l;
}

/** Texto traducido; {0}, {1}… se sustituyen por los argumentos. */
function t(clave, ...args) {
  let s = (TEXTOS[IDIOMA] && TEXTOS[IDIOMA][clave]) ?? TEXTOS.es[clave] ?? clave;
  args.forEach((a, i) => { s = s.split("{" + i + "}").join(a); });
  return s;
}

/** Pone los textos de los elementos con data-t (texto), data-t-titulo (title y aria-label) y data-t-ph (placeholder). */
function traducirPagina(raiz = document) {
  raiz.querySelectorAll("[data-t]").forEach(e => { e.textContent = t(e.dataset.t); });
  raiz.querySelectorAll("[data-t-titulo]").forEach(e => { e.title = t(e.dataset.tTitulo); e.setAttribute("aria-label", t(e.dataset.tTitulo)); });
  raiz.querySelectorAll("[data-t-ph]").forEach(e => { e.placeholder = t(e.dataset.tPh); });
}
