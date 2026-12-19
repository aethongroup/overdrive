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

## Named base-layer gaps

The base `Frame` and `Overlay` were filled without the context of the screens they sit on, so some locales
carry the picture sense while the label beside them carries the game word. Twenty were wrong in a way with a
known answer and are corrected in the tree. The rest are named here rather than given a word nobody can
vouch for: a swap between two unvouched words is not a repair, and a label that says something wrong is
worse when it looks deliberate.

| locale | key | what it says | why it stays |
| --- | --- | --- | --- |
| la | Frame | Artus (a joint) | Latin has no living gaming vocabulary to appeal to; a decision, not a swap |
| ku | Frame | چوارچێوە | picture sense; no word I can confirm players use |
| ms | Frame | Bingkai | picture sense; no word I can confirm players use |
| af | Frame | Raam | picture sense; no word I can confirm players use |
| zu | Frame | Uhlaka | picture sense; no word I can confirm players use |
| xh | Frame | Isakhelo | picture sense; no word I can confirm players use |
| so | Frame | Qaabka | shape, not frame; no word I can confirm players use |
| mt | Frame | Qafas | cage/picture frame; no word I can confirm players use |
| sq | Frame | Kornizë | picture frame; no word I can confirm players use |
| ht | Frame | Ankadreman | the act of framing, not a frame; unconfirmed |
| haw | Frame | Pākuʻi | picture frame; unconfirmed |
| sm | Frame | Fa'avaa | picture frame; unconfirmed |
| ny | Frame | Chimango | picture frame; unconfirmed |
| rw | Frame | Ikadiri | unconfirmed |
| yi | Frame | ראַם | picture frame; unconfirmed |
| ht | Overlay | Superposer | a verb where a label belongs; unconfirmed |
| yo | Overlay | Apọju | unconfirmed |
| sw | Overlay | Uwekeleaji | a laying-on, not the layer; unconfirmed |
| ha | Overlay | Mai rufi | a phrase, not a noun; unconfirmed |
| zu | Overlay | Imbondela | unconfirmed |
| xh | Overlay | Ukwaleka | a verb where a label belongs; unconfirmed |
| so | Overlay | dulsaar | unconfirmed |
| sd | Overlay | مٿي چڙهڻ | a verb where a label belongs; unconfirmed |
| ny | Overlay | Kukuta | a verb where a label belongs; unconfirmed |
| rw | Overlay | Kurenga | a verb where a label belongs; unconfirmed |
| haw | Overlay | Kaulana | unconfirmed |
| sm | Overlay | Fa'anofo | a verb where a label belongs; unconfirmed |

my and km had an Overlay that was a sentence with a full stop in it. Both now carry a noun formed from that
locale's own word for a layer (အပေါ်လွှာ, ស្រទាប់លើ), and both are named here as formed rather than
confirmed, so a native reader can check the compound instead of trusting it.

Count: 20 corrected, 2 formed and named, 28 named gaps (27 unconfirmed plus la). When this table is empty
and every row above says authored, the languages are done.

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
| cs | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| sk | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| hu | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| ro | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| bg | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| el | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| hr | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| sr | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| sl | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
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
| he | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| fa | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| ur | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ps | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ku | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| hi | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| bn | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| pa | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| gu | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| mr | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| ta | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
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
| vi | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| id | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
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
| eo | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| is | authored | written 19 December; reviewed once and one cell is still open: the stutter word Hökt is unconfirmed, the reviewer would not pass it and would not swap in a word it could not vouch for either, so it stays as written and is named here rather than hidden |
| ga | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| cy | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| mt | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| sq | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| mk | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| bs | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| ca | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| eu | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| gl | authored | written 19 December; the language lane has not reviewed it yet, so it does not publish until it does |
| lb | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| fy | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| yi | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
| sd | not-yet-authored | English copied in for all ten strings, including the preset label on the profile form; no reviewer has looked at this locale yet |
