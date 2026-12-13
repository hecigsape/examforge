package com.examforge.app

import android.app.Activity
import android.app.AlertDialog
import android.content.ComponentName
import android.content.Intent
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.text.Editable
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.BaseAdapter
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.Spinner
import android.widget.Switch
import android.widget.TextView

/** Configuración: permisos, apps bloqueadas, tiempos y práctica libre. */
class MainActivity : Activity() {
    private lateinit var store: Store
    private lateinit var stats: TextView
    private lateinit var accStatus: TextView
    private lateinit var accBtn: Button
    private lateinit var ovStatus: TextView
    private lateinit var ovBtn: Button
    private lateinit var appsTitle: TextView
    private lateinit var logView: TextView
    private val adapter = AppsAdapter()
    private var all: List<AppItem> = emptyList()
    private var query = ""

    data class AppItem(val pkg: String, val label: String, val icon: Drawable?)

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
    private fun col(id: Int) = resources.getColor(id, theme)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = Store(this)
        val list = ListView(this)
        list.divider = null
        list.addHeaderView(header(), null, false)
        list.adapter = adapter
        list.onItemClickListener = AdapterView.OnItemClickListener { _, _, pos, _ ->
            val item = adapter.getItem(pos - list.headerViewsCount)
            val b = store.blocked.toMutableSet()
            if (!b.add(item.pkg)) b.remove(item.pkg)
            store.blocked = b
            adapter.notifyDataSetChanged()
            updateAppsTitle()
        }
        setContentView(list)
        loadApps()
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    private fun card(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(14), dp(16), dp(14))
        background = GradientDrawable().apply {
            setColor(col(R.color.card)); cornerRadius = dp(14).toFloat(); setStroke(dp(1), col(R.color.line))
        }
        layoutParams = LinearLayout.LayoutParams(-1, -2).apply { setMargins(0, dp(6), 0, dp(6)) }
    }

    private fun text(s: String, size: Float = 15f, bold: Boolean = false, color: Int = R.color.ink) =
        TextView(this).apply {
            text = s; textSize = size; setTextColor(col(color))
            if (bold) typeface = Typeface.DEFAULT_BOLD
        }

    private fun header(): View {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(20), dp(16), dp(8))
        }
        root.addView(text("ExamForge", 26f, true))
        root.addView(text("Una pregunta del examen PMLE antes de cada distracción.", 14f, color = R.color.muted))
        stats = text("", 14f, color = R.color.accent).apply { setPadding(0, dp(8), 0, dp(4)) }
        root.addView(stats)

        // Estudio: panel, práctica, simulacro y administración
        val study = card()
        study.addView(text("Estudio", 16f, true))
        val grid = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        listOf("panel" to "Panel de diagnóstico", "practicar" to "Practicar", "simulacro" to "Simulacro", "admin" to "Administración").chunked(2).forEach { pair ->
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            pair.forEach { (route, label) ->
                row.addView(Button(this).apply {
                    text = label
                    setOnClickListener {
                        startActivity(Intent(this@MainActivity, StudyActivity::class.java).putExtra(StudyActivity.EXTRA_ROUTE, route))
                    }
                }, LinearLayout.LayoutParams(0, -2, 1f))
            }
            grid.addView(row)
        }
        study.addView(grid)
        root.addView(study)

        // Paso 1: accesibilidad
        val c1 = card()
        c1.addView(text("1. Servicio de accesibilidad", 16f, true))
        accStatus = text("", 14f, color = R.color.muted)
        c1.addView(accStatus)
        accBtn = Button(this).apply { text = "Activar"; setOnClickListener { disclosure() } }
        c1.addView(accBtn)
        root.addView(c1)

        // Paso 2: mostrar sobre otras apps
        val c2 = card()
        c2.addView(text("2. Mostrar sobre otras apps (respaldo)", 16f, true))
        ovStatus = text("", 14f, color = R.color.muted)
        c2.addView(ovStatus)
        ovBtn = Button(this).apply {
            text = "Permitir"
            setOnClickListener {
                startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
            }
        }
        c2.addView(ovBtn)
        root.addView(c2)

        // Ajustes
        val c3 = card()
        c3.addView(text("Ajustes", 16f, true))
        c3.addView(text("Minutos libres en la app después de acertar", 14f, color = R.color.muted).apply { setPadding(0, dp(8), 0, 0) })
        val graceOpts = listOf(1, 5, 10, 15, 30, 60)
        c3.addView(spinner(graceOpts.map { "$it min" }, graceOpts.indexOf(store.graceMinutes).coerceAtLeast(0)) { store.graceMinutes = graceOpts[it] })
        c3.addView(text("Espera después de un error", 14f, color = R.color.muted).apply { setPadding(0, dp(8), 0, 0) })
        val waitOpts = listOf(3, 5, 10, 15)
        c3.addView(spinner(waitOpts.map { "$it segundos" }, waitOpts.indexOf(store.waitSeconds).coerceAtLeast(0)) { store.waitSeconds = waitOpts[it] })
        c3.addView(Switch(this).apply {
            text = "Pausar el bloqueo"
            textSize = 15f
            setTextColor(col(R.color.ink))
            isChecked = store.paused
            setPadding(0, dp(10), 0, 0)
            setOnCheckedChangeListener { _, v -> store.paused = v; refresh() }
        })
        root.addView(c3)


        // Batería: algunos fabricantes cierran el servicio para ahorrar energía.
        val c4 = card()
        c4.addView(text("3. Batería sin restricciones (recomendado)", 16f, true))
        c4.addView(text("En Xiaomi, Samsung, Motorola, Huawei y otros, el ahorro de batería puede apagar el servicio. Busca ExamForge y elige \"Sin restricciones\" o \"No optimizar\".", 14f, color = R.color.muted))
        c4.addView(Button(this).apply {
            text = "Abrir ajustes de batería"
            setOnClickListener {
                try { startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) }
                catch (e: Exception) { startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) }
            }
        })
        root.addView(c4)

        // Diagnóstico
        val c5 = card()
        c5.addView(text("Diagnóstico", 16f, true))
        c5.addView(text("Registro de lo que detecta el servicio. Si algo falla, compártelo.", 14f, color = R.color.muted))
        logView = text("", 12f, color = R.color.muted).apply {
            typeface = Typeface.MONOSPACE
            setPadding(0, dp(8), 0, dp(8))
            setTextIsSelectable(true)
        }
        c5.addView(logView)
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        row.addView(Button(this).apply {
            text = "Compartir registro"
            setOnClickListener {
                val body = diagnostics()
                startActivity(Intent.createChooser(
                    Intent(Intent.ACTION_SEND).setType("text/plain")
                        .putExtra(Intent.EXTRA_SUBJECT, "Registro de ExamForge")
                        .putExtra(Intent.EXTRA_TEXT, body), "Compartir registro"))
            }
        })
        row.addView(Button(this).apply {
            text = "Borrar"
            setOnClickListener { store.clearLog(); refresh() }
        })
        c5.addView(row)
        root.addView(c5)

        appsTitle = text("Apps que piden pregunta", 18f, true).apply { setPadding(0, dp(18), 0, dp(4)) }
        root.addView(appsTitle)
        root.addView(text("Toca una app para activarla o desactivarla.", 14f, color = R.color.muted))
        root.addView(EditText(this).apply {
            hint = "Buscar app"
            setSingleLine()
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun afterTextChanged(s: Editable?) { query = s?.toString()?.trim() ?: ""; adapter.notifyDataSetChanged() }
            })
        })
        return root
    }

    private fun spinner(items: List<String>, sel: Int, onSel: (Int) -> Unit): Spinner =
        Spinner(this).apply {
            adapter = ArrayAdapter(this@MainActivity, android.R.layout.simple_spinner_dropdown_item, items)
            setSelection(sel)
            onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(p: AdapterView<*>?, v: View?, pos: Int, id: Long) = onSel(pos)
                override fun onNothingSelected(p: AdapterView<*>?) {}
            }
        }

    private fun disclosure() {
        AlertDialog.Builder(this)
            .setTitle("Antes de activar")
            .setMessage(getString(R.string.service_description) +
                "\n\nEn la pantalla que se abre, busca \"ExamForge\" en la lista de servicios (a veces dentro de \"Apps instaladas\" o \"Servicios descargados\") y actívalo." +
                "\n\nSi Android dice que es un \"ajuste restringido\": ve a Ajustes > Apps > ExamForge, toca el menú ⋮ y elige \"Permitir ajustes restringidos\".")
            .setPositiveButton("Ir a Accesibilidad") { _, _ -> startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
            .setNegativeButton("Ahora no", null)
            .show()
    }

    private fun accessibilityOn(): Boolean {
        val s = Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
        val me = ComponentName(this, GuardService::class.java)
        return s.split(':').any { ComponentName.unflattenFromString(it) == me }
    }

    private fun refresh() {
        val acc = accessibilityOn()
        accStatus.text = if (acc) "✓ Activado" else "Desactivado: sin esto no se puede detectar qué app abres."
        accStatus.setTextColor(col(if (acc) R.color.ok else R.color.bad))
        accBtn.visibility = if (acc) View.GONE else View.VISIBLE
        val ov = Settings.canDrawOverlays(this)
        ovStatus.text = if (ov) "✓ Permitido" else "Opcional. La pregunta se dibuja desde el servicio de accesibilidad; este permiso solo se usa si eso falla."
        ovStatus.setTextColor(col(if (ov) R.color.ok else R.color.bad))
        ovBtn.visibility = if (ov) View.GONE else View.VISIBLE
        val pct = if (store.answered > 0) " · ${store.correct * 100 / store.answered}% bien" else ""
        stats.text = (if (store.paused) "⏸ Bloqueo en pausa\n" else "") +
            "${store.answered} respuestas$pct · ${store.seenQuestions} preguntas vistas\n" +
            "${store.unlocks} desbloqueos · ${store.gaveUp} veces que decidiste no entrar"
        val lines = store.logText().split('\n').filter { it.isNotEmpty() }
        logView.text = if (lines.isEmpty()) "(vacío) Abre una de tus apps bloqueadas y vuelve aquí." else lines.takeLast(25).reversed().joinToString("\n")
        updateAppsTitle()
        adapter.notifyDataSetChanged()
    }

    private fun diagnostics(): String {
        val pm = packageManager
        val v = try { pm.getPackageInfo(packageName, 0).versionName } catch (e: Exception) { "?" }
        val names = store.blocked.joinToString(", ")
        return "ExamForge $v\n" +
            "Teléfono: ${android.os.Build.MANUFACTURER} ${android.os.Build.MODEL}, Android ${android.os.Build.VERSION.RELEASE} (API ${android.os.Build.VERSION.SDK_INT})\n" +
            "Accesibilidad activa: ${accessibilityOn()} · Mostrar encima: ${Settings.canDrawOverlays(this)} · Pausa: ${store.paused}\n" +
            "Apps bloqueadas: $names\n\n" + store.logText()
    }

    private fun updateAppsTitle() {
        appsTitle.text = "Apps que piden pregunta (${store.blocked.size})"
    }

    private fun loadApps() {
        Thread {
            val pm = packageManager
            val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
            val items = pm.queryIntentActivities(launcher, 0)
                .map { it.activityInfo.packageName to it }
                .distinctBy { it.first }
                .filter { it.first != packageName }
                .map { (p, ri) -> AppItem(p, ri.loadLabel(pm).toString(), try { ri.loadIcon(pm) } catch (e: Exception) { null }) }
                .sortedBy { it.label.lowercase() }
            runOnUiThread { all = items; adapter.notifyDataSetChanged() }
        }.start()
    }

    inner class AppsAdapter : BaseAdapter() {
        private fun visible(): List<AppItem> {
            val b = store.blocked
            return all.filter { query.isEmpty() || it.label.contains(query, true) }
                .sortedWith(compareBy({ it.pkg !in b }, { it.label.lowercase() }))
        }
        private var cache: List<AppItem> = emptyList()
        override fun notifyDataSetChanged() { cache = visible(); super.notifyDataSetChanged() }
        override fun getCount() = cache.size
        override fun getItem(position: Int) = cache[position]
        override fun getItemId(position: Int) = position.toLong()
        override fun getView(position: Int, convertView: View?, parent: ViewGroup?): View {
            val item = cache[position]
            val row = (convertView as? LinearLayout) ?: LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(16), dp(8), dp(16), dp(8))
                addView(ImageView(context).apply { layoutParams = LinearLayout.LayoutParams(dp(40), dp(40)) })
                addView(TextView(context).apply {
                    textSize = 16f; setTextColor(col(R.color.ink)); setPadding(dp(14), 0, dp(8), 0)
                    layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
                })
                addView(CheckBox(context).apply { isClickable = false; isFocusable = false })
            }
            (row.getChildAt(0) as ImageView).setImageDrawable(item.icon)
            (row.getChildAt(1) as TextView).text = item.label
            (row.getChildAt(2) as CheckBox).isChecked = item.pkg in store.blocked
            return row
        }
    }
}
