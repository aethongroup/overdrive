# i18n

REDLINE ships 97 languages across three surfaces, each with its own table:

| surface | file | English source |
| --- | --- | --- |
| web page | `web/i18n/<code>.json` | `web/i18n/en.json` |
| desktop app | `src/ui/i18n-data.js` (`window.I18N_DATA`) | the keys in that file; the engine translates DOM text at runtime |
| Android | `android/.../Tr.kt` (`MAPS`) | every `tr("...")` literal in the Kotlin sources, plus every key any table carries |

A string counts as translated only when it is **present** in the language table and **not byte-identical** to the English. Brand names (REDLINE, NVIDIA, AppImage) and bare file extensions (`.apk`, `.dmg`) are identical on purpose and are counted separately.

## The gate

`gate.py` fails when a string exists in English and a shipped language does not have it, or when a language in `web/i18n/index.json` has no table. `exceptions.json` is where a deliberate gap is written down with a reason and a date; nothing else is allowed to be missing. `baseline.json` holds the ceiling for strings that are present but still identical to the English, so that number can fall but never rise.

`.github/workflows/i18n-gate.yml` runs it on every push and pull request.

**A new English string is a new hole in every locale at once, so its translations join the queue in the same pass
that adds it.** The gate counts the strings the app asks for, which means the commit that adds one sentence turns
every language short by one cell in the same moment - and nothing about the commit says so. This has cost three
builds in one week: the language-install keys landed in English alone and the deploy went red (orion-web,
2026-12-28); the frame-limiter card shipped with its central noun rendered as a hat in most languages because the
English said "cap" and did not say what was capped (2026-12-28); and the same card's two renamed sentences then
took the desktop gate from 22 short to 71 (2026-12-29). Two rules follow, and they are cheap:
  - if you add or change an English sentence, add the locale queue in the same commit, or record the gap by name;
  - if the sentence names a mechanism, say which one in the English. A translator - a person or a model - cannot
    recover a noun the source never named, and every guess lands on the nearest physical object.

## The inventory

`inventory.py` prints the full leftover list, keyed, per surface and per language:

```
python3 tools/i18n/inventory.py                    # summary table
python3 tools/i18n/inventory.py --txt gaps.txt     # every leftover string with its current text
```

## The applier

`apply.py` fills gaps from a machine-translation batch. It is a dry run unless `--write` is passed, it never replaces an existing translation unless `--force` is passed, and it re-reads all three files from disk after writing and exits non-zero if any pair did not land.

```
python3 tools/i18n/apply.py --request batch.json               # what to ask a translation service for
python3 tools/i18n/apply.py --batch answers.json               # dry run: what would be written, what is refused
python3 tools/i18n/apply.py --batch answers.json --write       # write and read back
```

Refusals, each with a test: Arabic (hand-written, never machine output), empty, echo, echo-prefix, replacement character, control character, `TODO`/`TBD`/`undefined`/`null`/`XXX`, placeholder-set mismatch, wrong script, mostly-latin, unknown language, already-translated.

## The translation endpoint

`regen.py --request` writes one file per chunk of 40; the endpoint takes those chunks as they are, one request each.

- `POST https://datum-tr.aethongroup.workers.dev/translate`, JSON only.
- Header `x-aethon-key: <shared key>` - **NO LONGER REQUIRED, AND THE 403 BELOW WAS NEVER OBSERVED. Corrected
  2026-12-28 by probe, not by reading.** A POST to /translate carrying only `content-type`, `user-agent` and
  `x-aethon-product` answers 200 with a model name and results; the same is true of /translate-instruct. The key
  is the vault item "aethon-translate shared key" (username field: the header name, password field: the key), and
  there is no vault CLI on PATH in the fleet's task environments, so for most of 2026-12-28 a lane read this
  paragraph, found it could not obtain the key, and reported the door closed - while the door was open the whole
  time. If the guard is ever restored, say so here with the date and the probe that showed it, and never with the
  sentence "without the header the worker answers 403" alone: a document describes what was true when it was
  written. With a wrong body the worker answers 400 naming the missing field, which is still true.
- A `User-Agent` header is required as well: the host refuses a request that arrives without one (403), which is what a
  bare `urllib` sends.
- Body `{"source": "en", "target": "de", "strings": ["...", "..."]}`, at most 40 strings. The two language fields are
  `source` and `target`; `target_lang` is not read and answers 400 `missing_language`. The answer names the model and
  gives one entry per string: `out`, and nothing else. A mixed answer is HTTP 207, not 200, so a client that only accepts
  200 throws away every successful translation in it.
- The host this file named until 2026-12-20, aethon-translate.aethongroup.workers.dev, is not a Worker of ours and never
  was: it answers 404 with Cloudflare error 1042 for every request, which is exactly what an unused name answers.

The worker runs its own script and language gate. It refuses rather than guessing, which is why a run of 314 German
strings came back with 280 translated and 34 refused: almost all single words or very short technical strings (`CPU`,
`Android`, `Chip`, `Benchmark`) whose language cannot be detected from two or three letters. Those belong in the
invariant list or an explicit exception, not in a retry loop.

### The daily quota is the real limit on the 96 languages

The worker calls Workers AI on the free plan, and that allocation is 10,000 neurons a day for the whole account. A
language of about 300 strings spends all of it: the German run translated 314 strings, and the next request the same
afternoon came back HTTP 207 with every string `failed` and the error `AiError: 4006: you have used up your daily free
allocation of 10,000 neurons`. The worker has one model and no cache, so a retry the same day cannot help. Plan for one
language a day on the free plan, and remember the same allocation is shared with the fleet's other Workers AI uses. The
only ways around it are a paid plan (a card, which the user does not have) or a different translation route.

**STALE ABOVE, AND THE MEASUREMENT SAYS SO. Read `aethon-desktop/tools/release/AI-SPEND.md` (taken 2026-12-21) beside
this paragraph.** The 10,000-neuron free allocation is real and the 4006 refusal above really happened, but the
arithmetic around it is wrong in both directions. A day's use is not bounded by the allocation: the 2026-12-10 UTC
day spent about 76,400 neurons, 7.6x over, and the peak hour alone (15:00Z, 4,350 calls) spent 24,784 - more than two
days' allocation in one hour, from fills running while the allowance was already gone. And "one language a day" is
not the unit: the cost is per call and per model, and the same short UI strings cost 15x more on the 70b route than on
m2m100 (4.8 neurons a call against 0.33). So plan a fill by its measured neuron cost on the route it will actually
use, not by its string count, and check `ai-spend.mjs` before a run rather than after it fails. Kept rather than
deleted because a wrong number with the reason it is wrong teaches more than a missing line.

### What the invariant list now holds

Brand names, and the technical family that is the same word in every language we ship: `CPU`, `GPU`, `VRAM`, `RAM`,
`SSD`, `HDD`, `APK`, `FPS`, `MHz`, `GHz`, `USB`, `BIOS`, `UEFI`, `ARM`, `x86`, `x64`, `DirectX`, `Vulkan`, `OpenGL`,
`Benchmark`, `Chip`, plus the platform names `Android`, `Linux`, `Windows`, `macOS`, `Debian`, `Ubuntu`, `Fedora`,
`Intel`, `AMD`, `Ethernet`, `Apple silicon`. These are stripped whole word only, never as substrings: a substring strip
would make `ALARM` read as a gap that no longer exists, and a hidden gap is worse than a translated acronym. A string
counts as invariant only when nothing but those words, a brand and a file extension is left in it, so `CPU temperature`
still needs a real translation while `CPU` does not.

### Each surface's writer writes only its own keys

`write_desktop` and `write_android` used to write every answer in the set. The German answer set covers all three
surfaces, so the German desktop block grew to 308 keys and the Android `DE` map to 303, against 132 and 129 for every
other language. Both universes are unions over all tables, so one overfull block became the English source of truth and
the gate reported 33,312 strings missing across the other 96 languages. They now take the surface's own key set and
write nothing outside it.

### German, 2026-12-07

299 strings. 278 came from the endpoint, 14 are invariant, 4 are the same word in German and are recorded in
`exceptions.json` (`Name`, `Normal`, `Offline`, `Position`), and 21 were written by hand because the endpoint ran out of
its daily allocation before they could be sent: `.deb package`, `APK package`, `Android (phone)`, `CPU cores`,
`CPU temp`, `CPU temperature`, `CPU temperature limit`, `Frame stats`, `NVIDIA + admin`, `Per-game profiles`,
`Phone state allowed`, `Processor`, `Settings`, `Temperature`, `Temperature alerts`, `max MHz`, and the long paragraph
about what a system cannot report (it is 412 characters, over the endpoint's own 400 limit, so it could never be sent).
Hand-written strings are not machine-gated. They are short interface labels, they are on the comparison sheet, and they
should be re-sent to the endpoint when the quota resets.

### Two rules the German run added

- `edge-space`: the app builds some labels by joining strings (`tr("Overlay refresh: ") + seconds + tr(" s (longer
  saves battery)")`), so a space at either edge of the source is load bearing. The endpoint dropped four of them, one
  of which turned the label into `30l (länger spart Akku)`; a target that loses the edge space is now refused.
- `digit-dropped`: a source with a number and a target with none is refused. `58 overlay styles` came back as
  `Überlagerungsstile`, which silently deletes the count. Only a total drop is refused, so a language that writes its
  digits natively still passes.

Both rules were checked against a known bad pair before being trusted: the bad pair is refused, the fixed pair passes.

### gtx, the second source, and where it has to run

The worker now carries a gtx fallback for when Workers AI has spent its daily allocation, and it reports which source
answered on every row (`via`) and at the top (`source`, `sources`). From a Worker's egress, though, gtx answers
**429**: Google throttles those addresses. From a build machine the same requests succeed (40 of 40 in one burst, about
4.5 a second). So the route that works is `tools/i18n/gtx.py`, run at build time: one string per GET, no key, not
metered against the account. The worker branch stays because it is additive and it is what a caller sees when Workers AI
fails, but the pipeline does not depend on it.

`gtx.py` protects two things before a request and restores them after: the pinned names (`i18nlib.BRANDS` plus `IDENT`),
and anything in braces or angle brackets. Both are swapped for `{b0}`, `{b1}` markers, which gtx passes through
untouched; a marker that does not come back is reported as `marker-lost` rather than guessed at. Every answer then goes
through `i18nlib.validate`, and `i18nlib.restore_edge_space` puts back a leading or trailing space the source has,
because that space is part of a label's shape, not its words.

### One request per language, and a translation memory

A request per string spends this endpoint's allowance in minutes, so `run_all.py` sends a whole language in one GET:
the strings joined by newlines, the answer split back on newlines, and the line count checked before anything is used.
A language of 300 strings is one request, and the second request only carries what did not settle the first time.

`tools/i18n/tm.json` is the translation memory, keyed by language and then by the English source, seeded with German.
A string already in it is never requested again.

A language is written whole or not at all. If a string cannot be settled, the language is left exactly as it is and
named as pending, because a pack with English in it is worse than one that has not been regenerated yet. The second
pass sends the names unprotected, since a paragraph that repeats one of them is where a marker shifts, and then checks
that every name in the source survived: an unprotected name may survive, it may not be translated.
