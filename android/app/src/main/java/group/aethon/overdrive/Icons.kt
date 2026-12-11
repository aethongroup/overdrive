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
                // A stopwatch, not three bars. Three bars next to Control's three bars is the same outline in a smaller
                // place, which is the defect the tab row just had fixed; a circle with a stem is unmistakable.
                c.drawCircle(12f, 13.6f, 7.2f, p)
                c.drawLine(12f, 3.2f, 12f, 5.6f, p); c.drawLine(9.4f, 3.2f, 14.6f, 3.2f, p)
                c.drawLine(12f, 13.6f, 12f, 9.6f, p)
            }
            "games" -> {
                // A triangle. The gamepad was a rounded rectangle with a plus and two dots inside it, so at 22dp it was
                // a blob of the same mass as the permissions circle. A triangle has no rounded-rectangle relative.
                val tri = Path()
                tri.moveTo(12f, 4.5f); tri.lineTo(20.5f, 19.5f); tri.lineTo(3.5f, 19.5f); tri.close()
                c.drawPath(tri, p)
            }
            "perms" -> {
                // A shield. A circle with a tick inside it is a blob with a speck at this size, and the settings screen
                // has three of these rows together; a shield's outline is pointed where the others are round or square.
                val sh = Path()
                sh.moveTo(12f, 3.2f); sh.lineTo(19.6f, 6.2f); sh.lineTo(19.6f, 11.6f)
                sh.cubicTo(19.6f, 16.2f, 16.2f, 19.4f, 12f, 20.8f)
                sh.cubicTo(7.8f, 19.4f, 4.4f, 16.2f, 4.4f, 11.6f)
                sh.lineTo(4.4f, 6.2f); sh.close()
                c.drawPath(sh, p)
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
