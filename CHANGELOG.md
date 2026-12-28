## 0.8.61 - the frame limiter, measured once and unproved where it is not

- **What it is.** A x64 DLL injected into one game process, hooking the DXGI swap chain's Present and
  Present1 and opengl32's wglSwapBuffers, holding each frame to its slot at the requested rate. Four
  helper verbs - attach, limit, status, detach - each printing one line of JSON, with refusals as
  sentences. The Frame limiter card gains its block, and every number the UI shows afterwards is the
  DLL's own report from inside the game, never the requested value.
- **An installer bug that predates it.** `installer.nsh:75` used `$%VAR%` syntax NSIS 3.0.4.1 does not
  have, and an escaped `\$` before the user name, so the helper task was registered for a user
  literally named `DOMAIN$%USERNAME%`. It uses ReadEnvStr now, verified at run time under Wine, and the
  installer builds with warnings-as-errors at its default setting again.
- **Measured, and the harness is synthetic.** On Linux under Wine with a software renderer: uncapped
  1177-1184 fps, cap 144 held at 144 (readback 143.43), cap changed to 60 held at 60, detach back to
  1208-1211.
- **Not proved, in the lane's own words.** Never run on real Windows with a real GPU. The DirectX hook
  installs but was not measured, only OpenGL was. Vulkan and D3D9 are not covered at all. 32-bit games
  are refused with a sentence. The new UI strings are English only. A frame limiter is the kind of
  feature a person assumes works in their DirectX game; on this build that has not been shown.

## 0.8.60 - the frame limiter is in the install

- **The frame cap works in the build people download.** 0.8.59 shipped without
  `redline-fpscap.exe`: the installer carried the app and PresentMon and not the helper, so the frame
  cap row answered `{ok:false, state:'missing', reason:'the frame limiter program is not in this
  install'}` on every machine. The helper is compiled on the build machine and packaged into
  `resources/native/` now, and the build refuses to produce an installer that does not carry it.
- **The check that would have caught it.** The build opens the finished installer, reads its payload
  back out, and requires every helper the packaged app names to be inside it - a helper the page
  offers and the package does not carry is worse than a feature that is not there.

## 0.8.59 - VALORANT, the honest way

- **A VALORANT profile that is ready to pick.** Assign VALORANT to it in Games and the program switches itself when the
  game starts: the glass bar in the corner with the frame rate, the two temperatures and the frame time, and the match
  recorded so the frame trace is in Timeline afterwards. No power-plan or GPU change rides along - a game starting is
  not you agreeing to a hardware change, and that was already the rule for every auto-profile.
- **The frame reading starts before the game does.** The reading comes from PresentMon, which watches the frames Windows
  presents - no injection into the game, no read of its memory, nothing from the game client. It now comes up before a
  game is launched from the library rather than when the overlay is switched on, because an anti-cheat can refuse a
  reading session that begins while its game is already running.
- **A missing reading now says why.** In VALORANT the two real causes are named: the game is in Fullscreen, where a
  window cannot draw over it, or the anti-cheat refused the session. It says to start the program first and to run the
  game in Fullscreen Windowed, instead of the administrator hint alone, which would be the wrong answer there.
- **What it never does, in this game or any other.** Nothing is injected into a game, no game memory is read, and the
  game client is never touched. Riot's own pages say why that matters: since 6 October 2026 they block game-memory
  access for unknown applications, and the tools that draw by loading a DLL into the game - RivaTuner among them - are
  now refused. The reading REDLINE shows is this machine's own frame rate, which is not game data and not on that list.
- **No claim of approval.** Riot publishes no allow list and blesses no application by name, so nothing here says
  "Riot-approved" and nothing promises the game will always allow it. If a reading ever stops, it shows n/a and says
  which of the two causes it saw.

## 0.8.58 - Aurora Glass

- **The look he picked.** Frosted glass cards standing on a coloured light field: every reading is a ring gauge
  with a thin numeral inside it. Night is the same glass over a dark field with the colour glowing in at the
  edges; day is the same glass over a near-white field with the same glow at the edges. It is the default
  dashboard now, and Timeline, Wall and Monitor are still there in Settings for anyone who wants them.
- **The overlay is one glass bar.** The in-game overlay gains the same material as the app: a single bar with the
  frame rate, the two temperatures and the frame time in a row, in the program's own night and day paints. It is
  a look in the Styles screen like every other, and the phone's style list is generated from the same table, so
  the two screens never drift.
- **Nothing was taken away.** Every reading, row and chart the other layouts show is still on the screen; the
  ring carries the same number the bar did, and the trace block now sits under the readings instead of above
  them in this look.

## 0.8.57 - the monitor remembers

- **Timeline.** The Monitor screen now carries the last eight recorded runs, the selected run as a frame-time heat
  ribbon with event pins, and what changed against an earlier run - average, 1% low, stutters and the two maximum
  temperatures, with the direction that is better.
- **Read at the resolution it was recorded.** The log holds one row per second, so the ribbon is one cell per second,
  or a stated bucket when a run is long enough that a second would be narrower than a pixel. A gap in the log is drawn
  as a gap, never as a good frame.
- **Event pins** come from a sidecar written beside the log when an alert fires or a profile is applied. A run
  recorded before this version says it carries no pins instead of showing an empty row.
- **Recording is still a decision.** With logging off the screen says nothing has been recorded and offers the start
  button; nothing is written to disk on its own.

## 0.8.56 - the styles screen

- **Styles is its own screen.** One switch at the top for night and day, then the look tiles with their live
  previews, the one-click presets, and every style with the filter. Night and day are two real themes, not a light
  shell over a dark one.
- **Settings keeps its cards** and gains two: the overlay's live state (position, size, opacity, auto-hide) read from
  the settings the overlay is actually using, and the two folders - session logs and captures - with their real size
  on disk, measured rather than estimated.
- **The monitor is the 0.8.53 one, and that is now true of the file.** The rebuilt monitor shipped in 0.8.55 by mistake: the note said it was not adopted, but the markup was
  in the package. It is out again, so what he downloads is the monitor he picked.
- **The tab row takes its own line** from 1040px down, so no tab hides under the language picker in a narrow window.
- **Every language carries the two new words.** Styles and Storage are translated in all 96 machine locales, Arabic is written by hand, and the thirteen languages the
  translation model has no voice for are recorded as named gaps rather than guessed.

0.8.54 was published and is replaced by this: its Android file was built from the commit before the language fill, and a published asset is never overwritten under the
same name.

## 0.8.53 - the ten directions, in the program

- **Ten new overlay directions, each one a real shape.** One Number, Loupe, Baseline, Trace, Shelf, Verdict, Gauge,
  Rails, Quiet and Ink are in Settings under Look, each with a night and a day paint. They are drawn from the same
  live readings as every other style, not pictures of a design.
- **Five of them are one-click presets:** TRACE, GAUGE, RAILS, INK and ONE NUMBER, at the top of the preset list.
- **One Number** keeps one reading on an opaque plate and the rest behind a held key (Ctrl+Shift+O); after eight
  seconds of steady frames it folds to a bar, and any movement brings it back.
- **Rails** draws the letterbox: the top and bottom 34 px bars carry the readings and the frame-time strip, and the
  middle of the frame is never touched by construction.
- **Ink** has no plate at all: four times a second the scene around it is measured and the ink is chosen for it, so
  the same overlay reads on a white sky and in a black room. The measured contrast is held above 4.5:1.
- **Gauge** is a needle instrument on a 0-240 fps scale, so the reading is a position, not a number to parse.
- The phone gets the same ten styles in its list, from the same theme table as the desktop.
- Nothing that was already there changed: the existing styles, their colours and their positions are untouched.

## 0.8.51 - a frame limiter, and a way to check it

- **New: a frame limiter that goes through NVIDIA's driver.** Set a cap in the Control tab, once the test shows your card holds it, and the driver's own limiter does the work, not something put inside the game.
- **"Test the limiter" checks it on your card before you use it.** One press reads your frame rate, sets the cap, reads it again, then puts the driver back the way it found it, and shows what the driver held at each step. If your card will not hold the value, no control appears and the card says why. Until you press it, nobody knows what your card does.
- **Nothing runs in the background.** The test runs once, when you press it, and nothing starts with the app. On a PC with no NVIDIA driver the card says there is nothing to test instead of showing a control that does nothing.
- Nothing else changed that you can see.

## 0.8.50 - the screens speak your language

- **The overlay's measuring screens now read in your language.** Frame times, the 1% low, stutters and the overlay
  presets, in fourteen more languages.
- **Arabic shows every preset row in Arabic.** One row was still English.
- Nothing else changed that you can see.

## 0.8.43 - hardware changes ask first

### Changed
- **Changing the Windows power plan, the NVIDIA power limit or the clock lock now asks first, in a native dialog.**
  Every path that changes the machine's own state goes through it: applying a profile, a one-click preset, the
  power-limit field, the reset button and the clock lock. Cancel means nothing is applied and nothing is sent to the
  helper. The dialog is drawn by the main process with the window's own words, so it is in the app's language.
- **A game starting no longer changes the power plan or the GPU.** The README has said so since 0.7.2; the code
  applied the whole profile. A game-triggered profile now applies its overlay and nothing else.

### Fixed
- **A typed wattage outside the card's range is refused with the range stated, instead of being clamped to a number
  the person did not ask for.** A profile's percentage is still clamped, because that is what a percentage of the
  card's default means on a card with a different floor; a typed number is not a percentage and must not become one
  silently.
- **PresentMon records are split on their own quoting.** A process name containing a comma was read as two fields, so
  the frame time came from the wrong column or the row was dropped; the header's byte-order mark could also make the
  first column unmatchable.
- **Privileged IPC is accepted only from the app's own top-level document.** The sender's webContents was checked;
  now the frame must be the main frame and its document must be the page the window reports as loaded, so a subframe
  or a replaced document cannot reach the backend.

### Added (capability, not yet on a screen)
- The analysis modules behind session reports, report export, benchmark history, frame-time and pressure
  diagnostics, adaptive per-game history and a session timeline, with their tests. They are in the tree and tested;
  no screen uses them yet, because the screen is a design decision for the owner to make.

## 0.8.42 - the app can update itself

### Added
- **REDLINE now tells you when there is a newer version, and installs it.** A single line appears under the app's name
  at launch when the published version is newer than the one you are running: the version, Download, and Later. It is
  54dp and it sits above the four numbers, so the app's own screen does not move. Touching the line is the same as
  Later, and Later means it does not ask again for that version.
- **The download is checked before anything is installed.** The app reads the published version from the release feed,
  compares it with the one running, and hashes the file as it arrives. A file whose hash is not the one the feed named
  is deleted and never reaches the installer. Android's own installer does the installing, as it does for any app.
- **No background process, and no notification.** The check happens at launch, in the app. Nothing runs while the app
  is closed and nothing appears in the notification shade.

### Changed
- **Two permissions are new, and both are the updater's.** Internet access, because the app now reads one URL - the
  release feed - and nothing else; and the permission that lets an app hand an installer a file. Neither grants access
  to anything on the phone.

### Notes
- This is the first release that can update itself. Getting from an older version to this one is the one step it
  cannot do for you: if Android refuses to install over what you have, uninstall the old version first. That costs the
  language and theme you chose, and nothing else.

## 0.8.41 - fewer permissions, the same signature, one fewer warning

### Added
- **Profiles and Games are real tabs on the phone.** Profiles saves the things a phone can actually change under a
  name: the overlay style, how often the overlay refreshes, and whether the overlay runs. Games lists the games this
  phone has, from Android's own game category plus any app you add by hand, and opens one on a tap. Both used to say
  "Not built on the phone yet."

### Changed
- **Every tab name and panel title is translated.** The tab bar read English in all 97 languages because those names
  never went through the translation tables, and the gate could not see them: it only counted strings written inside a
  translation call, and these are drawn by the helpers. The gate reads the helper call sites now, so a label that
  never reaches the tables fails the build.
- **The processor panel stops printing "Hidden by Android" as if it were a reading.** Android gives no app the
  phone's CPU load or its per-core clocks, so those two rows are gone instead of repeating the platform's refusal
  twice in the first panel a person sees, and the panel says the limit once, quietly, at its foot. Chip, cores and the
  thermal readings, which Android does report, stay where they were.
- **The overlay asks for its permission when you turn the overlay on.** It is no longer part of what the first open
  asks for. The first open now asks for notifications, then usage access, and stops; the display-over-apps screen
  appears when you switch the overlay on, which is the first moment that permission means anything.
- **The app no longer asks for a battery-optimisation exemption.** The overlay runs as a foreground service, which is
  what keeps it alive, so the exemption bought nothing, and an overlay permission next to a battery exemption next to
  usage access is the combination Play Protect and some phone makers' installers warn about.

### Fixed
- **The APK is signed with the v1, v2 and v3 schemes instead of v2 alone**, so older verifiers and some installers
  read the signature cleanly. The signing key is unchanged, so this installs as an ordinary update over 0.8.39.
- **The Windows installer is in the release again.** The job that publishes a release fetched every file the build
  handed it except the last one in its list, so the installer was built, handed over, and then left behind, and the
  release stopped rather than publish without it. The publish step now fetches every file on the list and names any
  one it did not write before the release goes out.

## 0.8.39 - the app asks Android instead of telling you where to go

### Changed
- **The app opens fullscreen.** The status bar and the navigation bar are hidden rather than drawn under, and a swipe
  from an edge brings them back as transient bars the way Android expects. The cutout, the rounded corners and the
  gesture area are still padded, so nothing that matters ends up where a thumb cannot reach it.

### Fixed
- **Opening the app now raises Android's own prompts, one after another, instead of showing a page of the permissions
  it needs.** On a fresh install the first open asks for notifications with Android's dialog, then opens the system's
  own screen for "Display over other apps", then Android's battery dialog, then the system's usage access screen. The
  next one comes when the answer to the one before it comes back, and the app never writes instructions telling you to
  go and turn something on.
- **The action that needs a permission asks for it again.** Tapping "Show overlay" raises the overlay screen itself,
  and touching the Front app reading raises the usage access screen. The one line the app may add is on a permission
  Android has permanently refused, where no prompt can appear again: that one points at App info.
- **A build check that fails when a permission is declared and never asked for.** `tools/release/permission-requests.py`
  reads the manifest and the request list together: a declared permission nothing asks for fails the build, a request
  with no declaration behind it fails the build, and a wrong claim about whether Android shows a dialog or a screen
  fails too. It was proved to fail on all three before it was trusted.

# Changelog

## 0.8.38 - the phone catches up, and every language is checked inside the file you download

### Added
- **The phone is the same program as the desktop, not a smaller one.** The seven destinations are tabs built on the
  current look, the style gallery carries the desktop's 58 styles generated from the same list and checked against it in
  the build, the benchmark measures real CPU and storage numbers on the device, Settings and permissions are a
  destination of their own with the note about what Android hides, and the app shows the version it actually is, read
  from the installed package, together with the site's support table.
- **A language picker in the phone app: 97 languages**, switching between the packs the app already ships, with no new
  translation text.
- **A release gate that measures the language pack inside the file you download.** `tools/i18n/release-gate.py` takes the
  strings each program asks for and checks them against the pack that actually ships: the deployed site, the APK's
  `assets/i18n.json`, the Linux package's `app.asar`, the Windows `app.asar`, and both macOS `app.asar` files. It fails
  naming the locale and the string. It was proved to fail by deleting one string from each surface's pack before anyone
  trusted it, and it found a real gap on its first run.

### Fixed
- **The desktop's own "Language" label was missing in 32 languages.** The new gate found it. Each language's word comes
  from its own web table, and Arabic was written by hand.
- **The phone's Settings tab label was in English in four languages, not the 96 the exception list claimed.** 92 of those
  entries were stale and are gone. Malagasy now has its own word and Arabic was written by hand; Maltese keeps the
  English word because that is what the machine returns for it, and Sinhala has no word for it yet. Both stay named.
- **170 recorded exceptions that no longer covered a gap were removed**, so the gate enforces those strings instead of
  waving them through.
- **123 strings were identical to English in every language; 11 remain**, all unit and chip labels ("Min / Avg / Max",
  "CPU temp", "CPU cores") that are the same in every language on purpose.
- **Hindi and Amharic had the wrong word for the `.deb` package**, and four download cards' alt text was English in every
  language. Both fixed.
- **A translation that drops a number is refused** and the number is put back. German strings that had lost the product
  name are refused, and the Android emulator line keeps the platform name and its meaning.
- **A file extension is pinned and checked**, so a language cannot rewrite `.deb` or `.exe`; identical output is allowed
  only for named technical tokens, recorded one by one with a date.

### Changed
- **The site speaks every language it offers.** The macOS note and the dmg card label are in every language (the note
  stays in Latin script), the Welsh, Persian and Irish dmg label matches each language's own `.deb` label, and the
  Arabic page no longer falls back to English there. The macOS cards carry the unsigned-build warning and what to do
  about it on the card itself, instead of leaving it to be discovered.
- The site header keeps the chevron mark and the wordmark on one line at phone width, and the language picker is wide
  enough to show the language it is on.

### Known limits
- **The Windows installer and both macOS disk images are unsigned.** Windows shows a SmartScreen warning (More info,
  then Run anyway) and macOS refuses a double-click (right-click the app, choose Open, then Open again). A code-signing
  certificate costs money, so this stays as it is until that is bought.
- **Nobody has opened these packages on a real Windows PC or a real Mac.** They are built and hashed here, and the
  language pack is read back out of the packaged archive, but no window has been opened on those systems.
- **The APK is signed with the release key** (a release build refuses to publish one that would fall back to the debug
  key), but it is not distributed through Google Play, so Android asks for the "install unknown apps" permission.
- **English and Arabic are written by hand; the other languages come from a machine translator**, with
  dictionary-sourced words where the machine had none. Kurdish Sorani is 15 strings short, Kyrgyz 4, and Sinhala is
  missing the Settings word: those stay English rather than carry a word nobody could source, and each is listed with
  its reason and date in `tools/i18n/exceptions.json`.

## 0.8.37 - the monitor stops guessing: one GPU, one sample, one quit

### Fixed
- **A PC with two NVIDIA cards was refused as "unreadable limits".** `nvidia-smi` prints one line per card and the whole
  output was split on commas, so the second card's numbers were glued onto the first. The first line is read now, and
  every `-pl`/`-lgc`/`-rgc` call targets `-i 0`, so the card whose range was checked is the card that gets changed.
- **A hung OS query froze the monitor with no message.** A sample that has not returned in 8 s is dropped and the next
  one starts, instead of the loop waiting on it forever.
- **Quitting from the tray left PresentMon running.** `app.quit()` closes the windows and goes straight to `will-quit`;
  `window-all-closed` is never emitted, so the cleanup that only lived there never ran. Both paths share one `shutdown()`.
- **The GPU reset stopped after the first failure.** A card that refuses to release its clocks still gets its power limit
  back, and the first thing that failed is what the person is told.
- **On a hybrid laptop the integrated GPU was always the one shown**, so the readings that matter came from the wrong
  controller. The GPU that reports utilization, temperature or power goes first; ties keep the OS order.
- **The helper leaked, and could crash on a refused call.** Each connection leaked the pipe's ACL and security
  descriptor, each refused caller leaked a CRT descriptor, and the invalid-handle path read a promise resolver before it
  was set. All three are fixed in the native addon.
- **Smaller, same area:** alert thresholds no longer turn `null` or a boolean into the 50-degree floor; the CPU
  benchmark worker settles once, is always terminated and cannot hang the benchmark; a CSV cell starting with `= + - @`
  is neutralised so a process name cannot become a formula in the exported log; settings are written atomically, so a
  crash mid-write cannot truncate them.

### Changed
- **On Linux the sandbox is kept when it can work.** The `--no-sandbox` switch was applied to every Linux run because an
  AppImage has no setuid helper. An installed `.deb` does (its `chrome-sandbox` is root:4755), so the switch is now
  applied only when that helper is missing or not setuid root. A broken install still starts, just unsandboxed.
- The helper client says the helper exists on Windows only when asked on Linux or macOS, instead of telling the person
  to reinstall a Windows-only component, and passes on the installer's own reason when the helper was refused rather
  than repeating "reinstall".

## 0.8.36 - the app installs where only an administrator can change it

### Security
- **The helper's scheduled task was a standing UAC bypass, and the install location was the hole.** The task starts
  `REDLINE.exe --redline-helper` with the Highest run level, and the app used to install into
  `%LOCALAPPDATA%\Programs\REDLINE`, which any program running as the user can write. Anything on the machine could
  overwrite the exe, run the task, and get its own code executed elevated with no prompt; the pipe's caller check never
  gets a chance to help, because the task launches whatever is at that path first.
  - REDLINE now installs per machine, into `C:\Program Files\REDLINE`, behind the installer's UAC prompt.
  - The installer refuses to register the helper for any location a standard user could change. It checks the owner and
    the ACL of the exe, its folder and `resources\`, by well-known SID rather than account name, and walks up every
    parent folder, because a writable folder above the install lets the whole tree be renamed or replaced. A refusal is
    written to `%ProgramData%\REDLINE\install-result.txt` and shown in the app instead of the generic "reinstall".
  - `%ProgramData%\REDLINE` is created with inheritance removed and an administrators-and-SYSTEM-only ACL, and a folder
    a standard user created beforehand is removed first.
  - The cases that prove the check are in `test/win/location-check.test.ps1` and run in the Windows build job.
- The per-user `preInit` install-location workaround is gone with the per-user install. It existed to dodge a measured
  `System.dll` crash (0xC0000005 at offset 0x1581, 3 of 20 installs in 0.8.7 and 7 of 40 in the rate run); per-machine
  installs never resolve the per-user path, so the crash path is not reached.

## 0.8.32 - the window ends where the content ends

### Fixed
- **The window was taller than its content, and the empty part read as an unfinished screen.** The default was
  1180x760 while the Monitor tab's content is about 470 tall, so roughly a third of the window was empty glass. The
  window is now sized to the content: a fitted default, one correction on the first paint for the real DPI and font
  metrics, and a refit whenever the tab changes, because the tabs are different heights. It is capped to the screen, and
  it stops correcting the moment the person resizes the window themselves, or maximises it.

## 0.8.31 - the glass

### Changed
- **Every surface is now a translucent sheet instead of a solid one.** The window is translucent (system acrylic on
  Windows, vibrancy on macOS, a transparent window on Linux), and the title bar, cards, panels, preset tiles, inputs and
  the alert banner are tinted sheets with a real backdrop blur behind them, a hairline border carrying their shape and a
  top highlight. The red edge stays: on a translucent surface the border is what tells you where the surface is.
- **The tint is deliberately not faint.** A 0.44-alpha card put the body text at about 2.6:1 over a white wallpaper,
  which is the washed-out look this replaces. At 0.66-0.72 with the blur, the same text measures about 7:1 over white
  and stays readable over black. Where a browser or GPU refuses backdrop-filter, the panels fall back to a 0.94 tint and
  keep their contrast.
- **The public page follows the same rule**: its download cards, feature cards and the phone-width rows are glass over
  the page's own brand art.
- **The opening screen paints the translucent wash** the app uses, so the hand-over from the mark to the app is no
  longer a jump from solid black to glass.

## 0.8.30 - the app stops asking for things it never uses

### Fixed
- **Play Protect blocked the install, and it was right to look.** The shipped APK declared 27 permissions and the code
  used seven of them. The rest - SMS, contacts, calendar, phone state, camera, microphone, location, the media
  libraries, all-files access, install-packages, write-settings, Do Not Disturb, exact alarms, Bluetooth, nearby Wi-Fi -
  were declared and never called anywhere in `MainActivity`. An honest monitor asking to read your texts is what a
  banking trojan looks like to a scanner, so the install was refused. The manifest now declares only what the app does:
  display over other apps, the foreground service, notifications, network state, battery-optimisation exemption and
  usage access. The permissions list in the app shows the same seven, because it now asks for nothing else.

### Changed
- **The icons lost their plates.** Every REDLINE icon - the .exe, the .AppImage and .deb, the web and PWA icons, the
  Android launcher icon and the taskbar entry - was the mark on a black rounded square. It is now the mark alone on
  transparency, so it sits on whatever is behind it instead of on a black card.

## 0.8.29 - the opening screen cannot outstay its welcome

### Fixed
- **The opening mark could stay on screen forever.** Its 8 s backstop was armed from the first painted frame, so a page
  that never painted a frame never armed it - which is exactly the page that needed it. It is now armed once, when the
  overlay is attached, on a plain timer that no frame, no report and no visibility change can disarm.
- **The website never told its opening screen the page was ready**, so every visit to redline-monitor.pages.dev sat on
  the mark until the backstop or a tap: about seven seconds on the test emulator. The page now reports itself up on its
  first painted frame, with a timer as the second path. Measured cold 7.0 s -> 2.6 s and warm 6.75 s -> 1.1 s on that
  emulator, and 367 ms from overlay to report on a normal Chrome.

## 0.8.9 - the installer stops crashing on a fresh install

### Fixed
- **A fresh install could die with an access violation.** In roughly one run in six the installer exited with
  `0xC0000005` inside `System.dll`, the NSIS plugin, always at the same fault offset. It was the step that asks Windows
  for the per-user Program Files folder: the answer was read with a fixed 2048-byte copy out of a buffer the size of
  the path it holds, about 96 bytes, so whether it faulted depended on where the heap put that string. The installer now
  writes the same default path before that step runs, and the call is never made. Measured on the published bytes:
  0.8.7 crashed 3 of 20 installs and 0.8.8 crashed 6 of 20; this build is gated on twenty fresh installs with none.
- **Upgrades were never affected.** The crash needed a machine with no previous REDLINE install: the upgrade path reads
  the old location from the registry first and never reaches the call.

### Changed
- On a machine that has redirected the per-user Program Files folder, REDLINE now installs to the standard
  `%LOCALAPPDATA%\Programs\REDLINE` instead of the redirected folder. That is the only behaviour this changes.

## 0.8.8 - power limit and clock lock come back, without the app running as administrator

### Changed
- **The privileged helper.** The installer now registers a scheduled task that runs REDLINE's own executable with
  `--redline-helper` at the highest run level. It is not triggered by anything: the app starts it on demand with
  `schtasks /run`, which needs no elevation and shows no prompt. The app itself stays `asInvoker` at the user's own
  integrity level, so the Chromium GPU process keeps working.
- **Two operations and nothing else.** The helper accepts a power limit and a clock lock over a named pipe whose ACL is
  set by the same call that creates it, for the installing user's SID only, and it serves a caller only when the pipe
  handle identifies the installed executable as the one connecting. Anything else is refused and logged.
- **Every failure has a name.** No scheduled task, a task that cannot start, a helper that never answers, a helper that
  refuses the caller, a missing driver and a driver refusal each say what happened in the two cards, and each wait is
  bounded, so the app never sits on a pipe that will never answer.
- **A control that cannot work is not shown.** On a machine with no NVIDIA card the power-limit and clock-lock cards
  show one sentence and no controls, instead of an empty field and a live button.
- **Uninstall removes the task, the helper config and the install folder.**

## 0.8.7 - the app stops running as administrator, and the film stops holding the window shut

### Changed
- **REDLINE no longer runs elevated.** The executable is built as `asInvoker`, so the browser process, the
  renderer and the GPU process all run as the signed-in user. Measured cause of the launch crash on Windows
  Server and VM images: a fully elevated token cannot host Chromium's sandboxed GPU child, so the GPU process
  fails to launch and the whole app exits. Power limit and clock lock are the only features that need
  administrator rights and they will move to a small separate helper in the next version; until then they
  report that they are unavailable rather than running the whole app elevated.
  **Correction, 6 December 2026:** that last clause was wrong about this build. On a machine with an NVIDIA card,
  Apply runs `nvidia-smi -pl` in the app's own unelevated process and the card shows the driver's permission error;
  on a machine without an NVIDIA card it says "No NVIDIA GPU with power control found on this PC." The clean
  unavailable state and working power limit and clock lock without running the app as administrator are in 0.8.8.
  The original sentence is left in place rather than deleted.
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

