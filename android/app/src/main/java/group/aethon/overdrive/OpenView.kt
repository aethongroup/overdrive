package group.aethon.overdrive

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup

/**
 * The one screen before the app.
 *
 * Its first drawn frame is the whole of it: #0E0E10, REDLINE's mark centred, and nothing else. The mark then moves
 * once - one of three motions, a different one on every open - and the screen hands over. Tap anywhere to skip. It
 * leaves once the app underneath has painted its first frame, and always by 2.5 s.
 *
 * The system starting window above this paints the same mark (res/drawable/launch_background.xml, the layer-list that
 * is the theme's windowBackground, with splash_icon on it), at the size the platform draws that icon. So this view
 * draws its ink at that same size rather than at a fraction of the screen: see markW below. A fraction of the short
 * side cannot match an icon the platform sizes in dp, and the mismatch was a 40% size step at hand-over.
 */
class OpenView(ctx: Context, private val style: Int) : View(ctx) {
    private val bg = Color.parseColor("#0E0E10")
    private val red = Color.parseColor("#FF3B30")
    private val px = resources.displayMetrics.density
    // The platform draws the starting window's icon at a 288 dp canvas (values-v31/styles.xml sets
    // windowSplashScreenAnimatedIcon=@drawable/splash_icon), and splash_icon's ink is 332 px of that canvas's
    // 1152 px, so the mark's ink is a fixed 83 dp on every phone whatever its width. Drawing the opening screen's ink
    // at 288 dp x that same fraction is what makes the hand-over exact on a 360 dp phone, a 411 dp one and a tablet.
    private val inkOfIcon = 332f / 1152f
    private val markW = 288f * inkOfIcon * px
    // splash_mark is the starting window's mark cropped to its ink (splash_icon is the same mark with the padding the
    // platform's icon canvas needs), read without density scaling so both surfaces draw the same pixels.
    private val mark: Bitmap? = try {
        BitmapFactory.decodeResource(ctx.resources, R.drawable.splash_mark,
                BitmapFactory.Options().apply { inScaled = false })
    } catch (e: Throwable) { null }
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
    private val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val rimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 1.6f * px; color = red }
    private val barPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = red }
    private val sparkPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = red }
    // The clock starts at the first painted frame, not at construction. On a slow phone or a cold emulator the app can
    // take seconds to reach its first frame; starting the clock earlier made the whole screen expire before it was ever
    // drawn, which is exactly what the first frame-by-frame run showed: a black window with no mark on it.
    private var t0 = 0L
    private var started = false
    private val dur = 1.95f
    // The ceiling on the whole screen, whatever the app underneath is doing.
    private val ceiling = 2.5f
    private var done = false
    // Set by the app once its own content has painted a frame. The screen must not leave before that: it can finish
    // its animation over a window that has not painted yet, and what a person sees then is a dark rectangle.
    @Volatile private var contentPainted = false

    init {
        setBackgroundColor(bg)
        isClickable = true
        contentDescription = "REDLINE"
        setOnClickListener { finish() }
    }

    /** Starts the clock and the ceiling once, on the frame that is actually painted. */
    private fun start() {
        if (started) return
        started = true
        t0 = SystemClock.uptimeMillis()
        // A screen must never hold the app hostage: whatever happens above, it is gone by 2.5 s of being on screen.
        Handler(Looper.getMainLooper()).postDelayed({ finish() }, 2500)
    }

    /** Called when the app's own content has painted its first frame. */
    fun onContentPainted() {
        contentPainted = true
        postInvalidateOnAnimation()
    }

    fun finish() {
        if (done) return
        done = true
        (parent as? ViewGroup)?.removeView(this)
    }

    private fun cl(v: Float) = if (v < 0f) 0f else if (v > 1f) 1f else v
    private fun eo(x: Float) = 1f - Math.pow((1f - x).toDouble(), 3.0).toFloat()
    private fun eio(x: Float) = if (x < 0.5f) 4f * x * x * x else 1f - Math.pow((-2f * x + 2f).toDouble(), 3.0).toFloat() / 2f
    private fun sg(t: Float, a: Float, b: Float) = cl((t - a) / (b - a))

    override fun onDraw(c: Canvas) {
        if (done) return
        start()
        val t = (SystemClock.uptimeMillis() - t0) / 1000f
        val w = width.toFloat(); val h = height.toFloat()
        val mw = markW                     // the mark's ink, at the size the starting window's icon draws it
        val mh = mw * 396f / 510f          // the mark's own aspect
        val ih = if (mark != null) mw * mark.height / mark.width else mh
        val cx = w / 2f; val cy = h / 2f
        c.drawColor(bg)

        val grow = eio(sg(t, 0.30f, 1.15f))
        val scale = 1f + 0.34f * grow

        val gA = 0.95f * eo(sg(t, 0.34f, 1.15f))
        if (gA > 0.01f) {
            glowPaint.shader = RadialGradient(cx, cy, mw * 1.5f,
                intArrayOf(Color.argb((0.20f * gA * 255).toInt(), 255, 59, 48),
                           Color.argb((0.05f * gA * 255).toInt(), 255, 59, 48),
                           Color.TRANSPARENT),
                floatArrayOf(0f, 0.45f, 0.7f), Shader.TileMode.CLAMP)
            c.drawCircle(cx, cy, mw * 1.5f, glowPaint)
        }

        paint.colorFilter = null
        when (style) {
            0 -> {   // strike: a red bar drops across the mark once and throws sparks
                val d = eo(sg(t, 0.26f, 0.72f))
                if (d > 0f && d < 1f) {
                    barPaint.alpha = (255 * (1f - 0.35f * d)).toInt()
                    val y = cy - mh * 1.1f + d * mh * 2.2f
                    c.drawRect(cx - mw, y, cx + mw, y + 2f * px, barPaint)
                }
                for (i in 0 until 8) {
                    val q = sg(t, 0.55f + i * 0.05f, 1.25f + i * 0.05f)
                    if (q > 0f && q < 1f) {
                        val ang = (i / 8f) * (2 * Math.PI).toFloat()
                        val r = 20f * px + q * (mw * 0.9f)
                        sparkPaint.alpha = (255 * 0.95f * (1f - q)).toInt()
                        c.drawCircle(cx + Math.cos(ang.toDouble()).toFloat() * r,
                                     cy + Math.sin(ang.toDouble()).toFloat() * r, 2.5f * px, sparkPaint)
                    }
                }
            }
            1 -> {   // sparks: embers rise past the mark and cool
                for (j in 0 until 8) {
                    val p = sg(t, 0.30f + j * 0.06f, 1.35f + j * 0.06f)
                    if (p > 0f && p < 1f) {
                        val dx = ((j % 4) - 1.5f) * mw * 0.30f
                        val dy = mh * 0.55f - p * mh * 1.9f
                        sparkPaint.alpha = (255 * 0.95f * (1f - p)).toInt()
                        c.drawCircle(cx + dx, cy + dy, 2.5f * px, sparkPaint)
                    }
                }
            }
            else -> { // heat: a red rim closes around the mark and it warms
                val hh = eo(sg(t, 0.28f, 1.10f))
                val rA = 0.8f * eo(sg(t, 0.28f, 1.10f)) * (1f - sg(t, 1.30f, 1.80f))
                if (rA > 0.01f) {
                    rimPaint.alpha = (255 * rA).toInt()
                    val rs = 1.55f - 0.55f * hh
                    c.drawOval(RectF(cx - mw * 0.95f * rs, cy - mh * 0.95f * rs,
                                     cx + mw * 0.95f * rs, cy + mh * 0.95f * rs), rimPaint)
                }
                val b = 1f + 0.5f * hh * (1f - sg(t, 1.35f, 1.80f))
                val cm = ColorMatrix(); cm.setScale(b, b, b, 1f)
                paint.colorFilter = ColorMatrixColorFilter(cm)
            }
        }

        if (mark != null) {
            val dst = RectF(cx - mw * scale / 2f, cy - ih * scale / 2f, cx + mw * scale / 2f, cy + ih * scale / 2f)
            paint.alpha = 255
            c.drawBitmap(mark, null, dst, paint)
        }

        alpha = 1f - sg(t, dur - 0.40f, dur)
        // It leaves when the app has painted, not when the animation happens to end. The ceiling ends it regardless,
        // so a window that never paints cannot hold the mark.
        if (t >= ceiling || (t >= dur && contentPainted)) { finish(); return }
        if (t >= dur) postInvalidateOnAnimation()   // animation done, waiting for the app's first frame
        postInvalidateOnAnimation()
    }
}
