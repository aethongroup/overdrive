package group.aethon.overdrive

import android.content.Context
import android.graphics.Typeface
import android.util.TypedValue
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.roundToInt

/**
 * The four numbers that never move.
 *
 * The direction he chose is one fixed bar across the top of every screen: the same four readings, in the same four
 * places, while the body underneath changes. That promise only holds if the bar is drawn once, by one view, above
 * whatever the destination builds, so this class owns it and MainActivity wraps every destination in it. A screen
 * cannot put the numbers somewhere else without deleting the thing that draws them.
 *
 * The four are the ones this phone can actually read and that no screen already shows at a glance: time since the
 * machine came up, temperature, RAM and traffic. Battery was in the second version and came out: the status bar carries
 * the battery level and the Monitor screen carries a whole battery card, so that slot repeated what was already on the
 * screen it sat above. Frame rate and GPU load
 * are not among them, because Android gives no app either number for another app's rendering. CPU load was in the first
 * version and came out after the first frames: on API 33 the app is refused /proc/stat, so that slot sat on a dash in
 * every picture, which is the half-dashed bar this was supposed to avoid. A slot that says "—" forever is a worse
 * answer than a slot that is not there. If one of the four is unreadable in a given moment its slot stays exactly
 * where it is and shows a dash: a bar that reflows is not a fixed bar, and a slot that disappears is how "the numbers
 * are always in the same place" quietly stops being true.
 *
 * The labels go through tr() and the row is laid out in the layout's own direction, so Arabic puts the first slot on
 * the right without this file knowing which language it is drawing.
 */
class Strip(ctx: Context) : LinearLayout(ctx) {
    private val slots = arrayOf("Uptime", "Temperature", "RAM", "Network")
    private val values = ArrayList<TextView>(slots.size)
    private val reader: (Reading) -> Unit = { r -> bind(r) }

    init {
        orientation = HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        setBackgroundColor(Th.card)
        setPadding(dp(8), dp(8), dp(8), dp(8))
        for (name in slots) {
            val col = LinearLayout(context)
            col.orientation = VERTICAL
            col.gravity = Gravity.CENTER_HORIZONTAL
            val label = TextView(context)
            label.typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
            label.setTextSize(TypedValue.COMPLEX_UNIT_SP, 9f)
            label.letterSpacing = 0.14f
            label.setTextColor(Th.mute)
            label.text = tr(name).uppercase()
            label.gravity = Gravity.CENTER_HORIZONTAL
            val value = TextView(context)
            value.typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
            value.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
            value.setTextColor(Th.tx)
            value.text = DASH
            value.gravity = Gravity.CENTER_HORIZONTAL
            col.addView(label)
            col.addView(value)
            addView(col, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
            values.add(value)
        }
    }

    /** Subscribed only while it is on screen: a cached tab's bar must not keep the sampler running. */
    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        Monitor.subscribe(reader)
    }

    override fun onDetachedFromWindow() {
        Monitor.unsubscribe(reader)
        super.onDetachedFromWindow()
    }

    private fun bind(r: Reading) {
        val ram = if (r.ramTotalMb > 0) "${((r.ramUsedMb.toFloat() / r.ramTotalMb) * 100f).roundToInt()}%" else DASH
        val now = arrayOf(
            uptime(r.uptimeMin),
            r.batteryTempC?.let { "${it.roundToInt()}\u00B0C" } ?: DASH,
            ram,
            traffic(r)
        )
        for (i in values.indices) {
            values[i].text = now[i]
            // A rate needs its unit to be a reading rather than a bare zero: "0.0" on its own reads as a metric that
            // does not work (owner, 11 Dec). The unit makes the string longer than the other three slots, so that slot
            // alone is set smaller rather than allowed to clip its neighbours.
            values[i].setTextSize(TypedValue.COMPLEX_UNIT_SP, if (now[i].length > 4) 12f else 17f)
        }
    }

    /** A rate with its unit, in the unit that keeps the number short. Offline is a dash, not a zero: a slot with
     *  nothing to report says so, and "0.0" with no unit says nothing at all. */
    private fun traffic(r: Reading): String {
        if (r.netType == "Offline") return DASH
        val kbs = r.rxKBs + r.txKBs
        return if (kbs < 1000f) "${kbs.roundToInt()} KB/s" else String.format(java.util.Locale.US, "%.1f MB/s", kbs / 1024f)
    }

    /**
     * "6h12" or "42m": four characters at most, so the slot never grows into its neighbour. The unit is the
     * app's language, not English - an Arabic screen was reading "مدة التشغيل 1m" - and it goes through the
     * same table as every other word so a language that writes the unit differently gets it right.
     */
    private fun uptime(min: Long): String = when {
        min <= 0 -> DASH
        min < 60 -> "${min}${Tr.t("m")}"
        else -> "${min / 60}${Tr.t("h")}" + (min % 60).toString().padStart(2, '0')
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private companion object {
        const val DASH = "\u2014"
    }
}
