#!/usr/bin/env python3
"""Prove each surface reader finds what it claims, on a file small enough to read.

The readers exist because a gate that measures the wrong thing reports green: the Android gate counted tr("...")
literals while the helpers translated their own arguments, the web gate counted English table keys rather than the
strings on the page, and the desktop gate read the page but not the labels the app sets from JavaScript. Each
reader is exercised here against a fixture with a known answer, so a reader that stops finding things fails here
first instead of quietly passing a tree it can no longer see.

    python3 tools/i18n/fixtures/selftest.py
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import i18nlib  # noqa: E402
import gate  # noqa: E402  the shape guard lives with the gate

fails = []


def check(name, got, want):
    got, want = set(got), set(want)
    if got == want:
        print("ok   %s" % name)
    else:
        print("FAIL %s: missing %r, unexpected %r" % (name, sorted(want - got), sorted(got - want)))
        fails.append(name)


# the page reader: text nodes and the attributes an engine rewrites, and nothing inside a script
check("page reader", i18nlib._html_strings(os.path.join(HERE, "web-page.html")),
      {"Monitor", "What this phone reports", "REDLINE mark", "Show overlay", "ok"})

# the desktop literal reader: textContent, label arrays and ternaries; CSS values and interpolated text are not words
old = i18nlib.DESKTOP_UI_DIR
i18nlib.DESKTOP_UI_DIR = HERE
try:
    check("desktop literal reader", i18nlib.desktop_js_strings(),
          {"No GPU detected", "thread", "threads", "NVIDIA GPU control", "Power plans"})
finally:
    i18nlib.DESKTOP_UI_DIR = old

# the map shape guard: a broken line parses clean, so the gate has to catch it by shape
check("a map line with no comma is caught",
      ["missing comma" for b in gate.kotlin_shape_gaps(os.path.join(HERE, "Tr-missing-comma.kt")) if "no comma" in b],
      ["missing comma"])
check("a doubled comma is caught",
      ["doubled" for b in gate.kotlin_shape_gaps(os.path.join(HERE, "Tr-doubled-comma.kt")) if "doubled" in b],
      ["doubled"])
check("a clean map is not reported",
      gate.kotlin_shape_gaps(os.path.join(HERE, "Tr-clean.kt")), [])

# the hand-written-script refusal, by script and not by name: every Arabic-script locale must refuse, and a
# Latin one must not, or the rule is a list of languages again
hand = sorted(l for l in i18nlib.SCRIPTS if i18nlib.hand_written_script(l))
check("hand-written script covers the Arabic-script packs", hand, ["ar", "fa", "ku", "ps", "sd", "ur"])
check("a Latin locale is not refused for script",
      [l for l in ("de", "fr", "es", "ru", "he") if i18nlib.hand_written_script(l)], [])
check("the refusal is returned before anything else",
      i18nlib.validate("fa", "Remove the cap", "حذف الحد"), ["arabic-hand-written"])
check("and a Latin pair passes the same guard", i18nlib.validate("de", "Remove the cap", "Obergrenze entfernen"), [])

print("%d check(s) failed" % len(fails) if fails else "all checks passed")
sys.exit(1 if fails else 0)
