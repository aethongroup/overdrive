#!/usr/bin/env python3
"""Fail the build when the manifest declares a permission that nothing ever asks for.

The user's report, 8 Dec: opening the app showed a list of the permissions it needs instead of Android's own prompts.
A declaration with no request is exactly what that looks like from inside the app - the manifest says the app will
ask, then nothing asks, and the only thing left to show a person is a row of text telling them where to go.

So this reads the two files that have to agree and fails on any disagreement:

  android/app/src/main/AndroidManifest.xml     what the app declares
  android/.../overdrive/Perms.kt               what the app asks for, in the order the first open asks it

  1. A declared permission that needs a decision from a person and is missing from Perms.ORDER fails the build,
     naming it: declared, never requested.
  2. A permission in Perms.ORDER that the manifest does not declare fails too: Android answers such a request with a
     refusal that cannot be undone, so the row would be a button that can only fail.
  3. A declared permission granted at install needs no prompt. Each one is written down here with the reason, so a
     new one cannot arrive unnoticed.
  4. The permissions removed because nothing used them must not come back. A monitor that asks for the camera, the
     microphone, SMS, contacts, the calendar, location, the media libraries, all-files access or installing packages
     is the app Play Protect blocked, and it is not this program.
  5. The first-open chain must be started from onCreate, and each permission that needs a prompt must also be asked
     from the action that needs it, not only from the rows in the Permissions tab.
  6. The instruction lines this change removed must not come back: the system's own request replaced them.

  python3 tools/release/permission-requests.py            # exit 1 on a disagreement
  python3 tools/release/permission-requests.py --verbose  # print every permission and how it is asked
"""
import argparse
import os
import re
import sys
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MANIFEST = os.path.join(ROOT, "android/app/src/main/AndroidManifest.xml")
PERMS_KT = os.path.join(ROOT, "android/app/src/main/java/group/aethon/overdrive/Perms.kt")
MAIN_KT = os.path.join(ROOT, "android/app/src/main/java/group/aethon/overdrive/MainActivity.kt")
ANDROID_SRC = os.path.join(ROOT, "android/app/src/main/java/group/aethon/overdrive")
UPDATER_KT = os.path.join(ANDROID_SRC, "Updater.kt")

ANDROID_NS = "{http://schemas.android.com/apk/res/android}"

# How Android actually asks for each permission that needs a decision. A wrong claim in Perms.kt fails here rather
# than on a phone: DIALOG means Android shows its own dialog, SCREEN means there is no in-app dialog and the only
# system UI is its own settings screen for that permission.
ASKED_HOW = {
    "android.permission.POST_NOTIFICATIONS": "DIALOG",
    "android.permission.SYSTEM_ALERT_WINDOW": "SCREEN",
    "android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS": "DIALOG",
    "android.permission.PACKAGE_USAGE_STATS": "SCREEN",
}

# Granted when the app is installed. There is no prompt for any of these, so there is nothing to ask and nothing to
# be missing; the reason is here so that a new one has to be added deliberately.
INSTALL_GRANTED = {
    "android.permission.FOREGROUND_SERVICE": "the overlay service is a foreground service; granted at install",
    "android.permission.FOREGROUND_SERVICE_SPECIAL_USE": "the special-use subtype of the same service; granted at install",
    "android.permission.ACCESS_NETWORK_STATE": "reading the connection state; granted at install",
    "android.permission.INTERNET": "the updater reads the fleet's release router to find a newer build, "
                                   "and downloads that build from the URL the feed names; granted at install",
}

# Removed on purpose: nothing in the program used them, and asking made an honest monitor look like a banking trojan.
BANNED = {
    "android.permission.CAMERA": "the app has no camera feature",
    "android.permission.RECORD_AUDIO": "the app records nothing",
    "android.permission.READ_SMS": "the app reads no messages",
    "android.permission.SEND_SMS": "the app sends no messages",
    "android.permission.READ_CONTACTS": "the app reads no contacts",
    "android.permission.READ_CALENDAR": "the app reads no calendar",
    "android.permission.ACCESS_FINE_LOCATION": "the app does not use location",
    "android.permission.ACCESS_COARSE_LOCATION": "the app does not use location",
    "android.permission.ACCESS_BACKGROUND_LOCATION": "the app does not use location",
    "android.permission.MANAGE_EXTERNAL_STORAGE": "storage readings need no permission at all",
    "android.permission.READ_EXTERNAL_STORAGE": "storage readings need no permission at all",
    "android.permission.WRITE_EXTERNAL_STORAGE": "the app writes only its own cache",
    "android.permission.READ_MEDIA_IMAGES": "the app opens no photos",
    "android.permission.READ_MEDIA_VIDEO": "the app opens no video",
    "android.permission.READ_MEDIA_AUDIO": "the app opens no audio",
    "android.permission.QUERY_ALL_PACKAGES": "the app asks the system for the foreground app instead",
    "android.permission.WRITE_SETTINGS": "the app changes no system settings",
    # Removed 8 Dec: a foreground service with FOREGROUND_SERVICE_SPECIAL_USE covers staying alive, and overlay plus
    # battery exemption plus usage stats is the combination Play Protect and OEM installers block at install.
    "android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS": "the overlay's foreground service covers staying alive",
}

# THE INSTALLER PERMISSION: A BAN THAT BECAME A CONDITION.
#
# It was banned outright on 2026-12-08 (5081d2a, "ask only for the permissions the app uses, so Play Protect stops
# blocking the install"): nothing in the program used it, and a monitor that asks to install packages is the shape Play
# Protect blocks. That judgement was right about the risk and wrong about the remedy once the app grew an updater that
# runs inside itself (7c780e2, "the app offers a newer version inside itself"). Self-updating from inside is a standing
# requirement, so the capability stays and the USE is what is constrained: this permission is allowed only while every
# piece of evidence below is present in Updater.kt. Delete any one of them and the ban is back, with the missing piece
# named - an exception that survives the removal of the check it was granted for is not a condition, it is a hole.
INSTALLER = "android.permission.REQUEST_INSTALL_PACKAGES"
INSTALLER_EVIDENCE = [
    ("the sha256 the feed named is compared with the file that came down, and a mismatch aborts",
     r"hex\.equals\(\s*r\.sha256\s*,\s*ignoreCase\s*=\s*true\s*\)"),
    ("the APK's signing certificate is compared with this app's own certificate",
     r"fun\s+sameSigner\s*\(\s*ctx:\s*Context\s*,\s*apk:\s*File\s*\)"),
    ("the handover refuses a file signed by anyone else",
     r"if\s*\(\s*!\s*sameSigner\s*\(\s*ctx\s*,\s*f\s*\)\s*\)"),
    ("the file is handed to Android's own installer, so the person still confirms it",
     r"application/vnd\.android\.package-archive"),
    ("the app checks whether the system will let it ask at all, and sends the person to the system screen",
     r"canRequestPackageInstalls\(\)"),
]
INSTALLER_HISTORY = ("banned 2026-12-08 in 5081d2a after Play Protect blocked the install; allowed 2026-12-26 for the "
                     "in-app updater added in 7c780e2, on the evidence above and nothing else")


def installer_missing(updater_src):
    """The evidence for the installer exception that Updater.kt does not carry."""
    return [what for what, pattern in INSTALLER_EVIDENCE if re.search(pattern, updater_src) is None]


# The words that replaced a request with an instruction. They must not come back: the app raises the system's own
# prompt now, and the only line it may add is the one on a permission Android has permanently refused.
FORBIDDEN_TEXT = [
    "Turn on 'Allow display over other apps'",
    "Find REDLINE in the list and turn on",
]


def body_of(src, signature):
    """The body of one function, brace-matched. Splitting on the next "override fun" is not enough: onCreate holds
    an anonymous listener with its own override in it, and that cut the body short in an earlier version of this
    gate, which then failed a file that was correct."""
    i = src.find(signature)
    if i < 0:
        return ""
    j = src.find("{", i)
    if j < 0:
        return ""
    depth = 0
    for k in range(j, len(src)):
        if src[k] == "{":
            depth += 1
        elif src[k] == "}":
            depth -= 1
            if depth == 0:
                return src[j:k + 1]
    return src[j:]


def declared():
    tree = ET.parse(MANIFEST)
    out = []
    for el in tree.getroot():
        if el.tag in ("uses-permission", "uses-permission-sdk-23"):
            name = el.get(ANDROID_NS + "name")
            if name:
                out.append(name)
    return out


def asks():
    """Every Ask(...) in Perms.kt: key, permission, how Android asks."""
    src = open(PERMS_KT, encoding="utf-8").read()
    found = re.findall(r'Ask\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*Prompt\.(\w+)', src)
    return [{"key": k, "permission": p, "prompt": pr} for k, p, pr in found]


def self_test():
    """The exception has to be a condition, so prove it stops covering a tree that stops being careful.

    Each case removes one piece of evidence from a real copy of Updater.kt and asserts the refusal names that piece.
    The last case is the ban itself: a tree with no verification path at all gets every piece named, which is the
    sentence the flat ban used to say in one word.
    """
    real = open(UPDATER_KT, encoding="utf-8").read()
    failures = []

    def ok(cond, msg):
        if not cond:
            failures.append(msg)

    ok(installer_missing(real) == [], "the tree's own Updater.kt does not satisfy the exception: %s" % installer_missing(real))

    no_cert = real.replace("fun sameSigner(ctx: Context, apk: File): Boolean {", "fun notSameSigner(ctx: Context, apk: File): Boolean {")
    missing = installer_missing(no_cert)
    ok(any("signing certificate" in m for m in missing), "a tree with no certificate comparison is still covered: %s" % missing)

    no_sha = real.replace("if (!hex.equals(r.sha256, ignoreCase = true)) {", "if (false) {")
    missing = installer_missing(no_sha)
    ok(any("sha256" in m for m in missing), "a tree that stopped comparing the sha256 is still covered: %s" % missing)

    no_handover = real.replace("application/vnd.android.package-archive", "text/plain")
    missing = installer_missing(no_handover)
    ok(any("Android's own installer" in m for m in missing), "a tree that stopped handing the file to the system installer is still covered: %s" % missing)

    # The answer is computed and then thrown away: the comparison call stays, the refusal goes. Written as a regex so
    # the case survives the body of that block being reformatted, which is what broke it the first time it was run.
    no_refusal = re.sub(r"if\s*\(\s*!\s*sameSigner\(ctx, f\)\s*\)\s*\{.*?\n        \}", "sameSigner(ctx, f)", real, flags=re.S)
    ok("sameSigner(ctx, f)" in no_refusal and "if (!sameSigner" not in no_refusal,
       "the fixture that drops the refusal did not change the tree it tests")
    missing = installer_missing(no_refusal)
    ok(any("signed by anyone else" in m for m in missing), "a tree that compares certificates and then ignores the answer is still covered: %s" % missing)

    empty = installer_missing("")
    ok(len(empty) == len(INSTALLER_EVIDENCE), "an app with no verification path is covered by the exception: %s" % empty)
    ok(INSTALLER not in BANNED, "the installer permission is still in the flat ban, so the exception is dead code")

    for perm, why in (("android.permission.CAMERA", "camera"), ("android.permission.MANAGE_EXTERNAL_STORAGE", "storage")):
        ok(perm in BANNED and why in BANNED[perm], "%s is no longer banned with its reason, so the exception widened the ban" % perm)

    if failures:
        for f in failures:
            print("FAIL self-test: " + f)
        return 1
    print("self-test PASS: the exception covers this tree and stops covering a tree that removed the sha256 "
          "comparison, the certificate comparison, the refusal, or the handover to Android's installer; an app with "
          "no verification path gets every piece named; the flat ban on the other permissions is unchanged")
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--verbose", action="store_true")
    ap.add_argument("--self-test", action="store_true", help="prove the installer exception refuses a tree that stopped verifying")
    args = ap.parse_args()
    if args.self_test:
        sys.exit(self_test())

    problems = []
    man = declared()
    order = asks()
    main_src = open(MAIN_KT, encoding="utf-8").read()

    if not order:
        problems.append("Perms.kt carries no Ask(...) entries: the app would ask for nothing at all")

    # 1 and 3: every declaration accounted for.
    asked = {a["permission"] for a in order}
    updater_src = open(UPDATER_KT, encoding="utf-8").read()
    for p in man:
        if p == INSTALLER:
            missing = installer_missing(updater_src)
            if missing:
                problems.append("%s is declared and the exception does not cover this tree: %s. It was %s. "
                                "Restore the evidence or take the permission out of the manifest."
                                % (p, "; ".join("missing: " + m for m in missing), INSTALLER_HISTORY))
            continue
        if p in BANNED:
            problems.append("%s is declared and must not be: %s" % (p, BANNED[p]))
        elif p in INSTALL_GRANTED:
            continue
        elif p in asked:
            continue
        else:
            problems.append("%s is declared in the manifest and nothing asks for it: it belongs in Perms.ORDER with "
                            "the way Android asks for it, or in INSTALL_GRANTED with the reason it needs no prompt" % p)

    # 2: every ask is declared.
    for a in order:
        if a["permission"] not in man:
            problems.append("%s is asked for in Perms.kt and is not declared in the manifest: Android refuses such a "
                            "request permanently" % a["permission"])

    # The claim about how Android asks must match the platform.
    for a in order:
        want = ASKED_HOW.get(a["permission"])
        if want is None:
            problems.append("%s is in Perms.ORDER but this gate does not know how Android asks for it; add it to "
                            "ASKED_HOW with DIALOG or SCREEN after checking" % a["permission"])
        elif want != a["prompt"]:
            problems.append("%s is marked %s in Perms.kt; Android asks for it with %s" % (a["permission"], a["prompt"], want))

    # 5: the chain runs on the first open, and each permission is also asked from the action that needs it.
    if main_src.count("startPermChain()") < 2:
        problems.append("startPermChain() is defined but never called: the first open would ask for nothing")
    if "startPermChain()" not in body_of(main_src, "override fun onCreate"):
        problems.append("onCreate does not start the permission chain: the first open would show the app and ask nothing")
    for a in order:
        if 'ask("%s")' % a["key"] not in main_src:
            problems.append("%s is only ever asked from the rows in the Permissions tab; the action that needs it "
                            "must ask for it too (ask(\"%s\"))" % (a["permission"], a["key"]))

    # 5b: a permission asked at the moment its feature is switched on, not on the first open. The overlay is the one
    # that matters: asking for it on the first open is what made the app look like something it is not, and the
    # switch that turns the overlay on is the first moment the permission means anything.
    perms_src = open(PERMS_KT, encoding="utf-8").read()
    chain_body = body_of(main_src, "private fun startPermChain")
    if "a.atStart" not in chain_body:
        problems.append("startPermChain queues every row in Perms.ORDER: a row marked atStart = false (the overlay) "
                        "must not be asked on the first open")
    overlay_at_start = re.search(r'Ask\(\s*"overlay".*?atStart\s*=\s*false', perms_src, re.S) is not None
    if not overlay_at_start:
        problems.append("the overlay row is not marked atStart = false: it must be asked when the overlay is "
                        "switched on, not on the first open")
    if 'ask("overlay")' not in body_of(main_src, "private fun startOverlay"):
        problems.append("startOverlay does not ask for the overlay: the switch that turns it on must raise the "
                        "system's own display-over-apps screen")

    # 5c: usage access is opt-in too, since 10 Dec. It was in the first-open chain until then, and it came out for
    # friction, not for Play Protect: Google's page for the "can request access to sensitive data" warning names
    # RECEIVE_SMS, READ_SMS, NOTIFICATION_LISTENER and ACCESSIBILITY, and this app declares none of the four, so usage
    # stats was never what that warning was about. The reading stays and asks on a tap on the Front app row.
    m = re.search(r'Ask\("usage".*?\)\s*\n', perms_src, re.S)
    usage_block = m.group(0) if m else ""
    if "atStart = false" not in usage_block:
        problems.append("the usage row is not marked atStart = false: it must be asked when the Front app row is "
                        "tapped, not on the first open, or a fresh install opens Android's usage-access screen")

    # 6: no instruction text in place of a request.
    for dirpath, _, files in os.walk(ANDROID_SRC):
        for f in files:
            # Tr.kt is the dictionary: it keeps the old translations of lines the code no longer says, and a
            # translation nobody prints is not an instruction on screen.
            if not f.endswith(".kt") or f == "Tr.kt":
                continue
            path = os.path.join(dirpath, f)
            src = open(path, encoding="utf-8").read()
            for t in FORBIDDEN_TEXT:
                if t in src:
                    problems.append("%s still carries the instruction text %r: the system's own prompt replaces it"
                                    % (os.path.relpath(path, ROOT), t))

    if args.verbose or problems:
        print("%-56s %-9s %s" % ("permission", "asks how", "where"))
        for a in order:
            print("%-56s %-9s %s" % (a["permission"], a["prompt"], 'ask("%s")' % a["key"]))
        for p in sorted(set(man) - asked):
            why = INSTALL_GRANTED.get(p, "UNACCOUNTED")
            print("%-56s %-9s %s" % (p, "-", why))

    for p in problems:
        print("FAIL: " + p, file=sys.stderr)
    if problems:
        print("\n%d problem(s): the manifest and the requests disagree." % len(problems), file=sys.stderr)
        return 1
    print("OK: every permission that needs a decision is asked for, from the first open and from the action that needs it")
    return 0


if __name__ == "__main__":
    sys.exit(main())
