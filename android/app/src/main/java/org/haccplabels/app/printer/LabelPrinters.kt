package org.haccplabels.app.printer

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import android.util.Base64
import com.sunmi.externalprinterlibrary2.ConnectCallback
import com.sunmi.externalprinterlibrary2.ResultCallback
import com.sunmi.externalprinterlibrary2.SearchCallback
import com.sunmi.externalprinterlibrary2.SearchMethod
import com.sunmi.externalprinterlibrary2.StatusCallback
import com.sunmi.externalprinterlibrary2.SunmiPrinterManager
import com.sunmi.externalprinterlibrary2.printer.CloudPrinter
import com.sunmi.externalprinterlibrary2.style.CloudPrinterStatus
import org.haccplabels.app.Store
import org.json.JSONObject
import java.io.File

/**
 * The tablet's label printer: a Sunmi NT32x over USB, network or Bluetooth, through Sunmi's
 * external printer SDK. The choice is this tablet's own setting and never leaves it.
 *
 * Debug builds also offer a "Testdrucker" that writes the printer commands and the label picture
 * to files/haccp/print-log, so printing can be tested without a printer.
 *
 * Every result reaches the page as an event: [emit] with found, searchDone, status or printed.
 */
class LabelPrinters(
    private val context: Context,
    private val debug: Boolean,
    private val emit: (JSONObject) -> Unit
) {
    private val prefs = context.getSharedPreferences("printer", Context.MODE_PRIVATE)
    private val main = Handler(Looper.getMainLooper())
    private val sdk: SunmiPrinterManager get() = SunmiPrinterManager.getInstance()
    private val found = mutableMapOf<String, CloudPrinter>()
    private var current: CloudPrinter? = null
    private var searching: Int? = null

    // --- Settings ---------------------------------------------------------------------------

    private fun saved(): JSONObject? = prefs.getString("config", null)?.let { runCatching { JSONObject(it) }.getOrNull() }

    /** The chosen printer and its settings, or null. The page reads this to decide how to print. */
    fun info(): JSONObject? = saved()?.put("connected", current?.isConnected == true || saved()?.optString("conn") == "log")

    fun use(choice: JSONObject) {
        val keep = saved()
        val config = JSONObject()
            .put("conn", choice.getString("conn"))
            .put("name", choice.optString("name", "Drucker"))
            .put("address", choice.optString("address"))
            .put("port", choice.optInt("port", DEFAULT_PORT))
            .put("mac", choice.optString("mac"))
            .put("vid", choice.optInt("vid"))
            .put("pid", choice.optInt("pid"))
        for (k in SETTINGS) config.put(k, keep?.opt(k) ?: DEFAULTS[k])
        release()
        prefs.edit().putString("config", config.toString()).apply()
        status()
    }

    fun settings(values: JSONObject) {
        val config = saved() ?: return
        config.put("gapMm", values.optDouble("gapMm", 2.0).coerceIn(0.0, 10.0))
        config.put("offsetMm", values.optDouble("offsetMm", 0.0).coerceIn(-10.0, 10.0))
        config.put("density", values.optInt("density", 8).coerceIn(0, 15))
        config.put("flip", values.optBoolean("flip", false))
        prefs.edit().putString("config", config.toString()).apply()
    }

    fun forget() {
        release()
        prefs.edit().remove("config").apply()
    }

    // --- Finding a printer ----------------------------------------------------------------------

    fun search(method: String) {
        stopSearch()
        if (method == "log") {
            if (debug) emit(event("found").put("printer", JSONObject().put("conn", "log").put("name", "Testdrucker (Protokoll)").put("id", "log")))
            emit(event("searchDone"))
            return
        }
        val m = METHODS[method] ?: return emit(event("searchDone").put("error", "Unbekannte Suche."))
        found.clear()
        try {
            searching = m
            sdk.searchCloudPrinter(context, m, SearchCallback { p -> main.post { onFound(method, p) } })
            main.postDelayed({ if (searching == m) { stopSearch(); emit(event("searchDone")) } }, SEARCH_MS)
        } catch (e: Exception) {
            searching = null
            emit(event("searchDone").put("error", message(e)))
        }
    }

    fun searchRefused(text: String) = emit(event("searchDone").put("error", text))

    private fun onFound(method: String, p: CloudPrinter) {
        val i = p.cloudPrinterInfo
        val printer = JSONObject().put("conn", method).put("name", i.name ?: "Sunmi")
            .put("address", i.address ?: "").put("port", i.port).put("mac", i.mac ?: "").put("vid", i.vid).put("pid", i.pid)
        val id = idOf(printer)
        if (found.put(id, p) == null) emit(event("found").put("printer", printer.put("id", id)))
    }

    fun stopSearch() {
        val m = searching ?: return
        searching = null
        runCatching { sdk.stopSearch(context, m) }
    }

    // --- Using it -----------------------------------------------------------------------------

    /** Connects to the saved printer: by address on the network, otherwise by finding it again. */
    private fun connect(done: (CloudPrinter?, String?) -> Unit) {
        val config = saved() ?: return done(null, "Kein Drucker eingerichtet.")
        current?.let { if (it.isConnected) return done(it, null) }
        val id = idOf(config)
        val printer = when (config.getString("conn")) {
            "lan" -> runCatching { sdk.createCloudPrinter(config.getString("address"), config.optInt("port", DEFAULT_PORT)) }.getOrNull()
            else -> found[id]
        }
        if (printer == null) {
            // USB and Bluetooth printers are found again by their id; the search reports back here.
            val method = METHODS[config.getString("conn")] ?: return done(null, "Unbekannte Verbindung.")
            var finished = false
            try {
                searching = method
                sdk.searchCloudPrinter(context, method, SearchCallback { p ->
                    main.post {
                        val i = p.cloudPrinterInfo
                        val pid = idOf(JSONObject().put("conn", config.getString("conn")).put("address", i.address ?: "").put("port", i.port).put("mac", i.mac ?: "").put("vid", i.vid).put("pid", i.pid))
                        found[pid] = p
                        if (!finished && pid == id) { finished = true; stopSearch(); open(p, done) }
                    }
                })
            } catch (e: Exception) {
                searching = null
                return done(null, message(e))
            }
            main.postDelayed({ if (!finished) { finished = true; stopSearch(); done(null, "Drucker nicht gefunden. Ist er eingeschaltet und verbunden?") } }, SEARCH_MS)
            return
        }
        open(printer, done)
    }

    private fun open(printer: CloudPrinter, done: (CloudPrinter?, String?) -> Unit) {
        var answered = false
        val once = { p: CloudPrinter?, e: String? -> main.post { if (!answered) { answered = true; done(p, e) } } }
        main.postDelayed({ once(null, "Keine Verbindung zum Drucker (Zeitüberschreitung).") }, CONNECT_MS)
        try {
            printer.connect(context, object : ConnectCallback {
                override fun onConnect() { current = printer; once(printer, null) }
                override fun onFailed(error: String?) { once(null, "Verbindung fehlgeschlagen: " + (error ?: "unbekannt")) }
                override fun onDisConnect() { main.post { if (current === printer) current = null } }
            })
        } catch (e: Exception) {
            once(null, message(e))
        }
    }

    fun status() {
        val config = saved() ?: return emit(event("status").put("ok", false).put("text", "Kein Drucker eingerichtet."))
        if (config.getString("conn") == "log") return emit(event("status").put("ok", true).put("text", "Testdrucker bereit."))
        connect { p, error ->
            if (p == null) return@connect emit(event("status").put("ok", false).put("text", error))
            try {
                p.getDeviceState(StatusCallback { s -> main.post { emit(event("status").put("ok", s == CloudPrinterStatus.RUNNING).put("text", statusText(s))) } })
            } catch (e: Exception) {
                emit(event("status").put("ok", false).put("text", message(e)))
            }
        }
    }

    /**
     * Prints one label picture [copies] times, or with "pages" several different pictures once each.
     * The pictures come from the page as PNG, at 8 dots per mm.
     */
    fun print(job: JSONObject) {
        val config = saved() ?: return emit(event("printed").put("ok", false).put("error", "Kein Drucker eingerichtet."))
        val labels: List<Bitmap>
        try {
            val pages = job.optJSONArray("pages")
            val pngs = if (pages != null && pages.length() > 0) List(minOf(pages.length(), MAX_PAGES)) { pages.getString(it) } else listOf(job.getString("png"))
            labels = pngs.map { b64 ->
                val png = Base64.decode(b64, Base64.DEFAULT)
                BitmapFactory.decodeByteArray(png, 0, png.size) ?: throw IllegalArgumentException("Bild fehlt")
            }
        } catch (e: Exception) {
            return emit(event("printed").put("ok", false).put("error", "Etikett konnte nicht erstellt werden."))
        }
        val setup = Tspl.Setup(
            widthMm = job.optDouble("widthMm", 58.0), heightMm = job.optDouble("heightMm", 40.0),
            gapMm = config.optDouble("gapMm", 2.0), offsetMm = config.optDouble("offsetMm", 0.0),
            density = config.optInt("density", 8), flip = config.optBoolean("flip", false)
        )
        val data = Tspl.job(labels, setup, job.optInt("copies", 1))
        if (config.getString("conn") == "log") return emit(writeLog(data, labels.first()))
        connect { p, error ->
            if (p == null) return@connect emit(event("printed").put("ok", false).put("error", error))
            var answered = false
            val answer = { ok: Boolean, e: String? ->
                main.post { if (!answered) { answered = true; emit(event("printed").put("ok", ok).also { if (e != null) it.put("error", e) }) } }
            }
            main.postDelayed({ answer(false, "Keine Antwort vom Drucker.") }, PRINT_MS)
            try {
                p.clearTransBuffer()
                p.appendRawData(data)
                p.commitTransBuffer(object : ResultCallback {
                    override fun onComplete() { answer(true, null) }
                    override fun onFailed(status: CloudPrinterStatus?) { answer(false, statusText(status)) }
                })
            } catch (e: Exception) {
                answer(false, message(e))
            }
        }
    }

    fun release() {
        stopSearch()
        current?.let { runCatching { it.release(context) } }
        current = null
    }

    // --- Helpers ----------------------------------------------------------------------------

    private fun writeLog(data: ByteArray, label: Bitmap): JSONObject {
        return try {
            val dir = File(context.filesDir, "haccp/print-log").apply { mkdirs() }
            val name = Store.stamp(System.currentTimeMillis())
            File(dir, "$name.tspl").writeBytes(data)
            File(dir, "$name.png").outputStream().use { label.compress(Bitmap.CompressFormat.PNG, 100, it) }
            dir.listFiles()?.sortedBy { it.name }?.dropLast(40)?.forEach { it.delete() }
            event("printed").put("ok", true).put("log", "$name.tspl")
        } catch (e: Exception) {
            event("printed").put("ok", false).put("error", message(e))
        }
    }

    private fun idOf(p: JSONObject): String = when (p.optString("conn")) {
        "lan" -> "lan:" + p.optString("address") + ":" + p.optInt("port", DEFAULT_PORT)
        "bt" -> "bt:" + p.optString("mac")
        "usb" -> "usb:" + p.optInt("vid") + ":" + p.optInt("pid")
        else -> p.optString("conn")
    }

    private fun event(type: String) = JSONObject().put("event", type)

    private fun message(e: Exception) = e.message ?: e.javaClass.simpleName

    private fun statusText(s: CloudPrinterStatus?): String = when (s) {
        CloudPrinterStatus.RUNNING -> "Bereit."
        CloudPrinterStatus.OFFLINE -> "Drucker nicht erreichbar."
        CloudPrinterStatus.NEAR_OUT_PAPER -> "Etiketten gehen bald aus."
        CloudPrinterStatus.OUT_PAPER -> "Keine Etiketten mehr eingelegt."
        CloudPrinterStatus.JAM_PAPER -> "Papierstau."
        CloudPrinterStatus.PICK_PAPER -> "Etikett noch nicht entnommen."
        CloudPrinterStatus.COVER -> "Deckel offen."
        CloudPrinterStatus.OVER_HOT -> "Druckkopf überhitzt."
        CloudPrinterStatus.MOTOR_HOT -> "Motor überhitzt."
        else -> "Status unbekannt."
    }

    companion object {
        private const val DEFAULT_PORT = 9100
        private const val SEARCH_MS = 10_000L
        private const val CONNECT_MS = 15_000L
        private const val PRINT_MS = 30_000L
        private const val MAX_PAGES = 20
        private val METHODS = mapOf("usb" to SearchMethod.USB, "lan" to SearchMethod.LAN, "bt" to SearchMethod.BT)
        private val SETTINGS = listOf("gapMm", "offsetMm", "density", "flip")
        private val DEFAULTS = mapOf<String, Any>("gapMm" to 2.0, "offsetMm" to 0.0, "density" to 8, "flip" to false)
    }
}
