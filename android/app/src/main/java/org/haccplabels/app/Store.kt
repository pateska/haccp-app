package org.haccplabels.app

import android.content.Context
import java.io.File
import java.io.FileOutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * The tablet's records, in the app's private storage. The page decides what goes into each file;
 * this class only writes them safely: a temporary file, synced to disk, then renamed over the old
 * one, so a power cut leaves either the old or the new version, never half a file.
 *
 *  site     this restaurant's records (labels, measurements, cleaning, staff, fridges)
 *  central  the Zentrale's config and product list, as last received or saved here
 *  tablet   which restaurant this tablet belongs to
 */
class Store(context: Context) {
    private val dir = File(context.filesDir, "haccp").apply { mkdirs() }
    private val backups = File(dir, "backups").apply { mkdirs() }
    private val archives = File(dir, "archive").apply { mkdirs() }
    private val lastBackup = mutableMapOf<String, Long>()

    /** Called after every successful save, for example to schedule a Drive upload. */
    var onSaved: ((String) -> Unit)? = null

    fun load(name: String): String? {
        val file = fileFor(name) ?: return null
        return if (file.exists()) file.readText(Charsets.UTF_8) else null
    }

    fun save(name: String, json: String): Boolean {
        val file = fileFor(name) ?: return false
        return synchronized(LOCK) { write(name, file, json) }.also { if (it) onSaved?.invoke(name) }
    }

    private fun write(name: String, file: File, json: String): Boolean {
        return try {
            backup(name, file)
            val tmp = File(dir, "$name.json.tmp")
            FileOutputStream(tmp).use { out ->
                out.write(json.toByteArray(Charsets.UTF_8))
                out.fd.sync()
            }
            if (!tmp.renameTo(file)) throw IllegalStateException("rename failed")
            true
        } catch (e: Exception) {
            false
        }
    }

    /**
     * A copy kept apart from the rotating backups, for example the test data before going live.
     * Never deleted by the app.
     */
    @Synchronized
    fun archive(name: String, tag: String): Boolean {
        val file = fileFor(name) ?: return false
        if (!TAG.matches(tag)) return false
        return try {
            val dest = File(archives, "$tag-$name.json")
            if (file.exists()) file.copyTo(dest, overwrite = true) else dest.writeText("null")
            true
        } catch (e: Exception) {
            false
        }
    }

    /** Local copies of the previous version, at most one per 10 minutes, the newest 40 kept. */
    private fun backup(name: String, file: File) {
        if (name == "tablet" || !file.exists()) return
        val now = System.currentTimeMillis()
        if (now - (lastBackup[name] ?: 0L) < BACKUP_EVERY_MS) return
        lastBackup[name] = now
        file.copyTo(File(backups, "$name-${stamp(now)}.json"), overwrite = true)
        backups.listFiles { f -> f.name.startsWith("$name-") }
            ?.sortedBy { it.name }
            ?.dropLast(KEEP)
            ?.forEach { it.delete() }
    }

    private fun fileFor(name: String): File? = if (name in NAMES) File(dir, "$name.json") else null

    companion object {
        // The page and the background backup each have their own Store; writes go one at a time.
        private val LOCK = Any()
        private val NAMES = setOf("site", "central", "tablet", "restore")
        private val TAG = Regex("[A-Za-z0-9-]{1,60}")
        private const val KEEP = 40
        private const val BACKUP_EVERY_MS = 10 * 60 * 1000L

        fun stamp(t: Long): String = SimpleDateFormat("yyyy-MM-dd'T'HH-mm-ss", Locale.ROOT)
            .apply { timeZone = TimeZone.getTimeZone("UTC") }
            .format(Date(t))
    }
}
