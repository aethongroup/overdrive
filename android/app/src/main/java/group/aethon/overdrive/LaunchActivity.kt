package group.aethon.overdrive

import android.app.Activity
import android.content.Intent
import android.graphics.SurfaceTexture
import android.media.MediaPlayer
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.Surface
import android.view.TextureView
import android.widget.FrameLayout
import android.widget.TextView

/**
 * Launch film, first open on this device only. The flag lives in the app's preferences (not in the version), so an
 * update never shows it again. Closes on a tap, at the end of the clip, or at a hard ceiling.
 *
 * TextureView, not VideoView: a VideoView draws on its own surface layer, which sat over the wordmark and hid it.
 * A TextureView draws in the normal view hierarchy, so the mark and the wordmark composite together.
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

        val tv = TextureView(this)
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
        val wlp = android.widget.LinearLayout.LayoutParams(-1, -2)
        wlp.topMargin = (28 * dm.density).toInt()
        root.addView(wm, wlp)

        setContentView(root)
        wm.post {
            android.util.Log.i("REDLINE", "wordmark ${wm.left},${wm.top} ${wm.width}x${wm.height} shown=${wm.isShown} alpha=${wm.alpha}")
        }

        tv.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
            override fun onSurfaceTextureAvailable(st: SurfaceTexture, w: Int, h: Int) = start(tv, resId, reduce)
            override fun onSurfaceTextureSizeChanged(st: SurfaceTexture, w: Int, h: Int) {}
            override fun onSurfaceTextureDestroyed(st: SurfaceTexture) = true
            override fun onSurfaceTextureUpdated(st: SurfaceTexture) {}
        }
        root.setOnClickListener { go() }
        handler.postDelayed(closeRun, 6000) // hard ceiling
    }

    private fun start(tv: TextureView, resId: Int, reduce: Boolean) {
        try {
            val mp = MediaPlayer()
            player = mp
            mp.setDataSource(this, Uri.parse("android.resource://$packageName/$resId"))
            mp.setSurface(Surface(tv.surfaceTexture))
            mp.isLooping = false
            mp.setOnPreparedListener { p ->
                p.setVideoScalingMode(MediaPlayer.VIDEO_SCALING_MODE_SCALE_TO_FIT)
                // reduced motion: the drawn mark as a still frame, then straight in
                if (reduce) { p.seekTo(2200); handler.postDelayed(closeRun, 2200) } else p.start()
            }
            // a paused player does not necessarily draw the frame it seeked to; one start/pause forces the surface to
            // show it, which is what the reduced-motion still needs
            mp.setOnSeekCompleteListener { p -> if (reduce) { try { p.start(); p.pause() } catch (e: Exception) { /* gone */ } } }
            mp.setOnCompletionListener { go() }
            mp.setOnErrorListener { _, _, _ -> go(); true }
            mp.prepareAsync()
        } catch (e: Exception) { go() } // never hold anyone up because of the film
    }

    override fun onPause() { super.onPause(); if (!done) go() }
    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        try { player?.release() } catch (e: Exception) { /* already gone */ }
        player = null
        super.onDestroy()
    }
}
