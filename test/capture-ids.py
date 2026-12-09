#!/usr/bin/env python3
"""Every control a capture script presses has to be a real control, and every destination the app draws has to carry
its destination id.

Why this exists. On 11a9412 a capture run pressed "tab_set" and "seg_dash_cards" and found neither: the ids went on
two of the ways the app draws its destinations and not on the third, which is the one a phone at 360dp opens on. The
run did not fail. It photographed the list dashboard and filed it as the cards frame, and the only thing that caught
it was a person looking at the picture. A missed tap is an error now, but that costs a build, an emulator boot and
four minutes to learn something a text search answers in a second.

Two rules, both mechanical:

  1. An id a capture script names - presses with tap_id, or greps for in a ui dump - must be declared in
     res/values/ids.xml and must be put on a view by the app's own source (R.id.<name> appears in a source file).
     And an id declared in ids.xml that no source file mentions is a resource lying about being a control.

  2. Every function that makes a destination clickable must also give that view its destination id. There are four
     such builders today - the bottom bar, the chip strip, the destination list, and the three rows inside Settings -
     and the ids have to travel with all of them, not with whichever one happened to be open when somebody tested.
     This is the rule that fails on the 11a9412 tree: bottomBar() called showTab() and never called navViewId().

Run:  python3 test/capture-ids.py
"""
import glob
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "android", "app", "src", "main", "java", "group", "aethon", "overdrive")
IDS = os.path.join(ROOT, "android", "app", "src", "main", "res", "values", "ids.xml")
E2E = os.path.join(ROOT, "android", "e2e")

CLICK = re.compile(r"setOnClickListener\s*\{[^{}]*\bshowTab\s*\(")
# A tap_id call, not the word appearing in a list of helper names (perms.sh has a for loop over its helpers and
# "tap_id tap_tab" reads exactly like a call).
TAP = re.compile(r"(?:^|[;&|]|\bif\b|\bthen\b|\belse\b|\bdo\b|\{)\s*tap_id\s+([A-Za-z_][A-Za-z0-9_]*)", re.M)
# A script whose tap_id presses Android's own dialogs says so in its header, because those ids are not ours to
# declare in ids.xml. The count is printed so the opt-out cannot quietly become the whole check.
SYSTEM_UI = "# capture-ids: android-ui"


def declared_ids():
    with open(IDS, encoding="utf-8") as f:
        return set(re.findall(r'<item\s+name="([^"]+)"\s+type="id"', f.read()))


def sources():
    out = {}
    for path in sorted(glob.glob(os.path.join(SRC, "**", "*.kt"), recursive=True)):
        with open(path, encoding="utf-8") as f:
            out[os.path.basename(path)] = f.read()
    return out


def named_by_scripts(declared):
    """Ids the capture scripts name: tap_id <name> calls, and ids they grep for in a dump. The grep side is limited to
    ids this app declares, because the same scripts grep Android's own dialog ids (permission_allow_button and
    friends), which are not ours to declare."""
    named = {}
    system_ui = set()
    for path in sorted(glob.glob(os.path.join(E2E, "*.sh"))):
        with open(path, encoding="utf-8") as f:
            text = f.read()
        short = os.path.basename(path)
        if SYSTEM_UI in text:
            system_ui.add(short)
            continue
        for m in TAP.finditer(text):
            named.setdefault(m.group(1), set()).add(short)
        for m in re.finditer(r'grep\s+-q\s+"([A-Za-z_][A-Za-z0-9_]*)"', text):
            if m.group(1) in declared:
                named.setdefault(m.group(1), set()).add(short)
    return named, system_ui


def fun_ranges(text):
    """(name, body_start, body_end) for every function with a block body, by brace matching.

    The app builds its views in code, so the unit that can hold or forget an id is a function, not a layout file, and
    a function can be nested inside another one (the Settings rows are built inside buildTab's when branch). Brace
    matching gives the real body; indentation does not, and an indentation-based version of this check passed
    everything by giving every function its neighbour's body."""
    out = []
    for m in re.finditer(r"\bfun\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(", text):
        depth, j = 0, m.end() - 1
        while j < len(text):
            if text[j] == "(":
                depth += 1
            elif text[j] == ")":
                depth -= 1
                if depth == 0:
                    break
            j += 1
        brace = text.find("{", j)
        if brace == -1:
            continue
        eq = text.find("=", j, brace)
        if eq != -1:
            # An expression body can still be a block: buildTab is `= when (id) { ... }`, and skipping those left
            # every click inside it looking like it was outside any function at all.
            brace = text.find("{", eq)
            if brace == -1:
                continue
        depth, e = 0, brace
        while e < len(text):
            if text[e] == "{":
                depth += 1
            elif text[e] == "}":
                depth -= 1
                if depth == 0:
                    break
            e += 1
        out.append((m.group(1), brace, e))
    return out


def main():
    declared = declared_ids()
    src = sources()
    referenced = set()
    for text in src.values():
        referenced |= set(re.findall(r"R\.id\.([A-Za-z_][A-Za-z0-9_]*)", text))

    fails = []
    named, system_ui = named_by_scripts(declared)
    if not named:
        fails.append("no capture script names an id, so this check is not testing what it claims")

    for name, where in sorted(named.items()):
        if name not in declared:
            fails.append(f"{name} is named by {', '.join(sorted(where))} and is not declared in res/values/ids.xml")
        elif name not in referenced:
            fails.append(f"{name} is declared and named by {', '.join(sorted(where))}, and no source file puts R.id.{name} on a view")

    orphans = sorted(declared - referenced)
    if orphans:
        fails.append("declared in ids.xml and mentioned by no source file: " + ", ".join(orphans))

    # Rule 2, per click site, against the innermost function that contains it.
    builders = 0
    for fname, text in src.items():
        ranges = fun_ranges(text)
        for site in CLICK.finditer(text):
            enclosing = [r for r in ranges if r[1] <= site.start() <= r[2]]
            if not enclosing:
                fails.append(f"{fname}: a destination click at offset {site.start()} is outside every function, so this check cannot see it")
                continue
            builders += 1
            name, start, end = max(enclosing, key=lambda r: r[1])
            if "navViewId(" not in text[start:end]:
                fails.append(f"{fname}: {name}() makes a destination clickable and never gives that view its id (navViewId)")
    if builders == 0:
        fails.append("no function makes a destination clickable, so the nav rule is not testing what it claims")

    print(f"capture ids: {len(named)} id(s) named by the capture scripts, {len(declared)} declared, "
          f"{len(referenced)} put on a view, {builders} destination click site(s), "
          f"{len(system_ui)} script(s) pressing Android's own dialogs: {', '.join(sorted(system_ui)) or 'none'}")
    for f in fails:
        print("FAIL: " + f)
    if fails:
        return 1
    print("OK: every id a capture script names is declared and on a view, and every destination click carries its id")
    return 0


if __name__ == "__main__":
    sys.exit(main())
