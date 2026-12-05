package group.aethon.overdrive

import android.app.Activity
import android.content.Intent
import android.media.MediaPlayer
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.widget.FrameLayout
import android.widget.TextView

/**
 * Launch film, first open on this device only. The flag lives in the app's preferences (not in the version), so an
 * update never shows it again. Closes on a tap, at the end of the clip, or at a hard ceiling.
 *
 * The film keeps its square and the wordmark sits under it in normal layout flow, never on top of the video: a
 * VideoView draws on its own surface layer, which covered the wordmark when the video filled the screen.
 */
class LaunchActivity : Activity() {
    private val handler = Handler(Looper.getMainLooper())
    private var done = false
    private var player: MediaPlayer? = null
    private val closeRun = Runnable { go() }

    private fun seen() = getSharedPreferences("od", MODE_PRIVATE).getBoolean("launch_seen", false)

    private fun go() {
        if (done) return
        done = true
        handler.removeCallbacksAndMessages(null)
        try { player?.release() } catch (e: Exception) { /* already gone */ }
        player = null
        getSharedPreferences("od", MODE_PRIVATE).edit().putBoolean("launch_seen", true).apply()
        startActivity(Intent(this, MainActivity::class.java))
        finish()
    }

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        if (seen()) { go(); return }
        // phone width gets the 360 film, anything wider the 512 one
        val wide = resources.configuration.smallestScreenWidthDp >= 512
        val resId = resources.getIdentifier(if (wide) "launch_512" else "launch_360", "raw", packageName)
        if (resId == 0) { go(); return } // no film bundled: open straight away instead of holding anyone up

        val reduce = try {
            Settings.Global.getFloat(contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
        } catch (e: Exception) { false }

        val dm = resources.displayMetrics
        // the film keeps its square, the wordmark sits under it in normal layout flow: nothing overlaps, nothing can cover it
        val side = minOf(dm.widthPixels, (dm.heightPixels * 0.72f).toInt())
        val root = android.widget.LinearLayout(this)
        root.orientation = android.widget.LinearLayout.VERTICAL
        root.gravity = Gravity.CENTER
        root.setBackgroundColor(0xFF000000.toInt())

        val tv = android.widget.VideoView(this)
        tv.setBackgroundColor(0xFF000000.toInt())
        root.addView(tv, android.widget.LinearLayout.LayoutParams(side, side))

        // Solid colour, no shader: gradient text drew nothing on the emulator, and a wordmark nobody can see is worse
        // than a plain one. Same red as the lower chevron.
        val wm = TextView(this).apply {
            text = "REDLINE"
            setTextColor(0xFFFF3B30.toInt())
            textSize = 18f
            letterSpacing = 0.42f
            gravity = Gravity.CENTER
        }
        // Its own window, on top of the activity window: a video surface lives in its own layer and would otherwise
        // cover anything drawn in the same window. Nothing in the film file is touched.
        val pop = android.widget.PopupWindow(wm, android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.WRAP_CONTENT)
        pop.isFocusable = false
        pop.isTouchable = false
        pop.setBackgroundDrawable(null)

        setContentView(root)
        wm.post {
            try { pop.showAtLocation(root, Gravity.BOTTOM, 0, (dm.heightPixels * 0.07f).toInt()) } catch (e: Exception) { /* window gone */ }
            android.util.Log.i("REDLINE", "launch layout: root=${root.width}x${root.height} video=${tv.width}x${tv.height}@${tv.left},${tv.top} wordmark=${wm.width}x${wm.height}@${wm.left},${wm.top} shown=${wm.isShown} screen=${dm.widthPixels}x${dm.heightPixels}")
        }

        tv.setVideoURI(Uri.parse("android.resource://$packageName/$resId"))
        tv.setOnPreparedListener { p ->
            p.setVideoScalingMode(MediaPlayer.VIDEO_SCALING_MODE_SCALE_TO_FIT)
            p.isLooping = false
            if (reduce) { p.seekTo(2200); handler.postDelayed(closeRun, 2200) } else p.start()
        }
        tv.setOnCompletionListener { go() }
        tv.setOnErrorListener { _, _, _ -> go(); true }
        root.setOnClickListener { go() }
        handler.postDelayed(closeRun, 6000) // hard ceiling
    }

    override fun onPause() { super.onPause(); if (!done) go() }
    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        try { player?.release() } catch (e: Exception) { /* already gone */ }
        player = null
        super.onDestroy()
    }
}
