# What a build costs, and what to do when the minutes run low

The repository is private, so Actions minutes are metered. Public repositories are unlimited and private ones are not,
and the account has no card: when the allowance runs out the builds stop, and they stop silently. That is the worst
failure we have, because nobody notices until a release does not happen.

## The numbers

- **A full release build costs about 49 billed minutes.** Measured on run 47957579601 (0.8.38): 11.7 minutes of wall
  clock, but macOS bills ten times (3.9 min x10 = 39), Windows twice (2.0 x2 = 4), and the Ubuntu jobs 5.7.
- **An iteration build costs about 5 billed minutes.** Linux, web and Android are all 1x Ubuntu runners: 2.9 + 0.9 +
  1.4.
- **The allowance is 2,000 minutes a month** on the free private tier, so about **40 full release builds or 380
  iteration builds**. The metered count starts at 01:49:45Z on 2026-12-08, the moment the repository became private;
  runs before that billed nothing and are recorded that way in `tools/ci/billing-started.json`.

## What runs when

- **Push to main**: `budget`, then Linux, web and Android. Windows and macOS are skipped on purpose.
- **A release tag**: everything, including Windows and macOS, then the release job.
- Publishing is still deliberate: create the tag, then dispatch this workflow on that tag ref.

Nobody needs a Windows installer for a commit that changes a label, and that is the whole reason for the split.

## The guard

`tools/ci/minutes.py` runs first on every build. It works the number out from the runs themselves - each job's wall
clock times its runner's factor - because the billing endpoint needs the `user` scope this token does not have.

- On a release tag it **refuses to start** when fewer than 900 minutes are left, and also when it cannot read the
  number at all. A release does not run blind.
- On an ordinary push it prints the same numbers and carries on.

If the account ever moves off the 2,000-minute tier, change `ALLOWANCE` at the top of that file; the threshold is
`THRESHOLD` beside it.

## When the guard fires

Do not raise the threshold and do not re-run. Either wait for the month to reset, or spend the minutes on a release
only: tag, dispatch, and nothing else until the release is out.

## Where the files people download live

`aethongroup/redline-downloads` is public and holds nothing but the built files. The source stays private. The
download cards on the site and the page's version line both read that repository, and the release job mirrors every
release there and diffs the published list against what the build produced.
