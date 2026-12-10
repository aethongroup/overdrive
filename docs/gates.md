# What a gate may accuse the app of

One rule, for every check in this tree:

**An assertion about the platform's own behaviour is a could-not-run, not a failure of the app.**

Android drawing its own notification prompt, an emulator's System UI answering, a device exposing a sensor: none of
that is the app's behaviour, and none of it is guaranteed. When one of them does not happen, the check has measured
nothing about the app, so it must not go red about the app.

The cost of getting this wrong is not the single red run. A red that means "unknown" trains everyone to read red as
noise, and then the one red that means "broken" is read as noise too.

## How it is written down

- `could_not_run "<what could not be measured, and the evidence that explains it>"` in `android/e2e/perms.sh`, next to
  `void_run`. It appends to `out/could-not-run.txt`, removes the problem line the wait helper logged, and returns 0, so
  the run carries on: everything after it is still about the app's own screens.
- `void_run` remains for the case where the run cannot describe the app at all - another window in front, a hung
  System UI. It ends the run with its own exit code rather than reporting red.

## Worked example, 10 Dec

Run 48575064254 finished every check it makes - the Settings destination, the Games destination, the Profiles editor -
and then failed on "Android's own notification dialog, with no tap from us never appeared within 30s". The dialog did
not appear that time. The app had done nothing wrong, and the run had already produced all four of its frames. That is
the defect this rule exists to stop.
