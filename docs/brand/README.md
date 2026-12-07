# REDLINE brand

Product: REDLINE. Parent company: DATUM. The company name never appears in code identifiers, only in visible copy.

## The mark

Two chevrons, hard edges, no stroke, no gradient, no rounding. Upper chevron `#FF8A1F`, lower chevron `#FF3B30`, on
`#0E0E10`. Ink 370 x 306 px in a 510 x 396 canvas.

## The vector, and how far it can be trusted

`web/redline-mark.svg` and `android/app/src/main/res/drawable/splash_mark_vector.xml` are the same geometry in two
formats. Both were **fitted to the shipped 510 x 396 render, not the design source**. There is no design source in the
project; the render is the only original we have.

- Method: each chevron's edges fitted by least squares to the render's edge pixels, then a search for the edge push
  that maximises agreement. No point was placed by eye.
- Agreement with the shipped render: **97.898%** (IoU 0.97898), 853 differing pixels out of 40,103 ink pixels.
- Every differing pixel is on an antialiased edge. The worst columns are the two end columns of the ink (x=70 and
  x=439), where the render's edge taper is sharpest.
- Fit residual: 0.288-0.289 px rms per edge, identical for both chevrons; both chevrons identical in slope (0.805) and
  vertical stroke (53.5 px).
- Rendering the SVG back through ImageMagick instead of a browser gives 97.954% (834 differing): the gap between those
  two numbers is the rasteriser, not the shape.

**Limits.** This is a fit to our own render, so it inherits that render's shape, including any error the original
export had. It is not the designer's curve, and 97.898% is agreement with our own render, not with an authoritative
source. Below roughly 40 px of ink the fit and the render visibly diverge at the tips: a least-squares fit cannot
recover sub-pixel tip geometry the render never recorded. Cite it as a working vector, never as the brand original.

## Where each one is used

| Surface | Mark |
| --- | --- |
| The page, the desktop window, the installer icon | the shipped render (PNG) |
| The Android launch surface | the vector, because the 288 dp icon slot wants ~460 px of ink on a 4x screen and the render tops out at 370 |

The vector exists for one job: a slot that needs more ink than the render has.

## The launch surface's size

Each program draws the mark at its own fraction of the screen's short side, and the launch surface uses that same
fraction so the hand-over cannot be seen as a step. REDLINE is **0.213 across** (0.296 of the short side for the whole
510 x 396 canvas, of which the ink is 0.723).

Mapped into the Android 12+ 288 dp starting-window canvas, 0.213 x 390 dp = 83 dp of ink, which is **0.29 of the
canvas**. A flat 0.40 was issued on 2026-12-07 and corrected the same night: 0.40 belongs to an app whose fraction is
0.296, and REDLINE's is 0.213. Do not carry 0.40 to another product.

## The Android starting window, and why our drawable is not the portfolio one

The pre-Android-12 starting window is drawn by `SplashMarkDrawable.kt` in `group.aethon.overdrive`. It differs from
the portfolio's `SplashMarkDrawable.java` in two ways, and both matter:

1. **It can be constructed from XML, so the theme can name it.** It is referenced by `res/drawable/launch_mark.xml`
   and that drawable is `SplashTheme`'s `windowBackground`, the theme `.MainActivity` declares. A drawable that needs
   a constructor taking context, resource, colour and fraction cannot be set from a theme: calling
   `getWindow().setBackgroundDrawable(...)` in `onCreate` happens after the system has already built the starting
   window, so the person still sees whatever the theme painted first. A starting-window background has to be reachable
   from the theme or it does not draw at all.
2. **It draws geometry, not a bitmap.** The mark is the fitted vector, so nothing is resampled at whatever size the
   window happens to be.

It also measures the mark's box from the window's shorter side, not the display's, so a window that is not full screen
is sized correctly too.

On Android 12 and above none of this applies: the platform draws the system splash in its own 288 dp box and
`@drawable/splash_icon` is used instead. Those items live under `SplashTheme`, the theme the manifest applies to
`.MainActivity`. Under any other theme name they are dead and the old splash stays, which is a fault worth checking in
every program that adopts this package.
