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

## The instrument has to answer the question it was asked

A gate is only as good as its fake. The offline engine tests replace `nvidia-smi` with a stub, and until 30 Dec that
stub answered every `--query-gpu` with one hard-coded line:

```
if (args[0].startsWith('--query-gpu')) return cb(null, 'Fake RTX, 150.00, 320.00, 300.00\n', '');
```

For a year of runs that was fine, because the only question asked was "what is this card's range". Then the power limit
gained a read-back - write it, ask the card what it holds, compare - and the same stub answered the read-back with the
range line. The read-back parsed it as a limit, or failed on it, and either way the test proved nothing about the
read-back while still passing or failing for the wrong reason.

**The rule:** a stub that ignores its input certifies whatever the code does with that input. When a function starts
asking a new question, the stub has to learn the difference between the questions, or the new branch is untested no
matter what the run says.

The stub now answers `power.limit`, `clocks.gr` and the range query separately, tracks what was written with `-pl`, and
can be told to make the card hold something else - which is the case the read-back exists for, and now the case the
test asserts.
