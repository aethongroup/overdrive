#!/bin/bash
# One emulator session carries the whole batch: boot once, install once, run every check in order, and a screenshot at
# each step. When the emulator's own System UI hangs, the batch voids itself (exit 4) and the recovery is a reboot in
# this same session and the checks again from the first one - a stuck System UI means the window layer is gone, so
# every screen after it would be meaningless. Main, 8 Dec 17:40.
#
# This is a file rather than a multi-line `script:` because the emulator action runs its script with sh, and the same
# logic inline there died with "end of file unexpected (expecting fi)" on run 48096436187 while the batch underneath
# had passed every check.
set +e
bash android/e2e/perms.sh; rc=$?
if [ "$rc" -eq 4 ]; then
  echo "::warning::void run - rebooting the emulator and starting the checks again from the first one"
  adb reboot
  adb wait-for-device
  for i in $(seq 1 120); do
    [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
    sleep 3
  done
  sleep 25
  bash android/e2e/perms.sh; rc=$?
fi
exit $rc
