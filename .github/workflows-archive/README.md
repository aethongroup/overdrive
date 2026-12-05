# Archived workflows

GitHub Actions only runs files in `.github/workflows/`. These one-off workflows are kept here for reference and no longer run:

| File | Why it was archived |
|---|---|
| `mac-fix.yml` | One-time macOS build for v0.5.0. Used `macos-13`, a runner image GitHub has retired, and re-ran on every edit of itself. |
| `payload-diag.yml`, `payload-diag2.yml` | Temporary installer diagnostics that re-ran on every edit of themselves. |
| `styled-release.yml`, `styled-release2.yml`, `styled-release3.yml`, `styled-overdrive-060.yml` | Superseded styled-installer releases (0.5.x / 0.6.0). `styled-overdrive-061.yml` is the current one. |
| `redline-apk-060.yml` | Publish gate for Android 0.6.0 (checks `versionName=0.6.0`); it fails by design now that the app is 0.7.0. |

To run one again, move it back to `.github/workflows/`.
