package com.examforge.app

import android.webkit.JavascriptInterface
import org.json.JSONObject

/**
 * Puente entre las pantallas HTML (core.js) y el almacenamiento del teléfono.
 * Respuestas y simulacros se guardan como líneas JSON en archivos privados de la app.
 * Las subclases implementan lo que depende de la pantalla: desbloquear, salir, guardar e importar archivos.
 */
open class BaseBridge(protected val store: Store) {
    @JavascriptInterface fun config(): String = JSONObject()
        .put("wait", store.waitSeconds).put("grace", store.graceMinutes).toString()

    @JavascriptInterface fun settings(): String = store.prefs.getString("settings", "{}") ?: "{}"
    @JavascriptInterface fun setSettings(json: String) { store.prefs.edit().putString("settings", json).apply() }

    @JavascriptInterface fun attempts(): String = store.readFile(Store.ATTEMPTS)
    @JavascriptInterface fun appendAttempt(line: String) {
        store.appendLine(Store.ATTEMPTS, line)
        val ok = try { JSONObject(line).optInt("ok") == 1 } catch (e: Exception) { false }
        store.countAnswer(ok)
    }

    @JavascriptInterface fun sims(): String = store.readFile(Store.SIMS)
    @JavascriptInterface fun appendSim(line: String) = store.appendLine(Store.SIMS, line)

    /** Contadores de la versión anterior (sin detalle): solo marcan preguntas vistas. */
    @JavascriptInterface fun legacy(): String = store.statsJson()

    @JavascriptInterface fun log(): String = store.logText()

    @JavascriptInterface fun clearProgress() {
        store.clearProgress()
        store.log("Progreso borrado desde Administración")
    }

    @JavascriptInterface fun restore(attempts: String, sims: String, settings: String) {
        store.writeFile(Store.ATTEMPTS, attempts)
        store.writeFile(Store.SIMS, sims)
        store.prefs.edit().putString("settings", settings).apply()
        store.log("Respaldo importado")
    }

    @JavascriptInterface open fun unlock() {}
    @JavascriptInterface open fun leave() {}
    @JavascriptInterface open fun saveFile(name: String, mime: String, content: String) {}
    @JavascriptInterface open fun importFile() {}
}
