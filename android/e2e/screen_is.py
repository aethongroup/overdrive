#!/usr/bin/env python3
"""Is the screen in this uiautomator dump the one the capture script thinks it is on?

On 10 Dec the permission-rows section ran against seven pictures of the Monitor screen and wrote seven failures that
read as measurements, because nothing ever checked where the navigation had landed. Each screen here is named by
things only it has; the section refuses to measure anything until this says it is there.

usage: screen_is.py NAME ui.xml  -> exit 0 if the dump is that screen, 1 if not; prints the first few texts seen
"""
import sys
import xml.etree.ElementTree as ET


def texts(path):
    return [(n.get("text") or "").strip() for n in ET.parse(path).iter("node") if (n.get("text") or "").strip()]


def is_perms(ts):
    # the panel title and at least one permission row ("[ON]  ..." or "[OFF] ..."): the Monitor screen has neither
    title = any(t.upper() == "// PERMISSIONS" for t in ts)
    rows = [t for t in ts if t.startswith("[ON]") or t.startswith("[OFF]")]
    return title and len(rows) >= 1


SCREENS = {"perms": is_perms}

if __name__ == "__main__":
    name, path = sys.argv[1], sys.argv[2]
    ts = texts(path)
    ok = SCREENS[name](ts)
    print(("is " if ok else "NOT ") + name + "; first texts: " + " | ".join(ts[:6]))
    sys.exit(0 if ok else 1)
