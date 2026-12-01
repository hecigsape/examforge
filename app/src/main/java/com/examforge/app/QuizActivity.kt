package com.examforge.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject

/** Pantalla de la pregunta. Modo "gate" (antes de abrir una app) o "practice". */
class QuizActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var store: Store
    private var pkg: String? = null
    private var label: String = ""
    private val main = Handler(Looper.getMainLooper())

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = Store(this)
        web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.allowFileAccess = true
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean {
                if (url != null && url.startsWith("http")) {
                    // Los enlaces a la documentación se abren fuera, sin desbloquear nada.
                    try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (e: Exception) {}
                    return true
                }
                return false
            }
        }
        web.addJavascriptInterface(Bridge(), "Android")
        setContentView(web)
        load(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        load(intent)
    }

    private fun load(i: Intent) {
        pkg = i.getStringExtra(EXTRA_PKG)
        label = i.getStringExtra(EXTRA_LABEL) ?: ""
        val mode = if (pkg == null) "practice" else "gate"
        web.loadUrl("file:///android_asset/quiz.html?mode=$mode&app=" + Uri.encode(label))
    }

    override fun onResume() { super.onResume(); showing = true }
    override fun onPause() { super.onPause(); showing = false }

    @Deprecated("Back del sistema")
    override fun onBackPressed() {
        if (pkg != null) giveUp() else finish()
    }

    /** Salir sin abrir la app: va al inicio del teléfono. */
    private fun giveUp() {
        store.countGiveUp()
        val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        startActivity(home)
        finish()
    }

    inner class Bridge {
        @JavascriptInterface fun stats(): String = store.statsJson()
        @JavascriptInterface fun config(): String = JSONObject()
            .put("wait", store.waitSeconds).put("grace", store.graceMinutes).toString()
        @JavascriptInterface fun record(n: String, ok: Boolean) = store.record(n, ok)
        @JavascriptInterface fun unlock() {
            main.post {
                val p = pkg
                if (p != null) { store.grant(p); store.countUnlock() }
                finish()
            }
        }
        @JavascriptInterface fun leave() { main.post { if (pkg != null) giveUp() else finish() } }
    }

    companion object {
        const val EXTRA_PKG = "pkg"
        const val EXTRA_LABEL = "label"
        @Volatile var showing = false
    }
}
