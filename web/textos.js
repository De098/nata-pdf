// Todos los textos visibles de Nata PDF. Idiomas: los mismos que las demás apps (es, en, fr, ca, de, it, pt de Portugal).
// Cada idioma con sus propias expresiones, no traducido palabra por palabra. Alemán de tú. El nombre «Nata PDF» no se traduce.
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
    organizar: "Organise", anotar: "Annotate", firmar: "Sign & fill", convertir: "Convert",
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
  },
  fr: {
    nombre: "Nata PDF",
    abrir: "Ouvrir un PDF ou une image", abrirOpcion: "Ouvrir", quitarReciente: "Retirer des récents",
    recientes: "Récents", sinRecientes: "Vous n’avez encore rien ouvert.", sinCoincidencias: "Aucune correspondance.",
    filtrar: "Filtrer les récents", ajustes: "Paramètres", crear: "Créer",
    unir: "Fusionner des PDF", deImagenes: "PDF à partir d’images",
    proximaVersion: "Arrive dans la prochaine version",
    paginas: "{0} pages", unaPagina: "1 page", imagen: "image",
    paginaDe: "Page {0} sur {1}", volver: "Retour", buscar: "Rechercher dans le document", buscarPlaceholder: "Rechercher…",
    resultados: "{0} sur {1}", sinResultados: "Aucun résultat", buscando: "Recherche… {0} %",
    anterior: "Précédent", siguiente: "Suivant", cerrar: "Fermer", mas: "Plus d’options",
    irPagina: "Aller à la page…", irPaginaTitulo: "Aller à la page", irPaginaTexto: "Numéro de page (de 1 à {0})",
    compartir: "Partager", guardar: "Enregistrer", guardarCopia: "Enregistrer une copie sous…",
    noCompartir: "Impossible de partager depuis ici.",
    organizar: "Organiser", anotar: "Annoter", firmar: "Signer et remplir", convertir: "Convertir",
    zoomMenos: "Zoom arrière", zoomMas: "Zoom avant", miniaturas: "Pages",
    aceptar: "OK", cancelar: "Annuler", ir: "Y aller",
    cargando: "Ouverture…", errAbrir: "Impossible d’ouvrir le fichier.", errPdfClave: "Ce PDF est protégé par un mot de passe : il ne peut pas encore être ouvert.",
    errReciente: "Impossible de rouvrir ce fichier. Ouvrez-le à nouveau depuis le sélecteur.",
    aj_general: "Général", aj_idioma: "Langue", aj_tema: "Thème", aj_letra: "Taille du texte", aj_alAbrir: "Au lancement",
    aj_inicio: "Accueil", aj_nRecientes: "Récents affichés", aj_borrarRecientes: "Vider la liste des récents",
    aj_visor: "Lecture", aj_tamAbrir: "Taille à l’ouverture", aj_pantalla: "Garder l’écran allumé",
    aj_acerca: "À propos", aj_version: "Version", aj_codigo: "Code source et licence GPL-3.0",
    o_sistema: "Selon le système", o_claro: "Clair", o_oscuro: "Sombre",
    o_normal: "Normale", o_grande: "Grande", o_muyGrande: "Très grande",
    o_inicio: "Accueil", o_ultimo: "Dernier document", o_ancho: "Ajuster à la largeur", o_pagina: "Page entière",
    borrarTitulo: "Vider les récents", borrarTexto: "Tous les fichiers seront retirés de la liste. Les fichiers eux-mêmes ne sont pas supprimés.", borrar: "Vider",
    borrada: "Liste vidée.",
    trabajando: "Arrive dans la prochaine version"
  },
  ca: {
    nombre: "Nata PDF",
    abrir: "Obre un PDF o una imatge", abrirOpcion: "Obre", quitarReciente: "Treu dels recents",
    recientes: "Recents", sinRecientes: "Encara no has obert res.", sinCoincidencias: "No hi ha cap coincidència.",
    filtrar: "Filtra els recents", ajustes: "Configuració", crear: "Crea",
    unir: "Uneix diversos PDF", deImagenes: "PDF a partir d’imatges",
    proximaVersion: "Arribarà a la propera versió",
    paginas: "{0} pàgines", unaPagina: "1 pàgina", imagen: "imatge",
    paginaDe: "Pàgina {0} de {1}", volver: "Enrere", buscar: "Cerca al document", buscarPlaceholder: "Cerca text…",
    resultados: "{0} de {1}", sinResultados: "Cap resultat", buscando: "S’està cercant… {0} %",
    anterior: "Anterior", siguiente: "Següent", cerrar: "Tanca", mas: "Més opcions",
    irPagina: "Vés a la pàgina…", irPaginaTitulo: "Vés a la pàgina", irPaginaTexto: "Número de pàgina (de l’1 al {0})",
    compartir: "Comparteix", guardar: "Desa", guardarCopia: "Desa’n una còpia com a…",
    noCompartir: "Des d’aquí no es pot compartir.",
    organizar: "Organitza", anotar: "Anota", firmar: "Signa i emplena", convertir: "Converteix",
    zoomMenos: "Allunya", zoomMas: "Apropa", miniaturas: "Pàgines",
    aceptar: "D’acord", cancelar: "Cancel·la", ir: "Vés-hi",
    cargando: "S’està obrint…", errAbrir: "No s’ha pogut obrir el fitxer.", errPdfClave: "Aquest PDF té contrasenya; de moment no es pot obrir.",
    errReciente: "Aquest fitxer no es pot tornar a obrir. Torna’l a obrir des del selector.",
    aj_general: "General", aj_idioma: "Idioma", aj_tema: "Tema", aj_letra: "Mida de la lletra", aj_alAbrir: "En obrir l’aplicació",
    aj_inicio: "Inici", aj_nRecientes: "Recents que es mostren", aj_borrarRecientes: "Buida la llista de recents",
    aj_visor: "Visor", aj_tamAbrir: "Mida en obrir", aj_pantalla: "Pantalla sempre encesa",
    aj_acerca: "Quant a", aj_version: "Versió", aj_codigo: "Codi font i llicència GPL-3.0",
    o_sistema: "El del sistema", o_claro: "Clar", o_oscuro: "Fosc",
    o_normal: "Normal", o_grande: "Gran", o_muyGrande: "Molt gran",
    o_inicio: "Inici", o_ultimo: "L’últim document", o_ancho: "Ajusta a l’amplada", o_pagina: "Pàgina sencera",
    borrarTitulo: "Buida els recents", borrarTexto: "Es trauran tots els fitxers de la llista. Els fitxers no s’esborren.", borrar: "Buida",
    borrada: "S’ha buidat la llista.",
    trabajando: "Arribarà a la propera versió"
  },
  de: {
    nombre: "Nata PDF",
    abrir: "PDF oder Bild öffnen", abrirOpcion: "Öffnen", quitarReciente: "Aus der Liste entfernen",
    recientes: "Zuletzt geöffnet", sinRecientes: "Du hast noch nichts geöffnet.", sinCoincidencias: "Keine Treffer.",
    filtrar: "Liste durchsuchen", ajustes: "Einstellungen", crear: "Neu erstellen",
    unir: "PDFs zusammenfügen", deImagenes: "PDF aus Bildern",
    proximaVersion: "Kommt mit der nächsten Version",
    paginas: "{0} Seiten", unaPagina: "1 Seite", imagen: "Bild",
    paginaDe: "Seite {0} von {1}", volver: "Zurück", buscar: "Im Dokument suchen", buscarPlaceholder: "Text suchen…",
    resultados: "{0} von {1}", sinResultados: "Keine Treffer", buscando: "Suche läuft … {0} %",
    anterior: "Vorheriger Treffer", siguiente: "Nächster Treffer", cerrar: "Schließen", mas: "Weitere Optionen",
    irPagina: "Gehe zu Seite …", irPaginaTitulo: "Gehe zu Seite", irPaginaTexto: "Seitenzahl (1 bis {0})",
    compartir: "Teilen", guardar: "Speichern", guardarCopia: "Kopie speichern unter …",
    noCompartir: "Teilen ist hier nicht möglich.",
    organizar: "Organisieren", anotar: "Kommentieren", firmar: "Ausfüllen & signieren", convertir: "Umwandeln",
    zoomMenos: "Verkleinern", zoomMas: "Vergrößern", miniaturas: "Seiten",
    aceptar: "OK", cancelar: "Abbrechen", ir: "Los",
    cargando: "Wird geöffnet …", errAbrir: "Die Datei ließ sich nicht öffnen.", errPdfClave: "Dieses PDF ist passwortgeschützt und lässt sich noch nicht öffnen.",
    errReciente: "Diese Datei lässt sich nicht erneut öffnen. Wähle sie bitte noch einmal aus.",
    aj_general: "Allgemein", aj_idioma: "Sprache", aj_tema: "Erscheinungsbild", aj_letra: "Schriftgröße", aj_alAbrir: "Beim Start zeigen",
    aj_inicio: "Startseite", aj_nRecientes: "Angezeigte Dateien", aj_borrarRecientes: "Liste „Zuletzt geöffnet“ leeren",
    aj_visor: "Anzeige", aj_tamAbrir: "Größe beim Öffnen", aj_pantalla: "Bildschirm nicht ausschalten",
    aj_acerca: "Über die App", aj_version: "Version", aj_codigo: "Quellcode und Lizenz (GPL-3.0)",
    o_sistema: "Wie das System", o_claro: "Hell", o_oscuro: "Dunkel",
    o_normal: "Normal", o_grande: "Groß", o_muyGrande: "Sehr groß",
    o_inicio: "Startseite", o_ultimo: "Letztes Dokument", o_ancho: "An Breite anpassen", o_pagina: "Ganze Seite",
    borrarTitulo: "Liste leeren", borrarTexto: "Alle Einträge verschwinden aus der Liste. Die Dateien selbst bleiben erhalten.", borrar: "Leeren",
    borrada: "Liste geleert.",
    trabajando: "Kommt mit der nächsten Version"
  },
  it: {
    nombre: "Nata PDF",
    abrir: "Apri PDF o immagine", abrirOpcion: "Apri", quitarReciente: "Rimuovi dai recenti",
    recientes: "Recenti", sinRecientes: "Non hai ancora aperto niente.", sinCoincidencias: "Nessuna corrispondenza.",
    filtrar: "Filtra i recenti", ajustes: "Impostazioni", crear: "Crea",
    unir: "Unisci più PDF", deImagenes: "PDF da immagini",
    proximaVersion: "In arrivo con la prossima versione",
    paginas: "{0} pagine", unaPagina: "1 pagina", imagen: "immagine",
    paginaDe: "Pagina {0} di {1}", volver: "Indietro", buscar: "Cerca nel documento", buscarPlaceholder: "Cerca testo…",
    resultados: "{0} di {1}", sinResultados: "Nessun risultato", buscando: "Ricerca in corso… {0}%",
    anterior: "Precedente", siguiente: "Successivo", cerrar: "Chiudi", mas: "Altre opzioni",
    irPagina: "Vai alla pagina…", irPaginaTitulo: "Vai alla pagina", irPaginaTexto: "Numero di pagina (da 1 a {0})",
    compartir: "Condividi", guardar: "Salva", guardarCopia: "Salva una copia come…",
    noCompartir: "Da qui non si può condividere.",
    organizar: "Organizza", anotar: "Annota", firmar: "Firma e compila", convertir: "Converti",
    zoomMenos: "Riduci", zoomMas: "Ingrandisci", miniaturas: "Pagine",
    aceptar: "OK", cancelar: "Annulla", ir: "Vai",
    cargando: "Apertura in corso…", errAbrir: "Impossibile aprire il file.", errPdfClave: "Questo PDF è protetto da password: per ora non si può aprire.",
    errReciente: "Non riesco a riaprire questo file. Aprilo di nuovo dal selettore.",
    aj_general: "Generali", aj_idioma: "Lingua", aj_tema: "Tema", aj_letra: "Dimensione del testo", aj_alAbrir: "All’avvio",
    aj_inicio: "Home", aj_nRecientes: "Recenti da mostrare", aj_borrarRecientes: "Svuota l’elenco dei recenti",
    aj_visor: "Lettura", aj_tamAbrir: "Dimensione all’apertura", aj_pantalla: "Schermo sempre acceso",
    aj_acerca: "Informazioni", aj_version: "Versione", aj_codigo: "Codice sorgente e licenza GPL-3.0",
    o_sistema: "Come il sistema", o_claro: "Chiaro", o_oscuro: "Scuro",
    o_normal: "Normale", o_grande: "Grande", o_muyGrande: "Molto grande",
    o_inicio: "Home", o_ultimo: "Ultimo documento", o_ancho: "Adatta alla larghezza", o_pagina: "Pagina intera",
    borrarTitulo: "Svuota i recenti", borrarTexto: "Tutti i file verranno tolti dall’elenco. I file in sé non vengono eliminati.", borrar: "Svuota",
    borrada: "Elenco svuotato.",
    trabajando: "In arrivo con la prossima versione"
  },
  pt: {
    nombre: "Nata PDF",
    abrir: "Abrir PDF ou imagem", abrirOpcion: "Abrir", quitarReciente: "Remover dos recentes",
    recientes: "Recentes", sinRecientes: "Ainda não abriu nenhum ficheiro.", sinCoincidencias: "Sem correspondências.",
    filtrar: "Filtrar recentes", ajustes: "Definições", crear: "Criar",
    unir: "Juntar vários PDF", deImagenes: "PDF a partir de imagens",
    proximaVersion: "Chega na próxima versão",
    paginas: "{0} páginas", unaPagina: "1 página", imagen: "imagem",
    paginaDe: "Página {0} de {1}", volver: "Voltar", buscar: "Pesquisar no documento", buscarPlaceholder: "Pesquisar texto…",
    resultados: "{0} de {1}", sinResultados: "Sem resultados", buscando: "A pesquisar… {0} %",
    anterior: "Anterior", siguiente: "Seguinte", cerrar: "Fechar", mas: "Mais opções",
    irPagina: "Ir para a página…", irPaginaTitulo: "Ir para a página", irPaginaTexto: "Número da página (de 1 a {0})",
    compartir: "Partilhar", guardar: "Guardar", guardarCopia: "Guardar uma cópia como…",
    noCompartir: "Não é possível partilhar a partir daqui.",
    organizar: "Organizar", anotar: "Anotar", firmar: "Assinar e preencher", convertir: "Converter",
    zoomMenos: "Reduzir", zoomMas: "Ampliar", miniaturas: "Páginas",
    aceptar: "OK", cancelar: "Cancelar", ir: "Ir",
    cargando: "A abrir…", errAbrir: "Não foi possível abrir o ficheiro.", errPdfClave: "Este PDF tem palavra-passe; por agora não é possível abri-lo.",
    errReciente: "Não é possível voltar a abrir este ficheiro. Abra-o novamente a partir do seletor.",
    aj_general: "Geral", aj_idioma: "Idioma", aj_tema: "Tema", aj_letra: "Tamanho do texto", aj_alAbrir: "Ao abrir a app",
    aj_inicio: "Início", aj_nRecientes: "Recentes a mostrar", aj_borrarRecientes: "Limpar a lista de recentes",
    aj_visor: "Leitura", aj_tamAbrir: "Tamanho ao abrir", aj_pantalla: "Ecrã sempre ligado",
    aj_acerca: "Acerca", aj_version: "Versão", aj_codigo: "Código-fonte e licença GPL-3.0",
    o_sistema: "Igual ao sistema", o_claro: "Claro", o_oscuro: "Escuro",
    o_normal: "Normal", o_grande: "Grande", o_muyGrande: "Muito grande",
    o_inicio: "Início", o_ultimo: "Último documento", o_ancho: "Ajustar à largura", o_pagina: "Página inteira",
    borrarTitulo: "Limpar recentes", borrarTexto: "Todos os ficheiros saem da lista. Os ficheiros em si não são apagados.", borrar: "Limpar",
    borrada: "Lista limpa.",
    trabajando: "Chega na próxima versão"
  }
};

// nombres de los idiomas, cada uno en el suyo (igual en todas las traducciones)
const NOMBRES_IDIOMA = { es: "Español", en: "English", fr: "Français", ca: "Català", de: "Deutsch", it: "Italiano", pt: "Português" };
// formato de fechas y números de cada idioma (portugués de Portugal, inglés británico como las demás apps)
const LOCALES = { es: "es-ES", en: "en-GB", fr: "fr-FR", ca: "ca-ES", de: "de-DE", it: "it-IT", pt: "pt-PT" };

let IDIOMA = "es";

/**
 * Fija el idioma: "sistema" o un código de NOMBRES_IDIOMA. Con "sistema" se recorre la lista de idiomas del móvil
 * o del ordenador (como Android con res/values-*): el primero que tenga la app gana; gallego y euskera salen en
 * castellano; si no hay ninguno, inglés.
 */
function ponerIdioma(ajuste) {
  let l = TEXTOS[ajuste] ? ajuste : null;
  if (!l) {
    const lista = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || "en"];
    for (const x of lista) {
      const base = String(x).toLowerCase().split(/[-_]/)[0];
      if (base === "gl" || base === "eu") { l = "es"; break; }
      if (TEXTOS[base]) { l = base; break; }
    }
  }
  IDIOMA = l || "en";
  document.documentElement.lang = IDIOMA;
}
const LOCALE = () => LOCALES[IDIOMA] || IDIOMA;

/** Texto traducido (si faltara en este idioma: inglés; si no, castellano); {0}, {1}… se sustituyen por los argumentos. */
function t(clave, ...args) {
  let s = (TEXTOS[IDIOMA] && TEXTOS[IDIOMA][clave]) ?? TEXTOS.en[clave] ?? TEXTOS.es[clave] ?? clave;
  args.forEach((a, i) => { s = s.split("{" + i + "}").join(a); });
  return s;
}

/** Pone los textos de los elementos con data-t (texto), data-t-titulo (title y aria-label) y data-t-ph (placeholder). */
function traducirPagina(raiz = document) {
  raiz.querySelectorAll("[data-t]").forEach(e => { e.textContent = t(e.dataset.t); });
  raiz.querySelectorAll("[data-t-titulo]").forEach(e => { e.title = t(e.dataset.tTitulo); e.setAttribute("aria-label", t(e.dataset.tTitulo)); });
  raiz.querySelectorAll("[data-t-ph]").forEach(e => { e.placeholder = t(e.dataset.tPh); });
}
