#!/usr/bin/env python3
"""FIXTURE: a cell identical to the English passes only when the declared list says it may.

The gate used to allow a count of identical cells per language, with a ceiling that could fall but never rise. That was
not a rule: it let any cell through on the day it was recorded, and because the desktop surface was never measured its
ceilings sat at 0 to 4 per locale and hid the whole surface. tools/i18n/identical-allowed.json replaced them, and this
fixture proves all four kinds of cell before the gate is believed:

  1. an allowed proper noun            -> passes
  2. an allowed unit or token          -> passes
  3. a per-locale loanword with a reason -> passes
  4. an undeclared identical sentence  -> fails, and no declaration can launder it

    python3 test/i18n-identical-rule.py
"""
import sys
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools" / "i18n"))
import gate  # noqa: E402

fails = []

# 1 and 2: the declared list in the repository itself.
for key in ["REDLINE", "NVIDIA", "PresentMon", "X11", "Wayland", "FPS", "GPU", "VRAM", "CPU", "RAM", "MHz", "ms",
            "n/a", "1% low", "CSV"]:
    if gate.identical_verdict("desktop", "de", key) is not None:
        fails.append("a declared proper noun or unit is refused: %r" % key)

# 3: a per-locale loanword passes only with a reason, and only for that locale.
declared = {"allowed_always": {"proper_nouns": [], "units_and_tokens": []},
            "allowed_per_locale": {"entries": [{"locale": "de", "key": "Benchmark", "reason": "the German packs use the loanword"}]}}
if gate.identical_verdict("desktop", "de", "Benchmark", declared) is not None:
    fails.append("a declared per-locale loanword with a reason is refused")
if gate.identical_verdict("desktop", "fr", "Benchmark", declared) is None:
    fails.append("a per-locale declaration leaked into another locale")
noreason = {"allowed_always": {"proper_nouns": [], "units_and_tokens": []},
            "allowed_per_locale": {"entries": [{"locale": "de", "key": "Benchmark", "reason": "  "}]}}
if gate.identical_verdict("desktop", "de", "Benchmark", noreason) is None:
    fails.append("a per-locale declaration with no reason is accepted")

# 4: sentences and unlisted labels fail, and declaring one cannot save it.
for key in ["Nothing runs until you press the button.", "The driver took the cap and read it back.", "Frame limiter",
            "Overlay preset", "Timeline", "Wall", "Screenshot", "Set", "Cap"]:
    v = gate.identical_verdict("desktop", "de", key)
    if v is None:
        fails.append("an English sentence or unlisted label is accepted: %r" % key)
    elif "identical to English" not in v:
        fails.append("the message does not say what is wrong for %r: %r" % (key, v))
laundered = {"allowed_always": {"proper_nouns": ["Nothing runs until you press the button."], "units_and_tokens": []},
             "allowed_per_locale": {"entries": []}}
if gate.identical_verdict("desktop", "de", "Nothing runs until you press the button.", laundered) is None:
    fails.append("a sentence declared as a proper noun is accepted: never_allowed is not checked first")

if fails:
    for f in fails:
        print("FAIL " + f)
    print("%d problems" % len(fails))
    sys.exit(1)
print("PASS identical-to-English rule: proper nouns, units and a declared loanword pass; sentences, unlisted labels "
      "and a laundered declaration fail")
