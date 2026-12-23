#!/usr/bin/env python3
"""GATE: the desktop overlay's text contrast, by role, over any wallpaper.

Two bars, not one, because the overlay draws text in two roles:

  * Everything at body size - the value, the label, the unit, the brand line - must reach 4.5:1.
  * The accent may only draw large text, and large text must reach 3:1. The accent is allowed on the FPS number
    and nowhere else; the gate holds that list of selectors, requires each one to declare its own size, and fails
    on any other selector that sets a text colour from the accent. A small line drawn in the accent fails here
    rather than being exempted.

Independent of src/legibility.js: it asks src/themes.js for the colours the gallery actually draws with and
recomputes the WCAG contrast itself, against the card composited over a grey ramp, black, white and the saturated
primaries and secondaries. It also fails if every card has been made near-solid (glass is a standing rule), or if
a second derivation appears outside src/legibility.js.

    python3 test/desktop-overlay-contrast.py
"""
import json
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
BODY_THRESHOLD = 4.5
ACCENT_THRESHOLD = 3.0
# WCAG large text: 18pt, or 14pt bold. Every accent-text rule in the overlay is weight 800, so 18.66px is the line.
LARGE_TEXT_PX = 18.66
# The only selectors allowed to draw text in the accent. Each must carry its own font-size in the same rule.
# Every selector allowed to draw text in the accent. The accent is fitted for large text only, so each one
# declares its own font-size at or above the large-text line, and the gate checks that it does.
ACCENT_TEXT = {".it.fps .n", ".bar .it.fps .n", ".fpsbig", ".hud .it.fps .n", ".ov.graph .it.fps .n", ".ov.cores .it.fps .n",
               ".ov.aurora .au-c.lead b"}
# The same halo assumption the derivation makes: only this much of a blur's alpha lands next to a stroke.
HALO_COVERAGE = 0.7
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


def worst(card, card_alpha, text, text_alpha, halo=0):
    a, t = card_alpha / 255, text_alpha / 255
    h = (halo / 255) * HALO_COVERAGE
    out = 1e9
    for w in WALLPAPERS:
        c = [a * card[i] + (1 - a) * w[i] for i in range(3)]
        behind = [h * card[i] + (1 - h) * c[i] for i in range(3)] if h else c
        s = [t * text[i] + (1 - t) * behind[i] for i in range(3)]
        out = min(out, ratio(lum(s), lum(behind)))
    return out


def rules(css):
    """(selector, declarations) for every rule in a minified stylesheet."""
    for chunk in css.split("}"):
        if "{" not in chunk:
            continue
        sel, decls = chunk.rsplit("{", 1)
        yield sel.strip().lstrip("}").strip(), decls


def check_accent_is_large_text(fails):
    css = (ROOT / "src/ui/overlay.css").read_text(encoding="utf-8")
    seen = set()
    for sel, decls in rules(css):
        flat = decls.replace(" ", "")
        if sel == ".ov .brand" and "color:var(--ac)" in flat:
            fails.append(".ov .brand is drawn in the accent again: it is an 11px line and needs the value colour")
        if "color:var(--ac)" not in flat:
            continue
        seen.add(sel)
        if sel not in ACCENT_TEXT:
            fails.append("overlay.css draws text in the accent on %r, which the gate does not allow: the accent is for large text only" % sel)
            continue
        m = re.search(r"font-size:\s*([0-9.]+)px", decls)
        if not m:
            fails.append("%r draws the accent but declares no font-size of its own, so a later rule could shrink it to body size" % sel)
        elif float(m.group(1)) < LARGE_TEXT_PX:
            fails.append("%r draws the accent at %spx: below the %.2fpx large-text line, so it needs 4.5:1 and the accent is not fitted for that" % (sel, m.group(1), LARGE_TEXT_PX))
    for sel in sorted(ACCENT_TEXT - seen):
        fails.append("the accent-text selector %r is gone from overlay.css: the gate's list is stale" % sel)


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
    worst_body, worst_accent = 1e9, 1e9
    for t in themes:
        css = t["css"]
        ca, cr, cg, cb = parse(css["bg"])
        card = (cr, cg, cb)
        if ca < 255:
            translucent += 1
        fa, fr, fgl, fb = parse(css["fg"])
        aa, ar, ag, ab = parse(css["accent"])
        label = int(round(float(css["labelAlpha"]) * 255))
        halo = int(css.get("halo") or 0)
        for role in ("value", "label", "unit", "brand"):
            w = worst(card, ca, (fr, fgl, fb), fa if role == "value" else label, halo)
            worst_body = min(worst_body, w)
            if w < BODY_THRESHOLD:
                fails.append("%s: %s %.2f:1, under the %.1f:1 bar for text at body size" % (t["name"], role, w, BODY_THRESHOLD))
        wa = worst(card, ca, (ar, ag, ab), aa, halo)
        worst_accent = min(worst_accent, wa)
        if wa < ACCENT_THRESHOLD:
            fails.append("%s: accent %.2f:1, under the %.1f:1 bar for large text" % (t["name"], wa, ACCENT_THRESHOLD))
    if translucent < 10:
        fails.append("only %d of %d cards are still translucent: glass is a standing rule, not a switch" % (translucent, len(themes)))
    check_accent_is_large_text(fails)
    themes_src = (ROOT / "src/themes.js").read_text(encoding="utf-8")
    if "require('./legibility')" not in themes_src:
        fails.append("src/themes.js no longer takes its colours from src/legibility.js")
    if "0.03928" in themes_src:
        fails.append("src/themes.js has its own luminance maths: one derivation, or the two screens drift")
    for name in fails:
        print("FAIL " + name)
    print("%d styles, %d translucent, body floor %.1f:1 (worst %.2f:1), accent floor %.1f:1 (worst %.2f:1), %d problems"
          % (len(themes), translucent, BODY_THRESHOLD, worst_body, ACCENT_THRESHOLD, worst_accent, len(fails)))
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
