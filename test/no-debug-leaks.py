#!/usr/bin/env python3
"""Fail when something that belongs to the test reaches a build a person installs.

Two things exist for the update test and for nothing else: the debug-only manifest that allows cleartext, because the
test serves its feed over http from the machine the emulator runs on, and the `updateFeed` preference, which lets the
test point the app at that feed. Both are correct where they are. Both are also the kind of thing that quietly becomes
production: an allowance for cleartext in a release build would let the update download be rewritten in transit, which
is the one thing the sha256 check exists to catch, and a feed address read from a preference is a way for anything that
can write that preference to choose where an APK comes from.

Run:  python3 test/no-debug-leaks.py
"""
import os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, "android/app/src")
DEBUG = os.path.join(APP, "debug")

problems = []
for dirpath, _, files in os.walk(APP):
    for f in files:
        p = os.path.join(dirpath, f)
        rel = os.path.relpath(p, ROOT)
        if f.endswith(".xml") and "usesCleartextTraffic" in open(p, encoding="utf-8").read():
            if not p.startswith(DEBUG + os.sep):
                problems.append(rel + ": usesCleartextTraffic outside src/debug")
        if f.endswith(".kt"):
            src = open(p, encoding="utf-8").read()
            if re.search(r'putString\(\s*"updateFeed"', src):
                problems.append(rel + ": something writes the updateFeed preference")
if problems:
    print("NO-DEBUG-LEAKS FAIL")
    for x in problems: print(" ", x)
    sys.exit(1)
print("OK: cleartext is allowed in debug builds only, and nothing writes the update feed preference")
