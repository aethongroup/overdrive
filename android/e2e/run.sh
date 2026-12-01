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


# ---- permission flows: grant, deny, retry, ON/OFF text ----
PN=0; PERMLOG=$OUT/permission-result.txt; : > $PERMLOG
relaunch(){ adb shell am force-stop $PKG; adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 4; }
to_perms(){ T="$1"; for i in 1 2 3 4 5 6 7 8; do adb shell input swipe 540 500 540 1800 100; done
  for i in $(seq 1 16); do adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml $OUT/ui.xml >/dev/null 2>&1
    if [ -z "$T" ] || grep -qiF -- "$T" $OUT/ui.xml; then break; fi; adb shell input swipe 540 1500 540 700 250; done; sleep 1; }
expect(){ to_perms "$1"; shot perm-state-$((++PN)); dump; if python3 - "$1" <<'PY'
import sys,xml.etree.ElementTree as ET
t=sys.argv[1].lower()
sys.exit(0 if any(t in (n.get('text') or '').lower() for n in ET.parse('out/ui.xml').iter('node')) else 1)
PY
then echo "PASS $2" >> $PERMLOG; else echo "FAIL $2 (wanted: $1)" >> $PERMLOG; echo "perm:$2" >> $OUT/problems.txt; fi; }
tap_id(){ adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml $OUT/ui.xml >/dev/null 2>&1; python3 - "$1" <<'PY' > /tmp/xy
import sys,re,xml.etree.ElementTree as ET
for n in ET.parse('out/ui.xml').iter('node'):
    if n.get('resource-id','').endswith(sys.argv[1]):
        b=list(map(int,re.findall(r'\d+',n.get('bounds'))));print((b[0]+b[2])//2,(b[1]+b[3])//2);break
PY
 read x y < /tmp/xy; [ -n "$x" ] && adb shell input tap $x $y || echo "NOT FOUND id $1" >> $PERMLOG; }
# notifications: first launch asks by itself -> deny -> OFF -> retry -> allow -> ON
adb shell pm clear $PKG >/dev/null; adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 5; shot perm-01-notif-dialog
tap_id permission_deny_button; sleep 2; shot perm-02-notif-denied
expect "[OFF] ALLOW NOTIFICATIONS" "notifications denied shows OFF"
to_perms "Allow notifications"; tap_text "Allow notifications"; sleep 2; shot perm-03-notif-retry-dialog
tap_id permission_allow_button; sleep 2; shot perm-04-notif-allowed
expect "[ON]  NOTIFICATIONS ALLOWED" "notifications retry+allow shows ON"
# overlay: deny -> OFF, button opens the Settings screen, allow -> ON
adb shell appops set $PKG SYSTEM_ALERT_WINDOW deny; relaunch; shot perm-05-overlay-off
expect "[OFF] ALLOW DISPLAY OVER APPS" "overlay denied shows OFF"
to_perms "Allow display over apps"; tap_text "Allow display over apps"; sleep 3; shot perm-06-overlay-settings
adb shell dumpsys window | grep -ciE "SubSettings|ManageAppOverlay|AppInfo|Settings" > $OUT/overlay-settings-open.txt
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow; adb shell am force-stop com.android.settings; relaunch; shot perm-07-overlay-on
expect "[ON]  DISPLAY OVER APPS ALLOWED" "overlay allowed shows ON"
# battery
adb shell cmd deviceidle whitelist -$PKG >/dev/null; relaunch; shot perm-08-battery-off
expect "[OFF] KEEP ALIVE" "battery limited shows OFF"
to_perms "Keep alive"; tap_text "Keep alive"; sleep 3; shot perm-09-battery-dialog
adb shell cmd deviceidle whitelist +$PKG >/dev/null; adb shell input keyevent KEYCODE_BACK; relaunch; shot perm-10-battery-on
expect "[ON]  BATTERY OPTIMISATION OFF" "battery whitelisted shows ON"
# usage access
adb shell appops set $PKG GET_USAGE_STATS deny; relaunch; shot perm-11-usage-off
expect "[OFF] ALLOW USAGE ACCESS" "usage denied shows OFF"
to_perms "Allow usage access"; tap_text "Allow usage access"; sleep 3; shot perm-12-usage-settings
adb shell appops set $PKG GET_USAGE_STATS allow; adb shell am force-stop com.android.settings; relaunch; shot perm-13-usage-on
expect "[ON]  USAGE ACCESS ALLOWED" "usage allowed shows ON"
# ---- every other permission row: present, shows OFF, runtime ones open the real Android dialog, special ones open Settings ----
adb shell pm clear $PKG >/dev/null; adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 5; tap_id permission_deny_button; sleep 1
for row in "notification access" "all files access" "photos, videos and audio" "camera" "microphone" "location" "contacts" "calendar" "phone state" "SMS" "nearby Bluetooth" "nearby Wi-Fi" "modify system settings" "Do Not Disturb access" "exact alarms" "install unknown apps" "default home app"; do
  to_perms "$row"; shot perm-row-$(echo $row | tr ' ,' '__'); dump
  if grep -qiF -- "$row" $OUT/ui.xml; then echo "PASS row present: $row" >> $PERMLOG; else echo "FAIL row missing: $row" >> $PERMLOG; echo "perm-row:$row" >> $OUT/problems.txt; fi
done
for row in "Allow camera" "Allow microphone" "Allow location" "Allow contacts" "Allow calendar"; do
  to_perms "$row"; tap_text "$row"; sleep 2; shot perm-dialog-$(echo $row | tr ' ' '_'); dump
  if grep -q "permission_deny_button" $OUT/ui.xml; then echo "PASS dialog opens: $row" >> $PERMLOG; tap_id permission_deny_button; sleep 1; else echo "FAIL no dialog: $row" >> $PERMLOG; echo "perm-dialog:$row" >> $OUT/problems.txt; fi
done
adb shell pm grant $PKG android.permission.CAMERA; relaunch; to_perms "camera allowed"; dump
if grep -qiF "[ON]  CAMERA ALLOWED" $OUT/ui.xml; then echo "PASS camera granted shows ON" >> $PERMLOG; else echo "FAIL camera granted shows ON" >> $PERMLOG; echo "perm:cameraON" >> $OUT/problems.txt; fi
to_perms "Allow all files access"; tap_text "Allow all files access"; sleep 3; shot perm-allfiles-settings
adb shell dumpsys window | grep -ciE "Settings" > $OUT/allfiles-settings-open.txt; adb shell input keyevent KEYCODE_BACK; sleep 1
to_perms "default home app"; tap_text "default home app"; sleep 3; shot perm-home-role; adb shell input keyevent KEYCODE_BACK; sleep 1
cat $PERMLOG
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS

# ---- exit confirmation: Back opens the dialog; Cancel keeps the app; Minimize sends it to background; Exit closes it ----
EXL=$OUT/exit-result.txt; : > $EXL
relaunch; adb shell input keyevent KEYCODE_BACK; sleep 2; shot exit-dialog; dump
if grep -qi "EXIT OVERDRIVE" $OUT/ui.xml && grep -qi "MINIMIZE" $OUT/ui.xml && grep -qi "CANCEL" $OUT/ui.xml; then echo "PASS exit dialog shows Exit/Minimize/Cancel" >> $EXL; else echo "FAIL exit dialog not shown" >> $EXL; echo "exit:dialog" >> $OUT/problems.txt; fi
tap_text "CANCEL"; sleep 1; adb shell dumpsys activity activities | grep -c "ResumedActivity.*group.aethon.overdrive" > $OUT/exit-cancel.txt
if [ "$(cat $OUT/exit-cancel.txt)" -ge 1 ]; then echo "PASS cancel keeps app open" >> $EXL; else echo "FAIL cancel closed app" >> $EXL; echo "exit:cancel" >> $OUT/problems.txt; fi
adb shell input keyevent KEYCODE_BACK; sleep 2; dump; tap_text "MINIMIZE"; sleep 2
if adb shell dumpsys activity activities | grep "ResumedActivity" | grep -q "group.aethon.overdrive"; then echo "FAIL minimize left app in front" >> $EXL; echo "exit:minimize" >> $OUT/problems.txt; else echo "PASS minimize sends app to background" >> $EXL; fi
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 3; adb shell input keyevent KEYCODE_BACK; sleep 2; dump; tap_text "EXIT"; sleep 3
if adb shell pidof $PKG >/dev/null 2>&1 && adb shell dumpsys activity activities | grep "ResumedActivity" | grep -q "group.aethon.overdrive"; then echo "FAIL exit did not close" >> $EXL; echo "exit:exit" >> $OUT/problems.txt; else echo "PASS exit closes app" >> $EXL; fi
cat $EXL
# launcher icon check: home screen and app drawer
adb shell input keyevent KEYCODE_HOME; sleep 2; adb shell input swipe 540 1900 540 400 300; sleep 2; shot launcher-drawer
# ---- scroll checks: small phone, landscape, every screen scrolled to the very end ----
scroll_end(){ for i in 1 2 3 4 5 6; do adb shell input swipe 540 1500 540 200 250; done; sleep 1; }
for mode in "small:480x854:240" "landscape:0:0"; do
  name=${mode%%:*}; rest=${mode#*:}; size=${rest%%:*}; dens=${rest#*:}
  if [ "$name" = small ]; then adb shell wm size $size; adb shell wm density $dens; else adb shell wm size reset; adb shell wm density reset; adb shell settings put system accelerometer_rotation 0; adb shell settings put system user_rotation 1; fi
  adb shell am force-stop $PKG; adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 5
  W=$(adb shell wm size | grep -oE '[0-9]+x[0-9]+' | tail -1); echo "scroll test $name $W"
  shot scroll-$name-top
  for i in 1 2 3 4 5 6 7 8; do adb shell input swipe 300 700 300 100 200; done; sleep 1; shot scroll-$name-bottom
  dump; python3 - $name <<'PY' >> $OUT/scroll-result.txt
import sys,re,xml.etree.ElementTree as ET
nodes=[n for n in ET.parse('out/ui.xml').iter('node')]
txt=[(n.get('text') or '') for n in nodes]
last=[n for n in nodes if 'overlay refresh' in (n.get('text') or '').lower()]
scr=[n for n in nodes if n.get('scrollable')=='true']
print(sys.argv[1],'last button visible:',bool(last),'bounds:',last[0].get('bounds') if last else None)
PY
done
adb shell settings put system user_rotation 0; adb shell wm size reset; adb shell wm density reset
cat $OUT/scroll-result.txt; grep -q "last button visible: True" $OUT/scroll-result.txt && ! grep -q "visible: False" $OUT/scroll-result.txt || echo "scroll:last button not reachable" >> $OUT/problems.txt
adb logcat -d > $OUT/logcat.txt
grep -E "FATAL EXCEPTION|ANR in group.aethon" $OUT/logcat.txt > $OUT/crashes.txt
cat $OUT/overlay-window.txt $OUT/service-count.txt $OUT/service-count-after.txt $OUT/crashes.txt $OUT/problems.txt 2>/dev/null
[ -s $OUT/crashes.txt ] && exit 2
[ -s $OUT/problems.txt ] && exit 3
exit 0
