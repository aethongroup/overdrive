package group.aethon.overdrive

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.TextView

/** Floating monitor drawn over other apps. Needs the "Display over other apps" permission. */
class OverlayService : Service() {
    private var wm: WindowManager? = null
    private var tv: TextView? = null
    private var lp: WindowManager.LayoutParams? = null
    private val h = Handler(Looper.getMainLooper())
    private lateinit var sampler: Sampler

    private val tick = object : Runnable {
        override fun run() {
            val v = tv ?: return
            val pm = getSystemService(Context.POWER_SERVICE) as android.os.PowerManager
            if (!pm.isInteractive) { h.postDelayed(this, 5000); return }   // screen off: do no work
            val r = sampler.read()
            val sb = StringBuilder("REDLINE\nBAT ${fmt(r.batteryPct, "%")}")
            if (r.batteryTempC != null) sb.append("  ${fmt(r.batteryTempC, "°C", 1)}" + if (r.batteryTempC >= 42f) " ⚠" else "")   // warm battery marker
            if (r.powerW != null) sb.append("  ${fmt(r.powerW, "W", 1)}")
            if (r.cpuPct != null) sb.append("\nCPU ${r.cpuPct}%")
            if (r.fgApp != null) sb.append("\nAPP ${r.fgApp}")
            if (r.headroomPct != null) sb.append("\nTHERM ${r.headroomPct}% " + tr("of limit"))
            if (r.ramTotalMb > 0) sb.append("\nRAM ${r.ramUsedMb * 100 / r.ramTotalMb}%")
            sb.append("\nNET ↓${fmt(r.rxKBs, "", 0)} ↑${fmt(r.txKBs, "", 0)} KB/s")
            v.text = sb.toString()
            h.postDelayed(this, getSharedPreferences("od", MODE_PRIVATE).getLong("interval", 2000L))
        }
    }

    override fun onBind(i: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == "STOP") { stopSelf(); return START_NOT_STICKY }
        val n = notification()
        // Android 14+ (targetSdk 34) requires a declared foreground-service type; it is "specialUse" in the manifest.
        if (Build.VERSION.SDK_INT >= 34) startForeground(7, n, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(7, n)
        if (!android.provider.Settings.canDrawOverlays(this)) { stopSelf(); return START_NOT_STICKY }
        if (intent?.action == "RESTYLE") hide()
        if (tv == null) show()
        getSharedPreferences("od", MODE_PRIVATE).edit().putBoolean("running", true).apply()
        return START_STICKY
    }

    private fun notification(): Notification {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(NotificationChannel("od", tr("REDLINE overlay"), NotificationManager.IMPORTANCE_MIN))
        return Notification.Builder(this, "od").setContentTitle(tr("REDLINE overlay is on")).setContentText(tr("Open the app to turn it off"))
            // Our own mark, not a platform drawable. Android keeps only the alpha of a small icon and paints it in the
            // system's colour, so what the shade shows is the silhouette in drawable/ic_stat_redline.xml; passing
            // android.R.drawable put a stock information bubble there instead of REDLINE's chevrons.
            .setSmallIcon(R.drawable.ic_stat_redline)
            .addAction(Notification.Action.Builder(null, tr("Turn off"), android.app.PendingIntent.getService(this, 0,
                Intent(this, OverlayService::class.java).setAction("STOP"), android.app.PendingIntent.FLAG_IMMUTABLE or android.app.PendingIntent.FLAG_UPDATE_CURRENT)).build()).build()
    }

    private fun show() {
        sampler = Sampler(this)
        val st = styleOf(getSharedPreferences("od", MODE_PRIVATE))
        val t = TextView(this)
        t.setTextColor(st.fg); t.textSize = 12f; t.typeface = Typeface.MONOSPACE; t.setPadding(24, 16, 24, 16)
        // A style whose card is too translucent to carry its own text at the opacity its design asks for gets the card's
        // colour drawn behind the glyphs instead of a more solid card. src/legibility.js works out the alpha and how much
        // of it actually lands next to a stroke; the frame measurement in android/e2e is what confirms it on pixels.
        if (st.halo > 0) {
            t.setLayerType(View.LAYER_TYPE_SOFTWARE, null)
            t.setShadowLayer(6f, 0f, 0f, Color.argb(st.halo, Color.red(st.bg), Color.green(st.bg), Color.blue(st.bg)))
        }
        val bg = GradientDrawable(); bg.setColor(st.bg)   // the style's own opacity: tools/gen-android-styles.js raises it per style until the text reads over any wallpaper, test/android-overlay-contrast.py proves it
         bg.cornerRadius = 24f; bg.setStroke(2, st.accent); t.background = bg
        wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val p = WindowManager.LayoutParams(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS, PixelFormat.TRANSLUCENT)
        p.gravity = Gravity.TOP or Gravity.START
        // The user's rule, 02:31: nothing drawn under the status bar, nothing clipped by the navigation or gesture bar.
        // The panel is dragged anywhere, so after it is placed, during every drag and after a rotation its position is
        // pulled back inside the screen and its offset is never allowed to go negative.
        // getWindowVisibleDisplayFrame was the obvious source and it is the wrong one here: on this window type
        // (TYPE_APPLICATION_OVERLAY with FLAG_LAYOUT_NO_LIMITS) it answers with the invalid rect, -100000 to 100000, so
        // a clamp written against it did nothing at all and the log line carried four meaningless numbers. Measured on
        // the emulator, this window's own origin sits at screen y=128, the bottom edge of the status bar, so the
        // never-negative offset is what keeps the panel out from under it, and the log line now records that origin so
        // the claim can be checked as a number.
        val sp = getSharedPreferences("od", MODE_PRIVATE)
        p.x = sp.getInt("ox", 24); p.y = sp.getInt("oy", 120)
        var sx = 0f; var sy = 0f; var px = 0; var py = 0
        fun clampToSafeArea(): IntArray {
            val dm = resources.displayMetrics
            val loc = IntArray(2)
            t.getLocationOnScreen(loc)
            val frameLeft = loc[0] - p.x          // where this window's own origin sits on screen
            val frameTop = loc[1] - p.y
            val vw = if (t.width > 0) t.width else 200
            val vh = if (t.height > 0) t.height else 100
            val nx = loc[0].coerceIn(0, maxOf(0, dm.widthPixels - vw))
            val ny = loc[1].coerceIn(0, maxOf(0, dm.heightPixels - vh))
            p.x = maxOf(0, p.x + (nx - loc[0]))
            p.y = maxOf(0, p.y + (ny - loc[1]))
            return intArrayOf(nx, ny, frameLeft, frameTop, dm.heightPixels)
        }
        t.setOnTouchListener { _: View, e: MotionEvent ->
            when (e.action) {
                MotionEvent.ACTION_DOWN -> { sx = e.rawX; sy = e.rawY; px = p.x; py = p.y }
                MotionEvent.ACTION_MOVE -> { p.x = px + (e.rawX - sx).toInt(); p.y = py + (e.rawY - sy).toInt(); clampToSafeArea(); wm?.updateViewLayout(t, p) }
                MotionEvent.ACTION_UP -> {
                    val c = clampToSafeArea(); wm?.updateViewLayout(t, p)
                    sp.edit().putInt("ox", p.x).putInt("oy", p.y).apply()
                    Log.i("REDLINE-OVERLAY", "overlay x=${c[0]} y=${c[1]} frameLeft=${c[2]} frameTop=${c[3]} screenH=${c[4]}")
                }
            }
            true
        }
        // The overlay draws the app's own labels, so it reads the same way the app does.
        t.layoutDirection = if (Tr.isRtl()) android.view.View.LAYOUT_DIRECTION_RTL else android.view.View.LAYOUT_DIRECTION_LTR
        wm?.addView(t, p); tv = t; lp = p
        // Measured now, so the remembered position is pulled inside the safe area before it is first drawn.
        t.post { clampToSafeArea(); wm?.updateViewLayout(t, p) }
        h.post(tick)
    }

    private fun hide() {
        h.removeCallbacksAndMessages(null)
        tv?.let { try { wm?.removeView(it) } catch (e: Exception) { } }
        tv = null
    }

    override fun onDestroy() {
        hide()
        getSharedPreferences("od", MODE_PRIVATE).edit().putBoolean("running", false).apply()
        super.onDestroy()
    }
}
