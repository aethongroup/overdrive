#!/usr/bin/env bash
# One photograph, one fact: with the phone set to Arabic and nothing stored, the first screen is Arabic and right to left.
# The locale is set on the device the way a person sets it, before the app is ever installed, so nothing but the device
# can decide the language.
set -uo pipefail
OUT=${OUT:-out}
mkdir -p "$OUT"
say() { echo ":: $*"; }

adb root >/dev/null 2>&1 || true
sleep 2
adb shell "setprop persist.sys.locale ar-EG" >/dev/null 2>&1 || true
adb shell "setprop persist.sys.language ar" >/dev/null 2>&1 || true
adb shell "setprop persist.sys.country EG" >/dev/null 2>&1 || true
adb shell "settings put system system_locales ar-EG" >/dev/null 2>&1 || true
adb shell stop >/dev/null 2>&1 || true
sleep 2
adb shell start >/dev/null 2>&1 || true
adb wait-for-device
for i in $(seq 1 60); do b=$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r'); [ "$b" = "1" ] && break; sleep 2; done
sleep 5
say "persist.sys.locale=$(adb shell getprop persist.sys.locale | tr -d '\r')"
say "system_locales=$(adb shell settings get system system_locales | tr -d '\r')"
say "ro.product.locale=$(adb shell getprop ro.product.locale | tr -d '\r')"

# Nothing stored: a clean install, then a first launch.
adb uninstall group.aethon.overdrive >/dev/null 2>&1 || true
apk=$(ls "$OUT"/REDLINE-android-*-release.apk 2>/dev/null | head -1)
say "installing $apk"
adb install -r "$apk" || exit 1
adb shell am force-stop group.aethon.overdrive >/dev/null 2>&1 || true
adb shell monkey -p group.aethon.overdrive -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
sleep 6
adb exec-out screencap -p > "$OUT/ar-first.png"
sleep 6
adb exec-out screencap -p > "$OUT/ar-second.png"
adb shell uiautomator dump /sdcard/ui-ar.xml >/dev/null 2>&1 && adb pull /sdcard/ui-ar.xml "$OUT/ui-ar.xml" >/dev/null 2>&1
say "screenshot bytes: $(wc -c < "$OUT/ar-first.png")"
if [ -f "$OUT/ui-ar.xml" ]; then
python3 - "$OUT/ui-ar.xml" <<'PY'
import re, sys
x = open(sys.argv[1], encoding='utf-8').read()
texts = [t for t in re.findall(r'text="([^"]*)"', x) if t.strip()]
ar = [t for t in texts if any('\u0600' <= c <= '\u06ff' for c in t)]
print(':: ui texts: %d, arabic texts: %d' % (len(texts), len(ar)))
for t in ar[:14]:
    print('   ar:', t)
print(':: language control reads the Arabic name:', any('\u0627\u0644\u0639\u0631\u0628\u064a\u0629' in t for t in texts))
print(':: english left on screen:', [t for t in texts if re.search(r'[A-Za-z]{3,}', t)][:8])
PY
fi
