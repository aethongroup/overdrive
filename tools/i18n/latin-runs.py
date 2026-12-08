#!/usr/bin/env python3
"""Fail the build when a pack in a non-Latin script still carries a run of English words.

A key count cannot see it and a script check cannot either: the string is there, in the right script, with an
untranslated phrase sitting inside it ("Allow display over other apps" in Persian, "OS cache" in Lao). This looks for
runs of two or more Latin words inside a pack whose own script is not Latin, and flags a run only when it is in
neither the shared exemptions list nor this product's own always-Latin list.

Why two or more words: a single Latin token is a loanword in most of these languages ("app", "site", "GPU"), and a gate
that flags those gets switched off within a day. A run of two or more is a sentence fragment that nobody translated.

  python3 tools/i18n/latin-runs.py            # compare with the baseline; fail on anything not already accepted
  python3 tools/i18n/latin-runs.py --report   # every current hit, no baseline comparison
  python3 tools/i18n/latin-runs.py --shrink   # drop entries that no longer hit (shrinking never needs a flag)
  python3 tools/i18n/latin-runs.py --accept   # print every hit and record them as accepted debt
"""
import argparse
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import i18nlib  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
EXEMPTIONS = os.path.join(HERE, "latin-exemptions.json")
BASELINE = os.path.join(HERE, "latin-runs-baseline.json")

# This product's own always-Latin list: the brand family, the names the app itself carries, and the unit and chip
# words the packs already treat as fixed. The shared list covers the rest.
ALWAYS = {
    "redline", "datum", "aethon", "overdrive", "presentmon", "smart", "screensmartscreen", "nvml", "dxgi", "wmi",
    "lhm", "gpu", "cpu", "fps", "vram", "ram", "ssd", "hdd", "nvidia", "amd", "intel", "appimage", "deb", "apk",
    "exe", "dmg", "windows", "macos", "linux", "android", "ios", "webview", "directx", "vulkan", "opengl",
}

WORD = re.compile(r"[A-Za-z][A-Za-z'\-]*")


def shared_tokens():
    doc = json.load(open(EXEMPTIONS, encoding="utf-8"))
    exact, loose = set(), set()
    for body in doc["classes"].values():
        for t in body.get("tokens") or []:
            if t.isupper() or any(c.isupper() for c in t[1:]):
                exact.add(t)
            loose.add(t.lower())
    return exact, loose


def packs():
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


def non_latin_langs():
    """The languages whose own text is not written in Latin letters, decided from the packs themselves."""
    out = set()
    for _, lang, table in packs():
        sample = "".join(v for v in table.values() if isinstance(v, str))[:6000]
        latin = len(re.findall(r"[A-Za-z]", sample))
        other = len(re.findall(r"[^\x00-\x7f]", sample))
        if other > latin * 2 and other > 200:
            out.add(lang)
    return out


def runs_in(value, exact, loose):
    """Maximal runs of non-exempt Latin words: the phrase that nobody translated, not a sliding window of it."""
    hits, seq, last_end = [], [], -1
    for m in WORD.finditer(value):
        tok = m.group(0)
        low = tok.lower()
        exempt = tok in exact or low in loose or low in ALWAYS
        adjacent = last_end != -1 and value[last_end:m.start()].strip(" -") == ""
        if exempt or not adjacent:
            if len(seq) >= 2:
                hits.append(" ".join(seq))
            seq = []
        if not exempt:
            seq.append(tok)
        last_end = m.end()
    if len(seq) >= 2:
        hits.append(" ".join(seq))
    return sorted(set(hits))


def scan():
    exact, loose = shared_tokens()
    langs = non_latin_langs()
    hits = []
    for surface, lang, table in packs():
        if lang not in langs:
            continue
        for key, value in sorted(table.items()):
            if not isinstance(value, str) or not value.strip() or value == key:
                continue
            if i18nlib.invariant(key):
                continue
            found = runs_in(value, exact, loose)
            if found:
                hits.append({"surface": surface, "lang": lang, "key": key, "runs": found, "value": value})
    return hits, langs


def ident(h):
    return "%s|%s|%s" % (h["surface"], h["lang"], h["key"])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--report", action="store_true")
    ap.add_argument("--accept", action="store_true")
    ap.add_argument("--shrink", action="store_true")
    ap.add_argument("--show", type=int, default=25)
    args = ap.parse_args()

    hits, langs = scan()
    by_id = {ident(h): h for h in hits}

    if args.report:
        for h in hits:
            print("%-8s %-4s %-44s %s" % (h["surface"], h["lang"], h["key"][:44], "; ".join(h["runs"])[:80]))
        print("\n%d string(s) in %d pack(s) carry a run of English words, out of %d non-Latin-script languages"
              % (len(hits), len({(h['surface'], h['lang']) for h in hits}), len(langs)))
        return 0

    if args.accept:
        for h in hits:
            print("ACCEPT %-8s %-4s %-44s %s" % (h["surface"], h["lang"], h["key"][:44], "; ".join(h["runs"])[:70]))
        doc = {"note": "Runs of English words inside a pack that is not written in Latin letters, recorded when the "
                       "check was written. Fix the string, or add it here with --accept; never by editing a count.",
               "recorded": "2026-12-08",
               "accepted": [{k: h[k] for k in ("surface", "lang", "key", "runs")} for h in hits]}
        json.dump(doc, open(BASELINE, "w", encoding="utf-8"), ensure_ascii=False, indent=1, sort_keys=True)
        print("baseline: %d accepted entries -> %s" % (len(hits), os.path.relpath(BASELINE)))
        return 0

    if not os.path.exists(BASELINE):
        print("FAIL: no baseline at %s. Run --accept once, reading every entry it prints." % os.path.relpath(BASELINE))
        return 1

    base = json.load(open(BASELINE, encoding="utf-8"))
    accepted = {ident(h): h for h in base["accepted"]}
    new = [by_id[i] for i in sorted(set(by_id) - set(accepted))]
    gone = sorted(set(accepted) - set(by_id))

    if args.shrink:
        if gone:
            doc = dict(base, accepted=[{k: by_id[i][k] for k in ("surface", "lang", "key", "runs")} for i in sorted(by_id)])
            json.dump(doc, open(BASELINE, "w", encoding="utf-8"), ensure_ascii=False, indent=1, sort_keys=True)
            print("baseline: dropped %d fixed entry(ies), %d remain" % (len(gone), len(by_id)))
        else:
            print("nothing to shrink: every accepted entry still hits")
        return 0

    if gone:
        print("note: %d accepted entry(ies) no longer hit; run --shrink to drop them" % len(gone))

    if new:
        print("FAIL: %d string(s) carry a run of English words that was not already accepted:" % len(new))
        for h in new[:args.show]:
            print("   %-8s %-4s %-40s %s" % (h["surface"], h["lang"], h["key"][:40], "; ".join(h["runs"])[:70]))
        if len(new) > args.show:
            print("   ... and %d more (--report prints every one)" % (len(new) - args.show))
        print("\nTranslate the fragment. If it is a name that must stay Latin, add it to tools/i18n/latin-exemptions.json")
        print("with its reason, or accept the string with --accept, which prints every entry it records.")
        return 1

    print("i18n gate: no English runs inside a non-Latin-script pack that were not already accepted "
          "(%d accepted hit(s) across %d packs)" % (len(hits), len({(h['surface'], h['lang']) for h in hits})))
    return 0


if __name__ == "__main__":
    sys.exit(main())
