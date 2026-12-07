# The opening screen: what a person sees, and what may not be in front of it

This is the note the start sequence exists to enforce. It records what was measured, so the next person does not
try a fourth version of the same idea.

## The rule

The app appears when its first frame is painted, and that first frame already has the mark on it. Nothing is shown
before that frame exists.

A dark rectangle is worse than a second of nothing. Nothing is not what a person sees: a black window reads as an
app that broke. A window that appears a moment later reads as an app that started.

## Why a second window cannot fix it

The mark cannot appear on screen before the window that draws it has painted its own content. Every variant of "put
the mark up first in a second window" therefore has only two outcomes: the window is shown before its content
paints, and it is a dark rectangle; or it is shown after, and it arrives no earlier than the app would have.

Measured on the Windows start sequence, three ways, three different failures:

| Variant | Result |
| --- | --- |
| Window created `show: false`, shown on `ready-to-show` (0.8.19) | The window never paints while hidden, so `ready-to-show` never fires and the splash never appears at all. It also delayed the main window's first paint from about 0.7 s to 3.0 s. |
| Window created shown at `opacity: 0`, revealed after two renderer frames (0.8.20) | A window at zero opacity is not composited, so its renderer produces no frames; the reveal fell through to a timer and put an unpainted window on screen. 1.2 s of dark, worse than 0.8.18's 0.3 s. |
| Window created shown immediately (0.8.18) | 0.3 s of dark rectangle before the mark appeared. |

The main window's own first frame already contains the mark, because it is shown on `ready-to-show` and the opening
screen is part of that first painted frame. That is the whole mechanism, and it needs no second window.

If the shell ever has to paint the mark itself, it has to be drawn natively, not by a page. A page in a new window
cannot be trusted to have painted before that window is visible.

## What the start sequence checks

- The first frame in which a window exists already has the mark, at the size and place the opening screen uses.
- No frame anywhere shows a window with nothing in it.
- The opening screen leaves when the app's content has painted, and always by 2.5 s.
- The frame in which the opening screen is gone has the app's own chrome in it. "The overlay is gone" is not "the app
  is up".

## The mark on the overlay itself

The overlay's mark is a CSS background that starts as an inline base64 thumbnail in the file itself, so the first
painted frame contains a mark with no fetch and no decode race. The full image swaps in when it loads. Any future
change must keep a mark in the first frame: an overlay that is up with nothing on it is the same fault as a black
window, by a different route.

## The mark is embedded, and nothing may fetch it

The opening screen's mark is one constant in `web/redline-open.js`, generated from `web/redline-mark.svg` by
`tools/make-open-mark.py`. It is a data URI in the file, not a path, and no page passes a mark to `play()`: the
page's only attribute is `data-bg`.

Why: the first frame the window paints has to draw the mark itself. Anything fetched is not there yet on the
first frame, and the old shape - the page passed `data-mark="redline-mark.png"` - made the overlay draw a
4,718-byte webp thumbnail first and swap to the 18,649-byte file when the fetch landed, at about 1.75x upscale
on a 720-high window. That is a mark that arrives soft and sharpens on every open, and a fetch on the first
frame of a local page.

PRISM had the same fault in a worse form: its overlay fetched its mark on every launch and the embedded copy it
already had was unreachable, so every fix to the embedded mark was dead code. The lesson is the call site, not
the mechanism: if a fix changes nothing, check what the caller passes before checking what the callee does.

So `test/open-mark-embedded.js` (in `npm run test:offline`) fails the build if a page passes `data-mark`, if any
call site hands `play()` a mark, if the script creates an `Image` or names a mark file, if the embedded constant
does not decode to `web/redline-mark.svg`, or if the two copies of the opening script differ. `play()` throws on a
mark path rather than ignoring it: a silent fallback is where a fix goes to die.

## How long the mark stays

The rule on every program: the mark stays until the app has painted, and the ceiling is measured from the app's
own first paint, not from the overlay's start. A cold launch that takes 3.5 s keeps its mark for 3.5 s - the mark
is the thing telling the person the app is coming, and a blank fill tells them it is broken.

Three numbers, and they are not the same number:
- floor 0.65 s - the mark never flashes, even when the app paints immediately.
- settle 2.5 s - past this the motion stops and the mark stays put. A mark still animating at four seconds looks
  stuck; a mark that has settled looks patient.
- backstop 8 s from the overlay starting - the last resort for a page that never paints. It is not pacing.

A mark is never faded to nothing and then left holding an empty dark view while it waits for the app: that is the
black rectangle the screen exists to prevent, drawn by the screen itself.

## The hide may not depend on a frame

Measured on 0.8.24, both launches, Windows, run 47751617188. The mark's leave was decided inside the frame loop. On
the cold launch the app reported itself up at 3124 ms and the frame loop had already stopped: the overlay's own clock
read 1031 ms at the at-show probe, 1062 ms two seconds later, and 1062 ms again four seconds after that, while the
overlay was still in the document. The node came out late and the backstop was one long task away from taking it.

`requestAnimationFrame` is starved during a launch hand-off - on Android because the choreographer stops while the
WebView hands over, on Windows in the same window where the main thread is inside the i18n parse (a 768 ms long task
at 2344 ms in that run). Timers keep running through it. So:

- the leave is a timer, armed by the app's own up report, never a frame;
- `window.REDLINEAppUp` is polled every 100 ms as a second path, so a missed event still hides the mark;
- the frame loop draws the motion and counts itself into `PT.frames`; it decides nothing about hiding;
- the native Android `OpenView` does the same with a `Handler`; its `onDraw` decides nothing either.

`test/open-mark-hide.js` is the test that keeps this true: it runs the overlay with `requestAnimationFrame` returning
0 and never calling back, delivers the app's report from a timer at 1500 ms, and requires the mark gone by 2500 ms -
before the 3 s dead-page path could take the credit. It fails on 0.8.24 and passes on 0.8.25.

Checks a start-sequence run has to show: the mark is gone before the app's chrome, the mark did not hide before
the app painted, the app's paint came within the backstop, on a fast launch the mark lasted at least the floor, and
`PT.frames` is non-zero on a launch that painted normally - a zero there means the run cannot see whether the loop
was starved.
