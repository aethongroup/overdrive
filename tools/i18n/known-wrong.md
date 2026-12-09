# Strings known to be wrong

A named list, because "some translations are rough" is not something the next person can act on. Every
entry here is a string that is present, passes the gate, and is still wrong. It is not a gap: a gap is a
missing string, and the gate fails on those. This is the opposite problem, and the gate cannot see it.

Written 2026-12-09, when the phone's 173 missing strings were translated. Everything below was found by a
back-translation check (tools/i18n/back-translation.py): the stored string is translated back to English
and the answer compared with the English source. 42 of 158 fills came back not matching; most were
synonyms, the entries below are the ones that were wrong in meaning.

## Wrong, still shipped

| surface | language | string | stored | what it means | why it is still here |
| --- | --- | --- | --- | --- | --- |
| android, desktop, web | ku (Sorani Kurdish) | Theme | تەوەر | "manner" | the endpoint's Kurdish output is unreliable across the whole language; a phrase-sourced answer did not settle it |
| android, desktop, web | ku | Cards | کارتەکان | "carters" | same |
| android, desktop, web | ku | Change | گۆڕانکاری | reads as "burial" back-translated | same |
| android, desktop, web | ku | Light | ڕووناکی | "description" | same |
| android, desktop, web | ku | Appearance | دەرکەوتن | "understanding" | same |
| android, desktop, web | sm (Samoan) | Dashboard | Laupapa laupapa | "wooden table" | no professional Samoan source; the endpoint answers a compound of "board" and "wood" |
| android, desktop, web | sm | Appearance | Fa'aaliga | "notice, display" | same |

Fixed on the day it was found, kept here so the pattern is visible: Kurdish desktop `Close` read
"Nêzîkî" ("near") and is now "دابخە", the same word the phone's Kurdish pack already had.

## Same word in that language, on purpose

Not wrong, but they look wrong to anyone reading the gate's identical count: `System` in German, Swedish,
Danish, Norwegian and Luxembourgish, `Dashboard` in Dutch, Danish and Frisian, and the Maltese `Settings`
tab, which Maltese apps name with the English word. These are recorded as exceptions with a reason in
tools/i18n/exceptions.json rather than listed here.

## How to check a language again

```
python3 tools/i18n/back-translation.py --langs ku sm
```

It prints every pair whose back-translation does not contain the English word, which is where to look. It
is a filter, not a verdict: a synonym is not a defect, and the list above is what a person concluded after
reading the output.

## Machine passes attempted and discarded

The rule for a machine fill is that the worker's own language guess must agree with the target, and the
back-translation must then match. A batch that fails either is discarded whole, because a string that
happens to look right is how a wrong word gets in.

| date | language | batch | what happened |
| --- | --- | --- | --- |
| 2026-12-09 | sn (Shona) | 40 identical strings | 37 translated, but 14 carried a language guess that was not Shona (Hausa 0.38 against Shona 0.25, Nyanja 0.63 against 0.50, Rwandan 0.67 against 0.44) and 24 failed the back-translation ("Cancel" came back as "Chancellor", "Display" as "Tyre"). Discarded whole. |
| 2026-12-09 | la (Latin) | 40 identical strings | the same shape: guesses of English, Galician, Haitian and Croatian on short labels, and back-translations like "Ring" for Cancel and "Tank" for Shutdown. Discarded whole. |

What this shows: on one- and two-word labels there is nothing for a language guess to hold on to, so the
guess rule as written discards nearly every batch. Sentences would pass it; labels will not. The next
attempt should either translate the labels inside a sentence that carries them ("the Cancel button") and
cut the label back out, or accept a second independent source agreeing before a short string is kept.
