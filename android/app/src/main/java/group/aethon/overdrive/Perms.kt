package group.aethon.overdrive

/**
 * Every permission REDLINE asks a person for, in the order the first open asks them, and the manifest entry each one
 * needs. This is the one place the two lists meet.
 *
 * Why it exists: the app used to ask for these only from a page of rows inside the app, which is a list of what it
 * needs rather than a request. The user's rule (8 Dec) is that opening the app raises Android's own prompt for each
 * permission, one after another, and that the action which needs one asks for it again. A permission that is declared
 * in the manifest and never asked for is the bug behind that, so `tools/release/permission-requests.py` reads this
 * file and the manifest together and fails the build when the two disagree in either direction.
 *
 * `prompt` says what Android actually offers, because it is not the same for all of them:
 *   DIALOG  Android shows its own dialog. Nothing of ours appears on screen.
 *   SCREEN  Android has no in-app dialog for this; the only system UI is its own screen for that permission, which
 *           this app opens directly. The screen is the system's, not a card of ours, and it is the same screen
 *           Settings would take a person to - it is just reached in one tap instead of five.
 *   NONE    Granted at install. Nothing to ask.
 */
object Perms {
    enum class Prompt { DIALOG, SCREEN, NONE }

    class Ask(
        val key: String,
        /** The manifest name this row is about, spelled exactly as Android spells it. */
        val permission: String,
        val prompt: Prompt,
        /** Row label when it is on, then when it is off. Already translated: both are strings the tables carry. */
        val on: String,
        val off: String,
        /**
         * Asked on the first open. False for a permission the app asks for at the moment its own feature is switched
         * on: the overlay is asked when someone turns the overlay on, because that is the first moment it means
         * anything, and asking for it on the first open made an honest monitor look like something it is not.
         */
        val atStart: Boolean = true
    )

    /**
     * Order matters. Notifications is the only row the first open asks, because the overlay's only way to be turned
     * off lives in its notification, so that is the one that has to be answered before the rest is any use.
     *
     * The other two are asked at the moment their own feature is switched on, never on the first open:
     *
     *   overlay  from the switch that turns the overlay on (atStart = false). Staying alive is not asked at all: the
     *            overlay runs as a foreground service with FOREGROUND_SERVICE_SPECIAL_USE, and
     *            REQUEST_IGNORE_BATTERY_OPTIMIZATIONS was removed on 8 Dec because overlay plus battery exemption
     *            plus usage stats is the combination Play Protect and OEM installers block at install.
     *   usage    from a tap on the Front app row (atStart = false, 10 Dec). It was in the first-open chain until
     *            then, and it came out for friction rather than for Play Protect: Google's own page for the "can
     *            request access to sensitive data" warning names RECEIVE_SMS, READ_SMS, NOTIFICATION_LISTENER and
     *            ACCESSIBILITY, and this app declares none of the four, so usage stats was never what that warning was
     *            about. The reading stays; only the moment it is asked for changed.
     */
    val ORDER: List<Ask> = listOf(
        Ask("notif", "android.permission.POST_NOTIFICATIONS", Prompt.DIALOG,
            "Notifications allowed", "Allow notifications"),
        Ask("overlay", "android.permission.SYSTEM_ALERT_WINDOW", Prompt.SCREEN,
            "Display over apps allowed", "Allow display over apps", atStart = false),
        Ask("usage", "android.permission.PACKAGE_USAGE_STATS", Prompt.SCREEN,
            "Usage access allowed (shows front app)", "Allow usage access (shows front app)", atStart = false)
    )
}
