#!/usr/bin/env bash
# Two photographs of the same screen: the Dashboard's alert band with nothing in it, and with something in it.
#
# A band that has never been seen with content is a band nobody knows the shape of, so the run makes the content
# itself rather than waiting for a phone to overheat: dumpsys battery set temp puts the battery at 45 C, which is
# over the app's own threshold, and the band has to appear. The battery is reset afterwards, and the run fails if
# the band is missing in the first frame or still missing in the second, because a threshold nobody has watched
# cross is a threshold nobody has tested.
set -uo pipefail
OUT=${OUT:-out}
bash android/e2e/wait-ready.sh || exit 1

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
PKG=group.aethon.overdrive
ACT="$PKG/group.aethon.overdrive.MainActivity"

# The emulator starts empty, so this script installs the APK the build just made rather than assuming some other
# script left one behind. Without this the first frame is a refusal: am start fails, nothing has the focus, and
# assert_app_focus stops the run before a single photograph. The grants are the ones the app asks for on its first
# open; the system's own dialogs would otherwise stand in front of the app in the picture.
adb install -r android/app/build/outputs/apk/debug/app-debug.apk || exit 1
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
adb shell appops set $PKG GET_USAGE_STATS allow >/dev/null 2>&1
adb shell cmd deviceidle whitelist +$PKG >/dev/null 2>&1

dump_ui() {   # $1 where to keep it
  adb shell uiautomator dump /sdcard/ui-dash.xml >/dev/null 2>&1
  adb pull /sdcard/ui-dash.xml "$1" >/dev/null 2>&1
}

# Launching is not the same as arriving. Run 48352458890 failed at the first photograph because the launcher still
# held the focus after one am start and forty seconds of waiting, and the only thing the log said was "refusing to
# photograph". The app can be slow to come up on a cold emulator, or it can die on launch, and those want different
# answers: retry the start, and if it still does not arrive say what logcat says about why.
restart() {
  local attempt
  for attempt in 1 2 3; do
    adb shell am force-stop $PKG >/dev/null 2>&1; sleep 1
    adb shell am start -W -n "$ACT" >/dev/null 2>&1
    for i in $(seq 1 20); do
      f=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')
      case "$f" in *"$PKG"*) sleep 3; return 0 ;; esac
      sleep 1
    done
    echo "launch attempt $attempt: the app did not take the focus ($f)"
  done
  echo "::error::the app never came to the front in three launches, so there is nothing to photograph"
  adb logcat -d -s AndroidRuntime:E 2>/dev/null | tail -20
  adb shell ps -A 2>/dev/null | grep -c "$PKG" | sed 's/^/app processes: /'
  return 1
}

# 360dp wide at 3x, the width the owner reads on. Density rather than a made-up resolution: the app lays itself out
# from dp, and a faked size would photograph a phone nobody has.
adb shell wm size reset >/dev/null 2>&1
adb shell wm density 480 >/dev/null 2>&1; sleep 2
restart || exit 1
assert_app_focus
adb exec-out screencap -p > "$OUT/dash-list-empty.png"
adb shell uiautomator dump /sdcard/ui-dash-empty.xml >/dev/null 2>&1
adb pull /sdcard/ui-dash-empty.xml "$OUT/ui-dash-empty.xml" >/dev/null 2>&1
say "captured dash-list-empty.png ($(wc -c < "$OUT/dash-list-empty.png") bytes)"

# 45.0 C: over the app's 40 C threshold, so the band must draw. Battery temperature is tenths of a degree.
adb shell dumpsys battery set temp 450 >/dev/null 2>&1
sleep 4
assert_app_focus
adb exec-out screencap -p > "$OUT/dash-list-band.png"
adb shell uiautomator dump /sdcard/ui-dash-band.xml >/dev/null 2>&1
adb pull /sdcard/ui-dash-band.xml "$OUT/ui-dash-band.xml" >/dev/null 2>&1
say "captured dash-list-band.png ($(wc -c < "$OUT/dash-list-band.png") bytes)"
# Two things, and they are different: the band is on the screen at all (its resource id is in the dump, which is
# the same in every one of the 97 languages), and it carries the reading that tripped it. The id is the check that
# counts; the word only means something on an English phone.
if ! grep -q "dash_band" "$OUT/ui-dash-band.xml" 2>/dev/null; then
  echo "::error::the band did not appear at 45 C, so the threshold or the paint is wrong"
  adb shell dumpsys battery reset >/dev/null 2>&1
  exit 1
fi
if grep -q "dash_band" "$OUT/ui-dash-empty.xml" 2>/dev/null; then
  echo "::error::the band is drawn with nothing to say, so it is on the screen when it should be gone"
  adb shell dumpsys battery reset >/dev/null 2>&1
  exit 1
fi
adb shell dumpsys battery reset >/dev/null 2>&1

# The other dashboard, chosen where the person chooses it: Settings, then the Monitor row, then Cards.
#
# By resource id, not by text. The screen is in one of 97 languages, and "Cards" is also the name of the disclosure
# row on the dashboard itself, so a text tap can press the wrong control in English and no control at all in any
# other language. Every control a capture script presses carries a stable id for exactly this reason.
tap_id() {   # $1 the resource id's name, without the package prefix
  adb shell uiautomator dump /sdcard/ui-dash.xml >/dev/null 2>&1
  adb pull /sdcard/ui-dash.xml /tmp/ui-dash.xml >/dev/null 2>&1
  local xy
  xy=$(python3 - "$1" <<'PY'
import re,sys,xml.etree.ElementTree as ET
want=":id/"+sys.argv[1]
tree=ET.parse('/tmp/ui-dash.xml')
for n in tree.iter('node'):
    if (n.get('resource-id') or '').endswith(want):
        b=[int(v) for v in re.findall(r'\d+', n.get('bounds') or '')]
        if len(b)==4:
            print((b[0]+b[2])//2,(b[1]+b[3])//2); break
PY
)
  read -r x y <<< "${xy:-}"
  if [ -n "${x:-}" ]; then adb shell input tap "$x" "$y" >/dev/null 2>&1; return 0; fi
  # Not a warning. A script that shrugs at a missing control carries on and photographs whatever happens to be in
  # front, then files it under a name that says otherwise; that is how a capture becomes evidence for a screen nobody
  # asked about. The run on 11a9412 did exactly this: the bottom bar had no ids, both taps missed, and the "cards"
  # frame was the list dashboard with a different filename.
  echo "::error::no control with id $1 on this screen"
  return 1
}
tap_id tab_set || exit 1
sleep 2
dump_ui "$OUT/ui-settings.xml"
if ! grep -q "seg_dash_cards" "$OUT/ui-settings.xml" 2>/dev/null; then
  echo "::error::pressed Settings and the Monitor row is not on the screen, so the tap landed somewhere else"
  exit 1
fi
tap_id seg_dash_cards || exit 1
sleep 3
assert_app_focus
adb exec-out screencap -p > "$OUT/dash-cards-360.png"
dump_ui "$OUT/ui-dash-cards.xml"
# The frame has to be the other dashboard, not the same one under a second filename. dash_cards_root is drawn only by
# the Cards stack, and the list frames must not have it.
if ! grep -q "dash_cards_root" "$OUT/ui-dash-cards.xml" 2>/dev/null; then
  echo "::error::pressed Cards and the Cards dashboard is not on the screen, so the frame is not the comparison"
  exit 1
fi
if grep -q "dash_cards_root" "$OUT/ui-dash-empty.xml" 2>/dev/null; then
  echo "::error::the list frame is drawing the Cards dashboard, so the two frames are the same screen"
  exit 1
fi
say "captured dash-cards-360.png ($(wc -c < "$OUT/dash-cards-360.png") bytes)"

# The end of the scroll. The bar floats over the content, so the question is not whether the last row exists but
# whether it can be read: if the scroll container does not reserve the bar's height, the last row stops with its
# bottom behind the bar and no amount of scrolling moves it out. Asked as geometry rather than as a word, because the
# row's label is in whichever of the 97 languages the phone is set to and the bar's position is not.
for i in 1 2 3 4 5 6 7 8; do adb shell input swipe 540 1600 540 500 250; sleep 0.3; done
sleep 1
assert_app_focus
adb exec-out screencap -p > "$OUT/dash-cards-bottom.png"
dump_ui "$OUT/ui-dash-cards-bottom.xml"
python3 - "$OUT/ui-dash-cards-bottom.xml" <<'PY' || exit 1
import re, sys, xml.etree.ElementTree as ET
tree = ET.parse(sys.argv[1])
def box(n):
    b = [int(v) for v in re.findall(r"\d+", n.get("bounds") or "")]
    return b if len(b) == 4 else None
parent = {}
for p in tree.iter():
    for c in p:
        parent[c] = p
def under(n, root):
    while n is not None:
        if n is root:
            return True
        n = parent.get(n)
    return False
# The bar is every tab item, and its top edge is the highest of them. The rows are what is inside the cards stack:
# asking about every text on the screen counted the bar's own five labels as content, which is how this check failed
# a good build on 48353760734 with "the last row ends at 2236 (Monitor)".
tabs = [box(n) for n in tree.iter("node") if re.search(r":id/tab_", (n.get("resource-id") or ""))]
root = next((n for n in tree.iter("node") if (n.get("resource-id") or "").endswith(":id/dash_cards_root")), None)
if not tabs or root is None:
    print("::error::no bottom bar or no cards stack in the dump, so this check has nothing to measure")
    raise SystemExit(1)
bar_top = min(b[1] for b in tabs if b)
deepest, where = -1, ""
for n in tree.iter("node"):
    if not under(n, root) or not (n.get("text") or "").strip():
        continue
    b = box(n)
    if b and b[3] > deepest:
        deepest, where = b[3], n.get("text").strip()
print(f"bar top y={bar_top}, lowest row inside the cards stack ends at y={deepest} ({where!r})")
if deepest > bar_top:
    print(f"::error::the last row ends at y={deepest}, behind the bar at y={bar_top}: the scroll does not reserve the bar's height")
    raise SystemExit(1)
print(f"PASS: the last row clears the bar by {bar_top - deepest}px")
PY
say "captured dash-cards-bottom.png ($(wc -c < "$OUT/dash-cards-bottom.png") bytes)"

# The two states he will actually open it in: light, and Arabic. Pressed the way a person presses them - the theme
# chip and the language chip, both by id - rather than by rewriting the app's preferences behind its back, because a
# frame of a state nobody can reach by tapping is not a frame of the app.
tap_text_exact() {   # $1 the exact text of the thing to press
  adb shell uiautomator dump /sdcard/ui-dash.xml >/dev/null 2>&1
  adb pull /sdcard/ui-dash.xml /tmp/ui-dash.xml >/dev/null 2>&1
  local xy
  xy=$(python3 - "$1" <<'PY'
import re,sys,xml.etree.ElementTree as ET
want=sys.argv[1]
for n in ET.parse('/tmp/ui-dash.xml').iter('node'):
    if (n.get('text') or '').strip()==want:
        b=[int(v) for v in re.findall(r'\d+', n.get('bounds') or '')]
        if len(b)==4:
            print((b[0]+b[2])//2,(b[1]+b[3])//2); break
PY
)
  read -r x y <<< "${xy:-}"
  [ -n "${x:-}" ] || return 1
  adb shell input tap "$x" "$y" >/dev/null 2>&1
}
tap_id chip_theme || exit 1          # Dark -> Light; the chip names the mode the app is in, so one press is enough
sleep 3
tap_id chip_language || exit 1
sleep 2
# The list names each language in the current language's own words, and the phone is in English here, so the row is
# the English name. If that stops being true the tap fails and the run says so rather than photographing English and
# filing it as Arabic.
tap_text_exact "Arabic" || { echo "::error::the language list is not on the screen, or it does not name Arabic in English"; exit 1; }
sleep 4
assert_app_focus
adb exec-out screencap -p > "$OUT/dash-cards-light-ar.png"
dump_ui "$OUT/ui-dash-cards-light-ar.xml"
python3 - "$OUT/ui-dash-cards-light-ar.xml" <<'PY' || exit 1
import re, sys, xml.etree.ElementTree as ET
tree = ET.parse(sys.argv[1])
texts = [n.get("text").strip() for n in tree.iter("node") if (n.get("text") or "").strip()]
arabic = [t for t in texts if re.search(r"[\u0600-\u06FF]", t)]
# A count of Arabic strings proves the frame is not English; it does not prove the frame is Arabic. A half-translated
# screen passes five Arabic strings happily, and a half-translated screen is the defect this app keeps producing. So
# the frame carries both numbers, and the Latin labels themselves: the brand, a chip name and a few unit-bearing
# values belong in Latin, an English row label does not, and a reader can tell which is which from the list.
latin = [t for t in texts if re.fullmatch(r"[A-Za-z0-9 .,%/°:()·&'+-]+", t)]
print(f"arabic strings on the frame: {len(arabic)}; latin-only strings: {len(latin)}")
print("latin-only: " + " | ".join(latin[:14]))
if len(arabic) < 5:
    print("::error::the screen is not in Arabic, so this frame is not the state it is named for")
    raise SystemExit(1)
print("PASS: the screen is drawn in Arabic, with the Latin labels listed above for a reader to judge")
PY
say "captured dash-cards-light-ar.png ($(wc -c < "$OUT/dash-cards-light-ar.png") bytes)"
say "focus=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')"
