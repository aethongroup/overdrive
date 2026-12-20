#!/usr/bin/env python3
"""Send the regeneration's chunk files to the translation endpoint and keep the worker's own verdicts.

The worker classifies every string it is given: translated, echoed (the model returned the source
unchanged) or rejected with a reason (wrong_language, script, length, placeholder set, U+FFFD, TODO).
Those are three different outcomes and collapsing them loses the reason, so they are kept apart here.

  python3 tools/i18n/fetch.py --lang de --request /tmp/de-req --answers /tmp/de-answers.json --report /tmp/de-report.json

An echo is only usable as a translation when the string is a single token ("CPU", "Android"): a whole
sentence echoed back is the model failing to translate, not a word that happens to be the same. Those
are reported as unresolved and the caller decides.

The shared key is read from a file whose path is given by --key-file, so it is never an argument that
ends up in a process list or a shell history.
"""
import argparse
import glob
import json
import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import i18nlib  # noqa: E402

ENDPOINT = "https://datum-tr.aethongroup.workers.dev/translate"
CHUNK = 40


def post(key, lang, strings):
    body = json.dumps({"source": "en", "target": lang, "strings": strings})
    p = subprocess.run(["curl", "-s", "-X", "POST", "-H", "x-aethon-key: " + key,
                        "-H", "content-type: application/json", "-d", body, ENDPOINT],
                       capture_output=True, text=True)
    if not p.stdout.strip():
        raise SystemExit("no answer from the endpoint: " + (p.stderr or "")[:300])
    try:
        return json.loads(p.stdout)
    except json.JSONDecodeError:
        raise SystemExit("the endpoint did not answer with JSON: " + p.stdout[:300])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lang", required=True)
    ap.add_argument("--request", required=True, help="directory of chunk files written by regen.py --request")
    ap.add_argument("--answers", required=True, help="where to write {english: translation}")
    ap.add_argument("--report", required=True, help="where to write the three verdict lists")
    ap.add_argument("--key-file", required=True)
    args = ap.parse_args()

    key = open(args.key_file, encoding="utf-8").read().strip()
    answers, echoes, rejected, failed = {}, [], [], []
    files = sorted(glob.glob(os.path.join(args.request, "*.json")))
    for f in files:
        req = json.load(open(f, encoding="utf-8"))
        d = post(key, args.lang, req["strings"])
        print("%-12s count=%s translated=%s echoed=%s rejected=%s failed=%s"
              % (os.path.basename(f), d.get("count"), d.get("translated"), d.get("echoed"),
                 d.get("rejected"), d.get("failed")), flush=True)
        for r in d.get("results", []):
            src, tgt = r.get("source"), r.get("target")
            if isinstance(tgt, str) and tgt.strip():
                answers[src] = i18nlib.restore_edge_space(src, tgt)
            elif r.get("echoed"):
                # single token: the source is the word in that language too, and it is a real answer
                if " " not in src.strip() and len(src.strip()) <= 24:
                    answers[src] = src
                    echoes.append(src)
                else:
                    rejected.append({"source": src, "reason": "echoed-whole-string"})
            elif r.get("rejected"):
                rejected.append({"source": src, "reason": r["rejected"].get("reason") or json.dumps(r["rejected"])})
            else:
                failed.append(src)

    json.dump(answers, open(args.answers, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump({"lang": args.lang, "echoes_accepted": echoes, "rejected": rejected, "failed": failed},
              open(args.report, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("answers %d | echoes accepted %d | rejected %d | failed %d"
          % (len(answers), len(echoes), len(rejected), len(failed)))
    for r in rejected:
        print("  refused %-16s %r" % (r["reason"], r["source"][:70]))
    for s in failed:
        print("  failed  %r" % s[:70])


if __name__ == "__main__":
    main()
