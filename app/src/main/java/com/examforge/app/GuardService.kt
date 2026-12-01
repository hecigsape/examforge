package com.examforge.app

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.view.accessibility.AccessibilityEvent

/**
 * Solo escucha qué app pasa al frente (TYPE_WINDOW_STATE_CHANGED).
 * Si es una app bloqueada y no tiene tiempo de gracia, abre la pregunta encima.
 */
class GuardService : AccessibilityService() {
    private lateinit var store: Store
    private var lastLaunch = 0L
    private var lastPkg = ""

    override fun onServiceConnected() {
        super.onServiceConnected()
        store = Store(this)
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null || event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        if (!::store.isInitialized) store = Store(this)
        val pkg = event.packageName?.toString() ?: return
        if (pkg == packageName) return
        if (QuizActivity.showing) return
        if (!store.isLocked(pkg)) return
        val now = System.currentTimeMillis()
        if (pkg == lastPkg && now - lastLaunch < 1500) return
        lastPkg = pkg; lastLaunch = now

        val label = try {
            packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
        } catch (e: Exception) { pkg }

        val i = Intent(this, QuizActivity::class.java)
            .putExtra(QuizActivity.EXTRA_PKG, pkg)
            .putExtra(QuizActivity.EXTRA_LABEL, label)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        startActivity(i)
    }

    override fun onInterrupt() {}
}
