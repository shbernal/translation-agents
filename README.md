# translation-agents

A framework for **AI-agent-driven translation of structured data**. One
TypeScript codebase drives the same lifecycle - ingest → translate → review →
export - for several translation *targets*, each described by a small config
object:

| Target | Source workbook | Fields translated | Direction |
|--------|-----------------|-------------------|-----------|
| `nist-sp800-53` | NIST SP 800-53 Rev. 5 controls | name, description | EN → FR |
| `grundschutz-2023` | BSI IT-Grundschutz 2023 requirements | title, description | EN → FR |
| `grundschutz-2023-de` | BSI IT-Grundschutz 2023 requirements, from BSI's German | title, description | DE → FR |
| `cyber-essentials` | UK NCSC Cyber Essentials requirements, decomposed | preamble, stem | EN → FR |
| `nis2-nl-en` | Dutch Cyberbeveiligingswet (NIS2), decomposed | preamble, stem | NL → EN |
| `nis2-nl-fr` | Dutch Cyberbeveiligingswet (NIS2), decomposed | preamble, stem | NL → FR |
| `kubernetes-glossary` | Kubernetes documentation glossary (CC BY 4.0) | shortDescription, definition, detail | EN → FR |

`kubernetes-glossary` is the odd one out and is here on purpose: it is the only
corpus in the repository that may be redistributed, so it is the one target whose
whole lifecycle can be run, tested and demonstrated without client data. See
[`data/source/kubernetes-glossary/README.md`](data/source/kubernetes-glossary/README.md).

The pipeline engine (providers, registry, worker pool, review lifecycle) is the
[`translation-harness`](https://www.npmjs.com/package/translation-harness)
package, and every workbook is read and written through
[`@shbernal/ts-xlsx`](https://www.npmjs.com/package/@shbernal/ts-xlsx).

## Quick start

No model, no API key and no network needed: the `mock` provider runs the whole
loop offline against the redistributable Kubernetes glossary.

```sh
pnpm install
node src/cli.ts --target kubernetes-glossary translate --provider mock
node src/cli.ts --target kubernetes-glossary status
node src/cli.ts --target kubernetes-glossary export --output kubernetes-glossary.xlsx
```

For a live run, put the `codex` or `claude` CLI on `PATH` and pass `--profile`
(see [docs/providers.md](docs/providers.md)). To add your own corpus, see
"Adding a target" in [docs/architecture.md](docs/architecture.md).

## How it works

- **Source is always an existing `.xlsx`.** Each target maps worksheet columns to
  named fields; `ingest` reads them into a normalized row. There is no PDF parsing
  here - upstream projects produce the source workbooks.
- **A target declares its source and destination languages.** Most read English;
  `grundschutz-2023-de` reads BSI's own German and the two NIS2 targets read Dutch,
  one of them publishing English. The engine, and one terminology canon per
  destination language, are shared; every linguistic judgement about the source
  (the prompts, the modal table) is the target's own. A language card per target
  refuses a prompt written in a third language, and a structural test keeps English
  out of a German prompt.
- **A SQLite registry** (`node:sqlite`) tracks every row through
  `pending → running → {succeeded | review_required | failed}`. Runs resume cleanly
  after an interruption or a quota pause. Translatable fields are stored as JSON
  maps (`source_json`, `target_json`), so one schema serves every target.
- **Pluggable providers.** Each row is one non-interactive Codex or Claude
  subprocess call, selected with `--provider`. The prompt and JSON output schema are
  generated from the target's field specs so they can never drift apart.
- **Guardrails** downgrade a row to `review_required` (never silently accept) on
  dropped references, bracket drift, suspicious length, identical output, or model
  warnings. Structural failures (wrong shape, identifier mismatch, blank-field
  contract) are hard, retryable failures.
- **Linguistic review** is a separate, additive lifecycle: it snapshots the accepted
  corpus, writes deterministic consistency evidence, runs a reviewer model, and
  exports a human-review workbook with a rich-text diff. It never mutates accepted
  translations. The lifecycle is `translation-harness`'s, like the translate one;
  the workbook, the diff, the dropdown and the French labels are this repo's.
- **Exported workbooks share one palette, and name no models.** Every sheet draws
  its colours from `src/core/theme.ts` (Tailwind's default palette). Review
  columns are labelled by position and by what the pass did (`revue 1 (bilingue)`),
  never by the model that ran it; the run-to-model mapping stays in the registry
  and is printed by the CLI on export.

## Layout

```text
data/source/<target>/*.xlsx   source workbooks (checked in)
data/work/<target>/           ignored: registry, attempt logs, review artifacts
data/output/<target>/         ignored: generated workbooks
data/reviewed/<target>/       checked in: human-validated review workbooks
src/core/                     the engine (target-agnostic)
src/targets/<target>/         config, prompts, language card per target
scripts/                      builders for generated source workbooks and stems files
test/                         node:test suites
```

## Requirements

- Node.js ≥ 24 (built-in `node:sqlite`; runs `.ts` directly via type stripping).
- `codex` and/or `claude` CLI on `PATH` for live translation/review.

```sh
pnpm install
```

## Commands

```sh
# Every command takes --target; the registry is created/synced on first use.
node src/cli.ts --target nist-sp800-53 status

# Translate eligible rows (Codex is the default provider)
node src/cli.ts --target grundschutz-2023 translate --limit 50
node src/cli.ts --target nist-sp800-53 translate --id AC-2 --provider claude

# The same requirements from BSI's German instead of the English edition; a target
# declares its source language and nothing English reaches its prompts. --profile binds
# provider, model and reasoning effort together, so a published run's provenance is not
# a pointer to whatever the machine's config file happened to say
node src/cli.ts --target grundschutz-2023-de translate --profile gpt-5-6-high

# Translate a repeated passthrough field (e.g. Cyber Essentials' `appliesTo`) once into a
# committed EN->FR dictionary; the export's `vocabulary` column applies it consistently
node src/cli.ts --target cyber-essentials build-vocabulary --field appliesTo --provider codex --model gpt-5.6-sol

# Accept a row held for review, then export once every row is accepted
node src/cli.ts --target nist-sp800-53 approve --id AC-2
node src/cli.ts --target nist-sp800-53 export
node src/cli.ts --target nist-sp800-53 export --allow-partial --output nist-partial.xlsx

# The same workbook for a reviewer outside the project: a comments column in
# front, the working columns collapsed behind an outline group. It reads the
# validated review workbook when there is one, and says which corpus it used
node src/cli.ts --target cyber-essentials export-external

# One source and every destination on one sheet, each source column followed by
# each destination's rendering of it
node src/cli.ts --target nis2-nl-en export-combined --with-target nis2-nl-fr

# Report (or --apply) typographic normalization over a corpus and its review runs
node src/cli.ts --target nist-sp800-53 normalize-typography

# Terminology packs are authored as terminology.yaml (French) and terminology.en.yaml
# (English); regenerate every target's terminology.md after edits
node src/cli.ts --target nist-sp800-53 termbase-render

# Scan translations against the target's termbase (advisory worklist; --json for agents)
node src/cli.ts --target nist-sp800-53 check-terminology
node src/cli.ts --target nist-sp800-53 check-terminology --json

# Rank the source corpus's own terminology candidates before authoring the pack
# (advisory). --against names an aligned counterpart target: same rows, same
# identifiers, other source language, so a term's counterpart is measured
node src/cli.ts --target grundschutz-2023-de analyze-terms --against grundschutz-2023

# Linguistic review (requires a fully accepted corpus)
node src/cli.ts --target nist-sp800-53 review-init --profile opus-4-8
node src/cli.ts --target nist-sp800-53 review-status --run-id <id>
node src/cli.ts --target nist-sp800-53 review-pilot  --run-id <id> --size 75
node src/cli.ts --target nist-sp800-53 review --run-id <id> --id AC-2
node src/cli.ts --target nist-sp800-53 review-export --run-id <id>
node src/cli.ts --target nist-sp800-53 review-export --run-id <a> --run-id <b>  # compare reviewers
node src/cli.ts --target nist-sp800-53 review-export-staged --run-id <s1> --run-id <s2>  # chained stages

# Validate the single-run export by hand (per field, pick a value in the
# "… - décision" dropdown), save it under data/reviewed/<target>/, then publish:
node src/cli.ts --target nist-sp800-53 review-finalize
```

Resume a paused batch with `translate --retry-failed` (optionally switching
`--provider`). Review resumes the same way with `review --run-id <id> --retry-failed`.
After a killed run, relaunch with `--reclaim-age 0` so its stranded claims are
released at once (see [docs/operations.md](docs/operations.md)). A registry
written before the schema moved into `translation-harness` is converted with
`migrate-registry`.

`review-export` (single run) writes, after each field's diff, a **décision**
dropdown - Option 1 (corpus), Option 2 (proposition), Option 3 (custom) - and a
blank custom-translation column. Reviewed rows default to Option 2, the rest to
Option 1. You validate the workbook, save it under `data/reviewed/<target>/`
(checked in, unlike ephemeral `data/output/`; see `data/reviewed/README.md`),
and `review-finalize` reads your decisions back to publish the final workbook,
never mutating the registry.

## Development

```sh
pnpm check           # typecheck + lint + test (all three)
pnpm run typecheck   # tsc --noEmit
pnpm run lint        # biome, then charcheck (no em dashes)
pnpm test            # node --test
```

[`docs/`](docs/index.md) holds the architecture and the invariants: the
`TargetConfig` contract, the registry, providers and what a row costs, the
review lifecycle, terminology, workbook styling, and the rule that keeps two
source languages from contaminating each other. [`AGENTS.md`](AGENTS.md) is the
short session-start briefing for an AI coding agent and routes into the same
pages.

## License

The source code and documentation are MIT; see [LICENSE](LICENSE).

The MIT license does not cover the workbooks and corpora under `data/source/`.
Those are third-party works (standards bodies, regulators and other
publishers) and stay under their owners' terms. The Kubernetes glossary under
`data/source/kubernetes-glossary/` is CC BY 4.0 and carries its own license
text and attribution. MIT on this repository's code does not relicense any of
them.
