#!/usr/bin/env python3
"""Regenerate one language's whole table from a complete set of translations.

Regeneration, not patching: every string in the language is replaced by the new answer, so
one language comes from one pass and a diff means something. Arabic is refused - it is
written by hand.

  # what to send: one file per chunk of 40 strings
  python3 tools/i18n/regen.py --lang de --request /tmp/de-req

  # apply a complete answer set, with a sheet comparing old and new
  python3 tools/i18n/regen.py --lang de --answers /tmp/de-answers.json --sheet /tmp/de-sheet.txt --write

Answers are {english: translation}. Every answer is validated with the same refusals the
gap-filling applier uses. For a regeneration a single refused string stops the whole write:
a half-regenerated table is the thing this mode exists to avoid.
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import i18nlib

CHUNK = 40   # the endpoint's hard cap per request


def surface_keys():
    en, web = i18nlib.load_web()
    _, desk, _ = i18nlib.load_desktop()
    _, andr, _ = i18nlib.load_android()
    tag = i18nlib.android_tag_map(open(i18nlib.ANDROID, encoding="utf-8").read())
    return {
        "web": list(en),
        "desktop": i18nlib.desktop_universe(desk),
        "android": i18nlib.android_universe(andr),
    }, {"web": web, "desktop": desk, "android": {tag.get(n, n): andr[n] for n in andr}}


def write_web(lang, answers):
    en, web = i18nlib.load_web()
    old = web.get(lang, {})
    table = {}
    for k in list(en) + [k for k in old if k not in en]:
        if i18nlib.invariant(k):
            table[k] = old.get(k, k)
        else:
            table[k] = answers.get(k, old.get(k, k))
    i18nlib.save_web(lang, table)
    return table


def write_desktop(lang, answers, allowed):
    # Only the keys this surface actually carries. Writing the whole answer set here is what turned one
    # language's block into the desktop's English source of truth and made the other 96 look empty.
    src, tables, spans = i18nlib.load_desktop()
    old = tables[lang]
    order = [k for k in old if k in allowed] + [k for k in answers if k in allowed and k not in old]
    lines = []
    for k in order:
        v = old.get(k, k) if i18nlib.invariant(k) else answers.get(k, old.get(k, k))
        lines.append(' "{}": {}'.format(json.dumps(k, ensure_ascii=False)[1:-1],
                                        json.dumps(v, ensure_ascii=False)))
    body = "\n" + ",\n".join(lines) + "\n"
    start, end = spans[lang]
    open(i18nlib.DESKTOP, "w", encoding="utf-8").write(src[:start] + body + src[end:])
    return dict(zip(order, [old.get(k, k) if i18nlib.invariant(k) else answers.get(k, old.get(k, k)) for k in order]))


def write_android(tag, answers, allowed):
    src = open(i18nlib.ANDROID, encoding="utf-8").read()
    name = i18nlib.android_name_by_tag(src)[tag]
    m = None
    for cand in i18nlib.ANDROID_BLOCK.finditer(src):
        if cand.group(2) == name:
            m = cand
    old = i18nlib.parse_kotlin_pairs(i18nlib.strip_kotlin_comments(m.group(3)))
    order = [k for k in old if k in allowed] + [k for k in answers if k in allowed and k not in old]
    pairs = []
    for k in order:
        v = old.get(k, k) if i18nlib.invariant(k) else answers.get(k, old.get(k, k))
        pairs.append('"{}" to "{}",'.format(i18nlib._kotlin_escape(k), i18nlib._kotlin_escape(v)))
    lines, cur = [], ""
    for pair in pairs:                       # pack pairs onto lines, the way the file already reads
        if cur and len(cur) + len(pair) > 160:
            lines.append(cur.rstrip())
            cur = ""
        cur += pair + " "
    if cur:
        lines.append(cur.rstrip().rstrip(","))
    if lines:
        lines[-1] = lines[-1].rstrip(",")
    body = "\n" + "\n".join("        " + l for l in lines) + "\n    "
    open(i18nlib.ANDROID, "w", encoding="utf-8").write(src[:m.start(3)] + body + src[m.end(3):])
    return dict(zip(order, [old.get(k, k) if i18nlib.invariant(k) else answers.get(k, old.get(k, k)) for k in order]))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lang", required=True)
    ap.add_argument("--request", help="write chunk files here, 40 strings each")
    ap.add_argument("--answers", help="a complete answer set: {english: translation}")
    ap.add_argument("--sheet", help="write a comparison sheet here")
    ap.add_argument("--write", action="store_true")
    ap.add_argument("--no-validate", action="store_true", help="writer self-test only")
    args = ap.parse_args()
    lang = args.lang
    if lang == "ar":
        sys.exit("Arabic is hand-written; regeneration never touches it.")

    keys, tables = surface_keys()
    wanted = sorted({k for surface in keys for k in keys[surface] if not i18nlib.invariant(k)})
    print(f"{lang}: {len(wanted)} strings across {len(keys['web'])} web, {len(keys['desktop'])} desktop, {len(keys['android'])} android keys")

    if args.request:
        os.makedirs(args.request, exist_ok=True)
        for i in range(0, len(wanted), CHUNK):
            chunk = wanted[i:i + CHUNK]
            path = os.path.join(args.request, f"{lang}-{i // CHUNK + 1:02d}.json")
            json.dump({"lang": lang, "strings": chunk}, open(path, "w"), ensure_ascii=False, indent=1)
        print(f"wrote {(len(wanted) + CHUNK - 1) // CHUNK} request file(s) of at most {CHUNK} strings to {args.request}")
        if not args.answers:
            return

    answers = json.load(open(args.answers, encoding="utf-8"))
    missing_all = [k for k in wanted if not isinstance(answers.get(k), str) or not answers.get(k)]
    # A string with no answer is only allowed to stay absent when the gap is already written down in
    # exceptions.json for every surface that carries it. Anything else stops the write, as before.
    missing = [k for k in missing_all
               if not all(i18nlib.excepted(surface, lang, k)
                          for surface in ("web", "desktop", "android") if k in keys[surface])]
    excepted_missing = [k for k in missing_all if k not in missing]
    refused = {k: i18nlib.validate(lang, k, answers[k]) for k in wanted
               if isinstance(answers.get(k), str) and answers.get(k) and not args.no_validate}
    refused = {k: r for k, r in refused.items() if r}
    extra = [k for k in answers if k not in wanted]

    print(f"answers: {len(answers)} given, {len(wanted) - len(missing)} of {len(wanted)} wanted present")
    if extra:
        print(f"  {len(extra)} answer(s) for strings that are not in the app: {extra[:3]}")
    if missing:
        print(f"  MISSING {len(missing)}: {missing[:5]}")
    if excepted_missing:
        print(f"  {len(excepted_missing)} string(s) stay in English because the gap is recorded: {excepted_missing[:5]}")
    # An echo is normally the model failing. It is the right answer in one case: a short fragment
    # whose form is the same words (Name, Normal, Offline, Position; "Styles (", "max MHz"). That is a gap the gate
    # counts, so it is only accepted when it is already written down in exceptions.json for every
    # surface that carries the key. Nothing is waved through silently.
    excepted_echo = sorted(
        k for k, r in refused.items()
        if r == ["echo"] and len(k.split()) <= 3 and len(k.strip()) <= 24
        and all(i18nlib.excepted(surface, lang, k)
                for surface in ("web", "desktop", "android") if k in keys[surface]))
    for k in excepted_echo:
        refused.pop(k)
    if excepted_echo:
        print(f"  {len(excepted_echo)} echo(s) accepted because the gap is recorded: {excepted_echo}")

    for k, r in list(refused.items())[:15]:
        print(f"  refused {r}: {k[:50]!r} -> {answers[k][:40]!r}")
    if refused:
        print(f"  {len(refused)} refused in total")

    if args.sheet:
        old_all = {}
        for surface in ("web", "desktop", "android"):
            old_all.update({k: tables[surface].get(lang, {}).get(k) for k in keys[surface]})
        rows = ["# {} regeneration sheet".format(lang),
                "{} strings. old is what ships now, new is what the endpoint returned.".format(len(wanted)), ""]
        changed = 0
        for k in wanted:
            old = old_all.get(k)
            new = answers.get(k)
            mark = "SAME" if old == new else "CHANGED"
            if old != new:
                changed += 1
            rows.append(f"[{mark}] {k}")
            rows.append(f"   old: {old if old is not None else '<absent>'}")
            rows.append(f"   new: {new if new is not None else '<absent>'}")
        rows.insert(2, f"{changed} of {len(wanted)} strings change, {len(wanted) - changed} stay identical.")
        open(args.sheet, "w", encoding="utf-8").write("\n".join(rows) + "\n")
        print(f"sheet: {changed} changed of {len(wanted)} -> {args.sheet}")

    if missing or refused:
        print("not writing: a regeneration must be complete and clean")
        return 1
    if not args.write:
        print("dry run: nothing written (add --write)")
        return 0

    write_web(lang, answers)
    write_desktop(lang, answers, set(keys["desktop"]))
    write_android(lang, answers, set(keys["android"]))

    # read back from disk, key by key
    _, web = i18nlib.load_web()
    _, desk, _ = i18nlib.load_desktop()
    _, andr, _ = i18nlib.load_android()
    tag = i18nlib.android_name_by_tag(open(i18nlib.ANDROID, encoding="utf-8").read())   # tag -> block name
    bad = []
    for k in keys["web"]:
        if not i18nlib.invariant(k) and web[lang].get(k) != answers[k]:
            bad.append(("web", k))
    for k in keys["desktop"]:
        if not i18nlib.invariant(k) and desk[lang].get(k) != answers[k]:
            bad.append(("desktop", k))
    for k in keys["android"]:
        if not i18nlib.invariant(k) and andr[tag[lang]].get(k) != answers[k]:
            bad.append(("android", k))
    if bad:
        print(f"READ-BACK FAILED for {len(bad)} strings: {bad[:5]}")
        return 1
    print(f"read back {len(wanted)} strings from all three files: every one matches the answers")
    return 0


if __name__ == "__main__":
    sys.exit(main())
