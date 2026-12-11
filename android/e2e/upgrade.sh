#!/bin/bash
# Install-over-install: the acceptance test for a signed build.
#
# The property that matters is not "it installs". It is "it installs over the previous one and the person's settings are
# still there". This script proves exactly that, and it can prove it on an emulator: a build installed, a setting
# changed, a second build installed over it with no uninstall in between, and the setting still present afterwards.
#
# What it cannot prove is the one-time hop from a build signed by a runner's throwaway debug key. That hop needs one
# uninstall, on the phone, once. Do not let that half stop this half.
#
# usage: upgrade.sh [OLD.apk] [NEW.apk]      (both default to the debug build, so the harness can be exercised before a
#                                             release key exists: two builds of the same tree carry the same signature
#                                             when they are built on the same machine.)
set -u
PKG=group.aethon.overdrive
OUT=$PWD/out; mkdir -p $OUT
LOG=$OUT/upgrade.txt; : > $LOG
OLD=${1:-android/app/build/outputs/apk/debug/app-debug.apk}
NEW=${2:-$OLD}
say(){ echo "$@" | tee -a $LOG; }
fail(){ say "FAIL $1"; echo "upgrade:$1" >> $OUT/problems.txt; exit 1; }

[ -f "$OLD" ] || fail "no APK at $OLD"
[ -f "$NEW" ] || fail "no APK at $NEW"
say "old build: $OLD"
say "new build: $NEW"

# A clean phone, so a leftover install cannot make this pass.
adb uninstall $PKG >/dev/null 2>&1
adb install -r "$OLD" >/dev/null 2>&1 || fail "the first build would not install on a clean phone"
say "PASS the first build installed on a clean phone"

# A person's settings, written where the app reads them. This is the file, not the picker: the test is about the storage
# surviving an install, and driving the picker would make a failure ambiguous between the picker and the upgrade.
cat > /tmp/od-prefs.xml <<'X'
<?xml version="1.0" encoding="utf-8" standalone="yes" ?>
<map>
    <string name="lang">ar</string>
    <string name="theme">dark</string>
    <string name="styleName">Minimal</string>
    <boolean name="permChainDone" value="true" />
    <boolean name="asked_notif" value="true" />
</map>
X
adb push /tmp/od-prefs.xml /data/local/tmp/od-prefs.xml >/dev/null 2>&1
adb shell "run-as $PKG sh -c 'mkdir -p shared_prefs && cp /data/local/tmp/od-prefs.xml shared_prefs/od.xml'" >/dev/null 2>&1
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 4
BEFORE=$(adb shell run-as $PKG cat shared_prefs/od.xml 2>/dev/null | tr -d '\r')
case "$BEFORE" in *'name="lang">ar'*) say "PASS the settings were written and the app started with them" ;; *) fail "the settings did not take before the upgrade, so the test cannot say anything" ;; esac
adb exec-out screencap -p > $OUT/upgrade-before.png

# The upgrade itself: -r replaces, and no uninstall anywhere between the two installs.
adb install -r "$NEW" >/dev/null 2>&1 || fail "the second build would not install over the first: that is the whole property, and it failed"
say "PASS the second build installed over the first with no uninstall"

AFTER=$(adb shell run-as $PKG cat shared_prefs/od.xml 2>/dev/null | tr -d '\r')
[ "$BEFORE" = "$AFTER" ] || fail "the settings changed across the upgrade"
say "PASS every setting survived the upgrade, byte for byte"

adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 4
adb exec-out screencap -p > $OUT/upgrade-after.png
NOW=$(adb shell run-as $PKG cat shared_prefs/od.xml 2>/dev/null | tr -d '\r')
case "$NOW" in *'name="lang">ar'*) say "PASS the app still opens in the language that was chosen before the upgrade" ;; *) fail "the app lost its language across the upgrade" ;; esac
case "$NOW" in *'name="permChainDone" value="true"'*) say "PASS the first-open permission chain did not come back after the upgrade" ;; *) fail "the permission chain came back after an upgrade: the app thinks it is a fresh install" ;; esac

say "UPGRADE PASS: installs over the previous build and keeps the person's settings"
