# Which locales are authored, and which deliberately keep the English term

This file is the record behind `Every language the desktop asks for is in the packaged app`. That check asks
every locale for ten strings the frame-pacing patch added. A locale that lacks a key falls back to English,
so a green gate alone cannot tell a deliberate English term from a forgotten one - this list is what tells
them apart. Without it, a green is a green that hides the work.

## The ten strings

`Frame pacing`, `1% low`, `0.1% low`, `Stutters`, `On pace`, `Overlay preset`, `session log`, `no preset`,
`log`, and the frame-pacing explanation sentence.

## Tiers

- **authored** - the locale has its own live vocabulary for frame timing and gaming telemetry, so the ten
  strings are written in that language and reviewed by the language lane before a release publishes.
- **english-term** - the locale's players use the English term for this vocabulary. The English string is
  copied into the locale so the gate sees a decision rather than a missing key, and the reason is recorded here.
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
| sv | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| da | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| no | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| fi | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| pl | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| cs | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| sk | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| hu | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| ro | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| bg | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| el | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| hr | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| sr | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| sl | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| uk | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| ru | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| be | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| lt | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| lv | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| et | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| tr | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| az | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| ka | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| hy | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| he | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| fa | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| ur | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| ps | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| ku | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| hi | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| bn | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| pa | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| gu | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| mr | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| ta | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| te | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| kn | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| ml | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| si | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| ne | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| zh-CN | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| zh-TW | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| ja | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| ko | authored | has a live vocabulary for frame timing and overlay telemetry; reviewed by the language lane |
| th | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| vi | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| id | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| ms | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| tl | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| my | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| km | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| lo | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| mn | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| kk | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| uz | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| ky | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| tg | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| sw | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| am | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| ha | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| yo | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| ig | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| zu | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| xh | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| af | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| so | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| sn | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| mg | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| ny | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| rw | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| ht | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| ceb | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| haw | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| sm | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| la | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| eo | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| is | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| ga | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| cy | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| mt | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| sq | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| mk | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| bs | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| ca | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| eu | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| gl | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| lb | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| fy | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| yi | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
| sd | english-term | players of this language use the English telemetry terms; English copied in, no invented word |
