package org.haccplabels.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintManager
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import org.haccplabels.app.printer.LabelPrinters
import org.haccplabels.app.sync.Zentrale
import org.haccplabels.app.update.Updater
import java.util.concurrent.Executors
import org.json.JSONObject

// The interface ships inside the app and is served from this address, so it works without internet.
private const val APP_HOST = WebViewAssetLoader.DEFAULT_DOMAIN
private const val APP_URL = "https://$APP_HOST/index.html"
private const val CAMERA_REQUEST = 1
private const val FILE_REQUEST = 2
private const val BLUETOOTH_REQUEST = 2

// Sunmi scanners in broadcast mode. In keyboard mode the web app reads the keys itself.
private const val SCAN_ACTION = "com.sunmi.scanner.ACTION_DATA_CODE_RECEIVED"
private const val SCAN_EXTRA = "data"

// window.print does nothing in a WebView, so it is routed to the Android print system.
private const val PRINT_BRIDGE = """
window.print = function () {
  if (document.body.classList.contains('printing-report')) { HaccpNative.print(210, 297); return; }
  var s = getComputedStyle(document.documentElement);
  HaccpNative.print(parseFloat(s.getPropertyValue('--label-w')) || 58, parseFloat(s.getPropertyValue('--label-h')) || 40);
};
"""

class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var store: Store
    private lateinit var assets: WebViewAssetLoader
    private lateinit var printers: LabelPrinters
    private lateinit var zentrale: Zentrale
    private lateinit var updater: Updater
    private val background = Executors.newSingleThreadExecutor()
    private var pendingBluetoothSearch = false
    private var pendingCamera: PermissionRequest? = null
    private var pendingFiles: ValueCallback<Array<Uri>>? = null

    private val scanReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val code = intent.getStringExtra(SCAN_EXTRA)?.trim().orEmpty()
            if (code.isEmpty()) return
            web.evaluateJavascript("window.HaccpShell && window.HaccpShell.onScan(${JSONObject.quote(code)})", null)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        store = Store(this)
        zentrale = Zentrale(this)
        store.onSaved = { name -> if (name == "site") Zentrale.changed(applicationContext) }
        Zentrale.onCentralChanged = {
            runOnUiThread { web.evaluateJavascript("window.HaccpLocal && window.HaccpLocal.reload && window.HaccpLocal.reload()", null) }
        }
        Zentrale.schedule(applicationContext)
        updater = Updater(this)
        Updater.onChanged = {
            runOnUiThread { web.evaluateJavascript("window.HaccpShell && window.HaccpShell.onUpdate && window.HaccpShell.onUpdate()", null) }
        }
        // Also unpaired tablets look once at start; paired ones again with every exchange.
        background.execute { runCatching { updater.check() } }
        printers = LabelPrinters(this, BuildConfig.DEBUG) { event ->
            runOnUiThread { web.evaluateJavascript("window.HaccpShell && window.HaccpShell.onPrinter && window.HaccpShell.onPrinter(${JSONObject.quote(event.toString())})", null) }
        }
        assets = WebViewAssetLoader.Builder()
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        // Debug builds only: lets Chrome DevTools inspect the page for testing.
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        web = WebView(this)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            setSupportZoom(false)
            builtInZoomControls = false
            textZoom = 100
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            allowFileAccess = false
            allowContentAccess = false
        }
        web.addJavascriptInterface(Bridge(), "HaccpNative")
        web.webViewClient = Client()
        web.webChromeClient = Chrome()

        setContentView(web)
        web.loadUrl(APP_URL)
    }

    override fun onResume() {
        super.onResume()
        enterFullscreen()
        val filter = IntentFilter(SCAN_ACTION)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(scanReceiver, filter, Context.RECEIVER_EXPORTED)
        } else {
            registerReceiver(scanReceiver, filter)
        }
    }

    override fun onPause() {
        unregisterReceiver(scanReceiver)
        super.onPause()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) enterFullscreen()
    }

    override fun onDestroy() {
        Zentrale.onCentralChanged = null
        Updater.onChanged = null
        background.shutdown()
        printers.release()
        web.destroy()
        super.onDestroy()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == BLUETOOTH_REQUEST && pendingBluetoothSearch) {
            pendingBluetoothSearch = false
            if (grantResults.isNotEmpty() && grantResults.all { it == PackageManager.PERMISSION_GRANTED }) printers.search("bt")
            else printers.searchRefused("Ohne Bluetooth-Berechtigung kann nicht gesucht werden.")
            return
        }
        if (requestCode != CAMERA_REQUEST) return
        val request = pendingCamera ?: return
        pendingCamera = null
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
            request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
        } else {
            request.deny()
        }
    }

    // The picked image for a file field (task photos "Aus Galerie").
    @Deprecated("startActivityForResult is enough for one picker")
    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != FILE_REQUEST) return
        pendingFiles?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
        pendingFiles = null
    }

    @Deprecated("Handles the system back button on every supported Android version")
    override fun onBackPressed() {
        if (web.canGoBack()) web.goBack()
    }

    @Suppress("DEPRECATION")
    private fun enterFullscreen() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.insetsController?.let {
                it.hide(WindowInsets.Type.systemBars())
                it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
                View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
        }
    }

    // --- Zentrale --------------------------------------------------------------------------

    private fun syncEvent(event: JSONObject) = runOnUiThread {
        web.evaluateJavascript("window.HaccpShell && window.HaccpShell.onSync && window.HaccpShell.onSync(${JSONObject.quote(event.toString())})", null)
    }

    /** Runs an exchange with the Zentrale off the main thread and reports [type] to the page. */
    private fun zentraleJob(type: String, job: (JSONObject) -> Unit) = background.execute {
        val event = JSONObject().put("event", type)
        try {
            job(event)
            event.put("ok", true)
        } catch (e: Exception) {
            val msg = when (e) {
                is Zentrale.Refused, is Zentrale.Revoked, is Updater.Refused -> e.message
                is java.io.IOException -> "Zentrale nicht erreichbar. Bitte Internet prüfen. (" + (e.message ?: e.javaClass.simpleName) + ")"
                else -> e.message ?: e.javaClass.simpleName
            }
            if (type == "synced") zentrale.failed(msg ?: "Fehler")
            event.put("ok", false).put("error", msg)
        }
        syncEvent(event)
    }

    // Labels print at their own size; the Kontrolle report (210 × 297) on A4, where the dialog offers "Save as PDF".
    private fun print(widthMm: Double, heightMm: Double) {
        val report = widthMm == 210.0 && heightMm == 297.0
        val job = if (report) "HACCP-Kontrollbericht" else "HACCP-Etikett"
        val media = if (report) PrintAttributes.MediaSize.ISO_A4
        else PrintAttributes.MediaSize("haccp_label", "Etikett", mils(widthMm), mils(heightMm))
        val attributes = PrintAttributes.Builder()
            .setMediaSize(media)
            .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
            .build()
        val manager = getSystemService(Context.PRINT_SERVICE) as PrintManager
        manager.print(job, NotifyingAdapter(web.createPrintDocumentAdapter(job)), attributes)
    }

    // Bluetooth search needs the user's permission: nearby devices, or location before Android 12.
    private fun searchPrinters(method: String) {
        if (method == "bt") {
            val needed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
                arrayOf(android.Manifest.permission.BLUETOOTH_SCAN, android.Manifest.permission.BLUETOOTH_CONNECT)
            else arrayOf(android.Manifest.permission.ACCESS_FINE_LOCATION)
            val missing = needed.filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
            if (missing.isNotEmpty()) {
                pendingBluetoothSearch = true
                requestPermissions(missing.toTypedArray(), BLUETOOTH_REQUEST)
                return
            }
        }
        printers.search(method)
    }

    private fun mils(mm: Double) = Math.round(mm / 25.4 * 1000).toInt()

    private inner class Bridge {
        @JavascriptInterface
        fun print(widthMm: Double, heightMm: Double) {
            runOnUiThread { this@MainActivity.print(widthMm, heightMm) }
        }

        @JavascriptInterface
        fun loadFile(name: String): String? = store.load(name)

        @JavascriptInterface
        fun saveFile(name: String, json: String): Boolean = store.save(name, json)

        @JavascriptInterface
        fun archiveFile(name: String, tag: String): Boolean = store.archive(name, tag)

        @JavascriptInterface
        fun debug(): Boolean = BuildConfig.DEBUG

        // The Zentrale. Results arrive later through HaccpShell.onSync.
        @JavascriptInterface
        fun syncStatus(): String = zentrale.status().toString()

        @JavascriptInterface
        fun zentralePair(code: String) = zentraleJob("paired") { e ->
            val r = zentrale.pair(code)
            e.put("siteId", r.getString("siteId")).put("restore", r.getBoolean("restore"))
        }

        @JavascriptInterface
        fun syncNow() = zentraleJob("synced") { e -> e.put("changed", zentrale.sync()) }

        // App updates from the Zentrale. Anyone may start one: the system installer asks anyway.
        @JavascriptInterface
        fun updateStatus(): String = updater.status().toString()

        @JavascriptInterface
        fun updateCheck() = zentraleJob("updateChecked") { e -> e.put("available", updater.check(force = true)) }

        @JavascriptInterface
        fun updateInstall() = zentraleJob("updateStarted") { e ->
            if (!updater.canInstall()) {
                e.put("permission", true)
                runOnUiThread { startActivity(updater.permissionIntent()) }
            } else {
                val intent = updater.prepare()
                runOnUiThread { startActivity(intent) }
            }
        }

        // Label printer. Results arrive later through HaccpShell.onPrinter.
        @JavascriptInterface
        fun printerInfo(): String? = printers.info()?.toString()

        @JavascriptInterface
        fun printerSearch(method: String) {
            runOnUiThread { searchPrinters(method) }
        }

        @JavascriptInterface
        fun printerUse(json: String) {
            runOnUiThread { runCatching { printers.use(JSONObject(json)) } }
        }

        @JavascriptInterface
        fun printerSettings(json: String) {
            runOnUiThread { runCatching { printers.settings(JSONObject(json)) } }
        }

        @JavascriptInterface
        fun printerForget() {
            runOnUiThread { printers.forget() }
        }

        @JavascriptInterface
        fun printerStatus() {
            runOnUiThread { printers.status() }
        }

        @JavascriptInterface
        fun printLabel(json: String) {
            runOnUiThread { runCatching { printers.print(JSONObject(json)) } }
        }
    }

    private inner class Client : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
            assets.shouldInterceptRequest(request.url)

        // The bridge must never be reachable from another site.
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
            request.url.host != APP_HOST

        override fun onPageFinished(view: WebView, url: String?) {
            view.evaluateJavascript(PRINT_BRIDGE, null)
        }
    }

    // The web app may use the camera for its QR dialog. Only the app's own site gets it, and only the camera.
    private inner class Chrome : WebChromeClient() {
        override fun onPermissionRequest(request: PermissionRequest) {
            runOnUiThread {
                val wanted = PermissionRequest.RESOURCE_VIDEO_CAPTURE
                if (request.origin.host != APP_HOST || !request.resources.contains(wanted)) {
                    request.deny()
                } else if (checkSelfPermission(android.Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(arrayOf(wanted))
                } else {
                    pendingCamera?.deny()
                    pendingCamera = request
                    requestPermissions(arrayOf(android.Manifest.permission.CAMERA), CAMERA_REQUEST)
                }
            }
        }

        override fun onPermissionRequestCanceled(request: PermissionRequest) {
            if (pendingCamera == request) pendingCamera = null
        }

        // File fields open the system picker (gallery, files); the page only gets the chosen image.
        @Suppress("DEPRECATION")
        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            pendingFiles?.onReceiveValue(null)
            pendingFiles = callback
            return try {
                startActivityForResult(params.createIntent(), FILE_REQUEST)
                true
            } catch (e: Exception) {
                pendingFiles = null
                false
            }
        }
    }

    // Tells the page when the print dialog is done, as a browser would.
    private inner class NotifyingAdapter(private val inner: PrintDocumentAdapter) : PrintDocumentAdapter() {
        override fun onStart() = inner.onStart()

        override fun onLayout(
            oldAttributes: PrintAttributes?,
            newAttributes: PrintAttributes,
            cancellationSignal: CancellationSignal?,
            callback: LayoutResultCallback,
            extras: Bundle?
        ) = inner.onLayout(oldAttributes, newAttributes, cancellationSignal, callback, extras)

        override fun onWrite(
            pages: Array<out PageRange>,
            destination: ParcelFileDescriptor,
            cancellationSignal: CancellationSignal?,
            callback: WriteResultCallback
        ) = inner.onWrite(pages, destination, cancellationSignal, callback)

        override fun onFinish() {
            inner.onFinish()
            web.evaluateJavascript("window.dispatchEvent(new Event('afterprint'))", null)
        }
    }
}
