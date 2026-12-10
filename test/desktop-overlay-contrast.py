#!/usr/bin/env python3
"""GATE: every desktop overlay style's text must reach 4.5:1 against the pixels behind it, over any wallpaper.

Independent of src/legibility.js: it asks src/themes.js for the colours the gallery actually draws with, then
recomputes the WCAG contrast itself. It checks all three text roles a style draws - the value, the label at its
reduced weight, and the accent on the brand and the FPS number - against the card composited over a grey ramp,
black, white and the saturated primaries and secondaries. It also fails if a second derivation appears outside
src/legibility.js, or if every card has been made near-solid (glass is a standing rule for these products).

    python3 test/desktop-overlay-contrast.py
"""
import json
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
THRESHOLD = 4.5
WALLPAPERS = [(g, g, g) for g in range(0, 256, 5)] + [(255, 255, 255), (255, 0, 0), (0, 255, 0), (0, 0, 255), (0, 255, 255), (255, 0, 255), (255, 255, 0)]


def lin(c):
    c /= 255
    return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4


def lum(rgb):
    return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2])


def ratio(a, b):
    hi, lo = max(a, b), min(a, b)
    return (hi + 0.05) / (lo + 0.05)


def parse(value):
    v = str(value).strip()
    if v.startswith("#"):
        h = v[1:]
        if len(h) == 3:
            h = "".join(ch * 2 for ch in h)
        if len(h) == 6:
            return 255, int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
        if len(h) == 8:
            return int(h[6:8], 16), int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    if v.startswith("rgb"):
        p = v[v.index("(") + 1 : v.index(")")].split(",")
        a = float(p[3]) if len(p) > 3 else 1.0
        return int(round(a * 255)), int(float(p[0])), int(float(p[1])), int(float(p[2]))
    raise ValueError("unreadable colour: %r" % value)


def worst(card, card_alpha, text, text_alpha):
    a, t = card_alpha / 255, text_alpha / 255
    out = 1e9
    for w in WALLPAPERS:
        c = [a * card[i] + (1 - a) * w[i] for i in range(3)]
        s = [t * text[i] + (1 - t) * c[i] for i in range(3)]
        out = min(out, ratio(lum(s), lum(c)))
    return out


def main():
    out = subprocess.run(
        ["node", "-e", "const t=require('./src/themes').THEMES;process.stdout.write(JSON.stringify(t.map(x=>({name:x.name,css:x.css}))))"],
        cwd=ROOT, capture_output=True, text=True, check=True,
    )
    themes = json.loads(out.stdout)
    fails = []
    if len(themes) < 50:
        fails.append("only %d styles read from src/themes.js: the reader no longer works" % len(themes))
    translucent = 0
    for t in themes:
        css = t["css"]
        ca, cr, cg, cb = parse(css["bg"])
        card = (cr, cg, cb)
        if ca < 255:
            translucent += 1
        fa, fr, fg_, fb = parse(css["fg"])
        aa, ar, ag, ab = parse(css["accent"])
        roles = {
            "value": (worst(card, ca, (fr, fg_, fb), fa), ""),
            "label": (worst(card, ca, (fr, fg_, fb), int(round(float(css["labelAlpha"]) * 255))), " (label alpha %.2f)" % float(css["labelAlpha"])),
            "accent": (worst(card, ca, (ar, ag, ab), aa), ""),
            "brand": (worst(card, ca, (ar, ag, ab), int(round(float(css["brandAlpha"]) * 255))), " (brand alpha %.2f)" % float(css["brandAlpha"])),
        }
        for role, (w, note) in roles.items():
            if w < THRESHOLD:
                fails.append("%s: %s %.2f:1%s" % (t["name"], role, w, note))
    if translucent < 10:
        fails.append("only %d of %d cards are still translucent: glass is a standing rule, not a switch" % (translucent, len(themes)))
    # one derivation only: themes.js must take its colours from src/legibility.js and do no colour maths itself
    themes_src = (ROOT / "src/themes.js").read_text(encoding="utf-8")
    if "require('./legibility')" not in themes_src:
        fails.append("src/themes.js no longer takes its colours from src/legibility.js")
    if "0.03928" in themes_src:
        fails.append("src/themes.js has its own luminance maths: one derivation, or the two screens drift")
    for name in fails:
        print("FAIL " + name)
    print("%d styles, %d translucent, threshold %.1f:1, %d problems" % (len(themes), translucent, THRESHOLD, len(fails)))
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
