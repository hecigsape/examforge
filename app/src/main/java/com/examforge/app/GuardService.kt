package com.examforge.app

import android.accessibilityservice.AccessibilityService
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.PixelFormat
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.ContextThemeWrapper
import android.view.KeyEvent
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import org.json.JSONObject

/**
 * Escucha qué app pasa al frente (TYPE_WINDOW_STATE_CHANGED).
 * Si es una app bloqueada sin tiempo de gracia, dibuja la pregunta encima
 * como ventana de accesibilidad (TYPE_ACCESSIBILITY_OVERLAY). Esa ventana no
 * depende del permiso "Mostrar sobre otras apps" ni de las restricciones para
 * abrir pantallas desde segundo plano. Si falla, intenta abrir QuizActivity.
 */
class GuardService : AccessibilityService() {
    private lateinit var store: Store
    private val main = Handler(Looper.getMainLooper())
    private var overlay: FrameLayout? = null
    private var overlayPkg: String? = null
    private var lastFront = ""
    private var lastLaunch = 0L

    override fun onServiceConnected() {
        super.onServiceConnected()
        store = Store(this)
        store.log("Servicio conectado. Apps bloqueadas: ${store.blocked.size}. Pausa: ${store.paused}")
    }

    override fun onUnbind(intent: Intent?): Boolean {
        if (::store.isInitialized) store.log("Servicio desconectado por el sistema")
        removeOverlay()
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        if (::store.isInitialized) store.log("Servicio destruido")
        removeOverlay()
        super.onDestroy()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null || event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        if (!::store.isInitialized) store = Store(this)
        val pkg = event.packageName?.toString() ?: return
        if (pkg == packageName || ignorable(pkg)) return

        val changed = pkg != lastFront
        lastFront = pkg

        // Con la pregunta en pantalla: si el usuario se fue a otra app (por ejemplo, al inicio), se quita.
        if (overlay != null && pkg != overlayPkg) {
            store.log("Salió a $pkg con la pregunta abierta: se quita la pregunta")
            removeOverlay()
        }

        val blocked = pkg in store.blocked
        if (!blocked) {
            if (changed) store.log("Al frente: $pkg")
            return
        }
        val now = System.currentTimeMillis()
        when {
            store.paused -> { if (changed) store.log("Al frente: $pkg (bloqueada, pero el bloqueo está en pausa)"); return }
            now <= store.graceUntil(pkg) -> {
                if (changed) store.log("Al frente: $pkg (bloqueada, con tiempo libre ${(store.graceUntil(pkg) - now) / 60000 + 1} min)")
                return
            }
        }
        if (overlay != null && overlayPkg == pkg) return
        if (now - lastLaunch < 1200) return
        lastLaunch = now
        store.log("Al frente: $pkg (bloqueada): se muestra la pregunta")
        showGate(pkg)
    }

    /** Teclado y barra de sistema no cuentan como "cambiar de app". */
    private fun ignorable(pkg: String): Boolean {
        if (pkg == "com.android.systemui" || pkg == "android") return true
        val ime = Settings.Secure.getString(contentResolver, Settings.Secure.DEFAULT_INPUT_METHOD) ?: return false
        return ime.startsWith("$pkg/")
    }

    private fun labelOf(pkg: String): String = try {
        packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
    } catch (e: Exception) { pkg }

    @SuppressLint("SetJavaScriptEnabled")
    private fun showGate(pkg: String) {
        val label = labelOf(pkg)
        try {
            removeOverlay()
            val ctx = ContextThemeWrapper(this, R.style.AppTheme)
            val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
            val frame = object : FrameLayout(ctx) {
                override fun dispatchKeyEvent(e: KeyEvent): Boolean {
                    if (e.keyCode == KeyEvent.KEYCODE_BACK) {
                        if (e.action == KeyEvent.ACTION_UP) giveUp()
                        return true
                    }
                    return super.dispatchKeyEvent(e)
                }
            }
            frame.setBackgroundColor(resources.getColor(R.color.bg, ctx.theme))
            val web = WebView(ctx)
            web.settings.javaScriptEnabled = true
            web.settings.domStorageEnabled = true
            web.settings.allowFileAccess = true
            web.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean {
                    if (url != null && url.startsWith("http")) {
                        try {
                            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                        } catch (e: Exception) {}
                        return true
                    }
                    return false
                }
            }
            web.addJavascriptInterface(Bridge(pkg), "Android")
            frame.addView(web, FrameLayout.LayoutParams(-1, -1))
            val lp = WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                0,
                PixelFormat.OPAQUE
            )
            wm.addView(frame, lp)
            overlay = frame
            overlayPkg = pkg
            web.loadUrl("file:///android_asset/quiz.html?mode=gate&app=" + Uri.encode(label))
            store.log("Pregunta mostrada sobre $label")
        } catch (e: Throwable) {
            store.log("No se pudo dibujar la pregunta (${e.javaClass.simpleName}: ${e.message}). Se intenta abrir la pantalla")
            overlay = null; overlayPkg = null
            try {
                startActivity(
                    Intent(this, QuizActivity::class.java)
                        .putExtra(QuizActivity.EXTRA_PKG, pkg)
                        .putExtra(QuizActivity.EXTRA_LABEL, label)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                )
                store.log("Pantalla de pregunta solicitada")
            } catch (e2: Throwable) {
                store.log("Tampoco se pudo abrir la pantalla: ${e2.javaClass.simpleName}: ${e2.message}")
            }
        }
    }

    private fun removeOverlay() {
        val v = overlay ?: return
        overlay = null
        overlayPkg = null
        try {
            (getSystemService(Context.WINDOW_SERVICE) as WindowManager).removeView(v)
            (v.getChildAt(0) as? WebView)?.destroy()
        } catch (e: Throwable) {}
    }

    private fun giveUp() {
        store.countGiveUp()
        store.log("Decidiste no entrar: vuelta al inicio")
        removeOverlay()
        performGlobalAction(GLOBAL_ACTION_HOME)
    }

    inner class Bridge(private val pkg: String) {
        @JavascriptInterface fun stats(): String = store.statsJson()
        @JavascriptInterface fun config(): String = JSONObject()
            .put("wait", store.waitSeconds).put("grace", store.graceMinutes).toString()
        @JavascriptInterface fun record(n: String, ok: Boolean) = store.record(n, ok)
        @JavascriptInterface fun unlock() {
            main.post {
                store.grant(pkg)
                store.countUnlock()
                store.log("Respuesta correcta: ${store.graceMinutes} min libres en $pkg")
                removeOverlay()
            }
        }
        @JavascriptInterface fun leave() { main.post { giveUp() } }
    }

    override fun onInterrupt() {}
}
