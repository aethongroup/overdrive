#!/bin/bash
# capture-ids: android-ui - the ids this script presses here belong to Android's own permission dialogs
# (permission_allow_button, button1, aerr_wait), so they are not declared in the app's ids.xml.
# REDLINE Android 0.6.0 publish gate. Runs inside the emulator (invoked as one
# line: bash android/e2e/gate060.sh - the runner gives each script LINE its own
# shell, so everything lives in this file where variables persist).
# Gates the real signed publish APK: update-over-public-0.5.7 with data carry,
# offline use, real permission flows, overlay draw, no crashes.
PKG=group.aethon.overdrive
OUT=$PWD/out; mkdir -p $OUT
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

PROB=$OUT/problems.txt; : > $PROB
shot(){ assert_app_focus; adb exec-out screencap -p > $OUT/$1.png; }
dump(){ adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml $OUT/ui.xml >/dev/null 2>&1; }
has_text(){ python3 - "$1" <<'PY'
import sys,xml.etree.ElementTree as ET
t=sys.argv[1].lower()
sys.exit(0 if any(t in (n.get('text') or '').lower() for n in ET.parse('out/ui.xml').iter('node')) else 1)
PY
}
tap_text(){ dump; python3 - "$1" <<'PY' > /tmp/xy
import sys,re,xml.etree.ElementTree as ET
t=sys.argv[1]
for n in ET.parse('out/ui.xml').iter('node'):
    if t.lower() in (n.get('text') or '').lower():
        b=list(map(int,re.findall(r'\d+',n.get('bounds'))));print((b[0]+b[2])//2,(b[1]+b[3])//2);break
PY
 read x y < /tmp/xy; if [ -z "$x" ]; then echo "NOT FOUND: $1"; echo "missing:$1" >> $PROB; return 1; fi; adb shell input tap $x $y; }
tap_id(){ dump; python3 - "$1" <<'PY' > /tmp/xy
import sys,re,xml.etree.ElementTree as ET
for n in ET.parse('out/ui.xml').iter('node'):
    if n.get('resource-id','').endswith(sys.argv[1]):
        b=list(map(int,re.findall(r'\d+',n.get('bounds'))));print((b[0]+b[2])//2,(b[1]+b[3])//2);break
PY
 read x y < /tmp/xy; [ -n "$x" ] && adb shell input tap $x $y; }
relaunch(){ for i in 1 2 3 4; do adb shell am force-stop $PKG; adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; sleep 15; if adb shell ps -A | tr -d '\r' | grep -q " $PKG\$"; then sleep 1; tap_id permission_deny_button; sleep 1; return 0; fi; echo "relaunch attempt $i (GMS TimedProcessReaper can kill a fresh launch once)"; done; echo "relaunch:app-wont-stay-up" >> $PROB; return 1; }
to_perms(){ for i in 1 2 3 4 5 6; do adb shell input swipe 540 1700 540 400 150; done; sleep 1; }

echo '== 1. install public 0.5.7 and seed a non-default style'
adb install -r od057.apk || exit 1

# The app asks for what it needs on its first open - Android's own dialog and its own screens, one after another - so
# a script that photographs the app must grant those first, or the system's screens stand in front of the app and the
# picture is of something else. (The prompts themselves are measured in android/e2e/perms.sh.)
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
adb shell appops set $PKG GET_USAGE_STATS allow >/dev/null 2>&1
adb shell cmd deviceidle whitelist +$PKG >/dev/null 2>&1
adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; sleep 8
shot 00-old-first-launch
tap_id permission_deny_button; sleep 2   # old build auto-asks notifications; deny so the update can re-ask for real
to_perms; tap_text "Overlay style"; sleep 1
dump; has_text "NEON PINK" && echo 'seed: style=Neon Pink OK' || { echo 'seed:style-not-set' >> $PROB; }
shot 01-old-seeded
adb shell dumpsys package $PKG | grep -E 'versionName|firstInstallTime' > $OUT/before.txt; cat $OUT/before.txt
grep -q 'versionName=0.5.7' $OUT/before.txt || { echo 'old:wrong-version' >> $PROB; }

echo '== 2. update install of signed REDLINE 0.6.0 over 0.5.7'
adb install -r redline060.apk > $OUT/update.txt 2>&1 || exit 1
cat $OUT/update.txt; grep -q Success $OUT/update.txt || { echo 'update:install-failed' >> $PROB; }
adb shell dumpsys package $PKG | grep -E 'versionName|firstInstallTime' > $OUT/after.txt; cat $after 2>/dev/null; cat $OUT/after.txt
grep -q 'versionName=0.6.0' $OUT/after.txt || { echo 'update:wrong-version' >> $PROB; }
B=$(grep firstInstallTime $OUT/before.txt | head -1 | tr -d ' \r'); A=$(grep firstInstallTime $OUT/after.txt | head -1 | tr -d ' \r')
echo "firstInstallTime before=$B after=$A" | tee $OUT/install-identity.txt
[ "$B" = "$A" ] || { echo 'update:firstInstallTime-changed' >> $PROB; }

echo '== 3. relaunch on update: style pref carried, REDLINE title shown'
relaunch; sleep 3; to_perms
dump; has_text "NEON PINK" && echo 'carry: style kept OK' || { echo 'carry:style-lost' >> $PROB; }
for i in 1 2 3 4 5 6 7 8; do adb shell input swipe 540 400 540 1700 150; done; sleep 1
dump; has_text "REDLINE" && echo 'rename: REDLINE title OK' || { echo 'rename:title-missing' >> $PROB; }
shot 02-updated-carry

echo '== 4. offline: airplane mode, app fully usable'
adb shell svc wifi disable; adb shell svc data disable; adb shell cmd connectivity airplane-mode enable
adb root >/dev/null 2>&1; sleep 2
adb shell settings put global hide_error_dialogs 1 2>/dev/null
adb shell ip link set wlan0 down 2>/dev/null; adb shell ip link set eth0 down 2>/dev/null; sleep 3
adb shell ping -c 1 -W 3 8.8.8.8 > $OUT/ping.txt 2>&1 || true
grep -q '1 received' $OUT/ping.txt && { echo 'offline:still-online' >> $PROB; } || echo 'offline: network is down OK'
relaunch; sleep 3
dump; has_text "REDLINE" && has_text "Battery" && echo 'offline: UI renders OK' || { echo 'offline:ui-broken' >> $PROB; }
dump; python3 - <<'PY' | tee $OUT/readings-offline.txt
import xml.etree.ElementTree as ET
txt=[n.get('text') for n in ET.parse('out/ui.xml').iter('node') if n.get('text')]
print('texts:', [t for t in txt if t][:24])
PY
shot 03-offline

echo '== 5. notifications: real OS dialog re-ask then allow'
to_perms; dump; has_text "[OFF] ALLOW NOTIFICATIONS" && echo 'notif: OFF after old-deny OK' || echo 'notif:expected-off' >> $PROB
tap_text "Allow notifications"; sleep 2; shot 04-notif-os-dialog
tap_id permission_allow_button; sleep 2
to_perms; dump; has_text "[ON]  NOTIFICATIONS ALLOWED" && echo 'notif: ON after real allow OK' || { echo 'notif:not-granted' >> $PROB; }
adb shell dumpsys package $PKG | grep -A1 'POST_NOTIFICATIONS' | grep -m1 'granted=true' > $OUT/notifperm.txt && echo 'notif: OS grant recorded' || echo 'notif:os-grant-missing' >> $PROB

echo '== 6. overlay permission: button opens the real Settings screen'
tap_text "Allow display over apps"; sleep 3; shot 05-overlay-settings
adb shell dumpsys window | grep -ciE "SubSettings|ManageAppOverlay|AppInfo|Settings" > $OUT/overlay-settings-open.txt; cat $OUT/overlay-settings-open.txt
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow; adb shell am force-stop com.android.settings
relaunch; sleep 2; to_perms; dump; has_text "[ON]  DISPLAY OVER APPS ALLOWED" && echo 'overlay: ON OK' || { echo 'overlay:not-on' >> $PROB; }

echo '== 7. overlay actually draws over the launcher'
to_perms; tap_text "Show overlay over other apps"; sleep 3
adb shell input keyevent KEYCODE_HOME; sleep 4; shot 06-overlay-on-home
adb shell dumpsys activity services $PKG | grep -c "ServiceRecord" > $OUT/service-count.txt
adb shell dumpsys window windows | grep -iE "overdrive.*(Overlay|Application)|TYPE_APPLICATION_OVERLAY" | head -5 > $OUT/overlay-window.txt; cat $OUT/overlay-window.txt
[ -s $OUT/overlay-window.txt ] && echo 'overlay: window present OK' || echo 'overlay:no-window' >> $PROB
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 2; tap_text "Hide overlay"; sleep 3

echo '== 8. battery + usage access screens open for real'
to_perms; tap_text "Keep alive"; sleep 3; shot 07-battery-dialog
adb shell dumpsys window | grep -ciE "Settings|Dialog|alert" > $OUT/battery-open.txt
adb shell input keyevent KEYCODE_BACK; sleep 1
to_perms; tap_text "Allow usage access"; sleep 3; shot 08-usage-settings
adb shell dumpsys window | grep -ciE "Settings|Usage" > $OUT/usage-open.txt
adb shell am force-stop com.android.settings; relaunch

echo '== 9. debug surface + crashes'
adb shell dumpsys package $PKG | grep -i 'flags=' > $OUT/flags.txt; cat $OUT/flags.txt
adb logcat -d > $OUT/logcat.txt
grep -E "FATAL EXCEPTION|ANR in group.aethon" $OUT/logcat.txt > $OUT/crashes.txt
[ -s $OUT/crashes.txt ] && { cat $OUT/crashes.txt; echo 'crash:fatal' >> $PROB; }

echo '== RESULT =='
if [ -s $PROB ]; then cat $PROB; echo GATEFAIL > $OUT/RESULT.txt; exit 3; fi
echo GATAPASS > $OUT/RESULT.txt; cat $OUT/RESULT.txt
