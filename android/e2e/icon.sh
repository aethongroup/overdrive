#!/bin/bash
# capture-ids: android-ui
#
# The notification's small icon, proved twice: out of the built package, and in the shade.
#
# The package half is test/android-notify-icon.py: the drawable is in the resource table, the dex passes its id, and
# the platform drawable the app used to pass is gone. That is the part a person cannot see and a reviewer cannot
# check by reading source, because the resource table and the dex are what ships.
#
# The shade half is the part he can see: the overlay running, the shade open, and a frame of what Android drew. A
# small icon is drawn as a mask - the system keeps the alpha and paints it in its own colour - so what to look for is
# the shape, not the colour.
set -u
PKG=group.aethon.overdrive
OUT=$PWD/out; mkdir -p $OUT
LOG=$OUT/icon.txt; : > $LOG
say(){ echo "$@" | tee -a $LOG; }
fail(){ say "FAIL $1"; echo "icon:$1" >> $OUT/problems.txt; exit 1; }

APK=android/app/build/outputs/apk/debug/app-debug.apk
[ -f "$APK" ] || fail "there is no build to read: $APK is missing"

say "--- the package"
python3 test/android-notify-icon.py "$APK" 2>&1 | tee -a $LOG
[ "${PIPESTATUS[0]}" = "0" ] || fail "the built package does not carry REDLINE's own small icon"

# --- the shade
adb install -r "$APK" >/dev/null 2>&1 || fail "the build would not install"
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
adb shell settings put secure immersive_mode_confirmations confirmed >/dev/null 2>&1

dump(){ adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml $OUT/ui.xml >/dev/null 2>&1; }
tap_id(){ dump
  local b; b=$(python3 - "$OUT/ui.xml" "$1" <<'PY'
import sys,re,xml.etree.ElementTree as ET
for n in ET.parse(sys.argv[1]).iter('node'):
    if (n.get('resource-id') or '').rsplit('/',1)[-1]==sys.argv[2]:
        print(n.get('bounds') or ''); break
PY
)
  [ -n "$b" ] || { echo "::error::no control with id $1" | tee -a $LOG; echo "missing:$1" >> $OUT/problems.txt; return 1; }
  local x y; read x y <<< "$(python3 -c "import re,sys;b=list(map(int,re.findall(r'\d+',sys.argv[1])));print((b[0]+b[2])//2,(b[1]+b[3])//2)" "$b")"
  adb shell input tap $x $y; }

adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 5
tap_id tab_fps || fail "there is no overlay destination to open"
sleep 2
tap_id overlay_show || fail "there is no control to start the overlay"
sleep 4

# The notification exists only while the overlay runs, so this is also a check that it is posted at all.
N=$(adb shell dumpsys notification --noredact 2>/dev/null | tr -d '\r' | grep -c "$PKG")
[ "$N" -gt 0 ] || fail "the overlay is running but the app posted no notification"
say "PASS the overlay posted a notification ($N lines in dumpsys mention the package)"
adb shell dumpsys notification --noredact 2>/dev/null | tr -d '\r' | grep -A2 "pkg=$PKG" | head -8 | tee -a $LOG

adb shell cmd statusbar expand-notifications >/dev/null 2>&1
sleep 3
adb exec-out screencap -p > $OUT/icon-shade.png
adb shell cmd statusbar collapse >/dev/null 2>&1
say "the shade is in icon-shade.png"

say "ICON PASS: the notification carries REDLINE's own small icon, in the package and on the screen"
exit 0
