#!/usr/bin/env python3
"""The English-fallback switch has to work in both positions, or it is not a switch.

A switch nobody has seen in its other state is the same defect as a gate that cannot go red: the build
looks green for a reason nobody checked. This runs both gates twice, once with the switch off and once
with it on, and fails if the exit codes and the printed count do not match what the switch claims.

It plants its own gap, in a scratch copy of the tree the gates read. It used to borrow a gap from the
live repository, which worked exactly until the missing strings were translated: then the gate passed
with the switch off and this test failed, not because the switch broke but because it had nothing left
to prove it with. A test that depends on the product still being broken goes quiet the day it is fixed.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PY3 = sys.executable
COPY = ("tools/i18n", "web", "src/ui", "android/app/src/main/java/group/aethon/overdrive")
PROBE = "Fallback probe"


def run(args, allow, cwd):
    env = dict(os.environ)
    env["I18N_ALLOW_ENGLISH_FALLBACK"] = "1" if allow else "0"
    p = subprocess.run([PY3] + args, cwd=cwd, capture_output=True, text=True, env=env)
    return p.returncode, p.stdout + p.stderr


def plant_web_gap(scratch):
    """One new English key, which no shipped language can have yet: a real gap on every one of them."""
    path = os.path.join(scratch, "web", "i18n", "en.json")
    en = json.load(open(path, encoding="utf-8"))
    en[PROBE] = PROBE
    with open(path, "w", encoding="utf-8") as f:
        json.dump(en, f, ensure_ascii=False, indent=1)
        f.write("\n")


def plant_desktop_gap(scratch):
    """The desktop's English source is its own key set, so the gap is made by taking a key out of one
    language's block and measuring that block on its own."""
    path = os.path.join(scratch, "src", "ui", "i18n-data.js")
    raw = open(path, encoding="utf-8").read()
    m = re.search(r"window\.I18N_DATA\s*=\s*(\{.*\})\s*;?\s*$", raw, re.S)
    if not m:
        raise SystemExit("FAIL: i18n-data.js does not carry window.I18N_DATA")
    data = json.loads(m.group(1))
    short = "de"
    if short not in data or not data[short]:
        raise SystemExit("FAIL: i18n-data.js has no German block to shorten")
    del data[short][sorted(data[short])[0]]
    fixture = os.path.join(scratch, "short-pack.js")
    with open(fixture, "w", encoding="utf-8") as f:
        f.write("window.I18N_DATA = " + json.dumps(data, ensure_ascii=False) + ";\n")
    return fixture, short


fails = []
scratch = tempfile.mkdtemp(prefix="i18n-fallback-")
try:
    for rel in COPY:
        shutil.copytree(os.path.join(ROOT, rel), os.path.join(scratch, rel))
    plant_web_gap(scratch)
    fixture, short = plant_desktop_gap(scratch)

    code, out = run(["tools/i18n/gate.py"], allow=False, cwd=scratch)
    if code == 0:
        fails.append("gate.py passed with the switch off, so the gap is not being measured at all")
    m = re.search(r"FAILED: (\d+) missing string", out)
    count_off = int(m.group(1)) if m else None
    if not count_off:
        fails.append("gate.py with the switch off did not report a missing-string count")

    code, out = run(["tools/i18n/gate.py"], allow=True, cwd=scratch)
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

    args = ["tools/i18n/release-gate.py", "--surface", "desktop", "--file", fixture]
    code, out = run(args, allow=False, cwd=scratch)
    if code == 0:
        fails.append("release-gate.py passed with the switch off, so a short pack is not being measured")
    code, out = run(args, allow=True, cwd=scratch)
    if code != 0:
        fails.append("release-gate.py failed with the switch on")
    if "ENGLISH FALLBACK ALLOWED" not in out or not re.search(r"^\s+%s: \d+ of \d+ asked strings$" % short, out, re.M):
        fails.append("release-gate.py with the switch on did not name the short locale and its count")
finally:
    shutil.rmtree(scratch, ignore_errors=True)

if json.load(open(os.path.join(ROOT, "tools/i18n/fallback.json"), encoding="utf-8"))["allow_english_fallback"]:
    fails.append("tools/i18n/fallback.json ships with the switch on")

if fails:
    print("FAIL: the fallback switch")
    for f in fails:
        print("  -", f)
    sys.exit(1)
print("OK: the fallback switch opens and closes, and the count it prints matches the gate's own")
