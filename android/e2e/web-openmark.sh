#!/bin/bash
# How long the opening mark stays on REDLINE's own page, measured in the phone browser on this emulator, cold and warm.
# The videos are the evidence: one recording per run, screenrecord starts about a second before the URL is opened, and
# the moment the page content first appears is found frame by frame afterwards. Nothing here decides the answer.
PKG=com.android.chrome
URL='https://redline-monitor.pages.dev/'
OUT=$PWD/out; mkdir -p $OUT
note(){ echo "$1" | tee -a "$OUT/openmark.txt"; }

adb root >/dev/null 2>&1; adb wait-for-device >/dev/null 2>&1
adb shell wm size >> "$OUT/openmark.txt" 2>&1
adb shell wm density >> "$OUT/openmark.txt" 2>&1
note "chrome: $(adb shell dumpsys package $PKG | grep -m1 versionName | tr -d '\r')"

# Chrome's own first-run screen would be the thing on the video, so it is skipped with Chrome's own command line file
# (this works on the debuggable Chrome that ships on a google_apis image).
adb shell 'echo "chrome --disable-fre --no-first-run --no-default-browser-check" > /data/local/tmp/chrome-command-line' >/dev/null 2>&1
adb shell am set-debug-app --persistent $PKG >/dev/null 2>&1
adb shell am force-stop $PKG >/dev/null 2>&1
sleep 2

record(){  # $1 name, $2 url
  adb shell rm -f /sdcard/$1.mp4 >/dev/null 2>&1
  adb shell screenrecord --time-limit 22 --bit-rate 4000000 /sdcard/$1.mp4 >/dev/null 2>&1 &
  sleep 2
  T0=$(date +%s%3N)
  adb shell am start -a android.intent.action.VIEW -d "$2" >/dev/null 2>&1
  note "$1: opened $2 at epoch ms $T0; the recording began about 2000 ms before that"
  wait
  adb pull /sdcard/$1.mp4 "$OUT/$1.mp4" >/dev/null 2>&1
  note "$1: video $(stat -c%s "$OUT/$1.mp4" 2>/dev/null || echo 0) bytes"
  note "$1: focused window at the end: $(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -s ' ')"
}

# Cold: the browser is not running at all, which is what a tap on a link looks like on a phone that has not used it yet.
record cold "${URL}?m=cold1"
sleep 3
# Warm: the same browser, already running and already on the page, asked for the page again.
record warm "${URL}?m=warm1"

adb shell am clear-debug-app >/dev/null 2>&1
note "done"
