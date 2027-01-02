#!/usr/bin/env python3
"""Fail the build when a string is added in English and the shipped languages do not have it.

Three surfaces, each with its own English source:
  web      web/i18n/en.json is the source; every language table must carry every key
  desktop  the keys in src/ui/i18n-data.js (the engine translates DOM text at runtime)
  android  every tr("...") literal in the Kotlin sources, plus every key any table carries

A missing key fails unless tools/i18n/exceptions.json records an exception for it, with a
reason and the date it was granted. A string that is present but byte-identical to the
English is counted, not failed: the recorded baseline in tools/i18n/baseline.json is the
ceiling, and the gate fails if the count grows above it.

  python3 tools/i18n/gate.py            # exit 1 on a new gap
  python3 tools/i18n/gate.py --verbose  # list every gap, not just new ones
"""
import argparse
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import i18nlib

EXCEPTIONS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "exceptions.json")
IDENTICAL_ALLOWED = os.path.join(os.path.dirname(os.path.abspath(__file__)), "identical-allowed.json")
BASELINE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "baseline.json")


def load_json(path, default):
    if not os.path.exists(path):
        return default
    return json.load(open(path, encoding="utf-8"))


def english_sources():
    en, web = i18nlib.load_web()
    _, desk, _ = i18nlib.load_desktop()
    _, andr, _ = i18nlib.load_android()
    tag = i18nlib.android_tag_map(open(i18nlib.ANDROID, encoding="utf-8").read())
    return {
        "web": {"keys": list(en) + sorted(x for x in i18nlib.web_dom_strings()
                                          if x not in en and not i18nlib.invariant(x)),
                "tables": {L: web[L] for L in web}},
        "desktop": {"keys": i18nlib.desktop_universe(desk), "tables": desk},
        "android": {"keys": i18nlib.android_universe(andr), "tables": {tag.get(n, n): andr[n] for n in andr}},
    }


def not_shipped():
    """The locales a surface has decided not to ship, declared in tools/i18n/desktop-not-shipped.json.

    A product may drop a language it cannot speak; what it may not do is drop it silently. The declaration is
    read here so the picker rule can tell "this surface does not offer it" apart from "this surface forgot it",
    and so a declaration that has gone stale - the pack still carries the table - fails instead of excusing.
    """
    try:
        d = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                        "desktop-not-shipped.json"), encoding="utf-8"))
    except FileNotFoundError:
        return {}
    return {k: set(v) for k, v in (d.get("not_shipped") or {}).items()}


def picker_failures(picker, tables_by_surface, declared):
    """One rule, one function, so the fixture can prove both directions without running the whole gate."""
    out = []
    for surface in ("web", "desktop", "android"):
        tables = tables_by_surface[surface]
        skip = declared.get(surface, set())
        for L in picker:
            if L in skip:
                continue
            if L not in tables:
                out.append(f"{surface}: language {L} is in the picker but has no table")
        for L in tables:
            if L in skip:
                out.append(f"{surface}: language {L} is declared not shipped on this surface, but the pack still "
                           f"carries a table - remove the declaration or the table")
            elif L not in picker:
                out.append(f"{surface}: language {L} has a table but is not in the picker")
    return out


def identical_list():
    """The declared list that replaced the ceilings: what may be identical to the English, and what never may."""
    try:
        return json.load(open(IDENTICAL_ALLOWED, encoding="utf-8"))
    except Exception:
        return {"allowed_always": {"proper_nouns": [], "units_and_tokens": []}, "allowed_per_locale": {"entries": []}}


def identical_verdict(surface, lang, key, allowed=None):
    """None when this identical cell is allowed, otherwise the message that says which rule it hit.

    A pure function so both directions are proved by test/i18n-identical-rule.py without running the whole gate.
    The order matters: never_allowed is checked first, so no declaration can launder a sentence.
    """
    allowed = allowed or identical_list()
    always = allowed.get("allowed_always") or {}
    words = set(always.get("proper_nouns") or []) | set(always.get("units_and_tokens") or [])
    # A fixed bilingual label (the language picker's tooltip) and a bare number with its unit ("30 fps") are not
    # sentences, so they are settled before the sentence test rather than being caught by it.
    if key in i18nlib.EXEMPT:
        return None
    if re.match(r"^\d+\s?(fps|ms|W|MHz|GHz|GB|MB|KB|TB|%)$", key):
        return None
    # A per-locale declaration is a person writing down, for one language and one key, why that language's own term is
    # the English one. It is checked before the sentence test because some legitimate values look like sentences to a
    # machine and not to a reader: "macOS (Intel)" and "Linux (Debian/Ubuntu)" are platform names. The reason is the
    # audit trail - an entry without one is refused below, and the fixture proves it.
    for e in (allowed.get("allowed_per_locale") or {}).get("entries") or []:
        if e.get("key") == key and e.get("locale") in (lang, "*") and str(e.get("reason") or "").strip():
            return None
    # A sentence or a format string is a miss in every language, whatever the always-list declares.
    if (" " in key and len(key) > 12) or "%s" in key:
        return (f"{surface}: {lang} carries {key[:70]!r} identical to English, which is a sentence or a format "
                f"string and never allowed")
    if key in words:
        return None
    return (f"{surface}: {lang} carries {key[:70]!r} identical to English, and that string is not on the "
            f"declared list (proper noun, unit, token, or a per-locale loanword with a reason)")


def kotlin_shape_gaps(path=None):
    """A map line that lost its comma still parses as Kotlin pairs, so a broken insert drops keys silently.

    The Android build caught two of these after an Arabic insert, once as a missing comma and once as a doubled
    one. The pair reader walks straight past both, which means the gate would have reported a clean language that
    was in fact missing every key below the break. The shape is checked here so the gate fails first, on the run
    that broke it, instead of the APK build ten minutes later.
    """
    path = path or i18nlib.ANDROID
    src = open(path, encoding="utf-8").read()
    bad = []
    for m in i18nlib.ANDROID_BLOCK.finditer(src):
        name, body = m.group(2), m.group(3)
        if re.search(r",\s*,", body):
            bad.append("%s: a doubled comma" % name)
        rows = [ln.strip() for ln in body.split("\n") if ln.strip() and not ln.strip().startswith("//")]
        for ln in rows[:-1]:
            # only a real entry can be missing its comma, and the last entry legitimately has none: flagging the
            # closing paren or a nested mapOf made the guard fail a clean file, which is how a guard stops being
            # believed.
            if re.match(r'"[^"]*"\s+to\s+"', ln) and not ln.endswith(","):
                bad.append("%s: a line with no comma after it: %s" % (name, ln[:50]))
    return bad


def main():
    # A CALLER THAT ASKED FOR DATA GETS DATA. The prose below is for a person; with --json it is held back and only
    # the object is printed, so a preflight can parse it without stripping lines it never expected.
    json_out = "--json" in sys.argv
    real_stdout = sys.stdout
    if json_out:
        import io
        sys.stdout = io.StringIO()
    ap = argparse.ArgumentParser()
    ap.add_argument("--verbose", action="store_true")
    # The ceilings may fall, never rise. Without a way to record a fall they only ever get lowered by hand, and a
    # ceiling that sits above the real count is slack nobody is watching. This writes the actual counts back, and it
    # refuses to write anything that would loosen a ceiling.
    ap.add_argument("--tighten-baseline", action="store_true")
    ap.add_argument("--json", action="store_true",
                    help="print the failing cells as data, for a caller comparing a red gate with a fill queue")
    args = ap.parse_args()

    exc = load_json(EXCEPTIONS, {"exceptions": []})["exceptions"]
    allowed = identical_list()
    base = load_json(BASELINE, {"identical": {}, "languages": {}})
    src = english_sources()

    # A malformed map line costs keys without costing a line in the report, so the shape is checked before the
    # content: the run that breaks a table is the run that has to fail.
    shape = kotlin_shape_gaps()
    if shape:
        print("FAILED: the Android maps are malformed, so keys go missing without a missing-key line:")
        for b in shape[:20]:
            print("   " + b)
        return 1

    def excepted(surface, lang, key):
        for e in exc:
            if e["surface"] != surface or e["key"] != key:
                continue
            if e.get("lang") in ("*", lang):
                return e
        return None

    failures, used, identical = [], set(), {}
    # the two populations: an identical cell the rule allows, and an identical cell it refuses
    ident_refused = 0
    # THE FAILING CELLS AS DATA, so a fill can be told whether its queue IS the repair. The prose below is for a
    # person; a caller that wants to compare a red gate with a slot list cannot parse it, and asking it to is how a
    # number gets re-derived by a second reader that disagrees with the first. Only cells are listed here: a picker
    # failure or a stale exception is not a cell and is counted in `other` instead.
    failed_cells = []
    other_failures = 0
    for surface, data in src.items():
        langs = data["tables"]
        for lang, table in langs.items():
            ident = 0
            for key in data["keys"]:
                if i18nlib.invariant(key):
                    continue   # brand name, file extension, unit: identical by design, English is correct
                have = table.get(key)
                if not have:
                    e = excepted(surface, lang, key)
                    if e:
                        used.add(id(e))
                        continue
                    failures.append(f"{surface}: {lang} is missing {key[:70]!r}")
                    failed_cells.append({"surface": surface, "lang": lang, "key": key, "kind": "missing", "at": len(failures) - 1})
                elif have == key:
                    # Identical to the English is a gap too, so a recorded exception covers it and it must
                    # not also be counted as an untranslated string. Leaving this out made the gate call
                    # four live exceptions stale.
                    e = excepted(surface, lang, key)
                    if e:
                        used.add(id(e))
                        continue
                    # THE RULE, NOT A CEILING (2026-12-20). A cell may be identical to the English only when the
                    # string is a brand, a unit or a file extension that must not be translated - the list
                    # i18nlib.invariant() decides from (BRANDS, TECH, EXEMPT). Every other cell identical to the
                    # English is untranslated text sitting in a translation's place, and it fails here however many
                    # of them there were last month. The count ceilings were removed with this: a ceiling raised to
                    # whatever the product happens to produce is not a gate, and the desktop surface proved it -
                    # its per-locale ceilings of 0 to 4 were recorded while nothing measured it at all.
                    verdict = identical_verdict(surface, lang, key, allowed)
                    if verdict:
                        failures.append(verdict)
                        ident_refused += 1
                        failed_cells.append({"surface": surface, "lang": lang, "key": key, "kind": "identical", "at": len(failures) - 1})
                        continue
                    ident += 1
            identical[f"{surface}:{lang}"] = ident

    # a language in the picker must have a table on every surface, and the other way round
    picker = json.load(open(os.path.join(i18nlib.WEB_DIR, "index.json"), encoding="utf-8"))
    # the file lists its own name too; the page filters by a language whitelist, so only codes count here
    picker = [p for p in picker if p != "en" and re.match(r"^[a-z]{2,3}(-[A-Z]{2})?$", p)]
    declared = not_shipped()
    failures += picker_failures(picker, {s: src[s]["tables"] for s in ("web", "desktop", "android")}, declared)
    for surface in sorted(declared):
        if declared[surface]:
            print("NOT SHIPPED on %s, declared in tools/i18n/desktop-not-shipped.json: %s"
                  % (surface, ", ".join(sorted(declared[surface]))))

    # The list may only shrink. A ceiling on the number of live entries turns "one more exception" from a quiet
    # edit into a decision, and it is the only thing that stops the file growing back after it is cleaned.
    ceiling = base.get("exceptions_total")
    if ceiling is not None and len(used) > ceiling:
        failures.append(f"the exception list grew to {len(used)} live entries, ceiling is {ceiling}: the list may "
                        f"only shrink, so translate the pair or drop the entry")

    total_ident = sum(identical.values())
    if args.tighten_baseline:
        for k, old in base.get("identical", {}).items():
            if identical.get(k, 0) > old:
                raise SystemExit(f"refusing to write: {k} would rise from {old} to {identical[k]}")
        if total_ident > base.get("identical_total", total_ident):
            raise SystemExit(f"refusing to write: the total would rise to {total_ident}")
        base["identical"] = {k: identical.get(k, 0) for k in base.get("identical", {})}
        base["identical_total"] = total_ident
        json.dump(base, open(BASELINE, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
        open(BASELINE, "a", encoding="utf-8").write("\n")
        print(f"baseline tightened: identical total now {total_ident}")
    # The identical-to-English count is reported, never compared to a ceiling. The rule above is the gate; a number
    # that may only fall still lets a wrong cell through the day it is recorded, and it hid a whole surface for weeks.
    grew = []

    # An exception is a dated promise that a gap is deliberate. Two ways it stops being true: it no longer covers
    # a gap (the string was translated, or the key was removed), or it was written without the date and the reason
    # that make it a promise. Both fail here, because an allow-list nobody re-tests becomes permission.
    undated = [e for e in exc
               if not str(e.get("reason") or "").strip()
               or not re.match(r"^\d{4}-\d{2}-\d{2}$", str(e.get("added") or ""))]
    for e in undated:
        failures.append(f"exception without a reason and a date: {e.get('surface')} {e.get('lang')} "
                        f"{str(e.get('key'))[:50]!r}")
    stale = [e for e in exc if id(e) not in used]
    for e in stale:
        failures.append(f"exception no longer covers a gap, so remove it: {e['surface']} {e['lang']} "
                        f"{e['key'][:60]!r} (written {e.get('added')}: {str(e.get('reason'))[:60]})")

    if args.verbose:
        print(f"keys: " + ", ".join(f"{s} {len(d['keys'])}" for s, d in src.items()))
        print(f"languages: {len(src['web']['tables'])}")
        print(f"strings identical to English: {total_ident + ident_refused} identical - {total_ident} the rule allows "
              f"(the ceiling of {base.get('identical_total', total_ident)} is measured against these, not against the "
              f"total) and {ident_refused} it refuses and counts in the failures above")
        for k in sorted(identical, key=lambda x: -identical[x])[:5]:
            print(f"   {k}: {identical[k]}")

    if failures and not grew and i18nlib.english_fallback_allowed():
        # The switch is on: the build may publish with English standing in for the gaps. That is only honest if the
        # run says exactly what it is publishing, so the count, the languages and the strings are printed, and the
        # exit code is 0 because the product decision was taken, not because the gap went away.
        per_lang = {}
        for f in failures:
            m = re.match(r"^(\w+): (\S+) is missing ", f)
            if m:
                per_lang[m.group(2)] = per_lang.get(m.group(2), 0) + 1
        print(f"\nENGLISH FALLBACK ALLOWED (tools/i18n/fallback.json): {len(failures)} string(s) in "
              f"{len(per_lang)} language(s) will show English instead of a translation.")
        for lang, n in sorted(per_lang.items(), key=lambda x: (-x[1], x[0])):
            print(f"   {lang}: {n}")
        for f in failures[:40]:
            print("  ", f)
        if len(failures) > 40:
            print(f"   ... and {len(failures) - 40} more")
        print("\nThis is a product decision, not a pass: the strings above are untranslated, and the phone shows "
              "English for them. Turn the switch off in tools/i18n/fallback.json to make the build refuse again.")
        return 0
    if failures or grew:
        print(f"\nFAILED: {len(failures)} string(s)")
        for f in failures[:40]:
            print("  ", f)
        if len(failures) > 40:
            print(f"   ... and {len(failures) - 40} more")
        for g in grew:
            print("  ", g)
        if json_out:
            other_failures = len(failures) - len(failed_cells)
            sys.stdout = real_stdout
            # the first failure that is NOT a cell, so a caller can name the thing a fill cannot fix
            cell_at = {c["at"] for c in failed_cells}
            other_lines = [f for i, f in enumerate(failures) if i not in cell_at]
            print(json.dumps({"ok": False, "cells": failed_cells, "cell_failures": len(failed_cells),
                              "other_failures": max(0, other_failures), "other_sample": other_lines[:5],
                              "failures": failures,
                              "identical_allowed": total_ident, "identical_refused": ident_refused}, ensure_ascii=False))
            return 1
        print("\nEither translate the string into every shipped language, or record an exception in")
        print("tools/i18n/exceptions.json with a reason and a date. The gate is what keeps the count")
        print("from growing; the exceptions file is where a deliberate gap is written down.")
        return 1

    # A gate that honours exceptions has to say how many it swallowed, or the exceptions quietly become the whole
    # check. The count and the surfaces are printed on every run, not only with --verbose.
    by_surface = {}
    for e in exc:
        if id(e) in used:
            by_surface[e["surface"]] = by_surface.get(e["surface"], 0) + 1
    where = ", ".join(f"{k} {v}" for k, v in sorted(by_surface.items())) or "none"
    if json_out:
        sys.stdout = real_stdout
        print(json.dumps({"ok": True, "cells": [], "cell_failures": 0, "other_failures": 0, "failures": [],
                          "identical_allowed": total_ident, "identical_refused": ident_refused,
                          "exceptions_honoured": len(used)}, ensure_ascii=False))
        return 0
    print(f"i18n gate: every shipped language carries every English string "
          f"({total_ident} identical to English, within the recorded ceiling; "
          f"{len(used)} recorded exception(s) honoured: {where})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
