#!/usr/bin/env bash
# Measure REDLINE's window controls in a launched build, and fail unless they are right.
#
#   tools/release/dots-audit.sh dist/linux-unpacked/redline            # the packaged app (what CI gates)
#   tools/release/dots-audit.sh node_modules/electron/dist/electron .   # a checkout, for a quick look
#
# The app measures itself when REDLINE_DOTS_PROBE=1 is set (src/probe-dots.js) and prints DOTS_EN, DOTS_AR, DOTS_BTN
# and DOTS_DONE. dots-audit.py judges those lines, and is the thing that fails.
#
# A window manager is not optional here. Measured on Xvfb with no window manager, REDLINE's maximise and minimise
# dots both did nothing, and so did a direct main-process win.maximize(), which is what proved the environment was at
# fault and not the buttons. A correct build looks broken without one. So this script starts xfwm4, proves a window
# manager owns the display, and only then launches the app; anything that cannot get a display or a window manager
# gets a loud failure instead of a false verdict, and the whole measurement is retried because a display that will
# not come up says nothing about the build.
set -euo pipefail

BIN=${1:-}
APP=${2:-}
if [ -z "$BIN" ]; then
  echo "usage: tools/release/dots-audit.sh <packaged-binary> [app-dir]" >&2
  exit 2
fi
[ -x "$BIN" ] || { echo "dots-audit: not executable: $BIN" >&2; exit 2; }

HERE=$(cd "$(dirname "$0")" && pwd)
WORK=$(mktemp -d)
LOG="$WORK/probe.log"
SHOTS=${REDLINE_DOTS_SHOT_DIR:-$WORK/shots}
export REDLINE_DOTS_PROBE=1
export REDLINE_DOTS_SHOT_DIR="$SHOTS"
export DOTS_BIN="$BIN" DOTS_APP="$APP" DOTS_LOG="$LOG" DOTS_UD="$WORK/user-data"
trap 'rm -rf "$WORK"' EXIT

# One measurement on its own display. A background process gets </dev/null: it would otherwise inherit this script's
# stdin, which in a heredoc-fed run is the rest of the script, and eat it.
measure_once() {
  : > "$LOG"
  xvfb-run -a -s '-screen 0 1280x1024x24' bash -s <<'INNER'
set -uo pipefail
xfwm4 </dev/null >/dev/null 2>&1 &
WM=$!
have_wm=0
for _ in $(seq 1 80); do
  if command -v wmctrl >/dev/null 2>&1 && wmctrl -m 2>/dev/null | grep -qi 'name:'; then have_wm=1; break; fi
  if command -v xprop >/dev/null 2>&1 && xprop -root _NET_SUPPORTING_WM_CHECK 2>/dev/null | grep -q 'window id'; then have_wm=1; break; fi
  sleep 0.25
done
if [ "$have_wm" != 1 ]; then
  echo "dots-audit: no window manager owns this display, so maximise and minimise would look broken on a correct" >&2
  echo "dots-audit: build and this run would prove nothing. Install xfwm4 (or any window manager) and rerun." >&2
  kill "$WM" 2>/dev/null || true
  exit 5
fi
"$DOTS_BIN" ${DOTS_APP:-} --no-sandbox --disable-dev-shm-usage --user-data-dir="$DOTS_UD" </dev/null >"$DOTS_LOG" 2>&1 &
APP_PID=$!
# Wait for the app to say it is done rather than for the process to disappear, so a slow reap cannot turn a good run
# into a hung one.
for _ in $(seq 1 200); do
  grep -q '^DOTS_DONE' "$DOTS_LOG" 2>/dev/null && break
  kill -0 "$APP_PID" 2>/dev/null || break
  sleep 0.5
done
kill "$APP_PID" 2>/dev/null || true
kill "$WM" 2>/dev/null || true
INNER
}

echo "dots-audit: measuring $(basename "$BIN") ${APP:+on $APP}"
ok=0
for attempt in 1 2 3; do
  if measure_once; then
    if grep -q '^DOTS_DONE' "$LOG" 2>/dev/null; then ok=1; break; fi
  fi
  echo "dots-audit: attempt $attempt produced no measurement, retrying" >&2
  sleep 2
done

if [ -n "${DOTS_KEEP_LOG:-}" ]; then cp "$LOG" "$DOTS_KEEP_LOG" 2>/dev/null || true; fi
if [ -n "${DOTS_KEEP_SHOTS:-}" ]; then cp -r "$SHOTS" "$DOTS_KEEP_SHOTS" 2>/dev/null || true; fi

if [ "$ok" != 1 ]; then
  echo "dots-audit: the build never reported its window controls, so nothing was measured" >&2
  grep -E '^DOTS_|ERROR|error' "$LOG" 2>/dev/null | tail -20 >&2 || true
  exit 6
fi

rc=0
python3 "$HERE/dots-audit.py" --self-test --log "$LOG" || rc=$?
if [ "$rc" -ne 0 ]; then
  echo "dots-audit: what the build reported:" >&2
  grep -E '^DOTS_' "$LOG" >&2 || true
fi
exit "$rc"
