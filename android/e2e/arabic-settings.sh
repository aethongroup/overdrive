#!/usr/bin/env bash
# The Arabic Settings screen, as a picture.
#
# test/android-arabic.py proves that every word a screen shows has an Arabic entry. It cannot prove the screen
# draws them, because it reads source. This capture is the other half: the phone is set to Arabic before the app
# is ever installed, the app is opened, the Settings destination is tapped, and one frame of it is taken - with
# the dump beside it that says how much of the screen is Arabic and which words are still Latin.
#
# The device locale, not an in-app switch, because the app reads the phone's language on a fresh install and
# nothing stored: that is the path a phone takes, and it is the one worth photographing.
set -uo pipefail
OUT=${OUT:-out}
bash android/e2e/wait-ready.sh || exit 1

mkdir -p "$OUT"
say(){ echo ":: $*"; }
PKG=group.aethon.overdrive
ACT=$PKG/.MainActivity
APK=android/app/build/outputs/apk/debug/app-debug.apk

# The Settings destination's own Arabic label, out of Tr.kt: "Settings" -> "الإعدادات".
AR_SETTINGS='الإعدادات'

assert_app_focus(){
  local f
  f=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')
  case "$f" in
    *group.aethon.overdrive*) return 0 ;;
  esac
  echo "::error::refusing to photograph: the app is not in front ($f)"
  exit 1
}

dump(){ adb shell uiautomator dump /sdcard/ui-ar-set.xml >/dev/null 2>&1; adb pull /sdcard/ui-ar-set.xml "$1" >/dev/null 2>&1; }

# Tap the node whose text is exactly the Arabic Settings label. Position from the dump, not from a guess about
# where the bar puts it, because the bar mirrors in Arabic and the label is longer than the English one.
tap_arabic_settings(){
  local f=$OUT/ui-ar-set.xml
  dump "$f"
  local xy
  xy=$(python3 - "$f" "$AR_SETTINGS" <<'PY'
import re, sys, xml.etree.ElementTree as ET
path, want = sys.argv[1], sys.argv[2]
try:
    tree = ET.parse(path)
except Exception:
    raise SystemExit(0)
for n in tree.iter('node'):
    if (n.get('text') or '').strip() == want:
        b = [int(v) for v in re.findall(r'\d+', n.get('bounds') or '')]
        if len(b) == 4:
            print((b[0] + b[2]) // 2, (b[1] + b[3]) // 2)
            break
PY
)
  [ -n "$xy" ] || return 1
  set -- $xy
  say "tapping the Settings destination at $1,$2"
  adb shell input tap "$1" "$2" >/dev/null 2>&1
  return 0
}

# ---- Arabic, set on the phone, before anything is installed ----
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
# getprop sys.boot_completed still reads 1 from the previous boot the instant adbd returns, so the stale value is
# waited out before the real one is believed.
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

adb uninstall $PKG >/dev/null 2>&1 || true
say "installing $APK"
adb install -r "$APK" || exit 1

# The first open asks for what it needs; granting up front keeps Android's own screens from standing in front of
# the app in the photograph.
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
adb shell appops set $PKG GET_USAGE_STATS allow >/dev/null 2>&1
adb shell cmd deviceidle whitelist +$PKG >/dev/null 2>&1

say "am start $ACT"
adb shell am start -W -n "$ACT" 2>&1 | tr -d '\r' | sed 's/^/::   /'
for i in $(seq 1 40); do
  f=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')
  case "$f" in *"$PKG"*) break ;; esac
  sleep 1
done
sleep 4
# If a system dialog took the focus, send it away and start the app again.
case "$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')" in
  *"$PKG"*) say "focus is the app" ;;
  *) say "focus was not the app, dismissing and restarting"
     adb shell input keyevent KEYCODE_BACK >/dev/null 2>&1; sleep 2
     adb shell am start -W -n "$ACT" >/dev/null 2>&1; sleep 4 ;;
esac
assert_app_focus
adb exec-out screencap -p > "$OUT/01-ar-monitor.png"
say "captured 01-ar-monitor.png ($(wc -c < "$OUT/01-ar-monitor.png") bytes)"

# ---- the Settings destination, in Arabic ----
ok=0
for attempt in 1 2 3; do
  if tap_arabic_settings; then ok=1; break; fi
  say "the Arabic Settings label was not in the dump on attempt $attempt; settling and trying again"
  sleep 3
done
if [ "$ok" -ne 1 ]; then
  echo "::error::the Arabic Settings label $AR_SETTINGS was never on the screen, so there is no Settings frame"
  dump "$OUT/ui-ar-set-failed.xml"
  python3 - "$OUT/ui-ar-set-failed.xml" <<'PY'
import re, sys
x = open(sys.argv[1], encoding='utf-8', errors='replace').read()
print('   texts on the screen:', [t for t in re.findall(r'text="([^"]*)"', x) if t.strip()][:20])
PY
  exit 1
fi
sleep 3
assert_app_focus
adb exec-out screencap -p > "$OUT/02-ar-settings.png"
say "captured 02-ar-settings.png ($(wc -c < "$OUT/02-ar-settings.png") bytes)"
dump "$OUT/ui-ar-settings.xml"

# What the frame says, in numbers: the rows the guard proves have Arabic entries must be Arabic on the screen,
# and anything still Latin is printed rather than left for someone to notice in a picture.
python3 - "$OUT/ui-ar-settings.xml" <<'PY'
import re, sys
x = open(sys.argv[1], encoding='utf-8', errors='replace').read()
texts = [t for t in re.findall(r'text="([^"]*)"', x) if t.strip()]
ar = [t for t in texts if any('\u0600' <= c <= '\u06ff' for c in t)]
latin = [t for t in texts if re.search(r'[A-Za-z]{2,}', t)]
print(':: Settings screen: %d texts, %d Arabic' % (len(texts), len(ar)))
for t in ar[:16]:
    print('   ar:', t)
print('   latin left:', latin[:12])
# The four rows this run exists to see in Arabic: the destinations the bar has no room for, and the processor's
# two capability lines that said English until 10 Dec.
want = {'اختبار الأداء': 'Benchmark', 'الألعاب': 'Games', 'الأذونات': 'Permissions'}
missing = [en for ar_w, en in want.items() if ar_w not in texts]
if missing:
    print('::error::the Settings screen does not say these in Arabic: %s' % ', '.join(missing))
    sys.exit(1)
print(':: PASS: Benchmark, Games and Permissions are Arabic on the screen, not only in the table')
PY
rc=$?
[ "$rc" -eq 0 ] || exit 1

say "done"
