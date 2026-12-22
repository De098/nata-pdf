# Nata PDF

Lector y editor de PDF, libre (GPL-3.0), para Android y PC. Sin internet, sin cuentas, sin rastreo.

[![Descargar APK](https://img.shields.io/github/v/release/De098/nata-pdf?label=Descargar%20APK&logo=android&style=for-the-badge)](https://github.com/De098/nata-pdf/releases/latest)
[![Obtainium](https://img.shields.io/badge/Obtainium-actualizaciones%20autom%C3%A1ticas-5a4fcf?style=for-the-badge)](https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/De098/nata-pdf)

Descarga el `.apk` de la última versión (en **Assets**) y ábrelo en el móvil. Con [Obtainium](https://github.com/ImranR98/Obtainium)
se instala y se actualiza sola: pulsa el segundo botón desde el móvil o añade `https://github.com/De098/nata-pdf`.
Para el ordenador (Linux, Windows y Mac), los instaladores están en la misma página de la versión, en **Assets**.

**Versión 0.4:** visor con zoom, búsqueda y selección de texto; organizar páginas, anotar, firmar y rellenar formularios,
convertir y crear PDF, con deshacer y rehacer. Números de página, marca de agua, encabezado y pie, sellos, índice y datos
del documento editables. Crear formularios, comparar dos PDF, varias páginas por hoja y folleto. En el ordenador, contraseñas y pestañas para varios documentos.

**Idiomas:** castellano, inglés, francés, catalán, alemán, italiano y portugués, según el idioma del móvil o del ordenador
(gallego y euskera salen en castellano; cualquier otro, en inglés). Se puede cambiar en Ajustes.

## Estructura

- `web/`: el núcleo común (HTML/JS/CSS sin frameworks ni bundler). `plataforma.js` es la única capa que cambia por sistema.
  - `web/vendor/pdfjs/`: [pdf.js](https://github.com/mozilla/pdf.js) 4.10.38 (build *legacy*), Apache-2.0, con su `LICENSE`.
  - `web/vendor/pdf-lib/`: [pdf-lib](https://github.com/Hopding/pdf-lib), MIT, con su `LICENSE.md`.
  - `web/vendor/utif/`: [UTIF.js](https://github.com/photopea/UTIF.js) (lectura de TIFF), MIT, con su `LICENSE.txt`.
  - `web/vendor/pako/`: [pako](https://github.com/nodeca/pako) 2.1.0, solo `pako_inflate` (TIFF con Deflate), MIT y Zlib, con su `LICENSE.txt`.
  - Fuente Nunito (SIL OFL 1.1): `web/nunito-LICENCIA.txt`.
- `android/`: proyecto Gradle (Kotlin, WebView, sin AndroidX ni permiso de internet). Los assets salen de `../web`.
- `pc/`: Tauri 2 (`pc/src-tauri`), con `frontendDist = ../../web`.

## Probar en el navegador

Sirve `web/` con cualquier servidor estático (los módulos de pdf.js no funcionan con `file://`):

    cd web && python3 -m http.server 8000

## Compilar

- Android: `cd android && ./gradlew assembleRelease`
- PC: `cd pc && cargo tauri build` (con `cargo install tauri-cli`). Los iconos ya están en `pc/src-tauri/icons/`
  (sacados de `icon.svg`; para rehacerlos: `npx @tauri-apps/cli icon pc/src-tauri/icons/icon.png -o pc/src-tauri/icons`).

## Licencia

GPL-3.0-or-later (ver `LICENSE`). Librerías incluidas: pdf.js (Apache-2.0), pdf-lib, UTIF.js y pako (MIT; pako también Zlib), todas compatibles con la GPL-3.0.
