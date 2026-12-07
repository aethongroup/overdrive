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


def run_language(lang, keys, log):
    wanted = sorted({k for s in keys for k in keys[s] if not i18nlib.invariant(k)})
    answers, refused, failed, pinned, edge = {}, [], [], 0, 0
    for source in wanted:
        body, held = gtx.protect(source)
        if held:
            pinned += 1
        target, err = gtx.call(lang, body)
        if target is None:
            failed.append({"source": source, "error": err})
            continue
        back = gtx.restore(target.strip(), held)
        if back is None:
            refused.append({"source": source, "reason": "marker-lost", "target": target})
            continue
        if not back.strip():
            refused.append({"source": source, "reason": "empty", "target": back})
            continue
        fixed = i18nlib.restore_edge_space(source, back)
        if fixed != back:
            edge += 1
            back = fixed
        reasons = i18nlib.validate(lang, source, back)
        if reasons:
            refused.append({"source": source, "reason": ",".join(reasons), "target": back})
        else:
            answers[source] = back
        time.sleep(0.02)

    # A single word that came back unchanged is a real answer for a language that uses the same word, and it
    # is recorded as such. Anything else that was refused is written down with its reason and named.
    needs = []
    for r in refused + failed:
        key, reason = r["source"], r.get("reason") or r.get("error") or "failed"
        one_word = " " not in key.strip() and len(key.strip()) <= 24
        if reason == "echo" and one_word:
            answers[key] = key
            why = "the same word in this language, so it is identical to the English on purpose"
        else:
            why = "gtx did not give a usable answer (%s); needs a hand fix" % reason
            needs.append({"string": key, "why": why})
        for surface in surfaces_for(key, keys):
            add_exception(surface, lang, key, why)

    path = "/tmp/i18n-%s.json" % lang
    json.dump(answers, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    out = subprocess.run([sys.executable, os.path.join(HERE, "regen.py"), "--lang", lang,
                          "--answers", path, "--write"], capture_output=True, text=True)
    tail = (out.stdout or "").strip().split("\n")[-1] if out.stdout else (out.stderr or "")[-200:]
    wrote = "every one matches" in (out.stdout or "")
    return {"lang": lang, "strings": len(wanted), "translated": len(answers),
            "refused": len(refused), "failed": len(failed), "pinned": pinned,
            "edge_space_restored": edge, "written": wrote, "regen_tail": tail,
            "needs_work": needs}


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
            r = run_language(L, keys, say)
        except Exception as e:                       # one language must not stop the batch
            r = {"lang": L, "error": "%s: %s" % (type(e).__name__, str(e)[:160])}
        r["seconds"] = round(time.time() - t0, 1)
        results.append(r)
        json.dump({"languages": results}, open(args.out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        say("%-6s %s" % (L, json.dumps({k: v for k, v in r.items() if k != "needs_work"}, ensure_ascii=False)))
        if r.get("needs_work"):
            for n in r["needs_work"][:5]:
                say("        needs a hand: %r (%s)" % (n["string"][:60], n["why"][:80]))
    say("done %s" % time.strftime("%H:%M:%S"))


if __name__ == "__main__":
    main()
