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
            p.color = if (i < on) Color.rgb(255, (138 - 79 * t).toInt(), (31 + 17 * t).toInt()) else Color.parseColor("#2A2A30")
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
    private val BG = Color.parseColor("#0E0E10"); private val CARD = Color.parseColor("#17171A"); private val RED = Color.parseColor("#FF3B30")
    private val ORANGE = Color.parseColor("#FF8A1F"); private val MUTE = Color.parseColor("#A39A94"); private val HOT = Color.parseColor("#FFE9DC")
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
        val body = GradientDrawable(); body.setColor(CARD); body.setStroke(dp(1), Color.parseColor("#2C2C32"))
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
        val panels = LinkedHashSet<LinearLayout>()
        for (n in names) {
            val v = vals[n] ?: continue
            if (v.text?.toString() != hidden) continue
            val row = v.parent as? LinearLayout ?: continue
            val panel = row.parent as? LinearLayout ?: continue
            panel.removeView(row); panels.add(panel)
        }
        for (panel in panels) {
            if (!notedPanels.add(panel)) continue
            val note = TextView(this); note.text = hidden
            mono(note, 10f, MUTE); note.setPadding(0, dp(8), 0, 0)
            panel.addView(note)
        }
    }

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
        val b = Button(this); b.text = label; b.setTextColor(Color.parseColor("#140604")); b.isAllCaps = false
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
        "home" -> homeGranted()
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
    }

    private fun permButton(key: String, f: () -> Unit): Button {
        val b = btn("") { f() }; permButtons[key] = b
        b.layoutParams = LinearLayout.LayoutParams(-1, -2).also { it.setMargins(0, 0, 0, dp(6)) }
        b.minHeight = dp(46); b.setPadding(dp(14), dp(10), dp(14), dp(10)); b.gravity = Gravity.START or Gravity.CENTER_VERTICAL
        return b
    }

    private class Row(val key: String, val on: String, val off: String, val check: () -> Boolean, val ask: () -> Unit)
    private val rows = ArrayList<Row>()

    private fun homeGranted(): Boolean {
        val i = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        return packageManager.resolveActivity(i, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName == packageName
    }
    private fun askHome() {
        if (homeGranted()) { toast(tr("REDLINE is already the home app")); return }
        try {
            if (Build.VERSION.SDK_INT >= 29) startActivityForResult((getSystemService(RoleManager::class.java)).createRequestRoleIntent(RoleManager.ROLE_HOME), 200)
            else startActivity(Intent(Settings.ACTION_HOME_SETTINGS))
        } catch (e: Exception) { try { startActivity(Intent(Settings.ACTION_HOME_SETTINGS)) } catch (e2: Exception) { openAppInfo() } }
    }

    private fun buildRows() {
        rows.clear()
        for (a in Perms.ORDER) rows.add(Row(a.key, a.on, a.off, { keyGranted(a.key) }) {
            if (keyGranted(a.key)) { toast(tr("This is already on.")); return@Row }
            // Permanently refused: no prompt can appear again, so this is the one place the app points at App info.
            if (!canStillAsk(a.key)) { openAppInfo(); return@Row }
            ask(a.key)
        })
        rows.add(Row("home", "Default home app: REDLINE", "Set as default home app", { homeGranted() }) { askHome() })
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
            val bg = GradientDrawable(); bg.setColor(CARD); bg.setStroke(dp(2), if (ok) Color.parseColor("#34C759") else RED)
            b.background = bg; b.setTextColor(if (ok) Color.parseColor("#C8F5D4") else HOT); b.textSize = 12f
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
        Monitor.attach(this)   // one sampler for the whole app; a screen subscribes to it instead of owning it
        // The moment of need for usage access, set before the monitor is built so the row arrives clickable: touching
        // the Front app reading raises Android's own screen for the permission that reading needs.
        rowClicks["Front app"] = { if (!usageGranted()) ask("usage") }
        window.statusBarColor = BG; window.navigationBarColor = BG
        // The shell: a header, the tab bar, and one content area that swaps destinations. The order comes from
        // Tabs.ORDER and nowhere else, so the phone and the desktop cannot drift apart: test/tab-order.py fails the
        // build when src/ui/index.html and Tabs.kt disagree.
        val shell = LinearLayout(this); shell.orientation = LinearLayout.VERTICAL
        val head = LinearLayout(this); head.orientation = LinearLayout.VERTICAL
        head.setPadding(dp(14), dp(20), dp(14), dp(6))
        val title = TextView(this); title.text = "REDLINE"; mono(title, 26f, RED, true); title.letterSpacing = 0.08f
        head.addView(title)
        // The version this build actually is, read from the installed package rather than typed in anywhere, so a
        // screenshot of the app says which build it is and nobody has to guess whether the phone has the new one.
        run {
            @Suppress("DEPRECATION")
            val info = packageManager.getPackageInfo(packageName, 0)
            val code = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()
            val v = TextView(this); v.text = "v" + (info.versionName ?: "?") + "  build " + code
            mono(v, 10f, MUTE); v.letterSpacing = 0.1f; head.addView(v)
        }
        head.addView(View(this), LinearLayout.LayoutParams(-1, dp(10)))
        tabBar = LinearLayout(this); tabBar!!.orientation = LinearLayout.HORIZONTAL
        val barScroll = android.widget.HorizontalScrollView(this); barScroll.isHorizontalScrollBarEnabled = false
        barScroll.addView(tabBar)
        head.addView(barScroll)
        shell.addView(head)
        val contentArea = android.widget.FrameLayout(this)
        content = contentArea
        shell.addView(contentArea, LinearLayout.LayoutParams(-1, 0, 1f))
        for ((id, label) in Tabs.ORDER) {
            val b = Button(this); b.text = tr(label).uppercase(); b.isAllCaps = false
            // Android gives a Button an 88dp minimum width, which made seven tabs much wider than their words: the bar
            // scrolled, Games and Permissions sat off the right edge, and the emulator could not find them at all. A
            // tab is as wide as its label here, so all seven are on screen and nothing is hidden behind a swipe.
            b.minWidth = 0; b.minimumWidth = 0
            b.typeface = Typeface.create(MONO, Typeface.BOLD); b.textSize = 10f; b.letterSpacing = 0.08f
            val lp = LinearLayout.LayoutParams(-2, dp(34)); lp.setMargins(0, 0, dp(6), 0); b.layoutParams = lp
            b.setPadding(dp(7), 0, dp(7), 0)
            b.setOnClickListener { showTab(id) }
            tabBar!!.addView(b); tabButtons[id] = b
        }
        showTab("mon")
        // The one screen before the app, on top of the app itself so nothing of the app shows through it: the mark at
        // the starting window's own size on #0E0E10, one motion, then it hands over once this content has painted.
        // Always gone by 2.5 s.
        val frame = android.widget.FrameLayout(this)
        frame.addView(shell)
        val open = OpenView(this, nextOpenStyle())
        frame.addView(open, android.widget.FrameLayout.LayoutParams(-1, -1))
        setContentView(frame)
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

    private var tabBar: LinearLayout? = null
    private var content: android.widget.FrameLayout? = null
    private var current = "mon"
    private val tabViews = HashMap<String, View>()
    private val tabButtons = HashMap<String, Button>()
    private var padL = 0; private var padT = 0; private var padR = 0; private var padB = 0

    /** One destination on screen at a time. The tab is built the first time it is opened, then kept. */
    private fun showTab(id: String) {
        val view = tabViews.getOrPut(id) { buildTab(id) }
        content?.removeAllViews(); content?.addView(view)
        current = id
        for ((key, b) in tabButtons) {
            val on = key == id
            val bg = GradientDrawable(); bg.setColor(if (on) RED else CARD)
            bg.setStroke(dp(1), if (on) RED else Color.parseColor("#2C2C32")); b.background = bg
            b.setTextColor(if (on) Color.parseColor("#140604") else MUTE)
        }
        if (id == "perms") { buildRows(); refreshPerms() }
    }

    /** A tab body: a scrolling column with the app's own margins, so every destination starts in the same place. */
    private fun tabScroll(build: (LinearLayout) -> Unit): View {
        val root = LinearLayout(this); root.orientation = LinearLayout.VERTICAL
        root.setPadding(dp(14), dp(6), dp(14), dp(28))
        build(root)
        val sc = ScrollView(this); sc.setBackgroundColor(BG); sc.addView(root)
        return sc
    }

    private fun buildTab(id: String): View = when (id) {
        "mon" -> tabScroll { root ->
            val bat = card("Battery", "Level", "Health", "Temperature", "Power", "Current", "Voltage", "Charging", "Time to full"); gauge(bat, "bat", "CHARGE"); root.addView(bat)
            val cpu = card("Processor", "Chip", "CPU cores", "CPU load", "CPU clock", "Thermal state", "Thermal load"); gauge(cpu, "therm", "THERMAL LOAD / THROTTLE LIMIT"); root.addView(cpu)
            val mem = card("Memory and storage", "RAM used", "Storage used"); gauge(mem, "ram", "RAM"); gauge(mem, "sto", "STORAGE"); root.addView(mem)
            root.addView(card("Network", "Connection", "Link speed", "Download", "Upload"))
            root.addView(card("Display", "Refresh rate", "Resolution"))
            root.addView(card("Foreground app", "Front app"))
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
                    row.addView(l, LinearLayout.LayoutParams(0, -2, 0.8f)); row.addView(v, LinearLayout.LayoutParams(0, -2, 2.6f))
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
            root.addView(btn("Show overlay over other apps") { startOverlay() })
            root.addView(btn("Hide overlay") { startService(Intent(this, OverlayService::class.java).setAction("STOP")) })
            // The gallery: every style the desktop offers, drawn here in its own colours, so the two programs
            // show one list instead of the phone quietly offering a shorter one.
            val styleLabel = TextView(this); mono(styleLabel, 11f, HOT, true); styleLabel.setPadding(0, dp(12), 0, dp(6))
            root.addView(styleLabel)
            val cells = ArrayList<Pair<Int, TextView>>()
            fun restyle() { if (prefs().getBoolean("running", false)) startService(Intent(this, OverlayService::class.java).setAction("RESTYLE")) }
            fun paintStyles() {
                val cur = styleOf(prefs()).name
                styleLabel.text = (tr("Overlay style: ") + cur).uppercase()
                for ((i, v) in cells) {
                    val st = STYLES[i]
                    val bg = GradientDrawable()
                    bg.setColor(Color.argb(maxOf(Color.alpha(st.bg), 235), Color.red(st.bg), Color.green(st.bg), Color.blue(st.bg)))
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
            val ivs = longArrayOf(1000, 2000, 5000)
            fun ivText() = (tr("Overlay refresh: ") + (prefs().getLong("interval", 2000L) / 1000) + tr(" s (longer saves battery)")).uppercase()
            val ivBtn = btn(ivText()) {}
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
        // Every language the app carries, named in the language the app is showing. No separate "follow the
        // device" entry: the device's own language is in the list, so choosing it is the same thing.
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
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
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
            set("Time to full", if (!r.charging) tr("Not charging") else if (r.chargeMin != null) "${r.chargeMin} " + tr("min") else tr("Calculating"))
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
