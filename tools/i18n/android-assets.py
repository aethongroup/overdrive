#!/usr/bin/env python3
"""Write the phone's translation tables to an asset inside the APK, so a release can be measured as shipped.

The tables live in Kotlin, which compiles into the APK and cannot be read back out of it. This writes the same
tables to assets/i18n.json before the build, from the one file they are defined in, so the APK carries a copy
that tools/i18n/release-gate.py can read and compare against the strings the app actually asks for. It is
generated, never edited, and it cannot drift from Tr.kt because it is written from it on every build.
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import i18nlib  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, "android", "app", "src", "main", "assets", "i18n.json")


def main():
    _, andr, _ = i18nlib.load_android()
    tag = i18nlib.android_tag_map(open(i18nlib.ANDROID, encoding="utf-8").read())
    packs = {}
    for name, table in andr.items():
        packs[tag.get(name, name)] = {k: v for k, v in table.items()}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(packs, f, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    size = os.path.getsize(OUT)
    print("wrote %s: %d locales, %.0f KB" % (os.path.relpath(OUT, ROOT), len(packs), size / 1024.0))


if __name__ == "__main__":
    main()
