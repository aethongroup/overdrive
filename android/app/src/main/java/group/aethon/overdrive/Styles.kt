package group.aethon.overdrive

import android.graphics.Color

/** Overlay and app styles: background, text, accent. */
data class OStyle(val name: String, val bg: Int, val fg: Int, val accent: Int)

val STYLES = listOf(
    OStyle("OVERDRIVE", Color.argb(240, 14, 14, 16), Color.parseColor("#FFE9DC"), Color.parseColor("#FF3B30")),
    OStyle("Neon Pink", Color.argb(190, 20, 0, 14), Color.parseColor("#FFD6EE"), Color.parseColor("#FF3DA6")),
    OStyle("Matrix", Color.argb(225, 0, 10, 0), Color.parseColor("#33FF66"), Color.parseColor("#33FF66")),
    OStyle("Amber CRT", Color.argb(225, 14, 8, 0), Color.parseColor("#FFCF7A"), Color.parseColor("#FFB000")),
    OStyle("Esports Red", Color.argb(235, 10, 10, 12), Color.WHITE, Color.parseColor("#FF2D2D")),
    OStyle("Royal", Color.argb(220, 14, 8, 34), Color.parseColor("#ECE6FF"), Color.parseColor("#A78BFA")),
    OStyle("Paper", Color.argb(240, 250, 248, 242), Color.parseColor("#1D2330"), Color.parseColor("#D9480F")),
    OStyle("Stealth", Color.argb(100, 0, 0, 0), Color.parseColor("#D0D0D0"), Color.WHITE)
)
