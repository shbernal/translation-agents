---
doc-schema-version: 1
title: "Non-English source languages and the separation rule"
summary: "What may be shared between two targets reading the same requirements in different languages, what must be duplicated, and what must never cross."
read_when:
  - Adding a target whose sourceLang is not English
  - Deciding whether something belongs in core or in a target directory
  - Asking why both Grundschutz targets exist, or how to treat a source defect
doc_type: "decision"
---

# Non-English source languages and the separation rule

`grundschutz-2023` translates the BSI compendium's **English** edition into
French. `grundschutz-2023-de` translates **BSI's own German** of the same 2125
requirements into French, with no English anywhere in the path.

**Both exist on purpose and neither replaces the other.** Clients cite the
official English, so the published EN/FR workbook has to map onto it, while the
German is the authority that the English is itself a translation of. The
framing inverts accordingly: the English target's prompt says not to repair its
source; the German target's says the source is authoritative, and that where the
French departs from it, adds to it or softens it, the French is wrong.

## The separation rule

*Share the mechanism and the French canon; duplicate every linguistic judgement
about the source; keep the language-specific tables in the target directory.*

- **Shared because it is mechanism:** the registry, providers, the model and
  review contracts, the export and review layers, the guardrail *loops*
  (`modalForceShiftsFor`, `missingReferences`), `text-match.ts`'s matching and
  `term-analysis.ts`'s scoring. A second source language must not fork any of
  it.
- **Shared because it is a decision about French, not about the source:** the
  terminology canon with its `avoid` and `variants` - one concept, one French
  rendering, however it is reached (see [terminology.md](terminology.md)).
  Typographic conventions for a French deliverable belong here too, and were
  aligned in one direction only, taken from the sibling target's published
  French: how a cross-reference is written, `« … »` quoting. **Nothing about a
  *term* crossed over**; that all went through a blind-first derivation.
- **Duplicated because it is a judgement about one source language:** both
  prompts (written fresh against a measured corpus, never ported), the modal
  table, the `precomputed` answer, the export headers. The German target's
  `SUPPRIMÉE` was derived from `ENTFALLEN` and happens to equal the English
  target's string: **reached, not copied.** Copying it would have been the
  smallest possible version of exactly the cross-contamination this flow exists
  to avoid, and the smallest version is the one that sets the precedent.
- **Never shared: English text reaching a non-English target's prompt.** Two
  guards, deliberately of different kinds, because one mechanism cannot cover
  both risks.
  - **The language card**, `src/targets/<id>/languages.yaml`: three lines
    declaring the origin language, the destination language, and the language
    the target's own `prompts/*.md` are written in. `source` and `target`
    restate `config.ts` and `test/languages.test.ts` holds them to it, so a card
    cannot go stale into something worse than no card. The claim only the card
    makes is `prompts`, and `assertPromptLanguage` in `src/core/languages.ts`
    enforces the one rule over it: **a prompt is written in the origin language
    or the destination language, never a third.** Those are the only two
    languages in the room - the model is reading a source in one and answering
    in the other - and a prompt in a third is asking it to hold a text it cannot
    see. The check runs in `toJob` (and in `vocabulary.ts`, the one flow that
    builds its own job), so it fails a pass that would cost money and write
    rows, not a lint step someone can skip; every target and both lifecycles
    inherit it, since `toReviewJob` carries a `TranslationJob`.
  - The other risk is a code change rather than prose, and it is the structural
    test in `test/termbase.test.ts`: rendering the pack with
    `sourceLang: 'German'` must emit no entry's English `source`. **This one is
    strictly stronger.** The real failure mode is a future `sourceTermsFor`
    gaining an innocent `?? entry.source` fallback, a two-character change that
    would put every English term into the German prompt and that a word-list
    grep would never see.

**Do not replace the card with a word list.** A grep for `English`, `anglais`,
`compendium` and the like was the guard before it, and the shape was wrong: it
fails on the terminology pack for a reason that is not a leak, since nine French
notes legitimately use `anglais` and `compendium` ("l'anglais alterne safeguard
et measure pour un seul mot allemand"), and it can only ever catch the spellings
someone thought of. The card states the fact directly.

**`grundschutz-2023-de` does not satisfy the rule today, and this is recorded
rather than argued away.** It reads German and writes French, and both its
prompts are written in English - so on the card's own terms they are in a third
language, telling a model instructions in a language neither of its two texts is
in. The committed corpus was produced before the card existed and is unaffected;
the next translate, review or vocabulary pass on that target will refuse to
launch until `prompts/translate.md` and `prompts/review.md` are rewritten in
German or in French. `test/languages.test.ts` pins the failing set to exactly
that one id, so the list can only shrink.

## What the second source settles, measured

Of the nine source-quality findings deferred on the English edition (below), six
are artefacts of the English and simply do not exist in the German:

- The split role annotation is not a German defect at all - **no row of the
  German workbook carries a `[`**, so the compendium's role tags are an
  English-edition feature.
- `APP.3.6.A1`'s stray title is `Planung des DNS-Einsatzes`, correctly about
  DNS.
- `INF.2.A2`'s dropped word is present as `Brand- und Rauchabschnitte`.
- `DER.4.A14`'s missing verb, `CON.11.1.A6`'s flattened legal term and
  `INF.12.A11`'s `review documentation` all resolve (`welche Maßnahmen wann und
  von wem überprüft werden`, `Nicht verpflichtetes Fremdpersonal`,
  `Revisionsdokumentation`).

Three are BSI's own and reach both targets unchanged: `INF.2.A21` drifts between
`Ausweichrechenzentrum` and `Notfallrechenzentrum` in the German too,
`NET.3.2.A9`'s `logging violation` is `Protokollverletzung` carrying the same
ambiguity, and `NET.3.2.A15`'s `configure IPv6 adequately for IPv4` is `adäquat
zu IPv4` in the source, so the English was faithful.

**The lesson is the useful part: a second source language is a defect filter for
the first one, and it is not a repair for the source itself.**

## Deferred: source-quality findings in the English compendium

**This section is about `grundschutz-2023` only.** It is a property of the
English edition, not of the requirements.

The English source is itself a translation from German, and the first pass
surfaced three classes of defect that are **not** translation errors and are
deliberately left for the review stage rather than fixed in the pipeline. The
model already handles them correctly, by translating faithfully and raising a
`warnings` entry instead of guessing, which is why deferring them is safe.

- **Thin German renderings.** Where the English flattens a German legal or
  technical term, the French inherits the ambiguity: `not bound by an
  obligation` for *nicht förmlich verpflichtet* (`CON.11.1.A6`), `issuance of
  passwords` for *Herausgabe von Passwörtern* (`CON.7.A10`), a verb missing
  after `who should` (`DER.4.A14`). Both recurring terms are pinned in the
  termbase, which is the right channel because terminology reaches the reviewer
  prompt.
- **Outright source defects.** `APP.3.6.A1` carries the title `Planning the Use
  of VPNs` on a description entirely about DNS servers; the other 21 rows in
  `APP.3.6` are DNS and VPNs are `NET.3.3`, so the title is a stray. Elsewhere a
  sentence loses a word (`adequate fire and zones`, `INF.2.A2`, where the same
  paragraph says `fire and smoke zones` three times) or a whole verb (`who
  should which safeguards`, `DER.4.A14`).
- **A responsible-role annotation split across two columns.** Three rows carry
  the compendium's `[Planner, IT Operation Department]` role tag broken in half:
  the title ends `[Planner, IT Operation` and the description opens
  `Department]` (`IND.3.2.A14`, `INF.14.A6`; `IND.3.2.A6` has the opening half
  and no tail at all). Confirmed to be in the workbook itself, not in how we
  read it: the raw sheet XML holds the truncated title as a single cell value.
  Only 3 of 2125 rows are affected, and the model handles an intact annotation
  correctly (`IND.3.2.A9` renders it `[Planificateur, service d'exploitation
  informatique]`), so the mangled French is inherited rather than generated. The
  remedy is editorial at review, plus a defect report upstream. **Do not chase
  it in `ingest.ts`; there is nothing there to fix.**

### Why there is no repair step from the German into the English

It was considered and rejected. The published workbook prints English and French
side by side, so repairing the English forces a choice between an English column
that no longer corresponds to the French and one that misrepresents BSI as
having written our correction. Both are worse than a flagged row. Clients cite
the official English, and the French has to map onto that. `data/source/*` is
immutable for the same reason. **The correct output for a source defect is a
report raised upstream with BSI, never a patched English cell.**

The same line decides what a translator may resolve. What the model recovers
from the English alone may be accepted; what only the German resolves may not.
`INF.2.A2` and `NET.3.2.A9` are corrected because the surrounding English
recovers the intent by itself. `NET.3.2.A15` is left literal and reported
upstream, because only the German could recover it and importing that reading
would put French in the workbook that the English beside it does not support.
The German has since been read, and it says `adäquat zu IPv4`: the English is
faithful and the sentence is opaque at source. **The decision stands on a better
reason than it was made for, which is the argument for leaving such a row
literal rather than reconstructing it.**
