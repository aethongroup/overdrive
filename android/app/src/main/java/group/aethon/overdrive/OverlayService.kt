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
            .setSmallIcon(android.R.drawable.ic_menu_info_details)
            .addAction(Notification.Action.Builder(null, tr("Turn off"), android.app.PendingIntent.getService(this, 0,
                Intent(this, OverlayService::class.java).setAction("STOP"), android.app.PendingIntent.FLAG_IMMUTABLE or android.app.PendingIntent.FLAG_UPDATE_CURRENT)).build()).build()
    }

    private fun show() {
        sampler = Sampler(this)
        val st = STYLES[getSharedPreferences("od", MODE_PRIVATE).getInt("style", 0).coerceIn(0, STYLES.size - 1)]
        val t = TextView(this)
        t.setTextColor(st.fg); t.textSize = 12f; t.typeface = Typeface.MONOSPACE; t.setPadding(24, 16, 24, 16)
        val bg = GradientDrawable(); bg.setColor(Color.argb(maxOf(Color.alpha(st.bg), 235), Color.red(st.bg), Color.green(st.bg), Color.blue(st.bg)));   // keep text readable over busy wallpapers
         bg.cornerRadius = 24f; bg.setStroke(2, st.accent); t.background = bg
        wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val p = WindowManager.LayoutParams(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS, PixelFormat.TRANSLUCENT)
        p.gravity = Gravity.TOP or Gravity.START
        // The user's rule, 02:31: nothing drawn under the status bar, nothing clipped by the navigation or gesture bar.
        // This panel is dragged anywhere and FLAG_LAYOUT_NO_LIMITS lets a window sit over the bars, so its position is
        // clamped to the area the bars leave free: when it is placed, while it is dragged, and after a rotation.
        val sp = getSharedPreferences("od", MODE_PRIVATE)
        p.x = sp.getInt("ox", 24); p.y = sp.getInt("oy", 120)
        var sx = 0f; var sy = 0f; var px = 0; var py = 0
        fun bars(): IntArray {
            if (Build.VERSION.SDK_INT >= 30) {
                val i = wm!!.currentWindowMetrics.windowInsets.getInsetsIgnoringVisibility(
                        android.view.WindowInsets.Type.systemBars() or android.view.WindowInsets.Type.displayCutout())
                return intArrayOf(i.left, i.top, i.right, i.bottom)
            }
            val st = resources.getIdentifier("status_bar_height", "dimen", "android")
            val nb = resources.getIdentifier("navigation_bar_height", "dimen", "android")
            return intArrayOf(0, if (st > 0) resources.getDimensionPixelSize(st) else 0, 0,
                    if (nb > 0) resources.getDimensionPixelSize(nb) else 0)
        }
        fun screen(): IntArray {
            if (Build.VERSION.SDK_INT >= 30) { val b = wm!!.currentWindowMetrics.bounds; return intArrayOf(b.width(), b.height()) }
            val dm = resources.displayMetrics; return intArrayOf(dm.widthPixels, dm.heightPixels)
        }
        // Clamps the panel inside the safe area and returns the insets it clamped against.
        fun clampToSafeArea(): IntArray {
            val b = bars(); val s = screen()
            val vw = if (t.width > 0) t.width else 200; val vh = if (t.height > 0) t.height else 100
            p.x = p.x.coerceIn(b[0], maxOf(b[0], s[0] - b[2] - vw))
            p.y = p.y.coerceIn(b[1], maxOf(b[1], s[1] - b[3] - vh))
            return b
        }
        t.setOnTouchListener { _: View, e: MotionEvent ->
            when (e.action) {
                MotionEvent.ACTION_DOWN -> { sx = e.rawX; sy = e.rawY; px = p.x; py = p.y }
                MotionEvent.ACTION_MOVE -> { p.x = px + (e.rawX - sx).toInt(); p.y = py + (e.rawY - sy).toInt(); clampToSafeArea(); wm?.updateViewLayout(t, p) }
                MotionEvent.ACTION_UP -> {
                    val b = clampToSafeArea(); wm?.updateViewLayout(t, p)
                    sp.edit().putInt("ox", p.x).putInt("oy", p.y).apply()
                    Log.i("REDLINE-OVERLAY", "overlay x=${p.x} y=${p.y} left=${b[0]} top=${b[1]} right=${b[2]} bottom=${b[3]}")
                }
            }
            true
        }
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
