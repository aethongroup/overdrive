package group.aethon.overdrive

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable
import android.util.AttributeSet

/**
 * The window a person sees while REDLINE starts: #0E0E10 with the mark, at the size and in the place the app paints
 * it in its own first frame.
 *
 * The handed-over drawable was a fixed 77 x 62 dp. That is exact on a 360 dp wide screen and wrong on every other
 * one: on a 411 dp phone the app's mark is 14% larger than the starting window's, which reads as a step at the
 * hand-over. Here the mark is computed from the screen's short side with the same 29.6% rule the page and OpenView
 * use, so the starting window and the app's first frame are the same picture on any screen shape.
 *
 * The mark itself is geometry, not a bitmap. At 288 dp on a 4x screen the starting-window icon slot wants about 460 px
 * of ink and the shipped render tops out at 370, so a bitmap there would have been an upscale.
 */
class SplashMarkDrawable(ctx: Context, attrs: AttributeSet?) : Drawable() {
    private val fill = Paint().apply { color = Color.parseColor("#0E0E10") }
    private val dm = ctx.resources.displayMetrics
    private val mark: Drawable? = try { ctx.getDrawable(R.drawable.splash_mark_vector) } catch (e: Throwable) { null }
    private val shortSide = Math.min(dm.widthPixels, dm.heightPixels).toFloat()

    override fun draw(c: Canvas) {
        c.drawRect(bounds, fill)
        val m = mark ?: return
        // The mark's box is 29.6% of the short side, exactly as OpenView measures it, so the starting window and the
        // app's first frame are the same picture. The box is the 510 x 396 canvas the mark was drawn on, so the ink
        // lands where the render's ink lands: 0.214 of the short side across.
        val boxW = shortSide * 0.296f
        val boxH = boxW * 396f / 510f
        val cx = bounds.exactCenterX(); val cy = bounds.exactCenterY()
        m.setBounds(Math.round(cx - boxW / 2f), Math.round(cy - boxH / 2f),
                Math.round(cx + boxW / 2f), Math.round(cy + boxH / 2f))
        m.draw(c)
    }

    override fun setAlpha(alpha: Int) { mark?.alpha = alpha }
    override fun setColorFilter(cf: ColorFilter?) { mark?.colorFilter = cf }
    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.OPAQUE
    // The platform lays a starting-window icon out in a 288 dp box; report that so nothing is resampled around it.
    override fun getIntrinsicWidth(): Int = (288 * dm.density).toInt()
    override fun getIntrinsicHeight(): Int = (288 * dm.density).toInt()
}
