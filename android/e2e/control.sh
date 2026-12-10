#!/usr/bin/env bash
# The Control destination in Arabic, as a picture.
#
# Two things live there that no frame had shown: the capability table's row labels and its value cells. The Arabic
# guard reads both now (it follows cap()'s loop), so this capture is the other half - the screen, not the source.
#
# The phone is set to Arabic before the app is installed, the Control destination is tapped by its own Arabic label,
# and the capability table is scrolled into view. Every frame is taken only while the app is in front.
set -uo pipefail
OUT=${OUT:-out}
bash android/e2e/wait-ready.sh || exit 1
mkdir -p "$OUT"
say(){ echo ":: $*"; }
PKG=group.aethon.overdrive
ACT=$PKG/.MainActivity
APK=android/app/build/outputs/apk/debug/app-debug.apk
AR_CONTROL='التحكم'

assert_app_focus(){
  local f
  f=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')
  case "$f" in *group.aethon.overdrive*) return 0 ;; esac
  echo "::error::refusing to photograph: the app is not in front ($f)"; exit 1
}
dump(){ adb shell uiautomator dump /sdcard/ui-ctl.xml >/dev/null 2>&1; adb pull /sdcard/ui-ctl.xml "$1" >/dev/null 2>&1; }
tap_by_text(){
  dump "$2"
  local xy
  xy=$(python3 - "$2" "$1" <<'PY'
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
            print((b[0] + b[2]) // 2, (b[1] + b[3]) // 2); break
PY
)
  [ -n "$xy" ] || return 1
  set -- $xy
  say "tapping at $1,$2"
  adb shell input tap "$1" "$2" >/dev/null 2>&1
}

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

adb uninstall $PKG >/dev/null 2>&1 || true
say "installing $APK"
adb install -r "$APK" || exit 1
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
adb shell appops set $PKG GET_USAGE_STATS allow >/dev/null 2>&1
adb shell cmd deviceidle whitelist +$PKG >/dev/null 2>&1

adb shell am start -W -n "$ACT" 2>&1 | tr -d '\r' | sed 's/^/::   /'
for i in $(seq 1 40); do
  f=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')
  case "$f" in *"$PKG"*) break ;; esac
  sleep 1
done
sleep 4
assert_app_focus

ok=0
for attempt in 1 2 3; do
  if tap_by_text "$AR_CONTROL" "$OUT/ui-ctl-tab.xml"; then ok=1; break; fi
  say "the Arabic Control label was not in the dump on attempt $attempt; settling and trying again"; sleep 3
done
if [ "$ok" -ne 1 ]; then
  echo "::error::the Arabic Control label $AR_CONTROL was never on the screen"
  exit 1
fi
sleep 3
assert_app_focus
adb exec-out screencap -p > "$OUT/01-ar-control.png"
say "captured 01-ar-control.png ($(wc -c < "$OUT/01-ar-control.png") bytes)"

# The capability table sits below the fold: scroll until one of its row labels is in the dump, then photograph it.
found=0
for i in $(seq 1 8); do
  dump "$OUT/ui-ctl.xml"
  if grep -q 'حرارة المعالج\|قراءات كرت الشاشة' "$OUT/ui-ctl.xml" 2>/dev/null; then found=1; break; fi
  adb shell input swipe 360 1200 360 700 300 >/dev/null 2>&1
  sleep 2
done
assert_app_focus
adb exec-out screencap -p > "$OUT/02-ar-control-table.png"
say "captured 02-ar-control-table.png ($(wc -c < "$OUT/02-ar-control-table.png") bytes), table found: $found"
dump "$OUT/ui-ctl-table.xml"

python3 - "$OUT/ui-ctl-table.xml" <<'PY'
import re, sys
x = open(sys.argv[1], encoding='utf-8', errors='replace').read()
texts = [t for t in re.findall(r'text="([^"]*)"', x) if t.strip()]
ar = [t for t in texts if any('\u0600' <= c <= '\u06ff' for c in t)]
latin = [t for t in texts if re.search(r'[A-Za-z]{2,}', t)]
print(':: Control table: %d texts, %d Arabic' % (len(texts), len(ar)))
for t in ar[:20]:
    print('   ar:', t)
print('   latin left:', latin[:14])
want = ['حرارة المعالج', 'قراءات كرت الشاشة', 'حد طاقة كرت الشاشة وخطط الطاقة']
missing = [w for w in want if w not in texts]
if missing:
    print('::error::not on the screen in Arabic: %s' % ', '.join(missing))
    sys.exit(1)
print(':: PASS: the capability rows are Arabic on the screen')
PY
say "done"
