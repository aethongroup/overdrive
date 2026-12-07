#!/usr/bin/env python3
"""Translate a language's strings through gtx, the unmetered route, with the guards that make it usable.

gtx is the older Google endpoint: one string per GET, no key, not metered against the Cloudflare account.
It answers from a build machine and answers 429 from a Worker's egress, so it belongs here and not in the
worker's request path.

Two things have to be handled before a string is sent, because a machine source translates them:
  - the product and brand names, which stay Latin in every language;
  - anything in braces or angle brackets, which is a placeholder or a code token.
Both are swapped for a numeric brace marker, which gtx passes through untouched, and restored afterwards.
A marker that does not come back means the answer is unusable, so it is reported rather than guessed at.

Every answer then goes through i18nlib.validate, so the refusals that matter are the same ones the rest of
the pipeline uses: empty, echo, edge space lost, number dropped, wrong script, markers.

  python3 tools/i18n/gtx.py --lang de --answers /tmp/de-gtx.json --report /tmp/de-gtx-report.json
  python3 tools/i18n/gtx.py --lang de --answers /tmp/x.json --report /tmp/y.json --only-file /tmp/twenty.txt
"""
import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import i18nlib  # noqa: E402

ENDPOINT = "https://translate.googleapis.com/translate_a/single"

# The picker names a language by the tag the app stores; gtx names some of them differently. Kurdish is
# Sorani (ckb) in the picker's sense, and asking gtx for "ku" answers nothing at all.
LANG_CODE = {"ku": "ckb"}

# Names that must survive a machine source untouched. The brand list is the product family; the rest are
# the two names that are words in their own right and would otherwise be translated as common nouns.
PINNED = list(i18nlib.BRANDS) + ["IDENT"]

# A marker has to survive a script change. Letters do not: gtx transliterates "{b0}" into "{बी0}" in Hindi
# and "{б0}" in Serbian, and the pin is lost. Digits and @ survive in every script tested.
MARKER = "@@%d@@"

# Per-run counters, so a batch can report how hard it was pushing and how often it was asked to slow down.
STATS = {"calls": 0, "retries": 0, "throttled": 0}

PIN_RE = re.compile("|".join(r"(?<![A-Za-z0-9])" + re.escape(p) + r"(?![A-Za-z0-9])" for p in PINNED))


def protect(text, base=0, pin=True):
    """Hold every pinned name and every brace/angle token behind a numeric marker.

    base keeps the numbering unique across a batch: every string in a batch is protected into the same
    request, so two strings must never share a marker.
    """
    held = []

    def swap(m):
        held.append(m.group(0))
        return MARKER % (base + len(held) - 1)

    text = re.sub(r"\{[^{}]*\}|<[^<>]*>", swap, text)
    # A file extension is a code value: ".deb" came back as "deb" and the JavaScript guard failed the build.
    text = re.sub(r"\.[a-z]{2,4}\b", swap, text)
    if pin:
        text = PIN_RE.sub(swap, text)
    return text, held


def restore(text, held, source=None):
    """Put the held tokens back. Returns None when a marker did not survive, or moved too far to trust.

    A marker that comes back in a different place is worse than a missing one: the sentence would read
    correctly with the product name in the wrong slot, and nobody would catch it on a sheet of 300 strings.
    """
    for i, token in enumerate(held):
        if MARKER % i not in text:
            return None
    if source:
        for i, token in enumerate(held):
            here = source.find(token)
            there = text.find(MARKER % i)
            if here >= 0 and there >= 0 and len(source) > 8:
                if abs(here / len(source) - there / len(text)) > 0.3:
                    return None
    for i, token in enumerate(held):
        text = text.replace(MARKER % i, token)
    return text


def call(tl, text, tries=4):
    """One string. Retries a 429 with a growing pause, because gtx throttles a fast caller."""
    url = ENDPOINT + "?" + urllib.parse.urlencode(
        {"client": "gtx", "sl": "en", "tl": LANG_CODE.get(tl, tl), "dt": "t", "q": text})
    wait = 1.0
    last = None
    STATS["calls"] += 1
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=20) as r:
                data = json.load(r)
            segs = data[0] if data else []
            return "".join(s[0] for s in segs if s and s[0]), None
        except urllib.error.HTTPError as e:
            last = "http_%d" % e.code
            if e.code in (429, 500, 502, 503, 504):
                STATS["retries"] += 1
                if e.code == 429:
                    STATS["throttled"] += 1
                time.sleep(wait)
                wait *= 3
                continue
            return None, last
        except Exception as e:                                    # network, json, timeout
            last = type(e).__name__ + ": " + str(e)[:80]
            time.sleep(wait)
            wait *= 2
    return None, last


def translate_batch(tl, strings, tries=3, pin=True):
    """One request for a whole language: the strings joined by newlines, the answer split back on newlines.

    One request per string would spend this endpoint's per-minute and per-day allowance in minutes. gtx keeps
    the line breaks, so a language of 300 strings is one GET and the reply has to come back with exactly the
    same number of lines; anything else is reported, never guessed at.

    Markers are numbered across the whole batch so two strings cannot share one, and each line is restored
    with only its own tokens.
    """
    bodies, owners, held = [], [], []
    for source in strings:
        body, mine = protect(source, len(held), pin)
        bodies.append(body)
        owners.append((len(held), len(held) + len(mine)))
        held.extend(mine)
    joined = "\n".join(bodies)

    url = ENDPOINT + "?" + urllib.parse.urlencode(
        {"client": "gtx", "sl": "en", "tl": LANG_CODE.get(tl, tl), "dt": "t", "q": joined})
    wait, last, data = 1.0, None, None
    STATS["calls"] += 1
    for _ in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                data = json.load(r)
            break
        except urllib.error.HTTPError as e:
            last = "http_%d" % e.code
            STATS["retries"] += 1
            if e.code in (429, 500, 502, 503, 504):
                if e.code == 429:
                    STATS["throttled"] += 1
                time.sleep(wait)
                wait *= 3
                continue
            return None, last
        except Exception as e:
            last = type(e).__name__ + ": " + str(e)[:80]
            STATS["retries"] += 1
            time.sleep(wait)
            wait *= 2
    if data is None:
        return None, last or "no answer"
    segs = data[0] if data else []
    out = "".join(seg[0] for seg in segs if seg and seg[0])
    lines = out.split("\n")
    if len(lines) != len(strings):
        return None, "line_count %d != %d" % (len(lines), len(strings))
    return (lines, held, owners), None


MARKER_RE = re.compile(r"@@\s*(\d+)\s*@@")


def settle(source, line, held, span):
    """Turn one answered line into an answer, or a reason it is not usable.

    gtx sometimes respaces around the digits ("@@ 12 @@"), which is still the same marker; anything else is a
    real loss. A marker that comes back in a very different place is refused too, because the sentence would
    read perfectly with the product name in the wrong slot.
    """
    found = {int(m.group(1)) for m in MARKER_RE.finditer(line)}
    need = list(range(span[0], span[1]))
    if not set(need) <= found:
        return None, "marker-lost"
    text = line.strip()
    if source and len(source) > 8:
        for i in need:
            here = source.find(held[i])
            there = next((m.start() for m in MARKER_RE.finditer(text) if int(m.group(1)) == i), None)
            if here >= 0 and there is not None:
                # One limit for every length. On a three-word label a pinned name legitimately lands
                # somewhere else in the line ("REDLINE Android app" -> "REDLINE Android app" in Japanese
                # order), and 0.34 refused whole languages for it. A gross displacement is still refused.
                limit = 0.5
                if abs(here / len(source) - there / len(text)) > limit:
                    return None, "marker-moved"
    for i in sorted(need, reverse=True):
        text = re.sub(r"@@\s*%d\s*@@" % i, lambda m, t=held[i]: t, text, count=1)
    back = text.strip()
    if not back:
        return None, "empty"
    return i18nlib.restore_edge_space(source, back), None


SENTENCE_END = re.compile(r"(?<=[.!?;:])\s+")


def split_source(text, limit=90, most=4):
    """Cut a long paragraph into at most `most` pieces at sentence boundaries, each near `limit` characters.

    A marker that comes back in the wrong place inside a 300-character line is a property of the line's
    length, not of the language: gtx reorders a long paragraph's clauses and the name travels with them.
    Two or three shorter lines do not reorder, so splitting settles the class instead of retrying it.
    """
    text = text.strip()
    if len(text) <= limit:
        return [text]
    sentences = [x for x in SENTENCE_END.split(text) if x]
    if len(sentences) < 2:
        return [text]                                   # one long clause: nothing safe to cut at
    n = min(most, max(2, -(-len(text) // limit)))     # enough pieces that none has to carry a long tail
    target = len(text) / n
    pieces, current = [], ""
    for sentence in sentences:
        # Push only while there is room for the pieces still to come, so a long sentence cannot add a fourth.
        ready = len(current) + 1 + len(sentence) > limit or len(current) >= target
        if current and ready and len(pieces) < n - 1:
            pieces.append(current)
            current = sentence
        else:
            current = (current + " " + sentence).strip()
    if current:
        pieces.append(current)
    # A five-character tail is not a piece: it would be translated with no context at all. Fold it back.
    merged = []
    for piece in pieces:
        if merged and len(piece) < 20:
            merged[-1] = merged[-1] + " " + piece
        elif merged and len(merged[-1]) < 20:
            merged[-1] = merged[-1] + " " + piece
        else:
            merged.append(piece)
    return merged if 1 < len(merged) <= most else [text]


def translate_split(tl, source, tries=2):
    """Translate a long string as two or three pieces in one request and rejoin them.

    Returns (answer, None) or (None, reason). The joined answer still has to pass the same validate as every
    other answer, so a split cannot smuggle in a dropped name or a lost number.
    """
    pieces = split_source(source)
    if len(pieces) < 2:
        return None, "no-split"
    last = None
    for _ in range(tries):
        result, err = translate_batch(tl, pieces)
        if result is None:
            last = "split batch failed: " + str(err)
            continue
        lines, held, owners = result
        out = []
        for i, piece in enumerate(pieces):
            back, why = settle(piece, lines[i], held, owners[i])
            if back is None:
                last = "split piece %d %s" % (i, why)
                break
            out.append(back.strip())
        else:
            joined = i18nlib.restore_edge_space(source, " ".join(out))
            reasons = i18nlib.validate(tl, source, joined)
            if reasons:
                return None, "split " + ",".join(reasons)
            return joined, None
    return None, last or "split failed"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lang", required=True)
    ap.add_argument("--answers", required=True)
    ap.add_argument("--report", required=True)
    ap.add_argument("--only-file", help="a file of strings, one per line, to translate instead of the whole set")
    ap.add_argument("--pause", type=float, default=0.05, help="seconds between requests")
    args = ap.parse_args()

    keys, _ = surface_keys = None, None
    import regen
    keys, _ = regen.surface_keys()
    wanted = sorted({k for surface in keys for k in keys[surface] if not i18nlib.invariant(k)})
    if args.only_file:
        picked = [l for l in open(args.only_file, encoding="utf-8").read().split("\n") if l.strip()]
        wanted = [k for k in picked if k in wanted]

    answers, refused, failed, edge_fixed = {}, [], [], []
    pinned = 0
    t0 = time.time()
    for n, source in enumerate(wanted, 1):
        body, held = protect(source)
        if held:
            pinned += 1
        target, err = call(args.lang, body)
        if target is None:
            failed.append({"source": source, "error": err})
        else:
            target = target.strip()
            back = restore(target, held)
            if back is None:
                refused.append({"source": source, "reason": "marker-lost", "target": target})
            elif not back.strip():
                refused.append({"source": source, "reason": "empty", "target": back})
            else:
                fixed = i18nlib.restore_edge_space(source, back)
                if fixed != back:
                    edge_fixed.append({"source": source, "was": back, "now": fixed})
                    back = fixed
                reasons = i18nlib.validate(args.lang, source, back)
                if reasons:
                    refused.append({"source": source, "reason": ",".join(reasons), "target": back})
                else:
                    answers[source] = back
        if n % 25 == 0:
            print("  %d/%d  answers %d refused %d failed %d  %.0fs"
                  % (n, len(wanted), len(answers), len(refused), len(failed), time.time() - t0), flush=True)
        time.sleep(args.pause)

    json.dump(answers, open(args.answers, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump({"lang": args.lang, "strings": len(wanted), "answers": len(answers),
               "refused": refused, "failed": failed, "pinned": pinned, "edge_space_restored": edge_fixed},
              open(args.report, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("%s: %d strings, %d translated, %d refused, %d failed, %d carried a pinned name, %.0fs"
          % (args.lang, len(wanted), len(answers), len(refused), len(failed), pinned, time.time() - t0))
    for r in refused[:10]:
        print("  refused %-18s %r -> %r" % (r["reason"], r["source"][:60], (r.get("target") or "")[:60]))
    for f in failed[:5]:
        print("  failed  %r %s" % (f["source"][:50], f["error"]))


if __name__ == "__main__":
    main()
