package group.aethon.overdrive

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.TrafficStats
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.PowerManager
import android.os.StatFs
import android.view.WindowManager
import java.io.File

/** One reading. A field is null when Android does not let an app read it. */
data class Reading(
    val batteryPct: Int?, val batteryTempC: Float?, val charging: Boolean, val currentMa: Int?, val voltageV: Float?,
    val cpuPct: Int?, val cpuMhz: Int?, val thermal: String?,
    val ramUsedMb: Long, val ramTotalMb: Long, val storageUsedGb: Float, val storageTotalGb: Float,
    val rxKBs: Float, val txKBs: Float, val refreshHz: Float
)

class Sampler(private val ctx: Context) {
    private var lastRx = TrafficStats.getTotalRxBytes()
    private var lastTx = TrafficStats.getTotalTxBytes()
    private var lastT = System.nanoTime()
    private var lastIdle = -1L
    private var lastTotal = -1L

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
                if (t != null && t > 0) vals.add((t / 1000).toInt())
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
        return Reading(
            if (level >= 0) level * 100 / scale else null, if (temp != Int.MIN_VALUE) temp / 10f else null,
            status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL, ma, if (volt > 0) volt / 1000f else null,
            cpuLoad(), cpuMhz(), thermal,
            (mi.totalMem - mi.availMem) / 1048576, mi.totalMem / 1048576, totalGb - freeGb, totalGb, rxs, txs, hz
        )
    }
}

fun fmt(v: Number?, unit: String, digits: Int = 0): String = if (v == null) "n/a" else String.format(java.util.Locale.US, "%.${digits}f %s", v.toDouble(), unit).trim()
