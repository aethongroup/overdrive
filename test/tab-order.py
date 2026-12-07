#!/usr/bin/env python3
"""Fail when the desktop and the phone stop showing the same destinations in the same order.

The two apps are the same product on two screens. A tab added to one and not the other is how they drift into looking
like two different programs, which is a thing the person using them notices immediately and nobody catches in review.

  desktop: <nav> in src/ui/index.html, <button data-t="mon">Monitor</button> in order
  phone:   Tabs.ORDER in android/.../Tabs.kt, "mon" to "Monitor" in order
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HTML = os.path.join(ROOT, "src", "ui", "index.html")
KT = os.path.join(ROOT, "android", "app", "src", "main", "java", "group", "aethon", "overdrive", "Tabs.kt")


def desktop():
    html = open(HTML, encoding="utf-8").read()
    nav = re.search(r"<nav>(.*?)</nav>", html, re.S)
    if not nav:
        sys.exit("FAIL: no <nav> in src/ui/index.html, so the desktop's tab order cannot be read")
    return re.findall(r'data-t="([^"]+)"[^>]*>([^<]*)<', nav.group(1))


def phone():
    src = open(KT, encoding="utf-8").read()
    block = re.search(r"ORDER:\s*List<Pair<String,\s*String>>\s*=\s*listOf\((.*?)\)", src, re.S)
    if not block:
        sys.exit("FAIL: no Tabs.ORDER in Tabs.kt, so the phone's tab order cannot be read")
    return re.findall(r'"([^"]+)"\s+to\s+"([^"]+)"', block.group(1))


def main():
    d, p = desktop(), phone()
    print("desktop:", " -> ".join(i for i, _ in d))
    print("phone:  ", " -> ".join(i for i, _ in p))
    problems = []
    if [i for i, _ in d] != [i for i, _ in p]:
        problems.append("the destinations differ or are in a different order")
    for (di, dl), (pi, pl) in zip(d, p):
        if di == pi and dl.strip() != pl.strip():
            problems.append("%s: desktop says %r, phone says %r" % (di, dl.strip(), pl.strip()))
    if problems:
        for x in problems:
            print("FAIL:", x)
        sys.exit(1)
    print("TAB ORDER OK (%d destinations, same order, same labels)" % len(d))


if __name__ == "__main__":
    main()
