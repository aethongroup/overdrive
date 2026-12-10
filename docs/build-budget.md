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

## Measured 2026-12-10: where the minutes actually go, and the decision not to batch the gates

Counted from the Actions API for runs created 1-10 Dec 2026: **640 runs, 3,260 wall-clock minutes**, across 36
workflow files. Wall-clock is not billed minutes (billing rounds up per job and applies the runner factor), so read
these as a shape, not a bill.

**Triggers: 288 push, 352 workflow_dispatch, 0 schedule.** There is no scheduled workflow in this repository. Only
three workflows fire on push: `build.yml` (no paths filter, 175 runs / 588 min), `i18n-gate.yml` and `palette.yml`
(both already path-filtered, 59 runs / 17 min and 29 runs / 4 min). Nothing here dispatches another workflow:
`gh workflow run` appears in no live workflow, only in `.github/workflows-archive/`. All 640 runs are attributed to
the `aethongroup` account, so the dispatches are people, not a chain.

**The obvious fix does not work, and this is the point of writing it down.** The natural conclusion is that
`build.yml` rebuilds on pushes that do not concern it, and a paths filter would fix it. Measured instead of assumed:
between the first and last of those 175 push runs, 378 commits changed 251 files under `android/`, 45 under
`.github/`, and three root documents. The pushes are Android changes, which is what `build.yml` tests. A paths filter
would remove almost nothing and would go quiet instead of red the first time it drifted.

**What is actually removable, counted:** about 1 run/day of same-commit reruns (175 build runs on 168 commits, 39
emulator runs on 38); about 1.5 runs/day of a gate fired at a platform the commit did not touch (8 runs sampled from
each of four heavy gates, 1 in 8 touched nothing in the gate's subject); about 2 runs/day from gates stacked on one
commit (the emulator family is 129 runs on 107 commits, ten commits carrying 2-8 gates; the Windows family 131 on 96,
twenty-five carrying 2-4). Total **~4-5 runs and ~35-40 minutes a day against an average of 326 minutes a day: about
12%.**

**Decision: the gates stay per-commit.** 12% of the minutes is not worth trading per-commit assurance on a Windows
installer and on first-screen behaviour, which are exactly the things that only fail on the commit that broke them.
The 14.5-minute `OVERDRIVE builds` run and the ~10-minute emulator gates are deliberate work, not a misconfiguration,
and batching them per merge would be a change of assurance level, not a saving. Do not relitigate this without a new
measurement.

**What was taken instead: one run per ref.** All 36 workflows now carry `concurrency` keyed on workflow plus ref.
`build.yml`, `i18n-gate.yml` and `palette.yml` cancel a superseded run, because a push never publishes. The other 33
publish evidence or handoff releases with `contents: write`, and there a cancel mid-publish leaves a partial release,
so they are set to `cancel-in-progress: false`: a second run waits its turn instead of overlapping the first. That
also stops two dispatches racing on the same evidence tag, which is the failure this is really for.
