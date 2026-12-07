#!/usr/bin/env python3
"""Fail a build whose APK can do less than the last one shipped.

The repo manifest can fall behind the artifact people already have. That is how
CORTEX 5.16.4 nearly shipped without REQUEST_DELETE_PACKAGES: the shipped 5.16.3
APK declares eleven permissions, the manifest in the tree declared ten, and
nothing in the build compared the two. An update that removes a permission is
not an error to Android, so it installs cleanly and the capability is simply
gone.

Usage:
  manifest-drift.py --new NEW.apk --baseline OLD.apk [--allow-removed PERM ...]

Exit 1 if the new APK declares a permission the baseline declares and this one
does not, unless that permission is named in --allow-removed. Additions are
printed and never fail: gaining a capability is a decision someone already made.
"""
import argparse
import glob
import os
import re
import subprocess
import sys


def aapt2():
    home = os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT') or ''
    cands = sorted(glob.glob(os.path.join(home, 'build-tools', '*', 'aapt2')))
    for path in reversed(cands):
        if os.path.exists(path):
            return path
    for path in sorted(glob.glob(os.path.join(home, 'build-tools', '*', 'aapt'))):
        if os.path.exists(path):
            return path
    raise SystemExit('FAIL: no aapt2 or aapt under ANDROID_HOME=%r' % home)


def permissions(aapt, apk):
    out = subprocess.run([aapt, 'dump', 'permissions', apk],
                         capture_output=True, text=True)
    if out.returncode != 0:
        raise SystemExit('FAIL: could not read %s: %s' % (apk, out.stderr.strip()[:200]))
    return set(re.findall(r"name='([^']+)'", out.stdout))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--new', required=True)
    ap.add_argument('--baseline', required=True)
    ap.add_argument('--allow-removed', nargs='*', default=[])
    ap.add_argument('--label', default='this product')
    args = ap.parse_args()

    aapt = aapt2()
    new = permissions(aapt, args.new)
    old = permissions(aapt, args.baseline)

    removed = sorted(p for p in old - new if p not in args.allow_removed)
    added = sorted(new - old)
    allowed = sorted(p for p in old - new if p in args.allow_removed)

    print('%s: baseline %d permissions, this build %d' % (args.label, len(old), len(new)))
    if added:
        print('  gained: ' + ', '.join(added))
    if allowed:
        print('  dropped on purpose: ' + ', '.join(allowed))
    if removed:
        print('  LOST: ' + ', '.join(removed))
        print('FAIL: %s would install as an update and silently lose the permissions above.'
              % args.label)
        print('      If a loss is intended, name it in --allow-removed so it is written down.')
        return 1
    print('  no permission lost')
    return 0


if __name__ == '__main__':
    sys.exit(main())
