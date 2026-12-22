// Nata PDF: la aplicación (pantallas Inicio, Visor y Ajustes). Todo lo que depende del sistema va en plataforma.js.
"use strict";

const VERSION = "0.13";
const URL_CODIGO = "https://github.com/De098/nata-pdf";
const URL_AUTOR = "https://github.com/De098";   // perfil con el resto de las apps (tarjeta del inicio de PC)
const $ = id => document.getElementById(id);
const eh = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------------------------------------------------------------- iconos (estilo Cartera: contorno gris, relleno blanco, azules)
const ICO = (() => {
  const G = "#78858F", C = "#81D4FA", AC = "#29B6F6";
  const svg48 = c => `<svg class="ic-svg" viewBox="0 0 48 48" aria-hidden="true">${c}</svg>`;
  const l = (x1, y, x2, c = C, w = 3) => `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
  let d = "";
  for (let k = 0; k < 8; k++) for (const [g, r] of [[-14, 15], [-8, 19.5], [8, 19.5], [14, 15]]) {
    const a = (k * 45 + g) * Math.PI / 180;
    d += (d ? " L" : "M") + (24 + r * Math.cos(a)).toFixed(1) + "," + (24 + r * Math.sin(a)).toFixed(1);
  }
  return {
    // los de Cartera
    doc: svg48(`<path d="M10,9 a4,4 0 0 1 4,-4 H28 L38,15 V39 a4,4 0 0 1 -4,4 H14 a4,4 0 0 1 -4,-4 Z" fill="#FFFFFF" stroke="${G}" stroke-width="3.4" stroke-linejoin="round"/>` +
      `<path d="M28,5 V12 a3,3 0 0 0 3,3 H38" fill="${C}" stroke="${G}" stroke-width="3" stroke-linejoin="round"/>` +
      l(16, 15, 22) + l(16, 22, 32) + `<rect x="16" y="28" width="9" height="9" rx="1.5" fill="${AC}"/>` + l(29, 30, 32, C, 2.6) + l(29, 35, 32, C, 2.6)),
    inicio: svg48(`<path d="M6,23 L24,7 L42,23" fill="none" stroke="${G}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M11,21 V39 a3,3 0 0 0 3,3 H34 a3,3 0 0 0 3,-3 V21 L24,10 Z" fill="#FFFFFF" stroke="${G}" stroke-width="3.4" stroke-linejoin="round"/><rect x="20" y="28" width="8" height="14" rx="1.5" fill="${AC}"/>`),
    editar: svg48(`<g transform="rotate(45 24 24)"><rect x="19" y="6" width="10" height="27" rx="2" fill="${AC}" stroke="${G}" stroke-width="3"/><path d="M19,33 L24,43 L29,33 Z" fill="#FFFFFF" stroke="${G}" stroke-width="3" stroke-linejoin="round"/><line x1="19" y1="12" x2="29" y2="12" stroke="${G}" stroke-width="3"/></g>`),
    completa: svg48(`<rect x="8" y="10" width="32" height="28" rx="3" fill="#FFFFFF" stroke="${C}" stroke-width="2.4"/><path d="M5,16 V8 a2,2 0 0 1 2,-2 H15 M33,6 H41 a2,2 0 0 1 2,2 V16 M43,32 V40 a2,2 0 0 1 -2,2 H33 M15,42 H7 a2,2 0 0 1 -2,-2 V32" fill="none" stroke="${G}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M15,18 H33 M15,24 H33 M15,30 H26" stroke="${AC}" stroke-width="3" stroke-linecap="round"/>`),
    presentacion: svg48(`<rect x="6" y="8" width="36" height="24" rx="3" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/><path d="M24,32 L24,38 M17,42 L24,37 L31,42" fill="none" stroke="${G}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M20,14 L30,20 L20,26 Z" fill="${AC}"/>`),
    lectura: svg48(`<path d="M5,11 Q14,6 24,12 Q34,6 43,11 V37 Q34,32 24,38 Q14,32 5,37 Z" fill="#FFFFFF" stroke="${G}" stroke-width="3.4" stroke-linejoin="round"/><path d="M24,12 V38" stroke="${G}" stroke-width="3"/>` +
      l(10, 18, 19, C, 2.6) + l(10, 25, 19, C, 2.6) + l(29, 18, 38, C, 2.6) + l(29, 25, 38, AC, 2.6)),
    colorletra: svg48(`<path d="M13,31 L24,7 L35,31 M17.6,23 H30.4" fill="none" stroke="${G}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/><rect x="8" y="35" width="32" height="7" rx="2.5" fill="${AC}"/>`),
    ver: svg48(`<path d="M5,24 Q24,6 43,24 Q24,42 5,24 Z" fill="#FFFFFF" stroke="${G}" stroke-width="3.4" stroke-linejoin="round"/><circle cx="24" cy="24" r="6.5" fill="${C}"/><circle cx="24" cy="24" r="2.8" fill="${AC}"/>`),
    borrar: svg48(`<path d="M12,14 L14.5,40 a3,3 0 0 0 3,2.7 H30.5 a3,3 0 0 0 3,-2.7 L36,14" fill="#FFFFFF" stroke="${G}" stroke-width="3.4" stroke-linejoin="round"/>` + l(8, 13, 40, G, 3.4) + `<path d="M19,13 V8 H29 V13" fill="none" stroke="${G}" stroke-width="3.2" stroke-linejoin="round"/><g stroke="${C}" stroke-width="2.8" stroke-linecap="round"><line x1="20" y1="20" x2="20.8" y2="35"/><line x1="28" y1="20" x2="27.2" y2="35"/></g>`),
    rueda: svg48(`<path d="${d} Z" fill="#FFFFFF" stroke="${G}" stroke-width="3.2" stroke-linejoin="round"/><circle cx="24" cy="24" r="6" fill="none" stroke="${C}" stroke-width="3.2"/>`),
    // nuevos con el mismo estilo
    // iconos del grupo Anotar
    resaltar: svg48(`<rect x="5" y="17" width="38" height="15" rx="3" fill="#FFE98A"/>` + l(9, 24, 39, G, 3.2) + l(9, 10, 30) + l(9, 39, 24)),
    subrayar: svg48(l(8, 14, 40, C, 3.4) + l(8, 24, 32, C, 3.4) + l(8, 38, 40, AC, 4)),
    tachar: svg48(l(8, 13, 40, C, 3.4) + l(8, 35, 36, C, 3.4) + l(6, 24, 42, AC, 4)),
    lapiz: svg48(`<path d="M7,36 C13,10 19,42 25,22 S36,14 41,19" fill="none" stroke="${AC}" stroke-width="4" stroke-linecap="round"/><path d="M7,42 H22" stroke="${G}" stroke-width="3" stroke-linecap="round"/>`),
    textoan: svg48(`<rect x="6" y="9" width="36" height="30" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/><path d="M15,17 H33 M24,17 V32" stroke="${AC}" stroke-width="4" stroke-linecap="round" fill="none"/>`),
    notaan: svg48(`<path d="M9,8 H39 V30 L29,40 H9 Z" fill="#FFE98A" stroke="${G}" stroke-width="3.2" stroke-linejoin="round"/><path d="M29,40 V30 H39" fill="${C}" stroke="${G}" stroke-width="3" stroke-linejoin="round"/>` + l(14, 17, 34, G, 3) + l(14, 24, 28, G, 3)),
    rectan: svg48(`<rect x="7" y="11" width="34" height="26" rx="3" fill="${C}" fill-opacity=".35" stroke="${G}" stroke-width="3.6"/>`),
    circuloan: svg48(`<ellipse cx="24" cy="24" rx="17" ry="14" fill="${C}" fill-opacity=".35" stroke="${G}" stroke-width="3.6"/>`),
    editartexto: svg48(l(6, 12, 42, C, 3) + l(6, 22, 26, C, 3) + l(6, 32, 18, AC, 4) + `<path d="M25,43 L26,35 L38,23 L44,29 L32,41 Z" fill="#FFFFFF" stroke="${G}" stroke-width="3" stroke-linejoin="round"/><path d="M36,25 L42,31" stroke="${G}" stroke-width="3" stroke-linecap="round"/>`),
    censurar: svg48(l(7, 11, 41, C, 3) + l(7, 18, 30, C, 3) + `<rect x="6" y="24" width="36" height="13" rx="3" fill="${G}"/>` + l(7, 43, 34, C, 3)),
    enlace: svg48(`<g fill="none" stroke-width="4.2" stroke-linecap="round"><path d="M21,27 a8,8 0 0 0 11.3,0 l6,-6 a8,8 0 0 0 -11.3,-11.3 l-3,3" stroke="${G}"/><path d="M27,21 a8,8 0 0 0 -11.3,0 l-6,6 a8,8 0 0 0 11.3,11.3 l3,-3" stroke="${AC}"/></g>`),
    medir: svg48(`<g transform="rotate(-35 24 24)"><rect x="3" y="17" width="42" height="14" rx="3" fill="#FFFFFF" stroke="${G}" stroke-width="3.2"/><g stroke="${AC}" stroke-width="2.6" stroke-linecap="round"><line x1="11" y1="18" x2="11" y2="25"/><line x1="18" y1="18" x2="18" y2="22"/><line x1="25" y1="18" x2="25" y2="25"/><line x1="32" y1="18" x2="32" y2="22"/><line x1="39" y1="18" x2="39" y2="25"/></g></g>`),
    flechaan: svg48(`<path d="M9,39 L38,10 M38,10 H24 M38,10 V24" fill="none" stroke="${G}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`),
    deshacer: svg48(`<path d="M16,14 L7,23 L16,32" fill="none" stroke="${G}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M8,23 H29 A10,10 0 0 1 29,43 H18" fill="none" stroke="${AC}" stroke-width="3.6" stroke-linecap="round"/>`),
    rehacer: svg48(`<g transform="translate(48,0) scale(-1,1)"><path d="M16,14 L7,23 L16,32" fill="none" stroke="${G}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M8,23 H29 A10,10 0 0 1 29,43 H18" fill="none" stroke="${AC}" stroke-width="3.6" stroke-linecap="round"/></g>`),
    lupa: svg48(`<g transform="translate(-1.8 -1.8)"><circle cx="21" cy="21" r="12" fill="${C}" fill-opacity=".45" stroke="${G}" stroke-width="3.4"/><line x1="30" y1="30" x2="42" y2="42" stroke="${G}" stroke-width="4.6" stroke-linecap="round"/></g>`),
    organizar: svg48(`<rect x="15" y="6" width="26" height="30" rx="4" fill="${C}" stroke="${G}" stroke-width="3.2"/><rect x="7" y="13" width="26" height="30" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/>` + l(13, 22, 27) + l(13, 29, 27) + l(13, 36, 21, AC, 3)),
    firmar: svg48(`<rect x="6" y="8" width="36" height="32" rx="5" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/>` + l(12, 15, 28) + `<path d="M12,31 C16,22 19,22 19,28 C19,33 23,27 25,27 C27,27 28,31 31,29" fill="none" stroke="${AC}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` + l(12, 36, 36, G, 2.6)),
    convertir: svg48(`<path d="M9,20 A15,15 0 0 1 36,13" fill="none" stroke="${G}" stroke-width="3.4" stroke-linecap="round"/><path d="M37,5 V14 H28" fill="none" stroke="${G}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M39,28 A15,15 0 0 1 12,35" fill="none" stroke="${AC}" stroke-width="3.4" stroke-linecap="round"/><path d="M11,43 V34 H20" fill="none" stroke="${AC}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`),
    compartir: svg48(`<circle cx="36" cy="10" r="5.5" fill="${C}" stroke="${G}" stroke-width="3"/><circle cx="12" cy="24" r="5.5" fill="#FFFFFF" stroke="${G}" stroke-width="3"/><circle cx="36" cy="38" r="5.5" fill="${AC}" stroke="${G}" stroke-width="3"/><path d="M17,21.5 L31,12.5 M17,26.5 L31,35.5" stroke="${G}" stroke-width="3" stroke-linecap="round"/>`),
    // imagen (foto con sol y montañas): recientes que son imágenes y «PDF desde imágenes»
    imagen: svg48(`<rect x="6" y="10" width="36" height="28" rx="5" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/><circle cx="16" cy="19" r="3.5" fill="${AC}"/><path d="M9,35 L19,25 L26,31 L31,26 L39,35" fill="${C}" stroke="${G}" stroke-width="2.6" stroke-linejoin="round"/>`),
    // escanear: hoja con líneas dentro de las cuatro esquinas del encuadre (distinto del de «PDF desde imágenes»)
    escanear: svg48(`<rect x="14" y="11" width="20" height="26" rx="3" fill="#FFFFFF" stroke="${G}" stroke-width="3.2"/>` + l(19, 18, 29) + l(19, 24, 29) + l(19, 30, 26, AC, 3) +
      `<path d="M5,14 V9 a4,4 0 0 1 4,-4 h5 M34,5 h5 a4,4 0 0 1 4,4 v5 M43,34 v5 a4,4 0 0 1 -4,4 h-5 M14,43 h-5 a4,4 0 0 1 -4,-4 v-5" fill="none" stroke="${AC}" stroke-width="3.4" stroke-linecap="round"/>`),
    panel: svg48(`<rect x="5" y="8" width="38" height="32" rx="5" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/><rect x="8" y="11" width="11" height="26" rx="2" fill="${C}"/>` +
      `<line x1="19" y1="9" x2="19" y2="39" stroke="${G}" stroke-width="3"/>` + l(24, 17, 37) + l(24, 24, 37) + l(24, 31, 32, AC, 3)),
    pagina: svg48(`<rect x="10" y="5" width="28" height="38" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/>` + l(16, 14, 32) + l(16, 21, 32) + l(16, 28, 26, AC, 3)),
    // vista de libro: dos hojas abiertas con el lomo en medio
    libro: svg48(`<path d="M24,11 C19,8 12,7 5,8 V39 C12,38 19,39 24,42 Z" fill="#FFFFFF" stroke="${G}" stroke-width="3.2" stroke-linejoin="round"/><path d="M24,11 C29,8 36,7 43,8 V39 C36,38 29,39 24,42 Z" fill="${C}" stroke="${G}" stroke-width="3.2" stroke-linejoin="round"/>` + l(10, 18, 19) + l(10, 25, 19) + l(29, 18, 38, AC, 3) + l(29, 25, 38, AC, 3)),
    // visor de PC: columna de iconos y barrita flotante
    indice: svg48(`<circle cx="9" cy="12" r="3" fill="${AC}"/>` + l(17, 12, 41, G, 3.4) + `<circle cx="15" cy="24" r="3" fill="${C}"/>` + l(23, 24, 41, G, 3.4) + `<circle cx="15" cy="36" r="3" fill="${C}"/>` + l(23, 36, 41, G, 3.4)),
    comentarios: svg48(`<path d="M8,8 H40 a3,3 0 0 1 3,3 V29 a3,3 0 0 1 -3,3 H25 L15,41 V32 H8 a3,3 0 0 1 -3,-3 V11 a3,3 0 0 1 3,-3 Z" fill="#FFFFFF" stroke="${G}" stroke-width="3.2" stroke-linejoin="round"/>` + l(12, 16, 36) + l(12, 23, 28, AC, 3)),
    props: svg48(`<circle cx="24" cy="24" r="18" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/><circle cx="24" cy="15.5" r="2.8" fill="${AC}"/><line x1="24" y1="22" x2="24" y2="34" stroke="${AC}" stroke-width="4" stroke-linecap="round"/>`),
    adjunto: svg48(`<path transform="rotate(40 24 24) translate(1 0)" d="M28,16 V31 a5,5 0 0 1 -10,0 V13 a7,7 0 0 1 14,0 V34 a9,9 0 0 1 -18,0 V19" fill="none" stroke="${G}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`),
    cursor: svg48(`<path d="M13,6 V37 L20,30 L25,42 L30,40 L25,28 L35,28 Z" fill="#FFFFFF" stroke="${G}" stroke-width="3.2" stroke-linejoin="round"/>`),
    mano: svg48(`<path d="M16,26 V12 a2.7,2.7 0 0 1 5.4,0 V21 M21.4,21 V9 a2.7,2.7 0 0 1 5.4,0 V21 M26.8,21 V11 a2.7,2.7 0 0 1 5.4,0 V23 M32.2,19 a2.7,2.7 0 0 1 5.4,0 V30 C37.6,38 33,43 26,43 C20,43 17,40 13,34 L9,28 a2.5,2.5 0 0 1 4,-3 L16,29" fill="#FFFFFF" stroke="${G}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`),
    mover: svg48(`<path d="M24,5 V43 M5,24 H43" fill="none" stroke="${G}" stroke-width="3.4" stroke-linecap="round"/>` +
      `<path d="M18,11 L24,5 L30,11 M18,37 L24,43 L30,37 M11,18 L5,24 L11,30 M37,18 L43,24 L37,30" fill="none" stroke="${AC}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`),
    copiar: svg48(`<rect x="16" y="15" width="24" height="28" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/><path d="M10,33 V9 a4,4 0 0 1 4,-4 H30" fill="none" stroke="${AC}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`),
    duplicar: svg48(`<rect x="6" y="6" width="24" height="24" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/><rect x="18" y="18" width="24" height="24" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/><path d="M30,24 V36 M24,30 H36" stroke="${AC}" stroke-width="3.4" stroke-linecap="round"/>`),
    pegar: svg48(`<rect x="9" y="9" width="30" height="34" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/><rect x="17" y="5" width="14" height="8" rx="2.5" fill="${C}" stroke="${G}" stroke-width="3"/><path d="M17,24 H31 M17,32 H27" stroke="${AC}" stroke-width="3.2" stroke-linecap="round"/>`),
    recortar: svg48(`<path d="M13,5 V35 H43" fill="none" stroke="${G}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path d="M5,13 H35 V43" fill="none" stroke="${AC}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`),
    // herramientas «en todas las páginas» (columna de iconos del visor de PC)
    marcaagua: svg48(`<rect x="10" y="5" width="28" height="38" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/><path d="M15,34 L33,14" stroke="${C}" stroke-width="7" stroke-linecap="round"/><path d="M15,34 L33,14" stroke="${AC}" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="4 5"/>`),
    numeros: svg48(`<rect x="10" y="5" width="28" height="38" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/>` + l(16, 14, 32) + l(16, 21, 28) + `<rect x="20" y="30" width="8" height="7" rx="2" fill="${AC}"/>`),
    ponerimg: svg48(`<rect x="10" y="5" width="28" height="38" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/>` + l(15, 12, 33) + `<rect x="15" y="18" width="18" height="15" rx="2.5" fill="#FFFFFF" stroke="${AC}" stroke-width="2.6"/><circle cx="20" cy="22.5" r="2" fill="${AC}"/><path d="M17,31 L22,26 L25,29 L28,26 L31,31" fill="none" stroke="${C}" stroke-width="2.2" stroke-linejoin="round"/>` + l(15, 38, 29)),
    reparar: svg48(`<rect x="10" y="5" width="28" height="38" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/>` + l(16, 12, 32) +
      `<g transform="rotate(-40 24 28)"><rect x="9" y="22" width="30" height="12" rx="6" fill="${C}" stroke="${AC}" stroke-width="2.6"/><rect x="19" y="22" width="10" height="12" fill="#FFFFFF" stroke="${AC}" stroke-width="2.2"/>` +
      `<circle cx="22.5" cy="26" r="1.1" fill="${AC}"/><circle cx="25.5" cy="30" r="1.1" fill="${AC}"/></g>`),
    epub: svg48(`<path d="M8,9 Q8,7 10,7 H23 Q24,7 24,9 V41 Q24,39 22,39 H10 Q8,39 8,37 Z" fill="#FFFFFF" stroke="${G}" stroke-width="3.2" stroke-linejoin="round"/><path d="M40,9 Q40,7 38,7 H25 Q24,7 24,9 V41 Q24,39 26,39 H38 Q40,39 40,37 Z" fill="#FFFFFF" stroke="${G}" stroke-width="3.2" stroke-linejoin="round"/>` + l(12, 15, 20) + l(12, 21, 20) + l(28, 15, 36, AC, 3) + l(28, 21, 36) + `<path d="M31,45 V33 L36,37 L41,33 V45 Z" fill="${AC}"/>`),
    bates: svg48(`<rect x="10" y="5" width="28" height="38" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/>` + l(16, 13, 32) + l(16, 20, 28) + `<rect x="16" y="29" width="20" height="9" rx="2" fill="#FFFFFF" stroke="${AC}" stroke-width="2.6"/>` + l(19.5, 33.5, 32.5, AC, 2.4)),
    membrete: svg48(`<rect x="10" y="5" width="28" height="38" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/><rect x="14" y="9" width="20" height="8" rx="2" fill="${C}"/><circle cx="18.5" cy="13" r="2.4" fill="${AC}"/>` + l(22.5, 13, 30.5, AC, 2.4) + l(16, 24, 32) + l(16, 30, 32) + l(16, 36, 26)),
    encabezado: svg48(`<rect x="10" y="5" width="28" height="38" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/>` + l(15, 12, 33, AC, 3.4) + l(16, 24, 32) + l(16, 29, 28) + l(15, 37, 33, AC, 3.4)),
    sello: svg48(`<rect x="6" y="12" width="36" height="24" rx="7" fill="#FFFFFF" stroke="${AC}" stroke-width="3.6"/><rect x="11" y="17" width="26" height="14" rx="4" fill="none" stroke="${C}" stroke-width="2.4"/>` + l(16, 24, 32, G, 3.2)),
    candado: svg48(`<path d="M15,21 V15 A9,9 0 0 1 33,15 V21" fill="none" stroke="${G}" stroke-width="4" stroke-linecap="round"/><rect x="9" y="21" width="30" height="21" rx="5" fill="#FFFFFF" stroke="${AC}" stroke-width="3.6"/><circle cx="24" cy="30.5" r="3" fill="${C}"/><path d="M24,33 V37" stroke="${C}" stroke-width="3" stroke-linecap="round"/>`),
    // firma digital con certificado: hoja con un sello redondo y sus dos cintas
    certificado: svg48(`<rect x="7" y="5" width="28" height="36" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/>` + l(13, 13, 29) + l(13, 20, 25) +
      `<path d="M30,34 L27,45 L32,42 L36,46 L37,35" fill="${C}" stroke="${G}" stroke-width="2.4" stroke-linejoin="round"/><circle cx="33" cy="31" r="8" fill="${AC}" stroke="${G}" stroke-width="3"/><path d="M29.5,31 L32,33.5 L36.5,28.5" fill="none" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`),
    // limpiar: hoja con una escoba que barre
    limpiar: svg48(`<rect x="6" y="5" width="26" height="34" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/>` + l(12, 13, 26) + l(12, 20, 22) +
      `<path d="M42,8 L30,30" stroke="${G}" stroke-width="3.4" stroke-linecap="round"/><path d="M24,28 L34,33 L30,43 C25,43 20,40 18,37 Z" fill="${C}" stroke="${G}" stroke-width="2.8" stroke-linejoin="round"/><path d="M23,38 L27,33 M27,41 L30,35" stroke="${AC}" stroke-width="2.2" stroke-linecap="round"/>`),
    // PDF/A: hoja con una «A» grande
    pdfa: svg48(`<rect x="10" y="5" width="28" height="38" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/>` + l(16, 12, 32) +
      `<path d="M17,36 L24,18 L31,36 M19.5,30 H28.5" fill="none" stroke="${AC}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>`),
    // tablas a hoja de cálculo: cuadrícula con la fila de arriba marcada
    tabla: svg48(`<rect x="6" y="8" width="36" height="32" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/><rect x="7.7" y="9.7" width="32.6" height="7.3" fill="${C}"/>` +
      `<path d="M7,17 H41 M7,25 H41 M7,33 H41 M19,9 V39 M30,9 V39" stroke="${G}" stroke-width="2.4"/>`),
    // OCR (reconocer texto): hoja con renglones y una «T» en el color de acento
    ocr: svg48(`<rect x="10" y="5" width="28" height="38" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/>` + l(16, 12, 32) + l(16, 19, 28) +
      `<path d="M17,28 H31 M24,28 V38" fill="none" stroke="${AC}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>`),
    // póster: una hoja grande partida en cuatro
    poster: svg48(`<rect x="5" y="5" width="38" height="38" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/><path d="M24,6 V42 M6,24 H42" stroke="${AC}" stroke-width="2.6" stroke-dasharray="3.5 3"/>` +
      `<path d="M12,34 L19,26 L25,31 L30,25 L37,34" fill="${C}" stroke="${G}" stroke-width="2.4" stroke-linejoin="round"/><circle cx="16" cy="15" r="3.2" fill="${AC}"/>`),
    // recetas: tres pasos seguidos con flechas
    recetas: svg48(`<rect x="5" y="6" width="12" height="12" rx="3" fill="#FFFFFF" stroke="${G}" stroke-width="3"/><rect x="31" y="6" width="12" height="12" rx="3" fill="${C}" stroke="${G}" stroke-width="3"/>` +
      `<rect x="18" y="30" width="12" height="12" rx="3" fill="${AC}" stroke="${G}" stroke-width="3"/><path d="M19,12 H28 M25,9 L28,12 L25,15 M37,20 L28,30 M28,25 V30 H33" fill="none" stroke="${G}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`),
    // quitar marcas: la hoja con la marca de agua, tachada
    quitarmarca: svg48(`<rect x="7" y="5" width="28" height="38" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/><path d="M12,34 L30,14" stroke="${C}" stroke-width="7" stroke-linecap="round"/><circle cx="34" cy="34" r="10" fill="${AC}"/><path d="M30,30 L38,38 M38,30 L30,38" stroke="#FFFFFF" stroke-width="3.2" stroke-linecap="round"/>`),
    // mejorar las letras de las imágenes: una «A» dentro de una foto, con un destello
    mejorarimg: svg48(`<rect x="5" y="9" width="32" height="32" rx="4" fill="#FFFFFF" stroke="${G}" stroke-width="3.4"/><path d="M13,34 L21,16 L29,34 M16,28 H26" fill="none" stroke="${AC}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M38,2 L40.4,8.6 L47,11 L40.4,13.4 L38,20 L35.6,13.4 L29,11 L35.6,8.6 Z" fill="${C}" stroke="${G}" stroke-width="1.6" stroke-linejoin="round"/>`),
    quitaranot: svg48(`<g transform="rotate(-45 24 24)"><rect x="9" y="15" width="30" height="18" rx="4" fill="${C}" stroke="${G}" stroke-width="3.2"/><path d="M22,15 V33" stroke="${G}" stroke-width="3"/></g>` + l(8, 42, 40, AC, 3.4))
  };
})();
const ic = (nombre, clase = "") => `<span class="ico ${clase}">${ICO[nombre]}</span>`;

// ---------------------------------------------------------------- ajustes (localStorage)
const AJ_DEF = { idioma: "sistema", tema: "claro", letra: "normal", alAbrir: "inicio", nRecientes: "10", tamAbrir: "ancho", pantalla: false, barra: "recordar", barraOri: "horizontal", pestanas: true, hojaOscura: false, libro: false, libroPortada: true, libroRtl: false, equipoLento: null, recordarCert: false, soloTeclado: false, buscarDentro: false, f11: "todo", lecturaLetra: "20", vozVelocidad: "1" };
let AJ = { ...AJ_DEF };
function cargarAjustes() { try { AJ = { ...AJ_DEF, ...JSON.parse(localStorage.getItem("nata.ajustes") || "{}") }; } catch (e) { AJ = { ...AJ_DEF }; } }
function guardarAjustes() { try { localStorage.setItem("nata.ajustes", JSON.stringify(AJ)); } catch (e) { /* sin almacenamiento */ } }
// «Equipo lento»: null = automático (4 hilos o menos, p. ej. un i3 de 2 núcleos); al tocar el interruptor queda fijo (true/false)
const LENTO_AUTO = (navigator.hardwareConcurrency || 8) <= 4;
const equipoLento = () => (AJ.equipoLento == null ? LENTO_AUTO : !!AJ.equipoLento);
let tamAplicado = null;   // «Tamaño al abrir» con el que está el visor
const FACTOR_LETRA = { pequena: 0.9, normal: 1, grande: 1.15, muyGrande: 1.3 };   // los mismos cuatro tamaños que Recordatorios

function aplicarAjustes() {
  ponerIdioma(AJ.idioma);
  const osc = AJ.tema === "oscuro" || (AJ.tema === "sistema" && matchMedia("(prefers-color-scheme: dark)").matches);
  if (osc) document.documentElement.dataset.tema = "oscuro"; else delete document.documentElement.dataset.tema;
  const zLetra = (FACTOR_LETRA[AJ.letra] || 1) * Math.max(1, Plataforma.escalaLetra());
  if (AJ.hojaOscura) document.documentElement.dataset.hoja = "oscura"; else delete document.documentElement.dataset.hoja;   // solo la vista de la hoja (estilo.css)
  document.documentElement.style.zoom = zLetra;
  $("area").style.zoom = 1 / zLetra;   // el documento se ve a su tamaño: lo agranda el zoom propio del visor
  traducirPagina();
  $("babrir").innerHTML = ic("doc") + `<span>${eh(t("abrir"))}</span>`;
  $("blupa").innerHTML = ic("lupa"); $("brueda").innerHTML = ic("rueda"); $("vlupa").innerHTML = ic("lupa");
  $("bunir").innerHTML = ic("organizar") + `<span>${eh(t("unir"))}</span>`;
  $("bimagenes").innerHTML = ic("imagen") + `<span>${eh(t("deImagenes"))}</span>`;
  $("bescanear").innerHTML = ic("escanear") + `<span>${eh(t("escanear"))}</span>`;
  pintarGrupos();
  VisorPc.pintar();
  pintarRecientes();
  pintarInicioPc();
  pintarPestanas();
  if (!$("ajustes").hidden) pintarAjustes();
  // «Tamaño al abrir» solo se reaplica si ha cambiado (si no, cambiar el idioma o el tema perdería el zoom)
  if (Visor.abierto()) { if (AJ.tamAbrir !== tamAplicado) Visor.ajustar(AJ.tamAbrir); textoCabecera(); }
  tamAplicado = AJ.tamAbrir;
  Visor.ponerLibro({ on: !!AJ.libro, portada: !!AJ.libroPortada, rtl: !!AJ.libroRtl });   // solo se vuelve a montar si cambia
  Visor.ponerLigero(equipoLento());   // solo repinta si cambia
  if (!$("visor").hidden) Plataforma.pantallaEncendida(!!AJ.pantalla);
  // «Manejar solo con el teclado» (teclado.js): marco de foco bien visible y todas las teclas; sin él, como en la 0.7
  document.documentElement.classList.toggle("solo-teclado", !!AJ.soloTeclado);
  if (typeof Teclado !== "undefined") Teclado.alAjustes();
}

// ---------------------------------------------------------------- avisos y diálogos propios (nunca alert/confirm)
let tAviso = null;
function aviso(texto) {
  const a = $("aviso"); a.textContent = texto; a.hidden = false;
  // 10-dic: un aviso de varias líneas tapaba la barra flotante de la herramienta (Medir, Editar texto…): si se montan, sube encima
  a.style.bottom = "";
  const b = $("an-barra");
  if (b && !b.hidden && b.offsetParent) {
    const z = parseFloat(document.documentElement.style.zoom) || 1, ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    if (ra.top < rb.bottom && ra.bottom > rb.top && ra.left < rb.right && ra.right > rb.left) a.style.bottom = (innerHeight - rb.top) / z + 8 + "px";
  }
  clearTimeout(tAviso); tAviso = setTimeout(() => { a.hidden = true; }, 3500);
}

let cierraDialogo = null;
/** Diálogo en caja en medio de la pantalla. o: {titulo, texto, campo:{valor, tipo}, botones:[{texto, valor, clase}]}. Devuelve {boton, valor} (boton=null si se cierra). */
function dialogo(o) {
  return new Promise(res => {
    const caja = $("caja-dialogo");
    // «mensaje»: la forma común de todas las preguntas y avisos (estilo.css). conf-borrar: con papelera y Borrar en rojo. lista: el texto a la izquierda
    caja.className = "caja mensaje" + (o.borrar ? " conf-borrar" : "") + (o.lista ? " con-lista" : "");
    caja.innerHTML = (o.borrar ? ic("borrar", "cb-ico") : "") + `<h2>${eh(o.titulo)}</h2>` +
      (o.imagen ? `<span class="cb-mini"><img alt="" src="${eh(o.imagen)}"></span>` : "") +
      (o.fuerte ? `<p class="cb-que">${eh(o.fuerte)}</p>` : "") + (o.texto ? `<p class="nota">${eh(o.texto)}</p>` : "") +
      (o.error ? `<p class="nota error">${eh(o.error)}</p>` : "") +
      (o.campo ? (o.campo.ojo   // ojo: botón para ver la contraseña
        ? `<span class="campo-clave"><input class="texto" id="dcampo" type="${o.campo.tipo || "text"}" value="${eh(o.campo.valor || "")}"><button type="button" class="ojo" id="dojo" title="${eh(t("prVer"))}" aria-label="${eh(t("prVer"))}">${ic("ver")}</button></span>`
        : `<input class="texto" id="dcampo" type="${o.campo.tipo || "text"}" value="${eh(o.campo.valor || "")}">`) : "") +
      `<div class="botones">${o.botones.map((b, i) => `<button data-i="${i}" class="${b.clase || ""}">${eh(b.texto)}</button>`).join("")}</div>`;
    const cerrar = (boton) => {
      const v = o.campo ? $("dcampo").value : null;
      $("dialogo").hidden = true; cierraDialogo = null; res({ boton, valor: v });
    };
    caja.querySelectorAll("button").forEach(b => { b.onclick = () => cerrar(o.botones[+b.dataset.i].valor); });
    // el clic de levantar el dedo que lo ha abierto (Texto en el móvil) cae en el fondo: ese no lo cierra
    const abierto = performance.now();
    $("dialogo").onclick = e => { if (e.target === $("dialogo") && performance.now() - abierto > 400) cerrar(null); };
    cierraDialogo = () => cerrar(null);
    $("dialogo").hidden = false;
    const c = $("dcampo");
    if ($("dojo")) $("dojo").onclick = () => { c.type = c.type === "password" ? "text" : "password"; c.focus(); };
    if (c) { c.focus(); c.select(); c.onkeydown = e => { if (e.key === "Enter") cerrar("ok"); }; }
    else { const bs = caja.querySelectorAll(".botones button"); (o.borrar ? bs[0] : caja.querySelector(".botones .primario") || bs[bs.length - 1])?.focus({ preventScroll: true }); }
  });
}
/** Antes de borrar algo guardado en la app (firmas, imágenes, membretes, recetas): «¿Seguro que quieres borrarlo?» como en
 *  Recordatorios, con Cancelar | Borrar (en rojo). que = qué se borra; imagen = miniatura para ver cuál es (opcional).
 *  Devuelve true solo si se pulsa Borrar; tocar fuera, atrás o Esc = no. Cancelar sale marcado (Intro no borra sin querer). */
async function confirmarBorrar(que, imagen) {
  const r = await dialogo({ borrar: true, titulo: t("cbTitulo"), fuerte: que, imagen, texto: t("cbNoDeshacer"),
    botones: [{ texto: t("cancelar"), valor: null }, { texto: t("cbBorrar"), valor: "ok", clase: "cb-si" }] });
  return r.boton === "ok";
}
// teclado en los diálogos: flechas para pasar de un botón a otro (el marcado sale en azul clarito) e Intro para pulsarlo
document.addEventListener("keydown", e => {
  if ($("dialogo").hidden || e.ctrlKey || e.altKey || e.metaKey) return;
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter"].includes(e.key)) return;
  if (/INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || "")) return;   // dentro de un campo las flechas mueven el cursor
  const bs = Array.from($("caja-dialogo").querySelectorAll(".botones button:not(:disabled)"));
  if (!bs.length) return;
  const i = bs.indexOf(document.activeElement);
  if (e.key === "Enter") { if (i >= 0) { e.preventDefault(); e.stopPropagation(); bs[i].click(); } return; }
  const paso = (e.key === "ArrowRight" || e.key === "ArrowDown") ? 1 : -1;
  const b = i < 0 ? bs[paso > 0 ? 0 : bs.length - 1] : bs[(i + paso + bs.length) % bs.length];
  e.preventDefault(); e.stopPropagation(); b.focus({ preventScroll: true });
}, true);

// ---------------------------------------------------------------- menú desplegable
let cierraMenu = null, menuBoton = null;   // menuBoton: el botón que abrió el menú que está a la vista
let enCompleta = false, tCompletaX = 0;   // pantalla completa del visor (más abajo)
let ventanaCompleta = false;               // F11 en modo «ventana» (Ajustes): ventana a pantalla completa con las barras de la app
/** Menú junto a un botón. items: [{texto, icono, accion, desactivado, clase}] o "sep".
 *  enPunto: el menú sale con la esquina de arriba a la izquierda en el «botón» (clic derecho: un rectángulo de 0×0 en el ratón). */
function menu(boton, items, enPunto) {
  const mismo = !!cierraMenu && menuBoton === boton;   // volver a pulsar el botón del menú abierto lo cierra (no lo abre otra vez)
  cerrarMenu();
  if (mismo) return;
  menuBoton = boton;
  const m = $("menu");
  m.innerHTML = "";
  items.forEach(it => {
    if (it === "sep") { const s = document.createElement("div"); s.className = "sep"; m.appendChild(s); return; }
    const b = document.createElement("button");
    b.className = it.clase || ""; b.disabled = !!it.desactivado;
    b.innerHTML = (it.icono ? ic(it.icono) : "") + `<span>${eh(it.texto)}</span>`;
    b.onclick = () => { cerrarMenu(); it.accion && it.accion(); };
    m.appendChild(b);
  });
  m.hidden = false;
  const r = boton.getBoundingClientRect(), z = parseFloat(document.documentElement.style.zoom) || 1;
  // con el zoom del documento las coordenadas del menú (position: fixed) van en unidades zoomeadas
  const w = m.offsetWidth, h = m.offsetHeight, W = innerWidth / z, H = innerHeight / z;
  let x = enPunto ? r.left / z : r.right / z - w, y = enPunto ? r.top / z : r.bottom / z + 4;
  if (y + h > H - 8) y = Math.max(8, r.top / z - h - (enPunto ? 0 : 4));
  m.style.left = Math.max(8, Math.min(x, W - w - 8)) + "px"; m.style.top = y + "px";
  if (boton.classList) boton.classList.add("menu-abierto");
  // al cerrarse con el foco dentro (teclado: Intro, Escape) el foco vuelve al botón o desplegable que lo abrió; antes se
  // quitaba y se perdía el sitio. Con el ratón se suelta como siempre
  cierraMenu = () => {
    const conFoco = m.contains(document.activeElement);
    m.hidden = true; cierraMenu = null; menuBoton = null;
    if (!boton.classList) return;
    boton.classList.remove("menu-abierto");
    if (conFoco && boton.isConnected && boton.focus) boton.focus({ preventScroll: true }); else if (boton.blur) boton.blur();
  };
  setTimeout(() => document.addEventListener("pointerdown", fueraMenu, true), 0);
}
// pulsar fuera lo cierra; pulsar su propio botón lo deja para que el clic del botón lo cierre (si no, se cerraba y se volvía a abrir)
function fueraMenu(e) { if (!$("menu").contains(e.target) && !(menuBoton && menuBoton.contains && menuBoton.contains(e.target))) cerrarMenu(); }
function cerrarMenu() { document.removeEventListener("pointerdown", fueraMenu, true); if (cierraMenu) cierraMenu(); }

// ---------------------------------------------------------------- desplegables con el aspecto de la app
// Los <select> abrían la lista del sistema (azul chillón, esquinas rectas, otra letra). Aquí se corta esa
// lista y se saca la de menu(); al elegir se cambia el select y se lanzan «input» y «change» como antes,
// así que cada herramienta sigue igual sin tocarla. Vale para todos, también los que se crean más tarde.
function abrirSelect(s, conTeclado) {
  const items = Array.from(s.options).filter(o => !o.hidden).map(o => ({
    texto: o.textContent, desactivado: o.disabled, clase: o.selected ? "este" : "",
    accion: () => {
      if (s.selectedIndex === o.index) return;
      s.selectedIndex = o.index;
      s.dispatchEvent(new Event("input", { bubbles: true }));
      s.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }));
  menu(s, items);
  if (menuBoton !== s) return;   // era el mismo desplegable abierto: se ha cerrado
  const este = $("menu").querySelector("button.este");
  if (este) { este.scrollIntoView({ block: "nearest" }); if (conTeclado) este.focus(); }
  else if (conTeclado) { const b = $("menu").querySelector("button:not(:disabled)"); if (b) b.focus(); }
}
document.addEventListener("mousedown", e => {
  const s = e.target.closest && e.target.closest("select");
  if (!s || e.button !== 0 || s.disabled || s.multiple || s.size > 1) return;
  e.preventDefault();   // sin esto sale también la lista del sistema
  abrirSelect(s, false);
}, true);
document.addEventListener("keydown", e => {
  const s = e.target;
  if (s.tagName === "SELECT" && !s.multiple && (e.key === "Enter" || e.key === " " || e.key === "F4" || (e.altKey && e.key === "ArrowDown"))) {
    e.preventDefault(); e.stopPropagation(); abrirSelect(s, true); return;
  }
  // flechas dentro del menú abierto: pasar de una opción a otra (Inicio/Fin: la primera y la última); Intro elige, Escape cierra
  const m = $("menu");
  if (!m.hidden && m.contains(document.activeElement) && e.key === "Enter" && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault(); e.stopPropagation(); document.activeElement.click(); return;   // Intro elige la opción marcada
  }
  if (!m.hidden && m.contains(document.activeElement) && ["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
    const bs = Array.from(m.querySelectorAll("button:not(:disabled)"));
    const i = bs.indexOf(document.activeElement);
    const b = e.key === "Home" ? bs[0] : e.key === "End" ? bs[bs.length - 1] : bs[(i + (e.key === "ArrowDown" ? 1 : -1) + bs.length) % bs.length];
    if (b) { e.preventDefault(); e.stopPropagation(); b.focus(); b.scrollIntoView({ block: "nearest" }); }
  }
}, true);

// ---------------------------------------------------------------- teclado en las ventanas (Ajustes, Propiedades, Acerca de)
// 3-dic (D): flechas arriba y abajo de fila en fila; izquierda y derecha entre los botones de una misma fila (Tema, Tamaño
// de letra); Intro pulsa, abre el desplegable o cambia el interruptor; Escape vuelve atrás. En un desplegable cerrado las
// flechas ya no cambian el valor a escondidas: se abre con Intro y dentro se elige con flechas e Intro.
// .con-teclado (en <html>): se está usando el teclado → lo marcado se pinta (estilo.css); el ratón lo quita
document.addEventListener("keydown", e => {
  if (/^(Tab|ISO_Left_Tab|Arrow|Page|Home$|End$|Enter$|Escape$|F6$| $)/.test(e.key)) document.documentElement.classList.add("con-teclado");
}, true);
document.addEventListener("pointerdown", () => document.documentElement.classList.remove("con-teclado"), true);
function ventanaConFlechas() {
  if (!$("menu").hidden || !$("dialogo").hidden || !$("paleta").hidden || $("tec-ayuda")) return null;
  return ["acercadlg", "propsdlg", "ajustes"].map($).find(v => !v.hidden) || null;
}
document.addEventListener("keydown", e => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
  const v = ventanaConFlechas(); if (!v) return;
  const k = e.key, act = document.activeElement, dentro = v.contains(act);
  if (dentro && k === "Enter" && act.matches("input[type=checkbox]")) { e.preventDefault(); act.click(); return; }
  if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(k)) return;
  if (dentro && act.tagName === "TEXTAREA") return;
  const texto = dentro && act.tagName === "INPUT" && !/^(checkbox|radio|button|range)$/.test(act.type);
  if (texto && k !== "ArrowUp" && k !== "ArrowDown") return;   // en un cuadro de texto los lados mueven el cursor
  const els = Array.from(v.querySelectorAll("button, select, input:not([type=hidden]), textarea, a[href]"))
    .filter(el => !el.disabled && el.getClientRects().length && getComputedStyle(el).visibility !== "hidden");
  if (!els.length) return;
  // filas: los botones de un .aseg van juntos; lo demás, cada uno en la suya
  const filas = [];
  els.forEach(el => { const g = el.closest(".aseg") || el; if (!filas.includes(g)) filas.push(g); });
  const enFila = g => g.classList && g.classList.contains("aseg") ? els.filter(el => g.contains(el)) : [g];
  const destinoFila = g => { const l = enFila(g); return l.find(el => el.classList.contains("este")) || l[0]; };
  let d = null;
  if (!dentro) d = destinoFila(k === "ArrowUp" || k === "End" ? filas[filas.length - 1] : filas[0]);
  else if (k === "ArrowLeft" || k === "ArrowRight") {
    const g = act.closest(".aseg");
    if (g) { const l = enFila(g), i = l.indexOf(act); d = l[Math.max(0, Math.min(l.length - 1, i + (k === "ArrowRight" ? 1 : -1)))]; }
  } else {
    const i = filas.indexOf(act.closest(".aseg") || act);
    const j = k === "Home" ? 0 : k === "End" ? filas.length - 1 : Math.max(0, Math.min(filas.length - 1, i + (k === "ArrowDown" ? 1 : -1)));
    d = destinoFila(filas[j]);
    if (j === 0 && k === "ArrowUp") { const c = d.closest(".cuerpo, #acuerpo"); if (c) c.scrollTop = 0; }   // arriba del todo: también los títulos
  }
  e.preventDefault(); e.stopImmediatePropagation();   // también en un desplegable: las flechas no cambian su valor
  if (d && d !== act) { d.focus({ preventScroll: true }); (d.closest(".campo, .aseg") || d).scrollIntoView({ block: "nearest" }); }
}, true);   // 3-dic (D): sube la FILA entera (el marco azul la rodea toda), no solo el interruptor o el desplegable

// ---------------------------------------------------------------- pantallas y botón atrás
// Ajustes es una ventana encima de la pantalla que hubiera (Inicio o Visor): mientras está abierta cuenta como la activa.
const pantallaBase = () => ["inicio", "visor", "crear", "escanear"].find(p => !$(p).hidden);
const pantallaActiva = () => ($("ajustes").hidden ? pantallaBase() : "ajustes");
function mostrar(nombre) {
  if (nombre !== "visor") pantallaCompletaVisor(false);
  if (!yendoAdelante) pilaAdelante.length = 0;   // ir a otro sitio a mano borra el «adelante», como en un navegador
  $("ajustes").hidden = true;   // ir a otra pantalla cierra la ventana de Ajustes si estaba abierta
  VisorPc.cerrarProps();        // y la de Propiedades
  ["inicio", "visor", "crear", "escanear"].forEach(p => { $(p).hidden = p !== nombre; });
  Plataforma.pantallaEncendida(nombre === "visor" && !!AJ.pantalla);
  pintarPestanas();   // la barra de pestañas solo se ve en Inicio y Visor (y solo en el PC)
  if (nombre === "visor") setTimeout(() => Visor.relayout(), 0);
  if (nombre === "inicio") revisarRecientes();
}

/** PC: a la pestaña Inicio sin cerrar el documento; «adelante» (ratón, Alt+→) vuelve a él. Lo usan la flecha de atrás y el botón Inicio de las pestañas. */
function irAInicioPestana() {
  const id = pestActiva;
  return activarPestana(null).then(() => { if (id && pantallaActiva() === "inicio") pilaAdelante.push({ tipo: "pestana", id }); });
}

/** Lo llama el botón atrás de Android (y Escape). true = se ha usado; false = no queda nada y la app puede cerrarse. */
let atrasSalir = 0;   // Android: hora del primer «atrás» en el inicio (hace falta otro seguido para salir)
window.atras = function () {
  if (!$("cargando").hidden) return true;   // abriendo un documento: atrás no hace nada hasta que termine (si no, se mezclaría con la apertura)
  if (esperaComun && !cierraDialogo) return true;   // organizar.js: medio segundo en que la espera ya ha empezado y el recuadro aún no se ve
  if (Presentacion.abierta()) { Presentacion.cerrar(); return true; }
  if (Lectura.abierta()) { Lectura.cerrar(); return true; }
  if (cierraMenu) { cerrarMenu(); return true; }
  if (cierraDialogo) { cierraDialogo(); return true; }
  if (cierraPaleta) { cierraPaleta(); return true; }
  if (VisorPc.propsAbierta()) { VisorPc.cerrarProps(); return true; }
  if (Notas.abierta()) { Notas.cerrar(); return true; }   // la notita se guarda como al tocar fuera
  if (window.compararAbierto && compararAbierto()) { cerrarComparar(); return true; }   // comparar.js
  if (enCompleta && $("ajustes").hidden) { pantallaCompletaVisor(false); return true; }
  if (!$("acercadlg").hidden) { cerrarAcerca(); return true; }   // atrás cierra solo «Acerca de», Ajustes se queda
  const p = pantallaActiva();
  if (p === "ajustes") { cerrarAjustes(); pilaAdelante.push({ tipo: "ajustes" }); return true; }
  if (p === "escanear") return escanearAtras();   // escanear.js
  if (p === "crear") { const m = cr && cr.modo; cerrarCrear(); if (m) pilaAdelante.push({ tipo: "crear", modo: m }); return true; }
  if (p === "visor") {
    if (colocando || caja) { cancelarColocacion(); return true; }   // firmar.js: firma, texto, sello o imagen a medio poner
    if (!$("bandeja").hidden) { cerrarGrupo(); return true; }
    if (window.medirAtras && medirAtras()) return true;   // medir.js: área a medias o calibrando
    if (window.herrAnotarActual && herrAnotarActual()) { elegirHerrAnotar(herrAnotarActual()); return true; }   // suelta la herramienta de Anotar (en el móvil, la que se usa con la bandeja cerrada)
    if (VisorPc.soltarModo()) return true;
    if (!$("pcol").hidden) { VisorPc.cerrarPanel(); return true; }
    if (!$("vbuscar").hidden) { cerrarBusqueda(); return true; }
    const d = doc;
    if (hayPestanas()) {   // PC: se va a la pestaña Inicio sin cerrar el documento
      irAInicioPestana();
      return true;
    }
    volverAlInicio().then(() => { if (d && pantallaActiva() === "inicio") pilaAdelante.push({ tipo: "doc", ref: d.ref, nombre: d.nombre }); });
    return true;
  }
  if (!$("filtro").hidden) { cerrarFiltro(); return true; }
  // Android: en el inicio, el primer «atrás» solo avisa; la app se cierra con otro antes de 2,5 s (así no se sale sin querer)
  if (Plataforma.nombre === "android" && Date.now() - atrasSalir > 2500) { atrasSalir = Date.now(); aviso(t("salirOtraVez")); return true; }
  return false;
};
document.addEventListener("keydown", e => { if (e.key === "Escape") window.atras(); });

// ---------------------------------------------------------------- atrás y adelante (ratón, teclado y touchpad)
// «Adelante» deshace el último «atrás» que cambió de pantalla: vuelve a abrir el documento (en su posición),
// Ajustes o Crear. Se borra en cuanto se va a otro sitio a mano.
const pilaAdelante = [];
let yendoAdelante = false;
async function adelante() {
  if (cierraMenu || cierraDialogo || cierraPaleta) return;
  const a = pilaAdelante.pop(); if (!a) return;
  yendoAdelante = true;
  try {
    if (a.tipo === "doc") await abrirDocumento(a.ref, a.nombre);
    else if (a.tipo === "pestana") { if (pestanaPorId(a.id)) await activarPestana(a.id); }
    else if (a.tipo === "ajustes") irAjustes();
    else if (a.tipo === "crear") abrirCrear(a.modo);
  } finally { yendoAdelante = false; }
}
// Botones laterales del ratón: el de atrás (cerca de la muñeca) es el 3 y el de adelante el 4.
document.addEventListener("mouseup", e => {
  if (e.button === 3) { e.preventDefault(); window.atras(); }
  else if (e.button === 4) { e.preventDefault(); adelante(); }
});
document.addEventListener("mousedown", e => { if (e.button === 3 || e.button === 4) e.preventDefault(); });
// Teclado: Alt+← / Alt+→ y las teclas de navegador de algunos teclados.
document.addEventListener("keydown", e => {
  if (e.key === "BrowserBack" || (e.altKey && !e.ctrlKey && !e.shiftKey && e.key === "ArrowLeft")) { e.preventDefault(); window.atras(); }
  else if (e.key === "BrowserForward" || (e.altKey && !e.ctrlKey && !e.shiftKey && e.key === "ArrowRight")) { e.preventDefault(); adelante(); }
});
// En el visor, la rueda (y el desplazamiento automático de Ctrl + botón central) encima de las pestañas o de las barras
// mueve el PDF y nada más: ni cambia de pestaña ni vuelve a Inicio, ni corre la tira de pestañas de lado (5-dic, lo pidió D).
// Las listas que se desplazan por sí mismas (miniaturas, paneles) siguen yendo a lo suyo.
function ruedaFueraDelPdf(e) {
  const el = e.target;
  if (!el || !el.closest || pantallaActiva() !== "visor" || !Visor.abierto()) return false;
  return !!el.closest("#pestanas, #visor") && !el.closest("#area");
}
function enListaQueSeMueve(el) {
  for (; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    if (el.scrollHeight <= el.clientHeight + 1) continue;
    const oy = getComputedStyle(el).overflowY;
    if (oy === "auto" || oy === "scroll") return true;
  }
  return false;
}
document.addEventListener("wheel", e => {
  if (e.ctrlKey || !ruedaFueraDelPdf(e) || enListaQueSeMueve(e.target)) return;
  e.preventDefault();
  const a = $("area"), k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? a.clientHeight : 1;
  if (e.deltaY) a.scrollTop += e.deltaY * k;
}, { passive: false });

// Touchpad: deslizar dos dedos hacia la derecha = atrás, hacia la izquierda = adelante (como en Firefox o Nautilus).
// Solo si lo que hay debajo no se puede desplazar ya de lado en esa dirección (p. ej. una página con zoom), y una
// vez por gesto: hay que soltar (300 ms sin movimiento) antes de que cuente otro.
(function () {
  let suma = 0, reloj = 0, usado = false;
  const puedeDeLado = (el, dx) => {
    for (; el && el !== document.documentElement; el = el.parentElement) {
      if (el.scrollWidth <= el.clientWidth + 1) continue;
      const ox = getComputedStyle(el).overflowX;
      if (ox !== "auto" && ox !== "scroll") continue;
      if (dx < 0 ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1) return true;
    }
    return false;
  };
  document.addEventListener("wheel", e => {
    clearTimeout(reloj); reloj = setTimeout(() => { suma = 0; usado = false; }, 300);
    if (e.ctrlKey || usado || ruedaFueraDelPdf(e)) return;
    const dx = e.deltaMode === 1 ? e.deltaX * 16 : e.deltaX;
    if (Math.abs(dx) < Math.abs(e.deltaY) * 2 || puedeDeLado(e.target, dx)) { suma = 0; return; }
    suma += dx;
    if (Math.abs(suma) > 150) { usado = true; if (suma < 0) window.atras(); else adelante(); suma = 0; }
  }, { passive: true });
})();

// ---------------------------------------------------------------- INICIO: recientes
let filtroTexto = "";
const fechaCorta = f => new Date(f).toLocaleDateString(LOCALE(), { day: "numeric", month: "short", year: "numeric" });

async function pintarRecientes() {
  const todos = await Plataforma.recientes();
  const q = filtroTexto.trim().toLowerCase();
  const l = todos.filter(r => !q || r.nombre.toLowerCase().includes(q)).slice(0, parseInt(AJ.nRecientes, 10) || 10);
  const cont = $("lista");
  if (!l.length) { cont.innerHTML = `<div class="vacio">${eh(todos.length ? t("sinCoincidencias") : t("sinRecientes"))}</div>`; return; }
  cont.innerHTML = "";
  l.forEach(r => {
    const f = document.createElement("div"); f.className = "fila";
    const pags = r.tipo === "imagen" ? t("imagen") : (r.paginas === 1 ? t("unaPagina") : t("paginas", r.paginas));
    f.innerHTML = ic(r.tipo === "imagen" ? "imagen" : "doc") +
      `<div class="info" tabindex="0" role="button"><div class="t">${eh(r.nombre)}</div><div class="s">${eh(pags)} · ${eh(fechaCorta(r.fecha))}</div></div>` +
      `<button class="mas" aria-label="${eh(t("mas"))}">▾</button>`;
    f.querySelector(".info").onclick = () => abrirReciente(r);
    const mas = f.querySelector(".mas");
    mas.onclick = () => menu(mas, [
      { texto: t("abrirOpcion"), icono: "doc", accion: () => abrirReciente(r) },
      { texto: t("quitarReciente"), icono: "borrar", accion: async () => { await Plataforma.quitarReciente(r.ref, r.nombre); pintarRecientes(); } }
    ]);
    cont.appendChild(f);
  });
}
/** 9-dic (D): cada vez que se ve el Inicio (también al arrancar), fuera de Recientes los archivos que ya no existen. */
let revisandoRec = null;
function revisarRecientes() {
  if (!revisandoRec) revisandoRec = Plataforma.quitarQueFaltan()
    .then(n => { if (n) pintarRecientes(); }, () => {})
    .finally(() => { revisandoRec = null; });
  return revisandoRec;
}

function cerrarFiltro() { $("filtro").hidden = true; $("blupa").classList.remove("abierta"); filtroTexto = ""; $("ifiltro").value = ""; pintarRecientes(); }

// ---------------------------------------------------------------- abrir documentos
let doc = null;   // documento abierto: {ref, nombre}

// Posición de cada documento (página, desplazamiento y zoom) para seguir donde se dejó. Se guardan las 100 últimas.
const POS_CLAVE = "nata.posiciones", POS_MAX = 100;
const posId = d => (d ? String(d.ref != null ? d.ref : "nombre:" + d.nombre) : null);
function leerPosiciones() { try { return JSON.parse(localStorage.getItem(POS_CLAVE) || "{}"); } catch (e) { return {}; } }
function guardarPosicion() {
  const id = posId(doc), pos = Visor.posicion();
  if (!id || !pos) return;
  const todas = leerPosiciones(); todas[id] = { ...pos, t: Date.now() };
  const ids = Object.keys(todas).sort((a, b) => todas[b].t - todas[a].t);
  ids.slice(POS_MAX).forEach(k => delete todas[k]);
  try { localStorage.setItem(POS_CLAVE, JSON.stringify(todas)); } catch (e) { /* sin almacenamiento */ }
}
let tPos = null;
const guardarPosicionLuego = () => { clearTimeout(tPos); tPos = setTimeout(guardarPosicion, 700); };

async function abrirReciente(r) {
  if (r.ref == null && Plataforma.nombre === "web") { aviso(t("errReciente")); return; }
  // 9-dic (D): si el archivo se ha movido o borrado, fuera de Recientes y aviso
  if ((await Plataforma.faltan([r.ref])).length) {
    await Plataforma.quitarReciente(r.ref, r.nombre); pintarRecientes(); aviso(t("recienteNoEsta")); return;
  }
  await abrirDocumento(r.ref, r.nombre);
}

async function elegirYAbrir() {
  let l;
  try { l = await Plataforma.elegirArchivos({ multiple: hayPestanas() }); } catch (e) { aviso(t("errAbrir")); return; }   // PC: varios, cada uno en su pestaña
  for (const a of (l || []).slice(0, hayPestanas() ? undefined : 1)) await abrirDocumento(a.ref, a.nombre);
}

/** Un archivo que llega de fuera con la app ya abierta. En el PC, si esta ventana está trabajando (OCR, mejorar letras…) o tiene
 *  una pregunta en pantalla, se abre en otra ventana: aquí cambiaría el documento a medio trabajo. Van de uno en uno. */
let colaFuera = Promise.resolve();
function recibirDeFuera(f) {
  if (!f) return;
  colaFuera = colaFuera.then(async () => {
    if (doc && doc.ref === f.ref) return;
    if (Plataforma.hayVentanas()) {
      const trabajando = () => ocupadoOrg || ocupadoCv || ocupadoHist || !!cierraDialogo;
      // abriendo otro documento: se espera. Trabajando: un momento, por si es un cambio de nada
      for (let k = 0; (ocupadoPest && !cierraDialogo) || (trabajando() && k < 7); k++) await new Promise(r => setTimeout(r, 100));
      if (trabajando()) {
        try { await Plataforma.ventanaNueva(f.ref); } catch (e) { aviso(t("ventanaError")); }
        return;
      }
    }
    await abrirDocumento(f.ref, f.nombre);
  }).catch(() => { /* ya se ha avisado */ });
}

/** Enseña los bytes en el visor y pone el estado del documento. est (opcional): estado guardado de una pestaña {sucio, esPdf, selOrg, hist}. */
async function cargarEnVisor(bytes, ref, nombre, est, protPrevia, retenido) {
  let nuevo = !!(est && est.nuevo);   // «nuevo»: lo abierto salió de convertir un TIFF/HEIC; se guarda con «Guardar como»
  if (!est) { const c = await Imagenes.alAbrir(bytes, nombre); if (c) { bytes = c.bytes; nombre = c.nombre; nuevo = true; } }   // imagenes.js
  // contraseñas (proteger.js): en el PC se descifra y se guarda la protección en memoria; en el móvil queda en solo lectura
  let prot = est ? est.proteccion || null : null, lectura = false, clavePdf;
  if (!est) {
    let r;
    try { r = await prepararProtegido(bytes, nombre, protPrevia); }
    catch (e) { if (!(e && e.message === "danado")) throw e; r = { bytes, proteccion: null, soloLectura: false }; }   // dañado: lo verá Visor.abrir y se ofrecerá repararlo
    bytes = r.bytes; prot = r.proteccion; lectura = r.soloLectura;
  }
  let info, reparado = null;
  for (let intento = 0; ; intento++) {
    try { info = await Visor.abrir(retenido && retenido.doc && !retenido.doc.destroyed ? bytes : bytes.slice(), { tamAbrir: AJ.tamAbrir, clave: clavePdf, retenido }); break; }   // copia: pdf.js se queda con la suya
    catch (e) {
      // dañado (reparar.js): se ofrece repararlo; lo reparado se abre como documento nuevo «X (reparado).pdf»
      if (!est && !reparado && e && e.message === "formato" && parecePdf(bytes)) {
        const r = await ofrecerReparar(bytes, nombre);   // null si se dice que no; lanza "noReparable" si no hay forma
        if (!r) throw e;
        reparado = r; bytes = r.bytes; nombre = nombreReparado(nombre); nuevo = true;
        continue;
      }
      if (!(e && e.message === "pdfClave")) throw e;
      const c = await pedirClave(nombre, intento > 0);   // móvil: pdf.js pide la contraseña (solo lectura)
      if (c === null) throw e;
      clavePdf = c; lectura = true;
    }
  }
  proteccion = prot; soloLectura = (lectura || (!Plataforma.puedeCifrar && info.cifrado)) && info.tipo === "pdf";
  doc = { ref, nombre, nuevo };
  VisorPc.nuevoDocumento();
  Visor.irAPosicion(leerPosiciones()[posId(doc)]);
  bytesDoc = bytes;
  if (est) {
    esPdf = est.esPdf; sucio = est.sucio; selOrg = est.selOrg;
    hist.atras = est.hist.atras; hist.adelante = est.hist.adelante; hist.guardado = est.hist.guardado;
  } else { esPdf = info.tipo === "pdf"; sucio = nuevo; selOrg = new Set(); reiniciarHistorial(); if (nuevo) hist.guardado = null; }
  Visor.limpiarBusqueda(); cerrarBusqueda(); cerrarGrupo();
  textoCabecera();
  if (window.repartirFilaAnotar) repartirFilaAnotar();   // con imagen se esconden las herramientas solo para PDF
  if (reparado) aviso(textoReparado(reparado));
  return info;
}

/** Lee el archivo, lo enseña en el visor y lo apunta en recientes. En el navegador la ref es null: se pasa {nombre}.
 *  En el PC el documento va a una pestaña (nueva, o la suya si ya estaba abierto); en Android sustituye al actual. */
async function abrirDocumento(ref, nombre) {
  if (hayPestanas()) { await abrirEnPestana(ref, nombre); return; }
  if (!(await confirmarSalir())) return;
  clearTimeout(tPos); guardarPosicion();   // la del documento que se deja
  $("cargando").hidden = false;
  try {
    const bytes = await Plataforma.leerArchivo(ref == null ? { nombre } : ref);
    mostrar("visor");
    const info = await cargarEnVisor(bytes, ref, nombre);
    await Plataforma.anotarReciente(ref, { nombre, paginas: info.paginas, tipo: info.tipo });
  } catch (e) {
    mostrar("inicio");
    aviso(textoErrorAbrir(e));
  } finally { $("cargando").hidden = true; }
  pintarRecientes();
}

const textoErrorAbrir = e => t(e && e.message === "pdfClave" ? "errPdfClave" : e && e.message === "heicNo" ? "heicNo" : e && e.message === "noReparable" ? "rpNoSe" : "errAbrir");

async function volverAlInicio() {
  if (hayPestanas()) { await activarPestana(null); return; }   // PC: el documento se queda en su pestaña
  if (!(await confirmarSalir())) return;
  clearTimeout(tPos); guardarPosicion();
  cerrarGrupo(); cerrarBusqueda(); Visor.cerrar(); doc = null; proteccion = null; soloLectura = false; bytesDoc = null; esPdf = false; sucio = false; selOrg = new Set(); reiniciarHistorial();
  mostrar("inicio"); pintarRecientes();
}

// ---------------------------------------------------------------- VISOR: cabecera, búsqueda, menú
function textoCabecera() {
  if (!doc) return;
  $("vnombre").textContent = doc.nombre;
  if (proteccion) $("vnombre").insertAdjacentHTML("afterbegin", ic("candado", "cand"));   // PC: protegido con contraseña
  const n = Visor.total(), p = Visor.pagina() + 1;
  $("vpag").textContent = t("paginaDe", p, n);
  if (soloLectura) $("vpag").insertAdjacentHTML("afterbegin", ic("candado", "cand") + eh(t("prSoloLectura")) + " · ");
  $("epag").textContent = t("paginaDe", p, n);
  $("ezoom").textContent = new Intl.NumberFormat(LOCALE(), { style: "percent" }).format(Visor.zoomPct() / 100);
  refrescarSucio();
  VisorPc.alCambiar();   // pastillas de abajo y barrita flotante (solo se ven en el PC)
}

function abrirBusqueda() { $("vbuscar").hidden = false; $("vlupa").classList.add("abierta"); $("vq").focus(); $("vq").select(); VisorPc.sincronizar(); }
function cerrarBusqueda() { $("vbuscar").hidden = true; $("vlupa").classList.remove("abierta"); $("vcuenta").textContent = ""; Visor.limpiarBusqueda(); VisorPc.sincronizar(); }
let tBuscar = null;
/** Intro, ↑ o ↓ de la búsqueda: con lo mismo escrito, al resultado siguiente (o al anterior); si se ha cambiado lo escrito
 *  (o el ajuste de buscar dentro de las palabras), búsqueda nueva desde el primero. */
function pasoBusqueda(atras) {
  clearTimeout(tBuscar);
  const igual = Visor.textoBuscado() === $("vq").value && Visor.buscaDentro() === !!AJ.buscarDentro;
  if (igual && Visor.numResultados()) (atras ? Visor.anteriorResultado : Visor.siguienteResultado)(); else lanzarBusqueda();
}
async function lanzarBusqueda() {
  const q = $("vq").value;
  if (!q.trim()) { Visor.limpiarBusqueda(); $("vcuenta").textContent = ""; return; }
  $("vcuenta").textContent = t("buscando", 0);
  const n = await Visor.buscar(q, pct => { $("vcuenta").textContent = t("buscando", pct); });
  if ($("vq").value !== q) return;   // ya hay otra búsqueda en marcha
  $("vcuenta").textContent = n ? t("resultados", Visor.indiceResultado(), n) : t("sinResultados");
}

async function irAPagina() {
  const n = Visor.total();
  const r = await dialogo({
    titulo: t("irPaginaTitulo"), texto: t("irPaginaTexto", n), campo: { valor: Visor.pagina() + 1, tipo: "number" },
    botones: [{ texto: t("cancelar"), valor: null }, { texto: t("ir"), valor: "ok", clase: "primario" }]
  });
  if (r.boton !== "ok") return;
  const p = parseInt(r.valor, 10);
  if (p >= 1 && p <= n) Visor.irA(p - 1);
}

async function compartirDoc() {
  if (!doc) return;
  let bytes = null;
  if (sucio && Plataforma.nombre === "android") { aviso(t("guardaAntes")); return; }   // en Android se comparte el archivo, no la copia en memoria
  if (Plataforma.nombre !== "android") { try { bytes = await bytesParaGuardar(esPdf && bytesDoc ? bytesDoc : await Visor.bytesPdf()); } catch (e) { bytes = null; } }
  const ok = await Plataforma.compartir(doc.ref, doc.nombre, bytes);
  if (!ok) aviso(t("noCompartir"));
}

function menuVisor(boton) {
  const ancho = esAncho();   // en el PC Índice y Propiedades ya tienen su panel
  menu(boton || $("vmas"), [
    ...(ancho ? [] : [{ texto: t("irPagina"), icono: "pagina", accion: irAPagina }]),   // PC: «Página N de M» de abajo ya sirve para ir a una página
    { texto: t("prMenu"), icono: "presentacion", desactivado: !esPdf, accion: () => Presentacion.abrir() },
    ...(ancho ? [] : [{ texto: t("lecMenu"), icono: "lectura", desactivado: !esPdf, accion: () => Lectura.abrir() }]),   // solo móvil (lectura.js)
    { texto: t("cpMenu"), icono: "completa", accion: () => pantallaCompletaVisor(true) },
    ...(ancho ? [] : [
      { texto: t("pcIndice"), icono: "indice", desactivado: !esPdf, accion: () => { contarUso("indice"); abrirIndiceCaja(); } },
      { texto: t("pcComentarios"), icono: "comentarios", desactivado: !esPdf, accion: abrirComentariosCaja },
      { texto: t("dtMenu"), icono: "props", desactivado: !esPdf, accion: abrirDatosCaja },
      { texto: t("adTitulo"), icono: "adjunto", desactivado: !esPdf, accion: abrirAdjuntosCaja },
      { texto: t("fdFirmas"), icono: "certificado", desactivado: !esPdf, accion: () => FirmaDigital.abrirCajaMovil() },   // en el PC: paneles de la columna derecha
      { texto: t("rcTitulo"), icono: "recetas", desactivado: !esPdf, accion: () => Recetas.abrirCajaMovil() }
    ]),
    { texto: t("convertir"), icono: "convertir", desactivado: !doc, accion: () => abrirGrupo("convertir") },
    { texto: t("noLista"), icono: "notaan", desactivado: !esPdf, accion: () => Notas.abrirLista() },
    { texto: t(AJ.hojaOscura ? "hojaClara" : "hojaOscura"), icono: "ver", accion: () => { AJ.hojaOscura = !AJ.hojaOscura; guardarAjustes(); aplicarAjustes(); } },
    { texto: t(AJ.libro ? "vistaUna" : "vistaLibro"), icono: "libro", desactivado: !esPdf || Visor.total() < 2, accion: () => { AJ.libro = !AJ.libro; guardarAjustes(); aplicarAjustes(); } },
    { texto: t("compartir"), icono: "compartir", accion: compartirDoc },
    { texto: t("ajustes"), icono: "rueda", accion: () => irAjustes() },
    ...(ancho && AJ.soloTeclado && typeof Teclado !== "undefined" ? [{ texto: t("tcAtajos"), icono: "cursor", accion: () => Teclado.abrirAyuda() }] : []),   // teclado.js (también con «?»)
    "sep",
    ...(ancho ? [] : [   // PC: deshacer y rehacer ya están en la fila de arriba
      { texto: t("deshacer"), icono: "deshacer", desactivado: !hayDeshacer(), accion: deshacerDoc },
      { texto: t("rehacer"), icono: "rehacer", desactivado: !hayRehacer(), accion: rehacerDoc },
      "sep"]),
    { texto: t("guardar"), icono: "editar", desactivado: !sucio, accion: guardarCambios },
    { texto: t("guardarCopia"), icono: "doc", desactivado: !esPdf && !sucio, accion: guardarCopiaCambios }
  ]);
}

// ---------------------------------------------------------------- VISOR: pantalla completa (solo el documento)
// Esconde cabecera, pestañas, herramientas, miniaturas, paneles y barra de abajo; el documento se sigue moviendo y
// ampliando como siempre. Ventana (PC) o barras del sistema (Android) a pantalla completa.
// Entrar: F11, menú ⋮ o clic derecho encima del documento. Salir: F11, Escape, atrás o el ✕ que sale al mover el ratón o tocar.
function pantallaCompletaVisor(si) {
  si = !!si;
  if (si === enCompleta || (si && $("visor").hidden)) return;
  enCompleta = si;
  document.body.classList.toggle("completa", si);
  if (si) { cerrarMenu(); if (!$("vbuscar").hidden) cerrarBusqueda(); contarUso("completa"); mostrarSalirCompleta(); }
  else { clearTimeout(tCompletaX); $("cpsalir").classList.remove("ver"); }
  if (!$("visor").hidden) Visor.fijar();   // al agrandarse la hoja se sigue en la misma página (y al salir, igual)
  Plataforma.pantallaCompleta(si || ventanaCompleta);   // al salir, si la ventana ya estaba a pantalla completa con F11, sigue así
  setTimeout(() => { if (!$("visor").hidden) Visor.relayout(); }, 60);
  setTimeout(() => { if (!$("visor").hidden) Visor.relayout(); }, 400);   // la ventana tarda un poco en cambiar de tamaño
  $("area").focus({ preventScroll: true });
}
function mostrarSalirCompleta() {
  if (!enCompleta) return;
  $("cpsalir").classList.add("ver");
  clearTimeout(tCompletaX); tCompletaX = setTimeout(() => $("cpsalir").classList.remove("ver"), 2500);
}
$("cpsalir").onclick = () => pantallaCompletaVisor(false);
/** F11 con «Tecla F11» en «con las barras de la app» (Ajustes): solo la ventana va a pantalla completa (sin las barras del
 *  sistema); cabecera, pestañas, herramientas y paneles se quedan. Vale en cualquier pantalla de la app, como en otros programas. */
function ventanaCompletaApp(si) {
  si = !!si;
  if (si === ventanaCompleta) return;
  ventanaCompleta = si;
  const visor = !$("visor").hidden;
  if (visor) Visor.fijar();
  Plataforma.pantallaCompleta(si || enCompleta);
  if (visor) { setTimeout(() => { if (!$("visor").hidden) Visor.relayout(); }, 60); setTimeout(() => { if (!$("visor").hidden) Visor.relayout(); }, 400); }
}
/** ¿Tiene que seguir la ventana a pantalla completa? (al salir de la presentación) */
const completaDeseada = () => enCompleta || ventanaCompleta;
document.addEventListener("keydown", e => {
  if (e.key !== "F11" || AJ.f11 !== "ventana" || e.ctrlKey || e.metaKey || e.altKey) return;
  if (cierraMenu || cierraDialogo || cierraPaleta || Presentacion.abierta()) return;
  e.preventDefault();
  if (enCompleta) { pantallaCompletaVisor(false); return; }   // la total (puesta desde el menú) también se quita con F11
  ventanaCompletaApp(!ventanaCompleta);
});
$("visor").addEventListener("pointermove", e => { if (e.pointerType === "mouse") mostrarSalirCompleta(); });
$("visor").addEventListener("pointerdown", () => mostrarSalirCompleta());
document.addEventListener("fullscreenchange", () => {   // navegador: si sale con su propia tecla, se sale también del modo
  if (document.fullscreenElement || Presentacion.abierta()) return;
  ventanaCompleta = false;
  if (enCompleta) pantallaCompletaVisor(false);
});

// Clic derecho encima del documento (solo ratón; el dedo sigue con lo de siempre): copiar, pantalla completa, presentación.
let punteroArea = "mouse";
$("area").addEventListener("pointerdown", e => { punteroArea = e.pointerType; }, true);
$("area").addEventListener("contextmenu", async e => {
  if (punteroArea === "touch" || e.target.closest("input, textarea, select, [contenteditable]")) return;
  e.preventDefault();
  const sel = String(window.getSelection() || "").trim();
  // clientX/Y ya van en píxeles de la ventana, como getBoundingClientRect (menu() les quita el zoom de la letra)
  const punto = { getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }) };
  // encima de una anotación (texto, nota, forma…): sus opciones primero (anotar.js)
  const deAnot = (window.menuAnotacion ? await window.menuAnotacion(e) : null) || (window.menuPegar ? window.menuPegar(e) : null);
  menu(punto, [
    ...(deAnot && deAnot.length ? [...deAnot, "sep"] : []),
    ...(sel ? [{ texto: t("cpCopiar"), icono: "doc", accion: () => copiarTexto(sel) },
      ...(esPdf && ColorLetra.haySeleccionViva() ? [{ texto: t("clTitulo"), icono: "colorletra", accion: () => ColorLetra.abrirConSeleccion() }] : []), "sep"] : []),
    enCompleta ? { texto: t("cpSalir"), icono: "completa", accion: () => pantallaCompletaVisor(false) }
               : { texto: t("cpMenu"), icono: "completa", accion: () => pantallaCompletaVisor(true) },
    { texto: t("prMenu"), icono: "presentacion", desactivado: !esPdf, accion: () => Presentacion.abrir() }
  ], true);
});
function copiarTexto(txt) {
  const aMano = () => {
    const a = document.createElement("textarea"); a.value = txt; a.style.cssText = "position:fixed;opacity:0";
    document.body.appendChild(a); a.select();
    try { document.execCommand("copy"); } catch (e) { /* sin portapapeles */ }
    a.remove();
  };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).catch(aMano); else aMano();
}

// ---------------------------------------------------------------- VISOR: grupos de herramientas (bandeja)
// Cada grupo tiene su función; en los próximos encargos se llenarán con las herramientas de verdad.
// Reciben el elemento donde dibujar su contenido.
const GRUPOS = {
  organizar: { icono: "organizar", rellenar: herramientasOrganizar },
  anotar: { icono: "editar", rellenar: herramientasAnotar },
  firmar: { icono: "firmar", rellenar: herramientasFirmar },
  convertir: { icono: "convertir", rellenar: herramientasConvertir }
};
// herramientasOrganizar (girar, borrar, reordenar, extraer y dividir) está en organizar.js
// herramientasAnotar (resaltar, subrayar, tachar, dibujar, texto, nota y formas) está en anotar.js
// herramientasFirmar (formularios, firma, texto, fecha y marcas) está en firmar.js
// herramientasConvertir (PDF a imágenes, texto, blanco y negro, comprimir) y la pantalla «Crear» están en convertir.js

let grupoAbierto = null;
const MINIS_CLAVE = "nata.miniaturas";
const minisVisibles = () => { try { return localStorage.getItem(MINIS_CLAVE) !== "no"; } catch (e) { return true; } };
function ponerMinis(si) {
  $("vcuerpo").classList.toggle("sin-minis", !si);
  const b = $("bminis"); if (b) { b.classList.toggle("este", si); b.setAttribute("aria-pressed", si ? "true" : "false"); }
  try { localStorage.setItem(MINIS_CLAVE, si ? "si" : "no"); } catch (e) { /* sin almacenamiento */ }
  Visor.relayout();
}
function pintarGrupos() {
  const barra = $("grupos"); barra.innerHTML = "";
  const bm = document.createElement("button");
  bm.id = "bminis"; bm.type = "button"; bm.title = t("miniaturas");
  bm.innerHTML = ic("panel") + `<span>${eh(t("miniaturas"))}</span>`;
  bm.onclick = () => { const abrir = $("vcuerpo").classList.contains("sin-minis"); ponerMinis(abrir); if (abrir) Visor.marcarActual(); };
  barra.appendChild(bm);
  // PC: deshacer, rehacer y borrar junto a «Páginas» (valen para todas las herramientas; en el móvil siguen en el ⋮ y en la barra de Anotar)
  [["hdeshacer", "deshacer", "deshacer", () => deshacerDoc()], ["hrehacer", "rehacer", "rehacer", () => rehacerDoc()],
   ["hborrar", "borrar", "anBorrarSel", () => { if (window.borrarAnotSel) window.borrarAnotSel(); }]].forEach(([id, icono, txt, fn]) => {
    const b = document.createElement("button");
    b.id = id; b.type = "button"; b.className = "solo-pc hist" + (id === "hborrar" ? " peligro" : ""); b.title = t(txt); b.setAttribute("aria-label", t(txt));
    b.innerHTML = ic(icono);
    b.addEventListener("mousedown", e => e.preventDefault());   // que pulsar no deseleccione el texto
    b.onclick = fn;
    barra.appendChild(b);
  });
  const sep = document.createElement("span"); sep.className = "solo-pc hist-sep"; barra.appendChild(sep);
  refrescarBotonesHist();
  ponerMinis(minisVisibles());
  Object.keys(GRUPOS).forEach(id => {
    if (id === "convertir") return;   // 1-dic: «Convertir» no va en la fila, está en el menú ⋮ (pedido por D)
    const b = document.createElement("button");
    b.dataset.g = id; b.className = (id === grupoAbierto ? "este" : "") + (id === "anotar" ? " solo-movil" : "");   // PC: Anotar no tiene pestaña, sus herramientas van a la derecha de esta fila
    b.innerHTML = ic(GRUPOS[id].icono) + `<span>${eh(t(id))}</span>`;
    b.title = t(id);   // con la fila justa (solo iconos) el nombre sale al pasar el ratón
    b.onclick = () => (grupoAbierto === id ? cerrarGrupo() : abrirGrupo(id));
    barra.appendChild(b);
  });
  // móvil: «Deshacer» ocupa el cuarto hueco de la barra de abajo (gris si no hay nada que deshacer); en el PC está arriba
  const bd = document.createElement("button");
  bd.id = "bdeshacer"; bd.type = "button"; bd.className = "solo-movil hist-movil"; bd.title = t("deshacer");
  bd.innerHTML = ic("deshacer") + `<span>${eh(t("deshacer"))}</span>`;
  bd.onclick = () => deshacerDoc();
  barra.appendChild(bd);
  if (window.pintarFilaAnotar) pintarFilaAnotar(barra);   // anotar.js
  if (grupoAbierto) abrirGrupo(grupoAbierto);
  encajarGrupos();
}
/** PC: si la fila de arriba no cabe (ventana estrecha, letra grande o escala de pantalla al 125-150 %), los botones se quedan
 *  solo con su icono en vez de salirse por la derecha o partir «Firmar y rellenar» en tres líneas. */
function encajarGrupos() {
  const barra = $("grupos");
  barra.classList.remove("compacta");
  if (!barra.offsetParent) return;
  // el hueco de en medio se estira: si casi no queda (o la fila ya se sale) no hay margen ni para marcar un grupo en negrita
  const hueco = $("an-hueco");
  if (barra.scrollWidth > barra.clientWidth + 1 || (hueco && hueco.offsetWidth < 16)) barra.classList.add("compacta");
}
/** Activa o apaga deshacer, rehacer y borrar de la fila de arriba (PC). Se llama en cada cambio del documento y al seleccionar en Anotar. */
function refrescarBotonesHist() {
  const m = $("bdeshacer"); if (m) m.disabled = !doc || !hayDeshacer();   // el de la barra de abajo del móvil
  const d = $("hdeshacer"); if (!d) return;
  d.disabled = !doc || !hayDeshacer(); $("hrehacer").disabled = !doc || !hayRehacer();
  $("hborrar").disabled = !(window.anotSel && window.anotSel());
}
/** destacar: id opcional de una herramienta (de HERRAMIENTAS) que se deja a la vista y resaltada en la bandeja. */
function abrirGrupo(id, destacar) {
  if (bloqueaSoloLectura()) return;   // móvil con un PDF protegido: solo se puede leer
  if (id !== "anotar" && typeof salirAnotar === "function") salirAnotar();   // al dejar Anotar se sueltan sus herramientas
  grupoAbierto = id;
  VisorPc.cerrarPanel();   // el panel de la columna de iconos y la bandeja comparten hueco
  const caja = $("caja-bandeja");
  caja.innerHTML = `<h2>${eh(t(id))}</h2>`;
  GRUPOS[id].rellenar(caja);
  if (id === "convertir" && cvVista && esPdf) subirTituloVista(caja);   // Anotar y Firmar ya lo hacen en rellenarVistaGrupo (paginas.js)
  $("bandeja").hidden = false;
  $("grupos").querySelectorAll("button[data-g]").forEach(b => b.classList.toggle("este", b.dataset.g === id));
  // en el móvil, tocar fuera de la caja la cierra
  $("bandeja").onclick = e => { if (e.target === $("bandeja")) cerrarGrupo(); };
  VisorPc.sincronizar();
  if (destacar) destacarHerramienta(destacar);
}
function cerrarGrupo() {
  grupoAbierto = null; cvVista = null; $("bandeja").hidden = true;   // cvVista: Convertir vuelve a su lista al reabrirse
  vistaGrupo.anotar = vistaGrupo.firmar = null;                        // y Anotar y Firmar también (paginas.js)
  $("grupos").querySelectorAll("button[data-g]").forEach(b => b.classList.remove("este"));
  VisorPc.sincronizar();
}

// ---------------------------------------------------------------- AJUSTES
/** Abre Ajustes como ventana encima de lo que haya: el documento abierto (o el inicio) se queda debajo tal cual. */
let antesAjustes = null;   // lo que tenía el foco al abrir Ajustes: al cerrarla vuelve allí (con el teclado no se pierde el sitio)
function irAjustes() {
  if (!yendoAdelante) pilaAdelante.length = 0;
  if ($("ajustes").hidden) antesAjustes = document.activeElement;
  cerrarMenu(); pintarAjustes(); $("ajustes").hidden = false;
  const c = $("acuerpo"); c.scrollTop = 0;
}
function cerrarAjustes() {
  const conFoco = $("ajustes").contains(document.activeElement);
  cerrarAcerca(); $("ajustes").hidden = true;
  const a = antesAjustes; antesAjustes = null;
  if (conFoco && a && a.isConnected && a !== document.body && a.getClientRects().length) a.focus({ preventScroll: true });
}

function selectHtml(clave, opciones) {
  return `<select data-aj="${clave}">` + opciones.map(([v, tx]) => `<option value="${v}"${String(AJ[clave]) === v ? " selected" : ""}>${eh(tx)}</option>`).join("") + `</select>`;
}
// iconos de sección: los mismos trazos finos que en los Ajustes de Recordatorios
const AJ_T = c => `<span class="aico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${c}</svg></span>`;
const AJ_IC = {
  general: AJ_T('<path d="M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4"/>'),
  inicio: AJ_T('<path d="M4 11l8-7 8 7M6 9.5V20h12V9.5"/>'),
  visor: AJ_T('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  acerca: AJ_T('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>'),
  lectura: AJ_T('<path d="M3 5.5c3-1.5 6-1 9 1 3-2 6-2.5 9-1V19c-3-1.5-6-1-9 1-3-2-6-2.5-9-1zM12 6.5V20"/>'),
  firma: AJ_T('<path d="M6 3h9l4 4v6M6 3v18h7"/><circle cx="17" cy="17" r="3"/><path d="M15.5 19.6L15 23l2-1 2 1-.5-3.4"/>'),
};
// 1-dic (D): Tema y Tamaño de letra con botones en vez de desplegables, copiados de los Ajustes de Recordatorios
// (sol y luna con el estilo de los logos, cuatro «A» de tamaño creciente, nota debajo)
const AJ_G = "#78858F", AJ_C = "#81D4FA";
const AJ_SOL = `<svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true"><g stroke="${AJ_C}" stroke-width="3.2" stroke-linecap="round">`
  + [0, 45, 90, 135, 180, 225, 270, 315].map(a => { const r = a * Math.PI / 180, c = Math.cos(r), n = Math.sin(r);
      return `<line x1="${(24 + 14.5 * c).toFixed(1)}" y1="${(24 + 14.5 * n).toFixed(1)}" x2="${(24 + 19.5 * c).toFixed(1)}" y2="${(24 + 19.5 * n).toFixed(1)}"/>`; }).join("")
  + `</g><circle cx="24" cy="24" r="8.5" fill="#FFFFFF" stroke="${AJ_G}" stroke-width="3.2"/></svg>`;
const AJ_LUNA = `<svg viewBox="3 3 42 42" width="40" height="40" aria-hidden="true">`
  + `<path d="M30.5,8.5 A16,16 0 1 0 39.5,33 A13,13 0 0 1 30.5,8.5 Z" fill="#FFFFFF" stroke="${AJ_G}" stroke-width="3.2" stroke-linejoin="round"/>`
  + `<g stroke="${AJ_C}" stroke-width="2.6" stroke-linecap="round"><line x1="37" y1="12" x2="37" y2="20"/><line x1="33" y1="16" x2="41" y2="16"/></g>`
  + `<circle cx="42" cy="25" r="1.8" fill="${AJ_C}"/></svg>`;
function segAjuste(clave, nombre, nota, ops) {
  return `<div class="campo col"><span>${eh(t(nombre))}</span><div class="aseg" data-ajseg="${clave}">` +
    ops.map(([v, cont]) => `<button type="button" data-v="${v}"${AJ[clave] === v ? ' class="este"' : ""} aria-pressed="${AJ[clave] === v}">${cont}</button>`).join("") +
    `</div><p class="aj-notaseg">${eh(t(nota))}</p></div>`;
}
function pintarAjustes() {
  // al tocar un ajuste la ventana se vuelve a pintar: el foco vuelve al mismo control (si no, con el teclado se pierde el sitio)
  const fa = document.activeElement, cuerpo = $("acuerpo");
  const antesFoco = fa && cuerpo.contains(fa) ? (fa.id ? "#" + fa.id : fa.dataset.aj ? `[data-aj="${fa.dataset.aj}"]` : fa.parentNode && fa.parentNode.dataset.ajseg ? `[data-ajseg="${fa.parentNode.dataset.ajseg}"] [data-v="${fa.dataset.v}"]` : null) : null;
  pintarAjustesYa();
  const nf = antesFoco && cuerpo.querySelector(antesFoco);
  if (nf) nf.focus({ preventScroll: true });
}
function pintarAjustesYa() {
  const campo = (clave, nombre, ops) => `<label class="campo"><span>${eh(t(nombre))}</span>${selectHtml(clave, ops)}</label>`;
  const interruptor = (clave, nombre, clase) => `<div class="campo${clase ? " " + clase : ""}"><label class="calarma"><span>${eh(t(nombre))}</span><input type="checkbox" role="switch" data-aj="${clave}"${AJ[clave] ? " checked" : ""}></label></div>`;
  const seccion = (ico, nombre) => `<h2 class="seccion">${AJ_IC[ico]}<span>${eh(t(nombre))}</span></h2><div class="grupo">`;
  $("acuerpo").innerHTML =
    seccion("general", "aj_general") +
      campo("idioma", "aj_idioma", [["sistema", t("o_sistema")], ...Object.entries(NOMBRES_IDIOMA)]) +
      segAjuste("tema", "aj_tema", "aj_tema_nota", [["sistema", `<i class="dos">${AJ_SOL}${AJ_LUNA}</i>${eh(t("o_auto"))}`],
        ["claro", `<i>${AJ_SOL}</i>${eh(t("o_claro"))}`], ["oscuro", `<i>${AJ_LUNA}</i>${eh(t("o_oscuro"))}`]]) +
      segAjuste("letra", "aj_letra", "aj_letra_nota", [["pequena", ".95rem", "o_pequena"], ["normal", "1.15rem", "o_normal"], ["grande", "1.35rem", "o_grande"],
        ["muyGrande", "1.6rem", "o_muyGrande"]].map(([v, tam, k]) => [v, `<b style="font-size:${tam}">A</b><small>${eh(t(k))}</small>`])) +
      campo("alAbrir", "aj_alAbrir", [["inicio", t("o_inicio")], ["ultimo", t("o_ultimo")]]) +
      // 0.8: todo con el teclado (teclado.js); solo en el PC. Puesto, debajo sale la lista de atajos
      `<div class="campo solo-pc"><label class="calarma"><span>${eh(t("aj_soloTeclado"))}<small class="aj-nota">${eh(t("aj_soloTecladoNota"))}</small></span><input type="checkbox" role="switch" data-aj="soloTeclado"${AJ.soloTeclado ? " checked" : ""}></label></div>` +
      (AJ.soloTeclado ? `<button class="campo solo-pc" id="aatajos"><span>${eh(t("tcAtajos"))}</span><span class="valor achev"></span></button>` : "") +
    `</div>` + seccion("inicio", "aj_inicio") +
      campo("nRecientes", "aj_nRecientes", [["5", "5"], ["10", "10"], ["20", "20"]]) +
      `<button class="campo rojo" id="aborrar"><span>${eh(t("aj_borrarRecientes"))}</span></button>` +
    `</div>` + seccion("visor", "aj_visor") +
      campo("tamAbrir", "aj_tamAbrir", [["ancho", t("o_ancho")], ["pagina", t("o_pagina")]]) +
      campo("barra", "aj_barra", [["sitio", t("o_barraSitio")], ["recordar", t("o_barraRecordar")]]).replace('class="campo"', 'class="campo solo-pc"') +   // solo en el PC
      campo("barraOri", "aj_barraOri", [["horizontal", t("o_horizontal")], ["vertical", t("o_vertical")]]).replace('class="campo"', 'class="campo solo-pc"') +
      // F11: pantalla completa total (solo el documento, lo habitual en lectores PDF) o solo la ventana, con las barras de la app
      campo("f11", "aj_f11", [["todo", t("o_f11Todo")], ["ventana", t("o_f11Ventana")]]).replace('class="campo"', 'class="campo solo-pc"') +
      interruptor("pantalla", "aj_pantalla") + interruptor("hojaOscura", "hojaOscura") +
      // «Portada sola» y «De derecha a izquierda» solo cambian algo con la vista de libro puesta: sin ella no salen
      // (antes se podían tocar y no hacían nada, y parecía que no funcionaban)
      interruptor("libro", "aj_libro") + (AJ.libro ? interruptor("libroPortada", "aj_libroPortada") + interruptor("libroRtl", "aj_libroRtl") : "") +
      interruptor("pestanas", "aj_pestanas", "solo-pc") +
      interruptor("buscarDentro", "aj_buscarDentro") +   // apagado: la búsqueda solo encuentra palabras y números enteros
      // «Equipo lento»: marcado según lo detectado mientras no se toque; debajo, qué hace y si se puso solo
      `<div class="campo"><label class="calarma"><span>${eh(t("aj_equipoLento"))}<small class="aj-nota">${eh(t(AJ.equipoLento == null && LENTO_AUTO ? "aj_equipoLentoAuto" : "aj_equipoLentoNota"))}</small></span><input type="checkbox" role="switch" data-aj="equipoLento"${equipoLento() ? " checked" : ""}></label></div>` +
    // lectura (lectura.js): solo en el móvil
    (esAncho() ? "" : `</div>` + seccion("lectura", "aj_lectura") +
      campo("lecturaLetra", "aj_lecLetra", Lectura.TAMS.map(n => [String(n), String(n)])) +
      campo("vozVelocidad", "aj_vozVel", [["0.75", "0.75×"], ["1", "1×"], ["1.25", "1.25×"], ["1.5", "1.5×"]])) +
    // firma digital: recordar el certificado (.p12) para no elegirlo cada vez; la contraseña se pide siempre
    `</div>` + seccion("firma", "aj_firma") + interruptor("recordarCert", "aj_recordarCert") +
      `<p class="aj-notaseg">${eh(t("aj_recordarCertNota"))}</p>` +
      (FirmaDigital.recordado() ? `<button class="campo rojo" id="aolvidarcert"><span>${eh(t("aj_olvidarCert", FirmaDigital.recordado()))}</span></button>` : "") +
    // «Acerca de» va aparte: aquí solo la fila; al tocarla se abre su propia ventana (30-nov, D)
    `</div><div class="grupo afila-acerca"><button class="campo" id="ajacerca"><span class="aacerca-nom">${AJ_IC.acerca}<span>${eh(t("aj_acerca"))}</span></span><span class="valor achev"></span></button></div>`;
  $("acuerpo").querySelectorAll("[data-ajseg] button").forEach(b => {
    b.onclick = () => { AJ[b.parentNode.dataset.ajseg] = b.dataset.v; guardarAjustes(); aplicarAjustes(); };
  });
  $("acuerpo").querySelectorAll("[data-aj]").forEach(e => {
    e.onchange = () => {
      AJ[e.dataset.aj] = e.type === "checkbox" ? e.checked : e.value; guardarAjustes(); aplicarAjustes();
      if (e.dataset.aj === "buscarDentro" && !$("vbuscar").hidden && $("vq").value.trim()) lanzarBusqueda();   // la búsqueda abierta, con el ajuste nuevo
    };
  });
  $("aborrar").onclick = async () => {
    const r = await dialogo({ titulo: t("borrarTitulo"), texto: t("borrarTexto"),
      botones: [{ texto: t("cancelar"), valor: null }, { texto: t("borrar"), valor: "ok", clase: "peligro" }] });
    if (r.boton === "ok") { await Plataforma.borrarRecientes(); pintarRecientes(); aviso(t("borrada")); }
  };
  $("ajacerca").onclick = abrirAcerca;
  if ($("aatajos")) $("aatajos").onclick = () => Teclado.abrirAyuda();
  if ($("aolvidarcert")) $("aolvidarcert").onclick = () => { FirmaDigital.olvidar(); aviso(t("aj_certOlvidado")); pintarAjustes(); };
  const rc = $("acuerpo").querySelector('[data-aj="recordarCert"]');
  if (rc) rc.addEventListener("change", () => { if (!rc.checked && FirmaDigital.recordado()) { FirmaDigital.olvidar(); pintarAjustes(); } });   // al quitarlo se olvida el que hubiera
  requestAnimationFrame(encajarAseg);
}
/** 10-dic: con la letra «Muy grande» en el móvil, «Automático» o «Pequeña» no cabían en su botón y se partían a media palabra
 *  («Automáti-co»): si una palabra no cabe, ese grupo de botones baja la letra lo justo (hasta un 70 %). */
function encajarAseg() {
  $("acuerpo").querySelectorAll(".aseg").forEach(g => {
    const bs = [...g.querySelectorAll("button")]; g.style.fontSize = "";
    if (!g.offsetParent) return;
    const nocabe = () => bs.some(b => b.scrollWidth > b.clientWidth + 1);
    for (let f = 1; nocabe() && f > 0.7; f -= 0.05) g.style.fontSize = f.toFixed(2) + "rem";
  });
  // desplegables: si el texto elegido no cabe a la derecha del nombre, el desplegable baja a su propia línea
  const cv = document.createElement("canvas").getContext("2d");
  $("acuerpo").querySelectorAll(".campo > select").forEach(sel => {
    const c = sel.parentNode; c.classList.remove("baja");
    if (!sel.offsetParent || sel.selectedIndex < 0) return;
    const st = getComputedStyle(sel); cv.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
    if (cv.measureText(sel.options[sel.selectedIndex].text).width + parseFloat(st.paddingRight) > sel.clientWidth + 4) c.classList.add("baja");   // 4 px: la medida del lienzo sale algo mayor que la real
  });
}
// «Acerca de»: su propia ventana encima de Ajustes; «Cerrar», tocar fuera, Escape o atrás la cierran (solo a ella)
function abrirAcerca() { $("acercaver").textContent = t("aj_version") + " " + VERSION; $("acercadlg").hidden = false; }
function cerrarAcerca() {
  const conFoco = $("acercadlg").contains(document.activeElement);
  $("acercadlg").hidden = true;
  if (conFoco && $("ajacerca") && !$("ajustes").hidden) $("ajacerca").focus({ preventScroll: true });   // de vuelta a su fila
}
$("acercacerrar").onclick = cerrarAcerca;
$("acercadlg").onclick = e => { if (e.target === $("acercadlg")) cerrarAcerca(); };
$("acodigo").onclick = () => Plataforma.abrirEnlace(URL_CODIGO);
$("afirma").onclick = $("bfirma").onclick = () => Plataforma.abrirEnlace("https://github.com/De098");

// ---------------------------------------------------------------- INICIO de PC: herramientas, más usadas y GitHub
// grupo: a qué bandeja pertenece (o «crear»); ic: icono; nom: clave del texto; vista: vista de Convertir; el: elemento que se resalta en la bandeja
const HERRAMIENTAS = {
  girar: { grupo: "organizar", ic: "rehacer", nom: "h_girar", el: "org-izq" },
  borrar: { grupo: "organizar", ic: "borrar", nom: "orgBorrar", el: "org-borrar" },
  reordenar: { grupo: "organizar", ic: "organizar", nom: "h_reordenar", el: "org-sube" },
  extraer: { grupo: "organizar", ic: "doc", nom: "orgExtraer", el: "org-extraer" },
  dividir: { grupo: "organizar", ic: "pagina", nom: "h_dividir", el: "org-div-rango" },
  tamano: { grupo: "organizar", ic: "pagina", nom: "h_tamano", el: "org-tam-btn" },
  blanco: { grupo: "organizar", ic: "pagina", nom: "orgBlanco", el: "org-blanco" },
  duplicar: { grupo: "organizar", ic: "doc", nom: "orgDuplicar", el: "org-duplicar" },
  invertir: { grupo: "organizar", ic: "organizar", nom: "orgInvertir", el: "org-invertir" },
  intercalar: { grupo: "organizar", ic: "organizar", nom: "orgIntercalar", el: "org-intercalar" },
  partir: { grupo: "organizar", ic: "pagina", nom: "h_partir", el: "org-partir-ancho" },
  recortar: { grupo: "organizar", ic: "doc", nom: "h_recortar", el: "org-recortar" },
  quitarblancos: { grupo: "organizar", ic: "pagina", nom: "hdQuitarBlancos", el: "org-quitar-blancos" },
  igualar: { grupo: "organizar", ic: "pagina", nom: "igTitulo", el: "org-igualar" },
  comparar: { grupo: "organizar", ic: "ver", nom: "cmpTitulo", el: "org-comparar" },
  datos: { grupo: "organizar", ic: "props", nom: "hdDatos", el: "org-datos" },
  indice: { grupo: "organizar", ic: "indice", nom: "hdIndice", el: "org-indice" },
  resaltar: { grupo: "anotar", ic: "resaltar", nom: "anH_resaltar", h: "resaltar" },
  subrayar: { grupo: "anotar", ic: "subrayar", nom: "anH_subrayar", h: "subrayar" },
  tachar: { grupo: "anotar", ic: "tachar", nom: "anH_tachar", h: "tachar" },
  dibujar: { grupo: "anotar", ic: "lapiz", nom: "anH_dibujar", h: "dibujar" },
  texto: { grupo: "anotar", ic: "textoan", nom: "anH_texto", h: "texto" },
  nota: { grupo: "anotar", ic: "notaan", nom: "anH_nota", h: "nota" },
  formas: { grupo: "anotar", ic: "rectan", nom: "h_formas", h: "rect" },
  enlace: { grupo: "anotar", ic: "enlace", nom: "anH_enlace", h: "enlace" },
  medir: { grupo: "anotar", ic: "medir", nom: "anH_medir", h: "medir" },
  editartexto: { grupo: "anotar", ic: "editartexto", nom: "anH_editartexto", h: "editartexto" },
  censurar: { grupo: "anotar", ic: "censurar", nom: "anH_censurar", h: "censurar" },
  ponerimg: { grupo: "anotar", ic: "ponerimg", nom: "piTitulo", vista: "imagen" },
  marcaagua: { grupo: "anotar", ic: "marcaagua", nom: "hdMarcaAgua", vista: "marca" },
  numeros: { grupo: "anotar", ic: "numeros", nom: "hdNumeros", vista: "numeros" },
  bates: { grupo: "anotar", ic: "bates", nom: "btTitulo", vista: "bates" },
  membrete: { grupo: "anotar", ic: "membrete", nom: "mbTitulo", vista: "membrete" },
  encabezado: { grupo: "anotar", ic: "encabezado", nom: "hdEncab", vista: "encabezado" },
  quitarmarca: { grupo: "anotar", ic: "quitarmarca", nom: "qmTitulo", vista: "quitarmarca" },
  quitaranot: { grupo: "anotar", ic: "quitaranot", nom: "hdQuitarAnot", el: "an-limpiar" },
  formulario: { grupo: "firmar", ic: "editar", nom: "h_formulario", el: "fir-form" },
  firmadigital: { grupo: "firmar", ic: "certificado", nom: "fdSeccion", el: "fir-digital" },
  limpiar: { grupo: "firmar", ic: "limpiar", nom: "lpTitulo", vista: "limpiar" },
  firma: { grupo: "firmar", ic: "firmar", nom: "h_firma", el: "fir-lienzo" },
  ponertexto: { grupo: "firmar", ic: "textoan", nom: "firPonerTexto", el: "fir-poner-texto" },
  fecha: { grupo: "firmar", ic: "pagina", nom: "h_fecha", el: "fir-fecha" },
  marcas: { grupo: "firmar", ic: "ver", nom: "h_marcas", el: "fir-si" },
  sellos: { grupo: "firmar", ic: "sello", nom: "hdSellos", vista: "sellos" },
  crearform: { grupo: "firmar", ic: "editar", nom: "cfHerr", vista: "crearform" },
  imagenes: { grupo: "convertir", ic: "imagen", nom: "cvImagenes", vista: "imagenes" },
  sacarimg: { grupo: "convertir", ic: "imagen", nom: "cvSacarImg", vista: "sacarimg" },
  reparar: { grupo: "convertir", ic: "reparar", nom: "rpHerr", vista: "reparar" },
  epub: { grupo: "convertir", ic: "epub", nom: "epHerr", vista: "epub" },
  extraertexto: { grupo: "convertir", ic: "doc", nom: "cvTexto", el: "cv-texto" },
  tablas: { grupo: "convertir", ic: "tabla", nom: "tbTitulo", vista: "tablas" },
  pdfa: { grupo: "convertir", ic: "pdfa", nom: "paTitulo", vista: "pdfa" },
  ocr: { grupo: "convertir", ic: "ocr", nom: "ocTitulo", vista: "ocr" },
  mejorarimg: { grupo: "convertir", ic: "mejorarimg", nom: "miTitulo", vista: "mejorarimg" },
  gris: { grupo: "convertir", ic: "ver", nom: "cvGris", el: "cv-gris" },
  colorletra: { grupo: "convertir", ic: "colorletra", nom: "clTitulo", vista: "colorletra" },
  comprimir: { grupo: "convertir", ic: "convertir", nom: "cvComprimir", vista: "comprimir" },
  unir: { grupo: "crear", ic: "organizar", nom: "unir" },
  imponer: { grupo: "convertir", ic: "organizar", nom: "imTitulo", vista: "imponer" },
  poster: { grupo: "convertir", ic: "poster", nom: "poTitulo", vista: "poster" },
  imgs: { grupo: "crear", ic: "imagen", nom: "deImagenes" },
  escanear: { grupo: "crear", ic: "escanear", nom: "escanear" }
};
if (Plataforma.puedeCifrar) HERRAMIENTAS.proteger = { grupo: "firmar", ic: "candado", nom: "prTitulo", vista: "proteger" };   // solo el PC sabe cifrar
const DEFECTO_USADAS = ["reordenar", "resaltar", "firma", "comprimir", "unir"];
const USOS_CLAVE = "nata.usos", SIN_GITHUB_CLAVE = "nata.inicio.sinGithub";
let panelDesplegado = false;
function leerUsos() { try { return JSON.parse(localStorage.getItem(USOS_CLAVE) || "{}") || {}; } catch (e) { return {}; } }
/** Apunta que se ha usado una herramienta (para «Herramientas más usadas»). No devuelve nada. */
function contarUso(id) {
  if (!HERRAMIENTAS[id]) return;
  const u = leerUsos(); u[id] = (u[id] || 0) + 1;
  try { localStorage.setItem(USOS_CLAVE, JSON.stringify(u)); } catch (e) { /* sin almacenamiento */ }
}
function masUsadas() {
  const u = leerUsos();
  const ids = Object.keys(u).filter(id => HERRAMIENTAS[id] && u[id] > 0).sort((a, b) => u[b] - u[a]).slice(0, 5);
  DEFECTO_USADAS.forEach(id => { if (ids.length < 5 && !ids.includes(id)) ids.push(id); });
  return ids;
}
/** Pulsar una herramienta en el inicio: Crear abre su pantalla; las demás piden un documento y abren su bandeja. */
async function usarHerramienta(id) {
  const h = HERRAMIENTAS[id]; if (!h) return;
  contarUso(id);
  if (id === "escanear") { escanearAbrir(); return; }
  if (h.grupo === "crear") { abrirCrear(id === "unir" ? "unir" : "imagenes"); return; }
  if (hayPestanas() && doc && !$("visor").hidden) { aplicarHerramienta(id); return; }   // PC con un documento a la vista: se usa en él
  await elegirYAbrir();   // si se cancela o falla, no se abre ningún documento
  if (!doc || $("visor").hidden) return;
  aplicarHerramienta(id);
}
/** Abre la bandeja de la herramienta en el documento que está a la vista. */
function aplicarHerramienta(id) {
  const h = HERRAMIENTAS[id]; if (!h) return;
  if (h.grupo === "anotar" && !h.vista && esAncho()) {   // PC: Anotar no tiene panel
    if (id === "quitaranot") quitarAnotaciones(); else if (window.usarDeFilaAnotar) usarDeFilaAnotar(h.h, true);   // el uso ya se ha contado
    return;
  }
  if (h.vista) { if (h.grupo === "convertir") cvVista = h.vista; else vistaGrupo[h.grupo] = h.vista; }   // se pone después de abrir, porque abrir el documento reinicia las vistas
  abrirGrupo(h.grupo, id);
}
/** Deja a la vista y resalta 1,5 s la herramienta elegida dentro de la bandeja. */
function destacarHerramienta(id) {
  const h = HERRAMIENTAS[id]; if (!h) return;
  const cont = $("caja-bandeja");
  const el = h.h ? cont.querySelector(`button[data-h="${h.h}"]`) : h.el ? $(h.el) : cont.querySelector(":scope > h2, .cv-sub, h3");   // en una subvista su nombre es ya el título de arriba
  if (!el) return;
  el.scrollIntoView({ block: "nearest" });
  el.classList.add("destacada"); setTimeout(() => el.classList.remove("destacada"), 1500);
}
function pintarInicioPc() {
  // panel de la izquierda: todas las herramientas (12 y «Ver más»)
  const ids = Object.keys(HERRAMIENTAS), vis = panelDesplegado ? ids : ids.slice(0, 12);
  $("listaherr").innerHTML = vis.map(id =>
    `<button class="hfila" data-id="${id}">${ic(HERRAMIENTAS[id].ic)}<span>${eh(t(HERRAMIENTAS[id].nom))}</span></button>`).join("");
  $("bvermas").textContent = t(panelDesplegado ? "verMenos" : "verMas");
  $("bvermas").hidden = ids.length <= 12;
  // herramientas más usadas + «Abrir archivo»
  $("hcards").innerHTML = masUsadas().map(id => {
    const h = HERRAMIENTAS[id];
    return `<button class="hcard" data-id="${id}">${ic(h.ic)}<b>${eh(t(h.nom))}</b><small>${eh(t(h.grupo))}</small><span class="usar">${eh(t("usarAhora"))}</span></button>`;
  }).join("") + `<button class="hcard habrir" id="babrir2">${ic("doc")}<b>${eh(t("abrirArchivo"))}</b></button>`;
  // móvil: las 4 más usadas, con el estilo de las tarjetas de «Crear»
  $("hmovil").innerHTML = masUsadas().slice(0, 4).map(id =>
    `<button class="tarjeta" data-id="${id}">${ic(HERRAMIENTAS[id].ic)}<span>${eh(t(HERRAMIENTAS[id].nom))}</span></button>`).join("");
  $("hmovil").querySelectorAll("button").forEach(b => { b.onclick = () => usarHerramienta(b.dataset.id); });
  document.querySelectorAll("#listaherr .hfila, #hcards .hcard[data-id]").forEach(b => { b.onclick = () => usarHerramienta(b.dataset.id); });
  $("babrir2").onclick = elegirYAbrir;
  $("bgh").textContent = t("ghBoton");
  let cerrada = false; try { cerrada = localStorage.getItem(SIN_GITHUB_CLAVE) === "si"; } catch (e) { /* sin almacenamiento */ }
  $("tgithub").hidden = cerrada;
}
// ---------------------------------------------------------------- arranque
function enlazar() {
  $("babrir").onclick = elegirYAbrir;
  $("bvermas").onclick = () => { panelDesplegado = !panelDesplegado; pintarInicioPc(); };
  $("bgh").onclick = () => Plataforma.abrirEnlace(URL_AUTOR);
  $("bgh-cerrar").onclick = () => { try { localStorage.setItem(SIN_GITHUB_CLAVE, "si"); } catch (e) { /* sin almacenamiento */ } $("tgithub").hidden = true; };
  $("blupa").onclick = () => { if ($("filtro").hidden) { $("filtro").hidden = false; $("blupa").classList.add("abierta"); $("ifiltro").focus(); } else cerrarFiltro(); };
  $("ifiltro").oninput = () => { filtroTexto = $("ifiltro").value; pintarRecientes(); };
  $("brueda").onclick = () => irAjustes();
  $("bunir").onclick = () => abrirCrear("unir");
  $("bimagenes").onclick = () => abrirCrear("imagenes");
  $("bescanear").onclick = () => escanearAbrir();
  $("escAtras").onclick = () => window.atras();
  $("crAtras").onclick = () => window.atras();
  $("aatras").onclick = () => window.atras();
  $("ajustes").onclick = e => { if (e.target === $("ajustes")) window.atras(); };   // tocar fuera de la ventana la cierra
  $("vatras").onclick = () => { if (!hayPestanas()) volverAlInicio(); else irAInicioPestana(); };
  $("vlupa").onclick = () => ($("vbuscar").hidden ? abrirBusqueda() : cerrarBusqueda());
  $("vmas").onclick = () => menuVisor($("vmas"));
  $("vq").oninput = () => { clearTimeout(tBuscar); tBuscar = setTimeout(lanzarBusqueda, 500); };
  $("vq").onkeydown = e => {
    if (e.key !== "Enter") return;
    clearTimeout(tBuscar);
    // Intro con lo mismo escrito: siguiente resultado; si se ha cambiado lo escrito (o el ajuste de buscar dentro de las
    // palabras), búsqueda nueva desde el primero. Antes seguía saltando por los resultados de la palabra anterior.
    pasoBusqueda(e.shiftKey);
  };
  $("vsig").onclick = () => pasoBusqueda(false);
  $("vant").onclick = () => pasoBusqueda(true);
  $("vcerrarb").onclick = cerrarBusqueda;
  $("zmas").onclick = () => Visor.zoomMas();
  $("zmenos").onclick = () => Visor.zoomMenos();
  $("ezoom").onclick = () => Visor.zoomA100();
  document.addEventListener("keydown", e => {
    if ($("visor").hidden || !$("ajustes").hidden) return;
    if (e.key === "F11" && AJ.f11 !== "ventana" && !e.ctrlKey && !e.metaKey && !e.altKey && !cierraMenu && !cierraDialogo && !cierraPaleta && !Presentacion.abierta()) { e.preventDefault(); pantallaCompletaVisor(!enCompleta); }
    else if (e.key === "F5" && !e.ctrlKey && !e.metaKey && !e.altKey && !cierraMenu && !cierraDialogo && !cierraPaleta) { e.preventDefault(); Presentacion.abrir(); }
    else if ((e.ctrlKey || e.metaKey) && e.key === "f") { e.preventDefault(); abrirBusqueda(); }
    else if ((e.ctrlKey || e.metaKey) && (e.key === "+" || e.key === "=")) { e.preventDefault(); Visor.zoomMas(); }
    else if ((e.ctrlKey || e.metaKey) && e.key === "-") { e.preventDefault(); Visor.zoomMenos(); }
    else if ((e.ctrlKey || e.metaKey) && e.key === "0") { e.preventDefault(); Visor.zoomA100(); }
  });
  // Ctrl+Z deshacer · Ctrl+Y o Ctrl+Mayús+Z rehacer · Ctrl+S guardar · Ctrl+Mayús+S guardar copia (Cmd en Mac).
  // Dentro de un cuadro de texto, Ctrl+Z/Y son los del propio cuadro. Con un menú o diálogo abierto no hacen nada.
  document.addEventListener("keydown", e => {
    if ($("visor").hidden || !$("ajustes").hidden || !(e.ctrlKey || e.metaKey) || e.altKey || cierraMenu || cierraDialogo || cierraPaleta) return;
    const k = e.key.toLowerCase(), el = e.target;
    const enTexto = el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    if (k === "s") { e.preventDefault(); if (e.shiftKey) { if (esPdf || sucio) guardarCopiaCambios(); } else if (sucio) guardarCambios(); else aviso(t("nadaGuardar")); }
    else if (enTexto) return;
    else if (k === "z" && !e.shiftKey) { e.preventDefault(); deshacerDoc(); }
    else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); rehacerDoc(); }
  });
  enlazarPestanas();
  let rafGrupos = 0;   // la fila de arriba cambia de ancho con la ventana (o al salir el visor): ¿caben los nombres?
  new ResizeObserver(() => { if (!rafGrupos) rafGrupos = requestAnimationFrame(() => { rafGrupos = 0; encajarGrupos(); }); }).observe($("grupos"));
  matchMedia(PC_MQ).addEventListener("change", () => Visor.relayout());
  // al irse la app a segundo plano o cerrarse la ventana, se apunta dónde estaba el documento
  document.addEventListener("visibilitychange", () => { if (document.hidden) { clearTimeout(tPos); guardarPosicion(); } });
  window.addEventListener("pagehide", () => { clearTimeout(tPos); guardarPosicion(); });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (AJ.tema === "sistema") aplicarAjustes(); });
}

/** «Nata PDF» junto al logo del inicio solo si cabe entero (letra grande de Android, pantallas estrechas); si no, solo el logo. */
function vigilarNombreApp() {
  const sp = $("nombreapp"); if (!sp) return;
  const h = sp.parentElement;
  const mirar = () => { sp.classList.remove("nocabe"); if (sp.getBoundingClientRect().right > h.getBoundingClientRect().right + 1) sp.classList.add("nocabe"); };
  new ResizeObserver(mirar).observe(h);
  if (document.fonts) document.fonts.ready.then(mirar);
}

async function iniciar() {
  cargarAjustes();
  vigilarNombreApp();
  Visor.iniciar({
    contenedor: $("area"), lienzo: $("lienzo"), miniaturas: $("minis"),
    alCambiar: { pagina: () => textoCabecera(), zoom: () => textoCabecera(), mover: guardarPosicionLuego, abierto: recarga => VisorPc.alAbrir(recarga),
      resultado: (k, n) => { $("vcuenta").textContent = t("resultados", k, n); } }
  });
  enlazar();
  VisorPc.iniciar();
  aplicarAjustes();
  mostrar("inicio");
  Visor.precalentar();   // pdf.js y su hilo listos con la app parada: el primer PDF abre antes
  // Android: si no se pudo copiar un archivo de otra app, el documento vuelve a su ref original
  window.addEventListener("nata-ref", e => { if (doc && doc.ref === e.detail.vieja) doc.ref = e.detail.nueva; });
  // archivo que llega con la app ya abierta (Android: «Abrir con»/compartir)
  let arrancada; colaFuera = new Promise(r => { arrancada = r; });   // lo que llegue de fuera espera a que termine el arranque
  Plataforma.alRecibirExterno(recibirDeFuera);
  try { await abrirAlArrancar(); } finally { arrancada(); }
}
async function abrirAlArrancar() {
  // 1.º el archivo que nos mandaron de fuera; 2.º «último documento» si así se ha elegido
  let fuera = null;
  try { fuera = await Plataforma.archivoInicial(); } catch (e) { fuera = null; }
  const restauradas = await restaurarPestanas();   // PC con «Volver a abrir las pestañas»: las de la vez anterior
  if (fuera) { await abrirDocumento(fuera.ref, fuera.nombre); return; }
  if (restauradas || (Plataforma.ventanaExtra && Plataforma.ventanaExtra())) return;   // «Nueva ventana»: vacía
  if (AJ.alAbrir === "ultimo") {
    await revisarRecientes();   // si el último ya no existe, no se intenta abrir
    const rec = await Plataforma.recientes();
    if (rec.length && (rec[0].ref != null)) await abrirDocumento(rec[0].ref, rec[0].nombre);
  }
}
iniciar();
