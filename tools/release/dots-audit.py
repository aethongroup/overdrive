#!/usr/bin/env python3
"""Judge REDLINE's window controls from the app's own measurement of them.

tools/release/dots-audit.sh launches the packaged app with REDLINE_DOTS_PROBE=1. The app prints four lines: DOTS_EN
and DOTS_AR (the three dots' geometry, shape, colour, order and drag regions in each language), DOTS_BTN (what each
dot did to the real window) and DOTS_DONE. This script reads those lines and fails unless every invariant holds:

  three dots, square, round, on one line, close outermost, physically on the left even in Arabic, no glyph inside,
  labelled for a screen reader, the bar dragging the window and the dots not, and all three dots doing their job.

--self-test mutates a known-good measurement one field at a time and fails unless every mutation is caught. It runs
on every gate run, because a check that cannot fail is the bug this project keeps meeting: a gate that prints a fact
is not a gate.
"""

import argparse
import copy
import json
import sys

IDS = ["wcClose", "wcMin", "wcMax"]
MIN_PX, MAX_PX = 10, 16


def parse(log_text):
    found = {"EN": None, "AR": None, "BTN": None, "DONE": False}
    for raw in log_text.splitlines():
        line = raw.strip()
        for tag in ("EN", "AR", "BTN"):
            prefix = "DOTS_" + tag + " "
            if line.startswith(prefix):
                try:
                    found[tag] = json.loads(line[len(prefix):])
                except json.JSONDecodeError:
                    found[tag] = {"_unparsable": line[len(prefix):]}
        if line.startswith("DOTS_DONE"):
            found["DONE"] = True
    return found["EN"], found["AR"], found["BTN"], found["DONE"]


def checks(env, ar, btn, done):
    """Every invariant the window controls must satisfy. Returns [(name, ok, detail)]."""
    out = []

    def chk(name, ok, detail):
        out.append((name, bool(ok), str(detail)))

    chk("probe finished (DOTS_DONE)", done, "done marker " + ("present" if done else "missing"))
    if env is None or ar is None or btn is None:
        chk("all three probe lines present", False,
            "EN %s, AR %s, BTN %s" % (env is not None, ar is not None, btn is not None))
        return out

    for tag, d in (("english", env), ("arabic", ar)):
        dots = d.get("dots") or []
        ids = [x.get("id") for x in dots]
        xs = [x.get("x") for x in dots]
        ys = [x.get("y") for x in dots]
        viewport = d.get("viewport") or 0
        chk("%s: three dots" % tag, len(dots) == 3, "%d dot(s): %s" % (len(dots), ids))
        chk("%s: order close, min, max" % tag, ids == IDS, str(ids))
        chk("%s: square" % tag, dots and all(x.get("w") == x.get("h") for x in dots),
            " ".join("%sx%s" % (x.get("w"), x.get("h")) for x in dots))
        chk("%s: dot size in %d..%d px" % (tag, MIN_PX, MAX_PX),
            dots and all(MIN_PX <= (x.get("w") or 0) <= MAX_PX for x in dots),
            str([x.get("w") for x in dots]))
        chk("%s: round" % tag, dots and all(x.get("radius") == "50%" for x in dots),
            str([x.get("radius") for x in dots]))
        chk("%s: on one line" % tag, dots and len(set(ys)) == 1, str(ys))
        chk("%s: left to right, close first" % tag,
            dots and len(set(xs)) == len(xs) and xs == sorted(xs), str(xs))
        chk("%s: physically in the left half" % tag,
            dots and viewport > 0 and all(x.get("x", 0) + x.get("w", 0) <= viewport / 2 for x in dots),
            "viewport %s, right edge %s" % (viewport, [x.get("x", 0) + x.get("w", 0) for x in dots]))
        chk("%s: no glyph inside a dot" % tag, dots and all(not (x.get("text") or "").strip() for x in dots),
            str([x.get("text") for x in dots]))
        chk("%s: labelled for a screen reader" % tag,
            dots and all((x.get("label") or "").strip() for x in dots), str([x.get("label") for x in dots]))
        chk("%s: the bar drags the window, the dots do not" % tag,
            d.get("tbRegion") == "drag" and d.get("groupRegion") == "no-drag",
            "bar %r, group %r" % (d.get("tbRegion"), d.get("groupRegion")))

    env_boxes = [(x.get("x"), x.get("y"), x.get("w"), x.get("h")) for x in env.get("dots") or []]
    ar_boxes = [(x.get("x"), x.get("y"), x.get("w"), x.get("h")) for x in ar.get("dots") or []]
    chk("arabic is right to left", ar.get("dir") == "rtl", str(ar.get("dir")))
    chk("arabic does not move the dots", env_boxes == ar_boxes,
        "english %s, arabic %s" % (env_boxes, ar_boxes))
    chk("arabic labels are translated",
        [x.get("label") for x in ar.get("dots") or []] != [x.get("label") for x in env.get("dots") or []],
        str([x.get("label") for x in ar.get("dots") or []]))

    steps = {s.get("click"): s for s in btn.get("steps") or []}
    calls = btn.get("calls") or []
    chk("clicks reach the app's own window methods",
        all(name in calls for name in ("maximize", "minimize", "close")), str(calls))
    chk("maximise works", steps.get("wcMax", {}).get("maximized") is True, str(steps.get("wcMax")))
    chk("maximise toggles back", steps.get("wcMax again", {}).get("maximized") is False, str(steps.get("wcMax again")))
    chk("minimise works", steps.get("wcMin", {}).get("minimized") is True, str(steps.get("wcMin")))
    close = steps.get("wcClose", {})
    chk("close hides the window", close.get("visibleAfter") is False, str(close))
    chk("close keeps the app alive in the tray", close.get("destroyed") is False, str(close))
    chk("the tray brings the window back", (btn.get("trayReopen") or {}).get("visible") is True,
        str(btn.get("trayReopen")))
    return out


def good():
    """A measurement that must pass, used only to prove the checks can fail."""
    def dots(labels):
        return [
            {"id": "wcClose", "label": labels[0], "x": 26, "y": 22, "w": 12, "h": 12,
             "radius": "50%", "bg": "rgb(255, 95, 87)", "text": "", "region": "none"},
            {"id": "wcMin", "label": labels[1], "x": 46, "y": 22, "w": 12, "h": 12,
             "radius": "50%", "bg": "rgb(254, 188, 46)", "text": "", "region": "none"},
            {"id": "wcMax", "label": labels[2], "x": 66, "y": 22, "w": 12, "h": 12,
             "radius": "50%", "bg": "rgb(40, 200, 64)", "text": "", "region": "none"},
        ]

    env = {"lang": "en", "dir": "ltr", "viewport": 1180, "tb": {"x": 0, "w": 1180},
           "tbRegion": "drag", "groupRegion": "no-drag", "dots": dots(["Close", "Minimize", "Maximize"])}
    ar = {"lang": "ar", "dir": "rtl", "viewport": 1180, "tb": {"x": 0, "w": 1180},
          "tbRegion": "drag", "groupRegion": "no-drag",
          "dots": dots(["\u0625\u063a\u0644\u0627\u0642", "\u062a\u0635\u063a\u064a\u0631", "\u062a\u0643\u0628\u064a\u0631"])}
    btn = {"steps": [{"click": "wcMax", "maximized": True},
                     {"click": "wcMax again", "maximized": False},
                     {"click": "wcMin", "minimized": True},
                     {"click": "wcClose", "visibleAfter": False, "destroyed": False}],
           "calls": ["maximize", "unmaximize", "minimize", "restore", "close"],
           "trayReopen": {"visible": True, "destroyed": False}}
    return env, ar, btn, True


def mutations():
    """One way to break the window controls, each of which the checks must catch."""
    def m(name, apply):
        return (name, apply)

    def drop_dot(env, ar, btn, done):
        env["dots"].pop()
        ar["dots"].pop()
        return env, ar, btn, done

    def square_corner(env, ar, btn, done):
        env["dots"][0]["radius"] = "0%"
        ar["dots"][0]["radius"] = "0%"
        return env, ar, btn, done

    def middle_dot_low(env, ar, btn, done):
        env["dots"][1]["y"] = 26
        ar["dots"][1]["y"] = 26
        return env, ar, btn, done

    def out_of_order(env, ar, btn, done):
        for d in (env, ar):
            d["dots"][0], d["dots"][2] = d["dots"][2], d["dots"][0]
        return env, ar, btn, done

    def dots_on_the_right(env, ar, btn, done):
        for d in (env, ar):
            for i, dot in enumerate(d["dots"]):
                dot["x"] = 1080 + i * 20
        return env, ar, btn, done

    def glyph_inside(env, ar, btn, done):
        env["dots"][0]["text"] = "\u00d7"
        ar["dots"][0]["text"] = "\u00d7"
        return env, ar, btn, done

    def arabic_shifted(env, ar, btn, done):
        for dot in ar["dots"]:
            dot["x"] += 20
        return env, ar, btn, done

    def arabic_not_translated(env, ar, btn, done):
        ar["dots"] = copy.deepcopy(env["dots"])
        return env, ar, btn, done

    def bar_not_draggable(env, ar, btn, done):
        env["tbRegion"] = "no-drag"
        ar["tbRegion"] = "no-drag"
        return env, ar, btn, done

    def maximise_dead(env, ar, btn, done):
        btn["steps"][0]["maximized"] = False
        return env, ar, btn, done

    def minimise_dead(env, ar, btn, done):
        btn["steps"][2]["minimized"] = False
        return env, ar, btn, done

    def close_quits(env, ar, btn, done):
        btn["steps"][3]["destroyed"] = True
        return env, ar, btn, done

    def tray_does_not_reopen(env, ar, btn, done):
        btn["trayReopen"]["visible"] = False
        return env, ar, btn, done

    def click_never_reached_handler(env, ar, btn, done):
        btn["calls"] = []
        return env, ar, btn, done

    def no_done_marker(env, ar, btn, done):
        return env, ar, btn, False

    def stretched_dot(env, ar, btn, done):
        for d in (env, ar):
            d["dots"][2]["w"] = 40
        return env, ar, btn, done

    def missing_arabic(env, ar, btn, done):
        return env, None, btn, done

    return [
        m("a dot removed", drop_dot),
        m("a square dot", square_corner),
        m("one dot off the line", middle_dot_low),
        m("dots out of order", out_of_order),
        m("dots on the right in English", dots_on_the_right),
        m("a glyph inside a dot", glyph_inside),
        m("Arabic nudges the dots", arabic_shifted),
        m("Arabic labels not translated", arabic_not_translated),
        m("bar no longer drags the window", bar_not_draggable),
        m("maximise does nothing", maximise_dead),
        m("minimise does nothing", minimise_dead),
        m("close quits instead of hiding", close_quits),
        m("tray does not bring the window back", tray_does_not_reopen),
        m("click never reached the handler", click_never_reached_handler),
        m("probe never finished", no_done_marker),
        m("a dot stretched wide", stretched_dot),
        m("Arabic pass missing", missing_arabic),
    ]


def self_test():
    env, ar, btn, done = good()
    results = checks(env, ar, btn, done)
    failures = [r for r in results if not r[1]]
    if failures:
        print("SELF-TEST BROKEN: the known-good measurement fails the gate:")
        for name, _ok, detail in failures:
            print("  FAIL %s (%s)" % (name, detail))
        return 1
    print("self-test: known-good measurement passes all %d checks" % len(results))
    bad = 0
    for name, apply in mutations():
        e, a, b, d = copy.deepcopy((env, ar, btn, done))
        e, a, b, d = apply(e, a, b, d)
        caught = [r[0] for r in checks(e, a, b, d) if not r[1]]
        if not caught:
            print("SELF-TEST BROKEN: mutation not caught: %s" % name)
            bad += 1
        else:
            print("self-test: caught %-38s by %s" % (name, caught[0]))
    if bad:
        return 1
    print("self-test: all %d mutations caught" % len(mutations()))
    return 0


def main():
    ap = argparse.ArgumentParser(description="Judge REDLINE's window controls from the probe's measurement.")
    ap.add_argument("--log", help="file holding the probe's stdout (DOTS_EN/AR/BTN/DONE lines)")
    ap.add_argument("--self-test", action="store_true", help="prove every check can still fail")
    args = ap.parse_args()
    if args.self_test:
        rc = self_test()
        if rc or not args.log:
            return rc
    if not args.log:
        ap.error("--log is required (or pass --self-test alone)")
    try:
        text = open(args.log, encoding="utf-8", errors="replace").read()
    except OSError as exc:
        print("FAIL cannot read the probe log: %s" % exc)
        return 1
    env, ar, btn, done = parse(text)
    results = checks(env, ar, btn, done)
    for name, ok, detail in results:
        print("%s %s (%s)" % ("PASS" if ok else "FAIL", name, detail))
    failed = [r for r in results if not r[1]]
    print("%d checks, %d failed" % (len(results), len(failed)))
    if failed:
        print("the window controls are wrong in the build that produced this log")
        return 1
    print("the window controls are right in the build that produced this log")
    return 0


if __name__ == "__main__":
    sys.exit(main())
