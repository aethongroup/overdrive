#!/usr/bin/env python3
"""Find the overlay window that belongs to one app in a `dumpsys window windows` dump.

A window counts only when BOTH hold: the app owns it, and its type is APPLICATION_OVERLAY. The system keeps overlay
windows of its own on screen at all times (a full-screen one was in the dump on 10 Dec before the overlay was ever
switched on), and the app always has its activity window, so either test alone matches when it must not.

usage: overlay_windows.py PACKAGE DUMPFILE   -> prints one line per matching window, exit 0 if any, 1 if none
       a line is:  frame=x1,y1,x2,y2  (or frame=none when the dump has no usable rectangle)
"""
import re
import sys


def blocks(text):
    cur = []
    for line in text.splitlines():
        if re.match(r"\s*Window #\d+ Window\{", line):
            if cur:
                yield cur
            cur = [line]
        elif cur:
            cur.append(line)
    if cur:
        yield cur


def owner_ok(block, pkg):
    head = block[0]
    in_head = re.search(r"\bu\d+ " + re.escape(pkg) + r"\}", head) is not None
    in_body = any(re.search(r"\b(package|pkg)=" + re.escape(pkg) + r"\b", l) for l in block)
    return in_head or in_body


def type_ok(block):
    return any(re.search(r"\bty=APPLICATION_OVERLAY\b", l) for l in block)


def frame_of(block):
    for l in block:
        m = re.search(r"(?<![A-Za-z])frame=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]", l)
        if m:
            x1, y1, x2, y2 = map(int, m.groups())
            if 0 <= x1 < x2 <= 20000 and 0 <= y1 < y2 <= 20000:
                return (x1, y1, x2, y2)
    return None


def find(text, pkg):
    out = []
    for b in blocks(text):
        if owner_ok(b, pkg) and type_ok(b):
            out.append(frame_of(b))
    return out


if __name__ == "__main__":
    pkg, path = sys.argv[1], sys.argv[2]
    hits = find(open(path, errors="replace").read(), pkg)
    for f in hits:
        print("frame=" + (",".join(map(str, f)) if f else "none"))
    sys.exit(0 if hits else 1)
