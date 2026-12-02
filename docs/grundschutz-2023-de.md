---
doc-schema-version: 1
title: "Grundschutz 2023, German source: run record"
summary: "What building and running the first non-English-source target measured, and which of its conclusions the next such corpus inherits."
read_when:
  - Working on the grundschutz-2023-de target
  - Planning a translation pass out of a new source language
  - Asking what a first pass built this way costs, and whether the review pass earns its keep
doc_type: "decision"
---

# Grundschutz 2023, German source: run record

`grundschutz-2023-de` translates BSI's own German of the 2125 IT-Grundschutz
2023 requirements into French, with no English in the path. It is the first
target with a non-English `sourceLang`, so the pass was also the test of the
[separation rule](multilingual-sources.md) and of whether a stronger first pass
can turn the review into a confirmation rather than a repair.

This page keeps the measurements that a later corpus would otherwise have to
re-derive. The step ordering, the per-row commentary and the record of what was
tried before it worked live in git history.

## The source, measured

Sheet `Anforderungen`, 2126 rows by 5 columns: `Anforderungs-ID`, `Modul`,
`Titel`, `Typ`, `Beschreibung`. `Typ` is `Basis` 652 / `Standard` 1014 / `Hoch`
459, German words rather than the English edition's `B`/`S`/`H` codes.
Descriptions run median 364, p95 986, max 2387 characters.

Five properties that shaped the design:

1. **The withdrawn set is exactly 290 rows**, carrying exactly `ENTFALLEN` and
   `Diese Anforderung ist entfallen.` - one distinct title, one distinct
   description. `precomputed` applies unchanged in shape. `SUPPRIMÉE` was
   derived from the German (`entfallen` reads "has lapsed"; `abrogée` was
   rejected as statutory register) and turned out to equal the English target's
   string: reached, not copied.
2. **The modal system is not the English one.** Capitalised counts: `MUSS` 1066,
   `MÜSSEN` 932, `SOLLTE` 2268, `SOLLTEN` 2242, `DARF` 43, `DÜRFEN` 91.
   **`KANN`/`KÖNNEN` never appear capitalised.** Lowercase `kann`/`können`
   (106/332) are ordinary prose and stay lowercase in French. See
   [guardrails.md](guardrails.md) for the resulting table.
3. **Zero square brackets in the entire corpus**, so the English edition's
   split-role-annotation defect class is absent and the bracket check is a
   permanent no-op here.
4. **Cross-references are rare**: 45 tokens in 40 rows against a much heavier
   English set. `missingReferences` stays wired because it costs nothing.
5. **Every one of the 1835 live rows carries at least one capitalised modal**;
   the 290 that do not are exactly the withdrawn rows. Also zero list markers
   and zero semicolons, and `MUSS NICHT` occurs zero times.

## Where the quality was bought

The pass was built so the review confirms the corpus rather than repairs it.
Three changes did that, and the harness measurement that paid for them is in
[providers.md](providers.md).

- **Translator: `gpt-5.6-sol` at reasoning effort `high`**, bound through
  `--profile gpt-5-6-high`. Replaced Opus 5 for this pass.
- **Per-row terminology** (`glossary.ts`), so the canon reaches the translator
  and not only the reviewer.
- **A seven-point self-re-read** at the end of `prompts/translate.md`: modal
  force counted in both directions, the banned advisory forms, clause-by-clause
  completeness, codes verbatim, glossary honoured, title still a noun phrase,
  French that reads as French. Framed as work still to do rather than a remark
  to make, so a failed check is fixed instead of being written into `warnings`.
  Template 8,348 -> 10,238 bytes, bought with the harness savings several times
  over.

**Rejected: a second critique call per row**, which is a reviewer wearing a
different hat at double the cost.

## What the termbase work found

42 of the then-62 shared entries gained a `source_de` in the first pass, and
the pack ended the pass at 81 entries, 51 with a German anchor. The measurements
worth keeping:

- **Blind-first derivation disagreed with the existing canon exactly once out of
  13, and the canon won.** BSI's `Institution` (339 rows) argues for French
  `institution`, but the published English corpus says `organisation` on 392 of
  411 rows and `institution` on none, and both French words cover BSI's umbrella
  sense. Forcing a divergence between two deliverables of the same requirements
  buys nothing, so the entry keeps `organisation` canonical with `institution`
  and `organisme` as variants and `entreprise` as the avoid. **That ratio is the
  measurement of whether the separation discipline was load-bearing or theatre:
  one real question out of 13, not zero and not many.**
- **Three deliberate refusals to extend an entry**, each because the German form
  would bury findings rather than make them. `Berechtigung` (78 rows, 39
  modules) is far broader than `entitlements -> habilitations`; `Endgerät` (63
  rows) is "end device", not `endpoint`, and its French is genuinely
  context-dependent; `schützenswerte Informationen` (19 rows) is not `sensitive
  data`. All three are real must-pin candidates by salience and were left for
  their own entries rather than bolted onto a mismatched one.
- **Of the six entries scoped to the English target, three carried over and
  three did not**, decided by reading BSI's German on the exact row each fires
  on. The one that mattered: `alternative data centre` extends, because the
  variation is not an artefact of the English step at all - `INF.2.A21`
  alternates `Ausweichrechenzentrum` and `Notfallrechenzentrum` in BSI's own
  German.
- **13 new entries, all shared rather than scoped**, because what is
  German-specific is the source form and not the French. `Sicherheitskonzept`
  and `Sicherheitsrichtlinie` are pinned as a pair: both tempt `politique de
  sécurité`, and only the German keeps them apart.
- **`Office-Produkt` was the gap the English pass shipped without noticing.**
  Both corpora split on it independently. The entry is keyed on `Office-Produkt`
  and **never on bare `Office`**, because `Office-IT` is a different term (office
  IT as opposed to industrial IT) and a loose key would have swallowed it.

## The translation pass

Run with `--profile gpt-5-6-high`. **2125/2125 settled, `failed=0`**, of which
`succeeded` 2096 (290 of them precomputed) and `review_required` 29. 1835 rows
were model-answered. Wall clock 1h 52m across eleven runs, five of them killed
from outside the pipeline (see [operations.md](operations.md)).

The review queue is **1.6% of model-answered rows**, and its composition is
better than the English pass's: 24 of the 29 are the modal-force guardrail and
only 6 are the translator's own warnings, where the English pass was the
reverse.

What the pilot and the full run confirmed about the prompt:

- **The contested terms did not drift**, which is why no inline term list was
  generated from the pack. `Institution` rendered `organisation` 4/4 in the
  pilot with zero `institution` and zero `entreprise`.
- **Typography was clean by construction**: 27 curly apostrophes and 0 straight
  across the pilot rows, against the English corpus's 711/974 split. See
  [typography.md](typography.md).
- **The `Zutritt` / `Zugang` / `Zugriff` triad held at corpus scale.** 31 rows
  carry more than one of the three and 5 carry all three; all five triples are
  qualified as the prompt asks, and where the source inverts its own order the
  French follows it rather than normalising.
- **Cross-references are self-consistent across subprocesses.** `APP.1.1.A10`
  cites `APP.1.1.A2`'s title in a rendering byte-identical to the title
  `APP.1.1.A2` was itself given, with nothing coordinating the two rows.

## The review pass

Run `7e7afb4f20cfb088ae492e785b766eee`, codex / `gpt-5.6-sol` / effort `high`
(profile `gpt-5-6-high`), bilingual, no base run, no monolingual stage. 2125
items, 290 settled by construction, **1835 rows actually reviewed**. Completed
2026-08-07: **447 `change_proposed`, 1678 `pass`, 0 `failed`.**

An earlier run, `ec03d9e57e8fa09b2be4999b8d9830d9`, was abandoned at 26 pilot
rows when the pilot found a prompt defect; the re-init moved `prompt_hash` and
left `terminology_hash` and `corpus_snapshot_hash` untouched, which is the check
that the edit did what it claimed.

**The change rate is 24.4%**, above the ~20% two calibrations forecast. It was
24% at 500 rows and 24% at 1400, spanning every family, so it is a property of
the translation pass rather than of module ordering; the forecast was low
because both calibration samples were small, not because the strata were wrong.

**Quote a change rate against 1835, never 2125** - the 290 precomputed passes
would flatter it by 14%.

### What the run existed to settle

1. **The `DÜRFEN NUR` prompt fix held.** 100 rows carry a capitalised
   `DARF`/`DÜRFEN` and **zero proposals introduce `PEUT`/`PEUVENT`** over any of
   them, against a pilot where that misreading produced the run's only `major`.
   Two rows argue the restriction in the right direction, which is the behaviour
   the fix was meant to produce.
2. **The canary was caught.** `SYS.1.1.A37`, a genuine defect approved
   deliberately so the reviewer could be measured against a known true positive,
   came back `major`/`high` with the correct reason and a proposal using
   `DEVRAIENT`. **The reviewer finds the failure mode the guardrail is blind
   to.**
3. **`Berechtigungen` cleaned itself up.** 76 rows carry the bare noun, 53 came
   back `change_proposed`, and 43 proposals introduce `habilitations` - from a
   pack that never names the bare noun. Letting the review pass do this instead
   of spending a third `review-init` was the right call.
4. **Proposal classes.** Terminology 91 rows (4 `major`), modal scope and
   attachment 28 (3 `major`), `il convient`/`il conviendrait` 23 (2 `major`),
   and a lowercase-modal class of 22 (12 `major`) that was **rejected wholesale**
   as over-strict, on the premise that capitalisation is the normative marker
   (see [guardrails.md](guardrails.md)).

Splitting the rejected class per issue rather than per row changed its size:
only 12 rows carry nothing but the rejected objection and can go back to the
corpus wording whole, while 10 bundle it with a finding worth keeping and need a
custom value. Of the 25 `major` findings, 4 fall outright, 8 survive reduced and
13 are untouched. The per-row list was a working file under `data/output/` and
is not in the repository; rebuild it from the run before hand validation.

## Open work

- **Hand validation and `review-finalize` have not run.** The dropdown workbook
  comes from `review-export --run-id 7e7afb4f20cfb088ae492e785b766eee`. The six model warnings from the translation queue are decisions
  about the source and belong in that pass, as does the "locally right, globally
  inconsistent" class described in [review.md](review.md).
- **The bare `Berechtigung(en)` pin and its paired `Zugriffsrecht` pin
  (`only: [grundschutz-2023-de]`, reasoning in
  [terminology.md](terminology.md#a-distinction-only-one-source-language-still-carries))
  postdate the corpus.** They reach the next pass, and for the hand validation
  they are a worklist of 88 findings over 76 rows, which the review run already
  proposes to fix on 53 of them.
- **Both prompts are in English, which the language card now refuses.** The
  next run of this target is blocked until they are rewritten in German or
  French; see [multilingual-sources.md](multilingual-sources.md).
