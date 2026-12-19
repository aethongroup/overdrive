# Which locales are authored, and which deliberately keep the English term

This file is the record behind `Every language the desktop asks for is in the packaged app`. That check asks
every locale for ten strings the frame-pacing patch added. A locale that lacks a key falls back to English,
so a green gate alone cannot tell a deliberate English term from a forgotten one - this list is what tells
them apart. Without it, a green is a green that hides the work.

## The ten strings

`Frame pacing`, `1% low`, `0.1% low`, `Stutters`, `On pace`, `Overlay preset`, `session log`, `no preset`,
`log`, and the frame-pacing explanation sentence.

## The tenth string, and the one that was English everywhere

`Overlay preset` is a label on the profile form, and it was the last of the ten to exist at all: Arabic was
the only locale carrying it until 19 December, so every other locale drew the English label. It is now
authored wherever the locale is authored, and in a not-yet-authored locale it is English because the whole
locale is - not because anyone decided the label should be. The rows below say which.

## Tiers

- **authored** - the locale has its own live vocabulary for frame timing and gaming telemetry, so the ten
  strings are written in that language and reviewed by the language lane before a release publishes.
- **not-yet-authored** - the English string is copied into the locale so the gate can see the key is not
  missing, and nothing more is claimed. These locales are NOT reviewed and NOT decided; they are the
  work still to do. A line that says "players use the English term" would be a claim about a locale
  nobody has looked at, and repeated across eighty of them it would make a gap look like a decision.
- **named-red** - no honest rendering found. The locale stays red on purpose and is named here, because a
  named red is worth more than a green with a placeholder in it.

| locale | tier | why |
| --- | --- | --- |
| ar | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| es | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| fr | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| de | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| pt | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| it | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| nl | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| sv | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| da | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| no | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| fi | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| pl | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| cs | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| sk | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| hu | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ro | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| bg | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| el | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| hr | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| sr | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| sl | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| uk | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| ru | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| be | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| lt | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| lv | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| et | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| tr | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| az | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ka | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| hy | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| he | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| fa | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ur | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ps | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ku | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| hi | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| bn | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| pa | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| gu | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| mr | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ta | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| te | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| kn | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ml | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| si | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ne | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| zh-CN | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| zh-TW | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| ja | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| ko | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| th | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| vi | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| id | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ms | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| tl | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| my | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| km | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| lo | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| mn | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| kk | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| uz | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ky | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| tg | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| sw | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| am | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ha | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| yo | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ig | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| zu | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| xh | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| af | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| so | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| sn | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| mg | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ny | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| rw | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ht | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ceb | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| haw | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| sm | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| la | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| eo | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| is | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| ga | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| cy | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| mt | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| sq | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| mk | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| bs | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ca | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| eu | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| gl | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| lb | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| fy | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| yi | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| sd | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
