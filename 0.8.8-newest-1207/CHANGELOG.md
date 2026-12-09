# Changelog

## 0.8.8 - bug-fix and security release: hybrid laptops, per-game FPS without admin, quit cleanup, helper crashes, per-machine install, Android permissions; plus six additions

Everything below is covered by the offline, main-process and UI tests unless it says otherwise. Items marked
**(not run on Windows/Android here)** were fixed by reading and reasoning, in code that only runs there, and need a
check on a real machine or in the Windows/Android CI before a release is cut.

### Fixed
- **Hybrid laptops showed "n/a" for the GPU.** The monitor, the overlay and the session log all read the first graphics
  controller, which on Intel + NVIDIA laptops is usually the Intel one with no readings. The controller that actually
  reports data (and the discrete one) is now listed first.
- **Per-game FPS broke for anyone who was not an administrator in 0.8.7.** PresentMon needs administrator rights or
  membership of "Performance Log Users", and 0.8.7 stopped running as admin. The installer now adds the installing user
  to that group (by its well-known SID, so it works on translated Windows) and the error message says what is needed.
  The membership takes effect at the next sign-in and is not removed on uninstall. **(not run on Windows here)**
- **Quitting from the tray left PresentMon running.** `app.quit()` never emits `window-all-closed`, which is where the
  cleanup lived. The same cleanup now also runs on `will-quit`.
- **A hung OS query froze the monitor for good.** One sample that never returned stopped the loop. Samples now have an
  8 second limit, and each distinct failure is written once to `startup.log`.
- **The helper refused any PC with two NVIDIA cards** ("unreadable limits": the second card's numbers were glued onto the
  first). It now reads the first card and targets it explicitly (`-i 0`). **(not run on Windows here)**
- **The helper client reported "did not start" for a helper one second from ready.** After starting the task it tried
  to connect once, instantly, before the pipe existed. It now retries until its deadline. **(not run on Windows here)**
- **Linux and macOS were told to "reinstall REDLINE" for a helper that only exists on Windows.** They now get a clear
  "Windows only" message.
- **Resetting the GPU stopped after the first failure**, so a card that kept its clocks also kept its power limit. Both
  halves are tried and the first failure is reported.
- **Native addon (`callerid`)** **(not run on Windows here)**: an invalid handle settled a promise whose resolver had not
  been stored yet (a crash instead of a rejection); the pipe's ACL and security descriptor were never freed (one leak per
  connection); the diagnostic handed every refused pipe to the C runtime and leaked a descriptor each time; three calls cast
  their argument without checking it.
- **AppImage "Start at login" pointed at a temporary mount** that disappears at the next boot. It now uses the AppImage's
  own path.
- **The Linux sandbox was switched off for everyone.** It is now off only where the setuid helper is missing (AppImage,
  a broken install); a correctly installed .deb keeps its sandbox.
- **The Permissions tab froze the window for up to four seconds** (a blocking `net session`) and always said "Denied" for
  administrator rights, because the app is no longer elevated. That row now reports whether the REDLINE helper is installed.
- **The page could write any key into settings.json.** Only the overlay keys and alert limits are accepted now, and a
  hand-edited settings file with a broken dragged position or display id falls back to a corner instead of passing NaN
  to the window code. Settings are written atomically (temp file + rename).
- **A hotkey another program already owned failed in silence** (`globalShortcut.register` returns false, it does not throw),
  while the page said it worked. The FPS Overlay tab now lists the hotkeys that could not be registered.
- **The overlay always appeared on the main monitor**, and a position dragged onto a second monitor was pulled back after a restart.
- **Alert limits of `null` or an empty field became 50 °C** instead of the default.
- **A failing CPU-benchmark worker could hang the benchmark** and finished workers were never terminated.
- **Session CSVs could carry a spreadsheet formula**: an app named `=HYPERLINK(...)` would run when the file was opened.
  Text that starts with `=`, `+`, `-` or `@` now gets a leading apostrophe; numbers are untouched.
- A session log that could not be written failed silently; the reason is now shown. "Open logs folder" creates the
  folder first and reports a failure. Profile and preset results show the helper's named state instead of `undefined`.
  VRAM shows `x MB` instead of `x / null MB` when the total is unknown.
- **Android:** phones set to Hebrew, Indonesian, Yiddish, Norwegian Bokmål, Filipino or any Chinese locale got English,
  because Android's language codes did not match the translation table. `MainActivity` is no longer exported.
  **(not compiled here)**
- The launch-film timer no longer reads a variable before it is declared.

### Added
- **Top processes** card on the Monitor tab: busiest programs by CPU and by memory, same-name processes added up
  (a browser is one row, not twelve). Asked only while the tab is visible.
- **Benchmark history**: the last 20 runs are kept, the result shows the change against the previous run per part, and
  previous scores are listed.
- **Session summary**: stopping a session log shows average / min / max FPS, average CPU and GPU load, peak temperatures
  and average GPU power, measured from the rows actually logged (nothing the machine did not report).
- **Overlay monitor picker**: choose which monitor the overlay appears on (shown only with two or more displays).
- **Delete profiles**: your own profiles can be deleted (their per-game assignments go with them); the four built-in
  ones, which the presets use, cannot.
- **CPU cores** card on the Monitor tab: one bar per thread (data every sample already carried and only the overlay used), and a
  **battery** row on laptops.
- **Copy diagnostics** (Permissions tab): one click puts a text report on the clipboard - versions, OS, CPU/GPU/RAM, helper state
  and the installer's note, settings, whether per-game FPS is bundled, hotkeys that could not be registered, the last 40 lines of
  `startup.log`. The user name and home folder are replaced before it is copied, because it is meant for public bug reports.
- **Export benchmark history (CSV)** to `Documents\REDLINE\benchmarks.csv` (same formula guard as the session log).
- **Duplicate profile** (a second copy gets "(copy 2)" instead of overwriting the first).
- Arabic text for all of the above.

### Security: the helper task could be used as an elevation shortcut - fixed
- **The problem.** The helper's scheduled task runs `REDLINE.exe --redline-helper` at the Highest run level, and up to 0.8.7
  that file lived in `%LOCALAPPDATA%\Programs\REDLINE`, which any program running as the user can write. Such a program
  could replace `REDLINE.exe`, run `schtasks /run /tn "REDLINE Helper"` and get its own code executed elevated with no
  prompt. The pipe's caller check did not help: the task starts the file before any check runs. (`docs/privilege-split-plan.md`
  kept the folder writable "for the app's own updater", but the code has no updater.)
- **Installs per machine now** (`"perMachine": true`): `C:\Program Files\REDLINE`, administrators only, with a UAC prompt at install.
  This also fixes the per-user installer not being elevated, which made registering the helper task fail.
- **The helper is only registered for a safe location.** `helper-task.ps1` refuses (and removes any task an older install left)
  unless the exe, its folder, `resources\`, everything in `resources\` and every folder above are owned by SYSTEM /
  Administrators / TrustedInstaller and not writable by Everyone, Authenticated Users, Users or the installing user. A
  custom install folder that fails this is refused, not trusted. The reason is written to `install-result.txt` and shown in
  the app instead of "reinstall REDLINE". Tested with fake ACLs (`test/win/location-check.test.ps1`, 15 cases, run in CI).
- **`%ProgramData%\REDLINE` is created locked down** (administrators and SYSTEM full control, everyone else read-only, owner
  Administrators). A folder a standard user created beforehand is wiped first: it could otherwise be used to replace
  `helper.json` (the trusted app path) or to plant a link where the helper writes its log.
- **Workflows updated** for the new location (15 lookups now check Program Files first, then the old per-user folder).
  `win-upgrade-check.yml` was rewritten: per-user 0.8.7 -> per-machine 0.8.8, asserting the exe location, `asInvoker`,
  that the task points at Program Files, that the install and config folders are closed to standard users, and that the
  app paints. `win-installer-helper.yml` asserts the same after a fresh install.
- **Upgrading from a per-user install.** The new installer registers a fresh task for the Program Files exe (replacing
  the old one), so the shortcut is closed as soon as the upgrade finishes. Whether the old per-user copy is removed
  automatically depends on the installer; `win-upgrade-check.yml` reports it (it is harmless once nothing points at it,
  and can be uninstalled from Apps).

### Android: the permission list now matches what the app does
- The manifest asked for 27 permissions and the Permissions screen offered all of them, but no code used 20 of them (SMS,
  contacts, calendar, camera, microphone, location, phone state, photos/videos/audio, all-files access, Bluetooth, nearby
  Wi-Fi, modify system settings, Do Not Disturb, exact alarms, install unknown apps). Those are gone from the manifest and
  from the screen, together with the **"Set as default home app" button and the home alias** (REDLINE as the phone's launcher
  would have left no way to open other apps) and the **empty notification-listener service** (its permission reads every
  notification on the phone). What remains is what the app uses: display over apps, notifications, keeping alive in the
  background, usage access (front app) and network state.
- `e2e/run.sh` now checks the opposite: that those rows, the manifest entries and the home-app offer are gone.
  **(not compiled or run here: edited by reading; the Android CI job will tell.)**

### CI
- PresentMon is **pinned** to 2.6.1 with a SHA-256 check instead of "latest" (it ships inside the installer). Both
  `--output_stdout` and `--stop_existing_session` are present in that build. To update, change the two variables in `build.yml`.

### Known and left alone
- The 0.8.7 silent installer reporting no `REDLINE.exe` (see `win-install-diag.yml`) could not be reproduced without Windows;
  the diag workflow now reports both install locations.
- If someone installs while signed in as a standard user and enters an administrator's credentials at the UAC prompt, the task
  is registered for the administrator account (the installer's environment), not for the standard user, so GPU power limit
  and clock lock stay unavailable for that user. Everything else works.
- Everything marked **(not run on Windows/Android here)** above was checked by reading, by a real PowerShell parser (all 47
  PowerShell steps in the workflows and both scripts in `build/` parse), and by tests against fakes, not on a real machine.
  The first Windows CI run after this change is the real test of the installer, the ACL calls (`icacls`) and the upgrade.

## 0.8.7 - the app stops running as administrator, and the film stops holding the window shut

### Changed
- **REDLINE no longer runs elevated.** The executable is built as `asInvoker`, so the browser process, the
  renderer and the GPU process all run as the signed-in user. Measured cause of the launch crash on Windows
  Server and VM images: a fully elevated token cannot host Chromium's sandboxed GPU child, so the GPU process
  fails to launch and the whole app exits. Power limit and clock lock are the only features that need
  administrator rights and they will move to a small separate helper in the next version; until then they
  report that they are unavailable rather than running the whole app elevated.
- **Nothing here guesses from an adapter name.** A machine that can paint is never pushed into software
  rendering: measured on the same runner, the elevated build died in the GPU process while the same source
  built `asInvoker` painted in hardware mode on an adapter called "Microsoft Hyper-V Video". The fallback stays
  evidence-based - the GPU process died before the first paint - and nothing else.

### Fixed
- **The launch film can no longer keep the app closed.** The film had a seven second ceiling and the main window
  waited for it, so on a machine where the film cannot render the app sat on a dark screen. The film now gets
  1.5 seconds to put a frame on screen and is skipped if it does not, with a three second absolute limit.
- **Uninstalling actually removes the install folder.** The previous attempt waited a guessed two seconds, and
  the one after that launched its cleanup through the shell, which does nothing in a silent uninstall with no
  interactive desktop - so the folder was emptied and then left standing. It now starts the cleanup process
  directly, leaves the install folder as its working directory before it tries, and retries for half a minute.
  A process cannot remove the directory it is standing in, which is why an empty folder survived two attempts.

## 0.8.3 - the fallback actually restarts the app

### Fixed
- **The software-rendering fallback now really restarts the app.** 0.8.2 detected the crash and recorded the decision, but the relaunch ran REDLINE as plain Node: the helper inherited `ELECTRON_RUN_AS_NODE` from its own environment, so the "relaunched" app started and exited without a window. The helper now strips that variable from the child environment. Measured on Windows: the first launch dies before its first paint, a second REDLINE process starts, writes its boot line, and holds a window past 40 seconds.
- **Uninstalling no longer leaves an empty folder behind in Programs.** The uninstaller deletes from inside its own install directory, so Windows emptied the folder and then refused to remove it. A detached shell now removes it once the uninstaller has exited.
- Release assets ship a `.sha256` next to every file, plus the combined `SHA256SUMS.txt`.

## 0.8.2 - starting on a machine where the GPU process cannot start

### Fixed
- **REDLINE no longer dies a second into launch on machines where Chromium's GPU process cannot start.** On some Windows images (Windows Server, virtual machines) that process fails to launch and the whole app exits with no window and no message: stderr says "GPU process isn't usable. Goodbye." and the exit code is 0x80000003. REDLINE now watches its own start from outside the process, and if it dies before anything paints it starts once more in software rendering and remembers that choice, so the next start goes straight to software instead of crashing again. A machine whose GPU process starts normally never enters that path, and `startup.log` records which path ran.
- The renderer keeps its sandbox in both paths. Only the GPU process's own sandbox is dropped in software mode, because current Chromium still launches a GPU process for software rendering.

### Note
- On a machine that needs the fallback, REDLINE runs in software rendering: heavier on the CPU, and the overlay can look less smooth. Every other machine behaves exactly as before.

## 0.8.1 - tray

### Added
- **The window can live in the tray.** Closing the window now hides it instead of quitting, so a monitor someone starts at login keeps running with nothing on screen; Quit in the tray menu ends it, and Show brings the window back. The first time a window is closed, a notification says the app is still running so it does not read as a crash.
- **Start at login is a tray menu item, off by default.** Nothing is written to anyone's startup list until they tick it. When it is on, the app starts hidden in the tray: signing in does not put a monitor in the middle of the screen. A manual launch always shows the window. Windows and macOS use the system login item with a `--hidden` argument; Linux writes `~/.config/autostart/redline.desktop`.
- The tray menu speaks the language the window is set to; its three labels are translated into all 97 languages with the product name protected.
- **A startup trace.** Each launch appends a line per stage to `startup.log` in the app's profile folder (boot, window created, launch film, painted, shown, tray). Capped at 64 KB, and it can never stop the app from starting. It exists so "no window appeared" on a machine can be read from the file instead of guessed at.

### Changed
- A second launch while REDLINE is already running brings the existing window up, and recreates it if it had been closed to the tray.

## 0.8.0 - DATUM

### Changed
- **The parent company is DATUM.** Every string a person reads now says DATUM where it used to say AETHON: the publisher name in the Windows installer and in the macOS and Linux packages, the Linux synopsis, and the installer metadata the styled workflow writes. The product is still REDLINE. Nothing else moved: the app id, the Android namespace and application id, the Windows AppUserModelId, the Kotlin package names, the GitHub organisation and the account email are untouched, so this is not a reinstall and the installer's upgrade path is unchanged.
- A guard now fails the build if a visible string says AETHON again, and it allows exactly those identifiers. Proven by injecting the old name into the publisher field: the guard failed and named the field.

### Fixed
- **No blank flash when the app or the FPS overlay first appears.** The main window is shown only after its first frame is painted, and the overlay stays hidden and fully transparent until it has the saved theme and a reading to draw, so neither can show the platform's blank window background first. Measured frame by frame on Linux; Windows and macOS not verified.
- **Translations no longer change things that are code.** Serbian had transliterated the product name into Cyrillic (REDLINE became ЗКС0КЗ) and PresentMon with it; Yiddish wrote the hotkeys in Hebrew letters, so the keys shown could not be pressed; Somali's hotkey line lost two of the four shortcuts; German turned the .exe extension into the word "EXE-Datei", Persian moved the dot and Yiddish transliterated it; the macOS brand was transliterated in 19 download labels. All fixed across the app's 97 language tables and the site's 98. A second guard now fails the build when a translation changes a product or tool name, a version string, a file name, a file extension, an address or a keyboard chord; it scans 19,206 translated values.

## 0.7.2 - fixes

Desktop, web and site. **The Android APK stays at 0.7.1**: the phone launch screen still shows the REDLINE mark on its own, because the wordmark under it could not be made to appear on a real Android video surface in the emulator. Nothing else on Android changed.


### Fixed
- **Profiles with non-Latin names (Arabic, Cyrillic, CJK...)** all got the id `-` and overwrote each other. Ids now keep letters of every script; a name made only of symbols gets a unique id. A profile saved without a name is rejected instead of being stored as "undefined". Profile and game names are HTML-escaped in the UI.
- **Overlay "Size" setting** only enlarged the window; the content stayed the same size. The content now scales with it, and the overlay body no longer clips the scaled content.
- **Benchmark:** a failure left the button disabled forever and the temp file on disk. Both fixed; a second run during a run is refused.
- **PresentMon stopping** (for example no administrator rights) left the app claiming per-game FPS worked. The exit is now detected and the reason shown. The header row is found even when PresentMon prints banner lines first.
- **Disk speed on Windows** could show a fake `0.0 MB/s`. It now shows real values (WMI) or `n/a`.
- **GPU power limit:** profiles such as Quiet (70%) and Laptop battery (60%) failed on cards whose minimum is higher; the value is now clamped to the card's range. Reset no longer sends `null`. Clock lock validates its input.
- CSV logs quote values properly (an app name with a comma no longer shifts the columns).
- A failing optional sensor (temperature, battery, network) no longer breaks the whole sample.
- Android: the foreground app disappeared 60 s after the last app switch; the name is now kept until a newer event and looked up once.

### Added
- Temperature alerts (CPU / GPU limits, one notification per crossing, 5 degree hysteresis, test button), a hot banner and red temperatures in the Monitor tab.
- Disk activity chart (only when the OS reports disk data).
- Session log streams to disk every second.
- Single-instance lock (two copies fought over the PresentMon session).
- Android: overlay remembers its position, battery warm marker, Arabic strings for all new text on desktop.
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
- Sensitive permissions (SMS, contacts, all files, install packages...) were left as they are because the Permissions page uses them. Google Play may reject an app that declares them.

### CI cleanup
- One-off workflows moved to `.github/workflows-archive/` (see its README). `macos-13` is retired.
- Artifact names OVERDRIVE -> REDLINE (the website matches by file extension, so downloads keep working).

## 0.7.1 - launch film

### Added
- **Launch film on first open.** The app opens on the REDLINE mark drawing itself and taking one slow breath, with the wordmark under it. One tap anywhere, a key press or the end of the clip closes it. Shown once per device: the flag lives in the profile (`launch.json` on desktop, app preferences on Android, `localStorage` on the web), so installing an update does not bring it back. Reduced motion gets the last frame as a still and closes itself. No film file shipped means no launch screen at all. It is the launch screen only, never the app's own window chrome.
- The film is the delivered file (`src/media/launch-512.mp4` / `launch-360.mp4`): phone width gets the 360 one, anything wider the 512 one.
