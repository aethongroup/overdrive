#!/usr/bin/env python3
"""Fail a release when a shipped language pack is short of the strings the program asks for.

The reference is the asked-key list: the strings the program itself looks up. What gets measured is the pack
that actually ships - the deployed dictionaries for the site, the asset inside the built APK, the data file
inside the packaged desktop app. Not the repository, and not a count: a pack can hold more keys than another
and still be missing the one a screen needs.

  python3 tools/i18n/release-gate.py --surface web --base https://redline-monitor.pages.dev
  python3 tools/i18n/release-gate.py --surface web --dir /tmp/packs
  python3 tools/i18n/release-gate.py --surface android --apk REDLINE-android.apk
  python3 tools/i18n/release-gate.py --surface desktop --asar dist/linux-unpacked/resources/app.asar

Exit 1 names every locale and every string it is short of.
"""
import argparse
import json
import os
import re
import struct
import sys
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import i18nlib  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(HERE))
UA = {"user-agent": "aethon-release-gate/1.0"}


def asked_web():
    en, _ = i18nlib.load_web()
    # A string the engine renders as it stands (°C, a unit, a file extension) is not asked of a pack.
    return [k for k in en if not i18nlib.invariant(k)]


def asked_android():
    keys = set()
    src = os.path.join(ROOT, "android", "app", "src", "main", "java", "group", "aethon", "overdrive")
    for name in sorted(os.listdir(src)):
        if not name.endswith(".kt"):
            continue
        text = i18nlib.strip_kotlin_comments(open(os.path.join(src, name), encoding="utf-8").read())
        keys |= {m.group(1) for m in re.finditer(r'\btr\(\s*"((?:[^"\\]|\\.)*)"\s*\)', text, re.S)}
    keys |= i18nlib.android_ui_strings()   # the labels a helper draws, and the tab names
    return sorted(k for k in keys if not i18nlib.invariant(k))


def asked_desktop():
    return sorted(k for k in (i18nlib.desktop_dom_strings() | i18nlib.desktop_js_strings()) if not i18nlib.invariant(k))


def packs_web_dir(path, raws):
    out = {}
    for name in sorted(os.listdir(path)):
        if name in ("en.json", "index.json") or not name.endswith(".json"):
            continue
        raw = open(os.path.join(path, name), encoding="utf-8").read()
        data = json.loads(raw)
        if isinstance(data, dict):
            out[name[:-5]] = data
            raws[name] = raw
    return out


def packs_web_base(base, raws):
    base = base.rstrip("/")
    with urllib.request.urlopen(urllib.request.Request(base + "/i18n/index.json", headers=UA), timeout=30) as r:
        codes = json.load(r)
    out = {}
    for code in codes:
        # the served index lists itself as well as the languages; only real tags are packs
        if code == "en" or not re.match(r"^[a-z]{2,3}(-[A-Z]{2})?$", code):
            continue
        with urllib.request.urlopen(urllib.request.Request("%s/i18n/%s.json" % (base, code), headers=UA), timeout=30) as r:
            raw = r.read().decode("utf-8")
            data = json.loads(raw)
        if not isinstance(data, dict):
            raise SystemExit("FAIL: %s/i18n/%s.json is not a language pack (the server answered with %s)"
                             % (base, code, type(data).__name__))
        out[code] = data
        raws[code] = raw
    return out


def assert_missing_paths_404(base):
    """A path that does not exist must not answer 200.

    redline-monitor.pages.dev answered 200 with the HTML page for any unknown path on 8 Dec 2026, including
    /i18n/he.js - the exact URL a language loader guesses when it expects a script. Nothing asks for that today, so
    the site looked fine, but one cache warmer or one future loader would get a 200, parse the page as a dictionary,
    and fall back to English without a word. The pack path is .json and nothing else; every other path is a 404.
    """
    base = base.rstrip("/")
    bad = []
    for path in ("/i18n/he.js", "/nope-does-not-exist"):
        url = base + path
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                code, ctype = r.status, r.headers.get("content-type", "")
        except urllib.error.HTTPError as e:
            if e.code == 404:
                continue
            bad.append("%s answered %d, not 404" % (url, e.code))
            continue
        bad.append("%s answered %d (%s) for a path that does not exist" % (url, code, ctype or "no type"))
    return bad


def packs_android_text(apk):
    with zipfile.ZipFile(apk) as z:
        names = [n for n in z.namelist() if n.endswith("assets/i18n.json")]
        if not names:
            raise SystemExit("FAIL: %s carries no assets/i18n.json, so the shipped tables cannot be measured. "
                             "Run tools/i18n/android-assets.py before the build." % apk)
        return z.read(names[0]).decode("utf-8")


def asar_read(asar, member):
    """Read one file out of an Electron asar archive without any tooling.

    The layout is: a 4-byte constant, a 4-byte header size, then the JSON header padded to the recorded size,
    then the file contents at the offsets the header records, measured from 8 + header size.
    """
    with open(asar, "rb") as f:
        blob = f.read()
    if len(blob) < 16:
        raise SystemExit("FAIL: %s is too small to be an asar archive" % asar)
    marker, header_size = struct.unpack("<II", blob[:8])
    if marker != 4:
        raise SystemExit("FAIL: %s is not an asar archive (first field %d, expected 4)" % (asar, marker))
    start = blob.index(b"{", 12)
    header, _ = json.JSONDecoder().raw_decode(blob[start:].decode("utf-8", "replace"))
    base = 8 + header_size
    parts = member.split("/")
    node = header["files"]
    for part in parts[:-1]:
        node = node[part]["files"]
    entry = node[parts[-1]]
    start_at = base + int(entry["offset"])
    return blob[start_at:start_at + int(entry["size"])]


def duplicate_keys(raw_text, where):
    """Refuse a pack that carries one key twice inside one object.

    json.loads keeps the last copy and says nothing, so a pack can hold two copies of a key while every count
    stays green - and a fix written into the first copy changes nothing on any screen. That is not hypothetical:
    de and nl each carried the telemetry keys twice, a review fix was written into the copy nobody reads, and the
    release gate passed the pack. The check reads the object as written, before any parsing collapses it.
    """
    m = re.search(r"window\.I18N_DATA\s*=\s*(\{.*\})\s*;?\s*$", raw_text, re.S)
    if m:
        raw_text = m.group(1)   # the desktop file is a script that assigns the object, not a bare body
    found, dups = {}, []

    class Obj(dict):
        pass

    def hook(pairs):
        seen, twice = {}, []
        for k, v in pairs:
            if k in seen:
                twice.append(k)
            seen[k] = v
        o = Obj(seen)
        if twice:
            found[id(o)] = twice
        return o

    try:
        data = json.loads(raw_text, object_pairs_hook=hook)
    except Exception:
        return []   # a body that will not parse is the parse step's business, not this one

    def walk(node, path):
        if not isinstance(node, dict):
            return
        for k in found.get(id(node), []):
            dups.append("%s carries the key %r twice" % (path or "the root object", k))
        for k, v in node.items():
            walk(v, "%s.%s" % (path, k) if path else str(k))

    walk(data, "")
    return ["%s: %s" % (where, d) for d in dups]


def packs_desktop_file(path):
    text = open(path, encoding="utf-8").read()
    m = re.search(r"window\.I18N_DATA\s*=\s*(\{.*\})\s*;?\s*$", text, re.S)
    if not m:
        raise SystemExit("FAIL: %s does not contain window.I18N_DATA" % path)
    return json.loads(m.group(1))


EXCEPTIONS = os.path.join(HERE, "exceptions.json")
WAIVERS = os.path.join(HERE, "release-waivers.json")


def load_waivers():
    """The cells a person has decided to ship in English, named one by one.

    Not the same thing as tools/i18n/exceptions.json, which records a gap the machine route cannot close and is
    never looked at again. A waiver is a decision with an owner and a date, it is printed on every run so the
    number stays visible while it stands, and it FAILS the gate the moment its gap closes: a waiver that outlives
    its gap hides the next one. Kept in its own file because fifteen cells of a release decision would be
    invisible among the thousands of recorded gaps, and the point of a waiver is that it is read.
    """
    try:
        return json.load(open(WAIVERS, encoding="utf-8"))["waivers"]
    except FileNotFoundError:
        return []


def recorded_gaps():
    """The named, dated gaps the repository gate already accepts, so the two gates agree on what a pack must carry.

    Without this the release gate measured the packaged pack against a stricter rule than the tree it was built
    from: on 8 Dec it failed twelve locales over pairs the repository gate had already recorded as deliberate
    (the machine route returns the English for a short label in that language), which is the release path
    disagreeing with the tree rather than a pack that cannot speak. A pair with no record still fails here.
    """
    try:
        return json.load(open(EXCEPTIONS, encoding="utf-8"))["exceptions"]
    except Exception:
        return []


def waiver_body_lines(asked, used, waived_by):
    """The line the release body carries for each waived locale, so the person downloading can see what they get.

    A waiver only the gate can see is a silent exception with paperwork. These name the locale and the strings
    still in English, which is the difference between a waiver and a bypass.
    """
    out = []
    for locale in sorted({l for l, _ in used}):
        keys = sorted(k for l, k in used if l == locale)
        w = waived_by[(locale, keys[0])]
        out.append("%s: %d of %d strings are still English - %s. They stay English until a reader of that "
                   "language can check a translation, which is why they were not machine-written."
                   % (locale, len(keys), len(asked), "; ".join('"%s"' % k for k in keys)))
    return out


def check(surface, asked, packs, body_lines=False):
    if not packs:
        raise SystemExit("FAIL: %s: no language packs found to measure" % surface)
    exc = recorded_gaps()
    waived_by = {}
    for w in load_waivers():
        if w.get("surface") == surface:
            waived_by[(w.get("lang"), w.get("key"))] = w

    def recorded(locale, key):
        for e in exc:
            if e.get("surface") != surface or e.get("key") != key:
                continue
            if e.get("lang") in ("*", locale):
                return e
        return None

    failures, gaps, short = 0, 0, {}
    used = set()
    for locale in sorted(packs):
        table = packs[locale] or {}
        gaps += sum(1 for k in asked if not table.get(k) and recorded(locale, k))
        missing = []
        for k in asked:
            if table.get(k) or recorded(locale, k):
                continue
            if (locale, k) in waived_by:
                used.add((locale, k))
                continue
            missing.append(k)
        if missing:
            failures += 1
            short[locale] = len(missing)
            print("FAIL %s: %s is short of %d of %d asked strings: %s"
                  % (surface, locale, len(missing), len(asked),
                     ", ".join(repr(k[:60]) for k in missing[:6]) + (" ..." if len(missing) > 6 else "")))

    stale = []
    for (locale, key), w in sorted(waived_by.items()):
        if (locale, key) in used:
            continue
        if locale not in packs:
            stale.append((locale, key, "this %s has no %s locale at all" % (surface, locale)))
        elif (packs[locale] or {}).get(key):
            stale.append((locale, key, "the pack now carries a value for it"))
        else:
            stale.append((locale, key, "the program no longer asks for this string"))
    if stale:
        for locale, key, why in stale:
            print("FAIL stale waiver: %s::%r - %s" % (locale, key[:60], why))
        print("\nFAIL %s: %d waived cell(s) no longer need waiving. Remove them from "
              "tools/i18n/release-waivers.json: a waiver that outlives its gap keeps a finished language looking "
              "unfinished in the record and hides the next gap behind it." % (surface, len(stale)))
        return 1

    if used:
        by_locale = sorted({l for l, _ in used})
        print("WAIVED %d cells in %d locales, named in tools/i18n/release-waivers.json: %s"
              % (len(used), len(by_locale),
                 ", ".join("%s %d" % (l, sum(1 for x, _ in used if x == l)) for l in by_locale)))
        for w in sorted(waived_by.values(), key=lambda w: (w.get("lang") or "", w.get("key") or "")):
            if (w.get("lang"), w.get("key")) in used:
                print("   %s :: %s :: %s :: %s"
                      % (w.get("lang"), w.get("key"), w.get("added"), (w.get("reason") or "").strip()))
        if body_lines:
            print("\nrelease-body lines:")
            for line in waiver_body_lines(asked, used, waived_by):
                print("   " + line)

    if failures:
        if i18nlib.english_fallback_allowed():
            print("\nENGLISH FALLBACK ALLOWED (tools/i18n/fallback.json): %d of %d %s locales are short, and those "
                  "strings will show English in the app." % (failures, len(packs), surface))
            for locale in sorted(short):
                print("   %s: %d of %d asked strings" % (locale, short[locale], len(asked)))
            print("A product decision, not a pass: the packs above are incomplete and the count is the thing being "
                  "decided. Turn the switch off in tools/i18n/fallback.json to make the build refuse again.")
            return 0
        print("\n%d of %d %s locales are short. A release must not ship a language it cannot speak." %
              (failures, len(packs), surface))
        return 1
    print("OK %s: every one of %d locales carries all %d asked strings%s"
          % (surface, len(packs), len(asked),
             " (%d recorded gaps in tools/i18n/exceptions.json)" % gaps if gaps else ""))
    return 0


def self_test():
    """Every rule this file adds carries a fixture that must fail it.

    The waiver rules are the ones that can quietly turn a red gate green, so each one is exercised against a
    synthetic pack: a waived cell passes, an unwaived short cell still fails, a waiver whose gap has closed fails,
    and a waiver for a locale the surface does not ship fails.
    """
    import contextlib
    import io
    import tempfile

    global WAIVERS
    asked = ["A", "B"]
    keep = WAIVERS
    cases = []

    def run(packs, waivers, body=False):
        global WAIVERS
        tmp = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8")
        json.dump({"waivers": waivers}, tmp)
        tmp.close()
        WAIVERS = tmp.name
        buf = io.StringIO()
        try:
            with contextlib.redirect_stdout(buf):
                rc = check("desktop", asked, packs, body_lines=body)
        finally:
            WAIVERS = keep
            os.unlink(tmp.name)
        return rc, buf.getvalue()

    w = lambda lang, key: {"surface": "desktop", "lang": lang, "key": key, "reason": "no reader in this house",
                           "added": "2026-12-29", "added_by": "abdelrhman"}

    rc, out = run({"fa": {}}, [w("fa", "A"), w("fa", "B")], body=True)
    cases.append(("waived cells pass", rc == 0 and "WAIVED 2 cells in 1 locales" in out and "release-body lines" in out))

    rc, out = run({"fa": {"A": "x"}}, [w("fa", "A")])
    cases.append(("a short cell with no waiver still fails", rc == 1 and "FAIL desktop: fa is short" in out))

    rc, out = run({"fa": {"A": "x", "B": "y"}}, [w("fa", "A")])
    cases.append(("a waiver whose gap closed fails", rc == 1 and "FAIL stale waiver" in out))

    rc, out = run({"fa": {}}, [w("ku", "A")])
    cases.append(("a waiver for a locale the surface does not ship fails", rc == 1 and "no ku locale at all" in out))

    ok = sum(1 for _, passed in cases if passed)
    for name, passed in cases:
        print("%s %s" % ("ok  " if passed else "FAIL", name))
    print("self-test: %d of %d fixture(s) behaved" % (ok, len(cases)))
    if ok != len(cases):
        return 1
    if not cases:
        print("FAIL: the self-test read no fixtures")
        return 3
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--surface", choices=["web", "android", "desktop"])
    ap.add_argument("--base", help="web: the deployed site to measure")
    ap.add_argument("--dir", help="web: a directory of dictionaries to measure")
    ap.add_argument("--apk", help="android: the built APK to measure")
    ap.add_argument("--asar", help="desktop: the packaged app.asar to measure")
    ap.add_argument("--file", help="desktop: an i18n-data.js to measure instead of an archive")
    ap.add_argument("--body-lines", action="store_true",
                    help="also print the release-body line for every waived cell, so the build that ships "
                         "says in its own notes which strings are still English")
    ap.add_argument("--self-test", action="store_true", help="run the waiver fixtures and exit")
    args = ap.parse_args()

    if args.self_test:
        return self_test()
    if not args.surface:
        ap.error("--surface is required unless --self-test is given")

    raws = {}
    if args.surface == "web":
        asked = asked_web()
        if args.base:
            soft = assert_missing_paths_404(args.base)
            if soft:
                print("\n".join("FAIL " + m for m in soft))
                raise SystemExit("FAIL: the deployed site answers 200 for paths that do not exist, so a language "
                                 "loader can get a page where it expects a pack. Set the Pages project's "
                                 "not_found_handling to 404-page (with a 404.html) or none.")
            packs = packs_web_base(args.base, raws)
            where = args.base
        elif args.dir:
            packs = packs_web_dir(args.dir, raws)
            where = args.dir
        else:
            raise SystemExit("FAIL: --surface web needs --base or --dir")
    elif args.surface == "android":
        if not args.apk:
            raise SystemExit("FAIL: --surface android needs --apk")
        asked = asked_android()
        text = packs_android_text(args.apk)
        packs = json.loads(text)
        raws["assets/i18n.json"] = text
        where = args.apk
    else:
        asked = asked_desktop()
        if args.asar:
            text = asar_read(args.asar, "src/ui/i18n-data.js").decode("utf-8")
            packs = packs_desktop_file_bytes(text.encode("utf-8"))
            raws["src/ui/i18n-data.js"] = text
            where = args.asar
        elif args.file:
            text = open(args.file, encoding="utf-8").read()
            packs = packs_desktop_file(args.file)
            raws["src/ui/i18n-data.js"] = text
            where = args.file
        else:
            raise SystemExit("FAIL: --surface desktop needs --asar or --file")
    dups = []
    for name in sorted(raws):
        dups += duplicate_keys(raws[name], name)
    if dups:
        for d in dups:
            print("FAIL duplicate key: " + d)
        print("\nFAIL: %s: a pack that carries one key twice inside one object ships whichever copy comes last and "
              "hides the other. Two copies of a key is never a pack that speaks; it is a fix that did not land."
              % args.surface)
        return 1
    print("measuring %s against %d asked strings" % (where, len(asked)))
    return check(args.surface, asked, packs, body_lines=args.body_lines)


def packs_desktop_file_bytes(raw):
    text = raw.decode("utf-8")
    m = re.search(r"window\.I18N_DATA\s*=\s*(\{.*\})\s*;?\s*$", text, re.S)
    if not m:
        raise SystemExit("FAIL: the packaged i18n-data.js does not contain window.I18N_DATA")
    return json.loads(m.group(1))


if __name__ == "__main__":
    sys.exit(main())
