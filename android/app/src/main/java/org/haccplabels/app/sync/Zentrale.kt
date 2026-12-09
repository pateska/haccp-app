package org.haccplabels.app.sync

import android.content.Context
import android.os.Build
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import org.haccplabels.app.BuildConfig
import org.haccplabels.app.Store
import org.haccplabels.app.update.Updater
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

/**
 * The link to the Zentrale. A pairing code ties this tablet to one restaurant and
 * gives it a device token, kept here in the app's private storage, never in the page.
 * The tablet keeps working offline; this sends its records and fetches products and settings.
 */
class Zentrale(private val context: Context) {
    class Revoked : IOException("Dieses Tablet wurde in der Zentrale entkoppelt.")
    class Refused(message: String) : IOException(message)

    private val prefs = context.getSharedPreferences("zentrale", Context.MODE_PRIVATE)
    private val store = Store(context)

    val url: String get() = BuildConfig.ZENTRALE_URL.trimEnd('/')
    val paired: Boolean get() = prefs.getString("token", null) != null

    fun status(): JSONObject = JSONObject()
        .put("url", url)
        .put("paired", paired)
        .put("siteId", prefs.getString("siteId", null) ?: JSONObject.NULL)
        .put("pairedAt", prefs.getLong("pairedAt", 0))
        .put("lastSync", prefs.getLong("lastSync", 0))
        .put("revoked", prefs.getBoolean("revoked", false))
        .put("error", prefs.getString("error", null) ?: JSONObject.NULL)
        .put("errorAt", prefs.getLong("errorAt", 0))

    fun failed(message: String) = prefs.edit().putString("error", message).putLong("errorAt", System.currentTimeMillis()).apply()

    /** Blocking. Stores the token, the Zentrale's data and the restaurant's last copy (for local.js to take). */
    fun pair(code: String): JSONObject {
        val body = JSONObject().put("code", code).put("name", deviceName()).put("app", BuildConfig.VERSION_NAME)
        val r = call("/api/device/pair", body, null)
        val siteId = r.getString("siteId")
        if (!store.save("central", r.getJSONObject("central").toString())) throw IOException("Speichern auf dem Tablet fehlgeschlagen.")
        val site = r.optJSONObject("site")
        store.save("restore", (site ?: JSONObject()).toString())
        store.save("tablet", JSONObject().put("siteId", siteId).put("pairedAt", System.currentTimeMillis()).toString())
        prefs.edit().clear()
            .putString("token", r.getString("token")).putString("siteId", siteId)
            .putLong("pairedAt", System.currentTimeMillis()).putLong("lastSync", System.currentTimeMillis())
            .apply()
        schedule(context)
        return JSONObject().put("siteId", siteId).put("restore", site != null)
    }

    /** Blocking. Sends the records if they changed; true when newer Zentrale data was stored. */
    fun sync(): Boolean {
        val token = prefs.getString("token", null) ?: return false
        val site = store.load("site")?.let { runCatching { JSONObject(it) }.getOrNull() }
        val central = store.load("central")?.let { runCatching { JSONObject(it) }.getOrNull() }
        val body = JSONObject().put("app", BuildConfig.VERSION_NAME)
            .put("centralUpdatedAt", central?.optJSONObject("config")?.optString("updatedAt") ?: JSONObject.NULL)
        val siteAt = site?.optString("updatedAt") ?: ""
        val sendSite = site != null && site.optString("siteId") == prefs.getString("siteId", null) && siteAt != prefs.getString("sentSite", null)
        if (sendSite) body.put("site", site)
        val r = try {
            call("/api/device/sync", body, token)
        } catch (e: Revoked) {
            prefs.edit().remove("token").putBoolean("revoked", true).apply()
            WorkManager.getInstance(context).cancelAllWorkByTag(TAG)
            throw e
        }
        val changed = r.optJSONObject("central")?.let { store.save("central", it.toString()) } ?: false
        prefs.edit().putLong("lastSync", System.currentTimeMillis()).remove("error").apply {
            if (sendSite) putString("sentSite", siteAt)
        }.apply()
        // A new app version is looked for with every exchange; its errors do not fail the sync.
        runCatching { Updater(context).check() }
        return changed
    }

    private fun call(path: String, body: JSONObject, token: String?): JSONObject {
        val c = URL(url + path).openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"
            c.connectTimeout = 20_000
            c.readTimeout = 60_000
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            if (token != null) c.setRequestProperty("Authorization", "Bearer $token")
            val bytes = body.toString().toByteArray()
            c.setFixedLengthStreamingMode(bytes.size)
            c.outputStream.use { it.write(bytes) }
            val code = c.responseCode
            val text = (if (code < 400) c.inputStream else c.errorStream)?.use { it.readBytes().toString(Charsets.UTF_8) } ?: ""
            val json = runCatching { JSONObject(text) }.getOrNull() ?: JSONObject()
            if (code == 401 && json.optBoolean("revoked")) throw Revoked()
            if (code >= 500) throw IOException("Zentrale meldet Fehler $code.")
            if (code >= 400) throw Refused(json.optString("error").ifEmpty { "Zentrale lehnt ab ($code)." })
            return json
        } finally {
            c.disconnect()
        }
    }

    private fun deviceName() = (Build.MANUFACTURER.replaceFirstChar { it.uppercase() } + " " + Build.MODEL).take(60)

    companion object {
        private const val TAG = "haccp-zentrale"

        /** Set by the screen: the Zentrale's data changed, the page should read it again. */
        @Volatile var onCentralChanged: (() -> Unit)? = null

        private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

        /** After a change on the tablet: send within about 2 minutes, or as soon as there is internet. */
        fun changed(context: Context) {
            if (!Zentrale(context).paired) return
            val work = OneTimeWorkRequestBuilder<SyncWorker>()
                .setInitialDelay(2, TimeUnit.MINUTES)
                .setConstraints(online)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES)
                .addTag(TAG)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork("haccp-sync-change", ExistingWorkPolicy.KEEP, work)
        }

        /** Hourly, and once now (at app start), whenever there is internet. */
        fun schedule(context: Context) {
            if (!Zentrale(context).paired) return
            val wm = WorkManager.getInstance(context)
            wm.enqueueUniquePeriodicWork("haccp-sync-hourly", ExistingPeriodicWorkPolicy.KEEP,
                PeriodicWorkRequestBuilder<SyncWorker>(1, TimeUnit.HOURS).setConstraints(online).addTag(TAG).build())
            wm.enqueueUniqueWork("haccp-sync-start", ExistingWorkPolicy.REPLACE,
                OneTimeWorkRequestBuilder<SyncWorker>().setConstraints(online).addTag(TAG).build())
        }
    }
}
