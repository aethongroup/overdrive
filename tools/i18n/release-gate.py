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


def packs_web_dir(path):
    out = {}
    for name in sorted(os.listdir(path)):
        if name in ("en.json", "index.json") or not name.endswith(".json"):
            continue
        data = json.load(open(os.path.join(path, name), encoding="utf-8"))
        if isinstance(data, dict):
            out[name[:-5]] = data
    return out


def packs_web_base(base):
    base = base.rstrip("/")
    with urllib.request.urlopen(urllib.request.Request(base + "/i18n/index.json", headers=UA), timeout=30) as r:
        codes = json.load(r)
    out = {}
    for code in codes:
        # the served index lists itself as well as the languages; only real tags are packs
        if code == "en" or not re.match(r"^[a-z]{2,3}(-[A-Z]{2})?$", code):
            continue
        with urllib.request.urlopen(urllib.request.Request("%s/i18n/%s.json" % (base, code), headers=UA), timeout=30) as r:
            data = json.load(r)
        if not isinstance(data, dict):
            raise SystemExit("FAIL: %s/i18n/%s.json is not a language pack (the server answered with %s)"
                             % (base, code, type(data).__name__))
        out[code] = data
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


def packs_android(apk):
    with zipfile.ZipFile(apk) as z:
        names = [n for n in z.namelist() if n.endswith("assets/i18n.json")]
        if not names:
            raise SystemExit("FAIL: %s carries no assets/i18n.json, so the shipped tables cannot be measured. "
                             "Run tools/i18n/android-assets.py before the build." % apk)
        return json.loads(z.read(names[0]).decode("utf-8"))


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


def packs_desktop_file(path):
    text = open(path, encoding="utf-8").read()
    m = re.search(r"window\.I18N_DATA\s*=\s*(\{.*\})\s*;?\s*$", text, re.S)
    if not m:
        raise SystemExit("FAIL: %s does not contain window.I18N_DATA" % path)
    return json.loads(m.group(1))


EXCEPTIONS = os.path.join(HERE, "exceptions.json")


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


def check(surface, asked, packs):
    if not packs:
        raise SystemExit("FAIL: %s: no language packs found to measure" % surface)
    exc = recorded_gaps()

    def recorded(locale, key):
        for e in exc:
            if e.get("surface") != surface or e.get("key") != key:
                continue
            if e.get("lang") in ("*", locale):
                return e
        return None

    failures, gaps, short = 0, 0, {}
    for locale in sorted(packs):
        table = packs[locale] or {}
        gaps += sum(1 for k in asked if not table.get(k) and recorded(locale, k))
        missing = [k for k in asked if not table.get(k) and not recorded(locale, k)]
        if missing:
            failures += 1
            short[locale] = len(missing)
            print("FAIL %s: %s is short of %d of %d asked strings: %s"
                  % (surface, locale, len(missing), len(asked),
                     ", ".join(repr(k[:60]) for k in missing[:6]) + (" ..." if len(missing) > 6 else "")))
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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--surface", required=True, choices=["web", "android", "desktop"])
    ap.add_argument("--base", help="web: the deployed site to measure")
    ap.add_argument("--dir", help="web: a directory of dictionaries to measure")
    ap.add_argument("--apk", help="android: the built APK to measure")
    ap.add_argument("--asar", help="desktop: the packaged app.asar to measure")
    ap.add_argument("--file", help="desktop: an i18n-data.js to measure instead of an archive")
    args = ap.parse_args()

    if args.surface == "web":
        asked = asked_web()
        if args.base:
            soft = assert_missing_paths_404(args.base)
            if soft:
                print("\n".join("FAIL " + m for m in soft))
                raise SystemExit("FAIL: the deployed site answers 200 for paths that do not exist, so a language "
                                 "loader can get a page where it expects a pack. Set the Pages project's "
                                 "not_found_handling to 404-page (with a 404.html) or none.")
            packs = packs_web_base(args.base)
            where = args.base
        elif args.dir:
            packs = packs_web_dir(args.dir)
            where = args.dir
        else:
            raise SystemExit("FAIL: --surface web needs --base or --dir")
    elif args.surface == "android":
        if not args.apk:
            raise SystemExit("FAIL: --surface android needs --apk")
        asked = asked_android()
        packs = packs_android(args.apk)
        where = args.apk
    else:
        asked = asked_desktop()
        if args.asar:
            packs = packs_desktop_file_bytes(asar_read(args.asar, "src/ui/i18n-data.js"))
            where = args.asar
        elif args.file:
            packs = packs_desktop_file(args.file)
            where = args.file
        else:
            raise SystemExit("FAIL: --surface desktop needs --asar or --file")
    print("measuring %s against %d asked strings" % (where, len(asked)))
    return check(args.surface, asked, packs)


def packs_desktop_file_bytes(raw):
    text = raw.decode("utf-8")
    m = re.search(r"window\.I18N_DATA\s*=\s*(\{.*\})\s*;?\s*$", text, re.S)
    if not m:
        raise SystemExit("FAIL: the packaged i18n-data.js does not contain window.I18N_DATA")
    return json.loads(m.group(1))


if __name__ == "__main__":
    sys.exit(main())
