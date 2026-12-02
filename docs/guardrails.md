---
doc-schema-version: 1
title: "Guardrails"
summary: "Why the normative-modal check exists, how the per-language level tables are split from the counting loop, and what the length-ratio bounds turned out to be."
read_when:
  - Changing a target's validators
  - Adding a modal table for a new source language
  - Interpreting a review_required queue
doc_type: "reference"
---

# Guardrails

`validateResponse` (from `translation-harness`) runs structural checks (shape,
identifier match, blank-field contract) then generic and per-target validators.
Structural failures are hard, retryable failures; content findings downgrade a
row to `review_required` and never silently accept it.

The split follows the one this page already argued for the modal tables. The
counting loops and the structural contract are mechanism and are the library's;
which words mark which requirement level, and which reference pattern a corpus
uses, are judgements about one source language and stay here, in the target
that makes them. `test/validation.test.ts` tests the composition, not the
library.

## Normative modal force (`modalForceShiftsFor`)

A requirement is binding because of its modal, and until this check existed
nothing in the pipeline looked at one. The Grundschutz first pass found the
failure mode: French idiom pulls an English impersonal passive (`it MUST be
considered`, `care SHOULD be taken to`) toward `il convient de`, which is good
French carrying no modal verb at all. The row keeps its shape, its identifier
and its references, passes every other guardrail, and exports clean while a
binding obligation has quietly become a suggestion. It hit roughly 1% of rows,
including a `MUST` in a requirement about remote maintenance of classified IT.

Two changes, doing different jobs. **The translate prompt prevents it**: rule 2
forbids the modal-free impersonals by name and requires recasting the sentence
to give the modal a subject, and rule 6 (which asks for impersonal register, and
was what pushed the model into them) explicitly yields to rule 2.
**`modalForceShiftsFor` catches whatever gets through**, as an opt-in validator
on the target.

Design points worth keeping:

- **Per level, not in total.** `MUST`/`SHOULD`/`MAY` are counted separately, so
  a `MUST` rendered as `DEVRAIT` shows up as one level short and another long. A
  single total would hide the swap, which is the more serious defect.
- **Case-sensitive, capitalised forms only.** BSI's own casing is inconsistent -
  a lowercase `should` appears among the capitalised ones - and mirroring the
  source's case is the correct translation, so comparing case-sensitively is
  what separates a real shift from a faithfully mirrored lowercase.
- **A review reason, never a hard failure.** `TransientFailure` would retry, but
  `buildPrompt` runs once outside the retry loop, so a retry is a blind resample
  with no corrective signal. Worse, French legitimately splits and merges
  sentences, so forcing the count to match would pressure a rewrite that
  satisfies the counter and damages the French. The check reports; a human
  decides.
- **Both directions.** A French surplus can mean a lowercase source modal was
  promoted into a scannable requirement, so it is reported rather than assumed
  to be a benign sentence split.
- **Translated fields only.** Passthrough columns are absent from `translated`
  and excluded from the comparison, so they cannot contribute a phantom source
  modal.
- **The counting loop is mechanism; the word list is target data.**
  `modalForceShiftsFor(levels, ctx)` is the library's and does the counting;
  each table lives with the target that opts in. The English one is
  `src/targets/grundschutz-2023/modals.ts`, whose `modalForceShifts(ctx)` binds
  it as a validator; the German one is
  `src/targets/grundschutz-2023-de/modals.ts`. Two modal tables twenty lines
  apart in one shared file would invite a future edit to harmonise them, and
  harmonising them is the one thing that must not happen. See
  [multilingual-sources.md](multilingual-sources.md).

### The German table (`GERMAN_MODAL_LEVELS`)

| level | source | target |
|-------|--------|--------|
| MUSS | `MUSS`, `MÜSSEN`, `DARF`, `DÜRFEN` | `DOIT`, `DOIVENT` |
| SOLLTE | `SOLLTE`, `SOLLTEN` | `DEVRAIT`, `DEVRAIENT` |
| KANN | `KANN`, `KÖNNEN` | `PEUT`, `PEUVENT` |

- **`DARF` / `DÜRFEN` is a MUSS-level modal, not a level of its own.** `DARF
  NICHT` is a prohibition and `DARF NUR` a restriction, and both bind as hard as
  `MUSS`; French renders both with a capitalised `DOIT` / `DOIVENT` (`NE DOIT
  PAS`, `NE DOIT ... QUE`), which is what makes them countable at that level.
  Matching the bigram would not work: German word order separates the parts
  (`DÜRFEN vertrauliche Daten NICHT vom Betriebssystem ...`), a third
  construction negates a noun instead (`Es DÜRFEN KEINE unsicheren Versionen
  ... eingesetzt werden`), and `DÜRFEN NUR als Notfallkonten dienen` carries no
  `NICHT` at all. 80 of the corpus's 134 `DARF` / `DÜRFEN` are not followed
  immediately by `NICHT`, so the token is counted wherever it appears.
- **The `KANN` row counts zero on the source side** and is kept anyway: German
  Grundschutz has no capitalised MAY level, so the row exists to report a French
  `PEUT` invented where the German granted no permission. It costs one regex.
- **`MUSS NICHT` occurs zero times in the corpus**, so the exemption reading
  ("need not") that an English `MUST NOT` never has cannot arise here either
  way.

Any escape from the construction lands as a count difference (`il faut`, `il
est nécessaire de` and a lowercase `doit` all contribute no capitalised modal),
which is what makes the check a reliable detector rather than a spot inspection.

### Capitalisation is the normative marker, and it is a project-wide premise

A lowercase French `doit` is prose in exactly the way a lowercase German `soll`
is. The guardrail's case-sensitive counting is built on that premise, and a
reviewer objecting that a lowercase `soll` was rendered `doit` is being
over-strict rather than finding a defect. This was ruled on explicitly when one
review pass raised the objection on 22 rows and called half of them `major`.

The corollary held up under inspection: a sweep found 12 rows with lowercase
`devrait`/`devraient`, and in all 12 the German itself has a lowercase `sollte`
and the French mirrors the case exactly. BSI's Edition 2023 is internally
inconsistent about capitalising its own modals, and the translator reproduced
that faithfully instead of tidying it, which is precisely the behaviour
case-sensitive counting is meant to preserve.

### Repairing a corpus translated before a prompt fix

`translate --redo --id <id>`, because normal selection never returns a
`succeeded` row and these rows carry no warning to put them in the review queue.
`--redo` widens selection to every settled status and the CLI refuses it without
explicit `--id`s, so it can never retranslate a corpus by accident. The English
Grundschutz pass ran this over the 15 rows an audit named: all 15 came back
clean and the audit went to zero across 1835 rows carrying modals. `CON.7.A10`
is the worked example, `Il convient notamment de prendre en compte les lois ...`
becoming `Les lois ... DEVRAIENT notamment être prises en compte`. Rows repaired
this way carry the new `prompt_hash`, so which prompt produced a row stays
auditable.

## The length-ratio bounds are not a per-language calibration

`genericReviewReasons` flags a combined length ratio outside `0.45 - 2.25`.
Those bounds were calibrated on English to French, and the German pass expected
to have to widen them: German writes as one compound token what French writes as
a four-word prepositional phrase, several times per description, so the
distribution should sit higher.

**Measured over 1835 model-answered German rows: p50 1.107, p95 1.278, p99
1.384, max 1.680, min 0.784, and zero rows outside the bounds.** The widest row
in the corpus uses 75% of the headroom to the ceiling. The pilot's p50 of 1.099
predicted the corpus p50 to three decimal places over a corpus 130 times its
size; only the tails moved, which is what tails do.

So **no `TargetConfig` knob was added.** The compound argument is real per word
but is diluted by the rest of the sentence, and BSI's German is itself verbose
in the passive constructions the corpus is built from. The bounds are loose
enough that the source language does not reach them. Recorded with the reason as
well as the number: this check existed because the prediction was plausible, not
because there was evidence for it, and 1835 rows is enough to say the prediction
was wrong.

## What they say about a translation nobody here wrote

Everything above measures the guardrails against output this project produced.
That is the case they were tuned on, and it cannot answer the obvious question:
would they reject a good translation somebody else made?

`kubernetes-glossary` carries one. Upstream ships its own French edition of the
same entries, and `test/kubernetes-glossary.test.ts` puts all 77 aligned
pairs through `validateResponse` with that target's real job - library defaults,
French orthotypography, and the target's two reference-preservation validators.

**Three rows fail structurally and six trip a generic check.** Every one is a
true positive, and all of them have the same cause: the French pages track an
older revision of the English, so the two languages are not always saying the
same thing. The three failures are a French entry answering a field the English
leaves blank, and two leaving out a `detail` section the English has. The six
are five bracket-count differences and one length ratio, all from the same
drift. Nothing was flagged for being translated differently than we would have
translated it.

The reference-preservation validators find more, and are supposed to: 11 of the
77 drop or redirect a link the English source carries. A live pass over 15 of
those rows kept 8 of 8 link targets where upstream's French kept 4 of 8 - which
is a statement about a stale page rather than about a translator, but it is also
the clearest evidence there is that the check works on material nobody wrote for
it.

The number to carry forward: on independent human translation, the generic
guardrails flag under 8% and the flags are readable. They are not a filter for
prose that is merely unlike ours.
