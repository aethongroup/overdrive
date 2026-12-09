# Changelog

## Unreleased (on top of 0.7.0; Android version synced to 0.7.0)

### Fixed
- **Profiles with non-Latin names (Arabic, Cyrillic, CJK...)** all got the id `-` and overwrote each other. Ids now keep letters of every script; a name made only of symbols gets a unique id. A profile saved without a name is rejected instead of being stored as "undefined". Profile and game names are HTML-escaped in the UI.
- **Overlay "Size" setting** only enlarged the window; the content stayed the same size. The content now scales with it, and the overlay body no longer clips the scaled content.
- **Benchmark:** a failure left the button disabled forever and the temp file on disk. Both fixed; a second run during a run is refused.
- **PresentMon stopping** (for example no administrator rights) left the app claiming per-game FPS worked. The exit is now detected and the reason shown. The header row is found even when PresentMon prints banner lines first.
- **Disk speed on Windows** could show a fake `0.0 MB/s`. It now shows real values (WMI) or `n/a`.
- **GPU power limit:** profiles such as Quiet (70%) and Laptop battery (60%) failed on cards whose minimum is higher; the value is now clamped to the card's range. Reset no longer sends `null`. Clock lock validates its input.
- CSV logs quote values properly (an app name with a comma no longer shifts the columns).
- A failing optional sensor (temperature, battery, network) no longer breaks the whole sample.
- Android: the foreground app disappeared 60 s after the last app switch; the name is now kept until a newer event and looked up once. The "None seen in the last minute" text became "None seen recently" (Arabic updated; other languages show it in English). The notification-access check matches the exact package instead of a substring.

### Added
- Temperature alerts (CPU / GPU limits, one notification per crossing, 5 degree hysteresis, test button), a hot banner and red temperatures in the Monitor tab.
- Disk activity chart (only when the OS reports disk data).
- Session log streams to disk every second.
- Single-instance lock (two copies fought over the PresentMon session).
- Android: overlay remembers its position, battery warm marker.
- Desktop: the new alert strings are translated for Arabic and 14 more languages (es, fr, de, pt, it, ru, tr, zh-CN, ja, ko, hi, ur, fa, id); other languages show them in English.
- Offline test suites (`test/engine-offline.test.js`, `test/main-smoke.test.js`, `test/ui-smoke.py`) and a `web` CI job.

### Performance
- Slow OS queries (`graphics`, `cpuTemperature`: PowerShell/WMI on Windows) are cached adaptively: fast calls stay fresh every second, slow calls are reused for about twice their duration.
- Settings are cached instead of read from disk every second.

### Security
- Windows are sandboxed, cannot open new windows or navigate away, and browser permission requests are denied.
- Only the main window may call the backend (IPC sender check). Settings and auto-profile maps are validated (no prototype keys, unknown profile ids ignored).
- Website: Content-Security-Policy, GitHub data inserted as text, rate-limit fallback.
- Android: `allowBackup` off.
- CI: least-privilege token, `npm ci`, authenticated and verified PresentMon download (hash printed in the log), SHA256SUMS published with releases, no debug-signed release APK.

### Android build
- `targetSdk` 33 -> 34 with the required foreground-service type (`specialUse`). **Not compiled or run on a device here: test on Android 14 before releasing.**
- Permissions reviewed one by one: all 28 declared permissions are used, either by the overlay / usage-access features or by a row on the Permissions page (special-access ones such as all-files, install-packages, write-settings are checked through their own APIs, not by name). Nothing was removed, because removing any of them would break a row of that page. The app is distributed as an APK from GitHub, where this is fine. **If you ever publish on Google Play**, the sensitive ones (SMS, contacts, call/phone state, all-files, install-packages) will need a policy declaration or a separate "play" build without them.

### CI cleanup
- One-off workflows moved to `.github/workflows-archive/` (see its README). `macos-13` is retired.
- Artifact names OVERDRIVE -> REDLINE (the website matches by file extension, so downloads keep working).
- `styled-overdrive-061.yml`: the Google Drive kit is now verified when the repository variable `KIT_SHA256` is set (the hash is printed in every run so you can pin it; without the variable you get a warning). Downloads use `curl -f`, so an HTML error page can no longer be mistaken for an archive.
- `android-e2e.yml` has an `api` input (default 33, unchanged). Run it with 34 to exercise the Android 14 foreground-service change on an emulator.
- `test/mock-preload.js` (used by the Electron scroll check) gained `onAlert` and `alertTest`, and `app.js` guards them, so `desktop-scroll.yml` keeps working with the new alerts card.

### Small fixes outside the app
- `gal.js` (style gallery tool): no longer writes to the hard-coded `/downloads/gal` and `/tmp`; output goes to `GAL_OUT` (default `./gallery-out`) and the OS temp folder, so it runs on Windows too. Header renamed to REDLINE.
- `web/*.py` translation scripts: files are opened as UTF-8 (on Windows the default encoding corrupted Arabic and other scripts).
