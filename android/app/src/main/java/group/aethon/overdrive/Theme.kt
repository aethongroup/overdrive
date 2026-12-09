package group.aethon.overdrive

import android.content.Context
import android.content.res.Configuration
import android.graphics.Color

/**
 * The app's colours, one palette per theme.
 *
 * Before this the six colours were hard-coded constants inside the activity, which is why the app only ever had a dark
 * theme: a light one was not a setting, it was a rewrite of every screen. Both palettes live here now, and the theme is
 * the user's choice (System, Light, Dark) rather than something the app decides for them.
 */
object Th {
    var light = false
        private set

    var bg = Color.parseColor("#0B0B0D"); private set
    var card = Color.parseColor("#16161A"); private set
    var card2 = Color.parseColor("#1E1E24"); private set
    var line = Color.parseColor("#2C2C32"); private set
    var tx = Color.parseColor("#F4EFE9"); private set
    var mute = Color.parseColor("#A49C96"); private set
    var red = Color.parseColor("#FF3B30"); private set
    var orange = Color.parseColor("#FF8A1F"); private set
    var onAccent = Color.parseColor("#140604"); private set
    var ok = Color.parseColor("#34C759"); private set
    /** The unfilled part of a meter. A colour chosen against a dark card is not a colour, it is half a decision: on the
     *  light theme the old hard-coded #2A2A30 track turned every bar into a row of black blocks. Same relationship to
     *  the card in both palettes, from one token. */
    var track = Color.parseColor("#2A2A30"); private set
    /** Text on an "ok" button: pale green on a dark card, deep green on a white one. */
    var okText = Color.parseColor("#C8F5D4"); private set

    /** The gauge's orange-to-red fill. It is the accent scale, not a surface, which is why it is a function here rather
     *  than a literal in the view: the view may not hold colours, and a check enforces that. */
    fun gaugeColor(t: Float): Int = Color.rgb(255, (138 - 79 * t).toInt(), (31 + 17 * t).toInt())

    /** "system" follows the phone, "light" and "dark" are the person's own answer. */
    fun mode(ctx: Context): String = ctx.getSharedPreferences("od", Context.MODE_PRIVATE).getString("theme", "system") ?: "system"

    fun resolve(ctx: Context) {
        light = when (mode(ctx)) {
            "light" -> true
            "dark" -> false
            else -> (ctx.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        }
        if (light) {
            bg = Color.parseColor("#F2F3F6"); card = Color.parseColor("#FFFFFF"); card2 = Color.parseColor("#F7F8FA")
            line = Color.parseColor("#D7DAE0"); tx = Color.parseColor("#15161A"); mute = Color.parseColor("#5B5F67")
            red = Color.parseColor("#DC2118"); orange = Color.parseColor("#C4620A"); onAccent = Color.parseColor("#FFFFFF")
            ok = Color.parseColor("#1E9E45")
            track = Color.parseColor("#E2E4E9"); okText = Color.parseColor("#146B2E")
        } else {
            bg = Color.parseColor("#0B0B0D"); card = Color.parseColor("#16161A"); card2 = Color.parseColor("#1E1E24")
            line = Color.parseColor("#2C2C32"); tx = Color.parseColor("#F4EFE9"); mute = Color.parseColor("#A49C96")
            red = Color.parseColor("#FF3B30"); orange = Color.parseColor("#FF8A1F"); onAccent = Color.parseColor("#140604")
            ok = Color.parseColor("#34C759")
            track = Color.parseColor("#2A2A30"); okText = Color.parseColor("#C8F5D4")
        }
    }
}
