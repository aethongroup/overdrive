#!/bin/bash
# Runs inside the emulator. Drives every screen and button, saves screenshots to out/, fails on crash.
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
    # The notification shade or status bar got pulled open by a gesture. Collapsing it is what a person does, and it
    # answers no prompt and grants nothing; a permission dialog or any other window is NOT recovered from here.
    *NotificationShade*|*StatusBar*)
      adb shell cmd statusbar collapse >/dev/null 2>&1; sleep 1
      f=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')
      case "$f" in *group.aethon.overdrive*) echo ":: the shade was open; collapsed it and the app is back in front"; return 0 ;; esac ;;
  esac
  echo "::error::refusing to photograph: the app is not in front ($f)"
  # Name the failure before leaving: on 10 Dec the run stopped here with only "the launcher has the focus", which
  # cannot tell a crashed app from a slow one. Save what can, and say whether the process exists.
  mkdir -p "$OUT"
  local pid; pid=$(adb shell pidof group.aethon.overdrive 2>/dev/null | tr -d '\r')
  if [ -n "$pid" ]; then echo "::error::the app process EXISTS (pid $pid) but does not have the focus: it is running and not in front"; echo "process: exists pid=$pid" > "$OUT/focus-failure.txt"
  else echo "::error::the app process DOES NOT EXIST: it started and died, or never started"; echo "process: absent" > "$OUT/focus-failure.txt"; fi
  # Only what names a crash or a hang of this app, 40 lines at most: the rest of the log is not needed to tell the two
  # apart and is not put in the artifact.
  adb logcat -d 2>/dev/null | grep -aE 'FATAL EXCEPTION|ANR in group.aethon.overdrive|Process: group.aethon.overdrive' | head -40 > "$OUT/focus-failure-crash.txt"
  adb shell dumpsys window 2>/dev/null | grep -aE 'mCurrentFocus|mFocusedApp|mFocusedWindow' > "$OUT/focus-failure-window.txt"
  adb exec-out screencap -p > "$OUT/focus-failure-screen.png" 2>/dev/null
  head -5 "$OUT/focus-failure-crash.txt"
  exit 1
}

adb install -r android/app/build/outputs/apk/debug/app-debug.apk || exit 1

# The app asks for what it needs on its first open - Android's own dialog and its own screens, one after another - so
# a script that photographs the app must grant those first, or the system's screens stand in front of the app and the
# picture is of something else. (The prompts themselves are measured in android/e2e/perms.sh.)
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
adb shell appops set $PKG GET_USAGE_STATS allow >/dev/null 2>&1
adb shell cmd deviceidle whitelist +$PKG >/dev/null 2>&1
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS
adb logcat -c
# Every frame carries its own record: what had the focus when it was taken, and how many swipes the script had made by
# then. Two "defects" on 9 Dec were the photograph rather than the app - a card that had scrolled off the top was read
# as a missing card, and two frames of the same scroll were read as top and bottom - so the frame and the state it was
# taken in are written down together from now on.
SWIPES=0
stamp(){ echo "$1 focus=[$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')] swipes=$SWIPES" >> "$OUT/frames.txt"; }
shot(){ assert_app_focus; adb exec-out screencap -p > $OUT/$1.png; stamp "$1 $(wc -c < $OUT/$1.png) bytes"; }
# The overlay is the one frame where the app must NOT be in front: it exists to sit over another app. shot() refuses
# to photograph anything but the app, so every overlay frame in this script failed the moment HOME was pressed - which
# is why the product's whole point had never been seen in a picture. The assertion that matters here is the opposite
# one: something else has the focus, and a window of this package is still on the screen.
# The overlay's own window: owned by this app AND of type APPLICATION_OVERLAY (android/e2e/overlay_windows.py, proved
# against decoys in test/android-overlay-assert.py). Neither half alone is enough: the app always has an activity
# window, and the system keeps overlay windows of its own on screen (a full-screen one was in the dump on 10 Dec
# before the overlay was ever switched on).
overlay_windows_in(){ python3 "$(dirname "${BASH_SOURCE[0]}")/overlay_windows.py" "$PKG" "$1"; }
RAWDIR=/tmp/overlay-raw; mkdir -p $RAWDIR
wait_overlay(){ local i; for i in $(seq 1 "${1:-12}"); do adb shell dumpsys window windows > "$OUT/windows-overlay-now.txt" 2>/dev/null; overlay_windows_in "$OUT/windows-overlay-now.txt" >/dev/null && { echo ":: overlay window appeared after ${i}s"; return 0; }; sleep 1; done; return 1; }
wait_overlay_gone(){ local i; for i in $(seq 1 "${1:-10}"); do adb shell dumpsys window windows > "$OUT/windows-overlay-now.txt" 2>/dev/null; overlay_windows_in "$OUT/windows-overlay-now.txt" >/dev/null || { echo ":: overlay window gone after ${i}s"; return 0; }; sleep 1; done; return 1; }
assert_overlay_present(){
  local f hit
  adb shell dumpsys window windows > "$OUT/windows-overlay-now.txt" 2>/dev/null
  f=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')
  case "$f" in
    *group.aethon.overdrive*) echo "::error::this frame is meant to show the overlay over another app, but the app itself is in front ($f)"; return 1 ;;
  esac
  hit=$(overlay_windows_in "$OUT/windows-overlay-now.txt") || { echo "::error::no overlay window owned by this app is on the screen, so the picture would be of what is behind it ($f)"; return 1; }
  OVL_FRAME=$(printf '%s\n' "$hit" | head -1 | sed 's/^frame=//')
  echo ":: overlay window present, frame $OVL_FRAME, focus $f"
}
shot_overlay(){ assert_overlay_present || return 1
  adb exec-out screencap -p > $OUT/$1.png; adb exec-out screencap > $RAWDIR/$1.raw; echo "$OVL_FRAME" > $RAWDIR/$1.frame
  stamp "$1 $(wc -c < $OUT/$1.png) bytes"; }
# The same home screen with the overlay hidden: the reference the overlay frames are compared against.
shot_home_clean(){ local f; wait_overlay_gone 10 || { echo "::error::the overlay window is still on the screen after Hide overlay"; echo "overlay:hide-did-not-remove" >> $OUT/problems.txt; return 1; }
  f=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')
  case "$f" in *group.aethon.overdrive*) echo "::error::reference frame wanted the home screen but the app is in front ($f)"; return 1 ;; esac
  adb exec-out screencap -p > $OUT/$1.png; adb exec-out screencap > $RAWDIR/$1.raw; stamp "$1 $(wc -c < $OUT/$1.png) bytes"; }
# A window in a dump can exist and draw nothing: require different pixels inside its frame than on the same screen without it.
verify_pixels(){ local n fr r
  for n in 07-overlay-on-home 08-overlay-restyled 11-overlay-after-restart 12-overlay-glass-pro 12-overlay-minimal; do
    [ -f $RAWDIR/$n.raw ] || { echo "FAIL $n: no overlay capture to compare" | tee -a $OUT/overlay.txt; echo "overlay:no-capture-$n" >> $OUT/problems.txt; continue; }
    fr=$(cat $RAWDIR/$n.frame); [ "$fr" = none ] && fr="0,120,1080,2200"
    r=$(python3 "$(dirname "${BASH_SOURCE[0]}")/pixels.py" $RAWDIR/$n.raw $RAWDIR/09-home-clean.raw $(echo "$fr" | tr ',' ' ')) && echo "PASS $n: $r of the pixels inside the overlay frame ($fr) differ from the same screen without it" | tee -a $OUT/overlay.txt \
      || { echo "FAIL $n: only $r of the pixels inside the overlay frame ($fr) differ from the clean screen - the window exists and draws nothing visible" | tee -a $OUT/overlay.txt; echo "overlay:no-pixels-$n" >> $OUT/problems.txt; }
  done; }
dump(){ adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml $OUT/ui.xml >/dev/null 2>&1; }
tap_text(){ dump; python3 - "$1" <<'PY' > /tmp/xy
import sys,re,xml.etree.ElementTree as ET
t=sys.argv[1]
for n in ET.parse(sys.argv[0] if False else '/dev/stdin' if False else __import__('os').environ.get('UI','out/ui.xml')).iter('node'):
    if t.lower() in (n.get('text') or '').lower():
        b=list(map(int,re.findall(r'\d+',n.get('bounds'))));print((b[0]+b[2])//2,(b[1]+b[3])//2);break
PY
 read x y < /tmp/xy; if [ -z "$x" ]; then echo "NOT FOUND: $1"; echo "missing:$1" >> $OUT/problems.txt; return 1; fi; adb shell input tap $x $y; }
# Tapping by the control's own id, not by its words. On 10 Dec this script looked for "Overlay style", "Overlay
# refresh" and "Show overlay" while it was sitting on the Monitor screen; all three live on the FPS tab, so every
# lookup came back empty, nothing was tapped, and the run photographed a launcher and reported it as the overlay.
xy_of(){ python3 - "$1" "$OUT/ui.xml" <<'PY'
import sys,re,xml.etree.ElementTree as ET
want=sys.argv[1]
for n in ET.parse(sys.argv[2]).iter('node'):
    if (n.get('resource-id') or '').rsplit('/',1)[-1]==want:
        b=list(map(int,re.findall(r'\d+',n.get('bounds') or '')))
        if len(b)==4: print((b[0]+b[2])//2,(b[1]+b[3])//2); break
PY
}
tap_id(){ dump; local x y; read x y <<< "$(xy_of "$1")"; if [ -z "$x" ]; then echo "::error::no control with id $1 on this screen, so nothing was tapped"; return 1; fi; adb shell input tap $x $y; }
to_top(){ local i; for i in 1 2 3 4 5 6; do adb shell input swipe 540 600 540 1800 100; sleep 0.3; done; }
seek_id(){ local id="$1" prev="" cur i
  to_top
  for i in $(seq 1 12); do
    dump
    if [ -n "$(xy_of "$id")" ]; then echo ":: found control $id after $i dump(s)"; return 0; fi
    cur=$(md5sum $OUT/ui.xml 2>/dev/null | cut -d' ' -f1)
    if [ "$cur" = "$prev" ]; then echo ":: control $id is not on this page: the screen stopped changing after $i dump(s)"; return 1; fi
    prev=$cur; adb shell input swipe 540 1500 540 700 250; sleep 0.4
  done
  echo ":: control $id not found after 12 swipes"; return 1
}
snap(){ adb exec-out screencap -p > $OUT/$1.png; echo "shot $1 $(wc -c < "$OUT/$1.png") bytes"; }
adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; sleep 1; snap 00-launch-first-open; sleep 0.6; snap 00b-launch-first-open-later; dump; cp $OUT/ui.xml $OUT/ui-launch.xml
sleep 7; dump
if grep -qiE 'battery|processor|memory and storage' $OUT/ui.xml; then echo "launch screen closed into the app: yes"; else echo "launch screen did not close into the app" >> $OUT/problems.txt; fi
# Fullscreen: the app logs the insets the system reports, so the line itself says whether the bars are hidden. The
# user's rule, 8 Dec: every app opens fullscreen, with no status bar and no navigation bar taking a strip off it.
INS=$(adb logcat -d 2>/dev/null | grep -F 'insets status=' | tail -1)
echo "insets line: $INS" | tee -a $OUT/fullscreen.txt
case "$INS" in
  *"status=false"*"nav=false"*) echo "PASS both system bars hidden" >> $OUT/fullscreen.txt ;;
  *) echo "FAIL the system bars still take a strip: $INS" >> $OUT/fullscreen.txt; echo "fullscreen:bars-visible" >> $OUT/problems.txt ;;
esac
adb shell am force-stop $PKG; sleep 1
adb shell am start -n $PKG/.MainActivity
# The app needs a moment to take the focus on a software-rendered emulator; one sleep and a hope photographed
# the launcher on 9 Dec. Wait for the focus itself, then photograph.
for i in $(seq 1 40); do f=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r');
  case "$f" in *group.aethon.overdrive*) echo "app in front after ${i}s"; break ;; esac; sleep 1; done
sleep 2; shot 01-main-top
echo "== dump of readings" ; dump; python3 -c "
import xml.etree.ElementTree as ET
print([n.get('text') for n in ET.parse('$OUT/ui.xml').iter('node') if n.get('text')])" | tee $OUT/texts-top.txt
SWIPES=$((SWIPES+1)); adb shell input swipe 540 1800 540 500 400; sleep 1; shot 02-main-scrolled
SWIPES=$((SWIPES+1)); adb shell input swipe 540 1800 540 300 400; sleep 1; shot 03-main-bottom
# The overlay's controls are on the FPS tab. This script used to look for them on Monitor, where they are not, so the
# lookups below all came back empty and nothing was ever switched on.
UI=$OUT/ui.xml
goto_fps(){ tap_id tab_fps || { echo "overlay:no-fps-tab" >> $OUT/problems.txt; return 1; }; sleep 1; to_top; }
goto_fps; dump; cp $OUT/ui.xml $OUT/ui-fps.xml; shot 04-fps-tab
# style: the gallery cells are the buttons; the label above them only reports the current style
if tap_text "FPS Big"; then echo "picked a different overlay style"; else echo "overlay:no-style-cell" >> $OUT/problems.txt; fi; sleep 1; shot 04-style-next
if seek_id overlay_refresh; then tap_id overlay_refresh || echo "::error::the refresh button was on the page and the tap missed"; else echo "overlay:no-refresh-button" >> $OUT/problems.txt; fi; sleep 1; shot 05-refresh-next
# The check has to be shown able to fail before it is trusted: with the overlay off it must find nothing (a system overlay
# window may be on screen; it is not ours, which is the point of matching on owner as well as type).
adb shell dumpsys window windows > $OUT/windows-before-overlay.txt 2>/dev/null
if overlay_windows_in $OUT/windows-before-overlay.txt >/dev/null; then
  echo "overlay:check-cannot-tell-states" >> $OUT/problems.txt
  echo "FAIL the overlay check finds an overlay owned by this app before it is switched on, so it cannot tell the two states apart" | tee -a $OUT/overlay.txt
else
  echo "PASS no overlay window owned by this app before Show overlay is tapped ($(grep -c 'ty=APPLICATION_OVERLAY' $OUT/windows-before-overlay.txt) system overlay window(s) of other owners were on screen and ignored)" | tee -a $OUT/overlay.txt
fi
# This emulator has the overlay permission granted up front (the run starts with appops allow, as a stand-in for the
# person flipping the switch in Settings; the prompt itself is measured in perms.sh). So Show overlay starts the overlay
# directly, and the tap has to be PROVEN to have landed: our own window must appear.
if seek_id overlay_show; then
  if tap_id overlay_show; then
    if wait_overlay 12; then echo "PASS the Show overlay tap landed: the app's overlay window appeared" | tee -a $OUT/overlay.txt
    else echo "FAIL the Show overlay tap was sent but no overlay window owned by the app appeared in 12s" | tee -a $OUT/overlay.txt; echo "overlay:show-tap-did-not-land" >> $OUT/problems.txt; fi
  else echo "overlay:show-tap-missed" >> $OUT/problems.txt; fi
else echo "::error::no Show overlay control on the FPS tab, so the overlay cannot be switched on from here - that is a finding about the app, not a skip"; echo "overlay:no-show-button" >> $OUT/problems.txt; fi
sleep 2; shot 06-after-show-tap
# user flips the switch in Settings and comes back: overlay must start by itself
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow; sleep 1
adb shell am force-stop com.android.settings
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 5
adb shell input keyevent KEYCODE_HOME; sleep 4; shot_overlay 07-overlay-on-home
adb shell dumpsys activity services $PKG | grep -c "ServiceRecord" > $OUT/service-count.txt
adb shell dumpsys window windows | grep -iE "overdrive.*(Overlay|Application)|TYPE_APPLICATION_OVERLAY" | head -5 > $OUT/overlay-window.txt
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 3
goto_fps; if tap_text "Competitive"; then echo "restyled the running overlay"; else echo "overlay:no-style-cell-2" >> $OUT/problems.txt; fi; sleep 3; adb shell input keyevent KEYCODE_HOME; sleep 2; shot_overlay 08-overlay-restyled
# ---- overlay drag: move it, confirm it moved, and that the spot survives a restart ----
# Its own log file: the permission section truncates $PERMLOG later on.
DL=$OUT/overlay-drag.txt; : > $DL
ovx(){ adb shell run-as $PKG cat shared_prefs/od.xml 2>/dev/null | tr -d '\r' | python3 -c "
import re,sys
s=sys.stdin.read()
def g(k,d):
    m=re.search(r'name=\"' + k + r'\" value=\"(-?[0-9]+)\"', s)
    return m.group(1) if m else d
print(g('ox','24'), g('oy','120'))"; }
read b_ox b_oy <<< "$(ovx)"
adb shell input swipe $((b_ox+120)) $((b_oy+70)) $((b_ox+576)) $((b_oy+780)) 600; sleep 1
shot_overlay 10-overlay-dragged
read a_ox a_oy <<< "$(ovx)"
echo "overlay drag: before $b_ox,$b_oy after $a_ox,$a_oy" | tee -a $DL
if [ "$a_ox" = "$b_ox" ] && [ "$a_oy" = "$b_oy" ]; then echo "FAIL overlay did not move or did not save its spot" >> $DL; echo "overlay:no-drag" >> $OUT/problems.txt; else echo "PASS overlay drags and saves its spot" >> $DL; fi
# a restart kills the overlay service; showing it again must put it back where the user left it
adb shell am force-stop $PKG; sleep 1; adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 4
goto_fps; if seek_id overlay_show; then tap_id overlay_show || echo "::error::the Show overlay control was on the page and the tap missed"; else echo "overlay:no-show-button-2" >> $OUT/problems.txt; fi; sleep 4; adb shell input keyevent KEYCODE_HOME; sleep 2; shot_overlay 11-overlay-after-restart
read r_ox r_oy <<< "$(ovx)"
if [ "$r_ox" = "$a_ox" ] && [ "$r_oy" = "$a_oy" ]; then echo "PASS overlay remembers its spot across a restart ($r_ox,$r_oy)" >> $DL; else echo "FAIL overlay spot lost on restart: was $a_ox,$a_oy now $r_ox,$r_oy" >> $DL; echo "overlay:spot-lost" >> $OUT/problems.txt; fi
adb shell dumpsys window windows > $OUT/windows-overlay.txt
python3 -c "
import re
s=open('out/windows-overlay.txt',errors='replace').read()
for b in s.split('Window #'):
    if 'group.aethon.overdrive' in b:
        m=re.search(r'frame=\[(-?[0-9]+),(-?[0-9]+)\]', b)
        if m: print('overlay window frame after restart:', m.group(1), m.group(2)); break
" | tee -a $DL
# The two styles that were unreadable or nearly so before the legibility fix (Glass at 1.00:1, Minimal at 1.85:1 over white): shown
# live over the same home screen, so the text can be looked at and not only computed.
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 3
for st in "Glass Pro" "Minimal"; do
  goto_fps
  if tap_text "$st"; then sleep 3; adb shell input keyevent KEYCODE_HOME; sleep 2; shot_overlay "12-overlay-$(echo "$st" | tr 'A-Z ' 'a-z-')"
  else echo "overlay:no-style-cell-$st" >> $OUT/problems.txt; fi
  adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 3
done
# ---- the same overlay over a light surface ----
# Every overlay frame above sits on the launcher's wallpaper, and that wallpaper is dark, so they all show the easy
# case. The 4.5:1 floor was written for the other one: a white page behind a translucent card, which is where Glass
# read 1.00:1 and Minimal 1.85:1 before the fix. Settings is a light surface with night mode off, so the same two
# styles are photographed over it, and over it once more with the overlay hidden, so the pair can be compared the
# way every other overlay frame is. The backdrop is measured too: a frame over a dark backdrop would prove nothing.
NIGHT0=$(adb shell cmd uimode night 2>/dev/null | tr -d '\r'); NIGHT0=${NIGHT0##*: }; [ -n "$NIGHT0" ] || NIGHT0=no
adb shell cmd uimode night no >/dev/null 2>&1; sleep 2
for st in "Glass Pro" "Minimal"; do
  adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 2; goto_fps
  if tap_text "$st"; then sleep 3; adb shell am start -a android.settings.SETTINGS >/dev/null; sleep 3; shot_overlay "13-on-white-$(echo "$st" | tr 'A-Z ' 'a-z-')"
  else echo "overlay:no-style-cell-white-$st" >> $OUT/problems.txt; fi
done
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 2; goto_fps
if seek_id overlay_hide; then tap_id overlay_hide || echo "::error::the Hide overlay tap missed (light backdrop)"; else echo "overlay:no-hide-button-white" >> $OUT/problems.txt; fi
sleep 3; adb shell am start -a android.settings.SETTINGS >/dev/null; sleep 3
shot_home_clean 13-settings-clean
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 2; goto_fps
if seek_id overlay_show; then tap_id overlay_show || echo "::error::the Show overlay tap missed (light backdrop)"; else echo "overlay:no-show-button-white" >> $OUT/problems.txt; fi
sleep 3
adb shell cmd uimode night "$NIGHT0" >/dev/null 2>&1
adb shell cmd notification 2>/dev/null | head -0
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 2
goto_fps; if seek_id overlay_hide; then tap_id overlay_hide || echo "::error::the Hide overlay control was on the page and the tap missed"; else echo "overlay:no-hide-button" >> $OUT/problems.txt; fi; sleep 3; adb shell input keyevent KEYCODE_HOME; sleep 2; shot_home_clean 09-home-clean; verify_pixels
# The light pair is compared against its own reference, and only counts if the backdrop really was light.
for w in 13-on-white-glass-pro 13-on-white-minimal; do
  [ -f $RAWDIR/$w.raw ] || { echo "FAIL $w: no capture over the light backdrop" | tee -a $OUT/overlay.txt; echo "overlay:no-capture-$w" >> $OUT/problems.txt; continue; }
  [ -f $RAWDIR/13-settings-clean.raw ] || { echo "FAIL $w: no reference frame of the same screen without the overlay" | tee -a $OUT/overlay.txt; echo "overlay:no-clean-white" >> $OUT/problems.txt; continue; }
  fr=$(cat $RAWDIR/$w.frame); [ "$fr" = none ] && fr="0,120,1080,2200"
  m=$(python3 "$(dirname "${BASH_SOURCE[0]}")/pixels.py" --mean $RAWDIR/13-settings-clean.raw $(echo "$fr" | tr ',' ' '))
  if awk -v m="$m" 'BEGIN{exit !(m>=0.5)}'; then echo "PASS $w: the backdrop behind it is light (mean luminance $m)" | tee -a $OUT/overlay.txt
  else echo "FAIL $w: the backdrop behind it is not light (mean luminance $m), so this frame says nothing about the white case" | tee -a $OUT/overlay.txt; echo "overlay:white-backdrop-not-light" >> $OUT/problems.txt; fi
  r=$(python3 "$(dirname "${BASH_SOURCE[0]}")/pixels.py" $RAWDIR/$w.raw $RAWDIR/13-settings-clean.raw $(echo "$fr" | tr ',' ' ')) && echo "PASS $w: $r of the pixels inside the overlay frame ($fr) differ from the same screen without it" | tee -a $OUT/overlay.txt \
    || { echo "FAIL $w: only $r of the pixels inside the overlay frame ($fr) differ from the clean screen - the window exists and draws nothing visible" | tee -a $OUT/overlay.txt; echo "overlay:no-pixels-$w" >> $OUT/problems.txt; }
done
adb shell dumpsys activity services $PKG | grep -c "ServiceRecord" > $OUT/service-count-after.txt


# ---- permission rows: ON when the permission is on, OFF when it is off ----
# The first-open prompts themselves are measured in android/e2e/perms.sh, which drives a fresh install and asserts
# each system request appears by itself. What is left for this script is the rows: they must read the truth about
# the four permissions the app actually has, and they must not list permissions the manifest no longer declares.
# Everything is granted through adb here on purpose, so no system dialog stands between the checks and the rows.
PN=0; PERMLOG=$OUT/permission-result.txt; : > $PERMLOG
relaunch(){ adb shell am force-stop $PKG; adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 4; }
# Permissions is not on the bottom bar: on the phone it is the third row of the Tools panel in Settings. So the way there is
# the Settings tab, then the row by its id (tab_perms), then a check that this really is the Permissions screen. The old
# helper scrolled the Monitor screen looking for text that is not on it, and every permission result written from those
# pictures was a failure about a screen the section never reached. The ids come from MainActivity.navViewId.
on_perms_screen(){ dump; python3 "$(dirname "${BASH_SOURCE[0]}")/screen_is.py" perms $OUT/ui.xml; }
PERMS_UNREACHABLE=0
goto_perms(){
  tap_id tab_set || return 1; sleep 1
  seek_id tab_perms || return 1
  tap_id tab_perms || return 1; sleep 1; to_top
}
# Lands on Permissions, scrolled until text $1 is on the page; returns 1 (and records why) when it is not on that screen.
to_perms(){ local T="$1" i
  if ! on_perms_screen >/dev/null; then goto_perms >/dev/null 2>&1; fi
  if ! on_perms_screen > $OUT/perms-screen-check.txt; then
    echo "FAIL not on the Permissions screen, so nothing below can be measured: $(cat $OUT/perms-screen-check.txt)" >> $PERMLOG
    echo "perm:not-on-permissions-screen" >> $OUT/problems.txt; PERMS_UNREACHABLE=1; return 1
  fi
  to_top
  for i in $(seq 1 16); do dump; if [ -z "$T" ] || grep -qiF -- "$T" $OUT/ui.xml; then break; fi; adb shell input swipe 540 1500 540 700 250; done; sleep 1; return 0; }
expect(){ if ! to_perms "$1"; then shot perm-wrong-screen-$((++PN)); echo "NOT RUN $2 (the navigation did not reach the Permissions screen)" >> $PERMLOG; return 0; fi
  shot perm-state-$((++PN)); echo "perm-state-$PN: Permissions screen confirmed" >> $PERMLOG; dump; if python3 - "$1" <<'PY'
import sys,xml.etree.ElementTree as ET
t=sys.argv[1].lower()
sys.exit(0 if any(t in (n.get('text') or '').lower() for n in ET.parse('out/ui.xml').iter('node')) else 1)
PY
then echo "PASS $2" >> $PERMLOG; else echo "FAIL $2 (wanted: $1)" >> $PERMLOG; echo "perm:$2" >> $OUT/problems.txt; fi; }
# everything on
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
adb shell appops set $PKG GET_USAGE_STATS allow >/dev/null 2>&1
adb shell cmd deviceidle whitelist +$PKG >/dev/null 2>&1
relaunch
expect "[ON]  NOTIFICATIONS ALLOWED" "notifications granted shows ON"
expect "[ON]  DISPLAY OVER APPS ALLOWED" "overlay granted shows ON"
expect "[ON]  USAGE ACCESS ALLOWED" "usage granted shows ON"
# one off at a time, and back on
adb shell appops set $PKG SYSTEM_ALERT_WINDOW deny >/dev/null 2>&1; relaunch
expect "[OFF] ALLOW DISPLAY OVER APPS" "overlay denied shows OFF"
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1; relaunch
adb shell appops set $PKG GET_USAGE_STATS deny >/dev/null 2>&1; relaunch
expect "[OFF] ALLOW USAGE ACCESS" "usage denied shows OFF"
adb shell appops set $PKG GET_USAGE_STATS allow >/dev/null 2>&1; relaunch
# Notifications is the one row with a real off state that had never been photographed off. The battery rows that used to
# be asserted here are gone on purpose: the Permissions panel draws exactly three rows (Perms.ORDER), and the battery
# strings belong to the Settings controls, not to this panel, so those two lines could never pass and were a harness
# defect dressed as a product one. The deviceidle whitelist is still set and cleared so the state is honest.
adb shell pm revoke $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1; relaunch
expect "[OFF] ALLOW NOTIFICATIONS" "notifications denied shows OFF"
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1; relaunch
# the rows the app no longer has must not come back
for row in "camera" "microphone" "location" "contacts" "calendar" "all files access" "install unknown apps" "notification access" "default home app"; do
  if ! to_perms "$row"; then echo "NOT RUN row gone: $row (not on the Permissions screen)" >> $PERMLOG; continue; fi
  dump
  if grep -qiF -- "$row" $OUT/ui.xml; then echo "FAIL row came back: $row" >> $PERMLOG; echo "perm-row-back:$row" >> $OUT/problems.txt; else echo "PASS row gone: $row" >> $PERMLOG; fi
done
cat $PERMLOG
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1

# launcher icon check: home screen and app drawer
adb shell input keyevent KEYCODE_HOME; sleep 2; adb shell input swipe 540 1900 540 400 300; sleep 2; shot launcher-drawer
# ---- scroll checks: small phone, landscape, every screen scrolled to the very end ----
scroll_end(){ for i in $(seq 1 16); do adb shell input swipe 540 1500 540 200 250; done; sleep 1; }
for mode in "small:480x854:240" "landscape:0:0"; do
  name=${mode%%:*}; rest=${mode#*:}; size=${rest%%:*}; dens=${rest#*:}
  if [ "$name" = small ]; then adb shell wm size $size; adb shell wm density $dens; else adb shell wm size reset; adb shell wm density reset; adb shell settings put system accelerometer_rotation 0; adb shell settings put system user_rotation 1; fi
  adb shell am force-stop $PKG; adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 5
  W=$(adb shell wm size | grep -oE '[0-9]+x[0-9]+' | tail -1); echo "scroll test $name $W"
  shot scroll-$name-top
  for i in $(seq 1 18); do adb shell input swipe 300 700 300 100 200; done; sleep 1; shot scroll-$name-bottom
  dump; python3 - $name <<'PY' >> $OUT/scroll-result.txt
import sys,re,xml.etree.ElementTree as ET
nodes=[n for n in ET.parse('out/ui.xml').iter('node')]
txt=[(n.get('text') or '') for n in nodes]
last=[n for n in nodes if 'usage access allowed' in (n.get('text') or '').lower()]
scr=[n for n in nodes if n.get('scrollable')=='true']
print(sys.argv[1],'last button visible:',bool(last),'bounds:',last[0].get('bounds') if last else None)
PY
done
adb shell settings put system user_rotation 0; adb shell wm size reset; adb shell wm density reset
cat $OUT/scroll-result.txt; grep -q "last button visible: True" $OUT/scroll-result.txt && ! grep -q "visible: False" $OUT/scroll-result.txt || echo "scroll:last button not reachable" >> $OUT/problems.txt
adb logcat -d > $OUT/logcat.txt
grep -E "FATAL EXCEPTION|ANR in group.aethon" $OUT/logcat.txt > $OUT/crashes.txt
cat $OUT/overlay-drag.txt $OUT/overlay-window.txt $OUT/service-count.txt $OUT/service-count-after.txt $OUT/crashes.txt $OUT/problems.txt 2>/dev/null
[ -s $OUT/crashes.txt ] && exit 2
[ -s $OUT/problems.txt ] && exit 3
exit 0

# ---- the narrow width, in English ----
# The owner asked for the label boxes at 360dp, not the whole bar. The Arabic set covers 360 and 390; this is the same
# measurement for English at 360, taken the same way so the two can be compared without converting anything by hand.
adb shell wm density 480 >/dev/null 2>&1; sleep 3
adb shell am force-stop $PKG >/dev/null 2>&1; sleep 1
adb shell am start -W -n $PKG/.MainActivity >/dev/null 2>&1
for i in $(seq 1 40); do f=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r'); case "$f" in *group.aethon.overdrive*) break ;; esac; sleep 1; done
sleep 3
shot nav-360
adb shell uiautomator dump /sdcard/ui-nav-360.xml >/dev/null 2>&1
adb pull /sdcard/ui-nav-360.xml $OUT/ui-nav-360.xml >/dev/null 2>&1
echo "nav at 360dp captured: $(wc -c < $OUT/nav-360.png) bytes"
adb shell wm density reset >/dev/null 2>&1 || true
# A run that recorded problems is a red run. Until now problems.txt was written and nothing read it, so a capture that
# found a defect (or could not reach a screen) finished green and the verdict lived in a text file nobody opened.
if [ -s $OUT/problems.txt ]; then echo "::error::the capture recorded $(wc -l < $OUT/problems.txt) problem(s):"; cat $OUT/problems.txt; exit 1; fi
