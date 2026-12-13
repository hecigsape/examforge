package com.examforge.app

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONObject

/** Configuración y progreso, guardados solo en el teléfono. */
class Store(context: Context) {
    private val dir: java.io.File = context.applicationContext.filesDir
    val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences("examforge", Context.MODE_PRIVATE)

    var blocked: Set<String>
        get() = prefs.getStringSet(KEY_BLOCKED, emptySet())?.toSet() ?: emptySet()
        set(v) { prefs.edit().putStringSet(KEY_BLOCKED, HashSet(v)).apply() }

    /** Minutos libres en una app después de acertar. */
    var graceMinutes: Int
        get() = prefs.getInt("grace", 10)
        set(v) { prefs.edit().putInt("grace", v).apply() }

    /** Segundos de espera después de un error antes de la siguiente pregunta. */
    var waitSeconds: Int
        get() = prefs.getInt("wait", 5)
        set(v) { prefs.edit().putInt("wait", v).apply() }

    var paused: Boolean
        get() = prefs.getBoolean("paused", false)
        set(v) { prefs.edit().putBoolean("paused", v).apply() }

    fun graceUntil(pkg: String): Long = prefs.getLong("until_$pkg", 0L)

    fun grant(pkg: String) {
        val until = System.currentTimeMillis() + graceMinutes * 60_000L
        prefs.edit().putLong("until_$pkg", until).apply()
    }

    fun isLocked(pkg: String): Boolean =
        !paused && pkg in blocked && System.currentTimeMillis() > graceUntil(pkg)

    /** Estadísticas por pregunta: {"n": [aciertos, errores, últimaVez]}. */
    fun statsJson(): String = prefs.getString("stats", "{}") ?: "{}"

    fun record(n: String, ok: Boolean) {
        val o = try { JSONObject(statsJson()) } catch (e: Exception) { JSONObject() }
        val a = o.optJSONArray(n)
        val right = (a?.optInt(0) ?: 0) + if (ok) 1 else 0
        val wrong = (a?.optInt(1) ?: 0) + if (ok) 0 else 1
        o.put(n, org.json.JSONArray().put(right).put(wrong).put(System.currentTimeMillis()))
        val e = prefs.edit().putString("stats", o.toString())
            .putInt("answered", prefs.getInt("answered", 0) + 1)
        if (ok) e.putInt("correct", prefs.getInt("correct", 0) + 1)
        e.apply()
    }

    fun countGiveUp() { prefs.edit().putInt("gaveup", prefs.getInt("gaveup", 0) + 1).apply() }
    fun countUnlock() { prefs.edit().putInt("unlocks", prefs.getInt("unlocks", 0) + 1).apply() }

    val answered get() = prefs.getInt("answered", 0)
    val correct get() = prefs.getInt("correct", 0)
    val gaveUp get() = prefs.getInt("gaveup", 0)
    val unlocks get() = prefs.getInt("unlocks", 0)
    val seenQuestions: Int get() {
        val seen = HashSet<String>()
        try { JSONObject(statsJson()).keys().forEach { seen.add(it) } } catch (e: Exception) {}
        readFile(ATTEMPTS).lineSequence().filter { it.isNotBlank() }.forEach {
            try { seen.add(JSONObject(it).getString("n")) } catch (e: Exception) {}
        }
        return seen.size
    }

    /** Registro de diagnóstico: últimas 300 líneas, solo en el teléfono. */
    @Synchronized
    fun log(msg: String) {
        val t = java.text.SimpleDateFormat("dd/MM HH:mm:ss", java.util.Locale.US).format(java.util.Date())
        val lines = (prefs.getString("log", "") ?: "").split('\n').filter { it.isNotEmpty() }.takeLast(299)
        prefs.edit().putString("log", (lines + "$t  $msg").joinToString("\n")).apply()
        android.util.Log.i("ExamForge", msg)
    }

    fun logText(): String = prefs.getString("log", "") ?: ""
    fun clearLog() { prefs.edit().remove("log").apply() }

    /* ---------- respuestas y simulacros: una línea JSON por registro ---------- */
    private fun file(name: String) = java.io.File(dir, name)

    @Synchronized
    fun appendLine(name: String, line: String) {
        val clean = line.replace('\n', ' ').trim()
        if (clean.isNotEmpty()) file(name).appendText(clean + "\n")
    }

    @Synchronized
    fun readFile(name: String): String = file(name).let { if (it.exists()) it.readText() else "" }

    @Synchronized
    fun writeFile(name: String, content: String) { file(name).writeText(content) }

    fun countAnswer(ok: Boolean) {
        val e = prefs.edit().putInt("answered", prefs.getInt("answered", 0) + 1)
        if (ok) e.putInt("correct", prefs.getInt("correct", 0) + 1)
        e.apply()
    }

    @Synchronized
    fun clearProgress() {
        file(ATTEMPTS).delete(); file(SIMS).delete()
        prefs.edit().remove("stats").remove("answered").remove("correct").apply()
    }

    companion object {
        const val KEY_BLOCKED = "blocked"
        const val ATTEMPTS = "attempts.jsonl"
        const val SIMS = "sims.jsonl"
    }
}
