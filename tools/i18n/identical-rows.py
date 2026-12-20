#!/usr/bin/env python3
"""Export the identical-to-English rows for one surface, measured from this tree.

The language lane works from queue files and cannot read this repository, so it cannot
check what it was given. This writes the rows from the tree itself, with the commit and
the counts, so a cell can be traced to the file and the line it came from.

  python3 tools/i18n/identical-rows.py --surface android --jsonl rows.jsonl --csv rows.csv
  python3 tools/i18n/identical-rows.py --surface web --jsonl rows.jsonl --csv rows.csv

A row is a cell where the table holds the English string itself and the gate would fail
it: allowed values (brands, units, declared per-locale loanwords) and recorded exceptions
are not rows, because the lane must not be sent work that is already settled.
"""
import argparse
import csv
import json
import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gate  # noqa: E402
import i18nlib  # noqa: E402


def commit():
    """The commit these rows were read from, so a cell can be traced back to the tree that produced it."""
    try:
        out = subprocess.run(["git", "rev-parse", "HEAD"], cwd=i18nlib.ROOT, capture_output=True, text=True, check=False)
        return out.stdout.strip() or "unknown"
    except Exception:
        return "unknown"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--surface", required=True, choices=["web", "android", "desktop"])
    ap.add_argument("--jsonl", required=True)
    ap.add_argument("--csv", required=True)
    args = ap.parse_args()

    exc = gate.load_json(gate.EXCEPTIONS, {"exceptions": []})["exceptions"]
    allowed = gate.identical_list()
    src = gate.english_sources()
    data = src[args.surface]

    def excepted(lang, key):
        for e in exc:
            if e["surface"] == args.surface and e["key"] == key and e.get("lang") in ("*", lang):
                return True
        return False

    rows = []
    for lang, table in data["tables"].items():
        for key in data["keys"]:
            if i18nlib.invariant(key):
                continue
            if table.get(key) != key:
                continue
            if excepted(lang, key):
                continue
            verdict = gate.identical_verdict(args.surface, lang, key, allowed)
            if not verdict:
                continue
            rows.append({"surface": args.surface, "locale": lang, "key": key, "value": key,
                         "tier": "identical-to-english", "why": verdict})

    rows.sort(key=lambda r: (r["locale"], r["key"]))
    with open(args.jsonl, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    with open(args.csv, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["surface", "locale", "key", "why"])
        for r in rows:
            w.writerow([r["surface"], r["locale"], r["key"], r["why"]])

    per = {}
    for r in rows:
        per[r["locale"]] = per.get(r["locale"], 0) + 1
    print(f"{args.surface}: {len(rows)} rows in {len(per)} locales, from commit {commit()}")
    for l in sorted(per, key=lambda x: -per[x])[:10]:
        print(f"  {l:8} {per[l]}")


if __name__ == "__main__":
    main()
