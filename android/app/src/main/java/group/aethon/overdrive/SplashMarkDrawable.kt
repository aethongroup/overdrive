package group.aethon.overdrive

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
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
 */
class SplashMarkDrawable(ctx: Context, attrs: AttributeSet?) : Drawable() {
    private val fill = Paint().apply { color = Color.parseColor("#0E0E10") }
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
    private val dm = ctx.resources.displayMetrics
    private val mark: Bitmap? = try {
        BitmapFactory.decodeResource(ctx.resources, R.drawable.splash_mark,
                BitmapFactory.Options().apply { inScaled = false })
    } catch (e: Throwable) { null }
    private val shortSide = Math.min(dm.widthPixels, dm.heightPixels).toFloat()

    override fun draw(c: Canvas) {
        c.drawRect(bounds, fill)
        val m = mark ?: return
        // The mark's box is 29.6% of the short side, exactly as OpenView measures it, and the same bitmap is used in
        // both places, so the starting window and the app's first frame are the same picture.
        val boxW = shortSide * 0.296f
        val boxH = boxW * m.height / m.width
        val cx = bounds.exactCenterX(); val cy = bounds.exactCenterY()
        c.drawBitmap(m, null, RectF(cx - boxW / 2f, cy - boxH / 2f, cx + boxW / 2f, cy + boxH / 2f), paint)
    }

    override fun setAlpha(alpha: Int) { paint.alpha = alpha }
    override fun setColorFilter(cf: ColorFilter?) { paint.colorFilter = cf }
    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.OPAQUE
    // The platform lays a starting-window icon out in a 288 dp box; report that so nothing is resampled around it.
    override fun getIntrinsicWidth(): Int = (288 * dm.density).toInt()
    override fun getIntrinsicHeight(): Int = (288 * dm.density).toInt()
}
