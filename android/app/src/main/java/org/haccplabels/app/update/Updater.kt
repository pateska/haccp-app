package org.haccplabels.app.update

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import org.haccplabels.app.BuildConfig
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Updates from the Zentrale: android/release.sh publishes the APK and /download/version.json there.
 * Android does not let an app replace itself silently: the system installer asks once per update,
 * and the first time the tablet asks to allow this app to install apps. Android itself refuses an
 * APK signed with another key, so only our own release builds can come through here.
 */
class Updater(private val context: Context) {
    class Refused(message: String) : IOException(message)

    private val prefs = context.getSharedPreferences("update", Context.MODE_PRIVATE)
    private val base: String get() = BuildConfig.ZENTRALE_URL.trimEnd('/')
    private val apk: File get() = File(context.cacheDir, "update/HACCP-update.apk")

    private fun latest(): JSONObject? = prefs.getString("latest", null)?.let { runCatching { JSONObject(it) }.getOrNull() }
    private fun newer(v: JSONObject?) = v != null && v.optInt("versionCode") > BuildConfig.VERSION_CODE

    fun status(): JSONObject {
        val v = latest()
        return JSONObject()
            .put("current", BuildConfig.VERSION_NAME).put("currentCode", BuildConfig.VERSION_CODE)
            .put("available", newer(v))
            .put("versionName", v?.optString("versionName") ?: JSONObject.NULL)
            .put("versionCode", v?.optInt("versionCode") ?: JSONObject.NULL)
            .put("size", v?.optLong("size") ?: JSONObject.NULL)
            .put("checkedAt", prefs.getLong("checkedAt", 0))
            .put("error", prefs.getString("error", null) ?: JSONObject.NULL)
            .put("canInstall", canInstall())
    }

    fun canInstall(): Boolean = context.packageManager.canRequestPackageInstalls()

    /** Blocking. Asks the Zentrale for the published version; at most every 15 minutes unless [force]. True when newer. */
    fun check(force: Boolean = false): Boolean {
        if (!force && System.currentTimeMillis() - prefs.getLong("checkedAt", 0) < 15 * 60 * 1000L) return newer(latest())
        try {
            val v = JSONObject(String(get("/download/version.json"), Charsets.UTF_8))
            prefs.edit().putString("latest", v.toString()).putLong("checkedAt", System.currentTimeMillis()).remove("error").apply()
            val available = newer(v)
            if (!available) apk.delete()
            onChanged?.invoke()
            return available
        } catch (e: IOException) {
            prefs.edit().putLong("checkedAt", System.currentTimeMillis()).putString("error", e.message ?: e.javaClass.simpleName).apply()
            onChanged?.invoke()
            throw e
        }
    }

    /** Android's page where this app may be allowed to install apps (needed once). */
    fun permissionIntent(): Intent =
        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.packageName))

    /** Blocking. Downloads and checks the APK; returns the system installer's intent. */
    fun prepare(): Intent {
        check(force = true)
        val v = latest()
        if (!newer(v)) throw Refused("Diese Version ist schon installiert.")
        val file = v!!.getString("file")
        if (!Regex("HACCP-[\\w.-]+\\.apk").matches(file)) throw Refused("Ungültige Version in der Zentrale.")
        val bytes = get("/download/$file")
        val sha = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
        if (!sha.equals(v.optString("sha256"), ignoreCase = true)) throw Refused("Download beschädigt. Bitte erneut versuchen.")
        apk.parentFile?.mkdirs()
        apk.writeBytes(bytes)
        @Suppress("DEPRECATION")
        val info = context.packageManager.getPackageArchiveInfo(apk.path, 0)
        if (info == null || info.packageName != context.packageName) {
            apk.delete()
            throw Refused("Diese Datei ist nicht für diese App.")
        }
        val uri = FileProvider.getUriForFile(context, context.packageName + ".update", apk)
        return Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    }

    private fun get(path: String): ByteArray {
        val c = URL(base + path).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 20_000
            c.readTimeout = 120_000
            c.setRequestProperty("Cache-Control", "no-cache")
            val code = c.responseCode
            if (code == 404) throw Refused("In der Zentrale ist keine App veröffentlicht.")
            if (code >= 400) throw IOException("Zentrale meldet Fehler $code.")
            return c.inputStream.use { it.readBytes() }
        } finally {
            c.disconnect()
        }
    }

    companion object {
        /** Set by the screen: the known version changed, the page should look again. */
        @Volatile var onChanged: (() -> Unit)? = null
    }
}
