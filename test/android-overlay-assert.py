#!/usr/bin/env python3
"""The overlay frame's assertion has to be able to fail.

On 10 Dec the capture run photographed an empty launcher and called it the overlay, because the check counted windows
of the app's package: an Android app always has windows in the dump, so that count is never zero and the check could
not fail. This test feeds two window dumps to the pattern the capture script itself uses - the pattern is read out of
android/e2e/run.sh, not copied here - and requires the overlay-off dump to match nothing and the overlay-on dump to
match. It also pins the old test as unable to tell them apart, so the reason for the change stays checkable.
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "android/e2e/run.sh"

failures = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ((" - " + detail) if detail and not ok else ""))
    if not ok:
        failures.append(name)


src = SCRIPT.read_text(encoding="utf-8")
m = re.search(r"overlay_windows_in\(\)\{\s*grep -aiE '([^']+)'", src)
if not m:
    print("FAIL the capture script no longer has a readable overlay pattern in overlay_windows_in()")
    sys.exit(1)
pattern = re.compile(m.group(1))

# Shape taken from `dumpsys window windows`: one block per window, the type on the mAttrs line.
OFF = """  Window #3 Window{8f2a1b3 u0 group.aethon.overdrive/group.aethon.overdrive.MainActivity}:
    mAttrs={(0,0)(fillxfill) sim={adjust=pan} ty=BASE_APPLICATION fmt=TRANSLUCENT wanim=0x1030001
  Window #4 Window{91cc4d2 u0 InputMethod}:
    mAttrs={(0,0)(fillxfill) ty=INPUT_METHOD fmt=TRANSLUCENT pkg=com.google.android.inputmethod.latin
"""
ON = OFF + """  Window #9 Window{5ae77f1 u0 group.aethon.overdrive}:
    mAttrs={(0,0)(wrapxwrap) ty=APPLICATION_OVERLAY fmt=TRANSLUCENT fl=NOT_FOCUSABLE
"""

off_hits = [l for l in OFF.splitlines() if pattern.search(l)]
on_hits = [l for l in ON.splitlines() if pattern.search(l)]
check("overlay off: the check finds no overlay window", not off_hits, "matched " + str(off_hits[:1]))
check("overlay on: the check finds the overlay window", bool(on_hits), "no line matched")
check("overlay on: it matched the overlay line, not just anything", any("APPLICATION_OVERLAY" in l for l in on_hits))

# The old check, kept as a witness: counting package windows cannot separate the two states.
old_off = [l for l in OFF.splitlines() if "group.aethon.overdrive" in l]
old_on = [l for l in ON.splitlines() if "group.aethon.overdrive" in l]
check(
    "the old package-count check could not fail (that is why it was replaced)",
    bool(old_off) and bool(old_on),
    "it did separate the states, so the replacement needs re-explaining",
)

if failures:
    print("\n%d check(s) failed" % len(failures))
    sys.exit(1)
print("\noverlay assertion: red on a screen without the overlay, green on one with it")
