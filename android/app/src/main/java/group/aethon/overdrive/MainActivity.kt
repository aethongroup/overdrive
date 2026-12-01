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
import android.app.NotificationManager
import android.app.AlarmManager
import android.app.role.RoleManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast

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
    private lateinit var sampler: Sampler
    private val vals = LinkedHashMap<String, TextView>()
    private val gauges = HashMap<String, GaugeView>()
    private val BG = Color.parseColor("#0E0E10"); private val CARD = Color.parseColor("#17171A"); private val RED = Color.parseColor("#FF3B30")
    private val ORANGE = Color.parseColor("#FF8A1F"); private val MUTE = Color.parseColor("#A39A94"); private val HOT = Color.parseColor("#FFE9DC")
    private val MONO = Typeface.MONOSPACE
    private val permButtons = HashMap<String, Button>()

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
        val t = TextView(this); t.text = "// " + text.uppercase(); mono(t, 11f, ORANGE, true); t.letterSpacing = 0.12f; t.setPadding(0, 0, 0, dp(4)); c.addView(t)
    }

    private fun card(title: String, vararg rows: String): LinearLayout {
        val c = panel(); title(c, title)
        for (r in rows) {
            val row = LinearLayout(this); row.orientation = LinearLayout.HORIZONTAL; row.setPadding(0, dp(4), 0, dp(4))
            val l = TextView(this); l.text = r.uppercase(); mono(l, 12f, MUTE)
            val v = TextView(this); v.text = "..."; mono(v, 13f, HOT, true); v.gravity = Gravity.END
            row.addView(l, LinearLayout.LayoutParams(0, -2, 1f)); row.addView(v, LinearLayout.LayoutParams(0, -2, 1.2f))
            c.addView(row); vals[r] = v
        }
        return c
    }

    private fun gauge(c: LinearLayout, key: String, label: String) {
        val t = TextView(this); t.text = label; mono(t, 10f, MUTE); t.setPadding(0, dp(6), 0, dp(3)); c.addView(t)
        val g = GaugeView(this); c.addView(g, LinearLayout.LayoutParams(-1, dp(14))); gauges[key] = g
    }

    private fun btn(text: String, f: () -> Unit): Button {
        val b = Button(this); b.text = text.uppercase(); b.setTextColor(Color.parseColor("#140604")); b.isAllCaps = false
        b.typeface = Typeface.create(MONO, Typeface.BOLD); b.textSize = 12f; b.letterSpacing = 0.06f
        val bg = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(RED, ORANGE)); bg.cornerRadius = 0f; b.background = bg
        b.setOnClickListener { f() }
        val lp = LinearLayout.LayoutParams(-1, dp(46)); lp.setMargins(0, 0, 0, dp(8)); b.layoutParams = lp
        return b
    }

    private fun prefs() = getSharedPreferences("od", MODE_PRIVATE)

    // ---- permissions -------------------------------------------------------------------------------------------
    private fun notifGranted() = Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
    private fun overlayGranted() = Settings.canDrawOverlays(this)
    private fun batteryGranted() = (getSystemService(Context.POWER_SERVICE) as PowerManager).isIgnoringBatteryOptimizations(packageName)
    @Suppress("DEPRECATION")
    private fun usageGranted() = (getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager)
        .checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), packageName) == AppOpsManager.MODE_ALLOWED

    private fun openAppSettings() = startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
    private fun toast(s: String) = Toast.makeText(this, s, Toast.LENGTH_LONG).show()

    private fun askNotifications() {
        if (notifGranted()) { toast("Notifications are already allowed"); return }
        val asked = prefs().getBoolean("askedNotif", false)
        if (asked && !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
            toast("Android will not ask again. Open Settings, then Notifications, and turn them on."); openAppSettings(); return
        }
        prefs().edit().putBoolean("askedNotif", true).apply()
        requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
    }

    override fun onRequestPermissionsResult(code: Int, perms: Array<out String>, res: IntArray) {
        super.onRequestPermissionsResult(code, perms, res)
        if (code >= 100) { refreshPerms(); toast(if (res.isNotEmpty() && res.all { it == PackageManager.PERMISSION_GRANTED }) "Allowed" else "Not allowed. Tap the button again to retry, or open Settings."); return }
        if (code == 1) {
            if (res.isNotEmpty() && res[0] == PackageManager.PERMISSION_GRANTED) toast("Notifications allowed")
            else toast("Notifications are off. The overlay still runs, but its Turn off button is hidden. Tap the button again to retry.")
            refreshPerms()
        }
    }

    private fun askOverlay() {
        if (overlayGranted()) { toast("Display over other apps is already allowed"); return }
        toast("Turn on 'Allow display over other apps' for OVERDRIVE, then come back")
        startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
    }

    private fun askBattery() {
        if (batteryGranted()) { toast("Battery optimisation is already off for OVERDRIVE"); return }
        try { startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))) }
        catch (e: Exception) {
            try { startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) } catch (e2: Exception) { openAppSettings() }
        }
    }

    private fun askUsage() {
        if (usageGranted()) { toast("Usage access is already allowed"); return }
        toast("Find OVERDRIVE in the list and turn on 'Permit usage access'")
        try { startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, Uri.parse("package:$packageName"))) }
        catch (e: Exception) { startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)) }
    }

    private fun permButton(key: String, f: () -> Unit): Button { val b = btn("") { f() }; permButtons[key] = b; return b }

    private class Row(val key: String, val on: String, val off: String, val check: () -> Boolean, val ask: () -> Unit)
    private val rows = ArrayList<Row>()
    private val rtCodes = HashMap<Int, String>()

    private fun granted(p: String) = checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
    private fun runtimeRow(key: String, perms: Array<String>, on: String, off: String) {
        if (perms.isEmpty()) return
        val idx = 100 + rows.size
        rtCodes[idx] = on
        rows.add(Row(key, on, off, { perms.all { granted(it) } }) {
            if (perms.all { granted(it) }) { toast("$on already"); return@Row }
            val asked = prefs().getBoolean("asked_$key", false)
            if (asked && perms.none { shouldShowRequestPermissionRationale(it) }) {
                toast("Android will not ask again. Open Settings, then Permissions, and turn it on."); openAppSettings(); return@Row
            }
            prefs().edit().putBoolean("asked_$key", true).apply()
            requestPermissions(perms.filter { !granted(it) }.toTypedArray(), idx)
        })
    }
    private fun specialRow(key: String, on: String, off: String, check: () -> Boolean, intent: () -> Intent) {
        rows.add(Row(key, on, off, check) {
            if (check()) { toast("$on already"); return@Row }
            toast("Find OVERDRIVE in the list and turn it on, then come back")
            try { startActivity(intent()) } catch (e: Exception) { try { openAppSettings() } catch (e2: Exception) { toast("Open Settings and look for OVERDRIVE") } }
        })
    }
    private fun homeGranted(): Boolean {
        val i = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        return packageManager.resolveActivity(i, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName == packageName
    }
    private fun askHome() {
        if (homeGranted()) { toast("OVERDRIVE is already the home app"); return }
        try {
            if (Build.VERSION.SDK_INT >= 29) startActivityForResult((getSystemService(RoleManager::class.java)).createRequestRoleIntent(RoleManager.ROLE_HOME), 200)
            else startActivity(Intent(Settings.ACTION_HOME_SETTINGS))
        } catch (e: Exception) { try { startActivity(Intent(Settings.ACTION_HOME_SETTINGS)) } catch (e2: Exception) { openAppSettings() } }
    }

    private fun buildRows() {
        rows.clear()
        rows.add(Row("notif", "Notifications allowed", "Allow notifications", { notifGranted() }) { askNotifications() })
        rows.add(Row("overlay", "Display over apps allowed", "Allow display over apps", { overlayGranted() }) { askOverlay() })
        rows.add(Row("battery", "Battery optimisation off", "Keep alive: ignore battery limits", { batteryGranted() }) { askBattery() })
        rows.add(Row("usage", "Usage access allowed (shows front app)", "Allow usage access (shows front app)", { usageGranted() }) { askUsage() })
        specialRow("nlist", "Notification access allowed", "Allow notification access",
            { (Settings.Secure.getString(contentResolver, "enabled_notification_listeners") ?: "").contains(packageName) },
            { Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS) })
        specialRow("allfiles", "All files access allowed", "Allow all files access",
            { if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager() else granted(Manifest.permission.READ_EXTERNAL_STORAGE) },
            { if (Build.VERSION.SDK_INT >= 30) Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:$packageName")) else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")) })
        runtimeRow("media", if (Build.VERSION.SDK_INT >= 33) arrayOf("android.permission.READ_MEDIA_IMAGES", "android.permission.READ_MEDIA_VIDEO", "android.permission.READ_MEDIA_AUDIO") else arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE), "Photos, videos and audio allowed", "Allow photos, videos and audio")
        runtimeRow("camera", arrayOf(Manifest.permission.CAMERA), "Camera allowed", "Allow camera")
        runtimeRow("mic", arrayOf(Manifest.permission.RECORD_AUDIO), "Microphone allowed", "Allow microphone")
        runtimeRow("loc", arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), "Location allowed", "Allow location")
        runtimeRow("contacts", arrayOf(Manifest.permission.READ_CONTACTS), "Contacts allowed", "Allow contacts")
        runtimeRow("cal", arrayOf(Manifest.permission.READ_CALENDAR), "Calendar allowed", "Allow calendar")
        runtimeRow("phone", arrayOf(Manifest.permission.READ_PHONE_STATE), "Phone state allowed", "Allow phone state")
        runtimeRow("sms", arrayOf(Manifest.permission.READ_SMS), "SMS allowed", "Allow SMS")
        runtimeRow("bt", if (Build.VERSION.SDK_INT >= 31) arrayOf("android.permission.BLUETOOTH_CONNECT", "android.permission.BLUETOOTH_SCAN") else arrayOf(), "Nearby Bluetooth allowed", "Allow nearby Bluetooth")
        runtimeRow("wifi", if (Build.VERSION.SDK_INT >= 33) arrayOf("android.permission.NEARBY_WIFI_DEVICES") else arrayOf(), "Nearby Wi-Fi allowed", "Allow nearby Wi-Fi")
        specialRow("writeset", "Modify system settings allowed", "Allow modify system settings", { Settings.System.canWrite(this) },
            { Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, Uri.parse("package:$packageName")) })
        specialRow("dnd", "Do Not Disturb access allowed", "Allow Do Not Disturb access",
            { (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).isNotificationPolicyAccessGranted },
            { Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS) })
        if (Build.VERSION.SDK_INT >= 31) specialRow("alarm", "Exact alarms allowed", "Allow exact alarms",
            { (getSystemService(Context.ALARM_SERVICE) as AlarmManager).canScheduleExactAlarms() },
            { Intent("android.settings.REQUEST_SCHEDULE_EXACT_ALARM", Uri.parse("package:$packageName")) })
        specialRow("install", "Install unknown apps allowed", "Allow install unknown apps", { packageManager.canRequestPackageInstalls() },
            { Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")) })
        rows.add(Row("home", "Default home app: OVERDRIVE", "Set as default home app", { homeGranted() }) { askHome() })
    }

    private fun refreshPerms() {
        for (r in rows) permButtons[r.key]?.text = (if (r.check()) "[ON]  ${r.on}" else "[OFF] ${r.off}").uppercase()
    }

    // ---- exit confirmation ----------------------------------------------------------------------------------
    private fun exitDialog() {
        val ar = java.util.Locale.getDefault().language == "ar"
        val t = if (ar) arrayOf("الخروج من OVERDRIVE؟", "الأوفرلاي بيقفل لما تخرج. التصغير بيسيبه شغال.", "خروج", "تصغير", "إلغاء")
                else arrayOf("EXIT OVERDRIVE?", "The overlay stops when you exit. Minimize keeps it running.", "EXIT", "MINIMIZE", "CANCEL")
        val d = android.app.Dialog(this)
        d.requestWindowFeature(android.view.Window.FEATURE_NO_TITLE)
        val box = LinearLayout(this); box.orientation = LinearLayout.VERTICAL; box.setPadding(dp(20), dp(20), dp(20), dp(16))
        box.layoutDirection = if (ar) View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR
        val bg = GradientDrawable(); bg.setColor(Color.parseColor("#F2141418")); bg.setStroke(dp(1), Color.parseColor("#3A3A42"))
        box.background = LayerDrawable(arrayOf(bg, GradientDrawable().apply { setColor(RED) })).also { it.setLayerInset(1, 0, 0, 0, dp(0)); it.setLayerHeight(1, dp(3)); it.setLayerGravity(1, Gravity.TOP) }
        val h1 = TextView(this); h1.text = t[0]; mono(h1, 17f, Color.WHITE, true); h1.letterSpacing = 0.1f
        val p1 = TextView(this); p1.text = t[1]; mono(p1, 12f, MUTE); p1.setPadding(0, dp(8), 0, dp(16))
        box.addView(h1); box.addView(p1)
        fun b(txt: String, primary: Boolean, f: () -> Unit): Button { val x = btn(txt) { d.dismiss(); f() }; x.text = txt; if (primary) x.setBackgroundColor(RED); return x }
        box.addView(b(t[2], true) { stopService(Intent(this, OverlayService::class.java)); finishAndRemoveTask() })
        box.addView(b(t[3], false) { moveTaskToBack(true) })
        box.addView(b(t[4], false) { })
        d.setContentView(box)
        d.window?.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(Color.TRANSPARENT))
        d.window?.setLayout((resources.displayMetrics.widthPixels * 0.88f).toInt().coerceAtMost(dp(420)), android.view.WindowManager.LayoutParams.WRAP_CONTENT)
        d.window?.setDimAmount(0.65f)
        d.show()
    }
    @Deprecated("back")
    override fun onBackPressed() { exitDialog() }

    // ------------------------------------------------------------------------------------------------------------
    override fun onCreate(s: Bundle?) {
        super.onCreate(s)
        sampler = Sampler(this)
        window.statusBarColor = BG; window.navigationBarColor = BG
        val root = LinearLayout(this); root.orientation = LinearLayout.VERTICAL; root.setPadding(dp(14), dp(20), dp(14), dp(24))
        val title = TextView(this); title.text = "OVERDRIVE"; mono(title, 30f, RED, true); title.letterSpacing = 0.08f
        val sub = TextView(this); sub.text = "BY AETHON"; mono(sub, 9f, MUTE); sub.letterSpacing = 0.35f
        root.addView(title); root.addView(sub)
        root.addView(View(this), LinearLayout.LayoutParams(-1, dp(14)))

        val bat = card("Battery", "Level", "Health", "Temperature", "Power", "Current", "Voltage", "Charging", "Time to full"); gauge(bat, "bat", "CHARGE"); root.addView(bat)
        val cpu = card("Processor", "Chip", "CPU cores", "CPU load", "CPU clock", "Thermal state", "Thermal load"); gauge(cpu, "therm", "THERMAL LOAD / THROTTLE LIMIT"); root.addView(cpu)
        val mem = card("Memory and storage", "RAM used", "Storage used"); gauge(mem, "ram", "RAM"); gauge(mem, "sto", "STORAGE"); root.addView(mem)
        root.addView(card("Network", "Connection", "Link speed", "Download", "Upload"))
        root.addView(card("Display", "Refresh rate", "Resolution"))
        root.addView(card("Foreground app", "Front app"))

        val note = TextView(this); mono(note, 11f, MUTE)
        note.text = "Android hides CPU load, per-core clocks and GPU data from apps on most phones, so those say Hidden by Android. Nothing here is estimated. Link speed is the figure the network reports, not a speed test. Storage readings need no permission. FPS of other apps is not available on Android."
        root.addView(note)
        root.addView(View(this), LinearLayout.LayoutParams(-1, dp(12)))

        val pc = panel(); title(pc, "Permissions"); root.addView(pc)
        buildRows()
        for (r in rows) pc.addView(permButton(r.key) { r.ask(); h.postDelayed({ refreshPerms() }, 800) })

        root.addView(btn("Show overlay over other apps") { startOverlay() })
        root.addView(btn("Hide overlay") { startService(Intent(this, OverlayService::class.java).setAction("STOP")) })
        val styleBtn = btn("Overlay style: " + STYLES[prefs().getInt("style", 0).coerceIn(0, STYLES.size - 1)].name) {}
        styleBtn.setOnClickListener {
            val p = prefs(); val n = (p.getInt("style", 0) + 1) % STYLES.size
            p.edit().putInt("style", n).apply(); styleBtn.text = ("Overlay style: " + STYLES[n].name).uppercase()
            if (p.getBoolean("running", false)) startService(Intent(this, OverlayService::class.java).setAction("RESTYLE"))
        }
        root.addView(styleBtn)
        val ivs = longArrayOf(1000, 2000, 5000)
        fun ivText() = ("Overlay refresh: " + (prefs().getLong("interval", 2000L) / 1000) + " s (longer saves battery)").uppercase()
        val ivBtn = btn(ivText()) {}
        ivBtn.setOnClickListener {
            val p = prefs(); val cur = p.getLong("interval", 2000L)
            p.edit().putLong("interval", ivs[(ivs.indexOf(cur) + 1) % ivs.size]).apply(); ivBtn.text = ivText()
        }
        root.addView(ivBtn)
        val sc = ScrollView(this); sc.setBackgroundColor(BG); sc.addView(root); setContentView(sc)
        refreshPerms()
        if (Build.VERSION.SDK_INT >= 33 && !prefs().getBoolean("askedNotif", false)) askNotifications()
    }

    private fun startOverlay() {
        if (!overlayGranted()) {
            // Android needs the user to flip this switch in Settings. Remember we asked, and start the overlay when they come back.
            prefs().edit().putBoolean("pendingOverlay", true).apply()
            askOverlay(); return
        }
        startForegroundService(Intent(this, OverlayService::class.java))
    }

    private val tick = object : Runnable {
        override fun run() {
            val r = sampler.read()
            fun set(k: String, v: String) { vals[k]?.text = v }
            val na = "Not reported"
            set("Level", fmt(r.batteryPct, "%")); set("Health", r.health ?: na); set("Temperature", fmt(r.batteryTempC, "°C", 1))
            set("Power", if (r.powerW != null) fmt(r.powerW, "W", 2) else na); set("Current", fmt(r.currentMa, "mA").let { if (it == "n/a") na else it })
            set("Voltage", fmt(r.voltageV, "V", 2)); set("Charging", if (r.charging) "Yes" else "No")
            set("Time to full", if (!r.charging) "Not charging" else if (r.chargeMin != null) "${r.chargeMin} min" else "Calculating")
            set("Chip", r.soc.ifEmpty { na }); set("CPU cores", r.cores.toString())
            set("CPU load", if (r.cpuPct != null) "${r.cpuPct}%" else "Hidden by Android"); set("CPU clock", if (r.cpuMhz != null) "${r.cpuMhz} MHz" else "Hidden by Android")
            set("Thermal state", r.thermal ?: na); set("Thermal load", if (r.headroomPct != null) "${r.headroomPct}% of throttle limit" else na)
            set("RAM used", "${r.ramUsedMb} / ${r.ramTotalMb} MB"); set("Storage used", String.format(java.util.Locale.US, "%.1f / %.0f GB", r.storageUsedGb, r.storageTotalGb))
            set("Connection", r.netType); set("Link speed", if (r.linkMbps != null) "${r.linkMbps} Mbps" else na)
            set("Download", fmt(r.rxKBs, "KB/s", 1)); set("Upload", fmt(r.txKBs, "KB/s", 1))
            set("Refresh rate", fmt(r.refreshHz, "Hz")); set("Resolution", r.resolution)
            set("Front app", r.fgApp ?: if (usageGranted()) "None seen in the last minute" else "Needs usage access")
            gauges["bat"]?.frac = (r.batteryPct ?: 0) / 100f
            gauges["therm"]?.frac = (r.headroomPct ?: 0) / 100f
            gauges["ram"]?.frac = if (r.ramTotalMb > 0) r.ramUsedMb.toFloat() / r.ramTotalMb else 0f
            gauges["sto"]?.frac = if (r.storageTotalGb > 0) r.storageUsedGb / r.storageTotalGb else 0f
            h.postDelayed(this, 2000)
        }
    }

    override fun onResume() {
        super.onResume(); h.post(tick); refreshPerms()
        val p = prefs()
        if (p.getBoolean("pendingOverlay", false)) {
            p.edit().putBoolean("pendingOverlay", false).apply()
            if (overlayGranted()) startOverlay()
        }
    }
    override fun onPause() { super.onPause(); h.removeCallbacks(tick) }
}
