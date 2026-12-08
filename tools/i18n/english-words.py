#!/usr/bin/env python3
"""Fail the build when a translated string still carries English function words.

A presence gate counts keys. It cannot see a half-translated sentence: every key is there, and one of them reads
"Read-only browser of device storage" in a pack that is otherwise finished. This looks for the closed set of little
English words that no language on the picker shares, inside values that are not simply the English source itself.
Nouns are deliberately not in the list: apps, site, dashboard and CPU are legitimate in half of Europe.

The baseline is the list of hits that already existed when this check was written. It may shrink at any time and it
grows only through --accept, which prints every entry it is about to accept. A guard that writes its own baseline and
reads it back can never fail, so growing it is a deliberate, visible act.

  python3 tools/i18n/english-words.py            # compare with the baseline; fail on anything not already accepted
  python3 tools/i18n/english-words.py --report   # every current hit, no baseline comparison
  python3 tools/i18n/english-words.py --shrink   # drop entries that no longer hit (shrinking never needs a flag)
  python3 tools/i18n/english-words.py --accept   # print every hit and record them as accepted debt
"""
import argparse
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import i18nlib  # noqa: E402

BASELINE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "english-words-baseline.json")

# The little words no language on the picker shares. Nouns are not here on purpose.
WORDS = ("the", "and", "with", "your", "onto", "into", "that", "from", "this", "these", "those", "their", "there",
         "which", "while", "would", "should", "because", "before", "after", "about", "only")
PATTERN = re.compile(r"(?<![A-Za-z])(" + "|".join(WORDS) + r")(?![A-Za-z])", re.I)

# A word on the list that is also a real word in one language. "into" is the Xhosa and Zulu noun for a thing
# ("into" / "izinto"), so it is not evidence of English there. Everything else stays in scope for every language.
EXEMPT = {("into", "xh"), ("into", "zu")}


def packs():
    """Every shipped pack that is not English: (surface, lang, table)."""
    _, web = i18nlib.load_web()
    for lang, table in sorted(web.items()):
        if lang != "en" and isinstance(table, dict):
            yield "web", lang, table
    _, desk, _ = i18nlib.load_desktop()
    for lang, table in sorted(desk.items()):
        if lang != "en":
            yield "desktop", lang, table
    src, andr, _ = i18nlib.load_android()
    tag = i18nlib.android_tag_map(src)
    for name, table in sorted(andr.items()):
        lang = tag.get(name, name)
        if lang != "en":
            yield "android", lang, table


def scan():
    hits = []
    for surface, lang, table in packs():
        for key, value in sorted(table.items()):
            if not isinstance(value, str) or not value.strip():
                continue
            if value == key:            # the English source echoed: the presence gate already records that gap
                continue
            if i18nlib.invariant(key):  # a brand, a unit, a file extension: English is correct there
                continue
            found = sorted({m.group(1).lower() for m in PATTERN.finditer(value)} - {w for w, l in EXEMPT if l == lang})
            if found:
                hits.append({"surface": surface, "lang": lang, "key": key, "words": found, "value": value})
    return hits


def ident(h):
    return "%s|%s|%s" % (h["surface"], h["lang"], h["key"])


def load_baseline():
    if not os.path.exists(BASELINE):
        return None
    return json.load(open(BASELINE, encoding="utf-8"))


def write_baseline(hits, note):
    doc = {"note": note, "recorded": "2026-12-08",
           "accepted": [{k: h[k] for k in ("surface", "lang", "key", "words")} for h in hits]}
    json.dump(doc, open(BASELINE, "w", encoding="utf-8"), ensure_ascii=False, indent=1, sort_keys=True)
    print("baseline: %d accepted entries -> %s" % (len(hits), os.path.relpath(BASELINE)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--report", action="store_true", help="print every hit and stop")
    ap.add_argument("--accept", action="store_true", help="print every hit and record it as accepted debt")
    ap.add_argument("--shrink", action="store_true", help="drop accepted entries that no longer hit")
    ap.add_argument("--show", type=int, default=25, help="how many entries to print when failing")
    args = ap.parse_args()

    hits = scan()
    by_id = {ident(h): h for h in hits}
    counts = {}
    for h in hits:
        counts[h["surface"]] = counts.get(h["surface"], 0) + 1

    if args.report:
        for h in hits:
            print("%-8s %-6s %-52s %s" % (h["surface"], h["lang"], h["key"][:52], ",".join(h["words"])))
        print("\n%d strings in %d packs carry English function words" % (len(hits), len({(h["surface"], h["lang"]) for h in hits})))
        return 0

    base = load_baseline()
    if args.accept:
        for h in hits:
            print("ACCEPT %-8s %-6s %-52s %s" % (h["surface"], h["lang"], h["key"][:52], ",".join(h["words"])))
        write_baseline(hits, "English function words inside a translated string that already existed when the check "
                             "was written. Fix the string, or add it here with --accept, never by editing the count.")
        return 0

    if base is None:
        print("FAIL: no baseline at %s. Run --accept once, reading every entry it prints." % os.path.relpath(BASELINE))
        return 1

    accepted = {ident(h): h for h in base["accepted"]}
    new = [by_id[i] for i in sorted(set(by_id) - set(accepted))]
    gone = sorted(set(accepted) - set(by_id))

    if args.shrink:
        if gone:
            write_baseline([by_id[i] for i in sorted(by_id)], base["note"])
        else:
            print("nothing to shrink: every accepted entry still hits")
        return 0

    if gone:
        print("note: %d accepted entry(ies) no longer hit; run --shrink to drop them" % len(gone))
        for i in gone[:5]:
            print("   fixed: %s" % i.replace("|", " "))

    if new:
        print("FAIL: %d translated string(s) carry English function words that were not already accepted:" % len(new))
        for h in new[:args.show]:
            print("   %-8s %-6s %-46s [%s] %r" % (h["surface"], h["lang"], h["key"][:46], ",".join(h["words"]),
                                                  h["value"][:70]))
        if len(new) > args.show:
            print("   ... and %d more (--report prints every one)" % (len(new) - args.show))
        print("\nTranslate the sentence, or if it is a deliberate loanword, add it with --accept, which prints")
        print("every entry it records. The baseline only shrinks on its own; growing it is a decision.")
        return 1

    where = ", ".join("%s %d" % (k, v) for k, v in sorted(counts.items())) or "none anywhere"
    print("i18n gate: no English function words inside a translated string that were not already accepted "
          "(%d accepted hit(s); %s)" % (len(hits), where))
    return 0


if __name__ == "__main__":
    sys.exit(main())
