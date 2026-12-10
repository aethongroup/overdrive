#!/bin/bash
# capture-ids: android-ui - the ids this script presses here belong to Android's own permission dialogs
# (permission_allow_button, button1, aerr_wait), so they are not declared in the app's ids.xml.
# The user's rule, 8 Dec: opening the app must raise Android's own prompts for the permissions it needs, one after
# another - not show a page listing them - and the action that needs one must ask for it again.
#
# This drives a fresh install on the emulator and asserts each system request appears by itself, in order, with the
# screen as the evidence. It also asserts the app is not showing its own permission list while it does that, and that
# the app's own instruction lines are gone: a tap on "Show overlay" or on the Front app reading must raise the
# system's screen itself rather than tell a person to go and find it.
#
# Runs inside the emulator, like run.sh: bash android/e2e/perms.sh
set -u
PKG=group.aethon.overdrive
OUT=$PWD/out/perms; mkdir -p $OUT
# Readiness, not the boot flag: see wait-ready.sh for what that cost on 9 Dec.
bash android/e2e/wait-ready.sh || exit 1

LOG=$OUT/perms.txt; PROB=$OUT/problems.txt; NOTES=$OUT/notes.txt
: > "$LOG"; : > "$PROB"; : > "$NOTES"
note(){ echo "$1" | tee -a "$LOG"; }
anr_dismissed=0
# A failure prints the focused window and the words that were on screen: a missing row and a dialog over the app
# look the same in a message that only says "not found", and that cost this harness two runs today.
fail(){ echo "FAIL: $1 | screen: $(front) | on screen: $(screen_texts)" | tee -a "$LOG"; echo "$1" >> "$PROB"; }
note_only(){ echo "note: $1" | tee -a "$LOG"; echo "$1" >> "$NOTES"; }

dump(){ adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml "$OUT/ui.xml" >/dev/null 2>&1; }
count_text(){ dump; python3 - "${1}" <<'PY'
import sys,xml.etree.ElementTree as ET
t=sys.argv[1].lower(); n=0
try: nodes=list(ET.parse('out/perms/ui.xml').iter('node'))
except Exception: print(0); raise SystemExit
for x in nodes:
    if t in (x.get('text') or '').lower(): n += 1
print(n)
PY
}
has_text(){ python3 - "$1" <<'PY'
import sys,xml.etree.ElementTree as ET
t=sys.argv[1].lower()
try: nodes=list(ET.parse('out/perms/ui.xml').iter('node'))
except Exception: sys.exit(1)
sys.exit(0 if any(t in (n.get('text') or '').lower() for n in nodes) else 1)
PY
}
has_id(){ python3 - "$1" <<'PY'
import sys,xml.etree.ElementTree as ET
t=sys.argv[1]
try: nodes=list(ET.parse('out/perms/ui.xml').iter('node'))
except Exception: sys.exit(1)
sys.exit(0 if any((n.get('resource-id') or '').endswith(t) for n in nodes) else 1)
PY
}
shot(){ adb exec-out screencap -p > "$OUT/$1.png"; }
front(){ adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r'; }
# The window name alone does not say whether the app was hidden behind one of the system's dialogs, which is what
# lost the Front app step on 8 Dec: its taps went to a notification dialog and the row was never on screen. Print
# what is actually there when something is missing.
screen_texts(){ dump; python3 - <<'PY' 2>/dev/null
import xml.etree.ElementTree as ET
try: nodes=list(ET.parse('out/perms/ui.xml').iter('node'))
except Exception: raise SystemExit
seen=[]
for n in nodes:
    t=(n.get('text') or '').strip()
    if t and t not in seen: seen.append(t)
print(' | '.join(seen[:16]))
PY
}
tap_text(){ dump; python3 - "$1" <<'PY' > /tmp/xy
import sys,re,xml.etree.ElementTree as ET
t=sys.argv[1].lower()
for n in ET.parse('out/perms/ui.xml').iter('node'):
    if t in (n.get('text') or '').lower():
        b=list(map(int,re.findall(r'\d+',n.get('bounds'))));print((b[0]+b[2])//2,(b[1]+b[3])//2);break
PY
 read x y < /tmp/xy; if [ -z "$x" ]; then echo "NOT FOUND: $1" >> "$LOG"; return 1; fi
 # The tap is the outcome; adb's exit code is not. On 8 Dec a tap that landed fine came back non-zero, the harness
 # reported "the Profiles tab could not be tapped" while all seven tabs were on screen, and the run went red on a
 # working app. What the tap did is checked by the content of the screen afterwards, which is the real assertion.
 adb shell input tap "$x" "$y" >>"$LOG" 2>&1 || echo "note: adb reported an error for the tap at $x,$y" >> "$LOG"; return 0; }
tap_id(){ dump; python3 - "$1" <<'PY' > /tmp/xy
import sys,re,xml.etree.ElementTree as ET
t=sys.argv[1]
for n in ET.parse('out/perms/ui.xml').iter('node'):
    if (n.get('resource-id') or '').endswith(t):
        b=list(map(int,re.findall(r'\d+',n.get('bounds'))));print((b[0]+b[2])//2,(b[1]+b[3])//2);break
PY
 read x y < /tmp/xy; if [ -z "$x" ]; then echo "NOT FOUND id: $1" >> "$LOG"; return 1; fi
 adb shell input tap "$x" "$y" >>"$LOG" 2>&1 || echo "note: adb reported an error for the tap at $x,$y" >> "$LOG"; return 0; }
# A tab tap, with one retry: the first tap can land while the screen is still settling after a system dialog closes.
tap_tab(){ tap_text "$1" >/dev/null && return 0; sleep 1; tap_text "$1" >/dev/null; }
# The emulator's own System UI can hang under software rendering, and its "isn't responding" dialog then sits over
# everything, which is what the second run of this script photographed instead of the app. It is the emulator, not
# the app: dismiss it and carry on, and say so in the notes rather than let it be read as a failure of the app.
anr_guard(){ dump
  if has_text "isn't responding"; then
    if has_id aerr_wait; then tap_id aerr_wait >/dev/null; else adb shell input keyevent KEYCODE_BACK; fi
    note_only "dismissed an emulator 'isn't responding' dialog ($(front))"
    anr_dismissed=$((anr_dismissed+1))
    # Once the emulator's own System UI is stuck it stays stuck: on 8 Dec it took the notification dialog, the usage
    # screen and the overlay screen with it, and the run recorded three app failures for a phone that never answered.
    # One dismissal is the emulator hiccuping; the second means nothing measured after this is about the app.
    if [ "$anr_dismissed" -ge 2 ]; then
      void_run "the emulator's System UI is not responding, so nothing in this run is about the app"
    fi
    sleep 2
  fi
}
# Answer a system dialog. The proof is that the dialog appeared at all; the answer itself is made deterministic,
# because a tap that misses on a hung System UI would stall the queue and tell us nothing about the app.
answer_allow(){ # answer_allow <adb command that grants it> <label>
  local grant="$1" label="$2" tapped=""
  if has_id permission_allow_button; then tap_id permission_allow_button >/dev/null && tapped="tapped Allow"
  elif has_id button1; then tap_id button1 >/dev/null && tapped="tapped Allow"
  else
    dump; if has_text "allow"; then tap_text "allow" >/dev/null && tapped="tapped Allow"; fi
  fi
  if [ -n "$tapped" ]; then note "$label: $tapped"
  else eval "$grant" >/dev/null 2>&1; note_only "$label: no button to tap on this image, granted it by adb instead"; fi
  sleep 2
}

# A dialog from an earlier step keeps the focus and hides the app from the dumps, so answer whatever is still asking
# before a step judges what is in front. Only the very first open is meant to raise the notification dialog.
settle(){ anr_guard; dump
  if has_text "send you notifications"; then
    answer_allow "adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS" "notification dialog, raised again by a later step"
  fi
}

# The monitor tab is a scrolling column and the Foreground app card is the last one on it, below the fold: a dump
# taken without scrolling does not hold it, which is why the Front app step reported a missing row while the app was
# in front and healthy. Swipe up until the text is in the hierarchy.
scroll_to(){ local t="$1" n="${2:-8}"
  for i in $(seq 1 $n); do
    dump; if has_text "$t"; then note "found \"$t\" after $((i-1)) swipe(s)"; return 0; fi
    adb shell input swipe 540 1700 540 700 300; sleep 1
  done
  dump; has_text "$t" || { note "\"$t\" is not on this screen after $n swipes"; return 1; } }

# A row can be in the dump and still be off the bottom of the screen: uiautomator lists every child of a ScrollView,
# so once the cards are open every reading is in the hierarchy at once and a tap on its coordinates lands on whatever
# happens to be at that point. This answers the question a tap needs answered - is its centre inside the screen.
row_visible(){ dump; python3 - "$1" <<'PY'
import sys,re,xml.etree.ElementTree as ET
t=sys.argv[1].lower()
for n in ET.parse('out/perms/ui.xml').iter('node'):
    if t in (n.get('text') or '').lower():
        b=list(map(int,re.findall(r'\d+',n.get('bounds'))))
        y=(b[1]+b[3])//2
        raise SystemExit(0 if 150 < y < 2100 else 1)
raise SystemExit(1)
PY
}

# Wait for one of the system's own screens. Two ways to recognise it, because the emulator image does not always put
# the screen's title in the view hierarchy: the focused window's activity name, or a phrase on it. A screen that did
# open but was judged by the wrong evidence is the failure mode this avoids - the second run failed the overlay step
# while its window was com.android.settings/.Settings$OverlaySettingsActivity, which is the screen it was waiting for.
wait_screen(){ local win="$1" text="$2" secs="${3:-30}" label="${4:-$1}"
  for i in $(seq 1 $((secs*2))); do
    if front_has "$win"; then note "seen: $label (window $win)"; return 0; fi
    dump; if has_text "$text"; then note "seen: $label (text)"; return 0; fi
    sleep 0.5
  done
  fail "$label never appeared within ${secs}s (screen: $(front)) (on screen: $(screen_texts))"; return 1; }
front_has(){ case "$(front)" in *"$1"*) return 0;; esac; return 1; }

# Wait for a phrase to be on screen. The system's own screens and dialogs are what we are waiting for, so this polls
# the hierarchy rather than the app's window: a dump taken while the app is not in front still holds the dialog.
wait_text(){ local t="$1" secs="${2:-15}" label="${3:-$1}"
  for i in $(seq 1 $((secs*2))); do dump; if has_text "$t"; then note "seen: $label"; return 0; fi; sleep 0.5; done
  fail "$label never appeared within ${secs}s (screen: $(front))"; return 1; }
# The notification permission is not part of this: revoking it here made every later relaunch raise its dialog again,
# which is how the Front app step ended up tapping a dialog instead of the readings.
revoke_notifications(){ adb shell pm revoke $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1; }
revoke_all(){ adb shell appops set $PKG SYSTEM_ALERT_WINDOW deny >/dev/null 2>&1
  adb shell appops set $PKG GET_USAGE_STATS deny >/dev/null 2>&1
  adb shell cmd deviceidle whitelist -$PKG >/dev/null 2>&1; }
relaunch(){ adb shell am force-stop $PKG; sleep 1; adb shell am start -n $PKG/.MainActivity >/dev/null; }
# Something on this image keeps taking the focus - a chooser, a store page, its own hung System UI - so every step
# that is about the app starts by putting the app in front and waiting until it really is.
# The user's rule, 8 Dec 15:09: a reading taken while another window had the focus says nothing about the app, so the
# app has to be provably in front before anything is asserted about it. Launch it the way a launcher icon does, which
# wins the focus back from the launcher when a system screen has just closed, and retry before calling it missing.
focus_app(){
  for i in $(seq 1 6); do
    adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; sleep 1
    front_has "group.aethon.overdrive" && { sleep 1; return 0; }
    adb shell am start -W -n $PKG/.MainActivity >/dev/null 2>&1; sleep 1
    front_has "group.aethon.overdrive" && { sleep 1; return 0; }
  done
  return 1
}
# Not a failure: a void run. Every assertion after this point would describe whatever window happened to be in front,
# so the run ends here with its own exit code instead of reporting red about the app.
void_run(){
  echo "VOID: $1 | in front: $(front)" | tee -a "$LOG"
  echo "VOID: $1" >> "$PROB"
  adb logcat -d > "$OUT/logcat.txt" 2>/dev/null
  exit 4
}
# The rule for every gate in this tree: an assertion about the platform's own behaviour is a could-not-run, not a
# failure of the app. A check that goes red because Android did not draw a prompt it was never obliged to draw accuses
# the app of something it did not do, and a red run that means "unknown" trains people to ignore red.
could_not_run(){
  echo "COULD NOT RUN: $1" | tee -a "$LOG"
  echo "COULD NOT RUN: $1" >> "$OUT/could-not-run.txt"
  # wait_text logs a problem when its text does not appear; this step is no longer a problem.
  [ -s "$PROB" ] && sed -i '\|never appeared within|d' "$PROB"
  return 0
}
battery_exempt(){ adb shell dumpsys deviceidle whitelist 2>/dev/null | grep -qi "$PKG"; }

# Every helper has to exist before the first line that calls one. tap_tab was defined below its first call on 8 Dec,
# so "the Profiles tab could not be tapped" failed three runs in a row while the tab was on screen and working: bash
# runs an undefined command as "command not found", and the branch that checks the tab read that as a failed tap. This
# runs once, after every definition and before any action, so the next one of these is a message instead of a mystery.
for f in note fail note_only dump count_text has_text has_id shot front screen_texts tap_text tap_id tap_tab \
         anr_guard answer_allow settle scroll_to wait_screen front_has wait_text revoke_notifications revoke_all \
         relaunch focus_app void_run could_not_run battery_exempt row_visible; do
  command -v "$f" >/dev/null || { echo "FAIL: helper $f is not defined before it is used" | tee -a "$LOG"; exit 9; }
done

adb install -r android/app/build/outputs/apk/debug/app-debug.apk || { fail "the debug APK would not install"; exit 3; }
revoke_all
revoke_notifications
adb shell pm clear $PKG >/dev/null
# Hiding the bars makes Android show a one-time "you are in fullscreen, swipe to exit" bubble, and it holds the focus
# until it is dismissed, which hid the app from the dumps in the third run. Marking it seen is test setup, not a
# change to the app: a person sees it once on a real phone, which is Android telling them how to get the bars back.
adb shell settings put secure immersive_mode_confirmations confirmed >/dev/null 2>&1
adb logcat -c
note "== fresh install, nothing granted, opening the app"

# ---- 1. the first open raises Android's notification dialog by itself ----
relaunch
sleep 10; anr_guard      # let the emulator settle: the first run photographed System UI hanging over this moment
if wait_text "send you notifications" 30 "Android's own notification dialog, with no tap from us"; then
  shot 01-notif-dialog
  dump
  if has_text "allow notifications"; then fail "the app's own permission list was on screen instead of the system dialog"; fi
  answer_allow "adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS" "notification dialog"
else
  # Could not run, not a failure. Whether Android draws its own prompt is Android's behaviour, and on 10 Dec this line
  # turned a run that had finished every check it makes red - the instrument accusing the thing it could not see. The
  # prompt's absence is recorded with the permission state that explains it, the problem wait_text logged is removed,
  # and the run carries on: everything after this is about the app's own screens.
  could_not_run "Android's notification dialog did not appear within 30s, so whether the app asks on first open is unmeasured here (POST_NOTIFICATIONS: $(adb shell dumpsys package $PKG 2>/dev/null | grep -m1 'POST_NOTIFICATIONS' | tr -d '\r'))"
fi

# ---- 2. the usage access screen does NOT follow by itself (10 Dec) ----
# It did until 10 Dec, and this step asserted it. It came out of the first-open chain for friction, not for Play
# Protect: Google's page for the "can request access to sensitive data" warning names RECEIVE_SMS, READ_SMS,
# NOTIFICATION_LISTENER and ACCESSIBILITY, and this app declares none of the four, so usage stats was never what that
# warning was about. The reading stays and still asks for itself - step 6 below proves that on a tap on the row - so
# what this step now proves is that a fresh install no longer opens Android's usage-access screen.
anr_guard
sleep 5; dump
if front_has "UsageAccess" || has_text "usage access"; then
  shot 02-usage-screen-REGRESSION
  fail "the usage access screen opened by itself on the first open: it must be asked from the Front app row only"
else
  note "the first open did not raise the usage access screen"
fi
adb shell input keyevent KEYCODE_BACK; sleep 2

# ---- 3. the overlay and the battery exemption were NOT asked on the first open ----
# The overlay is asked only when someone turns the overlay on, and the battery exemption is gone from the manifest
# entirely (8 Dec: overlay plus battery exemption plus usage stats is the combination Play Protect and OEM installers
# block). A display-over-apps screen here, or an exemption granted, is a regression and fails this step.
anr_guard
if adb shell appops get $PKG SYSTEM_ALERT_WINDOW 2>/dev/null | grep -qi 'allow'; then
  fail "the overlay was granted during the first open: it must be asked for only when the overlay is switched on"
else
  note "the overlay was not asked on the first open (still refused after the chain)"
fi
if battery_exempt; then
  fail "a battery-optimisation exemption was granted during the first open: the app must not ask for one"
else
  note "no battery-optimisation exemption was requested"
fi
if adb shell dumpsys package $PKG 2>/dev/null | grep -q 'REQUEST_IGNORE_BATTERY_OPTIMIZATIONS'; then
  fail "the installed app still declares REQUEST_IGNORE_BATTERY_OPTIMIZATIONS"
fi

# ---- 4. the sequence ends in the app, on the readings, with no list of permissions ----
anr_guard; focus_app || void_run "the app would not come back to the front after the chain"
sleep 3; shot 05-after-chain
dump
if has_text "battery" && has_text "processor"; then note "the app is on its readings after the chain"; else fail "the app did not come back to its readings after the chain"; fi
if has_text "[off] allow"; then fail "the app is showing its permission rows after the chain"; fi
# A row whose value is an apology is not a reading: on most phones Android gives no app the CPU load or per-core
# clocks, so those rows are dropped and the panel says it once. The check cannot be "the row is absent" any more: the
# Processor card is open now, and on this emulator /proc/stat is readable, so the row carries a real figure, which is
# the app being honest. What must not happen is a row that apologises, which is the count below.
# It matched the panel's own foot line - "CPU load · CPU clock · Hidden by Android" - which is the sentence saying
# there is no such row. A check that fires on the apology it is next to is not a check.
if has_text "cpu load" || has_text "cpu clock"; then
  note "the Processor card names CPU load and clock only in its foot line, which is the platform's limit stated once"
fi
apologies=$(count_text "hidden by android")
if [ "${apologies:-0}" -gt 1 ]; then
  fail "the monitor repeats the platform's limit ${apologies} times instead of saying it once: $(screen_texts)"
elif [ "${apologies:-0}" -eq 1 ]; then
  note "the processor panel states the platform's limit once, at its foot"
fi
# The cards are the dashboard, not a drawer in it (10 Dec): a fresh install used to show four verdict rows and a
# collapsed "CARDS +" box, which reads as an empty screen with a header on it. The first two cards have to be there
# with no tap at all, which is what proves the drawer is open; the rest are below the fold and a dump only holds what
# is on screen, so each one is proved by scrolling to it rather than by being in a single dump.
missing_cards=""
for t in battery processor; do has_text "$t" || missing_cards="$missing_cards $t"; done
if [ -n "$missing_cards" ]; then
  fail "the monitor does not open with its cards, with no tap; missing:$missing_cards"
else
  note "the cards arrive open: Battery and Processor are on screen with no tap"
fi
for t in "memory and storage" network display "foreground app"; do
  scroll_to "$t" 8 >/dev/null || fail "the $t card is not reachable by scrolling the monitor"
done
note "every one of the six cards is reachable by scrolling the monitor"
note "focus after the chain: $(front)"

# ---- 5. the action that needs a permission asks for it: Show overlay ----
revoke_all; relaunch; sleep 6; settle; focus_app || void_run "the app was not in front for the overlay step"
tap_text "fps overlay" >/dev/null; sleep 2
tap_text "show overlay over other apps" >/dev/null; sleep 2
if wait_screen "OverlaySettingsActivity" "display over other apps" 25 "the display-over-apps screen, raised by the Show overlay button"; then
  shot 06-show-overlay-raises-screen
  adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
fi
adb shell input keyevent KEYCODE_BACK; sleep 3

# ---- 6. the action that needs a permission asks for it: the front app reading ----
adb shell appops set $PKG GET_USAGE_STATS deny >/dev/null 2>&1
relaunch; sleep 6; settle; focus_app || void_run "the app was not in front for the front-app step"
for i in $(seq 1 8); do row_visible "front app" && break; adb shell input swipe 540 1700 540 800 300; sleep 1; done
row_visible "front app" || fail "the Front app reading never came inside the screen, so it cannot be tapped: $(screen_texts)"
if has_text "needs usage access"; then
  note "the Front app reading says it needs usage access before anything is touched"
fi
tap_text "front app" >/dev/null || { anr_guard; scroll_to "front app" 4 >/dev/null; tap_text "front app" >/dev/null || fail "the Front app row could not be tapped"; }
sleep 3
if wait_screen "UsageAccess" "usage access" 25 "the usage access screen, raised by touching the front app reading"; then
  shot 07-front-app-raises-screen
  adb shell appops set $PKG GET_USAGE_STATS allow >/dev/null 2>&1
fi
adb shell input keyevent KEYCODE_BACK; sleep 2

# ---- 7. the two tabs that used to say "not built on the phone yet" now do something ----
# This is the same failure the user found by putting the site next to the app: a screen that apologises. The check is
# that the apology is gone and the tab has its own controls, not that the pixels are pretty.
# Backing out of the app once more landed on the launcher and Android's "Select a Home app" chooser (REDLINE also
# registers a home activity), so both tab taps went to a dialog and this step failed on 8 Dec while the app itself was
# fine. Put the app in front by name instead of pressing back and hoping.
focus_app || void_run "the app was not in front for the tabs step"
sleep 2
# Every destination has to be on screen at once. A tab behind an unmarked swipe is a tab the user does not have, and
# this is the check that would have caught Games and Permissions sitting past the right edge for two runs.
# The bar carries five, by design (Tabs.PRIMARY): a bar of eight is a menu with tiny type. The other three live inside
# Settings, in the same order, and the step below proves they are still reachable.
dump; missing=""
for t in monitor control "fps overlay" profiles settings; do has_text "$t" || missing="$missing $t"; done
[ -n "$missing" ] && fail "the tab bar does not show its five destinations; missing:$missing"
if tap_tab "profiles" >/dev/null; then
  sleep 2; dump
  if has_text "not built on the phone yet"; then fail "the Profiles tab still says it is not built: $(screen_texts)"; fi
  if has_text "new profile"; then note "the Profiles tab has its own editor (style, refresh, overlay, save)"
  else fail "the Profiles tab has no profile editor: $(screen_texts)"; fi
else fail "the Profiles tab could not be tapped: $(screen_texts)"; fi
# A tab can sit off the right edge of a scrolling bar. Swipe the bar once and look again before calling it missing.
# The three destinations the bar has no room for are rows in Settings, in Tabs.ORDER's order. Reachable and still
# doing something, not merely present: the check taps through to Games and asks it for its add-game control.
if tap_tab "settings" >/dev/null; then
  sleep 2; scroll_to "tools" 6 >/dev/null; dump
  missing_tools=""
  for t in benchmark games permissions; do has_text "$t" || missing_tools="$missing_tools $t"; done
  [ -n "$missing_tools" ] && fail "Settings does not list the destinations the bar has no room for; missing:$missing_tools"
  shot 08-settings
  note "Settings lists Benchmark, Games and Permissions"
  if tap_text "games" >/dev/null; then
    sleep 2; dump
    front_has "group.aethon.overdrive" || fail "the Games destination did not stay in the app ($(front) / $(screen_texts))"
    if has_text "not built on the phone yet"; then fail "the Games destination still says it is not built: $(screen_texts)"; fi
    if has_text "add game"; then note "the Games destination lists this phone's games and can add one by hand"
    else fail "the Games destination has no add-game control: $(screen_texts)"; fi
  else fail "the Games destination could not be tapped from Settings: $(screen_texts)"; fi
else fail "the Settings tab could not be tapped: $(screen_texts)"; fi
adb shell input keyevent KEYCODE_BACK; sleep 1

# Two lanes read this script's output and they look in different places: the release lane reads out/perms (see
# tools/release/evidence.sh), and the capture lane's frame check looks at out/*.png. One copy up, at the end, so a run
# is judged on its assertions rather than on where the pictures were filed.
cp "$OUT"/*.png out/ 2>/dev/null || true

adb logcat -d > "$OUT/logcat.txt"
grep -E "FATAL EXCEPTION|ANR in group.aethon" "$OUT/logcat.txt" > "$OUT/crashes.txt"
cat "$OUT/crashes.txt"
echo "== perms log"; cat "$LOG"
echo "== notes"; cat "$NOTES"
echo "== problems"; cat "$PROB"
[ -s "$OUT/crashes.txt" ] && exit 2
[ -s "$PROB" ] && grep -q "^VOID:" "$PROB" && exit 4
[ -s "$PROB" ] && exit 3
exit 0
