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
                // Four bars of different heights, not three sliders with knobs. At 22dp the sliders were a row of thin
                // lines with dots, which is the same mass and the same silhouette as the two rectangles next to it, and
                // the owner could not tell the five tabs apart without reading the words under them (11 Dec). Bars are
                // a blocky, unmistakable outline: nothing else in the row has a stepped edge.
                // Three bars, not four: four strokes inside 24 units merged into one blocky mass at 22dp, which is the
                // defect this icon was cut to fix (seen in the 11 Dec frames). Three bars with a wide gap between them
                // keep the stepped edge that makes the shape unmistakable.
                val heights = floatArrayOf(8f, 17f, 11f)
                var x = 6f
                for (h in heights) { c.drawLine(x, 20f, x, 20f - h, p); x += 6f }
            }
            "fps" -> {
                c.drawRoundRect(3f, 4f, 21f, 16f, 2f, 2f, p)
                c.drawRoundRect(10f, 12f, 21f, 20f, 2f, 2f, p)
            }
            "prof" -> {
                // A person, not two stacked cards. Two cards was chosen on 9 Dec to stop it reading as Control's three
                // lines, but it then read as the FPS Overlay's two rectangles instead - the same mass, the same rounded
                // corners, the same size. A head and shoulders is the only silhouette in the row that is neither a
                // rectangle nor a bar, so it is the one that cannot be confused with its neighbours at 20 pixels.
                c.drawCircle(12f, 8.4f, 3.5f, p)
                val body = Path()
                body.moveTo(5.2f, 20f)
                body.cubicTo(5.2f, 15.4f, 8.6f, 13.5f, 12f, 13.5f)
                body.cubicTo(15.4f, 13.5f, 18.8f, 15.4f, 18.8f, 20f)
                c.drawPath(body, p)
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
            else -> {
                // A cog that reads as a cog at 22dp. Eight thin spokes around a small hub came out as a flower or a
                // sparkle in the first frames (owner, 9 Dec), so the teeth are short, thick and joined to a heavier
                // ring, which is what makes the shape read as a machine part at this size rather than a petal.
                val teeth = Paint(p).apply { strokeWidth = 2.6f * d; strokeCap = Paint.Cap.ROUND }
                teeth.color = tint
                for (i in 0 until 8) {
                    val a = Math.toRadians(i * 45.0)
                    val x1 = 12f + (6.6 * Math.cos(a)).toFloat(); val y1 = 12f + (6.6 * Math.sin(a)).toFloat()
                    val x2 = 12f + (9.4 * Math.cos(a)).toFloat(); val y2 = 12f + (9.4 * Math.sin(a)).toFloat()
                    c.drawLine(x1, y1, x2, y2, teeth)
                }
                c.drawCircle(12f, 12f, 6.4f, p)
                c.drawCircle(12f, 12f, 2.4f, p)
            }
        }
        c.restore()
    }
}
