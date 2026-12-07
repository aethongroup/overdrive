#!/usr/bin/env python3
"""Fill REDLINE's language tables from a machine-translation batch, with refusals.

  # what to ask the endpoint for (one file, every language, every real gap)
  python3 tools/i18n/apply.py --request /tmp/i18n_request.json

  # apply the answers (dry run first, then --write)
  python3 tools/i18n/apply.py --batch /tmp/i18n_answers.json
  python3 tools/i18n/apply.py --batch /tmp/i18n_answers.json --write

Refusals, per pair, before anything is written:
  arabic-hand-written   Arabic is written by hand; machine output is never accepted for it
  empty                 blank or whitespace-only
  echo                  identical to the English source
  replacement-char      contains U+FFFD
  control-char          contains a raw control character
  marker                contains TODO / TBD / FIXME / undefined / null / XXX
  placeholder-set       the set of %s, {name}, <tag>, ${x} tokens differs from the source
  wrong-script          no character in the language's own script
  mostly-latin          the language's script covers under a quarter of the letters

Existing real translations are never overwritten unless --force. After writing, every
pair is read back off disk and the run fails if one did not land.
"""
import argparse
import json
import sys

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import i18nlib

SURFACES = ("web", "desktop", "android")


def build_request(inv):
    req = {}
    for name in SURFACES:
        for lang, rows in inv[name]["languages"].items():
            for e in rows:
                if e["invariant"] or lang == "ar":
                    continue
                req.setdefault(lang, {})[e["key"]] = None
    return req


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--request", help="write the source strings to translate")
    ap.add_argument("--batch", help="answers to apply: {lang: {english: translation}}")
    ap.add_argument("--write", action="store_true", help="persist (default is a dry run)")
    ap.add_argument("--force", action="store_true", help="overwrite an existing real translation")
    ap.add_argument("--surfaces", default=",".join(SURFACES))
    ap.add_argument("--limit", type=int, help="stop after N accepted pairs (for a trial run)")
    args = ap.parse_args()
    surfaces = [s.strip() for s in args.surfaces.split(",") if s.strip()]

    inv = i18nlib.inventory()
    if args.request:
        req = build_request(inv)
        json.dump(req, open(args.request, "w"), ensure_ascii=False, indent=1)
        print(f"request: {sum(len(v) for v in req.values())} strings in {len(req)} languages -> {args.request}")
        if not args.batch:
            return

    batch = json.load(open(args.batch, encoding="utf-8"))
    # current tables, so a real translation is never silently replaced
    _, web = i18nlib.load_web()
    _, desk, _ = i18nlib.load_desktop()
    _, andr, _ = i18nlib.load_android()
    tag2name = i18nlib.android_tag_map(open(i18nlib.ANDROID, encoding="utf-8").read())
    current = {"web": web, "desktop": desk, "android": {tag2name.get(n, n): t for n, t in andr.items()}}

    accepted, refused = {}, {}
    for lang, pairs in batch.items():
        for src, out in pairs.items():
            reasons = i18nlib.validate(lang, src, out) if isinstance(out, str) else ["empty"]
            if reasons:
                refused.setdefault(reasons[0], []).append((lang, src))
                continue
            for name in surfaces:
                table = current[name].get(lang, {})
                have = table.get(src)
                if have and have != src and not args.force:
                    refused.setdefault("already-translated", []).append((lang, src, name))
                    continue
                accepted.setdefault(name, {}).setdefault(lang, {})[src] = out

    n_pairs = sum(len(p) for surf in accepted.values() for p in surf.values())
    if args.limit:
        trimmed, n = {}, 0
        for name, surf in accepted.items():
            for lang, pairs in surf.items():
                room = args.limit - n
                if room <= 0:
                    break
                trimmed.setdefault(name, {})[lang] = dict(list(pairs.items())[:room])
                n += len(trimmed[name][lang])
        accepted, n_pairs = trimmed, n

    print(f"accepted {n_pairs} pairs across {len(accepted)} surfaces")
    for reason, rows in sorted(refused.items(), key=lambda x: -len(x[1])):
        print(f"  refused {len(rows):>4}  {reason}  e.g. {rows[0][0]} {rows[0][1][:50]!r}")
    if not n_pairs:
        return
    if not args.write:
        print("dry run: nothing written (add --write)")
        return

    if accepted.get("desktop"):
        i18nlib.apply_desktop(accepted["desktop"], write=True)
    if accepted.get("android"):
        i18nlib.apply_android(accepted["android"], write=True)
    for lang, pairs in accepted.get("web", {}).items():
        table = json.load(open(f"{i18nlib.WEB_DIR}/{lang}.json", encoding="utf-8"))
        table.update(pairs)
        i18nlib.save_web(lang, table)

    problems = []
    for name, surf in accepted.items():
        problems += i18nlib.verify(surf, [name])
    if problems:
        print(f"READ-BACK FAILED for {len(problems)} pairs:")
        for p in problems[:20]:
            print("  ", p)
        sys.exit(1)
    print(f"read back {n_pairs} pairs from disk: all present and none identical to English")


if __name__ == "__main__":
    main()
