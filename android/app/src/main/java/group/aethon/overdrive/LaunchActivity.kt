package group.aethon.overdrive

import android.app.Activity
import android.content.Intent
import android.graphics.LinearGradient
import android.graphics.Shader
import android.media.MediaPlayer
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.VideoView

/**
 * Launch film, first open on this device only. The flag lives in the app's preferences (not in the version),
 * so an update never shows it again. Closes on a tap, at the end of the clip, or at a hard ceiling.
 */
class LaunchActivity : Activity() {
    private val handler = Handler(Looper.getMainLooper())
    private var done = false
    private val closeRun = Runnable { go() }

    private fun go() {
        if (done) return
        done = true
        handler.removeCallbacksAndMessages(null)
        getSharedPreferences("od", MODE_PRIVATE).edit().putBoolean("launch_seen", true).apply()
        startActivity(Intent(this, MainActivity::class.java))
        finish()
    }

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        if (getSharedPreferences("od", MODE_PRIVATE).getBoolean("launch_seen", false)) { go(); return }
        // phone width gets the 360 film, anything wider the 512 one
        val wide = resources.configuration.smallestScreenWidthDp >= 512
        val resId = resources.getIdentifier(if (wide) "launch_512" else "launch_360", "raw", packageName)
        if (resId == 0) { go(); return } // no film bundled: open straight away instead of holding anyone up

        val root = FrameLayout(this)
        root.setBackgroundColor(0xFF000000.toInt())
        val vv = VideoView(this)
        vv.setBackgroundColor(0xFF000000.toInt()) // black, like the film's own background once decoded: no visible box edge
        root.addView(vv, FrameLayout.LayoutParams(-1, -1, Gravity.CENTER))
        val wm = TextView(this).apply {
            text = "REDLINE"
            setTextColor(0xFFFF3B30.toInt())
            textSize = 18f
            letterSpacing = 0.42f
            gravity = Gravity.CENTER
            // gradient text needs the software layer on some devices, otherwise it can draw nothing at all
            setLayerType(android.view.View.LAYER_TYPE_SOFTWARE, null)
        }
        wm.post { wm.paint.shader = LinearGradient(0f, 0f, wm.width.toFloat().coerceAtLeast(1f), 0f, 0xFFFF8A1F.toInt(), 0xFFFF3B30.toInt(), Shader.TileMode.CLAMP) }
        val dp = resources.displayMetrics.density
        root.addView(wm, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL).apply { bottomMargin = (dp * 48).toInt() })
        wm.bringToFront() // above the video surface, whatever the device does with SurfaceView layers
        setContentView(root)
        // keep the video box square, matching the square film, whatever the screen shape
        root.post {
            val side = minOf(root.width, root.height)
            vv.layoutParams = FrameLayout.LayoutParams(side, side, Gravity.CENTER)
        }

        vv.setVideoURI(android.net.Uri.parse("android.resource://$packageName/$resId"))
        vv.setOnPreparedListener { mp -> mp.setVideoScalingMode(MediaPlayer.VIDEO_SCALING_MODE_SCALE_TO_FIT); mp.isLooping = false }
        vv.setOnCompletionListener { go() }
        vv.setOnErrorListener { _, _, _ -> go(); true }
        root.setOnClickListener { go() }
        handler.postDelayed(closeRun, 6000) // hard ceiling

        val reduce = try {
            Settings.Global.getFloat(contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
        } catch (e: Exception) { false }
        // reduced motion: the drawn mark as a still frame, then straight in
        if (reduce) { vv.seekTo(2200); handler.postDelayed(closeRun, 1800) } else vv.start()
    }

    override fun onPause() { super.onPause(); if (!done) go() }
    override fun onDestroy() { handler.removeCallbacksAndMessages(null); super.onDestroy() }
}
