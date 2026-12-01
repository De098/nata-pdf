// Nata PDF: pasar a PDF/A-2b (el formato de archivo que piden algunas sedes electrónicas). Va en la bandeja «Convertir» (vista «pdfa»)
// y se guarda como un PDF NUEVO («_pdfa»): el documento abierto no cambia.
// Lo que hace (sin rasterizar: el texto se sigue pudiendo buscar y copiar):
//  · perfil de color sRGB como «OutputIntent» (el perfil ICC se genera aquí, no hace falta ningún archivo),
//  · metadatos XMP con la marca PDF/A-2b, iguales que los del diccionario Info, e /ID en el trailer,
//  · fuera código JavaScript, acciones no permitidas, adjuntos y anotaciones de vídeo o sonido (limpiar.js),
//  · las fuentes que NO van dentro del PDF (Helvetica, Times, Courier, Arial…) se incrustan con las fuentes libres que ya trae
//    pdf.js (Liberation Sans y las de Foxit, de medidas iguales) y sus anchos se ponen según esas fuentes,
//  · anotaciones visibles al imprimir y con apariencia propia; sin «Interpolate», funciones de transferencia ni NeedAppearances.
// Lo que no se puede arreglar sin rasterizar (fuentes CID sin incrustar, colores CMYK sin perfil…) se avisa al terminar.
// Se carga después de convertir.js y limpiar.js y antes de app.js. convertirPdfA no toca la pantalla (se prueba en node).
"use strict";

const PdfA = (() => {
  // ---------------------------------------------------------------- perfil ICC sRGB (versión 2, matriz + curva gamma 2,2)
  function perfilSrgb() {
    const tags = [];
    const be32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    const s15 = v => be32(Math.round(v * 65536) >>> 0);
    const asc = s => [...s].map(c => c.charCodeAt(0));
    const xyz = (x, y, z) => [...asc("XYZ "), 0, 0, 0, 0, ...s15(x), ...s15(y), ...s15(z)];
    const desc = s => { const a = asc(s); return [...asc("desc"), 0, 0, 0, 0, ...be32(a.length + 1), ...a, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...new Array(67).fill(0)]; };
    const curva = [...asc("curv"), 0, 0, 0, 0, ...be32(1), 2, 0x33];   // gamma 2,2 (u8Fixed8: 2 + 51/256)
    tags.push(["desc", desc("sRGB IEC61966-2.1")], ["cprt", [...asc("text"), 0, 0, 0, 0, ...asc("Public Domain"), 0]],
      ["wtpt", xyz(0.9642, 1, 0.8249)], ["rXYZ", xyz(0.4360747, 0.2225045, 0.0139322)], ["gXYZ", xyz(0.3850649, 0.7168786, 0.0971045)],
      ["bXYZ", xyz(0.1430804, 0.0606169, 0.7141733)], ["rTRC", curva], ["gTRC", curva], ["bTRC", curva]);
    const cab = 128, tabla = 4 + tags.length * 12;
    let pos = cab + tabla; const datos = [], ent = [];
    const vistos = new Map();
    for (const [sig, d] of tags) {
      const clave = d.join(",");
      if (vistos.has(clave)) { ent.push([sig, ...vistos.get(clave)]); continue; }   // las tres curvas comparten datos
      while (pos % 4) { datos.push(0); pos++; }
      ent.push([sig, pos, d.length]); vistos.set(clave, [pos, d.length]);
      datos.push(...d); pos += d.length;
    }
    while (pos % 4) { datos.push(0); pos++; }
    const h = new Array(128).fill(0);
    const poner = (o, a) => a.forEach((b, i) => { h[o + i] = b; });
    poner(0, be32(pos)); poner(8, [2, 0x10, 0, 0]); poner(12, asc("mntr")); poner(16, asc("RGB ")); poner(20, asc("XYZ "));
    poner(24, [0x07, 0xEA, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0]);   // 2026-01-01 00:00:00
    poner(36, asc("acsp")); poner(68, [...s15(0.9642), ...s15(1), ...s15(0.8249)]);
    const t = [...be32(tags.length)];
    for (const [sig, o, n] of ent) t.push(...asc(sig), ...be32(o), ...be32(n));
    return new Uint8Array([...h, ...t, ...datos]);
  }

  // ---------------------------------------------------------------- XMP
  const escXml = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fechaXmp = f => f.toISOString().replace(/\.\d{3}Z$/, "Z");
  function xmp(m) {
    const alt = (tag, v) => v ? `<${tag}><rdf:Alt><rdf:li xml:lang="x-default">${escXml(v)}</rdf:li></rdf:Alt></${tag}>` : "";
    return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>\n<x:xmpmeta xmlns:x="adobe:ns:meta/">\n<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">\n` +
      `<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">\n` +
      `<pdfaid:part>2</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance>\n<dc:format>application/pdf</dc:format>\n` +
      alt("dc:title", m.titulo) + (m.autor ? `<dc:creator><rdf:Seq><rdf:li>${escXml(m.autor)}</rdf:li></rdf:Seq></dc:creator>` : "") + alt("dc:description", m.asunto) +
      (m.claves ? `<pdf:Keywords>${escXml(m.claves)}</pdf:Keywords>` : "") + `<pdf:Producer>${escXml(m.productor)}</pdf:Producer>` +
      (m.creador ? `<xmp:CreatorTool>${escXml(m.creador)}</xmp:CreatorTool>` : "") +
      `<xmp:CreateDate>${fechaXmp(m.creado)}</xmp:CreateDate><xmp:ModifyDate>${fechaXmp(m.cambiado)}</xmp:ModifyDate><xmp:MetadataDate>${fechaXmp(m.cambiado)}</xmp:MetadataDate>\n` +
      `</rdf:Description>\n</rdf:RDF>\n</x:xmpmeta>\n` + " ".repeat(1200) + `\n<?xpacket end="w"?>`;
  }

  // ---------------------------------------------------------------- fuentes
  const ARCHIVOS = {   // familia → [normal, negrita, cursiva, negrita cursiva] (carpeta standard_fonts de pdf.js)
    sans: ["LiberationSans-Regular.ttf", "LiberationSans-Bold.ttf", "LiberationSans-Italic.ttf", "LiberationSans-BoldItalic.ttf"],
    serif: ["FoxitSerif.pfb", "FoxitSerifBold.pfb", "FoxitSerifItalic.pfb", "FoxitSerifBoldItalic.pfb"],
    mono: ["FoxitFixed.pfb", "FoxitFixedBold.pfb", "FoxitFixedItalic.pfb", "FoxitFixedBoldItalic.pfb"],
    symbol: ["FoxitSymbol.pfb"], dingbats: ["FoxitDingbats.pfb"]
  };
  const METRICAS = {   // las de las 14 fuentes estándar (pdf-lib las trae): mismos anchos que las de arriba
    sans: ["Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique"],
    serif: ["Times-Roman", "Times-Bold", "Times-Italic", "Times-BoldItalic"],
    mono: ["Courier", "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique"],
    symbol: ["Symbol"], dingbats: ["ZapfDingbats"]
  };
  // donde las fuentes libres NO miden igual que las estándar (medido glifo a glifo con fontTools sobre los códigos WinAnsi):
  // los anchos del PDF tienen que ser los de la fuente que va dentro
  const LIB = { Ydieresis: 667, macron: 552, plusminus: 549, mu: 576, divide: 549 };
  const AJUSTE_ANCHOS = { "LiberationSans-Regular.ttf": LIB, "LiberationSans-Bold.ttf": LIB, "LiberationSans-Italic.ttf": LIB, "LiberationSans-BoldItalic.ttf": LIB,
    "FoxitSerif.pfb": { Euro: 722 }, "FoxitSerifBold.pfb": { Euro: 722 }, "FoxitSerifBoldItalic.pfb": { Euro: 667 } };
  /** Familia y estilo de un nombre de fuente (sin el prefijo de subconjunto «ABCDEF+»). null si no se reconoce ni se parece a nada. */
  function familiaDe(nombre) {
    const n = nombre.replace(/^[A-Z]{6}\+/, "").toLowerCase();
    let fam = "sans";
    if (/symbol/.test(n)) fam = "symbol";
    else if (/dingbat|zapf/.test(n)) fam = "dingbats";
    else if (/courier|mono|consol|fixed|typewriter/.test(n)) fam = "mono";
    else if (/times|serif|roman|georgia|garamond|book|cambria|palatino|minion|century/.test(n) && !/sans/.test(n)) fam = "serif";
    else if (/wingding|webding/.test(n)) return null;
    const negrita = /bold|black|heavy|semibold|demi/.test(n), cursiva = /italic|oblique|kursiv/.test(n);
    const k = fam === "symbol" || fam === "dingbats" ? 0 : (negrita ? 1 : 0) + (cursiva ? 2 : 0);
    return { fam, k };
  }
  /** PFB (por si algún día se usa uno) → {datos, l1, l2, l3} (las tres partes de un Type 1 seguidas, como las quiere /FontFile). */
  function partesPfb(b) {
    const partes = [];
    let i = 0;
    while (i + 6 <= b.length && b[i] === 0x80 && b[i + 1] !== 3) {
      const n = b[i + 2] | (b[i + 3] << 8) | (b[i + 4] << 16) | (b[i + 5] << 24);
      partes.push(b.subarray(i + 6, i + 6 + n)); i += 6 + n;
    }
    if (partes.length < 2) throw new Error("pfb");
    const ascii = partes[0], bin = partes.slice(1, -1), fin = partes.length > 2 ? partes[partes.length - 1] : new Uint8Array(0);
    const lb = bin.reduce((s, x) => s + x.length, 0), datos = new Uint8Array(ascii.length + lb + fin.length);
    datos.set(ascii, 0); let o = ascii.length; for (const x of bin) { datos.set(x, o); o += x.length; } datos.set(fin, o);
    return { datos, l1: ascii.length, l2: lb, l3: fin.length };
  }
  /** Código → nombre de glifo de una codificación de pdf-lib (WinAnsi, Symbol o ZapfDingbats). */
  function tablaCodigos(L, estandar) {
    const m = L.StandardFontEmbedder.for(estandar).encoding.unicodeMappings, t = {};
    for (const k of Object.keys(m)) { const [c, g] = m[k]; if (!(c in t)) t[c] = g; }
    return t;
  }
  // StandardEncoding solo difiere de WinAnsi en lo que se usa de verdad en el ASCII: comillas
  const DIF_STANDARD = { 39: "quoteright", 96: "quoteleft" };

  /** Incrusta las fuentes que no van dentro. Devuelve {incrustadas, sinArreglo: [nombres]}. leerFuente(archivo) → Uint8Array. */
  async function incrustarFuentes(L, d, leerFuente) {
    const N = n => L.PDFName.of(n), ctx = d.context;
    const nombreDe = (x, k) => { const v = x.lookupMaybe(N(k), L.PDFName); return v ? v.decodeText() : ""; };
    const cache = new Map();
    const archivo = async a => { if (!cache.has(a)) cache.set(a, await leerFuente(a)); return cache.get(a); };
    const ficheros = new Map(), cff = new Set();   // archivo → ref de su FontFile (una vez por documento); cff: van como FontFile3
    let incrustadas = 0; const sinArreglo = new Set();
    const tieneArchivo = fd => fd && (fd.has(N("FontFile")) || fd.has(N("FontFile2")) || fd.has(N("FontFile3")));
    for (const [, f] of ctx.enumerateIndirectObjects()) {
      if (!(f instanceof L.PDFDict) || nombreDe(f, "Type") !== "Font") continue;
      const sub = nombreDe(f, "Subtype"), base = nombreDe(f, "BaseFont");
      if (sub === "Type3") continue;
      if (sub === "Type0") {
        const desc = f.lookupMaybe(N("DescendantFonts"), L.PDFArray), cid = desc && desc.lookupMaybe(0, L.PDFDict);
        const fd = cid && cid.lookupMaybe(N("FontDescriptor"), L.PDFDict);
        if (!tieneArchivo(fd)) sinArreglo.add(base || "Type0");
        continue;
      }
      if (sub !== "Type1" && sub !== "TrueType" && sub !== "MMType1") continue;
      const fd0 = f.lookupMaybe(N("FontDescriptor"), L.PDFDict);
      if (tieneArchivo(fd0)) continue;
      const fam = familiaDe(base || "");
      if (!fam) { sinArreglo.add(base); continue; }
      const metr = METRICAS[fam.fam][fam.k], arch = ARCHIVOS[fam.fam][fam.k], emb = L.StandardFontEmbedder.for(metr), afm = emb.font;
      const simbolica = fam.fam === "symbol" || fam.fam === "dingbats";
      const tt = fam.fam === "sans";   // Liberation Sans es TrueType; las de Foxit, Type 1 en CFF
      // codificación → código a nombre de glifo
      let codigos;
      const enc = f.lookup(N("Encoding"));
      if (simbolica) codigos = tablaCodigos(L, metr);
      else {
        let baseEnc = enc instanceof L.PDFName ? enc.decodeText() : enc instanceof L.PDFDict ? nombreDe(enc, "BaseEncoding") : "";
        codigos = tablaCodigos(L, "Helvetica");   // WinAnsi
        if (!baseEnc) {
          if (tt) baseEnc = "WinAnsiEncoding";
          else Object.assign(codigos, DIF_STANDARD);
        }
        if (enc instanceof L.PDFDict) {
          const dif = enc.lookupMaybe(N("Differences"), L.PDFArray);
          if (dif) { let c = 0; for (let i = 0; i < dif.size(); i++) { const v = dif.lookup(i); if (v instanceof L.PDFNumber) c = v.asNumber(); else if (v instanceof L.PDFName) codigos[c++] = v.decodeText(); } }
          if (tt && !enc.has(N("BaseEncoding"))) enc.set(N("BaseEncoding"), N("WinAnsiEncoding"));
        } else if (tt) f.set(N("Encoding"), N(baseEnc === "MacRomanEncoding" ? "MacRomanEncoding" : "WinAnsiEncoding"));
      }
      // la fuente simbólica que se mete trae su propia tabla: se dice qué glifo es cada código por su nombre, así no depende de ella
      if (simbolica && !(enc instanceof L.PDFDict)) {
        const dif = []; let ult = -2;
        for (const c of Object.keys(codigos).map(Number).sort((a, b) => a - b)) { if (c !== ult + 1) dif.push(c); dif.push(N(codigos[c])); ult = c; }
        f.set(N("Encoding"), ctx.obj({ Type: "Encoding", Differences: dif }));
      }
      // anchos según la fuente que se mete
      const ajuste = AJUSTE_ANCHOS[arch] || {};
      const ancho = g => { if (!g) return 0; if (g in ajuste) return ajuste[g]; try { return afm.getWidthOfGlyph(g) || 0; } catch (e) { return 0; } };
      const ws = []; for (let c = 0; c <= 255; c++) ws.push(ancho(codigos[c]));
      f.set(N("FirstChar"), L.PDFNumber.of(0)); f.set(N("LastChar"), L.PDFNumber.of(255)); f.set(N("Widths"), ctx.obj(ws));
      // archivo de la fuente
      if (!ficheros.has(arch)) {
        const bytes = await archivo(arch);
        if (tt) ficheros.set(arch, ctx.register(ctx.flateStream(bytes, { Length1: bytes.length })));
        else if (bytes[0] === 0x80) { const p = partesPfb(bytes); ficheros.set(arch, ctx.register(ctx.flateStream(p.datos, { Length1: p.l1, Length2: p.l2, Length3: p.l3 }))); }
        else { ficheros.set(arch, ctx.register(ctx.flateStream(bytes, { Subtype: "Type1C" }))); cff.add(arch); }   // las de Foxit de pdf.js son CFF «desnudas»
      }
      const bb = afm.FontBBox, nombreLimpio = (base || metr).replace(/[^\x21-\x7E]|[()<>[\]{}/%#]/g, "");
      const flags = (simbolica ? 4 : 32) | (fam.fam === "mono" ? 1 : 0) | (fam.fam === "serif" ? 2 : 0) | (fam.k >= 2 ? 64 : 0);
      const fd = ctx.obj({ Type: "FontDescriptor", FontName: nombreLimpio, Flags: flags, FontBBox: bb, ItalicAngle: afm.ItalicAngle || 0,
        Ascent: afm.Ascender || bb[3], Descent: afm.Descender || bb[1], CapHeight: afm.CapHeight || bb[3], StemV: afm.StdVW || 80 });
      fd.set(N(tt ? "FontFile2" : cff.has(arch) ? "FontFile3" : "FontFile"), ficheros.get(arch));
      f.set(N("FontDescriptor"), ctx.register(fd));
      f.set(N("BaseFont"), N(nombreLimpio));
      if (tt && sub !== "TrueType") f.set(N("Subtype"), N("TrueType"));
      if (!tt && sub === "TrueType") f.set(N("Subtype"), N("Type1"));
      incrustadas++;
    }
    return { incrustadas, sinArreglo: [...sinArreglo] };
  }

  // ---------------------------------------------------------------- anotaciones y demás
  function arreglarAnotaciones(L, d) {
    const N = n => L.PDFName.of(n), ctx = d.context;
    for (const p of d.getPages()) {
      const arr = p.node.lookupMaybe(N("Annots"), L.PDFArray); if (!arr) continue;
      for (let k = 0; k < arr.size(); k++) {
        const a = arr.lookupMaybe(k, L.PDFDict); if (!a) continue;
        const sub = (a.lookupMaybe(N("Subtype"), L.PDFName) || N("")).decodeText();
        if (sub === "Popup") { a.delete(N("F")); continue; }
        const f = (a.lookupMaybe(N("F"), L.PDFNumber) || L.PDFNumber.of(0)).asNumber();
        a.set(N("F"), L.PDFNumber.of((f & ~(1 | 2 | 32)) | 4));   // se imprime; ni oculta ni invisible
        if (a.has(N("CA")) && sub === "Link") a.delete(N("CA"));
        if (sub === "Link") continue;
        const ap = a.lookupMaybe(N("AP"), L.PDFDict);
        if (ap && ap.has(N("N"))) {
          // solo se admite /N (y en casillas de formulario un diccionario de estados): fuera /D y /R
          ap.delete(N("D")); ap.delete(N("R"));
          continue;
        }
        const r = a.lookupMaybe(N("Rect"), L.PDFArray), v = r ? r.asArray().map(x => x.asNumber()) : [0, 0, 0, 0];
        const w = Math.abs(v[2] - v[0]), h = Math.abs(v[3] - v[1]);
        // sin apariencia: la nota (Text) se dibuja como un cuadradito amarillo; lo demás, vacío (los visores lo pintaban por su cuenta)
        const cont = sub === "Text" ? `q 1 0.84 0.31 rg 0.55 0.45 0.1 RG 0.8 w 0.4 0.4 ${(Math.max(w, 1) - 0.8).toFixed(2)} ${(Math.max(h, 1) - 0.8).toFixed(2)} re B Q` : "";
        const st = ctx.register(ctx.stream(cont, { Type: "XObject", Subtype: "Form", BBox: [0, 0, w, h] }));
        a.set(N("AP"), ctx.obj({ N: st }));
      }
    }
    const af = d.catalog.lookupMaybe(N("AcroForm"), L.PDFDict);
    if (af && af.has(N("NeedAppearances"))) af.delete(N("NeedAppearances"));
  }
  function arreglarObjetos(L, d) {
    const N = n => L.PDFName.of(n), ctx = d.context;
    for (const [, o] of ctx.enumerateIndirectObjects()) {
      const x = o instanceof L.PDFDict ? o : o && o.dict instanceof L.PDFDict ? o.dict : null;
      if (!x) continue;
      const tipo = (x.lookupMaybe(N("Subtype"), L.PDFName) || N("")).decodeText();
      if (tipo === "Image") { if (x.has(N("Interpolate"))) x.delete(N("Interpolate")); x.delete(N("Alternates")); x.delete(N("OPI")); }
      if (tipo === "Form") { x.delete(N("OPI")); x.delete(N("PS")); }
      if ((x.lookupMaybe(N("Type"), L.PDFName) || N("")).decodeText() === "ExtGState") {
        x.delete(N("TR"));
        if (x.has(N("TR2"))) x.set(N("TR2"), N("Default"));
        if (x.has(N("HTP"))) x.delete(N("HTP"));
      }
    }
    // capas: cada configuración necesita nombre y sin /AS
    const oc = d.catalog.lookupMaybe(N("OCProperties"), L.PDFDict);
    if (oc) {
      const cfgs = [oc.lookupMaybe(N("D"), L.PDFDict)];
      const otras = oc.lookupMaybe(N("Configs"), L.PDFArray);
      if (otras) for (let i = 0; i < otras.size(); i++) cfgs.push(otras.lookupMaybe(i, L.PDFDict));
      cfgs.filter(Boolean).forEach((c, i) => { if (!c.has(N("Name"))) c.set(N("Name"), L.PDFString.of(i ? "Config " + i : "Default")); c.delete(N("AS")); });
    }
    d.catalog.delete(N("AA"));
    for (const p of d.getPages()) p.node.delete(N("AA"));
  }

  /** ¿Se pinta con CMYK o colores separados sin perfil? Búsqueda aproximada en recursos y contenido: solo para avisar. */
  function usaCmyk(L, d) {
    const N = n => L.PDFName.of(n);
    for (const [, o] of d.context.enumerateIndirectObjects()) {
      const x = o && o.dict instanceof L.PDFDict ? o.dict : null;
      if (x && (x.lookupMaybe(N("Subtype"), L.PDFName) || N("")).decodeText() === "Image") {
        const cs = x.lookup(N("ColorSpace"));
        if (cs instanceof L.PDFName && cs.decodeText() === "DeviceCMYK") return true;
      }
    }
    return false;
  }

  /**
   * bytes → {bytes, avisos:{fuentes:[...], cmyk:bool, firmas:bool}}. o: {leerFuente(archivo), productor}
   */
  async function convertirPdfA(L, bytes, o) {
    const d = await L.PDFDocument.load(bytes, { updateMetadata: false });
    const N = n => L.PDFName.of(n), ctx = d.context, cat = d.catalog;
    const avisos = { fuentes: [], cmyk: false };
    Limpiar.limpiarDoc(L, d, { js: true, adjuntos: true, paraPdfA: true });
    arreglarObjetos(L, d);
    arreglarAnotaciones(L, d);
    const f = await incrustarFuentes(L, d, o.leerFuente);
    avisos.fuentes = f.sinArreglo; avisos.incrustadas = f.incrustadas;
    avisos.cmyk = usaCmyk(L, d);
    // perfil de color
    const icc = ctx.register(ctx.flateStream(perfilSrgb(), { N: 3 }));
    const intento = ctx.obj({ Type: "OutputIntent", S: "GTS_PDFA1", DestOutputProfile: icc });
    intento.set(N("OutputConditionIdentifier"), L.PDFString.of("sRGB IEC61966-2.1"));
    intento.set(N("Info"), L.PDFString.of("sRGB IEC61966-2.1"));
    cat.set(N("OutputIntents"), ctx.obj([ctx.register(intento)]));
    // metadatos: Info y XMP con lo mismo
    const leer = fn => { try { return d[fn]() || ""; } catch (e) { return ""; } };
    const ahora = new Date(); let creado = ahora;
    try { creado = d.getCreationDate() || ahora; } catch (e) { creado = ahora; }
    const m = { titulo: leer("getTitle"), autor: leer("getAuthor"), asunto: leer("getSubject"), claves: leer("getKeywords"), creador: leer("getCreator"),
      productor: o.productor || "Nata PDF", creado, cambiado: ahora };
    const info = ctx.obj({});
    const txt = s => L.PDFHexString.fromText(s);
    if (m.titulo) info.set(N("Title"), txt(m.titulo));
    if (m.autor) info.set(N("Author"), txt(m.autor));
    if (m.asunto) info.set(N("Subject"), txt(m.asunto));
    if (m.claves) info.set(N("Keywords"), txt(m.claves));
    if (m.creador) info.set(N("Creator"), txt(m.creador));
    info.set(N("Producer"), txt(m.productor));
    info.set(N("CreationDate"), L.PDFString.fromDate(m.creado)); info.set(N("ModDate"), L.PDFString.fromDate(m.cambiado));
    ctx.trailerInfo.Info = ctx.register(info);
    const meta = ctx.stream(new TextEncoder().encode(xmp(m)), { Type: "Metadata", Subtype: "XML" });
    cat.set(N("Metadata"), ctx.register(meta));
    // identificador del archivo
    const id = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("");
    ctx.trailerInfo.ID = ctx.obj([L.PDFHexString.of(id), L.PDFHexString.of(id)]);
    const salida = await d.save({ useObjectStreams: false, updateFieldAppearances: false });
    return { bytes: salida, avisos };
  }

  // ---------------------------------------------------------------- pantalla (vista «pdfa» de Convertir)
  function formulario(c) {
    botonVolverCv(c);
    const firmado = window.FirmaDigital && FirmaDigital.tieneByteRange(bytesDoc);
    c.insertAdjacentHTML("beforeend", `<h3 class="cv-sub">${eh(t("paTitulo"))}</h3><p class="nota">${eh(t("paAyuda"))}</p>` +
      (firmado ? `<p class="nota">${eh(t("paFirmado"))}</p>` : "") + (proteccion ? `<p class="nota">${eh(t("paClave"))}</p>` : "") +
      `<div class="org-fila"><button id="pa-ir" class="primario">${eh(t("cvCrear"))}</button></div>`);
    $("pa-ir").onclick = () => { contarUso("pdfa"); crear(); };
  }
  const leerFuenteWeb = async a => new Uint8Array(await (await fetch("vendor/pdfjs/standard_fonts/" + a)).arrayBuffer());

  /** Convierte el documento abierto y lo devuelve (para las recetas) sin guardar: {bytes, avisos}. */
  async function convertirAbierto(bytes) {
    const L = await cargarPdfLib();
    return await convertirPdfA(L, bytes, { leerFuente: leerFuenteWeb, productor: "Nata PDF" });
  }
  function textoAvisos(av) {
    const l = [];
    if (av.fuentes.length) l.push(t("paSinFuentes", av.fuentes.slice(0, 4).join(", ") + (av.fuentes.length > 4 ? "…" : "")));
    if (av.cmyk) l.push(t("paCmyk"));
    return l.join(" ");
  }
  async function crear() {
    if (!Visor.abierto() || !esPdf || ocupadoCv || ocupadoOrg) return;
    ocupadoCv = true; ocupado(true);
    try {
      const base = sucio ? await bytesCompactos(bytesDoc) : bytesDoc;
      const r = await convertirAbierto(base.slice());
      ocupado(false);
      const ref = await Plataforma.guardarComo(nombreBase() + "_pdfa.pdf", r.bytes, "pdf");
      if (!ref && Plataforma.nombre !== "web") return;
      const extra = textoAvisos(r.avisos);
      await dialogo({ titulo: t("paHechoTitulo"), texto: extra ? t("paHechoAviso", extra) : t("paHecho"), botones: [{ texto: t("aceptar"), valor: "ok", clase: "primario" }] });
    } catch (e) { aviso(t("cvError")); }
    finally { ocupadoCv = false; ocupado(false); }
  }
  return { perfilSrgb, convertirPdfA, convertirAbierto, textoAvisos, formulario, familiaDe };
})();
if (typeof module !== "undefined") module.exports = PdfA;
