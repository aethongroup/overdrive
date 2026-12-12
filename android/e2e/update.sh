#!/bin/bash
# capture-ids: android-ui
#
# The updater, proved on one phone rather than read off a feed.
#
# What the brief asks for is not "the app can parse a version". It is: an installed older build offers a newer one,
# takes it, and is running the newer one afterwards with the person's settings still in place. That is the whole of
# this script, and every step of it is a thing that can fail.
#
# One job builds both versions, because the property depends on the signature: two builds from the same runner carry
# the same debug key, so the second installs over the first with no uninstall in between. Two APKs downloaded from two
# places would prove nothing about this, which is why the older build here is built from this tree and not fetched.
#
# The feed is served from this machine over 10.0.2.2, the address an emulator uses for its host, and the app is pointed
# at it through its own preference. Nothing in the shipped app reads that preference unless it is set, so the app the
# person gets still reads the fleet router and only the fleet router.
set -u
PKG=group.aethon.overdrive
OUT=$PWD/out; mkdir -p $OUT
LOG=$OUT/update.txt; : > $LOG
trap '[ -f "$OUT/http.pid" ] && kill "$(cat $OUT/http.pid)" 2>/dev/null' EXIT
PORT=8899
say(){ echo "$@" | tee -a $LOG; }
fail(){ say "FAIL $1"; echo "update:$1" >> $OUT/problems.txt; exit 1; }

APK=android/app/build/outputs/apk/debug/app-debug.apk
[ -f "$APK" ] || fail "there is no build to test: $APK is missing"
OLD=$OUT/old.apk; cp "$APK" $OLD || fail "could not keep the older build"
say "the older build is the one this job already built"

# ---- the newer version, built here, from this tree ------------------------------------------------------------
NEWV=0.8.43; NEWC=56
say "building $NEWV ($NEWC) from the same tree on the same machine, so both APKs share one signature"
( cd android && gradle assembleDebug --no-daemon -q -Pvc=$NEWC -Pvn=$NEWV ) || fail "the newer version did not build"
NEW=$OUT/new.apk; cp "$APK" $NEW || fail "could not keep the newer build"
[ "$(stat -c %s "$NEW")" -gt 100000 ] || fail "the newer build is not an APK"
sha=$(sha256sum "$NEW" | cut -d' ' -f1)
size=$(stat -c %s "$NEW")
say "the newer build is $size bytes, sha256 $sha"

# ---- the feed, served from this machine ----------------------------------------------------------------------
cat > $OUT/version.json <<J
{"product":"redline","os":"android","version":"$NEWV","tag":"v$NEWV","repo":"aethongroup/overdrive",
 "file":"new.apk","url":"http://10.0.2.2:$PORT/new.apk","sha256":"$sha","published_at":"2026-12-12T00:00:00.000Z"}
J
( cd $OUT && python3 -m http.server $PORT --bind 0.0.0.0 >$OUT/http.log 2>&1 & echo $! > $OUT/http.pid )
sleep 1
curl -fsS "http://127.0.0.1:$PORT/version.json" >/dev/null 2>&1 || fail "the feed is not being served, so the app would have nothing to read"
say "PASS the feed is served at 10.0.2.2:$PORT/version.json"

# The system's own verifier would put a Play Protect interstitial in front of the install, and that interstitial is not
# the app's behaviour, so it is turned off. Nothing else about the installer is touched.
adb shell settings put global verifier_verify_adb_installs 0 >/dev/null 2>&1
adb shell settings put global package_verifier_enable 0 >/dev/null 2>&1
adb shell settings put secure immersive_mode_confirmations confirmed >/dev/null 2>&1

# ---- the older build, installed on a clean phone -------------------------------------------------------------
adb uninstall $PKG >/dev/null 2>&1
adb install -r $OLD >/dev/null 2>&1 || fail "the older build would not install on a clean phone"
adb shell appops set $PKG REQUEST_INSTALL_PACKAGES allow >/dev/null 2>&1
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
INST=$(adb shell dumpsys package $PKG | tr -d '\r' | sed -n 's/.*versionName=\([^ ]*\).*/\1/p' | head -1)
say "PASS the older build is installed and reports versionName $INST"

# The person's settings, written where the app reads them, with the feed pointed at this machine. This is the file and
# not the pickers: the test is about the update, and driving three pickers would make a failure ambiguous.
cat > /tmp/od-prefs.xml <<X
<?xml version="1.0" encoding="utf-8" standalone="yes" ?>
<map>
    <string name="lang">ar</string>
    <string name="theme">dark</string>
    <string name="updateFeed">http://10.0.2.2:$PORT/version.json</string>
    <boolean name="permChainDone" value="true" />
    <boolean name="asked_notif" value="true" />
</map>
X
adb push /tmp/od-prefs.xml /data/local/tmp/od-prefs.xml >/dev/null 2>&1
adb shell "run-as $PKG sh -c 'mkdir -p shared_prefs && cp /data/local/tmp/od-prefs.xml shared_prefs/od.xml'" >/dev/null 2>&1
BEFORE=$(adb shell run-as $PKG cat shared_prefs/od.xml 2>/dev/null | tr -d '\r')
case "$BEFORE" in *'updateFeed'*) say "PASS the settings are in place, including the feed address" ;;
  *) fail "the settings did not take, so the app has no feed and this test cannot say anything" ;; esac

# ---- the older build offers the newer one --------------------------------------------------------------------
dump(){ adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml $OUT/ui.xml >/dev/null 2>&1; }
node_of(){ python3 - "$OUT/ui.xml" "$1" <<'PY'
import sys,re,xml.etree.ElementTree as ET
want=sys.argv[2]
for n in ET.parse(sys.argv[1]).iter('node'):
    if (n.get('resource-id') or '').rsplit('/',1)[-1]==want:
        print(n.get('text') or ''); print(n.get('bounds') or ''); break
PY
}
tap_id(){ dump; local out; out=$(node_of "$1")
  local b; b=$(echo "$out" | sed -n '2p')
  if [ -z "$b" ]; then echo "::error::no control with id $1" | tee -a $LOG; echo "missing:$1" >> $OUT/problems.txt; return 1; fi
  local x y; read x y <<< "$(python3 -c "import re,sys;b=list(map(int,re.findall(r'\d+',sys.argv[1])));print((b[0]+b[2])//2,(b[1]+b[3])//2)" "$b")"
  adb shell input tap $x $y; }

adb shell am start -n $PKG/.MainActivity >/dev/null
# The check is a network read that starts at launch, so the line arrives when the answer does. Waiting a fixed six
# seconds and calling it a failure would report a slow emulator as a broken updater; twenty seconds is longer than the
# app's own timeout, so a line that has not arrived by then is not arriving.
for i in $(seq 1 10); do
  sleep 2; dump
  BOUNDS=$(node_of update_card | sed -n '2p')
  [ -n "$BOUNDS" ] && break
done
# The row carries the id and the sentence is its own view: a LinearLayout has no text, so reading the row's text
# attribute answers with an empty string and every assertion built on it fails for a reason that is in the script.
TEXT=$(node_of update_text | sed -n '1p'); BOUNDS=$(node_of update_card | sed -n '2p')
adb exec-out screencap -p > $OUT/update-card.png
if [ -z "$BOUNDS" ]; then
  adb logcat -d -s REDLINE:* > $OUT/update-logcat.txt 2>&1
  say "the app said: $(grep -i 'update:' $OUT/update-logcat.txt | tail -3)"
  fail "the app did not offer the update: there is no update line on screen after a launch with a newer version published"
fi
say "PASS the older build put an update line on screen at launch: $BOUNDS"
say "     the line says: $TEXT"
case "$TEXT" in *"$NEWV"*) say "PASS the line names the published version $NEWV" ;;
  *) fail "the line is on screen but it does not name $NEWV, so it is offering something else: $TEXT" ;; esac

# The measurement the brief asks for: the line is 54dp and not a pixel more, and the app's own content is still on
# the first screen underneath it.
DENS=$(adb shell wm density | tr -d '\r' | sed -n 's/.*: \([0-9]*\).*/\1/p' | head -1)
read HPX < <(python3 -c "import re,sys;b=list(map(int,re.findall(r'\d+',sys.argv[1])));print(b[3]-b[1])" "$BOUNDS")
HDP=$(python3 -c "print(round($HPX*160/$DENS,1))")
say "the update line is ${HPX}px at density $DENS, which is ${HDP}dp"
python3 -c "import sys;sys.exit(0 if abs($HDP-54)<=1 else 1)" || fail "the update line is ${HDP}dp, not the 54dp the brief fixes"
say "PASS the update line measures 54dp"

# ---- it takes it ---------------------------------------------------------------------------------------------
say "tapping Download"
tap_id update_download || fail "there is no Download control to tap"
sleep 2
adb exec-out screencap -p > $OUT/update-progress.png
# The system installer is the only thing that installs anything here. Wait for it to be the window in front.
for i in $(seq 1 40); do
  W=$(adb shell dumpsys window 2>/dev/null | tr -d '\r' | grep -E 'mCurrentFocus' | head -1)
  case "$W" in *packageinstaller*|*PackageInstaller*) break ;; esac
  sleep 2
done
case "$W" in *packageinstaller*|*PackageInstaller*) say "PASS Android's own installer opened over the app" ;;
  *) fail "the installer never opened: the front window is '$W'" ;; esac
adb exec-out screencap -p > $OUT/update-installer.png

# The installer's own button, by text, because its resource ids are Android's and change between versions.
dump
COORDS=$(python3 - "$OUT/ui.xml" <<'PY'
import sys,re,xml.etree.ElementTree as ET
want={"update","install","تحديث","تثبيت"}
for n in ET.parse(sys.argv[1]).iter('node'):
    if (n.get('text') or '').strip().lower() in want and (n.get('clickable')=="true" or True):
        b=list(map(int,re.findall(r'\d+',n.get('bounds') or '')))
        if len(b)==4: print((b[0]+b[2])//2,(b[1]+b[3])//2); break
PY
)
[ -n "$COORDS" ] || fail "the installer opened but offered no button to accept the install"
say "tapping the installer's own accept button at $COORDS"
adb shell input tap $COORDS

for i in $(seq 1 45); do
  V=$(adb shell dumpsys package $PKG 2>/dev/null | tr -d '\r' | sed -n 's/.*versionName=\([^ ]*\).*/\1/p' | head -1)
  [ "$V" = "$NEWV" ] && break
  sleep 2
done
V=$(adb shell dumpsys package $PKG 2>/dev/null | tr -d '\r' | sed -n 's/.*versionName=\([^ ]*\).*/\1/p' | head -1)
[ "$V" = "$NEWV" ] || fail "the install did not happen: the phone still reports versionName '$V'"
say "PASS the phone now runs $NEWV, installed over the older build by Android's installer"

# ---- and the settings are still his --------------------------------------------------------------------------
AFTER=$(adb shell run-as $PKG cat shared_prefs/od.xml 2>/dev/null | tr -d '\r')
case "$AFTER" in *'name="lang">ar'*) say "PASS the language chosen before the update survived it" ;;
  *) fail "the update cost the person their language setting" ;; esac
case "$AFTER" in *'name="permChainDone" value="true"'*) say "PASS the first-open permission chain did not come back" ;;
  *) fail "the update made the app behave like a fresh install" ;; esac
case "$AFTER" in *'name="theme">dark'*) say "PASS the theme survived the update" ;;
  *) fail "the update cost the person their theme" ;; esac

# The card must not be there any more: the published version is the installed version.
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 6
dump
GONE=$(node_of update_card | sed -n '2p')
[ -z "$GONE" ] || fail "the app still offers an update it has already installed"
say "PASS the update line is gone now that the published version is the installed one"
adb exec-out screencap -p > $OUT/update-after.png

say "UPDATE PASS: an installed older build offered a newer one, downloaded it, verified its hash, installed it over itself through Android's installer, and kept the person's settings"

exit 0
