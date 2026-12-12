#!/usr/bin/env python3
"""Fail when the notification shade would show a platform icon instead of REDLINE's.

The small icon is the one part of the app that appears outside the app: in the shade, on the lock screen, and in the
status bar while the overlay runs. Android keeps only its alpha and paints it in the system's colour, so the file is a
silhouette and nothing else - and it has to be *our* silhouette.

This reads the built APK, not the tree, because the two disagree in exactly the way that matters here: a source file
can pass R.drawable.ic_stat_redline and the packaged resource table can still be missing the drawable, and a source
line can be edited while the dex in somebody's hands still carries the platform id. Three facts, all from the file:

  1. drawable/ic_stat_redline is in the resource table, and its id is known.
  2. that id appears in the dex, which is what proves the code passes it rather than merely declaring it.
  3. android.R.drawable.ic_menu_info_details (0x01080041) does not appear in the dex at all.

Run:  python3 test/android-notify-icon.py [path/to/app.apk]
"""
import os
import re
import subprocess
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APK = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "android/app/build/outputs/apk/debug/app-debug.apk")

WANT = "ic_stat_redline"
# android.R.drawable.ic_menu_info_details, read out of the framework's own resource table (android-34/android.jar)
# rather than taken on trust: the id quoted in the report that started this was 0x01080071, which is
# drawable/spinner_dropdown_background, a different resource entirely. A check that looks for the wrong number passes
# for the wrong reason, so the number here is the one the framework itself reports.
PLATFORM_ICON = 0x01080041  # android.R.drawable.ic_menu_info_details


def aapt2():
    for cand in [os.environ.get("AAPT2"), "aapt2"]:
        if not cand:
            continue
        try:
            subprocess.run([cand, "version"], capture_output=True, check=True)
            return cand
        except Exception:
            continue
    sdk = os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT")
    if sdk and os.path.isdir(os.path.join(sdk, "build-tools")):
        for v in sorted(os.listdir(os.path.join(sdk, "build-tools")), reverse=True):
            p = os.path.join(sdk, "build-tools", v, "aapt2")
            if os.path.isfile(p):
                return p
    return None


def le(i):
    return i.to_bytes(4, "little")


def main():
    if not os.path.isfile(APK):
        print("COULD-NOT-RUN: no APK at " + APK)
        return 3
    tool = aapt2()
    if not tool:
        print("COULD-NOT-RUN: no aapt2 on PATH or in ANDROID_HOME/build-tools")
        return 3

    dump = subprocess.run([tool, "dump", "resources", APK], capture_output=True, text=True).stdout
    m = re.search(r"resource (0x[0-9a-fA-F]+) drawable/" + WANT + r"\b", dump)
    if not m:
        print("FAIL: drawable/%s is not in the packaged resource table" % WANT)
        return 1
    rid = int(m.group(1), 16)
    print("PASS: drawable/%s is in the package, id 0x%08x" % (WANT, rid))

    dexes = []
    with zipfile.ZipFile(APK) as z:
        for n in z.namelist():
            if n.startswith("classes") and n.endswith(".dex"):
                dexes.append(z.read(n))
    if not dexes:
        print("FAIL: the package carries no dex")
        return 1

    if not any(le(rid) in d for d in dexes):
        print("FAIL: no dex references 0x%08x, so the icon is declared but never passed to the notification" % rid)
        return 1
    print("PASS: the dex passes 0x%08x to the notification" % rid)

    if any(le(PLATFORM_ICON) in d for d in dexes):
        print("FAIL: the dex still references 0x%08x (android.R.drawable.ic_menu_info_details), so the shade would "
              "show a platform icon" % PLATFORM_ICON)
        return 1
    print("PASS: the dex no longer references the platform drawable 0x%08x" % PLATFORM_ICON)

    print("OK: the notification carries REDLINE's own small icon, read out of the artefact")
    return 0


if __name__ == "__main__":
    sys.exit(main())
