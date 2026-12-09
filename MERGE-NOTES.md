# Incoming export, 2026-12-09

What this branch is: the exact trees the user sent on 2026-12-09 (WhatsApp batch), kept here so the source exists in a repository with a remote instead of only in an agent sandbox.

- Product: redline
- Live at the time of the batch: 0.8.41 (aethongroup/overdrive main, released 2026-12-08)
- Disposition: Nothing merged into main. Everything in these trees is already in live, which is 33 releases ahead. Two items were deliberately not taken: NotifAccess.kt, because 0.8.41 removed the empty NotificationListenerService on purpose (see the comment in android/app/src/main/AndroidManifest.xml: it read nothing and made REDLINE appear in notification access); and the launch-screen set (LaunchActivity.kt, src/ui/launch.html, launch.js, launch-preload.js, the launch mp4s), because 0.8.41 replaced it with the mark-on-first-frame opening screen documented in docs/opening-screen.md, which records why a second window cannot work.

Nothing on this branch is deployed. `main` is untouched.

Also kept, for completeness: the two earlier 0.8.8 variants (duplicates-0.8.8-1207-earlier from 12-07 10:53, duplicates-0.8.8-1206-earlier from 12-06 20:23), the 0.7.0 re-export from 12-07 (duplicates-0.7.0-1207) and the older changelog (duplicates-changelog-old.md). They are older members of the same lineages, kept so nothing sent is dropped.
