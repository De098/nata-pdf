# Nata PDF

Lector y editor de PDF, libre (GPL-3.0), para Android y PC. Sin internet, sin cuentas, sin rastreo.

**Versión 0.1 (base):** abrir PDF e imágenes, recientes, visor con zoom, búsqueda y selección de texto, ajustes.
Las herramientas (organizar, anotar, firmar y rellenar, convertir) llegarán en las próximas versiones.

**Idiomas:** castellano, inglés, francés, catalán, alemán, italiano y portugués, según el idioma del móvil o del ordenador
(gallego y euskera salen en castellano; cualquier otro, en inglés). Se puede cambiar en Ajustes.

## Estructura

- `web/`: el núcleo común (HTML/JS/CSS sin frameworks ni bundler). `plataforma.js` es la única capa que cambia por sistema.
  - `web/vendor/pdfjs/`: [pdf.js](https://github.com/mozilla/pdf.js) 4.10.38 (build *legacy*), Apache-2.0, con su `LICENSE`.
  - `web/vendor/pdf-lib/`: [pdf-lib](https://github.com/Hopding/pdf-lib), MIT, con su `LICENSE.md`.
  - `web/vendor/utif/`: [UTIF.js](https://github.com/photopea/UTIF.js) (lectura de TIFF), MIT, con su `LICENSE.txt`.
  - `web/vendor/forge/`: [node-forge](https://github.com/digitalbazaar/forge) 1.4.4 (certificados .p12 y firma digital), BSD-3-Clause, con su `LICENSE`.
  - `web/vendor/pako/`: [pako](https://github.com/nodeca/pako) 2.1.0, solo `pako_inflate` (TIFF con Deflate), MIT y Zlib, con su `LICENSE.txt`.
  - `web/vendor/tesseract/`: [Tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0 con [tesseract.js-core](https://github.com/naptha/tesseract.js-core) (núcleo wasm normal y SIMD) y los modelos de español ([tessdata_best](https://github.com/tesseract-ocr/tessdata_best), en enteros, y tessdata_fast) e inglés ([tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast)) (reconocer texto sin internet), Apache-2.0, con sus `LICENSE`.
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

GPL-3.0-or-later (ver `LICENSE`). Librerías incluidas: pdf.js y Tesseract.js (Apache-2.0), pdf-lib, UTIF.js y pako (MIT; pako también Zlib), node-forge (BSD-3-Clause), todas compatibles con la GPL-3.0.
