#!/bin/bash
# The recording is evidence only if the app ends up in front. A video of the launcher or of a system dialog is a
# picture of something else, and it gets quoted as the start sequence.
assert_app_focus() {
  local f
  f=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | tr -d '\r')
  case "$f" in *group.aethon.overdrive*) return 0 ;; esac
  echo "::error::the app never came to the front, so the recording is not the start sequence ($f)"
  exit 1
}
# The user's rule, 02:33: exactly ONE screen appears before a program - not two in a row, no system splash then an app
# splash, no white flash then a coloured screen then the app. This records the real start of the installed app frame by
# frame and prints the mean colour of every frame, so the sequence is counted from pictures instead of argued from code.
set -u
PKG=group.aethon.overdrive
OUT=$PWD/out/startseq; mkdir -p "$OUT"
# Readiness, not the boot flag: see wait-ready.sh for what that cost on 9 Dec.
bash android/e2e/wait-ready.sh || exit 1

note(){ echo "$1" | tee -a "$OUT/startseq.txt"; }

adb install -r android/app/build/outputs/apk/debug/app-debug.apk || exit 1

# The app asks for what it needs on its first open - Android's own dialog and its own screens, one after another - so
# a script that photographs the app must grant those first, or the system's screens stand in front of the app and the
# picture is of something else. (The prompts themselves are measured in android/e2e/perms.sh.)
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
adb shell appops set $PKG SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
adb shell appops set $PKG GET_USAGE_STATS allow >/dev/null 2>&1
adb shell cmd deviceidle whitelist +$PKG >/dev/null 2>&1
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
adb logcat -c
adb shell am force-stop $PKG; sleep 1

record() {   # record <file> <label>
  adb shell rm -f /sdcard/"$1" >/dev/null 2>&1
  adb shell screenrecord --time-limit 20 --bit-rate 8000000 /sdcard/"$1" &
  local rec=$!
  sleep 2
  note "start of $2 at $(date -u +%H:%M:%S.%N)"
  adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n $PKG/.MainActivity >> "$OUT/startseq.txt" 2>&1
  # The app can take seconds to reach its first frame on an emulator without a GPU, and the opening screen only starts
  # then. Recording stopped as soon as am start returned, which is why an earlier run photographed a black window and
  # no mark: the screen had not been drawn yet. Keep recording for 8 s after the launch, then stop the recorder so the
  # file is finalised.
  sleep 8
  assert_app_focus
  adb shell pkill -INT screenrecord >/dev/null 2>&1 || true
  wait $rec 2>/dev/null || true
  sleep 1
  adb pull /sdcard/"$1" "$OUT/$1" >/dev/null 2>&1 && note "pulled $1 $(wc -c < "$OUT/$1") bytes"
  note "$2 screen: $(adb shell dumpsys window displays | grep -m1 -o 'init=[0-9]*x[0-9]*')"
}

# First open on this device: the case where a launch film used to play. Then a warm restart, for the same question.
record start1.mp4 "first open"
sleep 2
adb shell am force-stop $PKG; sleep 1
record start2.mp4 "restart"
adb shell am force-stop $PKG

for f in start1 start2; do
  mkdir -p "$OUT/$f-frames"
  ffmpeg -y -loglevel error -i "$OUT/$f.mp4" -vf "fps=10,scale=540:-1" "$OUT/$f-frames/f%03d.png" || note "ffmpeg frame extract failed for $f"
  ffmpeg -y -loglevel error -i "$OUT/$f.mp4" -vf "scale=1:1,format=rgb24" -f rawvideo "$OUT/$f.rgb" || note "ffmpeg mean-colour extract failed for $f"
  note "=== $f: mean colour of every frame (10 fps), and where it changes ==="
  python3 - "$OUT" "$f" <<'PY' >> "$OUT/startseq.txt"
import os, sys
d, f = sys.argv[1], sys.argv[2]
raw = open(os.path.join(d, f + '.rgb'), 'rb').read()
rows = [tuple(raw[i:i+3]) for i in range(0, len(raw) - 2, 3)]
prev = None
for i, c in enumerate(rows):
    mark = ''
    if prev is not None and (abs(c[0]-prev[0]) + abs(c[1]-prev[1]) + abs(c[2]-prev[2]) > 20):
        mark = '   <-- screen changes here'
    print('%5.1fs  rgb(%3d,%3d,%3d)%s' % (i / 10.0, c[0], c[1], c[2], mark))
    prev = c
print('frames read:', len(rows))
PY
  note "=== $f: scene cuts reported by ffmpeg ==="
  ffmpeg -y -loglevel info -i "$OUT/$f.mp4" -vf "select='gt(scene,0.05)',showinfo" -f null - 2>&1 | grep -o 'pts_time:[0-9.]*' | sed 's/pts_time:/cut at /' >> "$OUT/startseq.txt" || true
done
adb logcat -d -v time > "$OUT/logcat.txt" 2>/dev/null || true
grep -iE 'aethon|overdrive|FATAL|AndroidRuntime' "$OUT/logcat.txt" | tail -60 >> "$OUT/startseq.txt" || true
adb shell settings put system accelerometer_rotation 1 >/dev/null 2>&1
note "done"
