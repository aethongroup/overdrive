# The three surface readers, and the blind spot they close

Every one of these exists because a gate that measures the wrong thing reports green. A gate can count English
keys, or call sites, and still miss the strings a person actually reads, because the surface builds them somewhere
the gate never looked.

| surface | what the gate used to read | what it reads now | what it missed |
| --- | --- | --- | --- |
| web | the keys of `web/i18n/en.json` | the keys **and** the strings on `web/index.html` (`i18nlib.web_dom_strings`) | a string on the page that nobody added to `en.json` rendered English in all 97 languages |
| desktop | `src/ui/index.html` only | the page **and** the literals the app assigns as text (`i18nlib.desktop_js_strings`) | 14 labels set from `app.js` were in no table in any language: "No GPU detected", "Clock lock", "Power plans", "Per-game FPS stopped:", "Supported", "Testing" |
| android | `tr("...")` literals | every literal a helper translates for itself (`i18nlib.android_ui_strings`) plus `Tabs.ORDER` | the tab names and panel titles had never been translated in any language |

## Reusing them on another product

`tools/i18n/i18nlib.py` holds the readers. They take paths, so a product's own copy only has to point at its own
tree:

- `_html_strings(path)` - text nodes plus `title`/`placeholder`/`aria-label`/`alt`, with `<script>` and `<style>`
  removed. Works on any page an engine translates.
- `desktop_js_strings()` - reads `DESKTOP_UI_DIR` for `textContent`/`innerText` literals, the first element of the
  label arrays a tab renders, and both sides of a short ternary. Interpolated template literals are deliberately
  skipped: they need the digit-placeholder mechanism, and a half-read sentence is worse than a reported gap.
- `android_ui_strings()` - reads `ANDROID_SRC_DIR` for the literals handed to `UI_HELPERS` (`title`, `card`, `btn`)
  with a balanced-paren reader, plus `Tabs.ORDER`. A product with different helper names edits `UI_HELPERS`.

To point them at another tree, set the module constants before calling (`i18nlib.ROOT`, `i18nlib.DESKTOP_HTML`,
`i18nlib.DESKTOP_UI_DIR`, `i18nlib.ANDROID`, `i18nlib.ANDROID_SRC_DIR`), or copy the functions into that product's
gate. Nothing in them is REDLINE-specific except the helper names.

## The map shape guard

`gate.kotlin_shape_gaps(path)` fails on a Kotlin map line that lost its comma and on a doubled comma. A broken line
still parses as Kotlin pairs, so the pair reader walks past it and every key below it disappears without a
missing-key line: the gate would report a clean language that is half gone. The last entry of a map legitimately has
no trailing comma, so it is exempt.

## Fixtures

    python3 tools/i18n/fixtures/selftest.py

Five checks, each against a file small enough to read by hand: the page reader, the desktop literal reader, a map
line with no comma, a doubled comma, and a clean map that must not be reported. A reader that stops finding things
fails here first.
