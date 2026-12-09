# Incoming export, 2026-12-09

What this branch is: the exact trees the user sent on 2026-12-09 (WhatsApp batch), kept here so the source exists in a repository with a remote instead of only in an agent sandbox.

- Product: redline
- Live at the time of the batch: 0.8.41 (aethongroup/overdrive main, released 2026-12-08)
- Disposition: Nothing merged into main. Everything in these trees is already in live, which is 33 releases ahead. Two items were deliberately not taken: NotifAccess.kt, because 0.8.41 removed the empty NotificationListenerService on purpose (see the comment in android/app/src/main/AndroidManifest.xml: it read nothing and made REDLINE appear in notification access); and the launch-screen set (LaunchActivity.kt, src/ui/launch.html, launch.js, launch-preload.js, the launch mp4s), because 0.8.41 replaced it with the mark-on-first-frame opening screen documented in docs/opening-screen.md, which records why a second window cannot work.

Nothing on this branch is deployed. `main` is untouched.
