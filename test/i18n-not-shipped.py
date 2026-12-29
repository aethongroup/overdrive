#!/usr/bin/env python3
"""Fixtures for the not-shipped rule in tools/i18n/gate.py, both directions.

A product may drop a language it cannot speak. What it may not do is drop it silently: the declaration in
tools/i18n/desktop-not-shipped.json is what tells the picker rule "this surface does not offer it" apart from
"this surface forgot it". Each rule carries a case that must fail it, and the script exits 3 when it read
nothing, so a fixture that stopped running cannot look like a fixture that passed.
"""
import importlib.util
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
GATE = os.path.join(os.path.dirname(HERE), "tools", "i18n", "gate.py")
spec = importlib.util.spec_from_file_location("gate", GATE)
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)

picker = ["ar", "sn", "mg", "de"]
cases = []


def run(tables_by_surface, declared):
    return gate.picker_failures(picker, tables_by_surface, declared)


# 1. a declared-not-shipped locale is absent from that surface and is not a failure
f = run({"web": {"ar": {}, "sn": {}, "mg": {}, "de": {}},
         "desktop": {"ar": {}, "de": {}},
         "android": {"ar": {}, "sn": {}, "mg": {}, "de": {}}}, {"desktop": {"sn", "mg"}})
cases.append(("a declared not-shipped locale is not a picker failure", f == [], f))

# 2. the same absence with no declaration is still a failure, so the declaration is doing the work
f = run({"web": {"ar": {}, "sn": {}, "mg": {}, "de": {}},
         "desktop": {"ar": {}, "de": {}},
         "android": {"ar": {}, "sn": {}, "mg": {}, "de": {}}}, {})
cases.append(("an undeclared missing table still fails",
              any("desktop: language sn is in the picker but has no table" in x for x in f), f))

# 3. a declaration that outlives its drop fails: the pack still carries the table
f = run({"web": {"ar": {}, "sn": {}, "mg": {}, "de": {}},
         "desktop": {"ar": {}, "sn": {}, "de": {}},
         "android": {"ar": {}, "sn": {}, "mg": {}, "de": {}}}, {"desktop": {"sn"}})
cases.append(("a declaration whose table came back fails",
              any("declared not shipped on this surface, but the pack still carries a table" in x for x in f), f))

# 4. a table the picker does not list still fails, declaration or not
f = run({"web": {"ar": {}, "sn": {}, "mg": {}, "de": {}},
         "desktop": {"ar": {}, "de": {}, "xx": {}},
         "android": {"ar": {}, "sn": {}, "mg": {}, "de": {}}}, {"desktop": {"sn", "mg"}})
cases.append(("a table the picker does not list still fails",
              any("desktop: language xx has a table but is not in the picker" in x for x in f), f))

ok = 0
for name, passed, detail in cases:
    print(("ok   " if passed else "FAIL ") + name)
    if not passed:
        print("      " + repr(detail))
    ok += 1 if passed else 0
print("self-test: %d of %d fixture(s) behaved" % (ok, len(cases)))
if not cases:
    print("FAIL: the fixture read nothing")
    sys.exit(3)
sys.exit(0 if ok == len(cases) else 1)
