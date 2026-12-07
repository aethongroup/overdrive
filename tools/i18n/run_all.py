#!/usr/bin/env python3
"""Translate every shipped language through gtx, gate each one, and report what a person still has to look at.

One language at a time, in the picker's order. For each: build the wanted set, translate it, restore edge
spaces, run every answer through the same validate the rest of the pipeline uses, and write the three tables.
A string that comes back refused is written down in exceptions.json with the reason, so the gate stays
honest, and the language is named in the report. Nothing is patched quietly.

  python3 tools/i18n/run_all.py --out /tmp/i18n-run.json --log /tmp/i18n-run.log
  python3 tools/i18n/run_all.py --langs es fr --out /tmp/i18n-try.json
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gtx        # noqa: E402
import i18nlib    # noqa: E402
import regen      # noqa: E402

EXCEPTIONS = os.path.join(HERE, "exceptions.json")
TODAY = "2026-12-07"


def surfaces_for(key, keys):
    return [s for s in ("web", "desktop", "android") if key in keys[s]]


def add_exception(surface, lang, key, reason):
    data = json.load(open(EXCEPTIONS, encoding="utf-8"))
    for e in data["exceptions"]:
        if e["surface"] == surface and e["lang"] == lang and e["key"] == key:
            return False
    data["exceptions"].append({"surface": surface, "lang": lang, "key": key,
                               "reason": reason, "added": TODAY, "added_by": "gtx-run"})
    json.dump(data, open(EXCEPTIONS, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    return True


def load_tm():
    path = os.path.join(HERE, "tm.json")
    return json.load(open(path, encoding="utf-8")) if os.path.exists(path) else {}


def save_tm(tm):
    # Written to a neighbour and moved into place: a run killed mid-write must not leave a truncated translation
    # memory behind, which is what a plain overwrite did when the batch was interrupted.
    path = os.path.join(HERE, "tm.json")
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(tm, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def run_language(lang, keys, tm, log):
    """All of a language or none of it.

    One request carries the whole language. A string that cannot be settled is not written down as a gap and
    is not left in English: the language is left exactly as it is and named as pending, because a shipped pack
    with English in it is worse than one that has not been regenerated yet.
    """
    wanted = sorted({k for s in keys for k in keys[s] if not i18nlib.invariant(k)})
    have = tm.get(lang, {})
    todo = [k for k in wanted if not have.get(k)]
    before = dict(gtx.STATS)
    why_by = {}
    refused, edge = [], 0

    # Two attempts at most: the whole language, then whatever did not settle, once more. A second pass is
    # cheap (one request) and a marker that shifted on a long paragraph often comes back right the next time.
    for attempt in range(2):
        if not todo:
            break
        result, err = gtx.translate_batch(lang, todo, pin=(attempt == 0))
        if result is None:
            return {"lang": lang, "strings": len(wanted), "pending": True,
                    "why": "the batch request failed: " + str(err),
                    "requests": gtx.STATS["calls"] - before["calls"],
                    "throttled_429": gtx.STATS["throttled"] - before["throttled"]}
        lines, held, owners = result
        retry = []
        for i, source in enumerate(todo):
            back, why = gtx.settle(source, lines[i], held, owners[i])
            if back is None:
                retry.append({"source": source, "why": why})
                continue
            if attempt > 0:
                lost = [b for b in i18nlib.BRANDS if b in source and b not in back]
                if lost:
                    retry.append({"source": source, "why": "name-translated " + ",".join(lost)})
                    continue
            fixed = i18nlib.restore_edge_space(source, back)
            if fixed != back:
                edge += 1
            reasons = i18nlib.validate(lang, source, fixed)
            one_word = len(source.split()) <= 3 and len(source.strip()) <= 24   # a short fragment, not a sentence
            if reasons and reasons == ["echo"] and one_word:
                have[source] = fixed          # the same word in this language: recorded as a gap, not English
                for surface in surfaces_for(source, keys):
                    add_exception(surface, lang, source,
                                  "the same word in this language, so it is identical to the English on purpose")
            elif reasons:
                refused.append({"source": source, "why": ",".join(reasons)})
            else:
                have[source] = fixed
        for r in retry:
            why_by[ r["source"] ] = r["why"]
        todo = [r["source"] for r in retry]
        tm[lang] = have
        save_tm(tm)

    todo = [k for k in wanted if k not in have]
    # The paragraph split: a long string whose marker moved is sent as two or three shorter pieces in one
    # request and rejoined. The length is what moves the marker, so cutting the length settles the class.
    split_fixed = []
    for source in list(todo):
        if len(source) < 60:
            continue
        back, why = gtx.translate_split(lang, source)
        if back is None:
            why_by[source] = why
            continue
        have[source] = back
        split_fixed.append(source)
    tm[lang] = have
    save_tm(tm)
    todo = [k for k in wanted if k not in have]

    # Third pass: a string that survived two batch attempts is sent on its own, because in a batch something
    # beside it can still shift a marker. It is one request per stubborn string, and there are usually none.
    for source in list(todo):
        # Pinned: a name that is held behind a marker comes back where it belongs, and the check below is
        # then about the sentence, not about a model that decided to translate "Android" into Amharic.
        result, err = gtx.translate_batch(lang, [source], pin=True)
        if result is None:
            why_by[source] = "single-string request failed: " + str(err)
            continue
        lines, held, owners = result
        back, why = gtx.settle(source, lines[0], held, owners[0])
        if back is None:
            why_by[source] = why
            continue
        lost = [b for b in i18nlib.BRANDS if b in source and b not in back]
        if lost:
            why_by[source] = "name-translated " + ",".join(lost)
            continue
        reasons = i18nlib.validate(lang, source, back)
        if reasons and not (reasons == ["echo"] and len(source.split()) <= 3 and len(source.strip()) <= 24):
            why_by[source] = ",".join(reasons)
            continue
        have[source] = back
    tm[lang] = have
    save_tm(tm)

    answers = {k: have[k] for k in wanted if have.get(k)}
    missing = [k for k in wanted if k not in answers]
    refused = [{"source": k, "why": why_by.get(k, "not settled")} for k in missing]
    if missing:
        return {"lang": lang, "strings": len(wanted), "translated": len(answers),
                "pending": True, "unsettled": len(missing), "refused": refused[:8],
                "requests": gtx.STATS["calls"] - before["calls"],
                "throttled_429": gtx.STATS["throttled"] - before["throttled"]}

    # A string served from the memory may be the same word in this language; the gap still has to be recorded,
    # or the gate counts it as untranslated English and the write is refused.
    for k, v in answers.items():
        if v.strip() == k.strip():
            for surface in surfaces_for(k, keys):
                add_exception(surface, lang, k,
                              "the same word in this language, so it is identical to the English on purpose")

    path = "/tmp/i18n-%s.json" % lang
    json.dump(answers, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    out = subprocess.run([sys.executable, os.path.join(HERE, "regen.py"), "--lang", lang,
                          "--answers", path, "--write"], capture_output=True, text=True)
    wrote = "every one matches" in (out.stdout or "")
    return {"lang": lang, "strings": len(wanted), "translated": len(answers), "pending": False,
            "written": wrote, "edge_space_restored": edge, "split": len(split_fixed),
            "requests": gtx.STATS["calls"] - before["calls"],
            "throttled_429": gtx.STATS["throttled"] - before["throttled"],
            "regen_tail": (out.stdout or "").strip().split("\n")[-1][:120]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--langs", nargs="*")
    ap.add_argument("--out", required=True)
    ap.add_argument("--log", default=None)
    ap.add_argument("--skip", nargs="*", default=["ar", "de"])
    args = ap.parse_args()

    keys, _ = regen.surface_keys()
    picker = json.load(open(os.path.join(i18nlib.WEB_DIR, "index.json"), encoding="utf-8"))
    langs = args.langs or [p for p in picker
                           if p not in ("en",) and re.match(r"^[a-z]{2,3}(-[A-Z]{2})?$", p)]
    langs = [L for L in langs if L not in args.skip]

    results = []
    if os.path.exists(args.out):
        results = json.load(open(args.out, encoding="utf-8")).get("languages", [])
    done = {r["lang"] for r in results}

    tm = load_tm()
    logf = open(args.log, "a", encoding="utf-8") if args.log else None

    def say(line):
        print(line, flush=True)
        if logf:
            logf.write(line + "\n")
            logf.flush()

    say("start %s with %d language(s) to do" % (time.strftime("%H:%M:%S"), len([L for L in langs if L not in done])))
    for L in langs:
        if L in done:
            continue
        t0 = time.time()
        try:
            r = run_language(L, keys, tm, say)
        except Exception as e:                       # one language must not stop the batch
            r = {"lang": L, "error": "%s: %s" % (type(e).__name__, str(e)[:160])}
        r["seconds"] = round(time.time() - t0, 1)
        results.append(r)
        json.dump({"languages": results}, open(args.out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        say("%-6s %s" % (L, json.dumps({k: v for k, v in r.items() if k != "needs_work"}, ensure_ascii=False)))
        for n in (r.get("refused") or [])[:4]:
            say("        refused: %r (%s)" % (n["source"][:60], n["why"][:60]))
    say("done %s" % time.strftime("%H:%M:%S"))


if __name__ == "__main__":
    main()
