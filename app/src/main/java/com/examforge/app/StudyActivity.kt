package com.examforge.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject

/** Panel de estudio, práctica, simulacros y administración (app.html). */
class StudyActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var store: Store
    private val main = Handler(Looper.getMainLooper())
    private var pendingSave: String? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = Store(this)
        web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.allowFileAccess = true
        web.webChromeClient = WebChromeClient()
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean {
                if (url != null && url.startsWith("http")) {
                    try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (e: Exception) {}
                    return true
                }
                return false
            }
        }
        web.addJavascriptInterface(Bridge(), "Android")
        setContentView(web)
        val route = intent.getStringExtra(EXTRA_ROUTE) ?: "panel"
        web.loadUrl("file:///android_asset/app.html#$route")
    }

    @Deprecated("Back del sistema")
    override fun onBackPressed() {
        web.evaluateJavascript("window.onBack ? window.onBack() : false") { r ->
            if (r != "true") finish()
        }
    }

    private fun js(code: String) = main.post { web.evaluateJavascript(code, null) }

    @Deprecated("Resultado del selector de archivos")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        val uri = data?.data
        if (requestCode == REQ_SAVE) {
            val content = pendingSave; pendingSave = null
            var ok = false
            if (resultCode == RESULT_OK && uri != null && content != null) {
                try {
                    contentResolver.openOutputStream(uri, "wt")?.use { it.write(content.toByteArray(Charsets.UTF_8)) }
                    ok = true
                } catch (e: Exception) {
                    store.log("No se pudo guardar el archivo: ${e.message}")
                }
            }
            if (ok) store.log("Archivo exportado")
            js("window.onSaved && window.onSaved($ok)")
        } else if (requestCode == REQ_OPEN && resultCode == RESULT_OK && uri != null) {
            try {
                val text = contentResolver.openInputStream(uri)?.use { it.readBytes().toString(Charsets.UTF_8) } ?: ""
                js("window.onImport && window.onImport(" + JSONObject.quote(text) + ")")
            } catch (e: Exception) {
                js("window.onImport && window.onImport('')")
            }
        }
    }

    inner class Bridge : BaseBridge(store) {
        @JavascriptInterface override fun leave() { main.post { finish() } }

        @JavascriptInterface override fun saveFile(name: String, mime: String, content: String) {
            main.post {
                pendingSave = content
                val i = Intent(Intent.ACTION_CREATE_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(mime)
                    .putExtra(Intent.EXTRA_TITLE, name)
                @Suppress("DEPRECATION")
                startActivityForResult(i, REQ_SAVE)
            }
        }

        @JavascriptInterface override fun importFile() {
            main.post {
                val i = Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*")
                @Suppress("DEPRECATION")
                startActivityForResult(i, REQ_OPEN)
            }
        }
    }

    companion object {
        const val EXTRA_ROUTE = "route"
        private const val REQ_SAVE = 41
        private const val REQ_OPEN = 42
    }
}
