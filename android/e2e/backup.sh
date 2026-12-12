#!/bin/bash
# capture-ids: android-ui
#
# The settings file, proved by the trip it exists for: save, uninstall, reinstall, restore.
#
# The point is not that two buttons exist. It is that a person who takes the next release - which cannot install over
# the one they have, because it is signed with a new key - can get their settings back afterwards. So this script does
# the whole journey on one phone: it sets a known set of choices, saves them through Android's own file picker, removes
# the app entirely, installs it again, restores from the file, and then checks every value came back.
#
# Permissions are deliberately not part of this. Android ties a grant to the installed package, so a reinstall asks
# again; that is the expected behaviour and the restore screen says so. The script sets the first-open flag after the
# reinstall only so it can reach Settings - the permission chain has its own capture.
set -u
PKG=group.aethon.overdrive
OUT=$PWD/out; mkdir -p $OUT
LOG=$OUT/backup.txt; : > $LOG
say(){ echo "$@" | tee -a $LOG; }
fail(){ say "FAIL $1"; echo "backup:$1" >> $OUT/problems.txt; exit 1; }

APK=android/app/build/outputs/apk/debug/app-debug.apk
[ -f "$APK" ] || fail "there is no build to test: $APK is missing"

dump(){ adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml $OUT/ui.xml >/dev/null 2>&1; }
node_of(){ python3 - "$OUT/ui.xml" "$1" <<'PY'
import sys,re,xml.etree.ElementTree as ET
want=sys.argv[2]
for n in ET.parse(sys.argv[1]).iter('node'):
    if (n.get('resource-id') or '').rsplit('/',1)[-1]==want:
        print(n.get('text') or ''); print(n.get('bounds') or ''); break
PY
}
tap_id(){ dump; local b; b=$(node_of "$1" | sed -n '2p')
  if [ -z "$b" ]; then echo "::error::no control with id $1" | tee -a $LOG; echo "missing:$1" >> $OUT/problems.txt; return 1; fi
  local x y; read x y <<< "$(python3 -c "import re,sys;b=list(map(int,re.findall(r'\d+',sys.argv[1])));print((b[0]+b[2])//2,(b[1]+b[3])//2)" "$b")"
  adb shell input tap $x $y; }
# Android's own screens are found by their words, because their resource ids are Android's and change between versions.
tap_text(){ local want="$1"; dump
  local c; c=$(python3 - "$OUT/ui.xml" "$want" <<'PY'
import sys,re,xml.etree.ElementTree as ET
want=sys.argv[2].strip().lower()
for n in ET.parse(sys.argv[1]).iter('node'):
    if (n.get('text') or '').strip().lower()==want:
        b=list(map(int,re.findall(r'\d+',n.get('bounds') or '')))
        if len(b)==4: print((b[0]+b[2])//2,(b[1]+b[3])//2); break
PY
)
  [ -n "$c" ] || return 1
  adb shell input tap $c; }

prefs(){ adb shell run-as $PKG cat shared_prefs/od.xml 2>/dev/null | tr -d '\r'; }

# ---- a known set of choices, written where the app reads them ------------------------------------------------
adb uninstall $PKG >/dev/null 2>&1
adb install -r "$APK" >/dev/null 2>&1 || fail "the build would not install"
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
adb shell settings put secure immersive_mode_confirmations confirmed >/dev/null 2>&1
adb shell rm -f /sdcard/Download/redline-settings.json >/dev/null 2>&1

cat > /tmp/od-prefs-before.xml <<'X'
<?xml version='1.0' encoding='utf-8' standalone='yes' ?>
<map>
    <string name="lang">ar</string>
    <string name="theme">dark</string>
    <int name="look" value="2" />
    <string name="dash">cards</string>
    <string name="styleName">Minimal</string>
    <int name="interval" value="2000" />
    <int name="ox" value="120" />
    <int name="oy" value="260" />
    <string name="profiles">[{"name":"Night","style":"Minimal","interval":2000}]</string>
    <boolean name="permChainDone" value="true" />
    <boolean name="asked_notif" value="true" />
</map>
X
adb push /tmp/od-prefs-before.xml /data/local/tmp/od-prefs-before.xml >/dev/null 2>&1
adb shell "run-as $PKG sh -c 'mkdir -p shared_prefs && cp /data/local/tmp/od-prefs-before.xml shared_prefs/od.xml'" >/dev/null 2>&1
BEFORE=$(prefs)
case "$BEFORE" in *'name="styleName">Minimal'*) say "PASS the phone holds a known set of choices to carry" ;;
  *) fail "the choices did not take, so there is nothing to carry and this test would prove nothing" ;; esac

# ---- save them through the picker --------------------------------------------------------------------------
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 6
# A launch that crashed leaves the launcher in front and no ids at all, which reads as "no Settings destination". Say
# which it was, because the two have nothing in common and the first run of this test confused them.
if adb shell pidof $PKG >/dev/null 2>&1; then :; else adb logcat -d -s AndroidRuntime:E > $OUT/backup-crash.txt 2>&1; fail "the app is not running after launch, so this is a crash and not a missing button"; fi
# With the chips look the destinations are a horizontally scrolling strip, and Settings is the last of eight, so it is
# off the right edge and uiautomator does not report a node that is not on screen. Swipe the strip until it appears,
# using the first chip's own y so this does not depend on a guessed coordinate.
found=""
for i in 1 2 3 4 5; do
  dump
  if [ -n "$(node_of tab_set | sed -n '2p')" ]; then found=1; break; fi
  y=$(node_of tab_mon | sed -n '2p' | python3 -c "import re,sys;b=list(map(int,re.findall(r'[0-9]+',sys.stdin.read())));print((b[1]+b[3])//2 if len(b)==4 else 300)")
  adb shell input swipe 950 $y 150 $y 250
  sleep 1
done
[ -n "$found" ] || fail "there is no Settings destination on screen, even after scrolling the destination strip"
tap_id tab_set || fail "Settings is on screen but could not be tapped"
sleep 2
adb exec-out screencap -p > $OUT/backup-settings.png
tap_id set_backup_save || fail "Settings has no 'save my settings' row"
sleep 3
W=$(adb shell dumpsys window 2>/dev/null | tr -d '\r' | grep -E 'mCurrentFocus' | head -1)
say "after tapping save, the window in front is: $W"
adb exec-out screencap -p > $OUT/backup-picker.png
# Android's save dialog opens on a location. Downloads is the one place the test can read back afterwards.
tap_text "Downloads" || tap_text "downloads" || say "no Downloads entry in the picker, taking the default location"
sleep 2
tap_text "Save" || tap_text "SAVE" || tap_text "save" || fail "the save dialog offered no button to save with"
sleep 3
adb shell ls -l /sdcard/Download/redline-settings.json 2>&1 | tee -a $LOG
adb pull /sdcard/Download/redline-settings.json $OUT/redline-settings.json >/dev/null 2>&1
[ -s $OUT/redline-settings.json ] || fail "no settings file was written to Downloads, so the save did not happen"
say "PASS the settings were saved to a file the person keeps"
grep -q '"styleName"' $OUT/redline-settings.json && say "PASS the file carries the choices, not a summary: $(head -c 200 $OUT/redline-settings.json)"
grep -q '"updateFeed"' $OUT/redline-settings.json && fail "the file carries the update feed address, which is a test hook and not a setting"
say "PASS the file leaves out the update feed address"

# ---- take the app away entirely ----------------------------------------------------------------------------
adb uninstall $PKG >/dev/null 2>&1 || fail "the app would not uninstall, so the reinstall half cannot be tested"
adb install -r "$APK" >/dev/null 2>&1 || fail "the build would not install again"
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
GONE=$(prefs)
case "$GONE" in *'name="styleName"'*) fail "the settings survived an uninstall, which cannot happen: the test is measuring nothing" ;;
  *) say "PASS the uninstall really did take the settings, so the restore has something to prove" ;; esac
# Only so the script can reach Settings: a fresh install asks for permissions first, and that screen is not what this
# capture is about. Everything else stays as a fresh install leaves it.
adb shell "run-as $PKG sh -c 'mkdir -p shared_prefs && printf \"<?xml version=\\\"1.0\\\" encoding=\\\"utf-8\\\" standalone=\\\"yes\\\" ?>\n<map>\n    <boolean name=\\\"permChainDone\\\" value=\\\"true\\\" />\n    <boolean name=\\\"asked_notif\\\" value=\\\"true\\\" />\n</map>\n\" > shared_prefs/od.xml'" >/dev/null 2>&1

# ---- and put them back -------------------------------------------------------------------------------------
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 5
tap_id tab_set || fail "Settings could not be opened after the reinstall"
sleep 2
tap_id set_backup_restore || fail "Settings has no 'restore my settings' row"
sleep 3
tap_text "redline-settings.json" || say "the file was not listed; the picker opened somewhere else"
sleep 2
tap_text "Open" || tap_text "OPEN" || say "no Open button appeared, the file tap may have been enough"
sleep 6
AFTER=$(prefs)
for want in 'name="lang">ar' 'name="theme">dark' 'name="look">2' 'name="dash">cards' 'name="styleName">Minimal' 'name="interval" value="2000"' 'name="ox" value="120' 'name="oy" value="260' 'Night'; do
  case "$AFTER" in *"$want"*) say "PASS restored: $want" ;; *) fail "the restore lost $want" ;; esac
done
say "PASS every saved choice came back after a full uninstall and reinstall"
adb exec-out screencap -p > $OUT/backup-restored.png

# The app must come back in the restored language and look, not merely store them.
dump
if grep -q "الإعدادات\|المراقبة" $OUT/ui.xml; then say "PASS the app came back in the language that was restored"
else fail "the settings are back but the screen is not in the restored language"; fi

say "BACKUP PASS: settings save to a file the person keeps, survive an uninstall, and come back with the app in the state they describe"
exit 0
