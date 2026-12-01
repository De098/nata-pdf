// Nata PDF: firma digital con certificado (.p12 / .pfx, p. ej. el de la FNMT) y comprobación de las firmas de un PDF.
// · Firmar: va en la bandeja «Firmar» (sección «Firma digital»). La firma es PAdES básica (SubFilter ETSI.CAdES.detached, SHA-256,
//   con el atributo signing-certificate-v2), la que aceptan Autofirma, Acrobat y las sedes electrónicas. Se AÑADE al final del PDF
//   (actualización incremental, guardarIncremental de organizar.js): lo de antes no se toca, así que las firmas que ya tuviera siguen valiendo.
//   El resultado se guarda como un PDF nuevo («_firmado»): el documento abierto no cambia.
// · Comprobar: panel «Firmas» de la columna derecha (PC) y del menú ⋮ (móvil). Mira que lo firmado no haya cambiado (resumen y firma
//   RSA) y enseña quién firmó, con qué certificado y cuándo. No consulta en internet si el certificado está revocado.
// Usa node-forge (BSD, vendor/forge), que se carga SOLO la primera vez que hace falta. Se carga después de organizar.js y firmar.js
// y antes de app.js. Las funciones del medio (firmarBytes, leerFirmas, cmsFirmado) no tocan la pantalla para poder probarlas en node.
"use strict";

const FirmaDigital = (() => {
  const TAM_FIRMA = 16384;                // bytes reservados para la firma (certificado + cadena caben de sobra)
  const CLAVE_CERT = "nata.certificado";  // {nombre, b64}: el .p12 recordado (cifrado con su contraseña; la contraseña NUNCA se guarda)
  const TIPOS_P12 = ["application/x-pkcs12", "application/pkcs12", "application/x-pkcs12-certificate", "application/octet-stream"];   // octet-stream: algunos exploradores de Android no reconocen el .p12 (lo que no sea un certificado se rechaza al leerlo)
  const OID = {
    data: "1.2.840.113549.1.7.1", signedData: "1.2.840.113549.1.7.2", contentType: "1.2.840.113549.1.9.3", messageDigest: "1.2.840.113549.1.9.4",
    signingTime: "1.2.840.113549.1.9.5", sigCertV2: "1.2.840.113549.1.9.16.2.47", rsa: "1.2.840.113549.1.1.1",
    sha1: "1.3.14.3.2.26", sha256: "2.16.840.1.101.3.4.2.1", sha384: "2.16.840.1.101.3.4.2.2", sha512: "2.16.840.1.101.3.4.2.3",
    sha1Rsa: "1.2.840.113549.1.1.5", sha256Rsa: "1.2.840.113549.1.1.11", sha384Rsa: "1.2.840.113549.1.1.12", sha512Rsa: "1.2.840.113549.1.1.13"
  };
  const MD_DE = { [OID.sha1]: "sha1", [OID.sha256]: "sha256", [OID.sha384]: "sha384", [OID.sha512]: "sha512",
    [OID.sha1Rsa]: "sha1", [OID.sha256Rsa]: "sha256", [OID.sha384Rsa]: "sha384", [OID.sha512Rsa]: "sha512" };

  // ---------------------------------------------------------------- forge
  let promesaForge = null;
  function cargarForge() {
    if (typeof window === "undefined") return Promise.resolve(globalThis.forge);
    if (window.forge && window.forge.pkcs12) return Promise.resolve(window.forge);
    if (promesaForge) return promesaForge;
    promesaForge = new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = "vendor/forge/forge.min.js";
      s.onload = () => ok(window.forge);
      s.onerror = () => { promesaForge = null; no(new Error("forge")); };
      document.head.appendChild(s);
    });
    return promesaForge;
  }
  const aBin = u => { let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return s; };
  const deBin = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };

  /** Resumen de varios trozos de bytes. Con WebCrypto si lo hay (mucho más rápido con PDF grandes); si no, con forge. */
  async function resumen(F, alg, trozos) {
    const sub = globalThis.crypto && globalThis.crypto.subtle;
    const nombre = { sha1: "SHA-1", sha256: "SHA-256", sha384: "SHA-384", sha512: "SHA-512" }[alg];
    if (sub && nombre) {
      try {
        const n = trozos.reduce((s, t) => s + t.length, 0), u = new Uint8Array(n);
        let o = 0; for (const t of trozos) { u.set(t, o); o += t.length; }
        return aBin(new Uint8Array(await sub.digest(nombre, u)));
      } catch (e) { /* sigue con forge */ }
    }
    const md = F.md[alg].create();
    for (const t of trozos) for (let i = 0; i < t.length; i += 65536) md.update(aBin(t.subarray(i, i + 65536)));
    return md.digest().getBytes();
  }

  // ---------------------------------------------------------------- certificado
  const campoDN = (dn, k) => { try { const f = dn.getField(k); return f ? String(f.value) : ""; } catch (e) { return ""; } };
  /** Nombre legible de un DN: CN, o «nombre apellidos», u O. Los certificados de la FNMT llevan «APELLIDOS NOMBRE - DNI» en el CN. */
  const nombreDN = dn => campoDN(dn, "CN") || [campoDN(dn, "GN"), campoDN(dn, "SN")].filter(Boolean).join(" ") || campoDN(dn, "O") || "—";

  /** Lee un .p12. Errores (Error.message): "claveMala", "sinClave" (no trae clave privada), "noRsa", "danado". */
  async function leerP12(bytes, clave) {
    const F = await cargarForge();
    let p12;
    try { p12 = F.pkcs12.pkcs12FromAsn1(F.asn1.fromDer(aBin(bytes)), clave); }
    catch (e) {
      const m = String(e && e.message || "");
      // contraseña mala: forge lo dice al comprobar el MAC; sin MAC, al descifrar sale basura que no se puede leer
      throw new Error(/password|MAC|decrypt|Invalid|Too few bytes|Unparsed|length/i.test(m) ? "claveMala" : "danado");
    }
    const bolsa = (tipo) => { const r = p12.getBags({ bagType: tipo }); return r[tipo] || []; };
    const claves = [...bolsa(F.pki.oids.pkcs8ShroudedKeyBag), ...bolsa(F.pki.oids.keyBag)].filter(b => b.key);
    const certs = bolsa(F.pki.oids.certBag).filter(b => b.cert).map(b => b.cert);
    if (!claves.length || !certs.length) {
      if (bolsa(F.pki.oids.pkcs8ShroudedKeyBag).length || bolsa(F.pki.oids.certBag).some(b => !b.cert)) throw new Error("noRsa");   // forge solo entiende RSA
      throw new Error("sinClave");
    }
    // el certificado del firmante es el que va con la clave (mismo módulo RSA)
    let k = null, cert = null;
    for (const b of claves) {
      const c = certs.find(x => x.publicKey && x.publicKey.n && b.key.n && x.publicKey.n.equals(b.key.n));
      if (c) { k = b.key; cert = c; break; }
    }
    if (!cert) throw new Error("sinClave");
    const cadena = [cert, ...certs.filter(c => c !== cert)];
    return { clave: k, cert, cadena, nombre: nombreDN(cert.subject), emisor: nombreDN(cert.issuer),
      desde: cert.validity.notBefore, hasta: cert.validity.notAfter };
  }

  // ---------------------------------------------------------------- CMS (PKCS#7) de la firma
  /** CMS SignedData separado (sin el contenido) de un resumen SHA-256 ya calculado. Devuelve los bytes DER (cadena binaria). */
  async function cmsFirmado(F, firmante, resumenBin) {
    const A = F.asn1, T = A.Type, U = A.Class.UNIVERSAL, C = A.Class.CONTEXT_SPECIFIC;
    const oid = o => A.create(U, T.OID, false, A.oidToDer(o).getBytes());
    const seq = a => A.create(U, T.SEQUENCE, true, a), set = a => A.create(U, T.SET, true, a);
    const oct = s => A.create(U, T.OCTETSTRING, false, s), entero = n => A.create(U, T.INTEGER, false, String.fromCharCode(n));
    const alg = o => seq([oid(o), A.create(U, T.NULL, false, "")]);
    const certAsn = F.pki.certificateToAsn1(firmante.cert), certDer = A.toDer(certAsn).getBytes();
    const tbs = certAsn.value[0].value, d = tbs[0].tagClass === C ? 1 : 0;   // con versión explícita delante, todo va un puesto más allá
    const serie = tbs[d], emisor = tbs[d + 2];
    const hashCert = await resumen(F, "sha256", [deBin(certDer)]);
    // signing-certificate-v2 (lo pide PAdES): resumen SHA-256 del certificado + emisor y número de serie
    const essId = seq([oct(hashCert), seq([seq([A.create(C, 4, true, [emisor])]), serie])]);
    const atributos = [
      seq([oid(OID.contentType), set([oid(OID.data)])]),
      seq([oid(OID.messageDigest), set([oct(resumenBin)])]),
      seq([oid(OID.sigCertV2), set([seq([seq([essId])])])])
    ];
    // DER: un SET OF va ordenado por su codificación
    const der = atributos.map(a => A.toDer(a).getBytes()).sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
    const cuerpo = der.join(""), largo = cuerpo.length;
    const lenBytes = largo < 128 ? String.fromCharCode(largo) : (() => { let h = ""; let n = largo; while (n) { h = String.fromCharCode(n & 255) + h; n >>>= 8; } return String.fromCharCode(0x80 | h.length) + h; })();
    const aFirmar = "\x31" + lenBytes + cuerpo;   // lo que se firma: los atributos como SET (etiqueta 0x31)
    const md = F.md.sha256.create(); md.update(aFirmar);
    const firma = firmante.clave.sign(md);
    const attrsImpl = A.create(C, 0, true, der.map(x => A.fromDer(x)));   // [0] IMPLICIT en el SignerInfo
    const signerInfo = seq([entero(1), seq([emisor, serie]), alg(OID.sha256), attrsImpl, alg(OID.rsa), oct(firma)]);
    const certs = A.create(C, 0, true, firmante.cadena.map(c => F.pki.certificateToAsn1(c)));
    const sd = seq([entero(1), set([alg(OID.sha256)]), seq([oid(OID.data)]), certs, set([signerInfo])]);
    return A.toDer(seq([oid(OID.signedData), A.create(C, 0, true, [sd])])).getBytes();
  }

  // ---------------------------------------------------------------- firmar el PDF
  /** Texto en WinAnsi para una cadena literal de PDF (lo que no cabe, «?»). */
  function literalWinAnsi(s) {
    const ESP = { 0x20AC: 128, 0x2018: 145, 0x2019: 146, 0x201C: 147, 0x201D: 148, 0x2013: 150, 0x2014: 151 };
    let r = "(";
    for (const ch of String(s)) {
      const c = ch.codePointAt(0), b = c < 256 && (c >= 32 && c < 127 || c >= 160) ? c : ESP[c] || 63;
      r += b === 40 || b === 41 || b === 92 ? "\\" + String.fromCharCode(b) : b < 127 ? String.fromCharCode(b) : "\\" + b.toString(8).padStart(3, "0");
    }
    return r + ")";
  }
  const anchoAprox = (s, tam) => String(s).length * tam * 0.52;   // Helvetica: media de anchos, basta para encoger el texto si no cabe

  /** Apariencia del sello visible: recuadro fino con «Firmado digitalmente por», el nombre y la fecha. */
  function aparienciaSello(L, ctx, w, h, lineas) {
    const tam0 = Math.min(h / (lineas.length * 1.35 + 0.6), 11);
    let tam = tam0; for (const l of lineas) { const a = anchoAprox(l, tam); if (a > w - 8) tam = Math.min(tam, tam * (w - 8) / a); }
    let s = `q 0.16 0.42 0.62 RG 0.8 w 0.4 0.4 ${(w - 0.8).toFixed(2)} ${(h - 0.8).toFixed(2)} re S Q\nBT 0.1 0.1 0.12 rg\n`;
    const salto = tam * 1.3, y0 = h / 2 + (lineas.length - 1) * salto / 2 - tam * 0.35;
    lineas.forEach((l, i) => { s += `/F1 ${tam.toFixed(2)} Tf 1 0 0 1 4 ${(y0 - i * salto).toFixed(2)} Tm ${literalWinAnsi(l)} Tj\n`; });
    s += "ET";
    const fuente = ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" });
    return ctx.register(ctx.stream(s, { Type: "XObject", Subtype: "Form", BBox: [0, 0, w, h], Resources: { Font: { F1: ctx.register(fuente) } } }));
  }

  /**
   * Firma «base» (bytes de un PDF sin cifrar) y devuelve los bytes del PDF firmado (base + la firma añadida al final).
   * firmante: lo de leerP12. o: {visible: {pag, u, v, w, h} en pt de la página tal como se ve | null, lineas: [texto del sello], fecha: Date}
   * apoyo: {empezarCambios, guardarIncremental} (organizar.js; en las pruebas se pasan aparte).
   */
  async function firmarBytes(L, F, base, firmante, o, apoyo) {
    const d = await L.PDFDocument.load(base, { updateMetadata: false });
    apoyo.empezarCambios(d, base);
    const ctx = d.context, N = n => L.PDFName.of(n), cat = d.catalog;
    const fecha = o.fecha || new Date();
    // diccionario de la firma: /Contents y /ByteRange se rellenan después de guardar (ahora llevan sitio reservado)
    const sig = ctx.obj({ Type: "Sig", Filter: "Adobe.PPKLite", SubFilter: "ETSI.CAdES.detached",
      ByteRange: [0, 9999999999, 9999999999, 9999999999] });
    sig.set(N("Contents"), L.PDFHexString.of("0".repeat(TAM_FIRMA * 2)));
    sig.set(N("M"), L.PDFString.fromDate(fecha));
    sig.set(N("Name"), L.PDFHexString.fromText(firmante.nombre));
    const sigRef = ctx.register(sig);
    // campo de firma (widget): invisible (Rect 0 0 0 0) o con su sello en la página elegida
    const nPag = o.visible ? o.visible.pag : 0, pagina = d.getPage(nPag);
    let rect = [0, 0, 0, 0], ap = null;
    if (o.visible) {
      const { aPdf } = conversorPaginaFD(pagina);
      const { u, v, w, h } = o.visible, p1 = aPdf(u, v), p2 = aPdf(u + w, v + h);
      rect = [Math.min(p1[0], p2[0]), Math.min(p1[1], p2[1]), Math.max(p1[0], p2[0]), Math.max(p1[1], p2[1])];
      ap = aparienciaSello(L, ctx, rect[2] - rect[0], rect[3] - rect[1], o.lineas || [firmante.nombre]);
    }
    // nombre del campo que no esté ya en el documento
    let af = cat.lookupMaybe(N("AcroForm"), L.PDFDict);
    if (!af) { af = ctx.obj({ Fields: [] }); cat.set(N("AcroForm"), ctx.register(af)); }
    let campos = af.lookupMaybe(N("Fields"), L.PDFArray);
    if (!campos) { campos = ctx.obj([]); af.set(N("Fields"), campos); }
    const usados = new Set();
    for (let i = 0; i < campos.size(); i++) { const f = campos.lookupMaybe(i, L.PDFDict), t = f && f.lookupMaybe(N("T"), L.PDFString, L.PDFHexString); if (t) usados.add(t.decodeText()); }
    let k = 1; while (usados.has("Firma" + k)) k++;
    const widget = ctx.obj({ Type: "Annot", Subtype: "Widget", FT: "Sig", Rect: rect, F: 132, P: pagina.ref });
    widget.set(N("T"), L.PDFString.of("Firma" + k));
    widget.set(N("V"), sigRef);
    if (ap) widget.set(N("AP"), ctx.obj({ N: ap }));
    const wRef = ctx.register(widget);
    campos.push(wRef);
    af.set(N("SigFlags"), L.PDFNumber.of(3));
    if (af.has(N("NeedAppearances"))) af.delete(N("NeedAppearances"));   // con firma, los visores no deben rehacer apariencias
    let annots = pagina.node.lookupMaybe(N("Annots"), L.PDFArray);
    if (!annots) { annots = ctx.obj([]); pagina.node.set(N("Annots"), annots); }
    annots.push(wRef);

    let out = await apoyo.guardarIncremental(d, L, base);
    if (!out) throw new Error("incremental");
    out = out.slice();   // copia propia: guardarIncremental puede compartir el búfer con «base»
    // sitio de /ByteRange y /Contents (solo en lo añadido)
    const cola = new TextDecoder("latin1").decode(out.subarray(base.length));
    const ceros = "<" + "0".repeat(TAM_FIRMA * 2) + ">";
    const iC = cola.indexOf(ceros), mB = /\/ByteRange\s*\[\s*0\s+9999999999\s+9999999999\s+9999999999\s*\]/.exec(cola);
    if (iC < 0 || !mB) throw new Error("sitio");
    const a = base.length + iC, b = a + ceros.length;
    const rango = `/ByteRange [0 ${a} ${b} ${out.length - b}]`;
    if (rango.length > mB[0].length) throw new Error("sitio");
    const iB = base.length + mB.index;
    out.set(deBin(rango.padEnd(mB[0].length, " ")), iB);
    const res = await resumen(F, "sha256", [out.subarray(0, a), out.subarray(b)]);
    const cms = await cmsFirmado(F, firmante, res);
    if (cms.length > TAM_FIRMA) throw new Error("grande");
    let hex = ""; for (let i = 0; i < cms.length; i++) hex += cms.charCodeAt(i).toString(16).padStart(2, "0");
    out.set(deBin(hex.toUpperCase()), a + 1);
    return out;
  }
  /** conversorPagina de firmar.js (en las pruebas sin navegador no está: va una copia mínima). */
  function conversorPaginaFD(p) {
    if (typeof conversorPagina === "function") return conversorPagina(p);
    const cb = p.getCropBox(), ch = cb.height;
    return { aPdf: (u, v) => [cb.x + u, cb.y + ch - v] };
  }

  // ---------------------------------------------------------------- comprobar las firmas
  /** Lista de firmas de unos bytes: [{campo, nombre, emisor, fecha, desde, hasta, estado, todo, motivo, tipo}]
   *  estado: "ok" | "cambiado" (lo firmado no coincide) | "nose" (no se ha podido comprobar); todo: la firma cubre el archivo entero. */
  async function leerFirmas(L, F, bytes) {
    const d = await L.PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
    const N = n => L.PDFName.of(n), res = [];
    const nombres = new Map();   // diccionario de firma → nombre del campo
    for (const [, o] of d.context.enumerateIndirectObjects()) {
      if (!(o instanceof L.PDFDict)) continue;
      const v = o.get(N("V")), t = o.lookupMaybe(N("T"), L.PDFString, L.PDFHexString);
      if (v instanceof L.PDFRef && t) nombres.set(v.toString(), t.decodeText());
    }
    for (const [ref, o] of d.context.enumerateIndirectObjects()) {
      if (!(o instanceof L.PDFDict) || !o.has(N("ByteRange")) || !o.has(N("Contents"))) continue;
      const r = { campo: nombres.get(ref.toString()) || "", estado: "nose", todo: false };
      try {
        const br = o.lookup(N("ByteRange"), L.PDFArray).asArray().map(x => x.asNumber());
        const sf = o.lookupMaybe(N("SubFilter"), L.PDFName); r.tipo = sf ? sf.decodeText() : "";
        const m = o.lookupMaybe(N("M"), L.PDFString, L.PDFHexString); if (m) try { r.fecha = m.decodeDate(); } catch (e) { /* sin fecha */ }
        const nm = o.lookupMaybe(N("Name"), L.PDFString, L.PDFHexString); if (nm) r.nombre = nm.decodeText();
        const mot = o.lookupMaybe(N("Reason"), L.PDFString, L.PDFHexString); if (mot) r.motivo = mot.decodeText();
        r.todo = br.length === 4 && br[0] === 0 && br[2] + br[3] === bytes.length;
        r.fin = br[2] + br[3];
        const cont = o.lookup(N("Contents"));
        const der = aBin(cont.asBytes());
        await comprobarCms(F, r, der, br.length === 4 ? [bytes.subarray(br[0], br[0] + br[1]), bytes.subarray(br[2], br[2] + br[3])] : null);
      } catch (e) { r.estado = "nose"; }
      res.push(r);
    }
    res.sort((a, b) => (a.fin || 0) - (b.fin || 0));
    return res;
  }

  async function comprobarCms(F, r, der, trozos) {
    const A = F.asn1;
    const ci = A.fromDer(der, { parseAllBytes: false });
    const sd = ci.value[1].value[0].value;
    let certsAsn = [], infos = null;
    for (const p of sd) {
      if (p.tagClass === A.Class.CONTEXT_SPECIFIC && p.type === 0) certsAsn = p.value;
      if (p.tagClass === A.Class.UNIVERSAL && p.type === A.Type.SET) infos = p.value;   // el último SET es signerInfos
    }
    if (!infos || !infos.length) return;
    const si = infos[0].value;
    let i = 1;
    const sid = si[i++];
    const algRes = A.derToOid(si[i++].value[0].value);
    let attrs = null;
    if (si[i].tagClass === A.Class.CONTEXT_SPECIFIC && si[i].type === 0) attrs = si[i++];
    const algFirma = A.derToOid(si[i++].value[0].value);
    const firma = si[i].value;
    // certificado del firmante: el de mismo emisor y número de serie
    const certs = [];
    for (const c of certsAsn) { try { certs.push(F.pki.certificateFromAsn1(c)); } catch (e) { r.tipoClave = "otra"; } }
    let cert = null;
    if (sid.tagClass === A.Class.UNIVERSAL) {
      const serie = F.util.bytesToHex(sid.value[1].value).replace(/^(00)+(?=.)/, "").toLowerCase();
      cert = certs.find(c => c.serialNumber.replace(/^(00)+(?=.)/, "").toLowerCase() === serie) || null;
    }
    if (!cert && certs.length === 1) cert = certs[0];
    if (cert) {
      r.nombre = nombreDN(cert.subject); r.emisor = nombreDN(cert.issuer);
      r.desde = cert.validity.notBefore; r.hasta = cert.validity.notAfter;
    }
    const alg = MD_DE[algRes];
    if (!alg || !trozos || !cert || !cert.publicKey || !cert.publicKey.verify) return;   // sin RSA o algoritmo raro: «no se puede comprobar»
    const resDoc = await resumen(F, alg, trozos);
    let aComprobar = resDoc;
    if (attrs) {
      let md = null;
      for (const at of attrs.value) {
        const o = A.derToOid(at.value[0].value);
        if (o === OID.messageDigest) md = at.value[1].value[0].value;
        if (o === OID.signingTime && !r.fechaCms) { try { r.fechaCms = at.value[1].value[0].type === A.Type.UTCTIME ? A.utcTimeToDate(at.value[1].value[0].value) : A.generalizedTimeToDate(at.value[1].value[0].value); } catch (e) { /* nada */ } }
      }
      if (md !== resDoc) { r.estado = "cambiado"; return; }
      // lo firmado son los atributos codificados como SET (0x31) en vez de [0]
      const enc = A.toDer(attrs).getBytes();
      const mdA = F.md[MD_DE[algFirma] && algFirma !== OID.rsa ? MD_DE[algFirma] : alg].create(); mdA.update("\x31" + enc.slice(1));
      aComprobar = mdA.digest().getBytes();
    }
    let bien = false;
    try { bien = cert.publicKey.verify(aComprobar, firma); } catch (e) { bien = false; }
    r.estado = bien ? "ok" : "cambiado";
    if (!r.fecha && r.fechaCms) r.fecha = r.fechaCms;
  }

  // ---------------------------------------------------------------- pantalla: firmar
  const leerRecordado = () => { try { return JSON.parse(localStorage.getItem(CLAVE_CERT) || "null"); } catch (e) { return null; } };
  function recordar(nombre, bytes) {
    try { localStorage.setItem(CLAVE_CERT, JSON.stringify({ nombre, b64: btoa(aBin(bytes)) })); } catch (e) { /* sin sitio */ }
  }
  function olvidar() { try { localStorage.removeItem(CLAVE_CERT); } catch (e) { /* nada */ } }
  const recordado = () => { const r = leerRecordado(); return r && r.nombre ? r.nombre : null; };

  /** Trozo de la bandeja «Firmar»: sección «Firma digital». */
  function seccionBandeja() {
    const rec = recordado();
    return `<h3 class="ap-tit">${eh(t("fdSeccion"))}</h3><p class="nota">${eh(t("fdAyuda"))}</p>` +
      (rec ? `<p class="nota">${eh(t("fdCertRecordado", rec))}</p>` : "") +
      `<div class="org-fila"><button id="fir-digital" class="primario">${eh(t("fdFirmar"))}</button>` +
      (rec ? `<button id="fir-digital-otro">${eh(t("fdOtroCert"))}</button>` : "") + `</div>`;
  }
  function enlazarBandeja() {
    if ($("fir-digital")) $("fir-digital").onclick = () => { contarUso("firmadigital"); empezar(false); };
    if ($("fir-digital-otro")) $("fir-digital-otro").onclick = () => { contarUso("firmadigital"); empezar(true); };
  }

  /** Pide el .p12 (o usa el recordado) y su contraseña. Devuelve el firmante o null. */
  async function pedirFirmante(otro) {
    let rec = otro ? null : leerRecordado(), bytes = null, nombreArch = "";
    if (rec && rec.b64) { try { bytes = deBin(atob(rec.b64)); nombreArch = rec.nombre; } catch (e) { bytes = null; } }
    if (!bytes) {
      const l = await Plataforma.elegirArchivos({ tipos: TIPOS_P12 });
      if (!l.length) return null;
      try { bytes = await Plataforma.leerArchivo(l[0].ref == null ? l[0] : l[0].ref); } catch (e) { aviso(t("fdNoLee")); return null; }
      nombreArch = l[0].nombre;
      if (!/\.(p12|pfx)$/i.test(nombreArch || "") && !(bytes[0] === 0x30)) { aviso(t("fdNoEsCert")); return null; }
    }
    let error = null;
    for (;;) {
      const r = await dialogo({ titulo: t("fdClaveTitulo"), texto: t("fdClaveTexto", nombreArch || ""), error,
        campo: { valor: "", tipo: "password", ojo: true },
        botones: [{ texto: t("cancelar"), valor: null }, { texto: t("aceptar"), valor: "ok", clase: "primario" }] });
      if (r.boton !== "ok") return null;
      ocupado(true);
      try {
        const f = await leerP12(bytes, r.valor);
        ocupado(false);
        if (AJ.recordarCert) recordar(f.nombre, bytes);
        return f;
      } catch (e) {
        ocupado(false);
        const m = e && e.message;
        if (m === "claveMala") { error = t("fdClaveMala"); continue; }
        if (rec) olvidar();   // el recordado ya no sirve
        aviso(t(m === "noRsa" ? "fdNoRsa" : m === "sinClave" ? "fdSinClave" : "fdNoEsCert"));
        return null;
      }
    }
  }

  async function empezar(otro) {
    if (!Visor.abierto() || !esPdf || ocupadoOrg) return;
    if (proteccion) { aviso(t("fdConClave")); return; }
    if (window.vaciarAnotar) await window.vaciarAnotar();
    const f = await pedirFirmante(otro);
    if (!f) return;
    const ahora = new Date();
    if (f.hasta < ahora) { aviso(t("fdCaducado", fechaCorta(f.hasta))); return; }
    if (f.desde > ahora) { aviso(t("fdNoValidoAun", fechaCorta(f.desde))); return; }
    const r = await dialogo({ titulo: t("fdComoTitulo"), texto: t("fdComoTexto", f.nombre, f.emisor),
      botones: [{ texto: t("cancelar"), valor: null }, { texto: t("fdInvisible"), valor: "inv" }, { texto: t("fdVisible"), valor: "vis", clase: "primario" }] });
    if (!r.boton) return;
    if (r.boton === "inv") { await firmarYGuardar(f, null); return; }
    // con sello: se coloca como un campo (recuadro que se mueve y se estira) y al darle a ✓ se firma
    empezarColocar({ tipo: "campo", sub: "texto", nombre: t("fdSelloVista", f.nombre), ancho: 190, alto: 52,
      alFijar: async c => {
        const dd = await docDe(bytesDoc), p = dd.getPage(c.pag), { vw, vh } = conversorPagina(p);
        await firmarYGuardar(f, { pag: c.pag, u: c.fx * vw, v: c.fy * vh, w: c.fw * vw, h: c.fh * vh });
      } });
  }
  const fechaCorta = f => { try { return f.toLocaleDateString(LOCALE()); } catch (e) { return f.toLocaleDateString(); } };
  const fechaLarga = f => { try { return f.toLocaleString(LOCALE(), { dateStyle: "short", timeStyle: "short" }); } catch (e) { return f.toLocaleString(); } };

  async function firmarYGuardar(f, visible) {
    ocupado(true);
    try {
      const L = await cargarPdfLib(), F = await cargarForge();
      const base = sucio ? await bytesCompactos(bytesDoc) : bytesDoc;   // lo que se ve ahora, sin versiones intermedias
      const fecha = new Date();
      const lineas = [t("fdSelloLinea1"), f.nombre, fechaLarga(fecha)];
      const salida = await firmarBytes(L, F, base.slice(), f, { visible, lineas, fecha }, { empezarCambios, guardarIncremental });
      ocupado(false);
      const ref = await Plataforma.guardarComo(nombreBase() + "_" + t("fdSufijo") + ".pdf", salida, "pdf");
      if (ref || Plataforma.nombre === "web") {
        const r = await dialogo({ titulo: t("fdHechoTitulo"), texto: t("fdHechoTexto"),
          botones: [{ texto: t("cerrar"), valor: null }, ...(ref ? [{ texto: t("fdAbrirFirmado"), valor: "abrir", clase: "primario" }] : [])] });
        if (r.boton === "abrir" && ref) {
          if (await confirmarSalir()) await abrirDocumento(ref, Plataforma.nombreGuardado(ref));
        }
      }
    } catch (e) { aviso(t(e && e.message === "incremental" ? "fdNoIncremental" : "fdError")); }
    finally { ocupado(false); }
  }

  // ---------------------------------------------------------------- pantalla: comprobar
  /** Rellena el panel «Firmas» (PC) o la caja del menú ⋮ (móvil). vigente(): sigue valiendo el panel. */
  async function pintarPanel(cont, vigente) {
    if (!esPdf || !bytesDoc) { cont.innerHTML = `<p class="nota">${eh(t("orgSoloPdf"))}</p>`; return; }
    cont.innerHTML = `<p class="nota">${eh(t("fdComprobando"))}</p>`;
    const bytes = bytesDoc;
    let lista = [];
    try {
      if (!tieneByteRange(bytes)) lista = [];
      else { const L = await cargarPdfLib(), F = await cargarForge(); lista = await leerFirmas(L, F, bytes); }
    } catch (e) { if (vigente()) cont.innerHTML = `<p class="nota">${eh(t("fdError"))}</p>`; return; }
    if (!vigente()) return;
    if (!lista.length) { cont.innerHTML = `<p class="nota">${eh(t("fdSinFirmas"))}</p>`; return; }
    const IC = { ok: "✓", cambiado: "✗", nose: "?" };
    cont.innerHTML = lista.map((r, k) => {
      const ultima = k === lista.length - 1;
      const cambiosDespues = !r.todo && r.estado === "ok"
        ? `<small>${eh(t(ultima ? "fdCambiosDespues" : "fdOtraDespues"))}</small>` : r.todo && r.estado === "ok" ? `<small>${eh(t("fdCubreTodo"))}</small>` : "";
      const fueraPlazo = r.fecha && r.desde && r.hasta && (r.fecha < r.desde || r.fecha > r.hasta);
      return `<div class="fd-item fd-${r.estado}"><b><span class="fd-ic">${IC[r.estado]}</span> ${eh(t("fdEstado_" + r.estado))}</b>` +
        `<span>${eh(t("fdFirmante"))}: ${eh(r.nombre || "—")}</span>` +
        (r.emisor ? `<span>${eh(t("fdEmisor"))}: ${eh(r.emisor)}</span>` : "") +
        (r.fecha ? `<span>${eh(t("fdFecha"))}: ${eh(fechaLarga(r.fecha))}</span>` : "") +
        (r.desde && r.hasta ? `<span>${eh(t("fdValidez", fechaCorta(r.desde), fechaCorta(r.hasta)))}</span>` : "") +
        (fueraPlazo ? `<small class="fd-mal">${eh(t("fdFueraPlazo"))}</small>` : "") + cambiosDespues +
        (r.motivo ? `<small>${eh(t("fdMotivo"))}: ${eh(r.motivo)}</small>` : "") + `</div>`;
    }).join("") + `<p class="nota">${eh(t("fdNotaRevocado"))}</p>` + (sucio ? `<p class="nota">${eh(t("fdNotaSucio"))}</p>` : "");
  }
  /** ¿Hay algún «/ByteRange» en el archivo? (si no, no hace falta ni cargar forge). */
  function tieneByteRange(b) {
    const pat = [47, 66, 121, 116, 101, 82, 97, 110, 103, 101];   // «/ByteRange»
    for (let i = b.indexOf(47); i >= 0 && i < b.length - pat.length; i = b.indexOf(47, i + 1)) {
      let k = 1; while (k < pat.length && b[i + k] === pat[k]) k++;
      if (k === pat.length) return true;
    }
    return false;
  }
  function abrirCajaMovil() { abrirCaja(t("fdFirmas"), (c) => pintarPanel(c, () => c.isConnected)); }

  return { cargarForge, leerP12, cmsFirmado, firmarBytes, leerFirmas, seccionBandeja, enlazarBandeja, pintarPanel, abrirCajaMovil,
    recordado, olvidar, tieneByteRange, empezar, TIPOS_P12 };
})();
if (typeof module !== "undefined") module.exports = FirmaDigital;
