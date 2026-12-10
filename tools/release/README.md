# Release checks

Small programs that run against the files we publish, not against the source that produced them.

## `manifest-drift.py`

Compares the permissions in a new APK with the permissions in the last shipped one and fails the build when the new
one can do less. An update that drops a permission installs cleanly and the capability is simply gone, so nothing else
would notice. Additions are printed and never fail.

## Checking an APK's manifest

Two things to know before writing any check against an APK.

**Never grep the APK as text.** The binary `AndroidManifest.xml` keeps its strings in a pool that is UTF-16LE, so a
search for a component name in the raw bytes comes back empty for a manifest that declares it. This happened: a check
reported the home-screen alias missing from a shipped build that had it, and the only reason it was caught is that the
same manifest was then parsed properly. A text search also cannot tell a declared component from a string that happens
to appear somewhere else in the file.

**Parse it, or ask aapt.** In CI use `aapt2 dump permissions <apk>` (what `manifest-drift.py` does). Locally,
`pyaxmlparser` reads the binary manifest and the dex:

```python
from pyaxmlparser import APK
a = APK('REDLINE-android.apk')
print(a.package, a.version_name, a.version_code, a.get_permissions(), a.get_services(), a.get_activities())
```

`a.get_activities()` does not list `activity-alias` entries, so a component declared that way looks absent. Dump the
whole manifest with `pyaxmlparser.axmlprinter.AXMLPrinter` when the question is about an alias.

The dex is a different matter: class and method names are stored as MUTF-8, so an ASCII class name does appear
literally. Searching the dex for a class name is a valid way to prove a class is not in the artifact, and it is how the
notification listener removal was verified after the manifest check.

## What a check must not do

The canonical list of these rules is aethongroup/aethon-desktop, tools/release/gate/README.md, section 5, "A path
one step writes and another reads is a contract". A rule added there applies to the checks in this directory too;
the shapes below are the ones that bit in this tree, kept next to the scripts they describe.

Three ways a check can report red about the app when the app is right. Each one happened on 10 Dec, in one night.

**Do not judge a path nobody promised.** `android/e2e/perms.sh` files its frames in `out/perms` because the release
lane reads that path (`evidence.sh perms out/perms`), while the capture lane's frame check looks at `out/*.png`. Both
lanes followed their own convention and the join between them printed "the capture produced no PNG" next to eight
PNGs. A check that reads across a boundary states the path once, in one place both sides read, or it asserts nothing.

**Do not grep for the sentence that denies the thing.** A check failed on "the monitor still shows a CPU load row"
because the Processor card's foot line reads "CPU load · CPU clock · Hidden by Android" - the sentence saying there is
no such row. Match a row's value or its bounds, not the first occurrence of its label anywhere on screen.

**A dump holds what is on screen.** `uiautomator dump` returns the visible window, not the whole scroll view. A check
that requires six cards in one dump fails on the four below the fold, and a tap on a node found in a dump can still
land outside the screen: ask whether the node's centre is inside the screen before tapping it (`row_visible` in
`perms.sh`). Scroll to the thing, then assert on it.

And the note that follows an assertion belongs inside the branch that passed. A `fail` that does not stop the script
will print its own contradiction one line later, which is how a log came to say "all six cards are on the monitor"
directly under the failure saying they were not.
