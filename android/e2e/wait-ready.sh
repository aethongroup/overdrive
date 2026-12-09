#!/bin/bash
# Booted is not ready.
#
# The emulator reports sys.boot_completed before Android's own providers answer. On 9 Dec that cost four runs in one
# batch: one installed the APK while the settings provider was still starting ("Cannot access system provider:
# 'settings' before system providers are installed"), one found nothing in front the instant it looked
# (mCurrentFocus=null), and two photographed nothing because the phone's own System UI had hung and its "isn't
# responding" box held the focus. Each of those is the same fault: a signal that says ready while the thing is not.
#
# So the readiness here is the two services every screen depends on answering, not the boot flag. And the two system
# windows that are not the app - the immersive-mode confirmation and the error box - are silenced before the app is
# ever started, so a picture of the app cannot be a picture of a system dialog.
set -u
wait_for(){ local what="$1" cmd="$2" limit="${3:-120}" i=0 out=""
  while [ "$i" -lt "$limit" ]; do
    out=$(eval "$cmd" 2>/dev/null | tr -d '\r')
    case "$out" in ""|null|"null") ;; *) echo "ready: $what answered ($out) after ${i}s"; return 0 ;; esac
    sleep 1; i=$((i+1))
  done
  echo "::error::the $what never answered within ${limit}s, so anything photographed now is a half-started phone"
  exit 1; }
adb wait-for-device
wait_for "settings provider" "adb shell settings get global device_provisioned" 180
wait_for "activity manager" "adb shell am get-current-user" 120
adb shell settings put secure immersive_mode_confirmations confirmed >/dev/null 2>&1
adb shell settings put global hide_error_dialogs 1 >/dev/null 2>&1
adb shell settings put global window_animation_scale 0.0 >/dev/null 2>&1
adb shell settings put global transition_animation_scale 0.0 >/dev/null 2>&1
adb shell settings put global animator_duration_scale 0.0 >/dev/null 2>&1
# The emulator image ships Chrome, and it opens its own first-run screen when it feels like it: on 9 Dec that screen
# held the focus and the app was never in front, so the run refused to photograph. Nobody opened that browser, so it is
# taken out of the picture rather than dismissed each time.
for pkg in com.android.chrome com.google.android.setupwizard; do
  adb shell pm disable-user --user 0 "$pkg" >/dev/null 2>&1 && echo "ready: disabled $pkg"
done
# The notification shade took the focus in the safe-area run on 9 Dec, after Chrome and the setup wizard were already
# out of the way: a notification arrived over the app mid-run. Nothing here wants a heads-up banner in a picture.
adb shell settings put global heads_up_notifications_enabled 0 >/dev/null 2>&1
adb shell cmd statusbar collapse >/dev/null 2>&1
echo "ready: immersive-mode confirmation off, system error dialogs off, animations at 0"
