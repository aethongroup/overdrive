#!/usr/bin/env python3
"""Report the Actions minutes a release build would spend, and refuse only when the number says so.

Public repositories get unlimited minutes; private ones are metered, and Windows runners bill double while macOS
bills ten times. The account has no card, so when the allowance runs out the builds stop - silently, which is the
worst failure we have, because nobody notices until a release does not happen.

A METER NEVER GATES A BUILD ON ITS OWN BLINDNESS. Two things follow, and both were measured the hard way:
  - on a PUBLIC repository there is nothing to meter. Standard runners are free there, so a number invented from a
    private-repo allowance would refuse a release for spending something it is not spending. This repository has
    been public since 2026-12-29; before that it was private, and on 2026-12-24 runs 51592480692 and 51594520644
    died at this job with GitHub's own sentence about payments while every leg was skipped - which is why REDLINE
    shipped Windows-only for nine days.
  - a number that cannot be read is NOT a refusal. It is printed as "not measured" and the build proceeds, because
    a build that refuses to run because it cannot afford to measure itself is worse than a build with no meter.

There is no billing endpoint this token can read (that needs the "user" scope), so the number is worked out from the
workflow runs themselves: every job's wall clock, multiplied by its runner's factor. Only runs created after the
moment the repository became private are counted, because runs on a public repository billed nothing.

  python3 tools/ci/minutes.py            # print the numbers
  python3 tools/ci/minutes.py --check    # exit 1 when the remaining minutes are below the threshold
"""
import argparse
import datetime
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
STARTED = os.path.join(HERE, "billing-started.json")
ALLOWANCE = 2000          # GitHub Free private-repository minutes per month
THRESHOLD = 900           # fail a release build below this many minutes left
FACTOR = {"ubuntu": 1, "windows": 2, "macos": 10}


def gh(path):
    p = subprocess.run(["gh", "api", path], capture_output=True, text=True)
    if p.returncode != 0:
        raise SystemExit("gh api %s failed: %s" % (path, (p.stderr or p.stdout)[:200]))
    return json.loads(p.stdout)


def repo():
    return os.environ.get("GITHUB_REPOSITORY", "aethongroup/overdrive")


def minutes_since(start):
    total, per_os, runs = 0.0, {}, 0
    page = 1
    while page <= 5:
        data = gh("/repos/%s/actions/runs?created=%s..%s&per_page=100&page=%d"
                  % (repo(), start, datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), page))
        runs_page = data.get("workflow_runs", [])
        if not runs_page:
            break
        for run in runs_page:
            jobs = gh("/repos/%s/actions/runs/%s/jobs?per_page=100" % (repo(), run["id"])).get("jobs", [])
            for j in jobs:
                if not j.get("started_at") or not j.get("completed_at"):
                    continue
                s = datetime.datetime.fromisoformat(j["started_at"].replace("Z", "+00:00"))
                e = datetime.datetime.fromisoformat(j["completed_at"].replace("Z", "+00:00"))
                m = (e - s).total_seconds() / 60
                labels = " ".join(j.get("labels", []))
                key = "macos" if "macos" in labels else "windows" if "windows" in labels else "ubuntu"
                per_os[key] = per_os.get(key, 0.0) + m
                total += m * FACTOR[key]
            runs += 1
        if len(runs_page) < 100:
            break
        page += 1
    return total, per_os, runs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()

    # WHICH QUESTION IS THIS REPOSITORY'S. Public: free standard runners, so no meter applies. A visibility we
    # cannot read is not evidence of a private repository - it is evidence of nothing, and it says so.
    try:
        visibility = gh("/repos/%s" % repo()).get("private")
    except SystemExit as e:
        print("::warning::cannot read whether %s is public (%s), so this run's minutes are not measured; the build "
              "proceeds, because a meter that cannot read its own subject must not refuse the build" % (repo(), e))
        return 0
    if visibility is False:
        print("minutes: %s is public, so standard-runner minutes are not metered here and there is nothing to spend"
              % repo())
        print("  the 2000-minute allowance and its floor apply to private repositories only; nothing was checked")
        return 0

    if not os.path.exists(STARTED):
        print("minutes: no billing-started.json, so no metered runs are known; treating usage as 0")
        start = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    else:
        start = json.load(open(STARTED, encoding="utf-8"))["started"]

    try:
        used, per_os, runs = minutes_since(start)
    except SystemExit as e:
        # Not being able to read the number is itself information, and it is not a refusal: this job used to fail a
        # release it could not measure, so a broken meter read as a budget verdict. It says so and the build runs.
        print("::warning::cannot read the Actions minutes (%s), so this run's spend is NOT MEASURED; the build "
              "proceeds" % e)
        return 0
    remaining = ALLOWANCE - used
    print("actions minutes: %.1f used across %d run(s) since %s, %.1f of %d left"
          % (used, runs, start, remaining, ALLOWANCE))
    print("  wall clock by runner: " + ", ".join("%s %.1f min x%d" % (k, v, FACTOR[k]) for k, v in sorted(per_os.items())))
    print("  a full Windows+macOS release build costs about 49 billed minutes; a Linux-only iteration build about 5")

    if args.check and remaining < THRESHOLD:
        print("::error::Actions minutes are down to %.0f, below the %d-minute floor. A build that runs out stops "
              "silently, so this release is refused before it spends the rest." % (remaining, THRESHOLD))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
