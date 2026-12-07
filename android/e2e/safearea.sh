#!/bin/bash
# Runs inside the emulator. Takes pictures of the top and the bottom of the running app, upright and sideways, and
# records the insets the system actually reports. Nothing here decides the result: the pictures do.
PKG=group.aethon.overdrive
OUT=$PWD/out; mkdir -p $OUT
shot(){ adb exec-out screencap -p > "$OUT/$1.png"; echo "shot $1 $(wc -c < "$OUT/$1.png") bytes"; }
note(){ echo "$1" | tee -a "$OUT/safearea.txt"; }

adb install -r android/app/build/outputs/apk/debug/app-debug.apk || exit 1
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
adb logcat -c

# Portrait, upright. The launcher intent is the path a person takes, so the launch film gets its turn first and has to
# close into the app on its own; the direct start after it is what the screenshots use.
adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
sleep 9
adb shell am force-stop $PKG; sleep 1
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 6
shot 01-portrait-top

# The bottom: scroll all the way down so the last control sits against the bottom edge.
for i in 1 2 3 4 5 6; do adb shell input swipe 540 1800 540 400 250; sleep 0.6; done
sleep 1; shot 02-portrait-bottom

# What the system says the bars are, so the pictures can be read against real numbers.
adb shell dumpsys window displays | grep -iE 'inset|cutout|mDisplayCutout' | head -25 > "$OUT/insets-portrait.txt"
adb shell wm size >> "$OUT/safearea.txt"
adb shell wm density >> "$OUT/safearea.txt"
note "portrait insets:"
cat "$OUT/insets-portrait.txt" >> "$OUT/safearea.txt"

# Sideways. A notched phone reports a left or right cutout inset here, which is the case that used to clip content.
adb shell settings put system accelerometer_rotation 0
adb shell settings put system user_rotation 1
sleep 4
# Sideways the list still scrolls top to bottom, so the swipe has to be vertical. It used to be horizontal here, which
# scrolled nothing and made "landscape bottom" a second picture of the top.
for i in 1 2 3 4 5 6; do adb shell input swipe 1200 700 1200 200 250; sleep 0.6; done
sleep 1; shot 03-landscape-top
for i in 1 2 3 4 5 6 7 8 9 10; do adb shell input swipe 1200 700 1200 200 250; sleep 0.6; done
sleep 1; shot 04-landscape-bottom
adb shell dumpsys window displays | grep -iE 'inset|cutout|mDisplayCutout' | head -25 > "$OUT/insets-landscape.txt"
note "landscape insets:"
cat "$OUT/insets-landscape.txt" >> "$OUT/safearea.txt"

adb shell settings put system user_rotation 0
sleep 2

# The web page in the phone's own browser, when the image has one: the page is the other surface that has to respect
# the bars, and it can only be judged here, where env(safe-area-inset-*) is real rather than zero.
if adb shell pm list packages | grep -q 'com.android.chrome'; then
  note "chrome present: opening the live page"
  # A fresh emulator image shows Chrome's own first-run card ("Welcome to Chrome"), which is what the first attempt
  # photographed instead of the page. Dismiss it by finding the button in the accessibility dump, then open the page.
  adb shell am start -a android.intent.action.VIEW -d "https://redline-monitor.pages.dev/" >/dev/null 2>&1
  sleep 7
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  adb pull /sdcard/ui.xml /tmp/ui.xml >/dev/null 2>&1
  python3 - > /tmp/tap.txt 2>/dev/null <<'PYTAP' || true
import re
try:
    x = open('/tmp/ui.xml', encoding='utf-8', errors='replace').read()
except OSError:
    raise SystemExit
m = re.search(r'text="(?:Use without an account|Accept & continue|No thanks)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x)
if m:
    x1, y1, x2, y2 = map(int, m.groups())
    print((x1 + x2) // 2, (y1 + y2) // 2)
PYTAP
  read -r TAPX TAPY < /tmp/tap.txt || true
  if [ -n "${TAPX:-}" ]; then
    adb shell input tap "$TAPX" "$TAPY" >/dev/null 2>&1; note "chrome first-run dismissed at $TAPX,$TAPY"; sleep 4
  else
    note "no first-run button in the dump"
  fi
  adb shell am start -a android.intent.action.VIEW -d "https://redline-monitor.pages.dev/" >/dev/null 2>&1
  sleep 8
  note "focused window: $(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -s ' ')"
  shot 05-web-top
  for i in 1 2 3 4 5 6 7 8; do adb shell input swipe 540 1800 540 400 250; sleep 0.5; done
  sleep 1; shot 06-web-bottom
else
  note "no chrome on this image: the web page was not photographed here"
fi

adb shell settings put system accelerometer_rotation 1
note "done"
