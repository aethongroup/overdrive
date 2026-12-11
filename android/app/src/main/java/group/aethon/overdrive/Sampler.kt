package group.aethon.overdrive

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.TrafficStats
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.PowerManager
import android.os.StatFs
import android.os.SystemClock
import android.view.WindowManager
import java.io.File

/** One reading. A field is null when Android does not let an app read it. */
data class Reading(
    val batteryPct: Int?, val batteryTempC: Float?, val charging: Boolean, val currentMa: Int?, val voltageV: Float?,
    val cpuPct: Int?, val cpuMhz: Int?, val thermal: String?,
    val ramUsedMb: Long, val ramTotalMb: Long, val storageUsedGb: Float, val storageTotalGb: Float,
    val rxKBs: Float, val txKBs: Float, val refreshHz: Float,
    val cores: Int = 0, val soc: String = "", val health: String? = null, val powerW: Float? = null, val chargeMin: Int? = null,
    val headroomPct: Int? = null, val fgApp: String? = null, val netType: String = "Offline", val linkMbps: Int? = null, val resolution: String = "",
    /** Minutes since the machine came up. The one number the bar can carry that no card on any screen already shows. */
    val uptimeMin: Long = 0
)

class Sampler(private val ctx: Context) {
    private var lastRx = TrafficStats.getTotalRxBytes()
    private var lastTx = TrafficStats.getTotalTxBytes()
    private var lastT = System.nanoTime()
    private var lastIdle = -1L
    private var lastTotal = -1L
    private var headroom: Int? = null
    private var headroomAt = 0L
    private var fgPkg: String? = null
    private var fgLabel: String? = null
    private var fgAt = 0L

    private fun headroomNow(pm: PowerManager): Int? {
        if (Build.VERSION.SDK_INT < 30) return null
        val t = System.nanoTime()
        if (t - headroomAt > 10_000_000_000L) {   // Android rate-limits this call
            headroomAt = t
            val f = try { pm.getThermalHeadroom(10) } catch (e: Exception) { Float.NaN }
            headroom = if (f.isNaN() || f < 0) null else (f * 100).toInt().coerceAtMost(200)
        }
        return headroom
    }

    /** Needs the Usage access permission. Returns the app that was most recently moved to the foreground. */
    private fun foregroundApp(): String? {
        return try {
            val ao = ctx.getSystemService(Context.APP_OPS_SERVICE) as android.app.AppOpsManager
            @Suppress("DEPRECATION")
            if (ao.checkOpNoThrow(android.app.AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), ctx.packageName) != android.app.AppOpsManager.MODE_ALLOWED) return null
            val um = ctx.getSystemService(Context.USAGE_STATS_SERVICE) as android.app.usage.UsageStatsManager
            val now = System.currentTimeMillis()
            // Read only events newer than the last one seen (first call: the last hour). The app stays "current" until a newer
            // foreground event arrives, instead of disappearing after 60 s without an app switch, and its name is looked up once.
            val ev = um.queryEvents(if (fgPkg == null) now - 3_600_000L else fgAt, now); val e = android.app.usage.UsageEvents.Event()
            while (ev.hasNextEvent()) {
                ev.getNextEvent(e)
                if (e.eventType == android.app.usage.UsageEvents.Event.MOVE_TO_FOREGROUND) {
                    if (e.packageName != fgPkg) { fgPkg = e.packageName; fgLabel = null }
                    fgAt = e.timeStamp + 1
                }
            }
            val pkg = fgPkg
            if (pkg != null && fgLabel == null) fgLabel = try { ctx.packageManager.getApplicationLabel(ctx.packageManager.getApplicationInfo(pkg, 0)).toString() } catch (x: Exception) { pkg.substringAfterLast('.') }
            fgLabel
        } catch (e: Exception) { null }
    }

    private fun net(): Pair<String, Int?> {
        return try {
            val cm = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val c = cm.getNetworkCapabilities(cm.activeNetwork) ?: return Pair("Offline", null)
            val kind = when {
                c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Wi-Fi"
                c.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "Mobile data"
                c.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "Ethernet"
                else -> "Connected"
            }
            val mbps = c.linkDownstreamBandwidthKbps / 1000
            Pair(kind, if (mbps > 0) mbps else null)
        } catch (e: Exception) { Pair("n/a", null) }
    }

    private fun cpuLoad(): Int? {
        return try {
            val line = File("/proc/stat").bufferedReader().use { it.readLine() } ?: return null
            val p = line.trim().split(Regex("\\s+")).drop(1).mapNotNull { it.toLongOrNull() }
            if (p.size < 5) return null
            val idle = p[3] + p.getOrElse(4) { 0L }
            val total = p.sum()
            val r = if (lastTotal > 0 && total > lastTotal) (100 * ((total - lastTotal) - (idle - lastIdle)) / (total - lastTotal)).toInt() else null
            lastIdle = idle; lastTotal = total
            r?.coerceIn(0, 100)
        } catch (e: Exception) { null }
    }

    private fun cpuMhz(): Int? {
        val vals = ArrayList<Int>()
        for (i in 0 until Runtime.getRuntime().availableProcessors()) {
            try {
                val t = File("/sys/devices/system/cpu/cpu$i/cpufreq/scaling_cur_freq").readText().trim().toLongOrNull()
                if (t != null && t >= 1000) vals.add((t / 1000).toInt())   // kHz -> MHz; ignore bogus tiny values
            } catch (e: Exception) { /* blocked on most phones */ }
        }
        return if (vals.isEmpty()) null else vals.max()
    }

    fun read(): Reading {
        val b = ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = b?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = b?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        val temp = b?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE) ?: Int.MIN_VALUE
        val volt = b?.getIntExtra(BatteryManager.EXTRA_VOLTAGE, 0) ?: 0
        val status = b?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val bm = ctx.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        val cur = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CURRENT_NOW)
        // Some phones report microamps, some milliamps. Values above 20000 are treated as microamps.
        val ma = if (cur == Int.MIN_VALUE || cur == 0) null else Math.abs(if (Math.abs(cur) > 20000) cur / 1000 else cur)

        val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mi = ActivityManager.MemoryInfo(); am.getMemoryInfo(mi)

        val sf = StatFs(Environment.getDataDirectory().path)
        val totalGb = sf.totalBytes / 1e9f; val freeGb = sf.availableBytes / 1e9f

        val now = System.nanoTime(); val dt = (now - lastT) / 1e9f
        val rx = TrafficStats.getTotalRxBytes(); val tx = TrafficStats.getTotalTxBytes()
        val rxs = if (lastRx >= 0 && rx >= 0 && dt > 0) (rx - lastRx) / 1024f / dt else 0f
        val txs = if (lastTx >= 0 && tx >= 0 && dt > 0) (tx - lastTx) / 1024f / dt else 0f
        lastRx = rx; lastTx = tx; lastT = now

        var thermal: String? = null
        if (Build.VERSION.SDK_INT >= 29) {
            val pm = ctx.getSystemService(Context.POWER_SERVICE) as PowerManager
            thermal = when (pm.currentThermalStatus) {
                PowerManager.THERMAL_STATUS_NONE -> "Normal"
                PowerManager.THERMAL_STATUS_LIGHT -> "Light throttling"
                PowerManager.THERMAL_STATUS_MODERATE -> "Moderate throttling"
                PowerManager.THERMAL_STATUS_SEVERE -> "Severe throttling"
                PowerManager.THERMAL_STATUS_CRITICAL -> "Critical"
                PowerManager.THERMAL_STATUS_EMERGENCY -> "Emergency"
                PowerManager.THERMAL_STATUS_SHUTDOWN -> "Shutdown"
                else -> null
            }
        }
        val wm = ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager
        @Suppress("DEPRECATION") val hz = wm.defaultDisplay.refreshRate
        val pmx = ctx.getSystemService(Context.POWER_SERVICE) as PowerManager
        val healthStr = when (b?.getIntExtra(BatteryManager.EXTRA_HEALTH, 0)) {
            BatteryManager.BATTERY_HEALTH_GOOD -> "Good"; BatteryManager.BATTERY_HEALTH_OVERHEAT -> "Overheating"
            BatteryManager.BATTERY_HEALTH_COLD -> "Cold"; BatteryManager.BATTERY_HEALTH_OVER_VOLTAGE -> "Over voltage"
            BatteryManager.BATTERY_HEALTH_DEAD -> "Dead"; else -> null
        }
        val charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
        var chargeMin: Int? = null
        if (charging && Build.VERSION.SDK_INT >= 28) { val ms = bm.computeChargeTimeRemaining(); if (ms > 0) chargeMin = (ms / 60000).toInt() }
        val pw = if (volt > 0 && ma != null) volt / 1000f * ma / 1000f else null
        val soc = if (Build.VERSION.SDK_INT >= 31 && Build.SOC_MODEL != Build.UNKNOWN) (Build.SOC_MANUFACTURER + " " + Build.SOC_MODEL).trim() else Build.HARDWARE
        val dm = ctx.resources.displayMetrics
        val (netKind, mbps) = net()
        return Reading(
            if (level >= 0) level * 100 / scale else null, if (temp != Int.MIN_VALUE) temp / 10f else null,
            charging, ma, if (volt > 0) volt / 1000f else null,
            cpuLoad(), cpuMhz(), thermal,
            (mi.totalMem - mi.availMem) / 1048576, mi.totalMem / 1048576, totalGb - freeGb, totalGb, rxs, txs, hz,
            Runtime.getRuntime().availableProcessors(), soc, healthStr, pw, chargeMin, headroomNow(pmx), foregroundApp(), netKind, mbps, "${dm.widthPixels}x${dm.heightPixels}", SystemClock.elapsedRealtime() / 60000
        )
    }
}

fun fmt(v: Number?, unit: String, digits: Int = 0): String = if (v == null) "n/a" else String.format(java.util.Locale.US, "%.${digits}f %s", v.toDouble(), unit).trim()
