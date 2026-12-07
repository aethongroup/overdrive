#!/usr/bin/env python3
"""Translate the strings gtx could not settle through datum-tr, the Workers AI route, and write them whole.

gtx and the worker fail on different strings, so a string both refuse is the one worth a person's time. This
script only fills gaps: it never touches a string the language already has, and a language is written only
when every one of its strings is present, so nothing half-written ships.

  python3 tools/i18n/worker.py --key-file /home/sandbox/.vault/.../password --out /tmp/worker-run.json
"""
import argparse
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import i18nlib     # noqa: E402
import regen       # noqa: E402

URL = "https://datum-tr.aethongroup.workers.dev/translate"
TM = os.path.join(HERE, "tm.json")


def ask(key, lang, strings):
    body = json.dumps({"source": "en", "target": lang, "strings": strings}).encode()
    # A plain urllib User-Agent is refused by Cloudflare's browser check with error 1010, before the worker
    # ever sees the key.
    req = urllib.request.Request(URL, data=body, headers={"content-type": "application/json",
                                                         "x-aethon-key": key,
                                                         "user-agent": "aethon-i18n/1.0"})
    with urllib.request.urlopen(req, timeout=90) as r:
        return json.load(r)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--key-file", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--langs", nargs="*")
    args = ap.parse_args()
    key = open(args.key_file, encoding="utf-8").read().strip()

    keys, _ = regen.surface_keys()
    wanted = sorted({k for s in keys for k in keys[s] if not i18nlib.invariant(k)})
    tm = json.load(open(TM, encoding="utf-8"))
    langs = args.langs or sorted(L for L in tm if L not in ("ar", "de"))
    results = []
    for lang in langs:
        have = tm.setdefault(lang, {})
        todo = [k for k in wanted if k not in have]
        if not todo:
            continue
        row = {"lang": lang, "asked": len(todo)}
        try:
            data = ask(key, lang, todo)
        except urllib.error.HTTPError as e:
            row["error"] = "http_%d" % e.code
            results.append(row)
            print(lang, row, flush=True)
            continue
        except Exception as e:
            row["error"] = type(e).__name__ + ": " + str(e)[:100]
            results.append(row)
            print(lang, row, flush=True)
            continue
        refused = []
        for item in data.get("results", []):
            source, out = item.get("in"), item.get("out")
            if not out:
                refused.append({"source": source, "why": item.get("rejected") or "empty",
                                "message": (item.get("message") or "")[:120]})
                continue
            fixed = i18nlib.restore_edge_space(source, out.strip())
            reasons = i18nlib.validate(lang, source, fixed)
            if reasons:
                refused.append({"source": source, "why": ",".join(reasons), "target": fixed})
            else:
                have[source] = fixed
        json.dump(tm, open(TM, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        row["answered"] = len(todo) - len(refused)
        row["refused"] = refused[:6]
        still = [k for k in wanted if k not in have]
        if still:
            row["pending"] = len(still)
        else:
            path = "/tmp/i18n-%s.json" % lang
            json.dump({k: have[k] for k in wanted}, open(path, "w", encoding="utf-8"),
                      ensure_ascii=False, indent=1)
            out = subprocess.run([sys.executable, os.path.join(HERE, "regen.py"), "--lang", lang,
                                  "--answers", path, "--write"], capture_output=True, text=True)
            row["written"] = "every one matches" in (out.stdout or "")
            row["regen_tail"] = (out.stdout or "").strip().split("\n")[-1][:120]
        results.append(row)
        print(lang, json.dumps({k: v for k, v in row.items() if k != "refused"}, ensure_ascii=False),
              flush=True)
        for r in row.get("refused") or []:
            print("    refused %r %s" % (r["source"][:60], r["why"][:50]), flush=True)
    json.dump({"languages": results}, open(args.out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
