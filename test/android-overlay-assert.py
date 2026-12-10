#!/usr/bin/env python3
"""The overlay frame's assertions have to be able to fail, against a dump that looks like the real one.

Two runs on 10 Dec showed why. The first counted windows of the app's package, which are always there. The second
looked only at the window TYPE, and the first real emulator dump had a full-screen APPLICATION_OVERLAY window of the
system on screen before the overlay was ever switched on: my fixture had been written so that only the app's window
had that type, so it passed against something that does not exist. This fixture carries the decoys:
  - a system overlay window (the one the emulator really had), which must NOT match
  - another app's overlay window, which must NOT match
  - the app's own activity window, which must NOT match
and the pixel check is run on synthetic raw captures: identical must fail, a drawn rectangle must pass.
"""
import importlib.util
import pathlib
import struct
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
E2E = ROOT / "android/e2e"
PKG = "group.aethon.overdrive"
failures = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ((" - " + detail) if detail and not ok else ""))
    if not ok:
        failures.append(name)


def load(name):
    spec = importlib.util.spec_from_file_location(name, E2E / (name + ".py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


ow = load("overlay_windows")
px = load("pixels")

SYSTEM_DECOY = """  Window #2 Window{3b1c9aa u0 NotificationShade}:
    mAttrs={(0,0)(fillxfill) sim={adjust=pan} layoutInDisplayCutoutMode=always ty=APPLICATION_OVERLAY fmt=TRANSLUCENT
    package=com.android.systemui
    Frames: parent=[0,0][1080,2400] display=[0,0][1080,2400] frame=[0,0][1080,2400]
"""
OTHER_APP = """  Window #5 Window{77ab01 u0 com.example.chathead}:
    mAttrs={(0,0)(wrapxwrap) ty=APPLICATION_OVERLAY fmt=TRANSLUCENT
    package=com.example.chathead
    Frames: parent=[0,0][1080,2400] display=[0,0][1080,2400] frame=[40,300][500,420]
"""
OUR_ACTIVITY = """  Window #3 Window{8f2a1b3 u0 group.aethon.overdrive/group.aethon.overdrive.MainActivity}:
    mAttrs={(0,0)(fillxfill) sim={adjust=pan} ty=BASE_APPLICATION fmt=TRANSLUCENT
    package=group.aethon.overdrive
    Frames: parent=[0,0][1080,2400] display=[0,0][1080,2400] frame=[0,0][1080,2400]
"""
OUR_OVERLAY = """  Window #9 Window{5ae77f1 u0 group.aethon.overdrive}:
    mAttrs={(24,120)(wrapxwrap) ty=APPLICATION_OVERLAY fmt=TRANSLUCENT fl=NOT_FOCUSABLE
    package=group.aethon.overdrive
    Frames: parent=[0,0][1080,2400] display=[0,0][1080,2400] frame=[24,120][560,330]
"""
OFF = SYSTEM_DECOY + OTHER_APP + OUR_ACTIVITY
ON = OFF + OUR_OVERLAY

check("overlay off (system overlay, other app's overlay, our activity on screen): no match", not ow.find(OFF, PKG), str(ow.find(OFF, PKG)))
check("overlay on: matches exactly our overlay window", ow.find(ON, PKG) == [(24, 120, 560, 330)], str(ow.find(ON, PKG)))
check("system overlay alone does not match", not ow.find(SYSTEM_DECOY, PKG))
check("other app's overlay alone does not match", not ow.find(OTHER_APP, PKG))
check("our activity window alone does not match", not ow.find(OUR_ACTIVITY, PKG))

# the CLI the capture script calls: exit status and output
with tempfile.TemporaryDirectory() as d:
    for name, text, want in (("off", OFF, 1), ("on", ON, 0)):
        f = pathlib.Path(d, name + ".txt")
        f.write_text(text)
        r = subprocess.run([sys.executable, str(E2E / "overlay_windows.py"), PKG, str(f)], capture_output=True, text=True)
        check("command line, overlay " + name + ": exit " + str(want), r.returncode == want, r.stdout)

# witnesses: each loose rule from the earlier runs fails this fixture
loose_pkg = lambda t: [l for l in t.splitlines() if PKG in l]
loose_type = lambda t: [l for l in t.splitlines() if "ty=APPLICATION_OVERLAY" in l]
check("the 10 Dec package-count rule cannot tell off from on (matches with the overlay off)", bool(loose_pkg(OFF)))
check("the type-only rule cannot tell off from on (matches the system's window with the overlay off)", bool(loose_type(OFF)))

# the script calls the helper rather than a pattern of its own
src = (E2E / "run.sh").read_text(encoding="utf-8")
check("run.sh matches the overlay through overlay_windows.py", "overlay_windows.py" in src and "grep -aiE 'APPLICATION_OVERLAY" not in src)
check("run.sh requires pixels, not only a window", "pixels.py" in src)


def raw(w, h, fill, rect=None, color=None):
    buf = bytearray(bytes(fill) * (w * h))
    if rect:
        x1, y1, x2, y2 = rect
        for y in range(y1, y2):
            for x in range(x1, x2):
                i = (y * w + x) * 4
                buf[i:i + 4] = bytes(color)
    return struct.pack("<III", w, h, 1) + bytes(buf)


W, H = 200, 300
with tempfile.TemporaryDirectory() as d:
    p = lambda n, b: (pathlib.Path(d, n).write_bytes(b), str(pathlib.Path(d, n)))[1]
    base = p("a", raw(W, H, (20, 30, 40, 255)))
    same = p("b", raw(W, H, (20, 30, 40, 255)))
    drawn = p("c", raw(W, H, (20, 30, 40, 255), (10, 20, 120, 80), (255, 140, 30, 255)))
    other_corner = p("e", raw(W, H, (20, 30, 40, 255), (150, 220, 190, 280), (255, 140, 30, 255)))
    rect = ["10", "20", "120", "80"]
    run = lambda a, b: subprocess.run([sys.executable, str(E2E / "pixels.py"), a, b] + rect, capture_output=True, text=True)
    check("pixels: an unchanged screen fails (a window that draws nothing)", run(base, same).returncode == 1)
    check("pixels: a drawn rectangle in the window's frame passes", run(base, drawn).returncode == 0)
    check("pixels: a change elsewhere on the screen fails", run(base, other_corner).returncode == 1)

if failures:
    print("\n%d check(s) failed" % len(failures))
    sys.exit(1)
print("\noverlay assertion: owner AND type, against system and other-app overlay decoys; pixels required")
