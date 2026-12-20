package group.aethon.overdrive

import android.Manifest
import android.app.Activity
import android.app.AppOpsManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.app.AlarmManager
import android.app.role.RoleManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import android.app.AlertDialog
import android.content.pm.ApplicationInfo
import android.widget.EditText
import org.json.JSONArray
import org.json.JSONObject

/** Segmented industrial gauge: 24 hard-edged blocks, orange to red. */
class GaugeView(ctx: Context) : View(ctx) {
    var frac = 0f
        set(v) { field = v.coerceIn(0f, 1f); invalidate() }
    private val p = Paint()
    override fun onMeasure(w: Int, h: Int) { setMeasuredDimension(MeasureSpec.getSize(w), (14 * resources.displayMetrics.density).toInt()) }
    override fun onDraw(c: Canvas) {
        val n = 24; val gap = 3f * resources.displayMetrics.density; val bw = (width - gap * (n - 1)) / n
        val on = Math.round(frac * n)
        for (i in 0 until n) {
            val t = i / (n - 1f)
            p.color = if (i < on) Th.gaugeColor(t) else Th.track
            val x = i * (bw + gap); c.drawRect(x, 0f, x + bw, height.toFloat(), p)
        }
    }
}

class MainActivity : Activity() {
    private val h = Handler(Looper.getMainLooper())
    private var benching = false
    private val vals = LinkedHashMap<String, TextView>()
    private val rowViews = LinkedHashMap<String, View>()
    private val notedPanels = HashSet<LinearLayout>()
    private val gauges = HashMap<String, GaugeView>()
    private val BG get() = Th.bg; private val CARD get() = Th.card; private val RED get() = Th.red
    private val ORANGE get() = Th.orange; private val MUTE get() = Th.mute; private val HOT get() = Th.tx
    private val MONO = Typeface.MONOSPACE
    private val permButtons = HashMap<String, Button>()
    /** Rows that do something when they are touched, keyed by the row's own label. */
    private val rowClicks = HashMap<String, () -> Unit>()
    // The last insets line logged, so an unchanged state is not logged twice: one line per distinct state, and
    // rotation is what makes a second one. The shape is fixed because the shared gate asserts it.
    private var lastInsetsLine = ""

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private fun mono(t: TextView, size: Float, color: Int, bold: Boolean = false) {
        t.typeface = if (bold) Typeface.create(MONO, Typeface.BOLD) else MONO; t.textSize = size; t.setTextColor(color)
    }

    /** Hard-edged panel with a red edge bar on the left. */
    private fun panel(): LinearLayout {
        val c = LinearLayout(this); c.orientation = LinearLayout.VERTICAL; c.setPadding(dp(18), dp(12), dp(14), dp(12))
        val edge = GradientDrawable(); edge.setColor(RED)
        val body = GradientDrawable(); body.setColor(CARD); body.setStroke(dp(1), Th.line)
        val ld = LayerDrawable(arrayOf(body, edge)); ld.setLayerInset(1, 0, 0, 0, 0)
        ld.setLayerWidth(1, dp(5)); ld.setLayerGravity(1, Gravity.START)
        c.background = ld
        val lp = LinearLayout.LayoutParams(-1, -2); lp.setMargins(0, 0, 0, dp(10)); c.layoutParams = lp
        return c
    }

    private fun title(c: LinearLayout, text: String) {
        val t = TextView(this); t.text = "// " + tr(text).uppercase(); mono(t, 11f, ORANGE, true); t.letterSpacing = 0.12f; t.setPadding(0, 0, 0, dp(4)); c.addView(t)
    }

    /** Android gives no app the phone's CPU load or its per-core clocks, so those two rows can only ever say so. A row
     *  whose value is an apology is not a reading: take it out of the panel and say the fact once, quietly, at the
     *  foot of that panel. The words are the string the app already ships for this exact fact, so every language the
     *  app carries has them; nothing new is invented here. */
    private fun dropHidden(vararg names: String) {
        val hidden = tr("Hidden by Android")
        val panels = LinkedHashMap<LinearLayout, MutableList<String>>()
        for (n in names) {
            val v = vals[n] ?: continue
            if (v.text?.toString() != hidden) continue
            val row = v.parent as? LinearLayout ?: continue
            val panel = row.parent as? LinearLayout ?: continue
            panel.removeView(row); panels.getOrPut(panel) { ArrayList() }.add(n)
        }
        for ((panel, dropped) in panels) {
            if (!notedPanels.add(panel)) continue
            val note = TextView(this)
            // Name the readings. "Hidden by Android" on its own sat directly under the card's title and read as a
            // statement about the whole card, which still shows thermal state, thermal load, chip and cores: a reader
            // who does not already know which two readings are gone reads it as "this card is unavailable" and stops.
            // The names are labels the app already ships in all 97 packs, so naming them costs no new translation;
            // the sentence form ("CPU load and clock are hidden by Android") would be a new string in every pack.
            note.text = dropped.joinToString(" · ") { tr(it) } + " · " + hidden
            mono(note, 10f, MUTE); note.setPadding(0, dp(6), 0, dp(2))
            // Above the gauge, directly under the card's title. Under the bar it sat where a value sits and read as
            // if the gauge itself were the thing Android hides.
            panel.addView(note, minOf(1, panel.childCount))
        }
    }


    // ---- the two dashboards ------------------------------------------------------------------------------------
    /** The original Dashboard: every reading as its own row, in six cards, in the order the desktop shows them.
     *  Identity rows (chip, core count, resolution, refresh rate) sit at the bottom of their card: they are what the
     *  phone is, not what it is doing. */
    private fun dashboardCards(root: LinearLayout) {
        val bat = card("Battery", "Level", "Health", "Temperature", "Power", "Current", "Voltage", "Charging", "Time to full"); gauge(bat, "bat", "CHARGE"); root.addView(bat)
        val cpu = card("Processor", "CPU load", "CPU clock", "Thermal state", "Thermal load", "Chip", "CPU cores"); gauge(cpu, "therm", "THERMAL LOAD / THROTTLE LIMIT"); root.addView(cpu)
        val mem = card("Memory and storage", "RAM used", "Storage used"); gauge(mem, "ram", "RAM"); gauge(mem, "sto", "STORAGE"); root.addView(mem)
        root.addView(card("Network", "Connection", "Link speed", "Download", "Upload"))
        root.addView(card("Display", "Resolution", "Refresh rate"))
        root.addView(card("Foreground app", "Front app"))
    }

    /** The verdict view. Four rows that answer "is anything wrong right now", a band that only exists when something
     *  is, and the cards above one tap down so no reading is lost. The labels it composes are the same translated
     *  strings the cards use, so this view adds no English text and no new gaps. */
    private fun dashboardList(root: LinearLayout) {
        val head = panel(); title(head, "Monitor"); root.addView(head)
        for (k in VERDICTS) {
            val t = TextView(this); t.text = ""; mono(t, 13f, HOT, true)
            t.setPadding(0, dp(7), 0, dp(7)); head.addView(t); verdicts[k] = t
        }
        val band = TextView(this); band.visibility = View.GONE; mono(band, 12f, ORANGE, true)
        band.id = R.id.dash_band
        band.setPadding(0, dp(6), 0, dp(10)); root.addView(band); alertBand = band
        val all = panel()
        val row = LinearLayout(this); row.orientation = LinearLayout.HORIZONTAL; row.gravity = Gravity.CENTER_VERTICAL
        row.setPadding(0, dp(12), 0, dp(12)); row.isClickable = true; row.id = R.id.dash_cards
        val label = TextView(this); label.text = tr("Cards").uppercase(); mono(label, 12f, HOT, true)
        row.addView(label, LinearLayout.LayoutParams(0, -2, 1f))
        val chevron = TextView(this); chevron.text = "\u25B8"; mono(chevron, 13f, MUTE, true)
        row.addView(chevron)
        all.addView(row); root.addView(all)
        // The cards are the dashboard, not a drawer inside it. They used to start collapsed behind a "CARDS +" row,
        // so a fresh install was four verdict rows and an empty box with a plus on it - an empty screen with a header,
        // which is the thing he objects to. They now arrive open and populated, Processor among them, and the row
        // above closes them rather than being the only way to see them.
        val box = LinearLayout(this); box.orientation = LinearLayout.VERTICAL; box.visibility = View.VISIBLE
        root.addView(box); cardsBox = box
        dashboardCards(box)
        allShown = true
        chevron.text = "\u25BE"
        row.setOnClickListener {
            allShown = !allShown
            box.visibility = if (allShown) View.VISIBLE else View.GONE
            chevron.text = if (allShown) "\u25BE" else "\u25B8"
        }
    }

    /** The band, rewritten on every reading: nothing at all when nothing is wrong, which is what makes it worth
     *  reading when it appears. */
    private fun paintAlerts(r: Reading) {
        val b = alertBand ?: return
        val out = ArrayList<String>()
        if ((r.batteryTempC ?: 0f) >= 40f) out.add(tr("Overheating") + " " + fmt(r.batteryTempC, "\u00B0C", 0))
        if (r.storageTotalGb > 0f && r.storageUsedGb / r.storageTotalGb >= 0.9f) out.add(tr("STORAGE") + " " + tr("Critical"))
        if ((r.headroomPct ?: 0) >= 90) out.add(tr("Severe throttling"))
        if ((r.cpuPct ?: 0) >= 85) out.add(tr("CPU load") + " " + r.cpuPct + "%")
        b.text = out.joinToString("  \u00B7  ")
        b.visibility = if (out.isEmpty()) View.GONE else View.VISIBLE
    }

    private fun paintVerdicts(r: Reading) {
        val na = tr("Not reported")
        verdicts["battery"]?.text = tr("Battery") + "  " + (r.batteryPct?.let { "$it%" } ?: na) +
            "  " + (if (r.charging) tr("Charging") else tr("Not charging")) +
            (r.batteryTempC?.let { "  " + fmt(it, "\u00B0C", 0) } ?: "")
        verdicts["thermal"]?.text = tr("Thermal load") + "  " + (r.headroomPct?.let { "$it% " + tr("of throttle limit") } ?: na) +
            (r.thermal?.let { "  " + tr(it) } ?: "")
        verdicts["ram"]?.text = tr("RAM used") + "  " + r.ramUsedMb + " / " + r.ramTotalMb + " MB"
        verdicts["storage"]?.text = tr("Storage used") + "  " + String.format(java.util.Locale.US, "%.1f / %.0f GB", r.storageUsedGb, r.storageTotalGb)
    }

    private val VERDICTS = listOf("battery", "thermal", "ram", "storage")
    private val verdicts = HashMap<String, TextView>()
    private var alertBand: TextView? = null
    private var cardsBox: LinearLayout? = null
    private var allShown = false

    private fun card(title: String, vararg rows: String): LinearLayout {
        val c = panel(); title(c, title)
        for (r in rows) {
            val row = LinearLayout(this); row.orientation = LinearLayout.HORIZONTAL; row.setPadding(0, dp(4), 0, dp(4))
            val l = TextView(this); l.text = tr(r).uppercase(); mono(l, 12f, MUTE)
            val v = TextView(this); v.text = "..."; mono(v, 13f, HOT, true); v.gravity = Gravity.END
            row.addView(l, LinearLayout.LayoutParams(0, -2, 1f)); row.addView(v, LinearLayout.LayoutParams(0, -2, 1.2f))
            // A reading that needs a permission asks for it when its row is touched: the row is the action, not a
            // line of text beside it. Set in rowClicks by whoever builds the tab.
            rowClicks[r]?.let { act -> row.isClickable = true; row.setOnClickListener { act() } }
            c.addView(row); vals[r] = v; rowViews[r] = row
        }
        return c
    }

    private fun gauge(c: LinearLayout, key: String, label: String) {
        val t = TextView(this); t.text = tr(label); mono(t, 10f, MUTE); t.setPadding(0, dp(6), 0, dp(3)); c.addView(t)
        val g = GaugeView(this); c.addView(g, LinearLayout.LayoutParams(-1, dp(14))); gauges[key] = g
    }

    private fun styledButton(label: String, f: () -> Unit): Button {
        val b = Button(this); b.text = label; b.setTextColor(Th.onAccent); b.isAllCaps = false
        b.typeface = Typeface.create(MONO, Typeface.BOLD); b.textSize = 12f; b.letterSpacing = 0.06f
        val bg = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(RED, ORANGE)); bg.cornerRadius = 0f; b.background = bg
        b.setOnClickListener { f() }
        val lp = LinearLayout.LayoutParams(-1, dp(46)); lp.setMargins(0, 0, 0, dp(8)); b.layoutParams = lp
        return b
    }

    private fun btn(text: String, f: () -> Unit): Button = styledButton(tr(text).uppercase(), f)

    /** The same button as btn(), for a label that changes as the person taps it (a chosen style, a chosen interval).
     *  btn() translates a fixed string and uppercases it; this one asks for the label each time it is painted. */
    private fun pill(label: () -> String, f: () -> Unit): Button {
        val b = styledButton(label().uppercase(), f)
        b.setOnClickListener { f(); b.text = label().uppercase() }
        return b
    }

    private fun prefs() = getSharedPreferences("od", MODE_PRIVATE)

    // ---- profiles and games ------------------------------------------------------------------------------------
    // A profile is the set of things a phone can actually change, saved under a name: the overlay style, how often the
    // overlay refreshes, and whether the overlay runs. A desktop profile also sets a power plan and a GPU limit; a
    // phone has neither, which is what the Control tab says once instead of offering a control that does nothing.
    private fun profilesOf(p: android.content.SharedPreferences): MutableList<JSONObject> {
        val out = ArrayList<JSONObject>()
        try {
            val a = JSONArray(p.getString("profiles", "[]") ?: "[]")
            for (i in 0 until a.length()) out.add(a.getJSONObject(i))
        } catch (_: Exception) { }
        return out
    }

    private fun saveProfiles(p: android.content.SharedPreferences, list: List<JSONObject>) {
        val a = JSONArray(); for (o in list) a.put(o)
        p.edit().putString("profiles", a.toString()).apply()
    }

    /** Applying a profile does what the profile says and nothing else: the style and the interval are saved, and the
     *  overlay is started or stopped through the same path the buttons use, so a profile cannot grant a permission the
     *  overlay screen has not been answered for. */
    private fun applyProfile(o: JSONObject) {
        val p = prefs()
        saveStyle(p, o.optString("style", styleOf(p).name))
        p.edit().putLong("interval", o.optLong("interval", 2000L)).apply()
        if (o.optBoolean("overlay", false)) startOverlay()
        else startService(Intent(this, OverlayService::class.java).setAction("STOP"))
        if (prefs().getBoolean("running", false)) startService(Intent(this, OverlayService::class.java).setAction("RESTYLE"))
    }

    /** The games on this phone: the ones Android files under its own game category, plus the ones the person added.
     *  The category comes from the store's listing, so a game installed from a file has none and only the person can
     *  say it is one; that is what Add game is for. No permission is involved: the manifest declares the launcher
     *  intent in <queries>, which is what lets an app see what else is installed. */
    private fun gamesOf(): List<Pair<String, String>> {
        val pm = packageManager
        val out = LinkedHashMap<String, String>()
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        for (ri in pm.queryIntentActivities(intent, 0)) {
            val ai = ri.activityInfo.applicationInfo
            if (ai.packageName == packageName) continue
            if (ai.category == ApplicationInfo.CATEGORY_GAME) out[ai.packageName] = pm.getApplicationLabel(ai).toString()
        }
        for (pkg in prefs().getStringSet("games", emptySet()) ?: emptySet()) {
            val label = try { pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString() } catch (_: Exception) { pkg }
            out[pkg] = label
        }
        return out.map { it.value to it.key }.sortedBy { it.first.lowercase() }
    }

    private fun pickGame(then: () -> Unit) {
        val pm = packageManager
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val apps = pm.queryIntentActivities(intent, 0).map { it.activityInfo.applicationInfo }
            .filter { it.packageName != packageName }.distinctBy { it.packageName }
            .sortedBy { pm.getApplicationLabel(it).toString().lowercase() }
        val labels = apps.map { pm.getApplicationLabel(it).toString() }.toTypedArray()
        AlertDialog.Builder(this).setTitle(tr("Installed apps")).setItems(labels) { _, i ->
            val set = HashSet(prefs().getStringSet("games", emptySet()) ?: emptySet())
            set.add(apps[i].packageName); prefs().edit().putStringSet("games", set).apply(); then()
        }.setNegativeButton(tr("Cancel")) { d, _ -> d.dismiss() }.show()
    }

    // ---- permissions -------------------------------------------------------------------------------------------
    // The user's rule, 8 Dec: opening the app must not present a page of the permissions it needs. It must raise
    // Android's own prompt for each one, one after another, and the action that needs one must ask for it again.
    // So the list in Perms.kt is a queue, not a screen: each entry fires the system's own request (its dialog where
    // Android has one, its own screen where it does not), and the next follows when that answer comes back. Nothing
    // in here writes instructions telling a person to go and turn something on; the one line the app adds is on a
    // permission Android has permanently refused, where no prompt can appear again and App info is the only road.
    private fun notifGranted() = Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
    private fun overlayGranted() = Settings.canDrawOverlays(this)
    @Suppress("DEPRECATION")
    private fun usageGranted() = (getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager)
        .checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), packageName) == AppOpsManager.MODE_ALLOWED

    private fun openAppInfo() = startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
    private fun toast(s: String) = Toast.makeText(this, s, Toast.LENGTH_LONG).show()

    private fun keyGranted(key: String): Boolean = when (key) {
        "notif" -> notifGranted()
        "overlay" -> overlayGranted()
        "usage" -> usageGranted()
        else -> false
    }

    /** True while Android will still show its own dialog. False only after a permanent refusal, where it will not. */
    private fun canStillAsk(key: String): Boolean {
        if (key != "notif" || Build.VERSION.SDK_INT < 33 || notifGranted()) return true
        return !prefs().getBoolean("asked_notif", false) ||
                shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)
    }

    /** The system's own request for one permission. No preamble of ours: the dialog and the screen say what it is. */
    private fun ask(key: String) {
        if (keyGranted(key)) return
        when (key) {
            "notif" -> {
                if (!canStillAsk("notif")) return
                prefs().edit().putBoolean("asked_notif", true).apply()
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
            }
            "overlay" -> try {
                startActivityForResult(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")), 301)
            } catch (e: Exception) {
                try { startActivityForResult(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION), 301) }
                catch (e2: Exception) { openAppInfo() }
            }
            "usage" -> try {
                startActivityForResult(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, Uri.parse("package:$packageName")), 303)
            } catch (e: Exception) {
                try { startActivityForResult(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS), 303) }
                catch (e2: Exception) { openAppInfo() }
            }
        }
    }

    // The first-open queue: one request in flight at a time, and the answer to it releases the next.
    private val chain = ArrayDeque<String>()
    private var chainWaiting = false
    private var chainKind = Perms.Prompt.NONE
    private var chainPaused = false

    /** First open of an install: ask for everything still missing, in Perms order, with Android's own prompts. */
    private fun startPermChain() {
        val p = prefs()
        if (p.getBoolean("permChainDone", false)) return
        p.edit().putBoolean("permChainDone", true).apply()
        buildRows()
        chain.clear()
        // Only the rows that belong to the first open. The overlay is asked from its own switch, so it is skipped
        // here even when it is still missing.
        for (a in Perms.ORDER) if (a.atStart && !keyGranted(a.key) && canStillAsk(a.key)) chain.addLast(a.key)
        nextPerm()
    }

    private fun nextPerm() {
        chainWaiting = false
        var k = chain.removeFirstOrNull()
        while (k != null && (keyGranted(k) || !canStillAsk(k))) k = chain.removeFirstOrNull()
        if (k == null) { refreshPerms(); return }
        val a = Perms.ORDER.firstOrNull { it.key == k } ?: return
        chainKind = a.prompt; chainPaused = false; chainWaiting = true
        ask(k)
        // A step Android answers on the spot (already granted, or a screen that would not open) must not hold the
        // queue: move to the next one in the same breath.
        if (keyGranted(k)) { chainWaiting = false; nextPerm() }
    }

    /** The answer to the request in flight has come back: ask for the next one. */
    private fun chainAdvance() { if (chainWaiting) h.postDelayed({ nextPerm() }, 200) }

    override fun onRequestPermissionsResult(code: Int, perms: Array<out String>, res: IntArray) {
        super.onRequestPermissionsResult(code, perms, res)
        if (code != 1) return
        refreshPerms()
        if (chainWaiting && chainKind == Perms.Prompt.DIALOG) chainAdvance()
    }

    /** The system's own permission screens are started for a result, so the queue knows when one has closed. */
    @Deprecated("startActivityForResult is deprecated, and it is still the only way to learn that a Settings screen closed")
    override fun onActivityResult(req: Int, code: Int, data: Intent?) {
        super.onActivityResult(req, code, data)
        if (req == 301 || req == 303) { refreshPerms(); if (chainWaiting && chainKind == Perms.Prompt.SCREEN) chainAdvance() }
        // The settings file. Android's own picker chooses the place, so the app needs no storage permission and the
        // person keeps the file: in their Downloads, their Drive, wherever they would keep anything else.
        if (req == REQ_SAVE && code == RESULT_OK) {
            val uri = data?.data ?: run { toast(tr("Nothing was saved")); return }
            try {
                contentResolver.openOutputStream(uri)?.use { it.write(Backup.dump(this).toByteArray()) }
                toast(tr("Settings saved"))
            } catch (e: Exception) { toast(tr("The settings could not be saved")) }
            return
        }
        if (req == REQ_OPEN && code == RESULT_OK) {
            val uri = data?.data ?: run { toast(tr("Nothing was restored")); return }
            try {
                val text = contentResolver.openInputStream(uri)?.use { it.readBytes().toString(Charsets.UTF_8) } ?: ""
                val n = Backup.restore(this, text)
                toast(tr("Settings restored") + " · " + n)
                // The screen was built from the values that were just replaced: language, layout direction and theme
                // are all read before anything is drawn, so the app restarts rather than repainting half of itself in
                // one language and half in another.
                val again = Intent(this, MainActivity::class.java)
                again.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
                startActivity(again); finish()
            } catch (e: Exception) { toast(tr("That file is not a REDLINE settings file")) }
            return
        }
    }

    /** A row that opens a file picker: a label, one line saying what it does, and nothing else. */
    private fun settingsAction(id: Int, label: String, sub: String, f: () -> Unit): View {
        val row = LinearLayout(this); row.orientation = LinearLayout.VERTICAL
        row.setPadding(0, dp(12), 0, dp(12)); row.isClickable = true; row.id = id
        val t = TextView(this); t.text = tr(label); mono(t, 13f, HOT, true); row.addView(t)
        val u = TextView(this); u.text = tr(sub); mono(u, 11f, MUTE); u.setPadding(0, dp(3), 0, 0); row.addView(u)
        row.setOnClickListener { f() }
        return row
    }

    private fun permButton(key: String, f: () -> Unit): Button {
        val b = btn("") { f() }; permButtons[key] = b
        b.layoutParams = LinearLayout.LayoutParams(-1, -2).also { it.setMargins(0, 0, 0, dp(6)) }
        b.minHeight = dp(46); b.setPadding(dp(14), dp(10), dp(14), dp(10)); b.gravity = Gravity.START or Gravity.CENTER_VERTICAL
        return b
    }

    private class Row(val key: String, val on: String, val off: String, val check: () -> Boolean, val ask: () -> Unit)
    private val rows = ArrayList<Row>()

    private fun buildRows() {
        rows.clear()
        for (a in Perms.ORDER) rows.add(Row(a.key, a.on, a.off, { keyGranted(a.key) }) {
            if (keyGranted(a.key)) { toast(tr("This is already on.")); return@Row }
            // Permanently refused: no prompt can appear again, so this is the one place the app points at App info.
            if (!canStillAsk(a.key)) { openAppInfo(); return@Row }
            ask(a.key)
        })
    }

    private fun refreshPerms() {
        for (r in rows) permButtons[r.key]?.let { b ->
            val ok = keyGranted(r.key)
            val refused = !ok && !canStillAsk(r.key)
            b.text = when {
                ok -> "[ON]  " + tr(r.on)
                refused -> tr("Android will not ask again. Open Settings, then Permissions, and turn it on.")
                else -> "[OFF] " + tr(r.off)
            }.uppercase()
            val bg = GradientDrawable(); bg.setColor(CARD); bg.setStroke(dp(2), if (ok) Th.ok else RED)
            b.background = bg; b.setTextColor(if (ok) Th.okText else HOT); b.textSize = 12f
        }
    }

    // ------------------------------------------------------------------------------------------------------------
    /** A different motion on every open, so opening the app is not the same three seconds twice. */
    private fun nextOpenStyle(): Int {
        val p = prefs(); val last = p.getInt("openStyle", -1)
        val n = if (last < 0) (Math.random() * 3).toInt() else (last + 1) % 3
        p.edit().putInt("openStyle", n).apply()
        return n
    }

    override fun onCreate(s: Bundle?) {
        // The manifest theme is the starting window: #0E0E10 with the mark. As soon as the app is real it switches to
        // the live theme, so that mark never sits behind the content.
        setTheme(R.style.OdTheme)
        super.onCreate(s)
        // A language chosen in the app wins over the device's, and is applied before anything is built so the whole
        // screen comes up in it rather than half in one language and half in the other.
        prefs().getString("lang", "")?.takeIf { it.isNotEmpty() }?.let { Tr.override(it) }
        Th.resolve(this)   // both palettes live in Th; the theme is the person's choice, not the app's
        Monitor.attach(this)   // one sampler for the whole app; a screen subscribes to it instead of owning it
        // The moment of need for usage access, set before the monitor is built so the row arrives clickable: touching
        // the Front app reading raises Android's own screen for the permission that reading needs.
        rowClicks["Front app"] = { if (!usageGranted()) ask("usage") }
        window.statusBarColor = BG; window.navigationBarColor = BG
        // The shell: the header, one content area that swaps destinations, and the chrome the chosen look puts around
        // them. The destinations and their order come from Tabs.ORDER and nowhere else, so the phone and the desktop
        // cannot drift apart: test/tab-order.py fails the build when src/ui/index.html and Tabs.kt disagree.
        // The check starts with the launch, not behind a Settings row: an update that a person has to go looking for is
        // an update most people never take. It runs off the main thread and the line appears when the answer lands, so
        // a slow or dead network delays nothing and shows nothing.
        startUpdateCheck()
        val shell = buildChrome()
        if (look != 3) showTab("mon")
        // The one screen before the app, on top of the app itself so nothing of the app shows through it: the mark at
        // the starting window's own size on #0E0E10, one motion, then it hands over once this content has painted.
        // Always gone by 2.5 s.
        val frame = android.widget.FrameLayout(this)
        frame.addView(shell)
        val open = OpenView(this, nextOpenStyle())
        frame.addView(open, android.widget.FrameLayout.LayoutParams(-1, -1))
        setContentView(frame)
        // The language is the app's own choice, so the layout direction has to be the app's too: Android takes it from
        // the phone's locale, which stays English while the app shows Arabic, and the result was rows whose label and
        // value collided at the centre line with the card's edge bar still on the left.
        window.decorView.layoutDirection =
            if (Tr.isRtl()) View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR
        // The opening screen leaves when this content has painted, not on its own clock. The first pre-draw of the
        // content is that moment: after it the window has something to show. Without this the screen could finish its
        // animation over an unpainted window, which is a dark rectangle where the app should be.
        shell.viewTreeObserver.addOnPreDrawListener(object : android.view.ViewTreeObserver.OnPreDrawListener {
            override fun onPreDraw(): Boolean {
                shell.viewTreeObserver.removeOnPreDrawListener(this)
                open.onContentPainted()
                return true
            }
        })
        // Nothing under the status bar, nothing clipped by the navigation or gesture bar. The window is asked to draw
        // edge to edge on purpose, so the dark background fills the whole screen including the cutout area, and then the
        // real insets are applied to the scroll view so the content itself stays inside the safe area: top and bottom in
        // portrait, left and right too when a notched phone is held sideways, and the keyboard's inset with it.
        // Platform APIs only - this app has no androidx dependency.
        if (Build.VERSION.SDK_INT >= 30) window.setDecorFitsSystemWindows(false)
        hideBars()
        if (Build.VERSION.SDK_INT >= 28) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        shell.setOnApplyWindowInsetsListener { v, insets ->
            // The user's rule, 02:31: nothing drawn under the status bar, nothing clipped by the navigation or gesture
            // bar. The window draws edge to edge on purpose, so the dark background fills the whole screen, and every
            // inset a bar or a cutout occupies becomes padding on the content view: the cutout's top, left and right,
            // and the largest of the keyboard, the navigation bar and the gesture area at the bottom. The bars' own
            // side insets are kept as well as the cutout's, because held sideways the navigation bar is on a side and
            // the cutout alone would leave the content under it. One line per distinct state, in raw pixels.
            var statusShown = true; var navShown = true
            var ime = 0; var navBottom = 0; var gesture = 0
            var cutTop = 0; var cutLeft = 0; var cutRight = 0
            var padTop = 0; var padLeft = 0; var padRight = 0; var padBottom = 0
            if (Build.VERSION.SDK_INT >= 30) {
                statusShown = insets.isVisible(WindowInsets.Type.statusBars())
                navShown = insets.isVisible(WindowInsets.Type.navigationBars())
                val cut = insets.getInsets(WindowInsets.Type.displayCutout())
                val bars = insets.getInsets(WindowInsets.Type.systemBars())
                ime = insets.getInsets(WindowInsets.Type.ime()).bottom
                navBottom = insets.getInsets(WindowInsets.Type.navigationBars()).bottom
                gesture = insets.getInsets(WindowInsets.Type.systemGestures()).bottom
                cutTop = cut.top; cutLeft = cut.left; cutRight = cut.right
                padTop = maxOf(cut.top, bars.top)
                padLeft = maxOf(cut.left, bars.left)
                padRight = maxOf(cut.right, bars.right)
                padBottom = maxOf(ime, navBottom, gesture)
            } else {
                @Suppress("DEPRECATION")
                run {
                    padLeft = insets.systemWindowInsetLeft; padTop = insets.systemWindowInsetTop
                    padRight = insets.systemWindowInsetRight; padBottom = insets.systemWindowInsetBottom
                    navBottom = padBottom
                    if (Build.VERSION.SDK_INT >= 28) insets.displayCutout?.let { d ->
                        cutTop = d.safeInsetTop; cutLeft = d.safeInsetLeft; cutRight = d.safeInsetRight
                    }
                }
            }
            v.setPadding(padLeft, padTop, padRight, padBottom)
            padL = padLeft; padT = padTop; padR = padRight; padB = padBottom
            val line = "insets status=$statusShown nav=$navShown ime=$ime navBottom=$navBottom gesture=$gesture" +
                    " cutoutTop=$cutTop cutoutLeft=$cutLeft cutoutRight=$cutRight padBottom=$padBottom"
            if (line != lastInsetsLine) { lastInsetsLine = line; Log.i("REDLINE-INSETS", line) }
            insets
        }
        refreshPerms()
        // First open of an install: Android's own prompt for each permission the app still needs, one after another.
        // Not a screen of ours and not a list of what it wants: the queue in Perms order, fired from here.
        startPermChain()
    }

    /**
     * The user's rule, 8 Dec: every app opens fullscreen - the whole screen, with no status bar and no navigation bar
     * taking a strip off it. The bars are hidden rather than drawn under, and a swipe from an edge brings them back as
     * transient bars, which is how Android says a hidden bar comes back. Hiding them is not the same as letting content
     * run off the edge: the inset listener above still pads the cutout, the rounded corners and the gesture area, so
     * the last control on a screen stays where a thumb can reach it.
     */
    private fun hideBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            window.insetsController?.let {
                it.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
                it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY)
        }
    }

    /** A dialog, a settings screen or a call gives the window focus back with the bars showing: hide them again. */
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideBars()
    }

    private var content: android.widget.FrameLayout? = null
    private var current = "mon"
    private val tabViews = HashMap<String, View>()
    /** The nav items of whichever chrome is on, keyed by destination, so one paint pass can mark the one that is on. */
    private val navItems = LinkedHashMap<String, View>()
    private var padL = 0; private var padT = 0; private var padR = 0; private var padB = 0

    /** Which of the three looks the person chose. 1 = bottom bar, 2 = chips, 3 = list with a sheet. */
    private var look = 1
    private var chromeRoot: LinearLayout? = null
    /** Where the update line goes when there is one. Empty and zero-height the rest of the time: an update that is
     *  not there must not take a pixel from the app's own content. */
    private var updateSlot: LinearLayout? = null
    /** The two file-picker requests: saving the person's settings, and restoring them. */
    private val REQ_SAVE = 1001
    private val REQ_OPEN = 1002
    private var pendingRelease: Updater.Release? = null
    private var sheet: View? = null
    private var sheetBody: android.widget.FrameLayout? = null
    private var sheetTitle: TextView? = null

    /** One destination on screen at a time. The tab is built the first time it is opened, then kept. */
    private fun showTab(id: String) {
        val view = tabViews.getOrPut(id) { withStrip(buildTab(id)) }
        current = id
        if (look == 3) { openSheet(id, view); return }
        content?.removeAllViews(); content?.addView(view)
        paintNav()
        if (id == "perms") { buildRows(); refreshPerms() }
    }

    // ---- the chrome: three looks over the same destinations ------------------------------------------------------
    /**
     * The three looks he was shown, as one shell with three ways of moving between the same destinations. Look 1 (the
     * bottom bar with icons) is the default because it is the one that reads at phone width: five labels under five
     * icons, a thumb's reach, and the same order as the desktop. The other two are a setting, not a different app.
     */
    private fun buildChrome(): LinearLayout {
        look = prefs().getInt("look", 1).coerceIn(1, 3)
        navItems.clear()
        val root = LinearLayout(this); root.orientation = LinearLayout.VERTICAL
        root.setBackgroundColor(BG)
        root.addView(header())
        // Directly under the brand row and above the destination's own fixed bar, so the app's first screen is the
        // screen it always was, plus one 54dp line when there is something to say and nothing at all when there is not.
        updateSlot = LinearLayout(this); updateSlot!!.orientation = LinearLayout.VERTICAL
        root.addView(updateSlot, LinearLayout.LayoutParams(-1, -2))
        content = android.widget.FrameLayout(this)
        when (look) {
            2 -> { root.addView(chipStrip()); root.addView(content, LinearLayout.LayoutParams(-1, 0, 1f)) }
            3 -> { root.addView(content, LinearLayout.LayoutParams(-1, 0, 1f)); content!!.addView(destinationList()) }
            else -> { root.addView(content, LinearLayout.LayoutParams(-1, 0, 1f)); root.addView(bottomBar()) }
        }
        chromeRoot = root
        return root
    }

    /** Brand and the two chips every look carries: the language, and light or dark. */
    private fun header(): View {
        val row = LinearLayout(this); row.orientation = LinearLayout.HORIZONTAL; row.gravity = Gravity.CENTER_VERTICAL
        row.setPaddingRelative(dp(16), dp(16), dp(14), dp(8))
        val brand = TextView(this)
        val s = android.text.SpannableString("REDLINE")
        s.setSpan(android.text.style.ForegroundColorSpan(RED), 0, 3, android.text.Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
        s.setSpan(android.text.style.ForegroundColorSpan(HOT), 3, 7, android.text.Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
        brand.text = s
        brand.typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD); brand.textSize = 18f; brand.letterSpacing = 0.14f
        row.addView(brand, LinearLayout.LayoutParams(0, -2, 1f))
        row.addView(chip(langShort()) { pickLanguage() }.apply { this.id = R.id.chip_language })
        // The theme chip names the mode the app is in, like the language chip beside it names the language it is
        // in. It used to name the mode it would switch to, so two chips in one row disagreed about what a chip
        // means: one showed the current state, the other showed the next state. The owner read the first frames
        // and asked which it should be; a status chip that lies about the status is the worse of the two.
        row.addView(chip(if (Th.light) tr("Light") else tr("Dark")) { setTheme(if (Th.light) "dark" else "light") }.apply { this.id = R.id.chip_theme })
        return row
    }

    private fun chip(text: String, f: () -> Unit): TextView {
        val t = TextView(this); t.text = text; t.textSize = 12f; t.setTextColor(HOT)
        t.setPaddingRelative(dp(11), dp(6), dp(11), dp(6))
        val bg = GradientDrawable(); bg.cornerRadius = dp(20).toFloat(); bg.setColor(Th.card2); bg.setStroke(dp(1), Th.line)
        t.background = bg; t.isClickable = true; t.setOnClickListener { f() }
        val lp = LinearLayout.LayoutParams(-2, -2); lp.setMargins(dp(6), 0, 0, 0); t.layoutParams = lp
        return t
    }

    /** Look 1: the five primary destinations along the bottom, icons over labels. */
    private fun bottomBar(): View {
        val bar = LinearLayout(this); bar.orientation = LinearLayout.HORIZONTAL
        val bg = GradientDrawable(); bg.cornerRadius = dp(20).toFloat(); bg.setColor(CARD); bg.setStroke(dp(1), Th.line)
        bar.background = bg
        val lp = LinearLayout.LayoutParams(-1, dp(64)); lp.setMargins(dp(10), dp(6), dp(10), dp(10)); bar.layoutParams = lp
        for (id in Tabs.PRIMARY) {
            val item = LinearLayout(this); item.orientation = LinearLayout.VERTICAL; item.gravity = Gravity.CENTER
            item.isClickable = true
            val icon = IconView(this, id); icon.tint = MUTE
            val ic = LinearLayout.LayoutParams(dp(22), dp(22)); ic.gravity = Gravity.CENTER_HORIZONTAL; item.addView(icon, ic)
            val lbl = TextView(this); lbl.text = tr(Tabs.label(id)); lbl.textSize = 10f; lbl.setTextColor(MUTE)
            lbl.gravity = Gravity.CENTER; lbl.setPadding(0, dp(3), 0, 0); lbl.isSingleLine = true
            lbl.setAutoSizeTextTypeUniformWithConfiguration(8, 10, 1, android.util.TypedValue.COMPLEX_UNIT_SP)
            item.addView(lbl)
            item.id = navViewId(id)
            item.setOnClickListener { showTab(id) }
            bar.addView(item, LinearLayout.LayoutParams(0, -1, 1f))
            navItems[id] = item
        }
        return bar
    }

    /** Look 2: every destination as a chip across the top, one scrolling dashboard under it. */
    private fun chipStrip(): View {
        val strip = LinearLayout(this); strip.orientation = LinearLayout.HORIZONTAL
        strip.setPaddingRelative(dp(14), 0, dp(14), dp(8))
        for ((id, label) in Tabs.ORDER) {
            val c = TextView(this); c.text = tr(label); c.textSize = 12f; c.isClickable = true
            c.setPaddingRelative(dp(11), dp(6), dp(11), dp(6))
            val lp = LinearLayout.LayoutParams(-2, -2); lp.setMargins(0, 0, dp(6), 0); c.layoutParams = lp
            c.setOnClickListener { showTab(id) }
            strip.addView(c); c.id = navViewId(id); navItems[id] = c
        }
        val sc = android.widget.HorizontalScrollView(this); sc.isHorizontalScrollBarEnabled = false; sc.addView(strip)
        return sc
    }

    /** Look 3: the destinations as a list, and each one opens in a sheet over it. */
    private fun destinationList(): View {
        val col = LinearLayout(this); col.orientation = LinearLayout.VERTICAL
        col.setPaddingRelative(dp(14), dp(6), dp(14), dp(24))
        for ((id, label) in Tabs.ORDER) {
            val r = LinearLayout(this); r.orientation = LinearLayout.HORIZONTAL; r.gravity = Gravity.CENTER_VERTICAL
            r.setPaddingRelative(dp(14), dp(14), dp(14), dp(14)); r.isClickable = true
            val bg = GradientDrawable(); bg.cornerRadius = dp(16).toFloat(); bg.setColor(CARD); bg.setStroke(dp(1), Th.line); r.background = bg
            val lp = LinearLayout.LayoutParams(-1, -2); lp.setMargins(0, 0, 0, dp(9)); r.layoutParams = lp
            val ic = IconView(this, id); ic.tint = ORANGE; r.addView(ic, LinearLayout.LayoutParams(dp(24), dp(24)))
            val t = TextView(this); t.text = tr(label); mono(t, 15f, HOT, true); t.setPaddingRelative(dp(12), 0, dp(12), 0)
            r.addView(t, LinearLayout.LayoutParams(0, -2, 1f))
            r.id = navViewId(id)
            r.setOnClickListener { showTab(id) }
            col.addView(r)
        }
        val sc = ScrollView(this); sc.setBackgroundColor(BG); sc.addView(col)
        return sc
    }

    /** One destination opens in a sheet that comes up from the bottom over the list. */
    private fun openSheet(id: String, view: View) {
        val root = chromeRoot ?: return
        closeSheet()
        val wrap = android.widget.FrameLayout(this)
        wrap.setBackgroundColor(Color.argb(170, 0, 0, 0)); wrap.isClickable = true
        wrap.setOnClickListener { closeSheet() }
        val card = LinearLayout(this); card.orientation = LinearLayout.VERTICAL; card.isClickable = true
        val bg = GradientDrawable()
        bg.cornerRadii = floatArrayOf(dp(22).toFloat(), dp(22).toFloat(), dp(22).toFloat(), dp(22).toFloat(), 0f, 0f, 0f, 0f)
        bg.setColor(CARD); bg.setStroke(dp(1), Th.line); card.background = bg
        val head = LinearLayout(this); head.orientation = LinearLayout.HORIZONTAL; head.gravity = Gravity.CENTER_VERTICAL
        head.setPaddingRelative(dp(18), dp(14), dp(14), dp(8))
        val t = TextView(this); t.text = tr(Tabs.label(id)); mono(t, 16f, HOT, true)
        head.addView(t, LinearLayout.LayoutParams(0, -2, 1f))
        head.addView(chip(tr("Close")) { closeSheet() })
        card.addView(head)
        val body = android.widget.FrameLayout(this); sheetBody = body
        body.addView(view)
        card.addView(body, LinearLayout.LayoutParams(-1, 0, 1f))
        val lp = android.widget.FrameLayout.LayoutParams(-1, (resources.displayMetrics.heightPixels * 0.78f).toInt(), Gravity.BOTTOM)
        wrap.addView(card, lp)
        root.addView(wrap, LinearLayout.LayoutParams(-1, -1))
        wrap.translationY = 2400f
        wrap.animate().translationY(0f).setDuration(220).start()
        sheet = wrap
        sheetTitle = t
    }

    private fun closeSheet() {
        val s = sheet ?: return
        sheet = null; sheetBody = null
        s.animate().translationY(s.height.toFloat().coerceAtLeast(1200f)).setDuration(180)
            .withEndAction { try { chromeRoot?.removeView(s) } catch (e: Exception) { } }.start()
    }

    private fun paintNav() {
        for ((id, item) in navItems) {
            val on = id == current
            when (item) {
                is LinearLayout -> {
                    val pill = GradientDrawable(); pill.cornerRadius = dp(14).toFloat()
                    pill.setColor(if (on) (if (Th.light) Color.argb(20, 0, 0, 0) else Color.argb(28, 255, 255, 255)) else Color.TRANSPARENT)
                    item.background = pill
                    for (i in 0 until item.childCount) {
                        val c = item.getChildAt(i)
                        if (c is IconView) c.tint = if (on) HOT else MUTE
                        if (c is TextView) c.setTextColor(if (on) HOT else MUTE)
                    }
                }
                is TextView -> {
                    val bg = GradientDrawable(); bg.cornerRadius = dp(20).toFloat(); bg.setColor(Th.card2)
                    bg.setStroke(dp(1), if (on) ORANGE else Th.line); item.background = bg
                    item.setTextColor(if (on) ORANGE else MUTE)
                }
            }
        }
    }

    private fun setTheme(t: String) { prefs().edit().putString("theme", t).apply(); recreate() }
    private fun setLook(n: Int) { prefs().edit().putInt("look", n.coerceIn(1, 3)).apply(); recreate() }

    /** A labelled row of three choices, which is how both settings with three answers are drawn. */
    private fun rowSeg(c: LinearLayout, label: String, options: List<String>, selected: Int, ids: List<Int>? = null, pick: (Int) -> Unit) {
        val row = LinearLayout(this); row.orientation = LinearLayout.HORIZONTAL; row.gravity = Gravity.CENTER_VERTICAL
        row.setPadding(0, dp(8), 0, dp(8))
        val l = TextView(this); l.text = tr(label); mono(l, 12f, MUTE)
        row.addView(l, LinearLayout.LayoutParams(0, -2, 1f))
        val seg = LinearLayout(this); seg.orientation = LinearLayout.HORIZONTAL
        val sbg = GradientDrawable(); sbg.cornerRadius = dp(12).toFloat(); sbg.setColor(Th.card2); sbg.setStroke(dp(1), Th.line)
        seg.background = sbg
        options.forEachIndexed { i, opt ->
            val b = TextView(this); b.text = tr(opt); b.textSize = 12f; b.isClickable = true
            b.setPadding(dp(10), dp(7), dp(10), dp(7))
            if (i == selected) { val on = GradientDrawable(); on.cornerRadius = dp(11).toFloat(); on.setColor(RED); b.background = on; b.setTextColor(Th.onAccent) }
            else b.setTextColor(MUTE)
            if (ids != null && i < ids.size) b.id = ids[i]
            b.setOnClickListener { pick(i) }
            // Sized to its own label, never squeezed into an equal share. Equal thirds was tried first and broke Arabic
            // words down the middle ("مظ / م", "بطاقا / ت"): an Arabic word has no break in it, so a segment narrower
            // than its word does not wrap, it splits, which reads as a bug rather than as a design (owner, 11 Dec). The
            // row lines up because the control is pinned to the trailing edge and every segment carries the same
            // padding; the ragged edge, if any, falls on the inside where it reads as a label of varying length.
            b.gravity = Gravity.CENTER
            b.maxLines = 1
            b.minWidth = dp(64)
            seg.addView(b)
        }
        row.addView(seg)
        c.addView(row)
    }

    /** The stable id for a destination, so a capture script presses "tab_set" in every language. */
    private fun navViewId(id: String): Int = when (id) {
        "mon" -> R.id.tab_mon; "sty" -> R.id.tab_sty; "ctl" -> R.id.tab_ctl; "fps" -> R.id.tab_fps
        "prof" -> R.id.tab_prof; "set" -> R.id.tab_set
        "bench" -> R.id.tab_bench; "games" -> R.id.tab_games; "perms" -> R.id.tab_perms
        else -> View.NO_ID
    }

    /** The language named in itself, short enough to sit in a header chip. */
    private fun langShort(): String {
        val loc = java.util.Locale.forLanguageTag(Tr.lang)
        return loc.getDisplayName(loc).substringBefore(" (")
    }

    /** A tab body: a scrolling column with the app's own margins, so every destination starts in the same place. */
    private fun tabScroll(build: (LinearLayout) -> Unit): View {
        val root = LinearLayout(this); root.orientation = LinearLayout.VERTICAL
        root.setPadding(dp(14), dp(6), dp(14), dp(28))
        build(root)
        val sc = ScrollView(this); sc.setBackgroundColor(BG); sc.addView(root)
        return sc
    }

    // ---- the update line --------------------------------------------------------------------------------------
    /**
     * One row, 54dp, and that is the whole of it.
     *
     * Three rules hold it in place. It is inside the app, because a background process and a notification are the two
     * things this app does not do. It is measured in dp rather than wrapped around its content, because a row that
     * grows with a translation pushes the four numbers off the first screen on exactly the languages nobody checks. And
     * the sentence keeps its whole shape: the label shrinks to fit rather than truncating, since "Version 0.8.4..." is
     * a version nobody can read.
     */
    private fun startUpdateCheck() {
        Thread {
            val r = try { Updater.check(this) } catch (e: Exception) { null }
            if (r != null) h.post { showUpdate(r) }
        }.start()
    }

    private fun showUpdate(r: Updater.Release) {
        val slot = updateSlot ?: return
        if (prefs().getString("updateSkipped", "") == r.version) return
        pendingRelease = r
        slot.removeAllViews()

        val row = LinearLayout(this); row.orientation = LinearLayout.HORIZONTAL; row.gravity = Gravity.CENTER_VERTICAL
        row.id = R.id.update_card
        row.setPaddingRelative(dp(16), 0, dp(8), 0)
        val bg = GradientDrawable(); bg.setColor(Th.card2)
        val line = GradientDrawable(); line.setColor(Th.line)
        val ld = LayerDrawable(arrayOf(bg, line))
        ld.setLayerHeight(1, dp(1)); ld.setLayerGravity(1, Gravity.BOTTOM)
        row.background = ld
        // Touching the line anywhere that is not one of the two controls is "Later": a line that says something is
        // available and does nothing when it is touched reads as broken, and the only other thing it could do is
        // start an install the person did not ask for.
        row.setOnClickListener { dismissUpdate(r) }

        val label = TextView(this)
        label.id = R.id.update_text
        label.text = tr("Version %s is available").replace("%s", r.version)
        mono(label, 12f, HOT)
        label.maxLines = 1
        // Shrinks to fit rather than truncating, from 13sp down to 10sp: the sentence stays whole in every one of the
        // 97 languages instead of becoming an ellipsis in the long ones.
        label.setAutoSizeTextTypeUniformWithConfiguration(10, 13, 1, android.util.TypedValue.COMPLEX_UNIT_SP)
        row.addView(label, LinearLayout.LayoutParams(0, -2, 1f))

        val dl = TextView(this); dl.id = R.id.update_download
        dl.text = tr("Download"); dl.textSize = 12f; dl.setTextColor(Th.onAccent)
        dl.setPadding(dp(12), dp(6), dp(12), dp(6)); dl.isClickable = true
        val dlg = GradientDrawable(); dlg.cornerRadius = dp(20).toFloat(); dlg.setColor(Th.orange)
        dl.background = dlg
        val dlp = LinearLayout.LayoutParams(-2, -2); dlp.setMarginStart(dp(8)); row.addView(dl, dlp)

        val later = TextView(this); later.id = R.id.update_later
        later.text = tr("Later"); later.textSize = 12f; later.setTextColor(MUTE)
        later.setPadding(dp(10), dp(6), dp(10), dp(6)); later.isClickable = true
        later.setOnClickListener { dismissUpdate(r) }
        row.addView(later, LinearLayout.LayoutParams(-2, -2))

        dl.setOnClickListener {
            val rel = pendingRelease ?: return@setOnClickListener
            if (!Updater.canInstall(this)) {
                Updater.askToInstall(this)
                Toast.makeText(this, tr("Allow installs from REDLINE, then tap Download again"), Toast.LENGTH_LONG).show()
                return@setOnClickListener
            }
            dl.isEnabled = false; dl.text = "0%"
            Thread {
                try {
                    Updater.download(this, rel) { p -> h.post { if (dl.isEnabled || p < 100) dl.text = "$p%" } }
                    h.post { dl.text = tr("Installing"); Updater.install(this) }
                } catch (e: Exception) {
                    h.post {
                        dl.isEnabled = true; dl.text = tr("Retry")
                        label.text = tr("Update failed"); label.textSize = 12f
                    }
                }
            }.start()
        }

        slot.addView(row, LinearLayout.LayoutParams(-1, dp(54)))
    }

    private fun dismissUpdate(r: Updater.Release) {
        prefs().edit().putString("updateSkipped", r.version).apply()
        updateSlot?.removeAllViews()
    }

    /**
     * The fixed bar over a destination's body. Every screen is wrapped here, once, so the four numbers sit in the same
     * four places on all of them; the alternative - each builder adding its own header - is how a bar like this ends up
     * in a different spot on one screen and the promise the direction makes dies quietly.
     */
    private fun withStrip(body: View): View {
        val col = LinearLayout(this); col.orientation = LinearLayout.VERTICAL; col.setBackgroundColor(Th.bg)
        col.addView(Strip(this), LinearLayout.LayoutParams(-1, -2))
        val hair = View(this); hair.setBackgroundColor(Th.line)
        col.addView(hair, LinearLayout.LayoutParams(-1, dp(1)))
        col.addView(body, LinearLayout.LayoutParams(-1, 0, 1f))
        return col
    }

    private fun buildTab(id: String): View = when (id) {
        "mon" -> tabScroll { root ->
            // Two dashboards, chosen in Settings. The tabs fixed "everything in one scrolling screen"; they did not
            // fix the Dashboard itself, which was still twenty-five rows with a bar under it. List is the verdict
            // view: four things worth knowing, a band that is empty when nothing is wrong, and every reading one tap
            // deeper with the cards unchanged. Cards is the original stack, untouched, because he decides by
            // comparing and a comparison needs both sides to exist.
            // The cards root carries its own id: the two dashboards draw the same disclosure row, so a capture that
            // wants to prove it is looking at Cards has nothing else on the screen to ask about.
            if (prefs().getString("dash", "list") == "cards") { root.id = R.id.dash_cards_root; dashboardCards(root) }
            else dashboardList(root)
        }
        "sty" -> tabScroll { root ->
            // The gallery: every style the desktop offers, drawn here in its own colours, so the two programs
            // show one list instead of the phone quietly offering a shorter one.
            val styleLabel = TextView(this); mono(styleLabel, 11f, HOT, true); styleLabel.setPadding(0, dp(12), 0, dp(6))
            styleLabel.id = R.id.overlay_style
            root.addView(styleLabel)
            val cells = ArrayList<Pair<Int, TextView>>()
            fun restyle() { if (prefs().getBoolean("running", false)) startService(Intent(this, OverlayService::class.java).setAction("RESTYLE")) }
            fun paintStyles() {
                val cur = styleOf(prefs()).name
                styleLabel.text = (tr("Overlay style: ") + cur).uppercase()
                for ((i, v) in cells) {
                    val st = STYLES[i]
                    val bg = GradientDrawable()
                    bg.setColor(st.bg)
                    bg.cornerRadius = dp(6).toFloat()
                    bg.setStroke(if (st.name == cur) dp(2) else dp(1), if (st.name == cur) st.accent else Color.argb(70, 255, 255, 255))
                    v.background = bg; v.setTextColor(st.fg)
                }
            }
            for (r in 0 until (STYLES.size + 2) / 3) {
                val row = LinearLayout(this); row.orientation = LinearLayout.HORIZONTAL
                for (c in 0 until 3) {
                    val i = r * 3 + c
                    if (i >= STYLES.size) { row.addView(View(this), LinearLayout.LayoutParams(0, dp(1), 1f)); continue }
                    val st = STYLES[i]
                    val v = TextView(this)
                    v.text = st.name; v.textSize = 9f; v.typeface = Typeface.MONOSPACE; v.gravity = Gravity.CENTER
                    v.setPadding(dp(4), dp(12), dp(4), dp(12))
                    val lp = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                    lp.setMargins(dp(3), dp(3), dp(3), dp(3))
                    row.addView(v, lp)
                    v.setOnClickListener { saveStyle(prefs(), st.name); paintStyles(); restyle() }
                    cells.add(i to v)
                }
                root.addView(row)
            }
            paintStyles()
        }
        "ctl" -> tabScroll { root ->
            val c = panel(); title(c, "What this phone reports"); root.addView(c)
            val note = TextView(this); mono(note, 11f, MUTE)
            note.text = tr("Android hides CPU load, per-core clocks and GPU data from apps on most phones, so those say Hidden by Android. Nothing here is estimated. Link speed is the figure the network reports, not a speed test. Storage readings need no permission. FPS of other apps is not available on Android.")
            c.addView(note)
            val c2 = panel(); title(c2, "Control"); root.addView(c2)
            val note2 = TextView(this); mono(note2, 11f, MUTE)
            note2.text = tr("A phone has no GPU power limit and no clock lock, so those stay on the desktop.")
            c2.addView(note2)
            // The site's own table, in the app, with the phone's column telling the truth. Every string here is one
            // the site already ships, so the app cannot drift from it in wording or in translation.
            val c3 = panel(); title(c3, "What works on each system"); root.addView(c3)
            fun cap(label: String, windows: String, linux: String, macos: String, android: String) {
                val h = TextView(this); h.text = tr(label).uppercase(); mono(h, 11f, HOT, true); h.setPadding(0, dp(10), 0, dp(2)); c3.addView(h)
                for ((who, what) in listOf("Windows" to windows, "Linux" to linux, "macOS" to macos, "Android" to android)) {
                    val row = LinearLayout(this); row.orientation = LinearLayout.HORIZONTAL
                    val l = TextView(this); l.text = who; mono(l, 10f, MUTE)
                    val v = TextView(this); v.text = tr(what); mono(v, 10f, if (who == "Android") HOT else MUTE); v.gravity = Gravity.END
                    // The value is the content and it is longer in Arabic than in English: it takes every pixel the
                    // platform name does not need and wraps onto a second line rather than running into it. Two
                    // weighted columns put "NVIDIA + مسؤول" through "Windows" on the Arabic Control screen (10 Dec).
                    v.maxLines = 3
                    // A gutter as well as a width: with the two boxes abutting, the value's right edge sat against the
                    // platform name and the pair read as one word ("NVIDIA + مسؤولWindows"). paddingStart is the side
                    // the label is on in both directions.
                    v.setPaddingRelative(dp(12), 0, 0, 0)
                    row.addView(l, LinearLayout.LayoutParams(dp(66), -2))
                    row.addView(v, LinearLayout.LayoutParams(0, -2, 1f))
                    c3.addView(row)
                }
            }
            cap("CPU, RAM, disk, network", "Yes", "Yes", "Yes", "RAM, storage, network. CPU load is blocked by Android on most phones.")
            cap("CPU temperature", "If the PC exposes it", "If sensors exist", "Limited", "Battery temperature and thermal state")
            cap("GPU readings", "NVIDIA full; others limited", "NVIDIA", "Limited", "Not available")
            cap("FPS and frame-time graph", "Yes, with PresentMon (bundled)", "No", "No", "No")
            cap("Overlay", "Yes (borderless or windowed games)", "Yes on X11, limited on Wayland", "Yes", "Yes, over other apps with permission")
            cap("GPU power limit, power plans", "NVIDIA + admin", "No", "No", "No")
        }
        "fps" -> tabScroll { root ->
            root.addView(btn("Show overlay over other apps") { startOverlay() }.apply { this.id = R.id.overlay_show })
            root.addView(btn("Hide overlay") { startService(Intent(this, OverlayService::class.java).setAction("STOP")) }.apply { this.id = R.id.overlay_hide })
            val ivs = longArrayOf(1000, 2000, 5000)
            fun ivText() = (tr("Overlay refresh: ") + (prefs().getLong("interval", 2000L) / 1000) + tr(" s (longer saves battery)")).uppercase()
            val ivBtn = btn(ivText()) {}
            ivBtn.id = R.id.overlay_refresh
            ivBtn.setOnClickListener {
                val p = prefs(); val cur = p.getLong("interval", 2000L)
                p.edit().putLong("interval", ivs[(ivs.indexOf(cur) + 1) % ivs.size]).apply(); ivBtn.text = ivText()
            }
            root.addView(ivBtn)
        }
        "bench" -> tabScroll { root ->
            val c = panel(); title(c, "Benchmark"); root.addView(c)
            val out = TextView(this); mono(out, 12f, HOT); out.setPadding(0, dp(12), 0, dp(6)); c.addView(out)
            out.setOnClickListener { runBenchmark(out) }
            runBenchmark(out)
        }
        "prof" -> tabScroll { root ->
            val listPanel = panel(); title(listPanel, "Profiles"); root.addView(listPanel)
            val rowsBox = LinearLayout(this); rowsBox.orientation = LinearLayout.VERTICAL; listPanel.addView(rowsBox)
            val empty = TextView(this); mono(empty, 11f, MUTE); empty.text = tr("No profiles yet."); listPanel.addView(empty)

            val editPanel = panel(); title(editPanel, "New profile"); root.addView(editPanel)
            val nameIn = EditText(this)
            nameIn.hint = tr("Name"); nameIn.setTextColor(HOT); nameIn.setHintTextColor(MUTE)
            nameIn.typeface = Typeface.MONOSPACE; nameIn.textSize = 13f
            editPanel.addView(nameIn)

            var style = styleOf(prefs()).name
            var interval = prefs().getLong("interval", 2000L)
            var wantOverlay = prefs().getBoolean("running", false)
            val ivs = listOf(1000L, 2000L, 3000L, 5000L)
            val styleBtn = pill({ tr("Overlay style: ") + style }) {
                style = STYLES[(STYLES.indexOfFirst { it.name == style } + 1) % STYLES.size].name
            }
            val intervalBtn = pill({ tr("Overlay refresh: ") + (interval / 1000) + tr(" s (longer saves battery)") }) {
                interval = ivs[(ivs.indexOf(interval).coerceAtLeast(0) + 1) % ivs.size]
            }
            val overlayBtn = pill({ if (wantOverlay) tr("Hide overlay") else tr("Show overlay") }) { wantOverlay = !wantOverlay }
            editPanel.addView(styleBtn); editPanel.addView(intervalBtn); editPanel.addView(overlayBtn)

            fun paint() {
                styleBtn.text = (tr("Overlay style: ") + style).uppercase()
                intervalBtn.text = (tr("Overlay refresh: ") + (interval / 1000) + tr(" s (longer saves battery)")).uppercase()
                overlayBtn.text = (if (wantOverlay) tr("Hide overlay") else tr("Show overlay")).uppercase()
                rowsBox.removeAllViews()
                val list = profilesOf(prefs())
                empty.visibility = if (list.isEmpty()) View.VISIBLE else View.GONE
                for (o in list) {
                    val row = LinearLayout(this); row.orientation = LinearLayout.HORIZONTAL; row.setPadding(0, dp(8), 0, dp(8))
                    val t = TextView(this)
                    t.text = o.optString("name") + "   " + o.optString("style") + "   " + (o.optLong("interval", 2000L) / 1000) + "s"
                    mono(t, 12f, HOT, true)
                    row.addView(t, LinearLayout.LayoutParams(0, -2, 1f))
                    val x = TextView(this); x.text = "\u00d7"; mono(x, 18f, MUTE); x.setPadding(dp(14), 0, dp(6), 0)
                    x.setOnClickListener {
                        val l = profilesOf(prefs()); l.removeAll { it.optString("name") == o.optString("name") }
                        saveProfiles(prefs(), l); paint()
                    }
                    row.addView(x)
                    row.setOnClickListener { applyProfile(o); paint() }
                    rowsBox.addView(row)
                }
            }
            editPanel.addView(btn("Save") {
                val name = nameIn.text.toString().trim().ifEmpty { style }
                val list = profilesOf(prefs())
                list.removeAll { it.optString("name") == name }
                list.add(JSONObject().put("name", name).put("style", style).put("interval", interval).put("overlay", wantOverlay))
                saveProfiles(prefs(), list)
                nameIn.setText("")
                paint()
            })
            paint()
        }
        "games" -> tabScroll { root ->
            val c = panel(); title(c, "Games"); root.addView(c)
            val listBox = LinearLayout(this); listBox.orientation = LinearLayout.VERTICAL; c.addView(listBox)
            val empty = TextView(this); mono(empty, 11f, MUTE); empty.text = tr("No games found"); c.addView(empty)
            fun paint() {
                listBox.removeAllViews()
                val games = gamesOf()
                empty.visibility = if (games.isEmpty()) View.VISIBLE else View.GONE
                for ((label, pkg) in games) {
                    val row = LinearLayout(this); row.orientation = LinearLayout.HORIZONTAL; row.setPadding(0, dp(8), 0, dp(8))
                    val t = TextView(this); t.text = label; mono(t, 12f, HOT, true)
                    row.addView(t, LinearLayout.LayoutParams(0, -2, 1f))
                    val p = TextView(this); p.text = pkg.substringAfterLast('.'); mono(p, 9f, MUTE)
                    row.addView(p)
                    row.setOnClickListener { packageManager.getLaunchIntentForPackage(pkg)?.let { startActivity(it) } }
                    listBox.addView(row)
                }
            }
            root.addView(btn("Add game") { pickGame { paint() } })
            paint()
        }
        "perms" -> tabScroll { root ->
            root.addView(btn(tr("Language") + ": " + langLabel()) { pickLanguage() })
            buildRows()
            val pc = panel(); title(pc, "Permissions"); root.addView(pc)
            for (r in rows) pc.addView(permButton(r.key) { r.ask(); h.postDelayed({ refreshPerms() }, 800) })
        }
        "set" -> tabScroll { root ->
            val app = panel(); title(app, "Appearance"); root.addView(app)
            rowSeg(app, "Theme", listOf("System", "Light", "Dark"), listOf("system", "light", "dark").indexOf(Th.mode(this)), null) {
                setTheme(listOf("system", "light", "dark")[it])
            }
            rowSeg(app, "App look", listOf("Cards", "Dashboard", "List"), look - 1, null) { setLook(it + 1) }
            // The two dashboards side by side, the way the looks already work: Cards is the original stack of rows,
            // List is the verdict view. He decides by comparing, so both have to be here to compare.
            rowSeg(app, "Monitor layout", listOf("Cards", "List"), if (prefs().getString("dash", "list") == "cards") 0 else 1,
                   listOf(R.id.seg_dash_cards, R.id.seg_dash_list)) {
                prefs().edit().putString("dash", if (it == 0) "cards" else "list").apply(); recreate()
            }
            val lang = panel(); title(lang, "Language"); root.addView(lang)
            val lr = LinearLayout(this); lr.orientation = LinearLayout.HORIZONTAL; lr.gravity = Gravity.CENTER_VERTICAL
            lr.setPadding(0, dp(8), 0, dp(8))
            val lt = TextView(this); lt.text = langShort(); mono(lt, 13f, HOT, true)
            lr.addView(lt, LinearLayout.LayoutParams(0, -2, 1f))
            lr.addView(chip(tr("Change")) { pickLanguage() })
            lang.addView(lr)
            // The settings file. It exists for one moment: a release signed with a new key cannot install over the old
            // one, so taking it means uninstalling first, and an uninstall takes every preference with it. Without a
            // way to carry them across, "there is a new version" is a punishment rather than a choice.
            val keep = panel(); title(keep, "Your settings"); root.addView(keep)
            keep.addView(settingsAction(R.id.set_backup_save, "Save my settings", "Save your settings to a file") {
                val i = Intent(Intent.ACTION_CREATE_DOCUMENT)
                i.addCategory(Intent.CATEGORY_OPENABLE); i.type = "application/json"
                i.putExtra(Intent.EXTRA_TITLE, Backup.FILE)
                @Suppress("DEPRECATION") startActivityForResult(i, REQ_SAVE)
            })
            keep.addView(settingsAction(R.id.set_backup_restore, "Restore my settings", "Restore your settings from a file") {
                val i = Intent(Intent.ACTION_OPEN_DOCUMENT)
                i.addCategory(Intent.CATEGORY_OPENABLE); i.type = "*/*"
                @Suppress("DEPRECATION") startActivityForResult(i, REQ_OPEN)
            })
            // Said here rather than discovered after the restore: the file holds settings, not permissions. Android
            // ties a grant to the installed package, so a reinstall asks for them again.
            val keepNote = TextView(this)
            keepNote.text = tr("Permissions are not part of the file. Android asks for them again after a reinstall.")
            mono(keepNote, 11f, MUTE); keepNote.setPadding(0, dp(8), 0, 0); keep.addView(keepNote)

            // The three the bottom bar has no room for. Same order as Tabs.ORDER, so the two apps still agree.
            val tools = panel(); title(tools, "Tools"); root.addView(tools)
            for (id in listOf("bench", "games", "perms")) {
                val r = LinearLayout(this); r.orientation = LinearLayout.HORIZONTAL; r.gravity = Gravity.CENTER_VERTICAL
                r.setPadding(0, dp(13), 0, dp(13)); r.isClickable = true
                val t = TextView(this); t.text = tr(Tabs.label(id)); mono(t, 13f, HOT, true)
                r.addView(t, LinearLayout.LayoutParams(0, -2, 1f))
                val ic = IconView(this, id); ic.tint = MUTE; r.addView(ic, LinearLayout.LayoutParams(dp(20), dp(20)))
                r.id = navViewId(id)
                r.setOnClickListener { showTab(id) }
                tools.addView(r)
            }
            val about = panel(); title(about, "About"); root.addView(about)
            @Suppress("DEPRECATION")
            val info = packageManager.getPackageInfo(packageName, 0)
            val code = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()
            val v = TextView(this); v.text = "REDLINE · Android · v" + (info.versionName ?: "?") + " (" + code + ")"
            mono(v, 11f, MUTE); v.setPadding(0, dp(8), 0, dp(6)); about.addView(v)
            val legal = TextView(this); legal.text = tr("Privacy and terms"); mono(legal, 11f, ORANGE, true)
            legal.setPadding(0, dp(6), 0, dp(2)); legal.isClickable = true
            legal.setOnClickListener {
                try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://datum-legal.pages.dev/redline/privacy"))) } catch (e: Exception) { }
            }
            about.addView(legal)
            // Said plainly, because the alternative is a reader assuming every language was reviewed. The rest
            // of the About row names the version; this names the limit of the translation.
            val mt = TextView(this); mt.text = tr("Some languages are machine-translated.")
            mono(mt, 11f, MUTE); mt.setPadding(0, dp(6), 0, 0); about.addView(mt)
        }
        else -> tabScroll { root ->
            val c = panel(); title(c, id); root.addView(c)
        }
    }

    /** Measured here, on this phone: integer work on one thread and on all of them, then a real disk write. */
    private fun runBenchmark(out: TextView) {
        if (benching) return
        benching = true
        out.text = ""
        Thread {
            val cores = Runtime.getRuntime().availableProcessors()
            val n = 6_000_000
            fun burn(): Long {
                var x = 1L
                for (i in 0 until n) { x = x * 6364136223846793005L + 1442695040888963407L; x = x xor (x ushr 17) }
                return x
            }
            val t0 = System.nanoTime(); val sink = burn()
            val one = ((System.nanoTime() - t0) / 1e9).coerceAtLeast(0.001)
            val threads = (1..cores).map { Thread { burn() } }
            val t1 = System.nanoTime(); threads.forEach { it.start() }; threads.forEach { it.join() }
            val many = ((System.nanoTime() - t1) / 1e9).coerceAtLeast(0.001)
            val mb = 48; val chunk = ByteArray(1 shl 20)
            val f = java.io.File(cacheDir, "bench.bin")
            val t2 = System.nanoTime()
            java.io.FileOutputStream(f).use { o -> for (i in 0 until mb) o.write(chunk) }
            val write = ((System.nanoTime() - t2) / 1e9).coerceAtLeast(0.001)
            f.delete()
            Log.i("REDLINE-BENCH", "sink=" + sink + " cores=" + cores)
            val oneRate = n / one / 1e6
            val manyRate = n * cores / many / 1e6
            h.post {
                out.text = String.format(java.util.Locale.US, "%s \u00d71: %.0f M ops/s\n%s \u00d7%d: %.0f M ops/s\n%s: %.0f MB/s",
                        tr("CPU"), oneRate, tr("CPU"), cores, manyRate, tr("STORAGE"), mb / write)
                benching = false
            }
        }.start()
    }

    private fun langLabel(): String =
        java.util.Locale.forLanguageTag(Tr.lang).getDisplayName(java.util.Locale.getDefault())

    /** The site carries 97 languages and so does the app; this is where a person picks one without leaving it. */
    private fun pickLanguage() {
        // Every language the app carries, named in the DEVICE's language, not the app's: Locale.getDisplayName with
        // Locale.getDefault(), not with the language being shown. That is deliberate and it is not a bug to fix. A
        // picker has to be readable by the person who cannot read the current language - a man on an Arabic screen
        // looking for English is looking for the word "English", not for العربية. It is also why no pack carries the
        // language names: the JDK supplies them, so adding a language costs no strings.
        //
        // "en" is in the list too. Leaving it out ("the source, not a choice") was a trap: the app sets its language
        // in its own preference, so a person who switched away had no way back except clearing the app's data, which
        // costs every saved setting. android/e2e/picker.sh holds that door open and fails if it closes.
        val codes = Tr.codes()
        val labels = codes.map {
            java.util.Locale.forLanguageTag(it).getDisplayName(java.util.Locale.getDefault())
        }.toTypedArray()
        android.app.AlertDialog.Builder(this)
            .setTitle(tr("Language"))
            .setItems(labels) { _, which ->
                prefs().edit().putString("lang", codes[which]).apply()
                Tr.override(codes[which])
                recreate()
            }
            .show()
            .also {
                // The picker is a window of its own, so it needs telling as well, or the list of languages reads left
                // to right while the screen behind it reads right to left.
                it.window?.decorView?.layoutDirection =
                    if (Tr.isRtl()) View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR
            }
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (sheet != null) { closeSheet(); return }
        if (current != "mon") { showTab("mon"); return }
        super.onBackPressed()
    }

    private fun startOverlay() {
        if (!overlayGranted()) {
            // The action that needs it asks for it: Android's own screen for "Display over other apps", opened from
            // here, and the overlay starts by itself once the person comes back having allowed it.
            prefs().edit().putBoolean("pendingOverlay", true).apply()
            ask("overlay"); return
        }
        // The moment of need for the other two: the overlay is what they exist for. Its Turn off button lives in its
        // notification, and a monitor that Android puts to sleep is not a monitor, so anything still off is asked for
        // here - one at a time, never two system requests at once.
        if (!chainWaiting) {
            if (!notifGranted() && canStillAsk("notif")) ask("notif")
        }
        startForegroundService(Intent(this, OverlayService::class.java))
    }

    // The screen no longer owns the sampling loop: Monitor reads the device, keeps the history the charts will use,
    // and hands the same Reading to whoever is on screen. What is left here is rendering.
    private val onReading: (Reading) -> Unit = { r ->
            fun set(k: String, v: String) { vals[k]?.text = v }
            val na = tr("Not reported")
            set("Level", fmt(r.batteryPct, "%")); set("Health", r.health?.let { tr(it) } ?: na); set("Temperature", fmt(r.batteryTempC, "°C", 1))
            set("Power", if (r.powerW != null) fmt(r.powerW, "W", 2) else na); set("Current", fmt(r.currentMa, "mA").let { if (it == "n/a") na else it })
            set("Voltage", fmt(r.voltageV, "V", 2)); set("Charging", if (r.charging) tr("Yes") else tr("No"))
            // computeChargeTimeRemaining() answers -1 on most phones, and on an emulator always: the word "Calculating" sat
            // there for the whole run looking like a spinner that had stopped. A value the system will not report says
            // so, the same way every other unreadable reading does.
            set("Time to full", when { !r.charging -> tr("Not charging"); r.chargeMin != null -> "${r.chargeMin} " + tr("min"); else -> tr("Not reported") })
            set("Chip", r.soc.ifEmpty { na }); set("CPU cores", r.cores.toString())
            set("CPU load", if (r.cpuPct != null) "${r.cpuPct}%" else tr("Hidden by Android")); set("CPU clock", if (r.cpuMhz != null) "${r.cpuMhz} MHz" else tr("Hidden by Android"))
            dropHidden("CPU load", "CPU clock")
            set("Thermal state", r.thermal?.let { tr(it) } ?: na); set("Thermal load", if (r.headroomPct != null) "${r.headroomPct}% " + tr("of throttle limit") else na)
            set("RAM used", "${r.ramUsedMb} / ${r.ramTotalMb} MB"); set("Storage used", String.format(java.util.Locale.US, "%.1f / %.0f GB", r.storageUsedGb, r.storageTotalGb))
            set("Connection", tr(r.netType)); set("Link speed", if (r.linkMbps != null) "${r.linkMbps} Mbps" else na)
            set("Download", fmt(r.rxKBs, "KB/s", 1)); set("Upload", fmt(r.txKBs, "KB/s", 1))
            set("Refresh rate", fmt(r.refreshHz, "Hz")); set("Resolution", r.resolution)
            set("Front app", r.fgApp ?: if (usageGranted()) tr("None seen in the last minute") else tr("Needs usage access"))
            gauges["bat"]?.frac = (r.batteryPct ?: 0) / 100f
            gauges["therm"]?.frac = (r.headroomPct ?: 0) / 100f
            gauges["ram"]?.frac = if (r.ramTotalMb > 0) r.ramUsedMb.toFloat() / r.ramTotalMb else 0f
            gauges["sto"]?.frac = if (r.storageTotalGb > 0) r.storageUsedGb / r.storageTotalGb else 0f
            paintVerdicts(r); paintAlerts(r)
    }

    override fun onResume() {
        super.onResume(); Monitor.subscribe(onReading); refreshPerms(); hideBars()
        val p = prefs()
        if (p.getBoolean("pendingOverlay", false)) {
            p.edit().putBoolean("pendingOverlay", false).apply()
            if (overlayGranted()) startOverlay()
        }
        // Back from one of the system's own permission screens. A Settings screen can close without a result, so the
        // pause and resume pair is the reliable signal that the person has answered it and the queue may move on.
        if (chainWaiting && chainKind == Perms.Prompt.SCREEN && chainPaused) { chainPaused = false; chainAdvance() }
    }
    override fun onPause() { super.onPause(); Monitor.unsubscribe(onReading); if (chainWaiting) chainPaused = true }
}
