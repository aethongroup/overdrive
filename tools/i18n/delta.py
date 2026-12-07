#!/usr/bin/env python3
"""Add strings that are new in the app to every language that already ships, without touching the rest.

A language is written whole or not at all, but a string added to the app afterwards must not wait for a full
regeneration of 97 languages: it is added to the tables that already exist, and every added value goes through
the same validate as a whole language does. A language that has no settled answer for a new string is named and
left alone, so the gate still sees the gap instead of a silent English fallback.

  python3 tools/i18n/delta.py --report /tmp/delta.json
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import i18nlib     # noqa: E402
import regen       # noqa: E402

TM = os.path.join(HERE, "tm.json")


def existing():
    """The three surfaces as they stand. The Android tables are keyed by the Kotlin object name (DE, ZH_CN),
    not by the language code the rest of the pipeline uses, so the map between the two is kept here."""
    en, web = i18nlib.load_web()
    _, desk, _ = i18nlib.load_desktop()
    _, andr, _ = i18nlib.load_android()
    names = i18nlib.android_name_by_tag(open(i18nlib.ANDROID, encoding="utf-8").read())
    android = {code: andr.get(name) or {} for code, name in names.items()}
    return {"web": web, "desktop": desk, "android": android}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--report", default="/tmp/delta.json")
    ap.add_argument("--langs", nargs="*")
    args = ap.parse_args()
    keys, allowed = regen.surface_keys()
    tm = json.load(open(TM, encoding="utf-8"))
    have = existing()
    out = []
    for lang in sorted(args.langs or [L for L in have["web"] if L not in ("en", "index")]):
        if lang == "ar":
            continue                                  # hand-written: never regenerated, never patched
        row = {"lang": lang, "written": {}, "missing": {}}
        for surface in ("web", "desktop", "android"):
            table = have[surface].get(lang) or {}
            # A gap already written down in exceptions.json is deliberate and dated; it is not a missing
            # translation and it must not stop the new strings beside it from being written.
            gap = [k for k in keys[surface]
                   if k not in table and not i18nlib.excepted(surface, lang, k)]
            if not gap:
                continue
            answers = {}
            for k in gap:
                # The language may already carry this string on another surface: the site's table and the
                # desktop's are the same language and the same English, so a value from either is a translation
                # that already ships, not a guess. The desktop goes second because it carries the longer
                # sentences the phone borrows word for word (the benchmark note, for one).
                value = (tm.get(lang, {}).get(k)
                         or (have["web"].get(lang) or {}).get(k)
                         or (have["desktop"].get(lang) or {}).get(k))
                if isinstance(value, str) and value and not i18nlib.validate(lang, k, value):
                    answers[k] = value
            if len(answers) != len(gap):
                row["missing"][surface] = [k for k in gap if k not in answers][:4]
                continue
            if surface == "web":
                regen.write_web(lang, answers)
            elif surface == "desktop":
                regen.write_desktop(lang, answers, set(keys["desktop"]))
            else:
                tag = lang
                regen.write_android(tag, answers, set(keys["android"]))
            row["written"][surface] = len(answers)
        out.append(row)
        print(lang, row["written"], "missing" if row["missing"] else "", flush=True)
    json.dump({"languages": out}, open(args.report, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
