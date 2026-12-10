#!/usr/bin/env python3
"""Do two raw screencaps differ inside a rectangle? Raw `screencap` (no -p) is a small header then w*h RGBA bytes.
usage: pixels.py A.raw B.raw x1 y1 x2 y2 -> prints fraction of differing pixels in the rectangle; exit 0 if > 0.15
The overlay frame needs pixels, not just a window in a dump: a window can exist and draw nothing."""
import struct
import sys


def load(path):
    d = open(path, "rb").read()
    w, h = struct.unpack("<II", d[:8])
    return w, h, d[len(d) - w * h * 4:]


def diff_fraction(a, b, rect):
    wa, ha, pa = a
    wb, hb, pb = b
    if (wa, ha) != (wb, hb):
        return 1.0
    x1, y1, x2, y2 = rect
    x1, y1, x2, y2 = max(0, x1), max(0, y1), min(wa, x2), min(ha, y2)
    n = d = 0
    for y in range(y1, y2, 2):
        row = y * wa * 4
        for x in range(x1, x2, 2):
            i = row + x * 4
            n += 1
            if abs(pa[i] - pb[i]) + abs(pa[i + 1] - pb[i + 1]) + abs(pa[i + 2] - pb[i + 2]) > 24:
                d += 1
    return d / n if n else 0.0


if __name__ == "__main__":
    r = tuple(int(v) for v in sys.argv[3:7])
    f = diff_fraction(load(sys.argv[1]), load(sys.argv[2]), r)
    print("%.3f" % f)
    sys.exit(0 if f > 0.15 else 1)
