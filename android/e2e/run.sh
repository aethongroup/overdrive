#!/bin/bash
# Runs inside the emulator. Drives every screen and button, saves screenshots to out/, fails on crash.
PKG=group.aethon.overdrive
OUT=$PWD/out; mkdir -p $OUT
adb install -r android/app/build/outputs/apk/debug/app-debug.apk || exit 1
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS
adb logcat -c
shot(){ adb exec-out screencap -p > $OUT/$1.png; }
dump(){ adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml $OUT/ui.xml >/dev/null 2>&1; }
tap_text(){ dump; python3 - "$1" <<'PY' > /tmp/xy
import sys,re,xml.etree.ElementTree as ET
t=sys.argv[1]
for n in ET.parse(sys.argv[0] if False else '/dev/stdin' if False else __import__('os').environ.get('UI','out/ui.xml')).iter('node'):
    if t.lower() in (n.get('text') or '').lower():
        b=list(map(int,re.findall(r'\d+',n.get('bounds'))));print((b[0]+b[2])//2,(b[1]+b[3])//2);break
PY
 read x y < /tmp/xy; if [ -z "$x" ]; then echo "NOT FOUND: $1"; echo "missing:$1" >> $OUT/problems.txt; return 1; fi; adb shell input tap $x $y; }
adb shell am start -n $PKG/.MainActivity; sleep 6; shot 01-main-top
echo "== dump of readings" ; dump; python3 -c "
import xml.etree.ElementTree as ET
print([n.get('text') for n in ET.parse('$OUT/ui.xml').iter('node') if n.get('text')])" | tee $OUT/texts-top.txt
adb shell input swipe 540 1800 540 500 400; sleep 1; shot 02-main-scrolled
adb shell input swipe 540 1800 540 300 400; sleep 1; shot 03-main-bottom
# style + refresh buttons
UI=$OUT/ui.xml
tap_text "Overlay style"; sleep 1; shot 04-style-next
tap_text "Overlay refresh"; sleep 1; shot 05-refresh-next
# overlay permission flow: not granted yet
tap_text "Show overlay"; sleep 3; shot 06-after-show-without-permission
# user flips the switch in Settings and comes back: overlay must start by itself
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow; sleep 1
adb shell am force-stop com.android.settings
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 5
adb shell input keyevent KEYCODE_HOME; sleep 4; shot 07-overlay-on-home
adb shell dumpsys activity services $PKG | grep -c "ServiceRecord" > $OUT/service-count.txt
adb shell dumpsys window windows | grep -iE "overdrive.*(Overlay|Application)|TYPE_APPLICATION_OVERLAY" | head -5 > $OUT/overlay-window.txt
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 3
tap_text "Overlay style"; sleep 3; adb shell input keyevent KEYCODE_HOME; sleep 2; shot 08-overlay-restyled
adb shell cmd notification 2>/dev/null | head -0
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 2
tap_text "Hide overlay"; sleep 3; adb shell input keyevent KEYCODE_HOME; sleep 2; shot 09-overlay-hidden
adb shell dumpsys activity services $PKG | grep -c "ServiceRecord" > $OUT/service-count-after.txt
adb logcat -d > $OUT/logcat.txt
grep -E "FATAL EXCEPTION|ANR in|AndroidRuntime" $OUT/logcat.txt > $OUT/crashes.txt
cat $OUT/overlay-window.txt $OUT/service-count.txt $OUT/service-count-after.txt $OUT/crashes.txt $OUT/problems.txt 2>/dev/null
[ -s $OUT/crashes.txt ] && exit 2
exit 0
