# The safe area: nothing under the status bar, nothing clipped by the bars

The rule, from the user at 02:31: in every program, nothing is drawn under the phone's status bar and nothing is
clipped by the navigation or gesture bar.

The app asks for edge to edge on purpose, so the dark `#0E0E10` background fills the whole screen including the area
the bars sit on. What must not go under a bar is content. So the window is edge to edge and the content view carries
the insets as padding.

## What the Android wrapper does

`MainActivity` sets `decorFitsSystemWindows(false)` (API 30+) or the layout flags for older releases, asks for
`LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES`, and pads the `ScrollView` that holds the whole content tree in an
`OnApplyWindowInsetsListener`:

| edge | padding |
| --- | --- |
| top | `max(cutout.top, systemBars.top)` |
| left | `max(cutout.left, systemBars.left)` |
| right | `max(cutout.right, systemBars.right)` |
| bottom | `max(ime.bottom, navigationBars.bottom, systemGestures.bottom)` |

The bars' own side insets are kept alongside the cutout's because held sideways the navigation bar is on a side, and
the cutout alone would leave the content under it.

The floating overlay (`OverlayService`) is a window with `FLAG_LAYOUT_NO_LIMITS`, and it is dragged anywhere. After it
is placed, during every drag and after a rotation its position is pulled back inside the screen and its offset is never
allowed to go negative.

`getWindowVisibleDisplayFrame` is the obvious source for the safe frame and it is the wrong one here: on
`TYPE_APPLICATION_OVERLAY` with `FLAG_LAYOUT_NO_LIMITS` it answers with the invalid rect (`-100000` to `100000`), so a
clamp written against it does nothing while looking like it works. The first version of this did exactly that, and the
run's own log showed the four meaningless numbers. What actually keeps the panel out from under the status bar is the
window's own origin, which on the measured emulator image sits at screen y=128, the bottom edge of the status bar,
together with the never-negative offset.

## The line the gate asserts

One line per distinct insets state, in raw pixels, at tag `REDLINE-INSETS`:

```
insets status=<bool> nav=<bool> ime=<n> navBottom=<n> gesture=<n> cutoutTop=<n> cutoutLeft=<n> cutoutRight=<n> padBottom=<n>
```

`status` and `nav` are whether the status bar and the navigation bar are visible; `ime`, `navBottom`, `gesture`,
`cutoutTop`, `cutoutLeft` and `cutoutRight` are the insets the system reported; `padBottom` is what the content was
actually padded by, which must equal `max(ime, navBottom, gesture)`.

The overlay logs its own line at tag `REDLINE-OVERLAY` when a drag ends: `overlay x=<n> y=<n> frameLeft=<n>
frameTop=<n> screenH=<n>`, where x and y are the panel's position on screen, frameLeft and frameTop are where the
window's own origin sits on screen, and screenH is the display height. The claim to check is `y >= frameTop`: the panel
never starts above the line its own window starts at. The e2e run reads that comparison back and writes the verdict
next to the pictures, and the pictures are still the evidence.

`android/e2e/safearea.sh` launches the app on an emulator, photographs the top and the bottom upright and sideways,
pushes the overlay into the corner, and copies these lines into `out/` next to `wm density`, which is what turns the
pixels into dp. The pictures are the evidence; a green run is not.
