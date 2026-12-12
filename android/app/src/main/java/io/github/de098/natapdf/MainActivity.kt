package io.github.de098.natapdf

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.widget.Toast
import android.window.OnBackInvokedDispatcher
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.io.OutputStream
import java.util.concurrent.CountDownLatch
import kotlin.concurrent.thread

/**
 * Nata PDF. La interfaz es la web compartida con la versión de PC (carpeta web/, empaquetada como assets) dentro de un
 * WebView sin acceso a la red. Lo que necesita del sistema (elegir, leer, guardar y compartir archivos, pantalla
 * encendida) lo pide la página a este puente («NataAndroid»); las respuestas vuelven con window.alNativo({tipo, id, …}).
 */
class MainActivity : Activity() {

    companion object {
        const val ORIGEN = "https://appassets.androidplatform.net"
        private val HOST: String = Uri.parse(ORIGEN).host ?: ""
        private const val PEDIR_ARCHIVOS = 51
        private const val PEDIR_DESTINO = 52
        private const val PEDIR_CAMARA = 53
        private const val TROZO = 384 * 1024          // múltiplo de 3: cada trozo en base64 sale sin relleno
        private const val MAX_LECTURA = 400L * 1024 * 1024   // 400 MB: más no cabría en el WebView
    }

    private lateinit var web: WebView
    private var lista = false                          // la página terminó de cargar
    private val pendientes = mutableListOf<String>()   // JS que espera a que la página esté lista
    private var inicial: JSONObject? = null            // archivo que llegó con el intent de arranque
    private var idElegir = 0                           // llamada de JS que espera el selector
    private var idDestino = 0                          // llamada de JS que espera «Guardar como»
    private var camaraPendiente: PermissionRequest? = null   // la página pidió la cámara y se espera al permiso del sistema
    private var heicEntrada: ByteArrayOutputStream? = null   // bytes de una foto HEIC que llegan por trozos desde la página
    private var voz: TextToSpeech? = null              // modo lectura: se crea en el primer «Leer en voz alta»
    private var vozLista = false
    private var vozFallo = false                       // el motor de voz no ha arrancado
    private var vozPendiente: (() -> Unit)? = null
    private var idVozPendiente = 0                     // llamada que espera a que arranque el motor (si falla, se le responde a ella)
    private fun responderVoz(id: Int, evento: String, motivo: String) = responder(JSONObject().put("tipo", "voz").put("id", id).put("evento", evento).put("motivo", motivo))
    private var salida: OutputStream? = null           // escritura en curso (se abre en el primer trozo)
    private var escritos = 0L   // bytes escritos en «salida» (para cortar lo que sobre)
    private val copiando = java.util.concurrent.ConcurrentHashMap<String, CountDownLatch>()   // copias propias a medias
    private val origenDe = java.util.concurrent.ConcurrentHashMap<String, String>()           // copia → URI de la otra app
    private val nuevas: MutableSet<String> = java.util.concurrent.ConcurrentHashMap.newKeySet() // copias de esta sesión (no se limpian)

    /** Lo que la página puede pedirle a la app. */
    private inner class Puente {
        /** Factor de letra de Android; la página lo aplica como zoom CSS. */
        @JavascriptInterface
        fun escala(): Float = resources.configuration.fontScale

        /** Selector del sistema (ACTION_OPEN_DOCUMENT); contesta {tipo:"elegidos", id, archivos:[{ref, nombre, tam, mime}]}. */
        @JavascriptInterface
        fun elegirArchivos(id: Int, varios: Boolean, tiposJson: String) = runOnUiThread {
            val tipos = try { JSONArray(tiposJson).let { a -> Array(a.length()) { a.getString(it) } } } catch (_: Exception) { arrayOf("application/pdf", "image/*") }
            val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                .putExtra(Intent.EXTRA_MIME_TYPES, tipos)
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, varios)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            idElegir = id
            try { startActivityForResult(i, PEDIR_ARCHIVOS) }
            catch (_: Exception) { aviso(getString(R.string.err_archivos)); responder(JSONObject().put("tipo", "elegidos").put("id", id).put("archivos", JSONArray())) }
        }

        /** Lee el archivo en otro hilo y lo manda en trozos base64: {tipo:"trozo", id, datos, fin}. */
        @JavascriptInterface
        fun leerArchivo(id: Int, ref: String) {
            thread {
                try {
                    // copia propia de un archivo de otra app: espera a que termine; si no se pudo hacer, se lee el original
                    copiando[ref]?.await()
                    val uri = Uri.parse(origenDe[ref]?.takeIf { Copias.archivo(this@MainActivity, Uri.parse(ref))?.isFile != true } ?: ref)
                    val entrada = contentResolver.openInputStream(uri) ?: throw Exception("sin acceso")
                    entrada.use { s ->
                        var total = 0L
                        val buf = ByteArray(TROZO)
                        var n = leerLleno(s, buf)
                        if (n <= 0) enviarTrozo(id, ByteArray(0), 0, true)
                        while (n > 0) {
                            total += n
                            if (total > MAX_LECTURA) throw Exception("demasiado grande")
                            val sig = ByteArray(TROZO)
                            val m = leerLleno(s, sig)
                            enviarTrozo(id, buf, n, m <= 0)
                            if (m > 0) System.arraycopy(sig, 0, buf, 0, m)
                            n = m
                        }
                    }
                } catch (e: Exception) { error(id, e) }
            }
        }

        /** Escribe un trozo (base64) en ref; «primero» trunca el archivo; «ultimo» lo cierra y contesta {tipo:"guardado"}. */
        @JavascriptInterface
        fun escribirTrozo(id: Int, ref: String, datos: String, primero: Boolean, ultimo: Boolean) {
            try {
                if (primero) {
                    salida?.close()
                    // «wt» vacía el archivo antes de escribir; algunos proveedores (nubes, gestores viejos) no lo admiten:
                    // entonces «rwt» y, como último recurso, «w»
                    val u = Uri.parse(ref)
                    salida = listOf("wt", "rwt", "w").firstNotNullOfOrNull { modo ->
                        try { contentResolver.openOutputStream(u, modo) } catch (_: Exception) { null }
                    } ?: throw Exception("sin acceso")
                }
                if (primero) escritos = 0L
                val bytes = Base64.decode(datos, Base64.DEFAULT)
                salida?.write(bytes); escritos += bytes.size
                if (ultimo) {
                    // 2-dic: si el proveedor no vació el archivo (abierto con «w» o sin hacer caso a la «t»), se corta
                    // al tamaño nuevo para que no queden restos del PDF anterior al final. Si es una tubería, no se puede
                    // ni hace falta (se escribe desde cero).
                    try {
                        salida?.flush()
                        (salida as? java.io.FileOutputStream)?.channel?.let { if (it.size() > escritos) it.truncate(escritos) }
                    } catch (_: Exception) {}
                    salida?.close(); salida = null; responder(JSONObject().put("tipo", "guardado").put("id", id))
                }
            } catch (e: Exception) { try { salida?.close() } catch (_: Exception) {}; salida = null; error(id, e) }
        }

        /** «Guardar como»: ACTION_CREATE_DOCUMENT; contesta {tipo:"guardado", id, ref} (ref vacía si se cancela). */
        @JavascriptInterface
        fun pedirDestino(id: Int, nombre: String, mime: String) = runOnUiThread {
            val i = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(mime).putExtra(Intent.EXTRA_TITLE, nombre)
            idDestino = id
            try { startActivityForResult(i, PEDIR_DESTINO) }
            catch (_: Exception) { aviso(getString(R.string.err_archivos)); responder(JSONObject().put("tipo", "guardado").put("id", id).put("ref", "")) }
        }

        /**
         * Foto HEIC/HEIF → JPEG (el WebView no la lee). La página manda los bytes en trozos base64 (como escribirTrozo);
         * con el último se decodifica con ImageDecoder (respeta la orientación de la foto) y el JPEG vuelve por el mismo
         * camino de lectura: {tipo:"trozo", id, datos, fin}. Si falla, {tipo:"error", id}.
         */
        @JavascriptInterface
        fun heicAJpegTrozo(id: Int, datos: String, primero: Boolean, ultimo: Boolean) {
            try {
                if (primero) heicEntrada = ByteArrayOutputStream()
                heicEntrada?.write(Base64.decode(datos, Base64.DEFAULT))
                if (!ultimo) return
                val bytes = heicEntrada?.toByteArray() ?: throw Exception("sin datos")
                heicEntrada = null
                thread {
                    try {
                        val fuente = ImageDecoder.createSource(ByteBuffer.wrap(bytes))
                        val mapa = ImageDecoder.decodeBitmap(fuente) { dec, info, _ ->
                            dec.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                            val mayor = maxOf(info.size.width, info.size.height)
                            if (mayor > 8000) dec.setTargetSize(info.size.width * 8000 / mayor, info.size.height * 8000 / mayor)   // tope como en el resto de la app
                        }
                        val sal = ByteArrayOutputStream()
                        mapa.compress(Bitmap.CompressFormat.JPEG, 92, sal)
                        mapa.recycle()
                        val jpg = sal.toByteArray()
                        var i = 0
                        while (i < jpg.size || i == 0) {
                            val n = minOf(TROZO, jpg.size - i)
                            enviarTrozo(id, jpg.copyOfRange(i, i + n), n, i + n >= jpg.size)
                            i += n
                            if (n == 0) break
                        }
                    } catch (e: Exception) { error(id, e) }
                }
            } catch (e: Exception) { heicEntrada = null; error(id, e) }
        }

        /** Borra la copia propia de ref (si lo es): al quitarla de Recientes o al guardarla en un sitio de verdad. */
        @JavascriptInterface
        fun quitarCopia(ref: String) {
            if (copiando[ref] != null) return   // a medio copiar: se deja
            nuevas.remove(ref); origenDe.remove(ref)
            Copias.borrar(this@MainActivity, Uri.parse(ref))
        }

        /** 9-dic (D): qué refs de Recientes ya no existen (movidas o borradas) → {tipo:"existen", id, faltan:[…]}.
         *  Solo pregunta al proveedor (no abre el archivo: así no se descarga nada de la nube). Ante la duda
         *  (sin permiso, proveedor que no contesta) se da por existente: solo se quita lo que seguro que no está. */
        @JavascriptInterface
        fun faltan(id: Int, refsJson: String) {
            thread {
                val faltan = JSONArray()
                try {
                    val a = JSONArray(refsJson)
                    for (i in 0 until a.length()) {
                        val ref = a.optString(i)
                        if (ref.isEmpty() || !existeSeguro(ref)) faltan.put(ref)
                    }
                } catch (_: Exception) { }
                responder(JSONObject().put("tipo", "existen").put("id", id).put("faltan", faltan))
            }
        }

        /** Borra las copias propias que ya no están en Recientes (refsJson: todas las refs de la lista). */
        @JavascriptInterface
        fun limpiarCopias(refsJson: String) {
            val quedan = try { JSONArray(refsJson).let { a -> (0 until a.length()).map { a.optString(it) }.toSet() } } catch (_: Exception) { return }
            thread { Copias.limpiar(this@MainActivity, quedan + nuevas) }
        }

        /** El archivo con el que se abrió la app (JSON {ref, nombre}) o "" si se abrió normal. Solo se entrega una vez. */
        @JavascriptInterface
        fun archivoInicial(): String { val r = inicial?.toString() ?: ""; inicial = null; return r }

        /**
         * Compartir: se manda el mismo URI que se abrió (content://) con permiso de lectura temporal para la app elegida.
         * Así no hace falta ningún FileProvider; sirve para lo abierto desde el selector o desde otra app.
         */
        @JavascriptInterface
        fun compartir(ref: String, nombre: String) = runOnUiThread {
            try {
                val uri = Uri.parse(ref)
                val tipo = contentResolver.getType(uri) ?: "application/pdf"
                val i = Intent(Intent.ACTION_SEND).setType(tipo).putExtra(Intent.EXTRA_STREAM, uri)
                    .putExtra(Intent.EXTRA_TITLE, nombre).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                startActivity(Intent.createChooser(i, getString(R.string.compartir_con)))
            } catch (_: Exception) { aviso(getString(R.string.err_compartir)) }
        }

        /** Pantalla siempre encendida mientras se ve un documento (FLAG_KEEP_SCREEN_ON). */
        @JavascriptInterface
        fun pantallaEncendida(si: Boolean) = runOnUiThread {
            if (si) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }

        /** «Leer en voz alta» (modo lectura): TextToSpeech de Android, creado al primer uso. Responde por alNativo {tipo:"voz", id, evento:"fin"|"error", motivo}. */
        @JavascriptInterface
        fun hablar(id: Int, texto: String, idioma: String, velocidad: Float) = runOnUiThread {
            val hacer = {
                val v = voz
                if (v != null) {
                    val loc = java.util.Locale.forLanguageTag(idioma.ifBlank { "es" })
                    val r = v.setLanguage(loc)
                    if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) responderVoz(id, "error", "idioma")
                    else {
                        v.setSpeechRate(if (velocidad > 0f) velocidad else 1f)
                        if (v.speak(texto, TextToSpeech.QUEUE_FLUSH, null, "v$id") == TextToSpeech.ERROR) responderVoz(id, "error", "voz")
                    }
                }
            }
            if (voz != null && vozLista) hacer()
            else if (voz == null) {
                vozPendiente = hacer; idVozPendiente = id
                vozFallo = false
                voz = TextToSpeech(this@MainActivity) { estado ->
                    if (estado != TextToSpeech.SUCCESS) { vozFallo = true; voz?.shutdown(); voz = null; vozPendiente = null; responderVoz(idVozPendiente, "error", "motor"); return@TextToSpeech }
                    voz?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(u: String?) {}
                        override fun onDone(u: String?) { u?.removePrefix("v")?.toIntOrNull()?.let { responderVoz(it, "fin", "") } }
                        @Deprecated("Deprecated in Java")
                        override fun onError(u: String?) { u?.removePrefix("v")?.toIntOrNull()?.let { responderVoz(it, "error", "voz") } }
                    })
                    vozLista = true
                    vozPendiente?.invoke(); vozPendiente = null
                }
                // sin ningún motor de voz instalado, Android avisa del fallo dentro del propio constructor, antes de la asignación de
                // arriba: sin esto quedaba guardado uno inservible y el segundo «Leer en voz alta» se quedaba esperando para siempre
                if (vozFallo) { voz?.shutdown(); voz = null }
            } else { vozPendiente = hacer; idVozPendiente = id }   // se está iniciando: se dice en cuanto esté
        }

        /** Corta la voz que esté sonando (el trozo cortado no avisa de «fin»: lo cuenta el JS). */
        @JavascriptInterface
        fun pararVoz() = runOnUiThread { try { voz?.stop() } catch (_: Exception) {} }

        /** Modo presentación: esconde (o vuelve a enseñar) las barras de estado y de navegación. Deslizar desde el borde las enseña un momento. */
        @JavascriptInterface
        fun pantallaCompleta(si: Boolean) = runOnUiThread {
            if (Build.VERSION.SDK_INT >= 30) {
                val c = window.insetsController ?: return@runOnUiThread
                if (si) {
                    c.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    c.hide(WindowInsets.Type.systemBars())
                } else c.show(WindowInsets.Type.systemBars())
            } else {
                @Suppress("DEPRECATION")
                window.decorView.systemUiVisibility = if (si) (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_STABLE) else View.SYSTEM_UI_FLAG_VISIBLE
            }
        }

        /** Presentación con diapositivas apaisadas: "horizontal" tumba la pantalla (aunque esté el bloqueo de giro); "libre" la devuelve al móvil. */
        @JavascriptInterface
        fun orientacion(modo: String) = runOnUiThread {
            requestedOrientation = if (modo == "horizontal") android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                else android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }

        /** Enlaces (código fuente): al navegador. */
        @JavascriptInterface
        fun abrirEnlace(url: String) = runOnUiThread {
            // solo webs y correos (los enlaces de los PDF)
            val m = url.lowercase()
            if (m.startsWith("https://") || m.startsWith("http://") || m.startsWith("mailto:"))
                try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (_: Exception) {}
        }
    }

    // ---------------------------------------------------------------- ciclo de vida

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(estado: Bundle?) {
        super.onCreate(estado)
        val raiz = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(getColor(R.color.fondo))
        }
        web = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true            // ajustes y recientes viven en localStorage
            settings.setSupportZoom(false)               // el zoom lo hace el visor (pellizco propio)
            // la letra nunca crece sola (solo puede encoger); el aumento lo hace la página con zoom CSS (ver escala())
            settings.textZoom = minOf(100, Math.round(resources.configuration.fontScale * 100))
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.blockNetworkLoads = true
            setBackgroundColor(getColor(R.color.fondo))
            settings.mediaPlaybackRequiresUserGesture = false   // el vídeo de la cámara (Escanear) arranca solo
            webViewClient = Cliente()
            webChromeClient = Cromo()
            addJavascriptInterface(Puente(), "NataAndroid")
        }
        raiz.addView(web, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        // Android 15+ dibuja de borde a borde: se deja hueco para barras y teclado
        if (Build.VERSION.SDK_INT >= 30) raiz.setOnApplyWindowInsetsListener { v, ins ->
            val s = ins.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime())
            v.setPadding(s.left, s.top, s.right, s.bottom)
            WindowInsets.CONSUMED
        }
        setContentView(raiz)

        // gesto atrás (Android 13+; en los anteriores entra por onBackPressed)
        if (Build.VERSION.SDK_INT >= 33)
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { atras() }

        inicial = archivoDe(intent)
        web.loadUrl("$ORIGEN/")
    }

    /** Otro «Abrir con» o «Compartir» con la app ya abierta (singleTask). */
    override fun onNewIntent(i: Intent) {
        super.onNewIntent(i)
        val f = archivoDe(i) ?: return
        enviarJs("window.alNativo && alNativo(" + JSONObject().put("tipo", "externo").put("archivo", f) + ")")
    }

    override fun onDestroy() { try { salida?.close() } catch (_: Exception) {}; try { voz?.stop(); voz?.shutdown() } catch (_: Exception) {}; voz = null; super.onDestroy() }

    /**
     * Atrás: la página cierra bandeja/menú/búsqueda → inicio; en el inicio avisa y solo con otro «atrás» seguido dice
     * false y se sale. Si la página fallara (error de JS), no se cierra nada: mejor quedarse que salir sin querer.
     */
    private fun atras() {
        web.evaluateJavascript("(function(){try{return window.atras?atras():false}catch(e){return true}})()") { r -> if (r == "false") finish() }
    }
    @Deprecated("Android < 13")
    override fun onBackPressed() = atras()

    /** Respuesta al permiso de cámara del sistema: se da o se niega lo que pidió la página. */
    override fun onRequestPermissionsResult(codigo: Int, permisos: Array<out String>, resultados: IntArray) {
        super.onRequestPermissionsResult(codigo, permisos, resultados)
        if (codigo != PEDIR_CAMARA) return
        val p = camaraPendiente ?: return
        camaraPendiente = null
        if (resultados.isNotEmpty() && resultados[0] == PackageManager.PERMISSION_GRANTED) p.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
        else p.deny()
    }

    @Deprecated("API de resultados clásica, sin AndroidX")
    override fun onActivityResult(codigo: Int, resultado: Int, datos: Intent?) {
        super.onActivityResult(codigo, resultado, datos)
        when (codigo) {
            PEDIR_ARCHIVOS -> {
                val l = JSONArray()
                if (resultado == RESULT_OK && datos != null) {
                    val uris = mutableListOf<Uri>()
                    datos.data?.let { uris += it }
                    datos.clipData?.let { c -> for (k in 0 until c.itemCount) c.getItemAt(k).uri?.let { uris += it } }
                    for (u in uris.distinct()) { guardarPermiso(u); l.put(describir(u)) }
                }
                responder(JSONObject().put("tipo", "elegidos").put("id", idElegir).put("archivos", l))
            }
            PEDIR_DESTINO -> {
                val u = if (resultado == RESULT_OK) datos?.data else null
                if (u != null) guardarPermiso(u)
                val o = JSONObject().put("tipo", "guardado").put("id", idDestino).put("ref", u?.toString() ?: "")
                if (u != null) o.put("nombre", describir(u).optString("nombre"))
                responder(o)
            }
        }
    }

    // ---------------------------------------------------------------- utilidades

    /** Para que «Recientes» pueda volver a abrir el archivo en otra sesión (a veces el proveedor no lo permite: se ignora). */
    private fun guardarPermiso(u: Uri) {
        try { contentResolver.takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION) }
        catch (_: Exception) {
            try { contentResolver.takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION) } catch (_: Exception) {}
        }
    }

    private fun describir(u: Uri): JSONObject {
        var nombre = u.lastPathSegment?.substringAfterLast('/') ?: "documento"
        var tam = -1L
        try {
            contentResolver.query(u, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val a = c.getColumnIndex(OpenableColumns.DISPLAY_NAME); if (a >= 0 && !c.isNull(a)) nombre = c.getString(a)
                    val b = c.getColumnIndex(OpenableColumns.SIZE); if (b >= 0 && !c.isNull(b)) tam = c.getLong(b)
                }
            }
        } catch (_: Exception) {}
        return JSONObject().put("ref", u.toString()).put("nombre", nombre).put("tam", tam).put("mime", contentResolver.getType(u) ?: "")
    }

    /** El archivo de un intent VIEW (data) o SEND (EXTRA_STREAM) de PDF o imagen; null si no es nada de eso. */
    @Suppress("DEPRECATION")
    private fun archivoDe(i: Intent?): JSONObject? {
        if (i == null) return null
        val u: Uri? = when (i.action) {
            Intent.ACTION_VIEW -> i.data
            Intent.ACTION_SEND ->
                if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else i.getParcelableExtra(Intent.EXTRA_STREAM)
            else -> null
        }
        if (u == null) return null
        guardarPermiso(u)
        val d = describir(u)
        return if (permisoGuardado(u)) d else copiar(u, d)
    }

    /** ¿Quedó un permiso permanente para este URI? (Brave, Chrome, WhatsApp… solo dan uno temporal). */
    private fun permisoGuardado(u: Uri): Boolean =
        u.scheme == "file" || contentResolver.persistedUriPermissions.any { it.uri == u && it.isReadPermission }

    /**
     * El permiso de la otra app caduca al cerrar Nata PDF: se copia el archivo dentro de la app (mientras aún hay permiso)
     * y la ref pasa a ser la copia (content:// propio, ver Copias). Así Recientes, Guardar y Compartir van sobre ella.
     * La copia se hace en otro hilo; leerArchivo espera a que acabe.
     */
    private fun copiar(u: Uri, d: JSONObject): JSONObject {
        val nombre = d.optString("nombre").ifEmpty { "documento.pdf" }
        val copia = Copias.nueva(this, u.toString(), nombre)
        val ref = copia.toString()
        val fin = CountDownLatch(1)
        copiando[ref] = fin; origenDe[ref] = u.toString(); nuevas += ref
        thread {
            try {
                val dest = Copias.archivo(this, copia) ?: throw Exception("sin destino")
                dest.parentFile?.mkdirs()
                val tmp = java.io.File(dest.path + ".tmp")
                (contentResolver.openInputStream(u) ?: throw Exception("sin acceso")).use { e -> tmp.outputStream().use { s -> e.copyTo(s) } }
                if (tmp.length() > MAX_LECTURA || !tmp.renameTo(dest)) { tmp.delete(); throw Exception("no copiado") }
            } catch (_: Exception) { Copias.borrar(this, copia); origenDe[ref]?.let { o -> enviarJs("window.alNativo && alNativo(" + JSONObject().put("tipo", "sinCopia").put("ref", ref).put("origen", o) + ")") } }
            finally { copiando.remove(ref); fin.countDown() }
        }
        return JSONObject(d.toString()).put("ref", ref)
    }

    /** false solo si el archivo de ref seguro que ya no está; cualquier duda → true (ver faltan). */
    private fun existeSeguro(ref: String): Boolean {
        if (copiando[ref] != null || ref in nuevas) return true   // copia propia de esta sesión
        val u = try { Uri.parse(ref) } catch (_: Exception) { return false }
        Copias.archivo(this, u)?.let { return it.isFile }           // copia propia: es un archivo nuestro
        if (u.scheme == "file") return u.path?.let { java.io.File(it).exists() } ?: false
        return try {
            contentResolver.query(u, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { it.count > 0 } ?: true
        } catch (_: SecurityException) { true }                    // sin permiso no se sabe: se deja
        catch (_: java.io.FileNotFoundException) { false }
        catch (_: IllegalArgumentException) { false }              // DocumentsProvider: documento que ya no existe
        catch (_: Exception) { true }
    }

    private fun leerLleno(s: java.io.InputStream, b: ByteArray): Int {
        var n = 0
        while (n < b.size) { val r = s.read(b, n, b.size - n); if (r < 0) break; n += r }
        return n
    }

    private fun enviarTrozo(id: Int, b: ByteArray, n: Int, fin: Boolean) {
        val datos = Base64.encodeToString(b, 0, n, Base64.NO_WRAP)
        responderEspera(JSONObject().put("tipo", "trozo").put("id", id).put("datos", datos).put("fin", fin))
    }

    private fun error(id: Int, e: Exception) =
        responder(JSONObject().put("tipo", "error").put("id", id).put("mensaje", e.message ?: e.javaClass.simpleName))

    /** Manda un mensaje a la página (window.alNativo); si aún no ha cargado, espera. */
    private fun responder(o: JSONObject) = enviarJs("window.alNativo && alNativo($o)")

    /** Igual, pero desde un hilo aparte espera a que la página lo reciba (así no se apilan cientos de MB de trozos). */
    private fun responderEspera(o: JSONObject) {
        val l = CountDownLatch(1)
        runOnUiThread { try { enviarJsYa("window.alNativo && alNativo($o)") } finally { l.countDown() } }
        l.await()
    }

    private fun enviarJs(js: String) = runOnUiThread { enviarJsYa(js) }
    private fun enviarJsYa(js: String) { if (lista) web.evaluateJavascript(js, null) else pendientes += js }

    /** 6-dic (D): aviso ABAJO de la página, igual en todas las Nata; si la página no está lista (o no lo tiene), el de Android */
    private fun aviso(t: String) = runOnUiThread {
        if (lista) web.evaluateJavascript("(function(){ if (window.aviso) { aviso(" + org.json.JSONObject.quote(t) + "); return true } return false })()") { r -> if (r != "true") android.widget.Toast.makeText(this, t, android.widget.Toast.LENGTH_LONG).show() }
        else android.widget.Toast.makeText(this, t, android.widget.Toast.LENGTH_LONG).show()
    }

    // ---------------------------------------------------------------- servir la web desde los assets

    private fun noEncontrado() =
        WebResourceResponse("text/plain", "utf-8", 404, "No encontrado", emptyMap(), ByteArrayInputStream(ByteArray(0)))

    /** / → index.html; cualquier otra ruta es el mismo camino dentro de assets (vendor/pdfjs/…). */
    private fun servir(path: String): WebResourceResponse {
        val nombre = path.trimStart('/').ifEmpty { "index.html" }
        if (".." in nombre) return noEncontrado()
        return try {
            val mime = when (nombre.substringAfterLast('.', "").lowercase()) {
                "html" -> "text/html"; "js", "mjs" -> "text/javascript"; "css" -> "text/css"; "svg" -> "image/svg+xml"
                "json" -> "application/json"; "png" -> "image/png"; "woff2" -> "font/woff2"; "txt" -> "text/plain"
                "wasm" -> "application/wasm"; "gz" -> "application/gzip"   // OCR: núcleo y modelos de Tesseract (vendor/tesseract)
                else -> "application/octet-stream"   // cmaps (.bcmap) y tipografías estándar (.pfb, .ttf) de pdf.js
            }
            val texto = mime.startsWith("text/") || mime == "image/svg+xml" || mime == "application/json"
            WebResourceResponse(mime, if (texto) "utf-8" else null, assets.open(nombre))
        } catch (_: Exception) { noEncontrado() }
    }

    /** Cámara para Escanear (getUserMedia): solo para la propia página y solo vídeo; la primera vez se pide el permiso al sistema. */
    private inner class Cromo : WebChromeClient() {
        override fun onPermissionRequest(p: PermissionRequest) {
            runOnUiThread {
                if (p.origin.host != HOST || !p.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) { p.deny(); return@runOnUiThread }
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    p.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
                } else {
                    camaraPendiente?.deny()
                    camaraPendiente = p
                    requestPermissions(arrayOf(Manifest.permission.CAMERA), PEDIR_CAMARA)
                }
            }
        }
        override fun onPermissionRequestCanceled(p: PermissionRequest) { if (camaraPendiente == p) camaraPendiente = null }
        // sin esto Android pinta un icono gris de «reproducir» sobre el vídeo de la cámara antes de que llegue la imagen
        override fun getDefaultVideoPoster(): Bitmap = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
    }

    private inner class Cliente : WebViewClient() {
        override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
            if (r.url.host != HOST) return WebResourceResponse("text/plain", "utf-8", 404, "Sin red", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            return servir(r.url.path ?: "")
        }

        override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
            if (r.url.host == HOST) return false
            return true   // la página no navega a ningún sitio de fuera
        }

        override fun onPageFinished(v: WebView, url: String) {
            lista = true
            for (js in pendientes) v.evaluateJavascript(js, null)
            pendientes.clear()
        }
    }
}
