package group.aethon.overdrive

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.view.View

/**
 * One navigation icon, drawn from the same stroke shapes the web looks use: 24x24, 1.8 dp stroke, round caps, no fill.
 *
 * The app has no androidx and no icon set, so the shapes are drawn here rather than shipped as bitmaps: a vector drawn
 * at the density of the screen is sharp at every size, and the tint follows the tab that is on.
 */
class IconView(ctx: Context, private val kind: String) : View(ctx) {
    var tint = Color.WHITE
        set(v) { field = v; invalidate() }

    private val d = resources.displayMetrics.density
    private val p = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE; strokeWidth = 1.8f * d
        strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND
    }

    override fun onMeasure(w: Int, h: Int) {
        val s = (22 * d).toInt()
        setMeasuredDimension(resolveSize(s, w), resolveSize(s, h))
    }

    override fun onDraw(c: Canvas) {
        p.color = tint
        val k = width / 24f
        c.save(); c.scale(k, k)
        when (kind) {
            "mon" -> {
                val path = Path()
                path.moveTo(3f, 13f); path.lineTo(7f, 13f); path.lineTo(10f, 20f); path.lineTo(14f, 4f); path.lineTo(17f, 13f); path.lineTo(21f, 13f)
                c.drawPath(path, p)
            }
            "ctl" -> {
                c.drawLine(4f, 6f, 13f, 6f, p); c.drawLine(19f, 6f, 21f, 6f, p); c.drawCircle(16f, 6f, 2.2f, p)
                c.drawLine(4f, 12f, 7f, 12f, p); c.drawLine(13f, 12f, 21f, 12f, p); c.drawCircle(10f, 12f, 2.2f, p)
                c.drawLine(4f, 18f, 13f, 18f, p); c.drawLine(19f, 18f, 21f, 18f, p); c.drawCircle(16f, 18f, 2.2f, p)
            }
            "fps" -> {
                c.drawRoundRect(3f, 4f, 21f, 16f, 2f, 2f, p)
                c.drawRoundRect(10f, 12f, 21f, 20f, 2f, 2f, p)
            }
            "prof" -> {
                c.drawLine(4f, 7f, 20f, 7f, p); c.drawLine(4f, 12f, 20f, 12f, p); c.drawLine(4f, 17f, 14f, 17f, p)
            }
            "bench" -> {
                c.drawLine(4f, 20f, 20f, 20f, p)
                c.drawRect(6f, 13f, 9f, 19f, p); c.drawRect(11f, 8f, 14f, 19f, p); c.drawRect(16f, 11f, 19f, 19f, p)
            }
            "games" -> {
                c.drawRoundRect(3f, 7f, 21f, 17f, 5f, 5f, p)
                c.drawLine(8f, 12f, 12f, 12f, p); c.drawLine(10f, 10f, 10f, 14f, p)
                c.drawCircle(16f, 11f, 1f, p); c.drawCircle(18f, 13.5f, 1f, p)
            }
            "perms" -> {
                c.drawCircle(12f, 12f, 9f, p)
                c.drawLine(7.5f, 12.5f, 10.5f, 15.5f, p); c.drawLine(10.5f, 15.5f, 16.5f, 8.5f, p)
            }
            else -> { // settings: a gear
                c.drawCircle(12f, 12f, 3.2f, p)
                for (i in 0 until 8) {
                    val a = Math.toRadians(i * 45.0)
                    val x1 = 12f + (6.2 * Math.cos(a)).toFloat(); val y1 = 12f + (6.2 * Math.sin(a)).toFloat()
                    val x2 = 12f + (9.0 * Math.cos(a)).toFloat(); val y2 = 12f + (9.0 * Math.sin(a)).toFloat()
                    c.drawLine(x1, y1, x2, y2, p)
                }
            }
        }
        c.restore()
    }
}
