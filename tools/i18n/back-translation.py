#!/usr/bin/env python3
"""Read a stored translation back into English and say where the meaning did not survive.

The gate can only see a string that is missing or identical to the English. It cannot see a string that is
present, in the right script, and says the wrong thing: Samoan "Dashboard" came back as "wooden table" and
Maltese "Light" as French. Those pass every check the pipeline has, because every check asks whether the
string arrived, not what it says.

This asks what it says. Each stored value is translated back to English by the same machine source that
wrote it, and the result is compared with the English it came from. A pair is printed when the English
words are not in the answer. That is a filter, not a verdict: "Topic" for "Theme" is a synonym and fine,
"wooden table" for "Dashboard" is not, and a person reads the output. tools/i18n/known-wrong.md is where
the conclusions are written down.

  python3 tools/i18n/back-translation.py                       # every language, every stored string
  python3 tools/i18n/back-translation.py --langs ku sm mt      # the languages a change touched
  python3 tools/i18n/back-translation.py --surface android --limit 40
"""
import argparse
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gate  # noqa: E402
import i18nlib  # noqa: E402

ENDPOINT = "https://translate.googleapis.com/translate_a/single"
STOP = {"the", "a", "an", "to", "of", "and", "in", "on", "for", "is", "are", "it", "this", "that", "with"}
# The English words that carry the meaning of a label. A back-translation may say "topic" for "theme" and
# still be right; it may not say "wooden table" for "dashboard".
SYNONYMS = {
    "theme": {"theme", "topic", "style", "appearance"},
    "look": {"look", "style", "appearance", "view", "design"},
    "appearance": {"appearance", "look", "design", "view", "style"},
    "dashboard": {"dashboard", "panel", "board", "overview", "summary"},
    "close": {"close", "shut", "dismiss"},
    "about": {"about", "information", "info"},
    "cards": {"card", "cards", "tiles"},
    "list": {"list", "items", "entries"},
    "dark": {"dark", "night"},
    "light": {"light", "bright", "day"},
    "change": {"change", "switch", "modify"},
    "settings": {"settings", "preferences", "configuration", "options"},
    "tools": {"tool", "tools", "utilities"},
    "privacy": {"privacy", "confidentiality"},
    "terms": {"terms", "conditions"},
}


def words(text):
    return set(re.findall(r"[a-z]+", (text or "").lower())) - STOP


def back(language, text, attempts=3):
    query = urllib.parse.urlencode({"client": "gtx", "sl": language, "tl": "en", "dt": "t", "q": text})
    for n in range(attempts):
        try:
            with urllib.request.urlopen(ENDPOINT + "?" + query, timeout=20) as r:
                payload = json.loads(r.read())
            return "".join(piece[0] for piece in payload[0] if piece[0])
        except Exception:
            time.sleep(1 + n)
    return None


def matches(source, answer):
    got = words(answer)
    if not got:
        return False
    for word in words(source):
        if word in got or got & SYNONYMS.get(word, set()):
            return True
    return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--langs", nargs="*", help="only these language codes")
    ap.add_argument("--surface", choices=["web", "desktop", "android"], help="only this surface")
    ap.add_argument("--limit", type=int, help="stop after this many pairs, for a quick look")
    ap.add_argument("--json", help="write the flagged pairs here")
    args = ap.parse_args()

    sources = gate.english_sources()
    if args.surface:
        sources = {args.surface: sources[args.surface]}
    flagged, checked = [], 0
    for surface, data in sources.items():
        for language, table in sorted(data["tables"].items()):
            if args.langs and language not in args.langs:
                continue
            if language == "en":
                continue
            for key in data["keys"]:
                if i18nlib.invariant(key):
                    continue
                value = table.get(key)
                if not value or value == key:
                    continue
                checked += 1
                answer = back(language, value)
                if answer is None:
                    flagged.append({"surface": surface, "lang": language, "key": key,
                                    "value": value, "back": None, "why": "no answer from the endpoint"})
                elif not matches(key, answer):
                    flagged.append({"surface": surface, "lang": language, "key": key,
                                    "value": value, "back": answer})
                if args.limit and len(flagged) >= args.limit:
                    break
            if args.limit and len(flagged) >= args.limit:
                break
        if args.limit and len(flagged) >= args.limit:
            break

    print("%d string(s) checked, %d did not come back meaning the same thing" % (checked, len(flagged)))
    for f in flagged:
        print("  %-7s %-5s %-22s %-30s -> %s" % (f["surface"], f["lang"], f["key"][:22], f["value"][:30], f["back"]))
    if flagged:
        print("\nA synonym is not a defect. Read the list, fix what is wrong, and write the conclusion down in "
              "tools/i18n/known-wrong.md so the next person does not have to work it out again.")
    if args.json:
        json.dump(flagged, open(args.json, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    return 1 if flagged else 0


if __name__ == "__main__":
    sys.exit(main())
