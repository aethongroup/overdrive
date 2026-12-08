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
