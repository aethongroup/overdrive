#!/usr/bin/env python3
"""GATE: every overlay style's text must reach 4.5:1 against the pixels behind it, over any wallpaper.

Independent of the generator: it parses the colours out of the generated Styles.kt and computes the WCAG contrast of the
text colour against the card composited over a grey ramp, a black and a white wallpaper and the saturated primaries and
secondaries. It also checks the app draws the card with the style's own colour (no alpha floor put back) and that
translucency is still allowed (the Glass styles are not near-solid). Exits non-zero below the threshold.

    python3 test/android-overlay-contrast.py                      # the gate
    python3 test/android-overlay-contrast.py frame.png x1 y1 x2 y2  # also measure a captured frame
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
KT = ROOT / "android/app/src/main/java/group/aethon/overdrive"
THRESHOLD = 4.5
# A halo is a blur behind the glyphs: the derivation counts only this much of its alpha next to a stroke, so the
# gate counts the same. The number is an assumption about how a shadow renders; only the frame measurement in
# android/e2e can confirm it on pixels, and the run reports both.
HALO_COVERAGE = 0.7


def lin(c):
    c /= 255
    return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4


def lum(rgb):
    return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2])


def ratio(a, b):
    hi, lo = max(a, b), min(a, b)
    return (hi + 0.05) / (lo + 0.05)


WALLPAPERS = [(g, g, g) for g in range(0, 256, 5)] + [(255, 255, 255), (255, 0, 0), (0, 255, 0), (0, 0, 255), (0, 255, 255), (255, 0, 255), (255, 255, 0)]


def worst(alpha, bg, fg, halo=0):
    a = alpha / 255
    h = (halo / 255) * HALO_COVERAGE
    lf = lum(fg)
    w_min, at = 1e9, None
    for w in WALLPAPERS:
        comp = tuple(a * bg[i] + (1 - a) * w[i] for i in range(3))
        behind = tuple(h * bg[i] + (1 - h) * comp[i] for i in range(3)) if h else comp
        r = ratio(lf, lum(behind))
        if r < w_min:
            w_min, at = r, w
    return w_min, at


def styles(text):
    for m in re.finditer(r'OStyle\("([^"]+)", 0x([0-9A-F]{8})\.toInt\(\), 0x([0-9A-F]{8})\.toInt\(\), 0x[0-9A-F]{8}\.toInt\(\), (\d+)\)', text):
        name, bg, fg, halo = m.groups()
        yield name, int(bg[:2], 16), tuple(int(bg[i:i + 2], 16) for i in (2, 4, 6)), tuple(int(fg[i:i + 2], 16) for i in (2, 4, 6)), int(halo)


def main():
    src = (KT / "Styles.kt").read_text(encoding="utf-8")
    rows = [(worst(a, bg, fg, halo), name, a, halo) for name, a, bg, fg, halo in styles(src)]
    rows.sort(key=lambda r: r[0][0])
    fails = []
    if len(rows) < 50:
        fails.append("only %d styles parsed from Styles.kt: the parser no longer reads the file" % len(rows))
    for (w, at), name, a, halo in rows:
        if w < THRESHOLD:
            fails.append("%s: %.2f:1 over wallpaper rgb%s (alpha %d, halo %d)" % (name, w, at, a, halo))
    # the accent is fitted for large text only, and the overlay draws its text at 12sp: every text colour must be
    # the style's value colour. A later change that puts the accent on this text has to fail here.
    overlay = (KT / "OverlayService.kt").read_text(encoding="utf-8")
    for m in re.finditer(r"setTextColor\(([^)]*)\)", overlay):
        arg = m.group(1).strip()
        if arg != "st.fg":
            fails.append("OverlayService.kt draws overlay text in " + arg + ": the accent is fitted for large text only and this text is 12sp, so it must be the style's value colour")
    # no alpha floor may be put back anywhere the card is drawn
    for f in ("OverlayService.kt", "MainActivity.kt"):
        body = (KT / f).read_text(encoding="utf-8")
        if re.search(r"maxOf\(\s*Color\.alpha\(", body):
            fails.append(f + " raises the card's alpha again (maxOf(Color.alpha ...)): a floor on every style is what made them nearly solid")
    if "bg.setColor(st.bg)" not in (KT / "OverlayService.kt").read_text(encoding="utf-8"):
        fails.append("OverlayService does not draw the card with the style's own colour (bg.setColor(st.bg))")
    glass = [r for r in rows if r[1].startswith("Glass")]
    if not glass or any(r[2] >= 200 for r in glass):
        fails.append("the Glass styles are not translucent any more (alpha >= 200): glass is a standing rule")
    print("worst-case text contrast over %d wallpapers, lowest ten of %d styles:" % (len(WALLPAPERS), len(rows)))
    for (w, at), name, a, halo in rows[:10]:
        print("  %-22s %6.2f:1  alpha %3d  halo %3d  worst over rgb%s" % (name, w, a, halo, at))
    print("translucency kept: lowest card alpha %d/255, Glass at %s" % (min(r[2] for r in rows), sorted({r[2] for r in glass})))
    if len(sys.argv) == 6:
        from PIL import Image
        im = Image.open(sys.argv[1]).convert("RGB")
        x1, y1, x2, y2 = map(int, sys.argv[2:6])
        px = sorted((im.getpixel((x, y)) for y in range(y1 + 6, y2 - 6) for x in range(x1 + 6, x2 - 6)), key=lum)
        dark, light = px[: len(px) // 2], px[-max(20, len(px) // 200):]
        bgm = tuple(sum(p[i] for p in dark) / len(dark) for i in range(3))
        txt = tuple(sum(p[i] for p in light) / len(light) for i in range(3))
        print("measured in %s: card %s text %s contrast %.2f:1" % (sys.argv[1], tuple(round(v) for v in bgm), tuple(round(v) for v in txt), ratio(lum(txt), lum(bgm))))
    if fails:
        print("\nFAIL (%d):" % len(fails))
        for f in fails:
            print("  " + f)
        sys.exit(1)
    print("\nOVERLAY CONTRAST PASS: every style reaches %.1f:1 over every wallpaper tried" % THRESHOLD)


main()
