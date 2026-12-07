package group.aethon.overdrive

/**
 * The tab order, in one place, because the desktop app and the phone must not drift apart.
 *
 * `src/ui/index.html` is the desktop's source of truth and lists the same destinations in the same order; the gate in
 * `test/tab-order.py` fails when the two disagree, so adding a tab on one side without the other is a build error
 * rather than something a person discovers by looking at two apps that no longer match.
 */
object Tabs {
    /** Destination id, and the English label the i18n tables carry. */
    val ORDER: List<Pair<String, String>> = listOf(
        "mon" to "Monitor",
        "ctl" to "Control",
        "fps" to "FPS Overlay",
        "bench" to "Benchmark",
        "prof" to "Profiles",
        "games" to "Games",
        "perms" to "Permissions"
    )

    fun ids(): List<String> = ORDER.map { it.first }

    fun label(id: String): String = ORDER.firstOrNull { it.first == id }?.second ?: id
}
