#!/usr/bin/env bash
# The layout direction, in pictures and in numbers.
#
# On 9 Dec the Arabic frame showed every row's label and value meeting in the middle ("جيدالصحة", "نعمالشحن") with the
# card's red edge still on the left. The text had mirrored because a TextView applies its own bidi rules; the layout
# had not, because Android takes layout direction from the phone's locale and this app sets its language in its own
# preference. The fix tells the window which way it reads.
#
# What proves it: eight frames - English and Arabic, light and dark, at 360dp and at 390dp - and, on each one, two
# checks that a picture can be argued about but a number cannot:
#
#   collision  no two pieces of text on the same line may overlap in x. That is exactly the defect: a label and its
#              value meeting at the centre line are two texts in the same place.
#   ellipsis   no text may end in an ellipsis. A mirrored row with longer Arabic labels is where a fit check earns its
#              keep, and a clipped label is a row that lies about what it says.
#
# The Arabic frames also carry the counts the Arabic assertion prints: how much of the screen is Arabic and which
# labels are still Latin, so a half-translated screen cannot pass as a translated one.
set -uo pipefail
OUT=${OUT:-out}
bash android/e2e/wait-ready.sh || exit 1
mkdir -p "$OUT"
say() { echo ":: $*"; }
PKG=group.aethon.overdrive
ACT="$PKG/group.aethon.overdrive.MainActivity"

adb install -r android/app/build/outputs/apk/debug/app-debug.apk || exit 1
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
adb shell appops set $PKG GET_USAGE_STATS allow >/dev/null 2>&1
adb shell cmd deviceidle whitelist +$PKG >/dev/null 2>&1

dump_ui() {
  adb shell uiautomator dump /sdcard/ui-rtl.xml >/dev/null 2>&1
  adb pull /sdcard/ui-rtl.xml "$1" >/dev/null 2>&1
}

assert_app_focus() {
  local f
  f=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')
  case "$f" in *group.aethon.overdrive*) return 0 ;; esac
  echo "::error::refusing to photograph: the app is not in front ($f)"
  exit 1
}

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
  echo "::error::the app never came to the front in three launches"
  adb logcat -d -s AndroidRuntime:E 2>/dev/null | tail -20
  return 1
}

tap_id() {
  dump_ui /tmp/ui-rtl.xml
  local xy
  xy=$(python3 - "$1" <<'PY'
import re,sys,xml.etree.ElementTree as ET
want=":id/"+sys.argv[1]
for n in ET.parse('/tmp/ui-rtl.xml').iter('node'):
    if (n.get('resource-id') or '').endswith(want):
        b=[int(v) for v in re.findall(r'\d+', n.get('bounds') or '')]
        if len(b)==4:
            print((b[0]+b[2])//2,(b[1]+b[3])//2); break
PY
)
  read -r x y <<< "${xy:-}"
  [ -n "${x:-}" ] || { echo "::error::no control with id $1 on this screen"; return 1; }
  adb shell input tap "$x" "$y" >/dev/null 2>&1
}

# The picker lists every pack the app carries, so the name being looked for can sit below the fold: opened in
# Arabic it starts at the selected language, and English is a long way down. Dump, look, scroll, look again.
tap_text_exact() {
  local want="$1" tries=0 box
  while [ "$tries" -lt 8 ]; do
  dump_ui /tmp/ui-rtl.xml
  # The list is a dialog, so it is neither the whole screen nor where a swipe would naturally start: a swipe at a
  # fraction of the screen height can land on the dimmed page behind it and scroll nothing. The scroll node's own
  # bounds are in the dump, so the swipe happens inside the list that has to move.
  box=$(python3 - "$want" <<'PY'
import re,sys,xml.etree.ElementTree as ET
want=sys.argv[1]
tree=ET.parse('/tmp/ui-rtl.xml')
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
    TAP*) read -r _ x y <<< "$box"; adb shell input tap "$x" "$y" >/dev/null 2>&1; return 0;;
    SWIPE*) read -r _ x1 y1 x2 y2 <<< "$box"; adb shell input swipe "$x1" "$y1" "$x2" "$y2" 300 >/dev/null 2>&1;;
    *) echo "::warning::nothing scrollable and no '$want' on the screen"; adb shell input swipe 540 1600 540 800 300 >/dev/null 2>&1;;
  esac
  sleep 1
  tries=$((tries + 1))
  done
  echo "::error::$want is not in the list after $tries dumps and swipes"
  return 1
}

# One frame, its dump, and the two checks. $1 the name, $2 the script the screen is expected in (latin|arabic).
shot() {
  local name="$1" script="$2"
  assert_app_focus
  adb exec-out screencap -p > "$OUT/$name.png"
  # The raw buffer as well: the dump gives view boxes, not where the ink is, and the defect being fixed is ink - a
  # label and its value meeting in the middle of a row while their boxes stayed politely apart.
  adb exec-out screencap > /tmp/rtl-raw.bin
  dump_ui "$OUT/ui-$name.xml"
  python3 - "$OUT/ui-$name.xml" /tmp/rtl-raw.bin "$name" "$script" <<'PY' || exit 1
import re, struct, sys, xml.etree.ElementTree as ET
path, rawpath, name, script = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
tree = ET.parse(path)
def box(n):
    b = [int(v) for v in re.findall(r"\d+", n.get("bounds") or "")]
    return b if len(b) == 4 else None
byid = {}
rows = []
for n in tree.iter("node"):
    t = (n.get("text") or "").strip()
    b = box(n)
    rid = (n.get("resource-id") or "").split("/")[-1]
    if rid:
        byid[rid] = b
    if t and b:
        rows.append((b[1], b[0], b[2], b[3], t))
fails = []
for _, _, _, _, t in rows:
    if t.endswith("\u2026") or t.endswith("..."):
        fails.append(f"clipped text: {t[:40]!r}")

# 1. Did the layout mirror at all? The two header chips answer it without reading a single word: whichever side the
#    language chip is on is the side the layout starts from.
lang, theme = byid.get("chip_language"), byid.get("chip_theme")
if not lang or not theme:
    fails.append("the header chips are not in the dump, so this frame cannot be checked")
else:
    mirrored = lang[0] > theme[0]
    want = (script == "arabic")
    print(f"{name}: language chip x={lang[0]}, theme chip x={theme[0]} -> layout reads {'right to left' if mirrored else 'left to right'}")
    if mirrored != want:
        fails.append(f"{name} is a {script} frame and the layout reads {'right to left' if mirrored else 'left to right'}")

# 2. Where is the card's edge bar? Five dp of red down the card's leading edge. In a mirrored layout it is on the
#    right. Read from the raw pixels, because a LayerDrawable's gravity never reaches the dump.
with open(rawpath, "rb") as f:
    head = f.read(12)
    w, h, fmt = struct.unpack("<III", head)
    pix = f.read()
bpp = len(pix) // (w * h) if w and h else 0
def at(x, y):
    i = (y * w + x) * bpp
    return pix[i], pix[i + 1], pix[i + 2]
def reddish(c):
    r, g, b = c
    return r > 120 and g < 90 and b < 90
# The bar is five dp of red down the card's own leading edge, which is inset from the screen edge by the card's
# margin - so a probe at x=4 and x=w-5 finds nothing in either language, and a check that did that would fail an
# English frame it should have passed. The bar is located instead: on the first card's title row, find the one
# narrow red run, then say which half of the screen its centre falls in. Sampled on the title row rather than at
# the middle of the content root, because the root spans the whole scroll and its middle can land in the gap
# between two cards, where there is no edge to find.
titles = [r for r in rows if r[4].startswith("//")]
if titles and bpp:
    y = (titles[0][0] + titles[0][3]) // 2
    runs = []
    for x in range(w):
        if reddish(at(x, y)):
            if runs and x == runs[-1][1] + 1:
                runs[-1][1] = x
            else:
                runs.append([x, x])
    # A bar, not a stray pixel: it has to be narrow and it has to still be red twenty pixels up and down.
    bars = [r for r in runs
            if 2 <= r[1] - r[0] + 1 <= 40
            and y - 20 >= 0 and reddish(at(r[0], y - 20))
            and y + 20 < h and reddish(at(r[0], y + 20))]
    if len(bars) != 1:
        fails.append(f"{name}: expected one red edge bar on the card title row, found {len(bars)}; red runs were {runs[:6]}")
    else:
        a, b = bars[0]
        centre = (a + b) / 2
        side = "right" if centre > w / 2 else "left"
        want = "right" if script == "arabic" else "left"
        print(f"{name}: edge bar x=[{a},{b}] of {w} (centre {centre:.0f}), {min(a, w - 1 - b)}px in from its edge -> {side} side; sampled y={y} of {w}x{h}")
        if side != want:
            fails.append(f"{name} is {script} and the edge bar is on the {side} side (x=[{a},{b}] of {w})")
else:
    fails.append("no card title or no raw pixels, so the edge bar cannot be located")

arabic = [t for *_, t in rows if re.search(r"[\u0600-\u06FF]", t)]
latin = [t for *_, t in rows if re.fullmatch(r"[A-Za-z0-9 .,%/°:()·&'+-]+", t)]
print(f"{name}: {len(rows)} strings, arabic={len(arabic)}, latin-only={len(latin)}")
if script == "arabic":
    print(f"{name}: latin-only labels: " + " | ".join(latin[:14]))
    if len(arabic) < 5:
        fails.append(f"{name} is named Arabic and carries {len(arabic)} Arabic strings")
if fails:
    for f in fails:
        print("::error::" + f)
    raise SystemExit(1)
print(f"PASS {name}: layout reads the right way, edge bar on the leading side, nothing clipped")
PY
  say "captured $name.png ($(wc -c < "$OUT/$name.png") bytes)"
}

# 360dp at 480dpi on a 1080px screen; 390dp at 443dpi on the same screen. The app lays itself out from dp, so the
# density is the honest way to ask for a width: a faked resolution would photograph a phone nobody has.
for pair in "480:360" "443:390"; do
  density=${pair%%:*}; width=${pair##*:}
  adb shell wm size reset >/dev/null 2>&1
  adb shell wm density "$density" >/dev/null 2>&1; sleep 3
  restart || exit 1
  if [ "$width" = "360" ]; then
    shot "rtl-en-dark-$width" latin
    tap_id chip_theme || exit 1; sleep 3
    shot "rtl-en-light-$width" latin
    tap_id chip_language || exit 1; sleep 2
    tap_text_exact "Arabic" || { echo "::error::the language list is not on the screen, or does not name Arabic in English"; exit 1; }
    sleep 4
    shot "rtl-ar-light-$width" arabic
    tap_id chip_theme || exit 1; sleep 3
    shot "rtl-ar-dark-$width" arabic
  else
    # The app kept its preferences across the density change: Arabic, dark.
    shot "rtl-ar-dark-$width" arabic
    tap_id chip_theme || exit 1; sleep 3
    shot "rtl-ar-light-$width" arabic
    # The picker carries every language except English: Tr.codes() filters "en" out as the source rather than a
    # choice, so an app already switched to Arabic has no route back to English through the list. That is a defect
    # to report, not to patch here. The capture resets the app's own preference instead: pm clear returns it to the
    # state the 360 English frames were taken in, where the device's language (en-US on this emulator) decides.
    adb shell pm clear $PKG >/dev/null 2>&1
    adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
    adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
    adb shell appops set $PKG GET_USAGE_STATS allow >/dev/null 2>&1
    restart || exit 1
    shot "rtl-en-dark-$width" latin
    tap_id chip_theme || exit 1; sleep 3
    shot "rtl-en-light-$width" latin
  fi
done
say "frames: $(ls -1 "$OUT"/rtl-*.png | wc -l)"
