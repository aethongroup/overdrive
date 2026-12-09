# REDLINE
(formerly OVERDRIVE)

Real-time hardware monitor with an FPS overlay, benchmark and one-click profiles. Desktop (Windows, Linux, macOS), Android app, and a website.

Readings come from the OS and the GPU driver. A value the machine cannot report shows "n/a", never a guess. GPU fan control is not supported (the NVIDIA driver tool cannot set fans). Power limit and clock lock need an NVIDIA GPU and administrator rights. Per-game FPS needs PresentMon (bundled in the Windows installer) and a running game.

Download the installer from the Releases page.

## Install notes (Windows)
The installer is per machine (`C:\Program Files\REDLINE`) and asks for administrator approval once. That is deliberate: it registers a small on-demand helper that can set the GPU power limit and lock clocks, and the helper runs REDLINE with elevated rights, so REDLINE must live where only administrators can change it. If you install into a folder that ordinary users can write, the helper is not registered and the app says why; everything else still works. The installer also adds you to the "Performance Log Users" group (takes effect at your next sign-in) so per-game FPS works without running as administrator.

## Features (desktop)
- CPU, GPU, RAM, disk and network monitor, with history charts. Disk throughput on Windows is read through WMI.
- Temperature alerts: a notification when the CPU or GPU reaches a limit you set (Control tab).
- FPS overlay with 58 styles, 6 presets, real content scaling, frame-time graph, 1% / 0.1% lows.
- Session log: one CSV row per second, written to disk as it goes (a crash keeps everything so far).
- Profiles (power plan + GPU power limit), assignable per game. Names in any language.
- Benchmark: CPU single/multi thread, RAM copy, disk speed. Keeps the last 20 runs and shows the change since the previous one.
- Top processes (by CPU and by memory) on the Monitor tab, with same-name processes added together.
- Session log summary when you stop it: average / min / max FPS, load, peak temperatures, GPU power.
- Overlay monitor picker when more than one display is connected.
- CPU cores view and battery row on the Monitor tab; benchmark history export (CSV); profile duplicate/delete.
- Copy diagnostics: a pasteable bug-report summary with your user name and home folder removed.
- 98 UI languages (English and Arabic by hand, the rest machine-translated).

## Development
```
npm ci
npm start                 # run the desktop app
npm run test:offline      # no hardware needed: engine logic + main process against a fake Electron
npm run test:ui           # UI + overlay in a real browser (pip install playwright; playwright install chromium)
npm test                  # offline tests, then the hardware tests (needs a real machine)
npm run dist              # Windows installer (also dist:linux, dist:mac)
```
Android: `cd android && gradle assembleRelease` (JDK 17, Android SDK 34). Release builds need the keystore secrets (see `.github/workflows/build.yml`).

## Releasing
- `build.yml` builds all platforms on every push and publishes on a `v*` tag. A tagged Android build fails without the keystore secret instead of shipping a debug-signed APK. The Windows build fails if PresentMon cannot be downloaded (set the repository variable `ALLOW_NO_PRESENTMON=1` to build without it on purpose).
- `styled-overdrive-061.yml` builds the styled installer from a **pinned commit** (`393e8b7...`). After merging changes, update that SHA or it keeps building the old code.
- Old one-off workflows live in `.github/workflows-archive/`.

See `CHANGELOG.md` for what changed.
