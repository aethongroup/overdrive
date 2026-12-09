# REDLINE
(formerly OVERDRIVE)

Real-time hardware monitor with an FPS overlay, benchmark and one-click profiles. Desktop (Windows, Linux, macOS), Android app, and a website.

Readings come from the OS and the GPU driver. A value the machine cannot report shows "n/a", never a guess. GPU fan control is not supported (the NVIDIA driver tool cannot set fans). Power limit and clock lock need an NVIDIA GPU and administrator rights. Per-game FPS needs PresentMon (bundled in the Windows installer) and a running game.

Download the installer from the Releases page.

## Features (desktop)
- CPU, GPU, RAM, disk and network monitor, with history charts. Disk throughput on Windows is read through WMI.
- Temperature alerts: a notification when the CPU or GPU reaches a limit you set (Control tab).
- FPS overlay with 58 styles, 6 presets, real content scaling, frame-time graph, 1% / 0.1% lows.
- Session log: one CSV row per second, written to disk as it goes (a crash keeps everything so far).
- Profiles (power plan + GPU power limit), assignable per game. Names in any language.
- Benchmark: CPU single/multi thread, RAM copy, disk speed.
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

## Website
`web/` is the site, published to the Cloudflare Pages project `redline-monitor`. From the repository root:

```
CLOUDFLARE_API_TOKEN=<token> CLOUDFLARE_ACCOUNT_ID=958e5017e0e74e6858938ea978382ae9 \
  npx wrangler@3 pages deploy web --project-name redline-monitor --branch main
```

`--branch main` makes it a production deployment, which is what moves `redline-monitor.pages.dev`. The account id is an identifier, not a secret; the token is a secret and belongs in the environment, never in this repository. Wrangler is called at 3 because that is what this project has been deployed with, and `wrangler.toml` must not carry an `[assets]` block: `wrangler pages deploy` refuses a Pages configuration that has one.

See `CHANGELOG.md` for what changed.
