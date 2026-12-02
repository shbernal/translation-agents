---
doc-schema-version: 1
title: "Architecture"
summary: "The TargetConfig contract, the registry and its data invariants, and the concurrency model."
read_when:
  - Changing src/core/types.ts, ingest.ts, registry.ts, harness-adapter.ts or export.ts
  - Adding a translation target
  - Reasoning about resume, claiming or the worker pool
doc_type: "architecture"
---

# Architecture

Each target (`src/targets/<id>/`) is data: a source-workbook mapping, a domain
prompt, a few validators, and an output layout. The engine is written once
against the `TargetConfig` contract, and it reads and writes workbooks through
`@shbernal/ts-xlsx`.

## Where the engine lives

The target-agnostic half of it is not in this repo. `translation-harness` is an
ordinary registry dependency and owns the provider layer, the model contract
(prompt, response schema, `prompt_hash`, `input_hash`), the registry schema and
the resumable worker pool. What stays here is everything that knows about *this*
corpus: reading a workbook into rows, the review lifecycle, the terminology
machinery, French typography, and the export theme.

The seam is one file, `src/core/harness-adapter.ts`. `toJob` turns a
`TargetConfig` plus this run's termbase into the library's `TranslationJob`, and
this project's remaining concerns attach there through hooks the library exposes
for exactly that purpose:

| Ours | Library hook | Why it is not in the library |
|---|---|---|
| `loadPromptTemplate(dir, path)` | `promptTemplate` (text) | Resolving a path inside a target directory is our layout |
| `typographyFor(targetLang)` | `normalize` | One target language's orthographic conventions |
| `glossaryTerms(termbase, lang)` | `glossaryHook`'s `entries` | Which forms a term has and what its line says |
| `sourceMatcher(lang)` | `glossaryHook`'s `matcher` | What "occurs in this row" means in French and German |
| `config.promptContext` | `promptExtras`, composed | What one corpus's rows need from each other |

`promptExtras` is one slot and the glossary occupies it, so `withPromptContext`
composes rather than replaces: glossary block first, then the target's own. A
target that sets no `promptContext` gets the hook back untouched and keeps the
`prompt_hash` it always had, which is what makes adding this to a half-translated
corpus safe.

The glossary fills two slots, `promptExtras` and `promptSalt`, and both come
from the library's `glossaryHook`, which derives them from a single entry list:
the injected block and the salt recording which pack produced it cannot get out
of step if there is only one place they come from. What crosses is narrow:
`TermEntry` there is `{ match, render }`, forms the library compares and a line
it copies, so every French decision stays in `glossary.ts` and `text-match.ts`
never had to leave this repo. The matcher seam is why: it is a predicate, so the
library composes no pattern and needs to know nothing about an eszett or an
elided article.

The review side takes none of this. The library offers no counterpart to
`glossaryHook` there, and this project would decline one anyway, for two
reasons of which the second is the durable one: the reviewer's pack is already
in the run id through `terminologyHash`, and what this project hands the
reviewer is not a flat list - `renderMarkdown` groups by domain and splits off
a `Canon français` section, which `glossaryBlock` cannot express. So the same
pack goes through the library on the translate side and around it on the
review side.

`toRecords` maps ingested `SourceRow`s to `SourceRecord`s and is near enough an
identity function, which is the point: `ingestSource` was already producing the
right shape minus the field-spec coupling. `sourceColumn` is a property of one
workbook and stops at this boundary.

Two consequences worth knowing before you change anything here. The
`prompt_hash` is the library's now, so a change to `buildPrompt` or to what
`promptSalt` carries invalidates resume for every corpus; and the registry
schema is the library's too, which is what `migrate-registry` exists for (see
below).

## The TargetConfig contract (`src/core/types.ts`)

A target maps source worksheet columns to named `FieldSpec`s. `translate: true`
fields are sent to the model; `false` fields are passthrough. The engine derives
everything else from that:

- **Ingestion** (`ingest.ts`) reads the `.xlsx` into normalized rows and hashes
  each row's identifier plus source fields (`input_hash`) to detect source
  drift. A target with `source.preTranslated` (NIST) also imports finished
  target columns and seeds those rows `succeeded`, so a done corpus wires up
  with zero model calls.
- **The model contract** (`buildPrompt` and `buildResponseSchema`, from
  `translation-harness`) generates the prompt and the JSON output schema from
  the translatable fields, so they cannot drift. Every target speaks the same
  shape: `{ identifier, translations: {<field>: string|null}, warnings }`.
- **Guardrails** (`validateResponse`, from `translation-harness`) run
  structural checks (shape, identifier match, blank-field contract) then
  generic and per-target validators. See [guardrails.md](guardrails.md).
- **Export** (`export.ts`) builds a fresh workbook from the registry per the
  target's `ExportLayout`. It never mutates the source. Reading the corpus and
  laying it out are two functions, because `export-external.ts` renders the same
  corpus a second way - see [workbooks.md](workbooks.md).

### `promptContext` and `derived`

Two optional hooks for a corpus whose rows are not independent of each other.
Cyber Essentials is the case they were written for, and
[cyber-essentials.md](cyber-essentials.md) is the worked example.

- **`promptContext(source)`** returns a per-row block appended after the
  glossary and before the output contract. It reads the row's *whole* source
  record, which is the difference from the payload: `buildPrompt` puts only
  translatable fields there, so a passthrough column has no other way to reach
  the model. Derive what it returns from source fields, never from a file read
  at prompt time - then it is inside the row's `input_hash` and changing it
  resets exactly the rows it reaches, instead of changing what rows receive with
  nothing recording that it had.
- **`derived(rows)`** is called once with every accepted row and returns the
  extra French fields each identifier contributes to a `derived` export column.
  Composition is not a per-row operation, so nothing visible from a single row
  can build text that quotes rows the engine answered separately. Export refuses
  to publish if the hook does not answer every row a `derived` column names, for
  the same reason a missing vocabulary entry fails the publish rather than
  emitting a blank cell.

**Compose rather than translate whenever a column is a function of others.** A
translated copy costs a model call per occurrence and lets one sentence come
back worded several ways; a composed one cannot drift by construction.

### `precomputed`

An optional hook (`precomputed` on `TargetConfig`, carried across as
`TranslationJob.precomputed` and run by the library's runner) that lets a
target answer a row itself, for values knowable up front. It serves two
different purposes, and the difference matters when reasoning about drift:

- **A tombstone.** One fixed answer repeated over many rows. Grundschutz's 290
  retired requirements are one fixed title and one fixed description, an eighth
  of the corpus. Zero answered rows means the source has been rephrased.
- **A committed value.** One answer per row, read from a hand-checked file that
  is part of the corpus, so that a value a human settled is never re-asked.
  Cyber Essentials' five lead-in-only rows work this way. Zero answered rows is
  the normal first-pass state, and two rows sharing an answer is the bug.

- The returned fields go through the same `validateResponse` as a model answer,
  so the contract is identical. The row costs no subprocess and skips the
  inter-row delay, which paces a provider that was not called.
- No `attempts` row is written, because that table means "one invocation with
  its retained logs". `items.model = 'precomputed'`
  (`PRECOMPUTED_MODEL_LABEL`) is what records how the row was resolved.
- **Match the whole source value, never a prefix**, so a row that only
  resembles the pattern still reaches the model.
- `test/precomputed.test.ts` holds a drift guard: it fails if the source stops
  matching, which would silently put those rows back on the model and let one
  concept be worded several ways. Its `PRECOMPUTED_SHAPE` table is where a new
  hook declares which of the two kinds it is; the guard asserts opposite things
  for each, so it refuses to run against a target that has not said.

## Registry and data invariants (`src/core/registry.ts`)

- Each target has its own registry: `data/work/<id>/registry.sqlite3` (WAL).
  Schema is `items` / `runs` / `attempts` plus `review_runs` / `review_passes` /
  `review_items` / `review_attempts`. Translatable fields live in JSON columns
  (`source_json`, `target_json`), never per-field columns.
- **Both halves belong to `translation-harness`, and they are stamped
  separately.** `sqliteStore(path).review(runId)` hands back a review store over
  the same connection, so one file is one transactional world and a review run
  cannot half-commit against the corpus it reviews - by construction now rather
  than by us applying our own DDL to somebody else's handle. Two stamps because a
  host who never reviews must never be migrated for review: the translate half
  is `PRAGMA user_version`, the review half is a row in `schema_versions`.
- The library refuses to open a half stamped at a version it does not write,
  rather than run new code against an old layout. `openStore` asks first, so the
  failure names `migrate-registry` instead of arriving as an error about two
  numbers.
- `migrate-registry` is a wrapper over the library's `migrateRegistry(path)` with
  both plans passed, and reports each half. Every refusal runs before the backup
  is taken, so a file that cannot be migrated is left byte-identical; the copy is
  named for the versions it was taken at. The translate step is additive
  (`items.run_id`, and a uniqueness guarantee on `attempts(row_number,
  attempt_number)`); the review step rebuilds `review_runs` alone, one row per
  run, moving its seven hash columns into one `inputs_json` bag under the names
  the run id derives them from. Each half then takes a second step (1 -> 2) that
  adds `claimed_from`, the column a claim writes what it displaced into. No
  corpus value and no verdict is rewritten.
- A caller running its own `SELECT *` declares the columns it selects
  (`ItemRow` in `registry.ts`). The library hands out a camelCase `Item` with
  the JSON columns parsed and deliberately does not publish its DDL as a type,
  so the column names are not frozen by a dependency.
- `initialize` is idempotent: an unchanged `input_hash` keeps a row's
  translation; a changed hash resets only that row to `pending`. It refuses to
  run if the registry holds a row absent from the current source.
- Statuses: `pending -> running -> {succeeded | review_required | failed}`.
  `review_required` means a guardrail fired and a human must `approve` or
  retranslate.
- Per-attempt `response.json`, `stdout.log` and `stderr.log` are retained under
  `data/work/<id>/attempts/<run_id>/` for auditability. Do not delete them.
- **Never edit `data/source/*`**; treat it as immutable input. Keep
  `data/output/` and `data/work/` out of git (they are `.gitignore`d); export QA
  renders to the OS temp directory. `data/reviewed/<id>/` is the exception and *is* checked
  in, because a hand-validated workbook is manual work product.

## Concurrency (`translate --concurrency N`, `review --concurrency N`)

Default **1**, which is the serial flow unchanged - nothing differs for anyone
who does not ask for it. Above 1, N workers pull from a shared cursor over the
candidate list, claim a row, and run the existing per-row body untouched.

- **What makes it safe is that `node:sqlite` is synchronous and JS is single
  threaded**, so one `tx()` cannot interleave with another and no locking is
  needed. The only place a worker yields is the provider `await`. Each row keeps
  its own transaction and its own attempt files, so resume semantics are exactly
  what they were.
- **`tryClaim` is the other half.** Test and move in one statement, `null` to
  the loser. Within a process the cursor already hands out distinct rows; the
  claim is what makes a *second CLI process* on the same registry safe. The same
  statement records the status it displaced in `claimed_from`, so releasing a row
  restores what it was rather than assuming `pending` - which is what makes a
  hard kill mid-`--redo` cost nothing: those rows already held an answer.
- **Stopping is one decision with three reasons** (`stop.interrupted` from
  SIGINT, `stop.paused` from a quota failure, `stop.fatal` from a non-transient
  error). All three stop workers *pulling*; rows already in flight finish,
  because they are work already paid for. A fatal error is recorded once after
  the pool drains, not at the moment it is thrown, so it cannot clobber the
  attempts of workers about to finish perfectly good rows.
- **A run never leaves a row claimed.** `unclaim` sweeps every row the run
  claimed that is somehow still `running`, back to its `claimed_from`. Ordinary
  paths always settle their row, so this normally changes nothing; it exists
  because a stranded `running` row is invisible to every selection filter and a
  resume would silently skip it until `reclaimStale`'s 30-minute cutoff.
- **`--delay` is per worker**, and `--help` says so. It paces one provider
  conversation, so the effective rate is roughly `N / (latency + delay)`.
  Repurposing it as a global rate limit would be a different knob wearing the
  same name, silently changing what an existing run means.
- **Progress is `[completed/total]`**, not `[position/total]`: rows settle out
  of order and a position would claim progress the run has not made. The
  precomputed line shares the counter.
- `concurrency` is recorded in the run's `options_json`, so a finished run's
  throughput is auditable beside its timeout and attempt budget.
- **`review` uses the same pool and the same claim**: `review_items` carries
  `outcome = 'running'`, a `tryClaim` and a `pass_id`, so a second process on
  the same run is refused the rows the first holds.

### Releasing a stranded claim: two sweeps and a flag

A stranded `running` row is invisible to every selection filter, so a relaunch
under-reports the work available until something releases it (it reached 15 rows
during the German Grundschutz pass). `translate` and `review` both run two
sweeps before selecting, because there are two ways a claim outlives its process
and only one of them can be settled without a clock.

- **`releaseSettledRunClaims()` is the clock-free half.** It releases every row
  whose claiming run is already recorded as ended, no cutoff involved, because
  `finishRun` runs after every worker has returned: a settled run holds nothing
  in flight and any row still claimed is stranded. What reaches it in practice is
  the fatal path - `runAgentBatch` records the run `failed` and rethrows
  *without* unclaiming, deliberately, since the store is often what broke.
- **`reclaimStale(ageMinutes)` is the other half, and it needs the clock.** A run
  killed outright never records anything, so its rows look exactly like the rows
  of a run that is merely slow, and the library cannot tell them apart. Its
  30-minute default is tuned for "the machine died" rather than for a resume that
  starts ten seconds later.

**`--reclaim-age <min>` is where the operator's knowledge goes.** Relaunching by
hand after a kill, they know no other process holds those rows, which is the one
thing the library cannot know; `--reclaim-age 0` releases every claim at once.
It stays opt-in because a second CLI process on the same registry is supported
and is exactly what a zero cutoff would rob. A released row goes back to its
`claimed_from`, so sweeping a `--redo` that was killed costs nothing.

Both halves of the registry are affected: a review row is claimed like a
translate row, so a killed review strands rows exactly as a killed translate
does. Both sweeps and the flag apply to it identically.

## Adding a target

Create `src/targets/<id>/` with a `config.ts` (a `TargetConfig`), a
`prompts/translate.md`, a `prompts/review.md` and a `languages.yaml` (the
language card: `source`, `target`, `prompts`; no flow launches without it);
register it in `src/targets/index.ts`; drop its source workbook under
`data/source/<id>/`.

If it translates out of something other than English, set `sourceLang` and read
[multilingual-sources.md](multilingual-sources.md) first: both prompts are
written fresh, and the language-specific tables live in the target directory.
If it publishes something other than French, read [nis2-nl.md](nis2-nl.md): the
terminology canon and the typography style are both chosen by `targetLang`.

`kubernetes-glossary` is the one worth reading as a model, because it is the
smallest complete target and its corpus is public, so its tests can be run and
its rows printed. Two of its choices generalize:

- **A source workbook may be generated.** Its rows come from a committed JSONL
  corpus, built by `scripts/build-glossary-workbook.ts` from a module in the
  target directory, and a test regenerates the sheet and compares it cell by
  cell. Ingestion is unchanged and does not know the difference. Anything that
  arrives as text rather than as a workbook can enter this way.
- **A target may decline the termbase.** With no `review.terminologyPath`, no
  term reaches its prompts and `promptExtras` returns nothing. That is the right
  answer for a corpus with no relationship to the French security canon, and it
  costs nothing: the hook stays wired, it simply has no entries to inject.
