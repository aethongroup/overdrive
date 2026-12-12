package group.aethon.overdrive

import android.content.Context
import org.json.JSONObject

/**
 * The person's settings, as one file they can keep.
 *
 * This exists for one moment: the release signed with the new key cannot install over the old one, so taking it means
 * uninstalling first, and an uninstall takes every preference with it. Without this the choice is not a choice - it is
 * "lose ten settings and every permission, or stay on the old build". With it the choice is "save, uninstall, install,
 * restore".
 *
 * What it writes is the app's own preference file and nothing else: no readings, no device identifiers, no paths. What
 * it deliberately leaves out is the update feed address, which is a test hook rather than a setting, and the skip
 * marker for a version, which describes one build rather than the person.
 *
 * Restoring replaces the whole preference set rather than merging it. A merge sounds gentler and is worse: a person who
 * restores the file they saved before the reinstall would keep whatever the fresh install had already written on top,
 * and the result would be a mixture of two states that matches neither.
 */
object Backup {
    const val FILE = "redline-settings.json"
    const val FORMAT = 1

    /** Keys that describe a build or a test, not the person, and are therefore not carried across. */
    private val skip = setOf("updateFeed", "updateSkipped")

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("od", Context.MODE_PRIVATE)

    fun dump(ctx: Context): String {
        val saved = JSONObject()
        for ((k, v) in prefs(ctx).all) {
            if (k in skip) continue
            when (v) {
                is String -> saved.put(k, JSONObject().put("t", "s").put("v", v))
                is Int -> saved.put(k, JSONObject().put("t", "i").put("v", v))
                is Long -> saved.put(k, JSONObject().put("t", "l").put("v", v))
                is Boolean -> saved.put(k, JSONObject().put("t", "b").put("v", v))
                is Float -> saved.put(k, JSONObject().put("t", "f").put("v", v.toDouble()))
                is Set<*> -> saved.put(k, JSONObject().put("t", "set").put("v", org.json.JSONArray(v.map { it.toString() })))
                else -> { }
            }
        }
        return JSONObject()
            .put("app", "redline")
            .put("format", FORMAT)
            .put("version", Updater.installed(ctx))
            .put("saved", saved)
            .toString(2)
    }

    /** How many settings came back. Throws when the file is not one of ours, so the caller can say so instead of
     *  reporting a restore that quietly did nothing. */
    fun restore(ctx: Context, text: String): Int {
        val root = JSONObject(text)
        if (root.optString("app") != "redline") throw IllegalArgumentException("not a REDLINE settings file")
        val saved = root.getJSONObject("saved")
        val e = prefs(ctx).edit().clear()
        var n = 0
        for (k in saved.keys()) {
            val o = saved.getJSONObject(k)
            when (o.optString("t")) {
                "s" -> e.putString(k, o.optString("v"))
                "i" -> e.putInt(k, o.optInt("v"))
                "l" -> e.putLong(k, o.optLong("v"))
                "b" -> e.putBoolean(k, o.optBoolean("v"))
                "f" -> e.putFloat(k, o.optDouble("v").toFloat())
                "set" -> {
                    val a = o.optJSONArray("v") ?: org.json.JSONArray()
                    val s = HashSet<String>()
                    for (i in 0 until a.length()) s.add(a.getString(i))
                    e.putStringSet(k, s)
                }
                else -> continue
            }
            n++
        }
        e.apply()
        return n
    }
}
