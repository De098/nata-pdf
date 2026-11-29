package io.github.de098.natapdf

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import java.io.File

/**
 * Copias propias de los archivos que llegan de otras apps con permiso solo temporal (Brave, WhatsApp…).
 * Viven en files/externos/<id>/<nombre> y se ven como content://io.github.de098.natapdf.copias/<id>/<nombre>,
 * así se leen, se sobrescriben y se comparten igual que cualquier otro archivo (sin AndroidX ni FileProvider).
 */
class Copias : ContentProvider() {

    companion object {
        const val AUTORIDAD = "io.github.de098.natapdf.copias"
        private fun raiz(c: Context) = File(c.filesDir, "externos")

        /** URI (aún sin archivo) para la copia de «origen»: el mismo archivo de la otra app da siempre la misma copia. */
        fun nueva(c: Context, origen: String, nombre: String): Uri {
            val id = java.security.MessageDigest.getInstance("SHA-256").digest(origen.toByteArray())
                .joinToString("") { "%02x".format(it) }.take(16)
            val limpio = nombre.replace(Regex("[/\\\\\u0000]"), "_").take(150).ifEmpty { "documento.pdf" }
            return Uri.Builder().scheme("content").authority(AUTORIDAD)
                .appendPath(id).appendPath(limpio).build()
        }

        /** El archivo de una URI propia; null si no es de aquí o la ruta no vale. */
        fun archivo(c: Context, u: Uri): File? {
            if (u.authority != AUTORIDAD) return null
            val p = u.pathSegments
            if (p.size != 2 || p.any { it.isEmpty() || it == "." || it == ".." || '/' in it }) return null
            return File(File(raiz(c), p[0]), p[1])
        }

        /** Borra la copia (con su carpeta). */
        fun borrar(c: Context, u: Uri) { archivo(c, u)?.parentFile?.deleteRecursively() }

        /** Borra todas las copias cuya URI no está en «quedan». */
        fun limpiar(c: Context, quedan: Set<String>) {
            val ids = quedan.mapNotNull { r -> Uri.parse(r).takeIf { it.authority == AUTORIDAD }?.pathSegments?.firstOrNull() }.toSet()
            raiz(c).listFiles()?.filter { it.name !in ids }?.forEach { it.deleteRecursively() }
        }
    }

    override fun onCreate() = true

    private fun archivoDe(u: Uri): File = archivo(context!!, u) ?: throw SecurityException("ruta no válida")

    override fun openFile(u: Uri, modo: String): ParcelFileDescriptor {
        val f = archivoDe(u)
        if (!f.isFile) throw java.io.FileNotFoundException(u.toString())
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.parseMode(modo))
    }

    override fun getType(u: Uri): String? {
        val ext = (u.lastPathSegment ?: "").substringAfterLast('.', "").lowercase()
        return MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: if (ext == "pdf") "application/pdf" else null
    }

    override fun query(u: Uri, columnas: Array<out String>?, sel: String?, args: Array<out String>?, orden: String?): Cursor {
        val f = archivoDe(u)
        val cols = columnas?.filter { it == OpenableColumns.DISPLAY_NAME || it == OpenableColumns.SIZE }?.toTypedArray()
            ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        return MatrixCursor(cols, 1).apply { addRow(cols.map { if (it == OpenableColumns.SIZE) f.length() else f.name }) }
    }

    override fun insert(u: Uri, v: ContentValues?): Uri? = null
    override fun delete(u: Uri, sel: String?, args: Array<out String>?) = 0
    override fun update(u: Uri, v: ContentValues?, sel: String?, args: Array<out String>?) = 0
}
