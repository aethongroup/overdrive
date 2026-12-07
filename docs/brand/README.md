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

## The Android starting window, and the size the mark is drawn at

The starting window is `res/drawable/launch_background.xml`: a static layer-list, `#0E0E10` with `@drawable/splash_icon`
on it, named as `SplashTheme`'s `windowBackground` in both `values/styles.xml` and `values-v31/styles.xml`.

A drawable class cannot be that background. The system builds the starting window in its own process, so a
`<drawable class="...">` is inflated there and fails on API 30, which leaves the window with no mark at all. A class
drawable and its `launch_mark.xml` were in the tree for one version and were deleted in 0.8.16 for that reason. Do not
bring them back.

**The size rule.** Any surface that draws the mark beside a platform icon draws it at the size that icon actually puts
on screen, never at a fraction of the screen. A fraction of a varying number cannot match an icon the platform sizes in
dp, and the mismatch is visible as a jump at hand-over.

- The platform draws the starting window's icon in a 288 dp canvas, and `splash_icon`'s ink is 332 px of that canvas's
  1152 px. So the ink is a fixed 83 dp on every phone whatever its width: 288 x 0.2882.
- `OpenView`, the app's own opening screen, therefore draws its ink at `288f * (332f / 1152f) * density`, not at a
  fraction of the short side. The fraction version was 0.296 of the short side and left a 40% size step at hand-over,
  measured frame by frame on 0.8.16 and corrected in 0.8.17.
- The web page and the desktop shell have no platform icon to match, so there the ink is 0.213 of the shorter side.

Per program, the number is 288 dp times that program's own ink fraction.
