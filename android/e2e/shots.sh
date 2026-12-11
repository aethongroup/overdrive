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
# Android's "Viewing full screen" hint sits over the top of the app the first time it goes immersive, which is exactly
# where the fixed bar is. It is a system overlay, not part of the app, and a frame of it proves nothing about the app,
# so the confirmation is pre-set and the hint never appears.
adb shell settings put secure immersive_mode_confirmations confirmed >/dev/null 2>&1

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
# The first text field on the page, found by class rather than by its words, so it works in any language. Used for the
# one thing the keyboard proves: that the bar above it does not move when the window resizes.
tap_field(){ dump; local x y
  read x y <<< "$(python3 - "$OUT/ui.xml" <<'PY'
import sys,re,xml.etree.ElementTree as ET
for n in ET.parse(sys.argv[1]).iter('node'):
    if 'EditText' in (n.get('class') or ''):
        b=list(map(int,re.findall(r'\d+',n.get('bounds') or '')))
        if len(b)==4: print((b[0]+b[2])//2,(b[1]+b[3])//2); break
PY
)"
  if [ -z "$x" ]; then echo ":: no text field on this page" | tee -a $OUT/shots.txt; return 1; fi
  adb shell input tap $x $y; }

shot(){ adb exec-out screencap -p > $OUT/$1.png; echo "$1 $(wc -c < $OUT/$1.png) bytes" | tee -a $OUT/shots.txt; }
# A png and the raw beside it, for the frames that have to be compared rather than just looked at.
shotraw(){ adb exec-out screencap -p > $OUT/$1.png; adb exec-out screencap > $OUT/$1.raw; echo "$1 $(wc -c < $OUT/$1.png) bytes" | tee -a $OUT/shots.txt; }

# The prefs the app reads on start: language and theme. Written through the app's own files so no picker is driven.
setprefs(){
  adb shell am force-stop $PKG
  printf '<?xml version="1.0" encoding="utf-8" standalone="yes" ?>\n<map>\n    <string name="lang">%s</string>\n    <string name="theme">%s</string>\n    <boolean name="permChainDone" value="true" />\n    <boolean name="asked_notif" value="true" />\n</map>\n' "$1" "$2" > /tmp/od-prefs.xml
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
      echo ":: $tag done" | tee -a $OUT/shots.txt $OUT/frames.txt
      # Two behaviours the bar has to survive, photographed once, in the pass he will actually look at.
      if [ "$tag" = "360x800-light-ar" ]; then
        # 1. A slot with no reading keeps its place and says so. Airplane mode takes the network away, so the traffic
        #    slot is the one that has nothing to report; the other three must stay exactly where they were.
        adb shell cmd connectivity airplane-mode enable >/dev/null 2>&1; sleep 3
        adb shell am force-stop $PKG; adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 4
        shot "s-dash-no-network"
        adb shell cmd connectivity airplane-mode disable >/dev/null 2>&1; sleep 2
        # 2. The keyboard must not move the bar. Same screen, with the window resized by the keyboard, and the top band
        #    of the two frames compared: if the bar moved, that band differs and the run says so.
        tap_id tab_prof >/dev/null 2>&1; sleep 2
        shotraw "s-kb-before"
        if tap_field; then sleep 2; shotraw "s-kb-up"
          d=$(python3 android/e2e/pixels.py $OUT/s-kb-before.raw $OUT/s-kb-up.raw 0 0 1080 420)
          if awk -v d="$d" 'BEGIN{exit !(d<=0.02)}'; then echo "PASS the fixed bar did not move when the keyboard came up (top band differs by $d)" | tee -a $OUT/shots.txt $OUT/frames.txt
          else echo "FAIL the bar moved or the top of the screen changed when the keyboard came up (top band differs by $d)" | tee -a $OUT/shots.txt $OUT/frames.txt; echo "bar:moved-with-keyboard" >> $OUT/problems.txt; fi
          adb shell input keyevent KEYCODE_BACK >/dev/null 2>&1; sleep 1
        else echo "NOT RUN the keyboard check: no text field on that page" | tee -a $OUT/shots.txt; fi
      fi
    done
  done
done
adb shell wm size reset >/dev/null 2>&1; adb shell wm density reset >/dev/null 2>&1
cat $OUT/shots.txt
# A picture run that photographed the wrong screen must not report success: the taps that missed are in problems.txt and
# this makes them fail the job, the same rule run.sh follows.
if [ -s $OUT/problems.txt ]; then echo "::error::this run has problems, so its frames are not evidence: $(tr '\n' ' ' < $OUT/problems.txt)"; exit 1; fi
echo "SHOTS PASS: every destination photographed at both widths, both themes, both languages"
