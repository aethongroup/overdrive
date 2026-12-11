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
 * The four are the ones this phone can actually read: battery, temperature, RAM and traffic. Frame rate and GPU load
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
    private val slots = arrayOf("Battery", "Temperature", "RAM", "Network")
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
        val net = if (r.netType == "Offline") DASH else String.format(java.util.Locale.US, "%.1f", (r.rxKBs + r.txKBs) / 1024f)
        val now = arrayOf(
            r.batteryPct?.let { "$it%" } ?: DASH,
            r.batteryTempC?.let { "${it.roundToInt()}\u00B0C" } ?: DASH,
            ram,
            net
        )
        for (i in values.indices) values[i].text = now[i]
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private companion object {
        const val DASH = "\u2014"
    }
}
