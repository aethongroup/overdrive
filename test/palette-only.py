#!/usr/bin/env python3
"""Fail when a screen holds a colour of its own.

Five colours in this app were chosen while looking at a dark card, and every one of them was wrong on the light
theme: the meter track came out as a row of black blocks under each bar, the panel stroke and the button text and the
ok-button colours were the same half-decision. They were found by a person looking at pixels, which is not a
guarantee that it will happen again.

So: a screen may not name a colour. Every colour comes from Theme.kt, which holds the two palettes. A file that has a
reason to hold its own colours - the floating overlay is a skin and does not follow the app theme - is named in
test/palette-allow.json with that reason, and the count of allowed files is printed on every run so the list cannot
quietly become the whole check.

  python3 test/palette-only.py          # exit 1 on any literal outside the palette
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "android", "app", "src", "main", "java", "group", "aethon", "overdrive")
PALETTE = "Theme.kt"
ALLOW = os.path.join(ROOT, "test", "palette-allow.json")

# Colour literals: 0xAARRGGBB / 0xRRGGBB, Color.parseColor("#..."), Color.rgb(...), and the named colours that are
# just literals with a nicer name.
PATTERNS = [
    re.compile(r"0x[0-9A-Fa-f]{8}\b"),
    re.compile(r"Color\.parseColor\("),
    re.compile(r"Color\.rgb\("),
    re.compile(r"Color\.(WHITE|BLACK|RED|GREEN|BLUE|GRAY|LTGRAY|DKGRAY|YELLOW|CYAN|MAGENTA)\b"),
]

allow = {}
if os.path.exists(ALLOW):
    for e in json.load(open(ALLOW, encoding="utf-8"))["files"]:
        allow[e["file"]] = e["reason"]

hits, allowed_hits = [], 0
for name in sorted(os.listdir(SRC)):
    if not name.endswith(".kt") or name == PALETTE:
        continue
    if name in allow:
        allowed_hits += 1
        continue
    for n, line in enumerate(open(os.path.join(SRC, name), encoding="utf-8"), 1):
        if line.lstrip().startswith("//") or line.lstrip().startswith("*"):
            continue
        for pat in PATTERNS:
            m = pat.search(line)
            if m:
                hits.append("%s:%d: %s" % (name, n, line.strip()[:90]))
                break

print("palette check: %d screen file(s) checked against %s; %d file(s) allowed their own colours: %s"
      % (len(os.listdir(SRC)) - 1 - len(allow), PALETTE, allowed_hits, ", ".join(sorted(allow)) or "none"))
if hits:
    print("\nFAIL: these lines name a colour instead of reading one from the palette:")
    for h in hits:
        print("  " + h)
    print("\nPut the colour in Theme.kt as a token and read it, or add the file to test/palette-allow.json with a reason.")
    sys.exit(1)
print("OK: every screen reads its colours from the palette")
