#!/usr/bin/env bash
# The language picker has to be a two-way door.
#
# Until 10 Dec it was not. Tr.codes() left "en" out - "the source, not a choice" - so a person who switched the app
# to Arabic found 96 languages in the list and not the one he came from. The app sets its language in its own
# preference, so the only way back was clearing the app's data, which costs every saved setting. A menu choice must
# not cost a person his settings to undo.
#
# What this proves, in order, with nothing reset in between:
#   1. the app starts in English (the device's language on this emulator) and says so
#   2. the picker switches it to Arabic, and the stored preference becomes "ar"
#   3. the picker, opened from the Arabic screen, lists English and can select it
#   4. the screen is English again and the stored preference is "en"
#
# Step 3 is the defect and step 4 is the fix. The preference is read out of the app's own shared_prefs with run-as,
# not inferred from the screen, because a screen can be English for the wrong reason (the fallback) while the
# preference still says "ar".
set -uo pipefail
OUT=${OUT:-out}
bash android/e2e/wait-ready.sh || exit 1
mkdir -p "$OUT"
say() { echo ":: $*"; }
PKG=group.aethon.overdrive
ACT="$PKG/group.aethon.overdrive.MainActivity"

timeout 180 adb install -r android/app/build/outputs/apk/debug/app-debug.apk || exit 1
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
adb shell appops set $PKG GET_USAGE_STATS allow >/dev/null 2>&1

# uiautomator waits for the window to go idle, and this screen never is: the Monitor tab rewrites its readings every
# second. A dump can therefore block far longer than it should, so every adb call that can wait gets a hard timeout
# and a dump that times out is treated as "no dump", not as a reason to hang.
dump_ui() {
  timeout 25 adb shell uiautomator dump /sdcard/ui-picker.xml >/dev/null 2>&1
  timeout 15 adb pull /sdcard/ui-picker.xml "$1" >/dev/null 2>&1
}

restart() {
  local attempt
  for attempt in 1 2 3; do
    timeout 20 adb shell am force-stop $PKG >/dev/null 2>&1; sleep 1
    timeout 45 adb shell am start -W -n "$ACT" >/dev/null 2>&1
    # 45 seconds, not 20: on a cold emulator the first launch of this app takes longer than 20s while it parses
    # its dictionaries, and two runs tonight died here with the launcher still holding the focus. If the first
    # am start has not landed after 15s, ask the launcher to start it again rather than waiting out the clock.
    for i in $(seq 1 45); do
      f=$(timeout 15 adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')
      case "$f" in *"$PKG"*) sleep 3; return 0 ;; esac
      [ "$i" = 15 ] && timeout 20 adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
      sleep 1
    done
    echo "launch attempt $attempt: the app did not take the focus ($f)"
  done
  echo "::error::the app never came to the front in three launches"
  adb logcat -d -s AndroidRuntime:E 2>/dev/null | tail -20
  return 1
}

# The chip's own text is the app saying which language it is in.
chip_text() {
  dump_ui /tmp/ui-picker.xml
  python3 - <<'PY'
import re, xml.etree.ElementTree as ET
for n in ET.parse('/tmp/ui-picker.xml').iter('node'):
    if (n.get('resource-id') or '').endswith(':id/chip_language'):
        print((n.get('text') or '').strip()); break
PY
}

# The stored preference, straight from the app's private files.
#
# The glob has to be expanded by a shell that is already the app's user: `adb shell "run-as pkg cat shared_prefs/*.xml"`
# expands it in the device shell first, as the shell user, which cannot see the app's directory, so it silently
# produced an empty string on the first run and two assertions failed on a preference that was there all along.
# run-as lists the directory, then run-as reads the file by name.
stored_lang() {
  local f
  f=$(timeout 15 adb shell run-as $PKG ls shared_prefs 2>/dev/null | tr -d '\r' | grep -m1 '\.xml$')
  [ -n "${f:-}" ] || { echo ""; return 0; }
  timeout 15 adb shell run-as $PKG cat "shared_prefs/$f" 2>/dev/null \
    | tr -d '\r' | grep -o 'name="lang">[^<]*' | sed 's/.*>//' | tail -1
}

tap_text_exact() {
  local want="$1" tries=0 box
  while [ "$tries" -lt 10 ]; do
    dump_ui /tmp/ui-picker.xml
    # The list is a dialog and it is longer than the screen, so the swipe has to happen inside the list's own
    # bounds; a swipe measured in screen fractions lands on the dimmed page behind it and scrolls nothing.
    box=$(python3 - "$want" <<'PY'
import re,sys,xml.etree.ElementTree as ET
want=sys.argv[1]
tree=ET.parse('/tmp/ui-picker.xml')
def b(n):
    v=[int(x) for x in re.findall(r'\d+', n.get('bounds') or '')]
    return v if len(v)==4 else None
for n in tree.iter('node'):
    if (n.get('text') or '').strip()==want:
        r=b(n)
        if r: print('TAP %d %d' % ((r[0]+r[2])//2, (r[1]+r[3])//2)); break
else:
    best=None
    for n in tree.iter('node'):
        r=b(n)
        if not r: continue
        cls=n.get('class') or ''
        if n.get('scrollable')=='true' or 'ListView' in cls or 'RecyclerView' in cls:
            if best is None or (r[3]-r[1]) > (best[3]-best[1]): best=r
    if best:
        print('SWIPE %d %d %d %d' % ((best[0]+best[2])//2, best[1]+(best[3]-best[1])*3//4, (best[0]+best[2])//2, best[1]+(best[3]-best[1])//4))
PY
)
    case "${box:-}" in
      TAP*) read -r _ x y <<< "$box"; timeout 15 adb shell input tap "$x" "$y" >/dev/null 2>&1; return 0;;
      SWIPE*) read -r _ x1 y1 x2 y2 <<< "$box"; timeout 20 adb shell input swipe "$x1" "$y1" "$x2" "$y2" 300 >/dev/null 2>&1;;
      *) timeout 20 adb shell input swipe 540 1600 540 800 300 >/dev/null 2>&1;;
    esac
    sleep 1
    tries=$((tries + 1))
  done
  echo "::error::$want is not in the picker after $tries dumps and swipes"
  return 1
}

tap_id() {
  dump_ui /tmp/ui-picker.xml
  local xy
  xy=$(python3 - "$1" <<'PY'
import re,sys,xml.etree.ElementTree as ET
want=":id/"+sys.argv[1]
for n in ET.parse('/tmp/ui-picker.xml').iter('node'):
    if (n.get('resource-id') or '').endswith(want):
        b=[int(v) for v in re.findall(r'\d+', n.get('bounds') or '')]
        if len(b)==4:
            print((b[0]+b[2])//2,(b[1]+b[3])//2); break
PY
)
  read -r x y <<< "${xy:-}"
  [ -n "${x:-}" ] || { echo "::error::no control with id $1 on this screen"; return 1; }
  timeout 15 adb shell input tap "$x" "$y" >/dev/null 2>&1
}

fails=0
note() { echo "::error::$*"; fails=$((fails + 1)); }

restart || exit 1
first=$(chip_text)
say "the app opens showing '$first' (device language)"
[ "$first" = "English" ] || note "the app did not open in English, it opened in '$first'"

# 2. English -> Arabic through the picker, the direction that always worked.
tap_id chip_language || exit 1
tap_text_exact "Arabic" || exit 1
sleep 4
arabic=$(chip_text)
stored=$(stored_lang)
say "after choosing Arabic: chip says '$arabic', stored preference '$stored'"
case "$arabic" in *[أ-ي]*) ;; *) note "the chip does not read Arabic after choosing Arabic ('$arabic')";; esac
[ "$stored" = "ar" ] || note "the stored preference is '$stored' after choosing Arabic, not 'ar'"

# 3. The defect: from the Arabic screen, is English in the list at all?
#    Proven both ways on 2026-12-10, same script, same emulator image: green on
#    7aef3c1 ("Tr.codes() now (MAPS.keys + \"en\").sorted()", run 48439505114) and
#    red on b839bba, the commit before it (run 48441477982), where the failure is
#    this assertion and nothing earlier.
#    The list is sorted by native name, so a missing language is visible by its
#    neighbours as well as by its absence: Welsh (Cymraeg) sits between Czech and
#    Danish, and English belongs immediately before Esperanto. On b839bba
#    Esperanto was the last visible row, so English was missing exactly where it
#    should have been - an independent argument that the array is short rather
#    than the scroll being shallow. Do not "fix" this by scrolling further: the
#    baseline swiped and re-dumped ten times and never found English.
#    The label count on the row above is a count of rows in the visible window,
#    not the length of the array; the two builds both printed 17 while holding
#    lists one entry apart. Read the assertion, not the count.
tap_id chip_language || exit 1
sleep 2
dump_ui /tmp/ui-picker.xml
if python3 - <<'PY'
import xml.etree.ElementTree as ET
texts=[(n.get('text') or '').strip() for n in ET.parse('/tmp/ui-picker.xml').iter('node')]
texts=[t for t in texts if t]
print(":: the list opened from Arabic carries %d labels; first ten: %s" % (len(texts), " | ".join(texts[:10])))
raise SystemExit(0 if "English" in texts else 1)
PY
then say "English is in the list opened from Arabic"
else note "the picker opened from Arabic does not list English"
fi
timeout 30 adb exec-out screencap -p > "$OUT/picker-from-arabic.png"
say "captured picker-from-arabic.png"

tap_text_exact "English" || exit 1
sleep 4

# 4. Back in English, with the preference saying so - no data clearing anywhere in this script.
back=$(chip_text)
stored=$(stored_lang)
say "after choosing English: chip says '$back', stored preference '$stored'"
[ "$back" = "English" ] || note "the chip does not read English after choosing English ('$back')"
[ "$stored" = "en" ] || note "the stored preference is '$stored' after choosing English, not 'en'"
timeout 30 adb exec-out screencap -p > "$OUT/back-in-english.png"
say "captured back-in-english.png"

if [ "$fails" -ne 0 ]; then
  echo "::error::$fails check(s) failed; the picker is not a two-way door yet"
  exit 1
fi
echo ":: the picker round trip holds: English -> Arabic -> English, preference written each way, nothing cleared"
