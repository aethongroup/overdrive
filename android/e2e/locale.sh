#!/usr/bin/env bash
# One photograph, one fact: with the phone set to Arabic and nothing stored, the app's own screen is Arabic and right
# to left. The locale is set on the device before the app is ever installed, so nothing but the device decides.
#
# Two faults this script exists to avoid, both seen on a first attempt:
#   - getprop sys.boot_completed still reads 1 from the previous boot the instant adbd comes back, so the app was
#     installed and launched while the phone was still showing its boot screen;
#   - "monkey -c LAUNCHER" pops the "choose a home app" dialog over the app, so the picture was a system dialog.
# It starts the activity by name, waits for a real boot, and photographs the app three times.
set -uo pipefail
OUT=${OUT:-out}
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
  esac
  echo "::error::refusing to photograph: the app is not in front ($f)"
  exit 1
}

mkdir -p "$OUT"
say() { echo ":: $*"; }
AR_FAILED=0
PKG=group.aethon.overdrive
ACT=$PKG/.MainActivity

adb root >/dev/null 2>&1 || true
sleep 3
adb shell "setprop persist.sys.locale ar-EG" >/dev/null 2>&1 || true
adb shell "setprop persist.sys.language ar" >/dev/null 2>&1 || true
adb shell "setprop persist.sys.country EG" >/dev/null 2>&1 || true
adb shell "settings put system system_locales ar-EG" >/dev/null 2>&1 || true
adb shell stop >/dev/null 2>&1 || true
sleep 3
adb shell start >/dev/null 2>&1 || true
adb wait-for-device
# A real boot: the property must read 1 AFTER the restart, so wait out the stale value first.
say "waiting out the stale boot flag"
sleep 30
for i in $(seq 1 90); do
  b=$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')
  [ "$b" = "1" ] && break
  sleep 2
done
say "boot_completed=$(adb shell getprop sys.boot_completed | tr -d '\r') after $((30 + i * 2))s"
sleep 15
adb shell input keyevent KEYCODE_WAKEUP >/dev/null 2>&1 || true
adb shell wm dismiss-keyguard >/dev/null 2>&1 || true
say "persist.sys.locale=$(adb shell getprop persist.sys.locale | tr -d '\r')"
say "system_locales=$(adb shell settings get system system_locales | tr -d '\r')"
say "ro.product.locale=$(adb shell getprop ro.product.locale | tr -d '\r')"

adb uninstall $PKG >/dev/null 2>&1 || true
apk=$(ls "$OUT"/REDLINE-android-*-release.apk 2>/dev/null | head -1)
say "installing $apk"
adb install -r "$apk" || exit 1

# The app asks for what it needs on its first open - Android's own dialog and its own screens, one after another - so
# a script that photographs the app must grant those first, or the system's screens stand in front of the app and the
# picture is of something else. (The prompts themselves are measured in android/e2e/perms.sh.)
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
adb shell appops set $PKG GET_USAGE_STATS allow >/dev/null 2>&1
adb shell cmd deviceidle whitelist +$PKG >/dev/null 2>&1
# Android's own notification dialog covered the app in every frame of the last attempt: the app asks for
# POST_NOTIFICATIONS on first launch and the system draws that prompt over it, in Arabic, which looks exactly like
# an app screen in a photograph. Grant it up front so the app's own screen is what gets photographed.
for perm in android.permission.POST_NOTIFICATIONS; do
  say "grant $perm: $(adb shell pm grant $PKG $perm 2>&1 | tr -d '\r')"
done
say "am start $ACT"
adb shell am start -W -n "$ACT" 2>&1 | tr -d '\r' | sed 's/^/::   /'
# If a system dialog still takes focus, send it away and start the app again.
foc=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')
case "$foc" in
  *"$PKG"*) say "focus is the app" ;;
  *) say "focus was $foc, dismissing and restarting"; adb shell input keyevent KEYCODE_BACK >/dev/null 2>&1; sleep 2; adb shell am start -W -n "$ACT" >/dev/null 2>&1 ;;
esac
# The cover leaves inside the first three seconds (its own zero-frame run: up at 2.5 s, gone by 3.5 s), so the first
# frames are taken early enough to catch it. The app after the cover is the easier half; the cover is the point.
for t in 1 2 3 4 9 16; do
  sleep $(( t - ${prev:-0} )); prev=$t
  assert_app_focus; adb exec-out screencap -p > "$OUT/ar-$t.png"
  adb shell uiautomator dump /sdcard/ui-$t.xml >/dev/null 2>&1 && adb pull /sdcard/ui-$t.xml "$OUT/ui-$t.xml" >/dev/null 2>&1
  say "captured ar-$t.png ($(wc -c < "$OUT/ar-$t.png") bytes) focus=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')"
done
# THE ASSERTION, not a report. Until 2026-12-22 this block printed how many Arabic strings each frame held and
# exited 0 whatever it found, so the workflow would pass on an English screen as readily as on an Arabic one.
# A count that nobody acts on is not a check.
#
# The app itself is NOT the gap, and the first version of this comment said it was: Tr.kt carries 95 locale maps
# including a hand-written Arabic one, resolves the device's full tag then its base tag then English, and has a
# picker and RTL handling. The English strings in the Kotlin sources are the KEYS passed to tr("..."), which is
# the shape a translated app should have. What was missing was the assertion that the screen actually came up in
# the language the run set - which is what this block now makes.
python3 - "$OUT" <<'PY' || AR_FAILED=1
import re, sys, glob, os
out = sys.argv[1]
for f in sorted(glob.glob(os.path.join(out, 'ui-*.xml'))):
    x = open(f, encoding='utf-8').read()
    texts = [t for t in re.findall(r'text="([^"]*)"', x) if t.strip()]
    ar = [t for t in texts if any('\u0600' <= c <= '\u06ff' for c in t)]
    print(':: %s: %d texts, %d arabic' % (os.path.basename(f), len(texts), len(ar)))
    for t in ar[:12]:
        print('   ar:', t)
    print('   language control reads the Arabic name:', any('\u0627\u0644\u0639\u0631\u0628\u064a\u0629' in t for t in texts))
    print('   latin left:', [t for t in texts if re.search(r'[A-Za-z]{3,}', t)][:6])

if not glob.glob(os.path.join(out, 'ui-*.xml')):
    print('FAIL: no ui dump was captured, so whether the app rendered Arabic was not measured')
    sys.exit(1)
total_ar = 0
frames = 0
for f in sorted(glob.glob(os.path.join(out, 'ui-*.xml'))):
    x = open(f, encoding='utf-8').read()
    frames += 1
    total_ar += len([t for t in re.findall(r'text="([^"]*)"', x)
                     if any('\u0600' <= c <= '\u06ff' for c in t)])
print(':: %d frame(s), %d Arabic string(s) in total' % (frames, total_ar))
if total_ar == 0:
    print('FAIL: not one Arabic string appears in any frame the app rendered on an ar-EG device. The package')
    print('      carries no localized UI - every string is an English literal - so this gate has been')
    print('      photographing English and calling it Arabic.')
    sys.exit(1)
PY

# ---- the light theme, at the two widths the owner asked for, with the labels Arabic ----
# The header chip shows the mode it switches to, which is why the frames above are dark while the chip reads "فاتح"
# (light). Tap it once and the app is in the light theme; then change the width with wm density and photograph again.
# Density rather than wm size: 1080 px / (density / 160) is the width in dp, so 480 gives 360dp and 443 gives 390dp.
tap_text(){
  adb shell uiautomator dump /sdcard/ui-tap.xml >/dev/null 2>&1
  adb pull /sdcard/ui-tap.xml /tmp/ui-tap.xml >/dev/null 2>&1
  python3 - "$1" > /tmp/tap-xy <<'PY'
import re, sys, xml.etree.ElementTree as ET
want = sys.argv[1]
try:
    tree = ET.parse('/tmp/ui-tap.xml')
except Exception:
    raise SystemExit(0)
for n in tree.iter('node'):
    if (n.get('text') or '') == want:
        b = [int(v) for v in re.findall(r'\d+', n.get('bounds') or '')]
        if len(b) == 4:
            print((b[0] + b[2]) // 2, (b[1] + b[3]) // 2)
            break
PY
  read -r x y < /tmp/tap-xy || true
  if [ -n "${x:-}" ]; then adb shell input tap "$x" "$y" >/dev/null 2>&1; return 0; fi
  return 1
}
light_at(){ # $1 density, $2 name for the file
  adb shell wm density "$1" >/dev/null 2>&1; sleep 3
  adb shell am force-stop $PKG >/dev/null 2>&1; sleep 1
  adb shell am start -W -n "$ACT" >/dev/null 2>&1
  for i in $(seq 1 40); do
    f=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')
    case "$f" in *"$PKG"*) break ;; esac; sleep 1
  done
  sleep 3
  assert_app_focus
  adb exec-out screencap -p > "$OUT/light-$2.png"
  adb shell uiautomator dump /sdcard/ui-light-$2.xml >/dev/null 2>&1
  adb pull /sdcard/ui-light-$2.xml "$OUT/ui-light-$2.xml" >/dev/null 2>&1
  say "captured light-$2.png at ${1}dpi ($(wc -c < "$OUT/light-$2.png") bytes) focus=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')"
}
# The chip names the mode the app is in (it named the mode it would switch to only in builds before this commit), so
# from a dark app the chip reads "داكن" and tapping it gives the light theme. Both spellings are tried so the run works
# whichever way the app starts.
if tap_text "داكن" || tap_text "فاتح"; then
  say "tapped the theme chip"
  sleep 2
  light_at 480 360
  light_at 443 390
  adb shell wm density reset >/dev/null 2>&1 || true
else
  say "could not find the light chip, so there is no light-theme frame in this run"
  echo "light: the light chip was not found in the dump" >> "$OUT/problems.txt"
fi

# The verdict. A language gate that reports and does not fail is a gate that certifies whatever it saw.
if [ "${AR_FAILED:-0}" = "1" ]; then
  echo "RESULT: FAILED - the app rendered no Arabic on an ar-EG device, so the package carries no localized UI"
  exit 1
fi
echo "RESULT: the app rendered Arabic on an ar-EG device"
