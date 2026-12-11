#!/bin/bash
# Design frames: the app as a whole, at the two widths he named, in both themes, Arabic first.
#
# This is a picture run, not an assertion run. run.sh proves things; this only takes the photographs the direction has
# to be judged from. What it has to prove is that the fixed bar really is in the same place on every destination, so
# every destination is photographed, at both widths, in both themes, in both languages.
#
# The sizes are set with one density and two widths, so the only thing that changes between the passes is the width:
# 1080x2400 at density 480 is 360x800 dp, 1170x2532 at 480 is 390x844 dp. Changing the density as well would make two
# things differ at once and a picture cannot then say which one it is showing.
set -u
PKG=group.aethon.overdrive
OUT=$PWD/out; mkdir -p $OUT
: > $OUT/shots.txt

adb install -r android/app/build/outputs/apk/debug/app-debug.apk || exit 1
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
adb shell appops set $PKG GET_USAGE_STATS allow >/dev/null 2>&1

dump(){ adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml $OUT/ui.xml >/dev/null 2>&1; }
xy_of(){ python3 - "$1" "$OUT/ui.xml" <<'PY'
import sys,re,xml.etree.ElementTree as ET
want=sys.argv[1]
for n in ET.parse(sys.argv[2]).iter('node'):
    if (n.get('resource-id') or '').rsplit('/',1)[-1]==want:
        b=list(map(int,re.findall(r'\d+',n.get('bounds') or '')))
        if len(b)==4: print((b[0]+b[2])//2,(b[1]+b[3])//2); break
PY
}
tap_id(){ dump; local x y; read x y <<< "$(xy_of "$1")"
  if [ -z "$x" ]; then echo "::error::no control with id $1, so nothing was tapped" | tee -a $OUT/shots.txt; echo "missing:$1" >> $OUT/problems.txt; return 1; fi
  adb shell input tap $x $y; }

shot(){ adb exec-out screencap -p > $OUT/$1.png; echo "$1 $(wc -c < $OUT/$1.png) bytes" | tee -a $OUT/shots.txt; }

# The prefs the app reads on start: language and theme. Written through the app's own files so no picker is driven.
setprefs(){
  adb shell am force-stop $PKG
  printf '<?xml version="1.0" encoding="utf-8" standalone="yes" ?>\n<map>\n    <string name="lang">%s</string>\n    <string name="theme">%s</string>\n</map>\n' "$1" "$2" > /tmp/od-prefs.xml
  adb push /tmp/od-prefs.xml /data/local/tmp/od-prefs.xml >/dev/null 2>&1
  adb shell "run-as $PKG sh -c 'mkdir -p shared_prefs && cp /data/local/tmp/od-prefs.xml shared_prefs/od.xml'" >/dev/null 2>&1
  adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 4
}

for size in "1080x2400 360x800" "1170x2532 390x844"; do
  set -- $size
  adb shell wm size "$1" >/dev/null 2>&1; adb shell wm density 480 >/dev/null 2>&1; sleep 2
  for theme in light dark; do
    for lang in ar en; do
      tag="$2-$theme-$lang"
      setprefs "$lang" "$theme"
      tap_id tab_mon >/dev/null 2>&1; sleep 1
      shot "s-$tag-mon"
      tap_id tab_ctl >/dev/null 2>&1 && sleep 2 && shot "s-$tag-ctl"
      tap_id tab_fps >/dev/null 2>&1 && sleep 2 && shot "s-$tag-fps"
      tap_id tab_prof >/dev/null 2>&1 && sleep 2 && shot "s-$tag-prof"
      tap_id tab_set >/dev/null 2>&1 && sleep 2 && shot "s-$tag-set"
      echo ":: $tag done" | tee -a $OUT/shots.txt
    done
  done
done
adb shell wm size reset >/dev/null 2>&1; adb shell wm density reset >/dev/null 2>&1
cat $OUT/shots.txt
