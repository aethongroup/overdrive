#!/usr/bin/env python3
"""Fail a build whose APK can do less than the last one shipped.

The repo manifest can fall behind the artifact people already have. That is how
CORTEX 5.16.4 nearly shipped without REQUEST_DELETE_PACKAGES: the shipped 5.16.3
APK declares eleven permissions, the manifest in the tree declared ten, and
nothing in the build compared the two. An update that removes a permission is
not an error to Android, so it installs cleanly and the capability is simply
gone.

Usage:
  manifest-drift.py --new NEW.apk --baseline OLD.apk [--allow-removed PERM ...] [--removals FILE]

Exit 1 if the new APK declares a permission the baseline declares and this one
does not, unless that permission is named in --allow-removed, or the expected-list
file passed to --removals carries a `# note: removed <perm> <commit> <why>` record for it. Additions are
printed and never fail: gaining a capability is a decision someone already made.

Why --removals exists: a permission is a capability, so losing one needs a
recorded reason, and the expected-list file is where that reason lives - the
permission, the date it left and why. A loss with a record is a decision and the
row says so in those words; a loss without one is drift and still fails. Without
that distinction every deliberate removal reads as a regression, and the first
person it blocks puts the permission back.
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


# The record format the expected lists already carry:
#   # note: removed <permission> <commit> <why>
# Written by the CORTEX lane in cortex-plain.txt, and the format tools/ci/apk-permissions.py reads, so
# there is one record per product and both rows quote the same line.
RECORD = re.compile(r'^#\s*note:\s*removed\s+(\S+)\s+(\S+)\s+(.+?)\s*$')


def removals(path):
    """Read the `# note: removed` records: permission -> (commit, why)."""
    out = {}
    if not path:
        return out
    try:
        text = open(path, encoding='utf-8').read()
    except OSError as exc:
        raise SystemExit('FAIL: the removal record %s could not be read: %s' % (path, exc))
    for line in text.splitlines():
        m = RECORD.match(line.strip())
        if m:
            out[m.group(1)] = (m.group(2), m.group(3))
    return out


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
    ap.add_argument('--removals', default='')
    ap.add_argument('--label', default='this product')
    args = ap.parse_args()

    aapt = aapt2()
    new = permissions(aapt, args.new)
    old = permissions(aapt, args.baseline)

    records = removals(args.removals)
    lost = old - new
    removed = sorted(p for p in lost if p not in args.allow_removed and p not in records)
    added = sorted(new - old)
    allowed = sorted(p for p in lost if p in args.allow_removed)
    recorded = sorted(p for p in lost if p in records and p not in args.allow_removed)

    print('%s: baseline %d permissions, this build %d' % (args.label, len(old), len(new)))
    if added:
        print('  gained: ' + ', '.join(added))
    if allowed:
        print('  dropped on purpose: ' + ', '.join(allowed))
    for p in recorded:
        commit, reason = records[p]
        print('  removed on purpose in %s: %s' % (commit, p))
        print('    why: %s' % reason)
    if removed:
        print('  LOST: ' + ', '.join(removed))
        print('FAIL: %s would install as an update and silently lose the permissions above.'
              % args.label)
        for p in removed:
            print('      %s has no recorded reason. A permission leaving the manifest is a decision,' % p)
        print('      so it belongs in the expected list as a "# note: removed <perm> <commit> <why>"')
        print('      line (%s), or in --allow-removed when the baseline is a different edition.'
              % (args.removals or 'no --removals file was given'))
        return 1
    print('  no permission lost without a recorded reason')
    return 0


if __name__ == '__main__':
    sys.exit(main())
