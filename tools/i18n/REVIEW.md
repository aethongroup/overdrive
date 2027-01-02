# How a cell gets verified

Written 2027-01-02, after the i18n gate on main measured 5,049 open cells across 96 locales. The rule below is
what replaced "a fill ran and the gate went green".

## The rule

**A draft is never verification.** A cell is verified only when a reader of that language signs it on the
review page. Until then the locale is a named red and the app shows English for the cell.

## What is not verification

- **A machine pass alone.** The endpoint returns English for short labels, guesses the wrong language on
  one-word labels, and is confidently wrong in a whole language (Sorani Kurdish). A fill writes drafts.
- **A second model reviewing the first.** Same training data, same blind spot; it agrees with the producer.
  It is a second opinion, not a check.
- **Back-translation alone.** It is a filter, not a verdict: it flags pairs a person then reads. It cannot
  prove a translation right, only point at the ones to look at.
- **A sample of 30 cells.** With 0 errors in 30 the 95% upper bound on the error rate is about 10% (rule of
  three), so a ~72-cell locale could still carry 7 wrong strings and be called verified. The smallest
  honest sign-off is the whole batch.

## What a check has to have

1. **Independent of the producer** - a reader of the language, or a written source with a known answer.
2. **Able to fail** - a fixture with a known wrong answer proves the check refuses it (test/i18n-review-page.py).
3. **Structural screens that do not rely on meaning**: empty, echo of English, placeholder set (%s), brand
   name dropped, digit dropped, control character, script, and a draft that is only a bare word of the English.

## Three times the machine was confidently wrong and read fine to a machine

| string | draft | back-translation | what it is |
| --- | --- | --- | --- |
| Dashboard (sm) | Laupapa laupapa | "wooden table" | a compound of "board" and "wood" (2026-12-09) |
| FPS Overlay (carrier-sentence trial, sn) | FPS | "FPS" | passed a guard only because the English also contains FPS - the bare-token guard now refuses it |
| min (zh-CN, 2027-01-02) | 分钟 | "minute" | the minimum placeholder rendered as a unit of time in a Chinese UI; zh-TW gave 分分鐘 ("every minute") |

The third one is why the screens are live on the page: no exit code anywhere would have caught it, and a
reader sees it in one glance.

## The page

`tools/i18n/review-page.py` builds one locale's page from a drafts file, not from the packs:

```
python3 tools/i18n/review-page.py --lang zh-CN --drafts drafts.json --back back.json --out page.html
```

Each row: English | draft (editable) | screens on the draft, live | back-translation with a flag | good / fix.
The row list is the gate's own cells, so the page and the gate cannot disagree. Decisions stay in the browser
until Export prints them as JSON. A cell becomes verified when its row is green; the batch counts only when
every row is green.

## The queue

The fill is the cheap half: it writes drafts into the page. The review is the cost: a reader of the language
reads every cell of their locale (about 72 on average, 20-30 minutes). Nothing a draft produces is called
verified or shipped before that sign-off.
