#!/usr/bin/env python3
"""How readable is the overlay's text over the pixels actually behind it?

Reads the style list out of Styles.kt and applies the rule OverlayService.kt applies (the card's alpha is raised to at
least 235/255), composites the card over a white and a black wallpaper, and reports the WCAG contrast of the text
colour against that. Text is `fg`; `accent` is only the card's border in OverlayService, so it is not scored as text.
Run with a captured frame to check the model against real pixels:
    python3 test/overlay-contrast.py [frame.png x1 y1 x2 y2]
Not wired into the offline suite: it reports a measurement, and nobody has set a threshold for it to fail on.
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = (ROOT / "android/app/src/main/java/group/aethon/overdrive/Styles.kt").read_text(encoding="utf-8")
SVC = (ROOT / "android/app/src/main/java/group/aethon/overdrive/OverlayService.kt").read_text(encoding="utf-8")
FLOOR = int(re.search(r"maxOf\(Color\.alpha\(st\.bg\), (\d+)\)", SVC).group(1))


def lin(c):
    c /= 255
    return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4


def lum(rgb):
    r, g, b = rgb
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)


def contrast(a, b):
    la, lb = lum(a), lum(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


def over(fg_rgb, alpha, behind):
    return tuple(alpha * f + (1 - alpha) * w for f, w in zip(fg_rgb, behind))


def styles():
    for m in re.finditer(r'OStyle\("([^"]+)", 0x([0-9A-F]{8})\.toInt\(\), 0x([0-9A-F]{8})\.toInt\(\), 0x([0-9A-F]{8})\.toInt\(\)\)', SRC):
        name, bg, fg, ac = m.groups()
        yield name, int(bg[:2], 16), tuple(int(bg[i:i + 2], 16) for i in (2, 4, 6)), tuple(int(fg[i:i + 2], 16) for i in (2, 4, 6))


rows = []
for name, a, bg, fg in styles():
    eff = max(a, FLOOR) / 255
    c_black = contrast(fg, over(bg, eff, (0, 0, 0)))
    c_white = contrast(fg, over(bg, eff, (255, 255, 255)))
    rows.append((min(c_black, c_white), name, a, c_black, c_white))
rows.sort()
print("alpha floor applied by OverlayService: %d/255 = %.2f" % (FLOOR, FLOOR / 255))
print("%-22s %6s %12s %12s" % ("style", "alpha", "on black", "on white"))
for worst, name, a, cb, cw in rows:
    print("%-22s %6d %11.2f:1 %11.2f:1%s" % (name, a, cb, cw, "   < 4.5" if worst < 4.5 else ""))
bad = [r for r in rows if r[0] < 4.5]
print("\n%d of %d styles fall below 4.5:1 (WCAG AA body text) on a black or a white wallpaper; worst: %s at %.2f:1"
      % (len(bad), len(rows), rows[0][1], rows[0][0]))

if len(sys.argv) == 6:
    from PIL import Image
    im = Image.open(sys.argv[1]).convert("RGB")
    x1, y1, x2, y2 = map(int, sys.argv[2:6])
    px = [im.getpixel((x, y)) for y in range(y1 + 6, y2 - 6) for x in range(x1 + 6, x2 - 6)]
    px.sort(key=lum)
    dark, light = px[: len(px) // 2], px[-max(20, len(px) // 200):]
    bgm = tuple(sum(p[i] for p in dark) / len(dark) for i in range(3))
    txt = tuple(sum(p[i] for p in light) / len(light) for i in range(3))
    print("\nmeasured in %s: card background (median half) %s, text (brightest 0.5%%) %s, contrast %.2f:1"
          % (sys.argv[1], tuple(round(v) for v in bgm), tuple(round(v) for v in txt), contrast(txt, bgm)))
