// Nata PDF: recetas de pasos. Una receta es una lista de herramientas con sus opciones (p. ej. «Quitar páginas en blanco → Pasar a
// blanco y negro → Comprimir → Contraseña») que se guarda con un nombre y se aplica al documento abierto con un toque.
// Va en un panel propio de la columna derecha (PC) y en el menú ⋮ (móvil): vale para cualquier documento, no para una página.
// Los pasos se hacen uno detrás de otro sobre los bytes y el resultado entra como UN cambio (deshacer lo quita entero). Los pasos
// «finales» (contraseña o firma digital) piden lo suyo al terminar y solo puede haber uno.
// Se carga después de convertir.js, paginas.js, limpiar.js, pdfa.js, proteger.js y firmadigital.js, y antes de app.js.
"use strict";

const Recetas = (() => {
  const CLAVE = "nata.recetas", CLAVE_EJEMPLO = "nata.recetas.ejemplo";
  // tipo → {nom: clave del texto, op: [campo, [valores]] (opcional), final: va al final y pide algo, pc: solo en el PC}
  const PASOS = {
    girar: { nom: "rcGirar", op: ["grados", ["90", "180", "270"]] },
    blancos: { nom: "hdQuitarBlancos" },
    gris: { nom: "cvGris" },
    comprimir: { nom: "cvComprimir", op: ["nivel", ["poco", "medio", "mucho"]] },
    numeros: { nom: "hdNumeros", op: ["pos", ["abajo-centro", "abajo-der", "arriba-der"]] },
    marca: { nom: "hdMarcaAgua", texto: true },
    quitaranot: { nom: "hdQuitarAnot" },
    limpiar: { nom: "lpTitulo" },
    pdfa: { nom: "paTitulo" },
    clave: { nom: "prTitulo", final: true, pc: true },
    firmar: { nom: "fdSeccion", final: true }
  };
  const disponible = tipo => !PASOS[tipo].pc || Plataforma.puedeCifrar;
  const textoOpcion = (tipo, v) => ({ grados: v + "°", nivel: { poco: t("rcPoco"), medio: t("rcMedio"), mucho: t("rcMucho") }[v],
    pos: { "abajo-centro": t("rcAbajoCentro"), "abajo-der": t("rcAbajoDer"), "arriba-der": t("rcArribaDer") }[v] })[PASOS[tipo].op[0]] || v;
  const nombrePaso = p => t(PASOS[p.tipo].nom) + (PASOS[p.tipo].op ? " (" + textoOpcion(p.tipo, p[PASOS[p.tipo].op[0]]) + ")" : "") + (PASOS[p.tipo].texto && p.texto ? " «" + p.texto + "»" : "");

  function leer() {
    let l;
    try { l = JSON.parse(localStorage.getItem(CLAVE) || "null"); } catch (e) { l = null; }
    if (!Array.isArray(l)) {
      l = [];
      if (!localStorage.getItem(CLAVE_EJEMPLO)) {   // la primera vez, una de ejemplo (se puede borrar)
        l.push({ id: "ej1", nombre: t("rcEjemplo"), pasos: [{ tipo: "limpiar" }, { tipo: "comprimir", nivel: "medio" }, { tipo: "pdfa" }] });
        try { localStorage.setItem(CLAVE_EJEMPLO, "1"); localStorage.setItem(CLAVE, JSON.stringify(l)); } catch (e) { /* nada */ }
      }
    }
    return l.filter(r => r && Array.isArray(r.pasos)).map(r => ({ ...r, pasos: r.pasos.filter(p => PASOS[p.tipo]) }));
  }
  function guardar(l) { try { localStorage.setItem(CLAVE, JSON.stringify(l)); } catch (e) { aviso(t("rcSinSitio")); } }

  // ---------------------------------------------------------------- hacer cada paso: bytes → bytes
  const N = (L, n) => L.PDFName.of(n);
  async function conDoc(bytes, fn, opcGuardar) {
    const L = await cargarPdfLib(), d = await L.PDFDocument.load(bytes, { updateMetadata: false });
    const r = await fn(d, L);
    if (r === false) return bytes;
    return await d.save(opcGuardar || {});
  }
  const HACER = {
    girar: (b, p) => conDoc(b, (d, L) => { d.getPages().forEach(pg => pg.setRotation(L.degrees(angPag(pg) + (+p.grados || 90)))); }),
    gris: b => conDoc(b, async (d, L) => { await recomprimirImagenes(L, d, { gris: true, lado: 4000, q: 0.85 }, t("cvGris")); await coloresAGris(L, d, t("cvGris")); }, { useObjectStreams: true }),
    comprimir: async (b, p) => {
      const nv = NIVELES[p.nivel] || NIVELES.medio;
      const s = await conDoc(b, async (d, L) => { await recomprimirImagenes(L, d, { gris: false, lado: nv.lado, q: nv.q }, t("cvComprimir")); }, { useObjectStreams: true });
      return s.length < b.length ? s : b;   // si no gana nada, se queda como estaba
    },
    numeros: (b, p) => conDoc(b, async (d, L) => {
      const font = await d.embedFont(L.StandardFonts.Helvetica), color = L.rgb(0, 0, 0), tam = 10;
      const [vert, hor] = (p.pos || "abajo-centro").split("-");
      d.getPages().forEach((pg, i) => {
        const { vw, vh } = conversorPagina(pg), txt = String(i + 1);
        const u = hor === "der" ? vw - MARGEN_PAG : vw / 2, v = vert === "arriba" ? MARGEN_PAG * 0.8 + tam * 0.5 : vh - MARGEN_PAG * 0.8 - tam * 0.5;
        textoVisto(pg, L, font, txt, tam, u, v, hor === "der" ? 1 : 0.5, 0, color);
      });
    }),
    marca: (b, p) => conDoc(b, async (d, L) => {
      const txt = limpiaLinea(p.texto || ""); if (!txt) return false;
      const font = await d.embedFont(L.StandardFonts.HelveticaBold);
      if (!admite(font, txt)) throw new Error("caracteres");
      d.getPages().forEach(pg => {
        const { vw, vh } = conversorPagina(pg); let size = 60;
        const max = 0.85 * Math.min(vw, vh) * Math.SQRT2, w = font.widthOfTextAtSize(txt, size);
        if (w > max) size = size * max / w;
        textoVisto(pg, L, font, txt, size, vw / 2, vh / 2, 0.5, 45, L.rgb(0.5, 0.5, 0.5), 0.3);
      });
    }),
    quitaranot: b => conDoc(b, (d, L) => {
      let n = 0;
      d.getPages().forEach(pg => {
        const arr = pg.node.lookupMaybe(N(L, "Annots"), L.PDFArray); if (!arr) return;
        for (let k = arr.size() - 1; k >= 0; k--) {
          const a = arr.lookupMaybe(k, L.PDFDict), st = a && a.lookupMaybe(N(L, "Subtype"), L.PDFName), sub = st ? st.decodeText() : "";
          if (sub === "Link" || sub === "Widget") continue;
          arr.remove(k); n++;
        }
        if (!arr.size()) pg.node.delete(N(L, "Annots"));
      });
      if (!n) return false;
    }),
    limpiar: b => conDoc(b, (d, L) => { Limpiar.limpiarDoc(L, d, Limpiar.OPC_DEF); }),
    pdfa: async b => (await PdfA.convertirAbierto(b)).bytes,
    blancos: async b => {
      const pd = await abrirBytesPdfjs(b.slice()), blancas = [];
      try {
        for (let i = 0; i < pd.numPages; i++) { const { cv } = await pintarPagina(pd, i, 36, false); if (paginaEnBlanco(cv)) blancas.push(i); soltar(cv); }
      } finally { pd.destroy(); }
      if (!blancas.length || blancas.length >= pd.numPages) return b;
      return conDoc(b, d => { blancas.slice().reverse().forEach(i => d.removePage(i)); });
    }
  };

  async function aplicar(r) {
    if (!Visor.abierto() || !esPdf) { aviso(t("orgSoloPdf")); return; }
    if (ocupadoCv || ocupadoOrg) return;
    if (!r.pasos.length) { aviso(t("rcVacia")); return; }
    const faltan = r.pasos.filter(p => !disponible(p.tipo));
    if (faltan.length) { aviso(t("rcSoloPc", t(PASOS[faltan[0].tipo].nom))); return; }
    if (window.FirmaDigital && FirmaDigital.tieneByteRange(bytesDoc)) {
      const q = await dialogo({ titulo: r.nombre, texto: t("lpFirmas"), botones: [{ texto: t("cancelar"), valor: null }, { texto: t("rcUsar"), valor: "ok", clase: "peligro" }] });
      if (q.boton !== "ok") return;
    }
    if (window.vaciarAnotar) await window.vaciarAnotar();
    const normales = r.pasos.filter(p => !PASOS[p.tipo].final), final = r.pasos.find(p => PASOS[p.tipo].final);
    let b = sucio ? await bytesCompactos(bytesDoc) : bytesDoc;
    if (normales.length) {
      ocupadoCv = true; ocupado(true);
      let i = 0;
      try {
        for (; i < normales.length; i++) {
          progreso(t("rcPaso", i + 1, normales.length, t(PASOS[normales[i].tipo].nom)));
          b = await HACER[normales[i].tipo](b, normales[i]);
        }
      } catch (e) { ocupadoCv = false; ocupado(false); aviso(e && e.message === "caracteres" ? t("firCaracteres") : t("rcError", t(PASOS[normales[i].tipo].nom))); return; }
      ocupadoCv = false; ocupado(false);
      contarUso("recetas");
      await aplicarSalida(b, t("rcHecha", r.nombre));
    }
    if (!final) return;
    if (final.tipo === "clave") {
      const c = await dialogo({ titulo: t("prTitulo"), texto: t("rcClaveTexto"), campo: { valor: "", tipo: "password", ojo: true },
        botones: [{ texto: t("cancelar"), valor: null }, { texto: t("prProteger"), valor: "ok", clase: "primario" }] });
      if (c.boton !== "ok" || !c.valor) return;
      await cambiarProteccion({ clave: c.valor, clave_dueno: c.valor,
        permisos: { imprimir: true, imprimir_bien: true, modificar: true, copiar: true, anotar: true, formularios: true, montar: true } });
      aviso(t("prSeGuardara"));
    } else if (final.tipo === "firmar") await FirmaDigital.empezar(false);
  }

  // ---------------------------------------------------------------- pantalla: lista y editor (en el panel o en la caja del móvil)
  let editando = null;   // {receta (copia), nueva}
  function pintar(cont) {
    if (editando) { pintarEditor(cont); return; }
    const l = leer();
    cont.innerHTML = `<p class="nota">${eh(t("rcAyuda"))}</p>` +
      (l.length ? l.map((r, k) => `<div class="rc-item"><b>${eh(r.nombre)}</b><small>${eh(r.pasos.map(nombrePaso).join(" → ") || t("rcVacia"))}</small>` +
        `<div class="org-fila"><button class="primario" data-usar="${k}">${eh(t("rcUsar"))}</button><button data-editar="${k}">${eh(t("rcEditar"))}</button>` +
        `<button class="peligro" data-borrar="${k}">${eh(t("borrar"))}</button></div></div>`).join("") : `<p class="nota">${eh(t("rcNinguna"))}</p>`) +
      `<div class="org-fila"><button id="rc-nueva">${eh(t("rcNueva"))}</button></div>`;
    // en el móvil la lista va en la ventanita de diálogo: se cierra antes, porque los avisos y preguntas usan esa misma ventanita
    const enVentana = () => !!cont.closest("#caja-dialogo");
    cont.querySelectorAll("[data-usar]").forEach(b => { b.onclick = () => { if (enVentana() && cerrarVentana) cerrarVentana(); aplicar(l[+b.dataset.usar]); }; });
    cont.querySelectorAll("[data-editar]").forEach(b => { b.onclick = () => { editando = { receta: JSON.parse(JSON.stringify(l[+b.dataset.editar])), k: +b.dataset.editar }; pintar(cont); }; });
    cont.querySelectorAll("[data-borrar]").forEach(b => {
      b.onclick = async () => {
        const r = l[+b.dataset.borrar], movil = enVentana();
        const q = await dialogo({ titulo: t("rcBorrarTitulo"), texto: t("rcBorrarTexto", r.nombre), botones: [{ texto: t("cancelar"), valor: null }, { texto: t("borrar"), valor: "ok", clase: "peligro" }] });
        if (q.boton === "ok") { l.splice(+b.dataset.borrar, 1); guardar(l); }
        if (movil) abrirCajaMovil(); else if (q.boton === "ok") pintar(cont);
      };
    });
    $("rc-nueva").onclick = () => { editando = { receta: { id: String(Date.now()), nombre: "", pasos: [] }, k: -1 }; pintar(cont); };
  }
  function pintarEditor(cont) {
    const r = editando.receta, hayFinal = r.pasos.some(p => PASOS[p.tipo].final);
    const opciones = Object.keys(PASOS).filter(disponible).filter(k => !(PASOS[k].final && hayFinal))
      .map(k => `<option value="${k}">${eh(t(PASOS[k].nom))}</option>`).join("");
    cont.innerHTML = `<label class="cv-campo"><span>${eh(t("rcNombre"))}</span><input class="texto" id="rc-nombre" type="text" value="${eh(r.nombre)}" placeholder="${eh(t("rcNombrePH"))}"></label>` +
      `<h3 class="cv-sub">${eh(t("rcPasos"))}</h3>` +
      (r.pasos.length ? `<ol class="rc-pasos">` + r.pasos.map((p, i) => {
        const def = PASOS[p.tipo];
        const op = def.op ? `<select data-op="${i}">${def.op[1].map(v => `<option value="${v}"${p[def.op[0]] === v ? " selected" : ""}>${eh(textoOpcion(p.tipo, v))}</option>`).join("")}</select>` : "";
        const tx = def.texto ? `<input class="texto" data-tx="${i}" type="text" value="${eh(p.texto || "")}" placeholder="${eh(t("hdTextoMarca"))}">` : "";
        return `<li><span>${eh(t(def.nom))}</span>${op}${tx}<span class="rc-botones">` +
          `<button data-sube="${i}" title="${eh(t("rcSubir"))}" aria-label="${eh(t("rcSubir"))}"${i === 0 || def.final ? " disabled" : ""}>▲</button>` +
          `<button data-baja="${i}" title="${eh(t("rcBajar"))}" aria-label="${eh(t("rcBajar"))}"${i === r.pasos.length - 1 || def.final || PASOS[r.pasos[i + 1].tipo].final ? " disabled" : ""}>▼</button>` +
          `<button data-quita="${i}" title="${eh(t("borrar"))}" aria-label="${eh(t("borrar"))}">✕</button></span></li>`;
      }).join("") + `</ol>` : `<p class="nota">${eh(t("rcSinPasos"))}</p>`) +
      `<div class="org-fila"><select id="rc-anadir"><option value="">${eh(t("rcAnadir"))}</option>${opciones}</select></div>` +
      (hayFinal ? `<p class="nota">${eh(t("rcNotaFinal"))}</p>` : "") +
      `<div class="org-fila"><button id="rc-cancelar">${eh(t("cancelar"))}</button><button id="rc-guardar" class="primario">${eh(t("rcGuardar"))}</button></div>`;
    $("rc-nombre").oninput = e => { r.nombre = e.target.value; };
    cont.querySelectorAll("[data-op]").forEach(s => { s.onchange = () => { const p = r.pasos[+s.dataset.op]; p[PASOS[p.tipo].op[0]] = s.value; }; });
    cont.querySelectorAll("[data-tx]").forEach(s => { s.oninput = () => { r.pasos[+s.dataset.tx].texto = s.value; }; });
    const mover = (i, j) => { const [p] = r.pasos.splice(i, 1); r.pasos.splice(j, 0, p); pintar(cont); };
    cont.querySelectorAll("[data-sube]").forEach(b => { b.onclick = () => mover(+b.dataset.sube, +b.dataset.sube - 1); });
    cont.querySelectorAll("[data-baja]").forEach(b => { b.onclick = () => mover(+b.dataset.baja, +b.dataset.baja + 1); });
    cont.querySelectorAll("[data-quita]").forEach(b => { b.onclick = () => { r.pasos.splice(+b.dataset.quita, 1); pintar(cont); }; });
    $("rc-anadir").onchange = e => {
      const tipo = e.target.value; if (!tipo) return;
      const p = { tipo }; if (PASOS[tipo].op) p[PASOS[tipo].op[0]] = PASOS[tipo].op[1][PASOS[tipo].op[0] === "nivel" ? 1 : 0];
      if (PASOS[tipo].final) r.pasos.push(p);
      else { const f = r.pasos.findIndex(x => PASOS[x.tipo].final); if (f >= 0) r.pasos.splice(f, 0, p); else r.pasos.push(p); }   // los finales siempre al final
      pintar(cont);
    };
    $("rc-cancelar").onclick = () => { editando = null; pintar(cont); };
    $("rc-guardar").onclick = () => {
      r.nombre = r.nombre.trim();
      if (!r.nombre) { aviso(t("rcFaltaNombre")); $("rc-nombre").focus(); return; }
      if (!r.pasos.length) { aviso(t("rcSinPasos")); return; }
      if (r.pasos.some(p => PASOS[p.tipo].texto && !limpiaLinea(p.texto || ""))) { aviso(t("hdFaltaTexto")); return; }
      const l = leer();
      if (editando.k >= 0 && editando.k < l.length) l[editando.k] = r; else l.push(r);
      guardar(l); editando = null; pintar(cont);
      aviso(t("rcGuardada"));
    };
  }
  /** Panel de la columna derecha (PC). */
  function pintarPanel(cont) { pintar(cont); }   // se rehace al cambiar el documento: lo que se está editando no se pierde
  /** Menú ⋮ del móvil: la misma lista en la caja de abajo. */
  let cerrarVentana = null;
  function abrirCajaMovil() { editando = null; abrirCaja(t("rcTitulo"), (c, cerrar) => { cerrarVentana = cerrar; pintar(c); }); }
  return { pintarPanel, abrirCajaMovil, aplicar, leer, PASOS };
})();
