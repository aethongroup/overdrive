#!/usr/bin/env python3
"""The permission section must be able to tell the Permissions screen from the Monitor screen.
The Monitor fixture is the text list of the screen the 10 Dec run photographed seven times as 'perm-state'."""
import pathlib
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
E2E = ROOT / "android/e2e"
failures = []


def check(name, ok):
    print(("PASS " if ok else "FAIL ") + name)
    if not ok:
        failures.append(name)


def dump(texts):
    nodes = "".join('<node text="%s" resource-id="" bounds="[0,0][10,10]"/>' % t for t in texts)
    return '<?xml version="1.0"?><hierarchy rotation="0">' + nodes + "</hierarchy>"


MONITOR = ["REDLINE", "English", "Dark", "THERMAL STATE", "Normal", "// MEMORY AND STORAGE", "RAM USED", "1800 / 3913 MB",
           "// NETWORK", "Wi-Fi", "// FOREGROUND APP", "REDLINE", "Monitor", "Control", "FPS Overlay", "Profiles", "Settings"]
SETTINGS = ["REDLINE", "// APPEARANCE", "// LANGUAGE", "// TOOLS", "Benchmark", "Games", "Permissions", "// ABOUT", "Monitor", "Settings"]
PERMS = ["REDLINE", "LANGUAGE: ENGLISH", "// PERMISSIONS", "[ON]  NOTIFICATIONS ALLOWED", "[OFF] ALLOW DISPLAY OVER APPS",
         "[ON]  USAGE ACCESS ALLOWED", "[ON]  BATTERY OPTIMISATION OFF", "Monitor", "Settings"]
TITLE_ONLY = ["REDLINE", "// PERMISSIONS", "Monitor"]
ROWS_ONLY = ["REDLINE", "[ON]  NOTIFICATIONS ALLOWED"]

with tempfile.TemporaryDirectory() as d:
    def run(texts):
        f = pathlib.Path(d, "ui.xml")
        f.write_text(dump(texts), encoding="utf-8")
        return subprocess.run([sys.executable, str(E2E / "screen_is.py"), "perms", str(f)], capture_output=True, text=True).returncode
    check("the Monitor screen is not the Permissions screen", run(MONITOR) == 1)
    check("the Settings screen (where Permissions is reached from) is not the Permissions screen", run(SETTINGS) == 1)
    check("the Permissions screen is", run(PERMS) == 0)
    check("a title without any permission row is not enough", run(TITLE_ONLY) == 1)
    check("permission rows without the title are not enough", run(ROWS_ONLY) == 1)

src = (E2E / "run.sh").read_text(encoding="utf-8")
check("run.sh checks the screen before it measures a permission row", "screen_is.py" in src and "not-on-permissions-screen" in src)
check("run.sh reaches Permissions through Settings by id", "tab_set" in src and "tab_perms" in src)
check("the old to_perms, which never left the Monitor screen, is gone", "swipe 540 500 540 1800 100; done\n  for i in $(seq 1 16)" not in src)

if failures:
    print("\n%d check(s) failed" % len(failures))
    sys.exit(1)
print("\npermissions screen: told apart from Monitor, Settings, and half-matches")
