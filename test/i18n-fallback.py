#!/usr/bin/env python3
"""The English-fallback switch has to work in both positions, or it is not a switch.

A switch nobody has seen in its other state is the same defect as a gate that cannot go red: the build
looks green for a reason nobody checked. This runs both gates twice, once with the switch off and once
with it on, and fails if the exit codes and the printed count do not match what the switch claims.
"""
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PY3 = sys.executable


def run(args, allow):
    env = dict(os.environ)
    env["I18N_ALLOW_ENGLISH_FALLBACK"] = "1" if allow else "0"
    p = subprocess.run([PY3] + args, cwd=ROOT, capture_output=True, text=True, env=env)
    return p.returncode, p.stdout + p.stderr


fails = []

code, out = run(["tools/i18n/gate.py"], allow=False)
if code == 0:
    fails.append("gate.py passed with the switch off, so the gap is not being measured at all")
m = re.search(r"FAILED: (\d+) missing string", out)
count_off = int(m.group(1)) if m else None
if not count_off:
    fails.append("gate.py with the switch off did not report a missing-string count")

code, out = run(["tools/i18n/gate.py"], allow=True)
if code != 0:
    fails.append("gate.py failed with the switch on, so the switch does not open the build")
m = re.search(r"ENGLISH FALLBACK ALLOWED.*?: (\d+) string\(s\) in (\d+) language\(s\)", out)
if not m:
    fails.append("gate.py with the switch on did not print how many strings fall back and in how many languages")
else:
    if count_off is not None and int(m.group(1)) != count_off:
        fails.append("gate.py printed %s strings with the switch on and %s with it off" % (m.group(1), count_off))
    if not re.search(r"^\s+\w+: \d+$", out, re.M):
        fails.append("gate.py with the switch on printed no per-language count")

args = ["tools/i18n/release-gate.py", "--surface", "desktop", "--file", "src/ui/i18n-data.js"]
code, out = run(args, allow=False)
if code == 0:
    fails.append("release-gate.py passed with the switch off, so a short pack is not being measured")
code, out = run(args, allow=True)
if code != 0:
    fails.append("release-gate.py failed with the switch on")
if "ENGLISH FALLBACK ALLOWED" not in out or not re.search(r"^\s+\w+: \d+ of \d+ asked strings$", out, re.M):
    fails.append("release-gate.py with the switch on did not name the short locales and their counts")

if json.load(open(os.path.join(ROOT, "tools/i18n/fallback.json"), encoding="utf-8"))["allow_english_fallback"]:
    fails.append("tools/i18n/fallback.json ships with the switch on")

if fails:
    print("FAIL: the fallback switch")
    for f in fails:
        print("  -", f)
    sys.exit(1)
print("OK: the fallback switch opens and closes, and the count it prints matches the gate's own")
