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
