#!/bin/bash
# Runs inside the emulator. Takes pictures of the top and the bottom of the running app, upright and sideways, and
# records the insets the system actually reports. Nothing here decides the result: the pictures do.
PKG=group.aethon.overdrive
OUT=$PWD/out; mkdir -p $OUT
# Readiness, not the boot flag: see wait-ready.sh for what that cost on 9 Dec.
bash android/e2e/wait-ready.sh || exit 1

# A photograph is only evidence if the app is the thing in front. Before every capture, assert it, and fail the run
# rather than produce a file of the launcher, a system dialog or the boot screen. A gate that returns a picture of
# something else is worse than one that fails, because the picture gets quoted as evidence.
assert_app_focus() {
  local f
  f=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')
  case "$f" in
    *group.aethon.overdrive*) return 0 ;;
  esac
  echo "::error::refusing to photograph: the app is not in front ($f)"
  exit 1
}

shot(){ assert_app_focus; adb exec-out screencap -p > "$OUT/$1.png"; echo "shot $1 $(wc -c < "$OUT/$1.png") bytes"; }
# The emulator's own System UI hangs under software rendering and its "isn't responding" box takes the focus, which
# made this script refuse to photograph a run that was fine (8 Dec). Dismiss the box, then judge the app.
anr_guard(){ adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml /tmp/ui-anr.xml >/dev/null 2>&1
  if grep -qi "isn't responding" /tmp/ui-anr.xml 2>/dev/null; then
    adb shell input tap 540 1363 >/dev/null 2>&1; sleep 2; echo "dismissed an emulator 'isn't responding' box" | tee -a "$OUT/safearea.txt"
    sleep 2
  fi; }
note(){ echo "$1" | tee -a "$OUT/safearea.txt"; }
# The insets the app applied, in the app's own words. The shared gate asserts this exact line, and the pictures are
# read against it: the numbers here are raw pixels, and `wm density` is in the same file to turn them into dp.
appinsets(){ adb logcat -d 2>/dev/null | grep -F 'insets status=' | tail -4 > "$OUT/insets-app-$1.txt"; note "app insets, $1:"; cat "$OUT/insets-app-$1.txt" >> "$OUT/safearea.txt"; }

adb install -r android/app/build/outputs/apk/debug/app-debug.apk || exit 1

# The app asks for what it needs on its first open - Android's own dialog and its own screens, one after another - so
# a script that photographs the app must grant those first, or the system's screens stand in front of the app and the
# picture is of something else. (The prompts themselves are measured in android/e2e/perms.sh.)
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
adb shell appops set $PKG GET_USAGE_STATS allow >/dev/null 2>&1
adb shell cmd deviceidle whitelist +$PKG >/dev/null 2>&1
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
adb logcat -c

# Portrait, upright. The launcher intent is the path a person takes, so the launch film gets its turn first and has to
# close into the app on its own; the direct start after it is what the screenshots use.
adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
sleep 9
adb shell am force-stop $PKG; sleep 1
anr_guard
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 6
shot 01-portrait-top
appinsets portrait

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
# The app does not recreate itself on a rotation, so it logs its insets once, at start. Asking the same process again
# would hand back the portrait lines and the run would look like it took a landscape reading when it never did - that
# is exactly what happened on the 0.8.31 run, where this file came out byte-identical to the portrait one. So the app is
# restarted while the device is already sideways, and the reading below is from a landscape start.
adb shell am force-stop $PKG; sleep 1
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 6
appinsets landscape
# A landscape reading that matches the portrait one line for line is not a reading. Fail the run rather than let it
# pass: a gate that reports a number it never measured is worse than a red gate.
if [ -s "$OUT/insets-app-landscape.txt" ] && cmp -s "$OUT/insets-app-landscape.txt" "$OUT/insets-app-portrait.txt"; then
  note "LANDSCAPE READING NOT TAKEN: the landscape insets are byte-identical to the portrait ones"
  exit 1
fi
if [ ! -s "$OUT/insets-app-landscape.txt" ]; then
  note "LANDSCAPE READING NOT TAKEN: no insets line was logged after the landscape start"
  exit 1
fi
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

# The floating panel is a program surface on this phone too, and it is dragged anywhere: the run pushes it into the
# top-left corner and photographs it. If the clamp works the panel stops below the status bar, and its own log line
# says where it landed and what it clamped against. The button sits in the middle of a long page, so the run scrolls a
# screenful at a time and looks for it after each one instead of guessing how far to scroll.
adb shell settings put system user_rotation 0; sleep 2
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
adb shell am force-stop $PKG; sleep 1
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 6
note "focused window: $(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -s ' ')"
OV=""
for attempt in 1 2 3 4 5 6 7 8 9 10; do
  adb shell uiautomator dump /sdcard/ui2.xml > "$OUT/dump-$attempt.txt" 2>&1
  adb pull /sdcard/ui2.xml /tmp/ui2.xml >> "$OUT/dump-$attempt.txt" 2>&1
  OV=$(python3 - <<'PYOV'
import re, sys
try: x = open('/tmp/ui2.xml', encoding='utf-8', errors='replace').read()
except OSError: raise SystemExit
sys.stderr.write('dump chars %d\n' % len(x))
for text, x1, y1, x2, y2 in re.findall(r'text="([^"]*)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x):
    t = text.upper()
    if 'OVERLAY' in t and 'SHOW' in t:
        print((int(x1) + int(x2)) // 2, (int(y1) + int(y2)) // 2); break
PYOV
)
  note "scroll $attempt: ${OV:-no overlay button in the dump yet}"
  [ -n "$OV" ] && break
  adb shell input swipe 540 1600 540 900 250; sleep 1.2
done
if [ -n "$OV" ]; then
  note "tapping the overlay button at $OV"
  adb shell input tap $OV >/dev/null 2>&1; sleep 5
  note "overlay service running: $(adb shell dumpsys activity services $PKG 2>/dev/null | grep -c OverlayService)"
  shot 07-overlay-placed
  # Drag it into the corner. The swipe has to start on the panel itself, and on this profile the panel is drawn at
  # x 24..547, y 250..478 (07-overlay-placed shows it), so the swipe starts in the middle of it. A swipe that misses
  # scrolls the app behind instead, which is why 08 has to be looked at and not just produced.
  adb shell input swipe 285 364 2 2 500 >/dev/null 2>&1; sleep 2
  shot 08-overlay-corner
  adb logcat -d 2>/dev/null | grep -F 'overlay x=' | tail -3 > "$OUT/overlay.txt"
  note "overlay after dragging it into the corner:"; cat "$OUT/overlay.txt" >> "$OUT/safearea.txt"
  if [ -s "$OUT/overlay.txt" ]; then
    LINE=$(tail -1 "$OUT/overlay.txt")
    OY=$(echo "$LINE" | sed -n 's/.* y=\([0-9]*\) .*/\1/p')
    FT=$(echo "$LINE" | sed -n 's/.* frameTop=\([0-9]*\).*/\1/p')
    if [ -n "$OY" ] && [ -n "$FT" ] && [ "$OY" -ge "$FT" ]; then
      note "overlay verdict: panel top $OY is at or below the frame top $FT, so it is not under the status bar"
    else
      note "overlay verdict: panel top ${OY:-?} against frame top ${FT:-?} - read the picture"
    fi
  else
    note "overlay verdict: no drag was recorded, so nothing is claimed about the clamp"
  fi
else
  note "the overlay button was never in the dump: the overlay was not photographed here"
fi
adb shell am force-stop $PKG >/dev/null 2>&1

# The web page in the phone's own browser, when the image has one: the page is the other surface that has to respect
# the bars, and it can only be judged here, where env(safe-area-inset-*) is real rather than zero.
if adb shell pm list packages | grep -q 'com.android.chrome'; then
  note "chrome present: opening the live page"
  # A fresh emulator image puts Chrome's own first-run screen in front of the page. Mark the profile as already run,
  # then, whatever it still shows, tap the one button that screen has (bottom centre of a 1080x2400 screen) and open
  # the page again. The text-driven dismissal below is kept for the cards that do expose their labels.
  adb root >/dev/null 2>&1; adb wait-for-device >/dev/null 2>&1
  adb shell 'mkdir -p /data/data/com.android.chrome/app_chrome && touch "/data/data/com.android.chrome/app_chrome/First Run"' >/dev/null 2>&1 || true
  adb shell am start -a android.intent.action.VIEW -d "https://redline-monitor.pages.dev/" >/dev/null 2>&1
  sleep 7
  # A fresh emulator image puts Chrome's own cards in front of the page: the first-run welcome, then a notification
  # prompt. Each attempt so far photographed a different one of them, so this dismisses whatever is in front, up to
  # three times, and records what it tapped before it takes the pictures.
  for attempt in 1 2 3; do
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
    adb pull /sdcard/ui.xml /tmp/ui.xml >/dev/null 2>&1
    python3 - > /tmp/tap.txt 2>/dev/null <<'PYTAP' || true
import re
try:
    x = open('/tmp/ui.xml', encoding='utf-8', errors='replace').read()
except OSError:
    raise SystemExit
want = ['No thanks', 'Use without an account', 'Accept & continue', 'Got it', 'OK', 'Continue', 'Allow']
nodes = re.findall(r'text="([^"]*)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x)
for label in want:
    for text, x1, y1, x2, y2 in nodes:
        if text.strip() == label:
            print((int(x1) + int(x2)) // 2, (int(y1) + int(y2)) // 2)
            raise SystemExit
PYTAP
    read -r TAPX TAPY < /tmp/tap.txt || true
    if [ -n "${TAPX:-}" ]; then
      adb shell input tap "$TAPX" "$TAPY" >/dev/null 2>&1
      note "dismissed a chrome card at $TAPX,$TAPY (attempt $attempt)"
      sleep 3
    else
      note "no chrome card in the dump (attempt $attempt)"
      break
    fi
  done
  if [ -n "${TAPX:-}" ]; then :; else
    # Nothing in the dump: the screen is Chrome's own, and its only button sits at the bottom centre.
    adb shell input tap 540 2158 >/dev/null 2>&1; note "tapped the bottom-centre button blind (no label in the dump)"
    sleep 3
  fi
  # Whatever the cards did, make sure the page itself is in front before the pictures.
  adb shell am start -a android.intent.action.VIEW -d "https://redline-monitor.pages.dev/" >/dev/null 2>&1
  sleep 6
  # Back to the top of the page, then the two pictures.
  for i in 1 2 3 4 5 6 7 8; do adb shell input swipe 540 500 540 1900 200; sleep 0.3; done
  sleep 1
  note "focused window: $(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -s ' ')"
  shot 05-web-top
  for i in 1 2 3 4 5 6 7 8 9 10 11 12; do adb shell input swipe 540 1900 540 400 200; sleep 0.3; done
  sleep 1; shot 06-web-bottom
else
  note "no chrome on this image: the web page was not photographed here"
fi

adb shell settings put system accelerometer_rotation 1
note "done"
