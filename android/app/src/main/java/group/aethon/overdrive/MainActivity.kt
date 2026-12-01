package group.aethon.overdrive

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

class MainActivity : Activity() {
    private val h = Handler(Looper.getMainLooper())
    private lateinit var sampler: Sampler
    private val vals = LinkedHashMap<String, TextView>()
    private val BG = Color.parseColor("#06080F"); private val CARD = Color.parseColor("#0D1220"); private val ACC = Color.parseColor("#4DE1FF")
    private val MUTE = Color.parseColor("#8A94B3")

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private fun card(title: String, vararg rows: String): LinearLayout {
        val c = LinearLayout(this); c.orientation = LinearLayout.VERTICAL; c.setPadding(dp(16), dp(12), dp(16), dp(12))
        val bg = GradientDrawable(); bg.setColor(CARD); bg.cornerRadius = dp(14).toFloat(); bg.setStroke(dp(1), Color.parseColor("#1B2440")); c.background = bg
        val lp = LinearLayout.LayoutParams(-1, -2); lp.setMargins(0, 0, 0, dp(12)); c.layoutParams = lp
        val t = TextView(this); t.text = title.uppercase(); t.setTextColor(MUTE); t.textSize = 11f; t.letterSpacing = 0.14f; c.addView(t)
        for (r in rows) {
            val row = LinearLayout(this); row.orientation = LinearLayout.HORIZONTAL; row.setPadding(0, dp(5), 0, dp(5))
            val l = TextView(this); l.text = r; l.setTextColor(Color.parseColor("#E8ECF8")); l.textSize = 14f
            val v = TextView(this); v.text = "…"; v.setTextColor(ACC); v.textSize = 14f; v.typeface = Typeface.DEFAULT_BOLD; v.gravity = Gravity.END
            row.addView(l, LinearLayout.LayoutParams(0, -2, 1f)); row.addView(v, LinearLayout.LayoutParams(0, -2, 1f))
            c.addView(row); vals[r] = v
        }
        return c
    }

    private fun btn(text: String, f: () -> Unit): Button {
        val b = Button(this); b.text = text; b.setTextColor(Color.parseColor("#04101A")); b.isAllCaps = false
        val bg = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(ACC, Color.parseColor("#8B5CFF"))); bg.cornerRadius = dp(10).toFloat(); b.background = bg
        b.setOnClickListener { f() }
        val lp = LinearLayout.LayoutParams(-1, dp(48)); lp.setMargins(0, 0, 0, dp(8)); b.layoutParams = lp
        return b
    }

    override fun onCreate(s: Bundle?) {
        super.onCreate(s)
        sampler = Sampler(this)
        window.statusBarColor = BG; window.navigationBarColor = BG
        val root = LinearLayout(this); root.orientation = LinearLayout.VERTICAL; root.setPadding(dp(16), dp(20), dp(16), dp(24))
        val title = TextView(this); title.text = "OVERDRIVE"; title.setTextColor(ACC); title.textSize = 26f; title.typeface = Typeface.DEFAULT_BOLD; title.letterSpacing = 0.2f
        val sub = TextView(this); sub.text = "AETHON"; sub.setTextColor(MUTE); sub.textSize = 11f; sub.letterSpacing = 0.45f
        root.addView(title); root.addView(sub)
        val sp = LinearLayout.LayoutParams(-1, dp(16)); root.addView(View(this), sp)
        root.addView(card("Battery", "Level", "Health", "Temperature", "Power", "Current", "Voltage", "Charging", "Time to full"))
        root.addView(card("Processor", "Chip", "CPU cores", "CPU load", "CPU clock", "Thermal state", "Thermal load"))
        root.addView(card("Memory and storage", "RAM used", "Storage used"))
        root.addView(card("Network", "Connection", "Link speed", "Download", "Upload"))
        root.addView(card("Display", "Refresh rate", "Resolution"))
        val note = TextView(this); note.setTextColor(MUTE); note.textSize = 12f
        note.text = "Android hides CPU load, per-core clocks and GPU data from apps on most phones, so those say Hidden by Android. Nothing here is estimated. Link speed is the figure the network reports, not a speed test. FPS of other apps is not available on Android."
        root.addView(note)
        root.addView(View(this), LinearLayout.LayoutParams(-1, dp(12)))
        root.addView(btn("Show overlay over other apps") { startOverlay() })
        root.addView(btn("Hide overlay") { startService(Intent(this, OverlayService::class.java).setAction("STOP")) })
        val styleBtn = btn("Overlay style: " + STYLES[getSharedPreferences("od", MODE_PRIVATE).getInt("style", 0)].name) {}
        styleBtn.setOnClickListener {
            val p = getSharedPreferences("od", MODE_PRIVATE); val n = (p.getInt("style", 0) + 1) % STYLES.size
            p.edit().putInt("style", n).apply(); styleBtn.text = "Overlay style: " + STYLES[n].name
            if (p.getBoolean("running", false)) startService(Intent(this, OverlayService::class.java).setAction("RESTYLE"))
        }
        root.addView(styleBtn)
        val ivs = longArrayOf(1000, 2000, 5000)
        fun ivText() = "Overlay refresh: " + (getSharedPreferences("od", MODE_PRIVATE).getLong("interval", 2000L) / 1000) + " s (longer saves battery)"
        val ivBtn = btn(ivText()) {}
        ivBtn.setOnClickListener {
            val p = getSharedPreferences("od", MODE_PRIVATE); val cur = p.getLong("interval", 2000L)
            p.edit().putLong("interval", ivs[(ivs.indexOf(cur) + 1) % ivs.size]).apply(); ivBtn.text = ivText()
        }
        root.addView(ivBtn)
        val sc = ScrollView(this); sc.setBackgroundColor(BG); sc.addView(root); setContentView(sc)
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
    }

    private fun startOverlay() {
        if (!Settings.canDrawOverlays(this)) {
            // Android needs the user to flip this switch in Settings. Remember we asked, and start the overlay when they come back.
            getSharedPreferences("od", MODE_PRIVATE).edit().putBoolean("pendingOverlay", true).apply()
            android.widget.Toast.makeText(this, "Turn on 'Allow display over other apps' for OVERDRIVE, then come back", android.widget.Toast.LENGTH_LONG).show()
            startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))); return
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
            h.postDelayed(this, 2000)
        }
    }
    override fun onResume() {
        super.onResume(); h.post(tick)
        val p = getSharedPreferences("od", MODE_PRIVATE)
        if (p.getBoolean("pendingOverlay", false)) {
            p.edit().putBoolean("pendingOverlay", false).apply()
            if (Settings.canDrawOverlays(this)) startOverlay()
        }
    }
    override fun onPause() { super.onPause(); h.removeCallbacks(tick) }
}
