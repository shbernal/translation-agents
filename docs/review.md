---
doc-schema-version: 1
title: "Linguistic review"
summary: "The additive review lifecycle, the staged chain, and the rules that keep a run's provenance a true statement about what the reviewer read."
read_when:
  - Touching harness-adapter.ts, review.ts, review-export.ts, review-export-staged.ts, review-finalize.ts or calibration.ts
  - Running review-init, a pilot, or a full review pass
  - Changing a review prompt or the review schema
doc_type: "architecture"
---

# Linguistic review

Review is a second, additive lifecycle over an accepted corpus. It never
mutates accepted translations.

## Where the lifecycle lives

**The mechanism is `translation-harness`'s; the judgement and the rendering are
ours.** That split is the same one the translate pass makes: `initializeReview`, the run-id derivation, the consistency analysis,
`buildReviewSchema`, `buildReviewPrompt`, `validateReview`, `runReview`,
`resolveRunOutput` and `resolveDecisions` are all imported. What is left in this
repo is a bridge and four renderers.

| Ours | Reached through |
|---|---|
| a `TargetConfig` as a `ReviewJob` | `toReviewJob` in `harness-adapter.ts` |
| the workbook, the diff, the dropdown, the outline groups | `review-export*.ts` |
| the three French dropdown labels | `review-finalize.ts`'s three-entry map |
| an identifier family, for pilot selection | `calibration.ts` |
| the reviewer prompts, the terminology pack | `src/targets/<id>/`, per target |

The rest of this page is what those decisions are and why, plus the findings that
came out of running them. Anything about how a run id is derived, what a valid
verdict is or how a pass resumes belongs to the library's `docs/review.md`.

## Invariants

- Review state is additive and separate: `review_runs` / `review_passes` /
  `review_items` / `review_attempts` must never update `items`. It is a store
  contract term rather than a house rule.
- **No-change skip.** The review contract (`buildReviewSchema`) is
  `verdict: pass|change_proposed` plus a per-field `proposals` map of
  `string|null`. A reviewer never re-emits text it keeps: on `pass` (or any
  field left `null`) the proposal is absent, and every consumer falls back to
  the input wording for that field. Both review prompts state this explicitly,
  and a completed run bears it out: 145 of 148 field slots stored `null`, none
  stored `""`. **Empty reads as nothing proposed**, so a reviewer that emitted
  `""` keeps the value under review and says so in `warnings` rather than
  blanking the field. See the note below.
- `review-init` requires a fully accepted corpus and snapshots source and target
  values with per-row and whole-corpus hashes. The run id is derived from
  (profile, prompt, schema, terminology, analysis, corpus) hashes, so repeating
  it with identical inputs is idempotent; a different profile creates a parallel
  run.
- **`corpus-terms.json` is a report and nothing reads it back.** The CLI still
  writes the consistency analysis to
  `data/work/<id>/review/<run_id>/corpus-terms.json` because it is worth reading,
  but a run reproduces its own analysis from its own snapshot - hash included -
  so a pass no longer depends on a file. Deleting the run directory loses
  evidence, never state.
- **A row the target answered itself is settled before the reviewer sees it.**
  `review-init` seeds `outcome = 'pass'` (no proposal) for every row where
  `precomputed(source)` returns an answer and the corpus still carries exactly
  that answer, field for field (`settledByConstruction`). The value is fixed,
  not translated, so there is nothing to judge - and judging one fixed string
  once per row is as many chances to word it differently as there are rows (290
  of Grundschutz's 2125, an eighth of the run). The rows are still snapshotted,
  so the run covers the whole corpus and `review-export` renders them normally;
  a `pass` with no proposal is exactly what a reviewer who kept the wording
  would have produced. Any drift from the precomputed answer makes the row a
  normal row again and it goes to the reviewer. `precomputed_pass` on the init
  result reports the count.
- A profiled run binds provider, model and effort at init. `review` resumes
  against the stored binding and cannot switch providers. Proposals land only in
  `review_items`. A profile with a null `model` (`codex-medium`) records a
  pointer to the mutable config rather than a model name; prefer an explicitly
  modelled profile for any run whose provenance will be published. See
  [providers.md](providers.md).
- `review-export` reads immutable `review_items` snapshots (never live `items`),
  requires every selected run completed unless `--allow-partial`, and rejects
  runs with mismatched snapshot or schema hashes when comparing. The diff cell
  is a ts-xlsx `RichTextValue`: red struck deletions, emerald bold
  additions, with a whole-field fallback for very large rewrites. **It is a
  scanning aid, not the authoritative proposal.** A single-run export also
  appends, per field, a `décision` dropdown (corpus / proposition / custom -
  labels are the shared `DECISION_*` constants and must stay comma-free) and a
  blank custom cell; reviewed rows default to the proposition, the rest to the
  corpus.
- `review-finalize` reads a hand-validated single-run export back (locating
  cells by the shared `reviewColumnHeader`), resolves the chosen text per field
  through the library's `resolveDecisions`, and republishes through `export.ts`'s
  `targetOverrides` - so the final workbook reuses the publication layout and
  source-drift checks and nothing mutates `items`. The validated workbook lives
  in `data/reviewed/<id>/` (checked in, because it is manual work product),
  unlike the ephemeral `data/output/` it is derived from.
- **The dropdown labels are ours and the decision kinds are not.** The library
  knows `keep | proposal | custom`; the workbook says `Option 1 - corpus
  (traduction actuelle)` and its two siblings, because the person reading them is
  French and a published enum should not be. `review-finalize.ts` keeps a
  three-entry map in each direction.
- **The rows handed to `resolveDecisions` come from the workbook, not from the
  run.** `review-finalize` takes no `--run-id` on purpose: the workbook's corpus
  and proposition columns are what the human was looking at when they chose, and
  a second input could disagree with them with no way to tell which was meant.
  See the normalization sequencing note in [typography.md](typography.md).
- **A blank dropdown is a decision to keep, and is counted as one.** The export
  writes the column blank and somebody who reads a row and moves on has decided
  about it, so the reported counts partition every field of every row. On the
  NIST deck that is 1189 rows x 2 fields = 2378: 2313 keep, 60 proposal, 5
  custom.

### The pack freezes at `review-init`

`review-init` records the terminology hash as per-run provenance, and
`toReviewJob` re-reads the rendered `terminology.md` **once per invocation of
`review`**. So editing the pack between two passes over one run changes the
prompt the remaining pending rows receive while the recorded hash stays frozen,
which turns the run's provenance into a false statement about what was sent. The
drift guard in `test/termbase.test.ts` closes the obvious dodge of editing the
YAML without re-rendering.

Building the job once per invocation narrows the window to a pass boundary and
does not close it: a run spanning two passes is the ordinary case, not the
exception.

**Land every pack edit before `review-init`, and verify the recorded hash
resolves to a commit rather than to a working copy that has since moved on.** A
term discovered mid-run is owed an entry *after* the run is exported, not during
it.

### `severity` and `confidence` are graded vocabularies

Both are enums in the library's `buildReviewSchema` (`minor|moderate|major` and
`low|medium|high`, each plus null), validated on parse so a bad value fails the
row instead of being stored. They were free text, and a single run produced
`minor` 413, `major` 25, `medium` 7 and `moderate` 2 - two names for one middle
level.

**The two scales are disjoint, and the library asserts it.** The middle word is
what collided: `moderate` grades a defect, `medium` grades a belief. The finding
came from this repo's German run and the defaults are its measured answer;
`ReviewJob` lets a host override either list, and no target here does.

Two things the enum does not fix:

- **Severity has never been comparable between targets.** `grundschutz-2023`
  graded 393 rows `low` and 35 `moderate` with only 30 `minor`, `nist-sp800-53`
  put `none` on 1132 passing rows, and another target used five words across
  30 rows. Only `medium` was rewritten in the registries (36 rows in
  `grundschutz-2023`, 7 in the German target) because that is a synonym merge;
  `low`, `high` and `none` are a different scale and remapping them is a
  semantic decision nobody has taken. The enum stops this recurring but does not
  repair the history.
- **`confidence` may still carry no signal.** One full run returned
  `confidence: high` on all 447 proposals, so it could not be used to triage.
  Either drop it or give the prompt a reason to ever say anything else.

## Piloting a run

`review-pilot --size N` selects a manifest, then `review --pilot` runs it.

**A pilot is applied as a filter over what is eligible, never asked for by
name.** The store refuses an identifier it cannot offer, which is right when
somebody typed `--id` and wrong for a manifest: a manifest is selected once, and
by the second pass most of its rows have settled and are no longer candidates.
That is a fact about the manifest, not a mistake in the request, so `review
--pilot` selects the eligible rows and intersects. Running the same manifest
twice reports zeros rather than failing.

Two defects in the selector (`src/core/calibration.ts`) are known and matter when
reading a pilot's numbers:

1. **The manifest is not filtered on `outcome = 'pending'`**, so rows already
   `pass` by construction consume slots: a `--size 30` pilot reviewed 26.
   Nominal size is not effective size.
2. **Round-robin over `row_number` front-loads the sample.** Grouping by family
   and taking a cursor per family means the first picks per family are the first
   module's A1, A2, A3. One pilot came out 25 `Basis` / 1 `Standard` / 0 `Hoch`
   against a pending corpus of 563 / 867 / 405, and 10 modules of 111. It buys
   family coverage at the cost of every other axis. **Fine as a smoke test,
   useless as a change-rate forecast.**

A pilot's real value is the cheap place to find a systematic problem in the
prompt. Changing a prompt in response changes `prompt_hash`, so it means a new
`review-init` and discards the pilot rows, which is the correct price.

### A reviewer can propose against a documented convention

The German pilot's only `major` was the reviewer arguing that `DÜRFEN NUR ...`
should read `NE PEUVENT ... QUE` rather than `NE DOIVENT ... QUE` - contradicting
a decision this project had made deliberately and written into both prompts.
Accepting a proposal of that shape would have "fixed" the row into a guardrail
failure, and the exposure was 57 restrictions across 45 pending rows.

The fix was one paragraph: **the review prompt stated the rule but not its
reasoning, and the translate prompt had the sentence that forecloses the
misreading.** After porting it plus an explicit ban on the substitution, 0 of 10
probe rows introduced `PEUT`/`PEUVENT`, the offending row passed, and the
reviewer began arguing *for* the convention on rows that needed it. When a
reviewer contradicts a project convention at high severity, check whether the
reviewer prompt carries the reason and not just the rule.

### Evidence for the two-model split, from the row where it paid

`cyber-essentials` translates on `sonnet-5` and reviews on `opus-4-8`. On `4.5`
the first pass raised a warning of its own - it had expanded `MFA` to
`authentification multifacteur`, and asked whether the corpus preferred the bare
acronym. The reviewer kept the expansion and flagged, at `major` with high
confidence, that the row had rendered `should be chosen` as `doivent être
choisis`: a recommendation promoted to an obligation. **The first pass flagged
the cosmetic thing in the row and missed the one that changes meaning**, which
is the case for a second model in one sentence. Its issue note also recorded
what it deliberately left alone, which is what a useful review comment looks
like.

One caveat found in the same output: that note was written in **English** while
the other two proposals' notes were in French. Harmless, since a note is neither
prompt nor published text and no rule covers it, but the rationale column of a
French review workbook is not reliably French and a validator should not be
surprised by it.

### Why accepting every proposal is safe

"Accept every proposal" sounds more dangerous than it is, and the reason it is
safe is worth writing down.

Measured over a completed 79-row run: of the 148 field slots, **145 proposals
are stored `null`, 3 carry real text, and none is an empty string** (5 rows carry
a null `proposals_json` outright). The no-change skip does what it says, and a
kept field is genuinely `null` rather than `""`. Two independent things then keep
a wholesale accept honest:

- `proposedValue` in `review-export.ts` tests `entry?.verdict !==
  'change_proposed'` **before** reading the proposal, so a `pass` row renders a
  null proposition whatever it holds.
- The dropdown default is computed **per field, not per row**:
  `proposedValue(...) !== null ? DECISION_PROPOSAL : DECISION_CORPUS`. So on a
  `change_proposed` row, a field the reviewer left alone still defaults to the
  corpus. (The invariant above says "reviewed rows default to the proposition",
  which is the row-level shorthand; the code is finer than that and the
  difference is the whole of this note.)

**The value itself is guarded by the library.** `resolveDecisions` reads an
empty proposal, like an empty custom cell, as nothing proposed: it keeps the
value under review and records it in `warnings`, because an empty rewrite is a
cell somebody meant to fill in and reading it as "blank this field" would let a
slip delete text silently. `resolveRunOutput`, which a chained run resolves
through with no human and no warnings channel, does the same.

What remains is cosmetic and ours: the dropdown default tests `!== null`, so a
`""` proposal would still pre-select Option 2 against a blank proposition
column. It resolves to the corpus value with a warning rather than to an empty
cell.

### A custom cell is derived, never retyped

The invisible characters are what make this a rule rather than advice. French
copy here carries U+00A0 before a colon and U+2019 for an apostrophe, both
placed by the orthotypography normalizer, and both survive a round trip through
the workbook. Retyping a corrected sentence reintroduces a straight apostrophe
and a plain space, which reads identically in the cell and is wrong in the
export - and `review-finalize` republishes exactly what the cell holds. So a
custom cell is built by taking the corpus cell and substituting the span that is
wrong, asserting the span occurs exactly once; and where the correct wording
already exists elsewhere in the corpus, it is lifted from there rather than
composed. Corrections applied that way on `cyber-essentials`: `3.1`'s heading
was lifted verbatim from its four siblings, and `4.1`'s clause was one
substitution inside its own corpus cell.

### `review-finalize` is the export; do not run `export` after it

`review-finalize` already republishes through `export.ts`'s layout with
`targetOverrides`, so it *is* the publication step. Running plain `export`
afterwards builds a second workbook from the un-overridden corpus - same layout,
none of the validated decisions - and leaves it beside the real deliverable
under a name that does not say which is which.

### The two `--allow-partial` flags are unrelated

They share a name and nothing else. `review-init --allow-partial` snapshots a
corpus that is not fully accepted and **records that on the run**, permanently
qualifying its provenance; `requireAccepted` is what it overrides, and a run
meant to be published should never use it (accept or re-run the rows instead -
approving is not agreeing, and the warnings stay in `attempts` as evidence).
`review-export --allow-partial` only means "not every row in this run was
reviewed" and stamps nothing anywhere.

### A class of proposal for hand validation to watch

**Locally right, globally inconsistent.** A reviewer reads one row at a time. A
proposal to render `Kapselung` as `encapsulation` was defensible in isolation,
but the corpus already said `cloisonnement` in 10 of 12 rows, so accepting it
would have moved one row to the minority form and made the corpus *less*
consistent. Only a validator with the whole corpus in view can see this.

## Staged (chained) review (`review-export-staged.ts`)

A second, automated review flow layers ordered stages, each reviewing the
previous stage's output (for example: stage 1 = bilingual checker
`gpt-5-6-high`; stage 2 = monolingual coherence `opus-4-8`). It sits alongside
the dropdown flow above, which is untouched.

- **Chaining.** `review-init --base-run-id <run>` snapshots that completed run's
  *resolved output* (the library's `resolveRunOutput`: target merged with
  `change_proposed` non-null proposals) as the new run's
  `review_items.target_json`, instead of the live corpus. The source stays the
  corpus source. The resolved bytes feed the snapshot hash, so a stage's identity
  depends on its base's actual output: re-init is idempotent, a different base
  makes a different run. **The staged exporter calls the same function**, which
  is the point of it shipping once: two halves of one database each deciding what
  a resolved run means is how a chain and its rendering drift apart.
- **Monolingual.** `review-init --monolingual` selects
  `review.monolingualPromptPath` and hides the source. It is a property of the
  *job* now (`ReviewJob.showSource`, inverted), not a flag on the run, so a
  coherence pass and a fidelity pass are two jobs built from one `TargetConfig`.
  The run records `showSource` in its options and `review` reads it back to pick
  the prompt - never this invocation's flags, because `showSource` is one of the
  inputs the run id was derived from. Runs opened before the rename recorded
  `monolingual`; both spellings are read (`showSourceOf`), and a run recording
  neither cannot be resumed and says so.
- **The staged workbook** (`review-export-staged --run-id <s1> [--run-id <s2>
  ...]`, in stage order) renders per translated field:
  `source | corpus | (stageN review | stageN diff)* | final`. Each `stageN
  review` is that run's `resolveRunOutput`; each diff is
  `richTextDiff(previousResolved, thisResolved)`; `final` is the last stage's
  resolved value (latest = authoritative). The intermediates form a hidden Excel
  outline group (`outlineLevel`/`hidden`), collapsed toward the visible `final`
  (`collapsed`, `outline.summaryRight`), so the sheet opens showing comments,
  id, source and final. A free-text **Commentaires** column is first
  (write-only; not read back), tinted warm and boxed with a cell border, because
  an input cell must look like an input cell even when empty. Runs must cover
  the same rows.
- **A rejected sibling translation, for inspection** (`--compare-target <id>`).
  The two Grundschutz targets translate the same 2125 identifiers from two
  source languages, so the other target's corpus can be laid beside this chain:
  per field, `<label> - traduction via l'anglais (rejetée)` in `ROLE.rejected`
  (red header *and* red body tint) plus `<label> - écart avec la version
  finale`, a `richTextDiff(rejected, final)`. Four things it does deliberately.
  It reads the other registry's **corpus** (`translationsByIdentifier` over
  `items.target_json`), not a review run's resolved output, because that is the
  other target's translation of record. It keys on **identifier**, never row
  number: a row number belongs to one workbook, and an identifier the compared
  corpus lacks leaves a blank cell rather than borrowing a neighbour's text.
  Both columns stay **outside the outline group**, because the collapsed
  intermediates record how the final value was reached while these are what the
  workbook is being opened for. And it refuses a `--compare-target` with the
  **same `sourceLang`**, because then no header could say which column is which.
  The CLI opens the second registry with `openStore` alone, never `openRegistry`,
  which would re-ingest and could reset rows of a target this command only
  reads. Default output gains a `-comparaison` suffix so it never overwrites the
  plain chain. `comparisonLabel(sourceLang)` is a closed record over
  `SourceLang`, so a third source language is a compile error here rather than
  an English word surfacing in a French deliverable.
- **A stage is named by what it did, never by what ran it.** Headers read
  `revue 1 (bilingue)` / `revue 2 (monolingue)` - the ordinal plus whether the
  run showed its reviewer the source. **Model identifiers must not
  reach a rendered header**: the workbook is a deliverable, and a reader who
  sees a brand weighs the proposal by it. The mapping is not lost -
  `exportStagedReviewWorkbook` returns `stages: RunProvenance[]`, the CLI prints
  it beside the written path, and `review_runs` holds the durable copy.
  `review-export`'s multi-run comparison follows the same rule with
  `relecteur N`. Keep model names in the registry and in the docs, not in a
  cell.
- **Profiles.** `gpt-5-6-high` = codex/`gpt-5.6-sol`/effort `high`; stage 2 reuses
  `opus-4-8`. **`--provider review-mock` drives a whole review pass offline**,
  which `--provider mock` never could: the translate mock answers a translation
  schema and review prompts do not carry its `SOURCE_ROW_MARKER`. The two are
  separate registered names so neither can be handed to the other's pass by
  accident. Staged export tests still seed the store directly, because what they
  need is a run holding particular verdicts, not a run.
