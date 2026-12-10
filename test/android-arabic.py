#!/usr/bin/env python3
"""Fail the build when a word the phone can show has no Arabic entry.

Why this exists: every label on the Android screen goes through `tr()`, and `tr()` returns the English string when the
Arabic table has no key for it. That is a silent fallback, not a translation, so a screen can be nine tenths Arabic and
nobody notices until a person reads it. It happened twice: the Settings row that opens Benchmark, and "CPU" in the
benchmark's own output, both shipped that way through a green build.

Scope: per destination, not per file. `MainActivity.kt` holds every screen, so a whole-file check cannot say which
screen a missing word belongs to, and a check that reports "somewhere in MainActivity" is the kind of check people
learn to ignore. Here the file is cut at the destination branches and each region is checked on its own, so a failure
reads `set: Benchmark` and names the screen the person would have seen it on.

What it reads:
  - the Arabic map in `Tr.kt` (the one table that is hand-written, not machine-translated)
  - `Tabs.kt`, for the bar's labels and the destinations Settings opens
  - `MainActivity.kt` and the other Kotlin UI files, cut into destinations
  - the helper functions that translate their label argument (`rowSeg`, `title`, `btn`, ...), found by their bodies
    rather than by a list here, so a new helper is covered the day it is written

Exit 1 and print `screen: string` lines when anything is missing. Nothing is exempt: if a word should stay English
("MB", "FPS"), it belongs in the table as itself, with a note, not in an allowlist here that nobody re-reads.
"""
import glob
import io
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
KT = os.path.join(ROOT, "android/app/src/main/java/group/aethon/overdrive")

DESTINATIONS = [("mon", "Monitor"), ("ctl", "Control"), ("fps", "FPS Overlay"), ("bench", "Benchmark"),
                ("prof", "Profiles"), ("games", "Games"), ("perms", "Permissions"), ("set", "Settings")]


def read(path):
    return io.open(path, encoding="utf-8").read()


def arabic_table():
    src = read(os.path.join(KT, "Tr.kt"))
    m = re.search(r"private val AR = mapOf\((.*?)\n    private val", src, re.S)
    if not m:
        sys.exit("FAIL: the Arabic table (private val AR = mapOf) is not in Tr.kt where this check expects it")
    return set(k for k, _ in re.findall(r'"((?:[^"\\]|\\.)*)"\s+to\s+"((?:[^"\\]|\\.)*)"', m.group(1)))


def translating_helpers(sources):
    """Helpers that pass their label argument through tr(): found in their bodies, not from a list.

    The signature is read by matching parentheses rather than by a pattern, because a parameter can hold its own
    parentheses (`pick: (Int) -> Unit`), and a pattern that stops at the first `)` reads the rest of the signature as
    the body and finds no `tr()` in it.
    """
    out = {}
    for text in sources.values():
        for m in re.finditer(r"fun (\w+)\(", text):
            name = m.group(1)
            start = m.end() - 1
            depth = 0
            end = start
            for j in range(start, len(text)):
                if text[j] == "(":
                    depth += 1
                elif text[j] == ")":
                    depth -= 1
                    if depth == 0:
                        end = j
                        break
            params = text[start + 1:end]
            if "String" not in params:
                continue
            body = text[end:end + 3000]
            close = body.find("\n    }")
            if close > 0:
                body = body[:close]
            # The label is whichever String parameter the body passes to tr(), found by position and not by assuming
            # it is the first one. rowSeg takes the layout first and the label second, and assuming the first
            # parameter skipped every Settings row label: "Monitor layout" had no Arabic entry and the guard passed.
            for i, part in enumerate(split_top(params)):
                pname, _, ptype = part.partition(":")
                pname = pname.strip()
                if "String" not in ptype or not pname:
                    continue
                if re.search(r"tr\(\s*%s\s*\)" % re.escape(pname), body):
                    out.setdefault(name, []).append(i)
            # A parameter can also reach tr() through a loop: cap() walks `for ((who, what) in listOf("Windows" to
            # windows, ...))` and translates `what`. Reading only the direct tr(param) calls left the capability
            # table's four value columns outside the check entirely, which is how a cell could say "Limited" in
            # English on the Arabic screen and nothing noticed.
            for loop in re.finditer(r"for\s*\(\s*\(([^)]*)\)\s*in\s*listOf\(((?:[^()]|\([^()]*\))*)\)\)", body):
                names = [n.strip() for n in loop.group(1).split(",")]
                if not names:
                    continue
                carried = re.search(r"tr\(\s*%s\s*\)" % re.escape(names[-1]), body)
                if not carried:
                    continue
                for ref in re.findall(r'to\s+(\w+)', loop.group(2)):
                    for i, part in enumerate(split_top(params)):
                        if part.partition(":")[0].strip() == ref:
                            out.setdefault(name, []).append(i)
    return out


def split_top(s):
    """Split at commas that are not inside brackets or a string, so `listOf("Cards", "List")` stays one argument."""
    parts, cur, depth, i, in_str = [], [], 0, 0, False
    while i < len(s):
        c = s[i]
        if in_str:
            cur.append(c)
            if c == "\\" and i + 1 < len(s):
                cur.append(s[i + 1]); i += 2; continue
            if c == '"':
                in_str = False
        elif c == '"':
            in_str = True; cur.append(c)
        elif c in "([{":
            depth += 1; cur.append(c)
        elif c in ")]}":
            depth -= 1; cur.append(c)
        elif c == "," and depth == 0:
            parts.append("".join(cur)); cur = []
        else:
            cur.append(c)
        i += 1
    parts.append("".join(cur))
    return parts


def call_args(text, open_idx):
    """The argument strings of the call whose `(` sits at open_idx, or None when it is never closed."""
    depth = 0
    for j in range(open_idx, len(text)):
        if text[j] == "(":
            depth += 1
        elif text[j] == ")":
            depth -= 1
            if depth == 0:
                return split_top(text[open_idx + 1:j])
    return None


def labels_in(region, helpers):
    """Every word this region can put on the screen: tr("...") literals, and the label argument of a helper that
    translates one of its parameters."""
    out = set(re.findall(r'tr\(\s*"((?:[^"\\]|\\.)*)"', region))
    for h, idxs in helpers.items():
        for m in re.finditer(r"\b" + re.escape(h) + r"\(", region):
            args = call_args(region, m.end() - 1)
            if not args:
                continue
            for idx in idxs:
                if idx >= len(args):
                    continue
                lit = re.fullmatch(r'\s*"((?:[^"\\]|\\.)*)"\s*', args[idx])
                if lit:
                    out.add(lit.group(1))
    return out


def function_bodies(text):
    """Every `fun name(...)` in the file, with its body, so a screen built by a helper can be attributed to that
    screen instead of landing in the shared pile."""
    out = {}
    for m in re.finditer(r"(?:private |internal |public )?fun (\w+)\(", text):
        name = m.group(1)
        start = m.end() - 1
        depth = 0
        end = start
        for j in range(start, len(text)):
            if text[j] == "(":
                depth += 1
            elif text[j] == ")":
                depth -= 1
                if depth == 0:
                    end = j
                    break
        body_start = text.find("{", end)
        if body_start < 0:
            continue
        depth = 0
        for j in range(body_start, len(text)):
            if text[j] == "{":
                depth += 1
            elif text[j] == "}":
                depth -= 1
                if depth == 0:
                    out[name] = text[body_start:j]
                    break
    return out


def regions_of(text):
    """Cut MainActivity at the destination branches of the screen builder, and fold in the functions each branch
    calls, so `set` means the Settings screen and not whatever happens to sit near it in the file."""
    marks = []
    for did, _ in DESTINATIONS:
        m = re.search(r'\n\s*"%s" -> ' % did, text)
        if m:
            marks.append((m.start(), did))
    marks.sort()
    if not marks:
        return {"shell": text}
    bodies = function_bodies(text)
    out = {"shell": text[:marks[0][0]]}
    claimed = set()
    for i, (pos, did) in enumerate(marks):
        end = marks[i + 1][0] if i + 1 < len(marks) else len(text)
        region = text[pos:end]
        out[did] = region
        for name, body in bodies.items():
            if re.search(r"\b%s\s*\(" % re.escape(name), region) and name not in claimed:
                # A function that itself holds the destination branches is the screen builder, not a screen: folding it
                # into every destination that calls it would report one string under several screens.
                if re.search(r'\n\s*"%s" -> ' % DESTINATIONS[0][0], body):
                    continue
                out[did] += "\n" + body
                claimed.add(name)
    for name, body in bodies.items():
        if name in claimed:
            continue
        if re.search(r'\n\s*"%s" -> ' % DESTINATIONS[0][0], body):
            continue  # the screen builder, already cut into destinations above
        out["shell"] += "\n" + body
    return out


def main():
    ar = arabic_table()
    files = [f for f in glob.glob(os.path.join(KT, "*.kt")) if not f.endswith("Tr.kt")]
    sources = {os.path.basename(f): read(f) for f in files}
    helpers = translating_helpers(sources)

    tabs = read(os.path.join(KT, "Tabs.kt"))
    bar = re.search(r"val PRIMARY: List<String> = listOf\(([^)]*)\)", tabs)
    order = re.search(r"val ORDER: List<Pair<String, String>> = listOf\((.*?)\n    \)", tabs, re.S)
    bar_ids = re.findall(r'"(\w+)"', bar.group(1)) if bar else []
    tab_labels = dict(re.findall(r'"(\w+)" to "([^"]*)"', order.group(1))) if order else {}

    # where each label is shown: the bar is the shell, and the destinations Settings opens are on "set"
    wanted = {"shell": set(tab_labels[i] for i in bar_ids if i in tab_labels), "set": set()}
    off_bar = [i for i in tab_labels if i not in bar_ids]
    wanted["set"] |= set(tab_labels[i] for i in off_bar)

    main_activity = sources.get("MainActivity.kt", "")
    for did, text in regions_of(main_activity).items():
        wanted.setdefault(did, set()).update(labels_in(text, helpers))
    for name, text in sources.items():
        if name == "MainActivity.kt":
            continue
        wanted.setdefault("shell", set()).update(labels_in(text, helpers))

    checked = 0
    fails = []
    for screen in sorted(wanted):
        for s in sorted(wanted[screen]):
            if not s.strip():
                continue
            checked += 1
            if s not in ar:
                fails.append((screen, s))

    if fails:
        print("FAIL  %d word(s) the phone can show have no Arabic entry (%d checked, %d screens)"
              % (len(fails), checked, len([k for k in wanted if wanted[k]])))
        for screen, s in fails:
            print("  %s: %s" % (screen, s[:110]))
        return 1
    print("ARABIC COVERAGE PASS  %d words across %d screens all have an Arabic entry"
          % (checked, len([k for k in wanted if wanted[k]])))
    return 0


if __name__ == "__main__":
    sys.exit(main())
