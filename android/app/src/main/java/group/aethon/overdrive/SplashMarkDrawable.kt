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
 * The mark is geometry, not a bitmap: a fixed dp size would be exact on one screen and wrong on the others, and a
 * bitmap would be resampled at whatever the window happens to be. The box is the only number that matters.
 *
 * This is the pre-Android-12 starting window. On 12 and above the platform draws the system splash in its own 288 dp
 * box and @drawable/splash_icon is used instead; see res/values-v31/styles.xml.
 */
class SplashMarkDrawable(ctx: Context, attrs: AttributeSet?) : Drawable() {
    private val fill = Paint().apply { color = Color.parseColor("#0E0E10") }
    private val dm = ctx.resources.displayMetrics
    private val mark: Drawable? = try { ctx.getDrawable(R.drawable.splash_mark_vector) } catch (e: Throwable) { null }

    override fun draw(c: Canvas) {
        c.drawRect(bounds, fill)
        val m = mark ?: return
        // A square box of 29.6% of the window's shorter side, exactly as the page and OpenView measure it, and the mark
        // contained in it and never stretched: the same rule on every screen, so the hand-over cannot be seen as a
        // step. Measured from the window, not the display, so a window that is not full screen is still right. The box
        // is the 510 x 396 canvas the mark was drawn on, so the ink lands where the render's ink lands: 0.214 across.
        val box = Math.round(Math.min(bounds.width(), bounds.height()) * 0.296f)
        val scale = Math.min(box / 510f, box / 396f)
        val w = 510f * scale; val h = 396f * scale
        val cx = bounds.exactCenterX(); val cy = bounds.exactCenterY()
        m.setBounds(Math.round(cx - w / 2f), Math.round(cy - h / 2f), Math.round(cx + w / 2f), Math.round(cy + h / 2f))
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
