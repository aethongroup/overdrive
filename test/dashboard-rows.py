#!/usr/bin/env python3
"""Nothing on the Dashboard may disappear, and no row may sit there without a value.

The Dashboard was rebuilt from a stack of twenty-five rows into four verdicts, a band that is empty when nothing
is wrong, and the same six cards one tap down. "Nothing is lost" is a claim until something checks it, and no
photograph can check it either: a frame shows what is on screen, not what is reachable. This walks the source
instead, and it fails on four different kinds of loss:

  1. a row the layout draws that the reading never fills, so it would sit at "..." forever
  2. a value the reading fills that no row draws, so a reading exists but nobody can see it
  3. the verdict view no longer calling the card builder, so the old Dashboard is unreachable from it
  4. a field on the Reading data class that the screen never reads, so the sampler collects it for nothing

It reads the Kotlin as text, which is crude on purpose: the alternative is a screenshot, and there are none.
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "android/app/src/main/java/group/aethon/overdrive/MainActivity.kt")
READING = os.path.join(ROOT, "android/app/src/main/java/group/aethon/overdrive/Sampler.kt")


def strip_comments(text):
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    return re.sub(r"//[^\n]*", "", text)


def main():
    src = strip_comments(open(SRC, encoding="utf-8").read())
    fails = []

    # 1/2. rows drawn against values filled
    drawn = set()
    for m in re.finditer(r'card\(\s*"([^"]*)"((?:\s*,\s*"[^"]*")*)\s*\)', src):
        drawn |= {x for x in re.findall(r'"([^"]*)"', m.group(2))}
    filled = set(re.findall(r'set\(\s*"([^"]*)"\s*,', src))

    for label in sorted(drawn - filled):
        fails.append('the row %r is drawn but nothing ever sets its value' % label)
    for label in sorted(filled - drawn):
        fails.append('the value %r is set but no card draws it' % label)

    # 3. the verdict view has to reach the cards
    verdict = re.search(r"private fun dashboardList\(root: LinearLayout\)\s*\{(.*?)\n    \}", src, re.S)
    if not verdict:
        fails.append("dashboardList is missing, so the verdict view was removed")
    elif "dashboardCards(" not in verdict.group(1):
        fails.append("dashboardList does not call dashboardCards, so the cards are unreachable from the new view")
    if "dashboardCards(root)" not in src:
        fails.append("the Cards dashboard is never built from the tab, so the original stack cannot be shown")

    # 4. every field the sampler collects is read by the screen
    reading = re.search(r"data class Reading\((.*?)\)\s*\n", open(READING, encoding="utf-8").read(), re.S)
    fields = re.findall(r"val\s+(\w+)\s*:", reading.group(1)) if reading else []
    if not fields:
        fails.append("the Reading data class could not be read, so this check proves nothing")
    for f in fields:
        if not re.search(r"\br\.%s\b" % re.escape(f), src):
            fails.append("Reading.%s is collected and never shown" % f)

    print("dashboard: %d row(s) drawn, %d value(s) filled, %d Reading field(s)" % (len(drawn), len(filled), len(fields)))
    if fails:
        print("FAIL: the dashboard loses something")
        for f in fails:
            print("  -", f)
        return 1
    print("OK: every row has a value, every value has a row, the cards are reachable, every Reading is shown")
    return 0


if __name__ == "__main__":
    sys.exit(main())
