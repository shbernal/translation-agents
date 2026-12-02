---
doc-schema-version: 1
title: "French typographic normalization"
summary: "Why typography is normalized at the two lines where a value is accepted, and what backfilling an existing corpus does and does not touch."
read_when:
  - Changing src/core/typography.ts or where validateResponse/validateReview accept a value
  - Running normalize-typography, or deciding whether a corpus needs it
  - Sequencing a backfill against a review export
  - Upgrading @shbernal/typography, or reading a report stamped with a style id
doc_type: "reference"
---

# French typographic normalization

Each row is translated in isolation, so nothing in the pipeline ever compares
two rows' typography. The English Grundschutz first pass measured the cost:
2125 finished rows split 711/974 between the straight and the curly apostrophe,
4 rows carrying both. Every row is individually correct and the corpus is
inconsistent, which is a class of defect no per-row guardrail can see.

## Where it applies

- **It is shared mechanism, not target data.** This is a judgement about the
  *target* language, so the separation rule puts it in core with no per-target
  table. `typographyFor(targetLang)` is the only dispatch and a target does not
  opt in. `nis2-nl-en`, the one target publishing English, cost one row of
  `STYLES` (`English: en`) and nothing else; the English style fixes much less
  than the French one, having no no-break-space rules. The rest of this page is
  about French.
- **Applied at the one line where an accepted value is written**
  (`validateResponse`), *before* the content checks, so what is checked is what
  is stored and the guardrails, `target_json`, the review snapshot and the
  workbook cannot disagree. `precomputed` rows route through the same function,
  so they inherit it with no second code path. A corpus seeded `succeeded` at
  ingest (NIST) never enters `validateResponse`, so a finalized human-validated
  deliverable is untouched **by construction** - normalizing at export would
  have rewritten it. The per-attempt `response.json` still holds the raw model
  output.
- **A reviewer's proposal is an accepted value too**, so `validateReview`
  normalizes it at the same kind of line. `validateResponse` alone was not
  enough and the gap was not theoretical: the German target's clean corpus came
  back out of its stage-2 run carrying 4 unnormalized fields, because a proposal
  reaches the corpus the moment its column is taken but had never passed through
  the rule. Normalizing at either exporter was rejected for the reason above;
  the raw reviewer output survives in the run's per-attempt `response.json`.

## Where the rules live

The rules are `@shbernal/typography`, not this repo. It was extracted from the
implementation `src/core/typography.ts` used to hold, and its `fr-reproduction`
gate held it to byte-for-byte agreement with that implementation over all 11,058
French fields it ever touched, 827 of which it rewrites. That gate is retired;
what replaces it for a consumer is the package's own conformance battery, and
what this repo keeps is `test/typography.test.ts`, whose every case was written
against the extracted implementation.

**The binding is here and not in `translation-harness`, and that is a decision
rather than an accident.** A style is a plain `{ id, normalize }` as far as this
pipeline is concerned, which satisfies the harness's `job.normalize`
structurally, so neither package imports the other. Putting the dependency in the
library would have moved a judgement about French into an engine whose whole
claim is that it holds no French and no German, and the library could not make
the choice anyway: it sees a free-text `targetLang`, while the package refuses to
guess a language and has no bare `de` to fall back on. `STYLES` in
`src/core/typography.ts` is where the two vocabularies meet, and where a future
German target must say `de-DE` or `de-CH`.

### Vocabulary and two behaviours worth knowing

A rule is the primitive and a style a named rule list (`Style`, `styles`,
`styleFor`); this repo's table is `STYLES` and its lookup `typographyStyleFor`.

- **The cross-language guillemet guard.** `«` closes a quotation in German and
  opens one in French, so `fr.normalize` leaves a guillemet with a letter or a
  digit on its outside as well as its inside (`mot«cite»mot`) alone rather than
  read it as a French opener. Correct French does not contain that shape.
- **Markdown code is skipped** (0.4.0). Every rule takes fenced blocks and inline
  code spans out of a value before matching. That moved every stamp, `fr`
  included; the corpora were last re-measured under the previous era
  (2026-08-17, nothing moved then), so re-run `normalize-typography` before
  quoting a count against the current one.

### The five fixable rules

- U+0027 between two letters becomes U+2019. Letters on both sides keep it off
  quotes, code tokens and digits.
- A plain space before `:` becomes U+00A0. It *converts* and never *inserts*,
  because inserting before a colon would fire on every `https://`.
- A breaking space before `;` `!` `?` becomes a no-break one.
- Guillemets always carry a no-break space inside, *inserted* if absent, which is
  safe only because `«` and `»` are unambiguously French quotation marks.

### Which no-break space, and the one behaviour that changed

The implementation this project used to hold wrote U+202F inside every guillemet
unconditionally. That was wrong in a way its own corpus could not show: run past
2.4M characters of professionally typeset French, it retyped 6,462 guillemets out
of 6,466, because publishers use U+00A0 and the Lexique does not actually settle
the width - it typesets its own guillemets with the fine space and specifies the
word space in its own table at p.149.

So the style repairs only spacing that is wrong under *either* reading - breaking,
doubled, or absent - and spells the repair in whichever of the two no-break
spaces the value already uses. A tie, and text with no evidence either way, goes
to U+202F, which is what keeps a corpus normalized under the old rules stable and
what makes the fix idempotent.

**The grain is one field, and the defect this page exists for is one level up.**
A registry normalized field by field can still be inconsistent across rows, which
is exactly the 711/974 split above. Two rows can settle on different widths and
each be individually correct, and no per-row guardrail and no backfill scan will
ever mention them - `normalize` keeps whichever width a value already uses, so
both rows pass unchanged.

`mixed-no-break-space` is the right rule at the wrong scope: its own survey
runs within one value and never sees the second row. The fix is
`surveyWidth` in `@shbernal/typography/fr`, and `normalize-typography` runs it -
see below.

### The style id is an era stamp

`fr@<12 hex>` moves only when a rule changes, never for a package release that
does not touch one. `normalize-typography` prints it above its report, because a
count taken under one era and one taken under another are not comparable: the
first French era had the inside of every quotation retyped and later ones do
not.

The hex half is **derived** - hashed over each rule's id, sentence,
citation, severity, pattern and parameters - rather than a hand-written version.
That is strictly better for this use and it costs one habit: a stamp is an
identity and not an ordering, so two of them are equal or they are not, and
nothing here parses one. It also leaves one real gap, which the package states
itself: the hash covers what a rule *declares*, so an edit to a helper every rule
calls would change what a style does to text and move no stamp. That is the
package's battery to catch, not this repo's.

### The corpus-wide width ballot (`surveyWidth`)

`normalize-typography` prints a `width:` line for every French target: how many
no-break space positions the corpus holds, and how they split. It **reports and
never repairs.** The package also ships `withWidth`, which would impose one
width everywhere, and that is deliberately not wired in - imposing a verdict
retypes text that is correct and returns a style whose derived stamp says so, so
it is a decision for a human holding a measured split, not something a backfill
does on its way past.

The survey is the style's own tally rather than a second implementation of it.
The tally is additive - summing per-value tallies is exactly tallying the
concatenation - so this repo cannot drift from the rule it is checking the first
time that rule moves.

**Two lines, because inserted positions are ours and not the model's.** The
`stored` ballot is the measurement; the `normalized` one is only where a backfill
would land, and it is printed only when the two differ. The guillemet rule
*inserts* a no-break space where a quotation carries none, and an inserted one
has no evidence to follow so it takes the tiebreak. Reporting the normalized
ballot alone would manufacture a split out of positions we created - measured on
`nist-sp800-53`, whose published French holds **no** ballot positions at all and
into which normalization would insert 939, every one of them narrow. A single
line would have called that a clean corpus set in U+202F.

**Measured 2026-08-10, every corpus then present: no split anywhere.** `grundschutz-2023`
274 positions, `grundschutz-2023-de` 326, both entirely U+202F; review snapshots
and proposals likewise; `nist-sp800-53` and `kubernetes-glossary` hold
none. Read that as a product of history rather than a property we hold:
everything was normalized either under the old unconditional rule or under the
era that followed it, whose tiebreak lands on U+202F. The split is a hazard for **new**
output - a pass whose model emits U+00A0 in some rows - which is the argument for
the line being printed on every run rather than the question being called
settled.

`WIDTH_SURVEYS` in `src/core/typography.ts` is deliberately not folded into
`STYLES`. The two no-break spaces are a French problem, which is why `surveyWidth`
ships on the `/fr` subpath and not on the barrel; a language absent from that
table has a style and no ballot, which is a different thing from having no style.
The two tables are allowed to disagree, and a missing key is not drift.

### The check-only rules, which nothing here runs yet

`check` reports a strict superset of what `normalize` fixes, and the unfixable
findings are the interesting half. For French: `mixed-no-break-space`,
`missing-punctuation-space` (which fires on `https://` shapes and so reports
rather than rewrites), and `straight-double-quote`. Rule ids carry no language
prefix, since a rule belongs to whichever styles list it.

`mixed-no-break-space` is covered, and at a better scope: the width ballot
above answers the same question across the whole registry instead of within one
value, which is the grain the defect actually lives at. The other two are not.
`straight-double-quote` is the one worth wiring next - a `"` in French output is
a defect no validator here looks at.

## Backfilling (`normalize-typography`)

Backfills text written before the module existed. Dry run by default; `--apply`
writes `items.target_json` **and nothing else**. Status, model, `prompt_hash` and
`attempt_count` record how a row was *produced*, which this does not change - the
mirror of the rule for a model-label rewrite, which must never touch
`target_json`.

### Review snapshots are reported, never written

A review run holds its own copy of the French and the exporters read only that
copy, so backfilling `items` alone leaves every workbook rendering the old
forms. Writing the snapshot as well is worse. **A review run's snapshot is what
its id was derived from**, so rewriting `target_json` in place leaves the run
disagreeing with its own hashes and no implementation can reproduce it again.
`grundschutz-2023`'s review run `e5c055f3` is such a run: 854 of its rows were
rewritten by an earlier `--apply`, and its stored analysis and snapshot hashes
reproduce under nothing. It stopped being evidence.

So the runs are **scanned and reported**, and not written. The
report is what tells you which runs are affected, and the replacement is the one
the review lifecycle already has: normalize the corpus, then `review-init` again.
A corrected corpus derives a different run id, so the corrected review is a new
run that says so rather than an old run quietly claiming to have reviewed text it
never saw. `ReviewStore` offers no method that could do the old thing, which is
the same argument stated as an API.

- It **refuses `--apply` on a target with `source.preTranslated`** unless
  `--force`. The in-pipeline rule cannot reach such a corpus by construction,
  and a command that reads the registry directly would walk straight through
  that protection and rewrite French that was imported as finished published
  text rather than produced here. Measured: it would otherwise have touched 771
  of NIST's 1189 rows.
- **A review run holds its own copy of the French**, so the corpus backfill
  alone does not reach a workbook and the shortfall is silent.
  `review_items.target_json` is the snapshot the reviewer read and
  `proposals_json` is what it wrote; the review exporters read only those two
  columns and never `items`. Backfilling `items` and re-exporting therefore
  produces a byte-identical workbook, which reads as "already clean". The two are
  scanned and reported apart, and only the corpus is written - see above.
- **Sequencing against review.** `review-finalize` resolves a
  `décision = corpus` cell from the text in the validated workbook, not from the
  registry. So a review workbook exported before normalization carries the old
  forms and finalizing it puts them back. **Normalize, then export the workbook
  that will be hand-annotated.**

### Which corpora are backfilled

`grundschutz-2023` (English) was backfilled on 2026-08-07, reversing a decision
from the day before, because its review deck was going out for human annotation
and would otherwise have shipped the 711/974 apostrophe split into a
deliverable. Applied: 818 corpus rows, then 854 rows of review run `e5c055f3`
(1142 snapshot fields, 266 proposal fields), which is the snapshot write
described above. `grundschutz-2023-de` needed only
the 4 proposal fields described above, its corpus being clean by construction.

`nist-sp800-53` (771 of 1189, `preTranslated`) is **not** backfilled and is
**not a pending migration**: it has no deck in flight, and a run whose
provenance is published is not quietly edited afterwards. **Backfill when a corpus is about to be published, not on a
schedule.**
