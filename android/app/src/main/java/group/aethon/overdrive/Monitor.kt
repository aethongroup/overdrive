package group.aethon.overdrive

import android.content.Context
import android.os.Handler
import android.os.Looper

/**
 * One sampler for the whole app: it reads the device on a fixed cadence, keeps a short history of every series a
 * screen might chart, and hands the same Reading to whoever is on screen.
 *
 * Before this, the single screen owned the loop: the sampler was created in the activity, the tick was the activity's
 * Runnable, and nothing else could see a reading. That is why the screen and the data were the same thing. A shell (any
 * of the looks) now subscribes; the overlay service keeps its own cadence because it must run with no activity at all.
 */
object Monitor {
    /** How many samples a chart may ask for. 60 at the default 2 s cadence is two minutes. */
    const val HISTORY = 60
    const val DEFAULT_INTERVAL_MS = 2000L

    private val h = Handler(Looper.getMainLooper())
    private var sampler: Sampler? = null
    private val listeners = LinkedHashSet<(Reading) -> Unit>()
    private val series = LinkedHashMap<String, ArrayDeque<Float>>()

    var latest: Reading? = null
        private set
    var intervalMs: Long = DEFAULT_INTERVAL_MS
        private set
    private var running = false

    private val tick = object : Runnable {
        override fun run() {
            val s = sampler ?: return
            val r = s.read()
            latest = r
            push("cpu", r.cpuPct?.toFloat())
            push("ram", if (r.ramTotalMb > 0) r.ramUsedMb.toFloat() / r.ramTotalMb * 100f else null)
            push("battery", r.batteryPct?.toFloat())
            push("thermal", r.headroomPct?.toFloat())
            push("storage", if (r.storageTotalGb > 0) (r.storageUsedGb / r.storageTotalGb * 100f) else null)
            push("rx", r.rxKBs)
            push("tx", r.txKBs)
            for (l in listeners.toList()) {
                try { l(r) } catch (e: Exception) { android.util.Log.w("REDLINE-MONITOR", "listener failed: ${e.message}") }
            }
            h.postDelayed(this, intervalMs)
        }
    }

    fun attach(ctx: Context) {
        if (sampler == null) sampler = Sampler(ctx.applicationContext)
    }

    /** Subscribe. The latest reading is delivered at once when there is one, so a screen opens with numbers, not dashes. */
    fun subscribe(l: (Reading) -> Unit) {
        listeners.add(l)
        latest?.let { l(it) }
        start()
    }

    fun unsubscribe(l: (Reading) -> Unit) {
        listeners.remove(l)
        if (listeners.isEmpty()) stop()
    }

    fun start() {
        if (running || sampler == null) return
        running = true
        h.post(tick)
    }

    fun stop() {
        running = false
        h.removeCallbacks(tick)
    }

    fun setInterval(ms: Long) {
        intervalMs = ms
        if (running) { h.removeCallbacks(tick); h.post(tick) }
    }

    /** The last [HISTORY] samples of one series, oldest first. Empty until the second sample. */
    fun series(key: String): List<Float> = series[key]?.toList() ?: emptyList()

    private fun push(key: String, v: Float?) {
        if (v == null || v.isNaN() || v.isInfinite()) return
        val d = series.getOrPut(key) { ArrayDeque() }
        d.addLast(v)
        while (d.size > HISTORY) d.removeFirst()
    }
}
