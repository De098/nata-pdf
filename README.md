# Nata PDF

Lector y editor de PDF, libre (GPL-3.0), para Android y PC. Sin internet, sin cuentas, sin rastreo.

**Versión 0.2:** visor con zoom, búsqueda y selección de texto; organizar páginas, anotar, firmar y rellenar formularios,
convertir y crear PDF, con deshacer y rehacer. En el ordenador, pestañas para varios documentos.

**Idiomas:** castellano, inglés, francés, catalán, alemán, italiano y portugués, según el idioma del móvil o del ordenador
(gallego y euskera salen en castellano; cualquier otro, en inglés). Se puede cambiar en Ajustes.

## Estructura

- `web/`: el núcleo común (HTML/JS/CSS sin frameworks ni bundler). `plataforma.js` es la única capa que cambia por sistema.
  - `web/vendor/pdfjs/`: [pdf.js](https://github.com/mozilla/pdf.js) 4.10.38 (build *legacy*), Apache-2.0, con su `LICENSE`.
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

GPL-3.0-or-later (ver `LICENSE`). pdf.js: Apache-2.0.
