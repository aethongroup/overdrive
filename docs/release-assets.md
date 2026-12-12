# Release assets: a name is not a signature

A file called `...-release.apk` is a claim, not a fact. The only thing that says whether an APK can update an
installed app is its signing certificate, and it has to be read out of the file before anyone is handed it.

## What is in the repository's releases today

- `v0.8.41` and the tagged releases before it: built and signed by `build.yml` in this repository with the release
  key. The APK is signed by `CN=OVERDRIVE, O=AETHON Technology Group`, certificate SHA-256
  `df32fe6f…c492`. This is the certificate on people's phones.
- `ci-evidence-*`: evidence bundles written by the capture lanes. They carry pictures, dumps and the APKs those
  runs built, so a red or green claim can be checked against the bytes it was made from.

## The subject on that certificate is wrong, and it must be fixed at the next rotation, not before

`CN=OVERDRIVE, O=AETHON Technology Group` names a retired product and a retired company name, on the app people know
as REDLINE. A signer can appear in an install dialog and in Android's own app info, so this is visible, not internal.

It cannot be fixed now. The subject is part of the certificate, so changing it means a new key, and a new key means
every existing install needs an uninstall first - the exact price that was already paid once for this one. That price
is paid once per key, not once per release.

So: the next time this key is rotated for any reason, the replacement is generated with `CN=REDLINE, O=DATUM` (or
whatever the product and company names are on that day), and the rotation carries the subject fix with it. Until then
the fingerprint above is the one to check against, and a file that does not carry it is never handed to a person.

## The trap

The 9 Dec evidence releases contain `locale-REDLINE-android-0.8.42-release.apk` (release `ci-evidence-48329032803`)
and `startseq-apk_REDLINE-android-0.8.42-release.apk` (`ci-evidence-48326526726`). Both names say release. Both are
signed `CN=Android Debug`, certificate SHA-256 `b669315d…405f`.

The capture lane builds `assembleDebug` and signs nothing; its workflow header says so. An APK signed by the debug
key cannot install over a release-signed app: Android refuses the update with a signature mismatch, so the person
either gets nothing or, if they uninstall first, loses their saved settings. Handing one to him because its file
name says release is the exact mistake this note exists to prevent.

## The check, before any APK leaves the building

```
"$ANDROID_HOME"/build-tools/34.0.0/apksigner verify --print-certs path/to/app.apk
```

- The certificate must be `CN=OVERDRIVE` / `df32fe6f…c492`, the one already installed.
- Any other signer means the file is for testing only and is never sent to a person.
- `aapt2 dump badging` gives the version and code next to it, because a file can also be right about the key and
  wrong about the version.

## Why the real lane is not producing one

`build.yml`'s android job decodes `ANDROID_KEYSTORE_B64` into `overdrive.jks` and signs with alias `overdrive`,
v1+v2+v3, and refuses a release tag that arrives without it. That job needs a runner, and since 9 Dec 16:49 the
account's private Actions minutes are refused at job start: "The job was not started because recent account
payments have failed or your spending limit needs to be increased." The capture lane keeps working because it
lives in the public repository and runs on public minutes; it builds debug and signs nothing, which is why every
APK it produces is named with its capture and not with a version.
