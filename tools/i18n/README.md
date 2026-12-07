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

- `POST https://aethon-translate.aethongroup.workers.dev/`, JSON only. Any other method is 405, and every path answers
  the same way, so the root is the endpoint.
- Header `x-aethon-key: <shared key>`. The key is the vault item "aethon-translate shared key": its username field is the
  header name, its password field is the key. Read it with `vault write-file` and never print it. Without the header the
  worker answers 403; with it and a wrong body, 400 with the missing field named.
- Body `{"target_lang": "de", "strings": ["...", "..."]}`, at most 40 strings.
- The answer names the model and gives one entry per string: `target`, `lang_guess`, and `rejected` with a reason. A
  mixed answer is HTTP 207, not 200, so a client that only accepts 200 throws away every successful translation in it.

The worker runs its own script and language gate. It refuses rather than guessing, which is why a run of 314 German
strings came back with 280 translated and 34 refused: almost all single words or very short technical strings (`CPU`,
`Android`, `Chip`, `Benchmark`) whose language cannot be detected from two or three letters. Those belong in the
invariant list or an explicit exception, not in a retry loop.
