#!/usr/bin/env python3
"""Print REDLINE's i18n gap inventory, and optionally write it out.

  python3 tools/i18n/inventory.py                 # summary table
  python3 tools/i18n/inventory.py --txt gaps.txt  # full keyed leftover list
  python3 tools/i18n/inventory.py --json gaps.json

A string counts as translated only when it is present in the language table and is not
byte-identical to the English. Brand names and bare file extensions are reported
separately because they stay as they are in every language.
"""
import argparse
import collections
import json
import sys

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import i18nlib


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--txt")
    ap.add_argument("--json")
    ap.add_argument("--lang", help="only this language")
    args = ap.parse_args()

    inv = i18nlib.inventory()
    print("SURFACE   LANGS  KEYS  RAW GAPS  REAL GAPS  BRAND/EXT ONLY")
    total_real = 0
    for name in ("web", "desktop", "android"):
        s = inv[name]
        langs = s["languages"] if not args.lang else {args.lang: s["languages"].get(args.lang, [])}
        raw = sum(len(v) for v in langs.values())
        real = sum(1 for v in langs.values() for e in v if not e["invariant"])
        total_real += real
        print(f"{name:<9} {len(langs):>5} {s['keys']:>5} {raw:>9} {real:>10} {raw - real:>15}")
    print(f"\ntotal real gaps: {total_real}")

    per = collections.Counter()
    for name in ("web", "desktop", "android"):
        for lang, rows in inv[name]["languages"].items():
            per[lang] += sum(1 for e in rows if not e["invariant"])
    print("\nreal gaps per language (all surfaces):")
    for lang, n in per.most_common():
        print(f"  {lang:<8} {n}")

    if args.txt:
        out = ["REDLINE i18n inventory",
               "Rule (fleet): a string counts as translated only when it is present and not byte-identical to the English.",
               ""]
        for name in ("web", "desktop", "android"):
            out.append(f"### {name} ({inv[name]['keys']} keys)")
            for lang in sorted(inv[name]["languages"]):
                rows = inv[name]["languages"][lang]
                real = [e for e in rows if not e["invariant"]]
                inv_only = [e for e in rows if e["invariant"]]
                if not rows:
                    continue
                out.append("")
                out.append(f"-- {lang}: {len(real)} real, {len(inv_only)} brand/extension-only")
                for e in real:
                    out.append(f"   [{e['why']}] {e['en']}")
                    out.append(f"       now: {'<MISSING>' if e['cur'] is None else e['cur']}")
                if inv_only:
                    out.append("   brand/extension-only: " + "; ".join(sorted({e['en'] for e in inv_only})))
        open(args.txt, "w", encoding="utf-8").write("\n".join(out) + "\n")
        print(f"\nwrote {args.txt}")
    if args.json:
        json.dump(inv, open(args.json, "w"), ensure_ascii=False, indent=1)
        print(f"wrote {args.json}")


if __name__ == "__main__":
    main()
