# Code assistant guidance

`translation-agents` is a resumable translation pipeline (ingest -> translate -> review -> export) using coding agents (Claude Code and OpenAI Codex).

- Targets under `src/targets/<id>/`
  - `kubernetes-glossary` is the dummy target that can be used for reproduction and testing.
  - `node src/cli.ts --target kubernetes-glossary translate --provider mock`

- Main commands:
  - Run the CLI: `node src/cli.ts --target <id> <command>`
  - `pnpm check` (typecheck, biome, charcheck, tests) is the done gate

Each row is one non-interactive Codex or Claude subprocess. A SQLite registry
per target tracks every row, so a pass resumes cleanly after an interruption.

- `translation-harness`: the engine.
  - Provider layer
  - Model contract
  - Registry
  - Resumable worker pool
  - Review lifecycle

- `@shbernal/ts-xlsx`: workbook layer
- `@shbernal/typography`: orthotypography styles

IMPORTANT: Report defects upstream instead of working around them.

`src/core/harness-adapter.ts` is the whole of what binds this project to
`translation-harness`, and everything that file attaches - the two prompt
templates, the French orthotypography, the termbase's projection and its
matcher, the terminology pack - is a concern the library deliberately does not
have. The per-row glossary is the sharpest case: the *mechanism*
(select, render, digest) moved into the library at `glossaryHook`, and what
stayed is the two things it declines to decide - what a term's forms and line
are (`glossaryTerms`) and what "occurs in" means (`sourceMatcher`), which is why
`text-match.ts` never had to be published. Orthotypography went the same way and
lands in the same place: the rules are `@shbernal/typography` and what stayed is
which style a target gets, because a style is a plain `{ id, normalize }` that
satisfies `job.normalize` structurally and neither package imports the other. The
library sees a free-text `targetLang` and the package refuses to guess a language,
so the mapping has to sit in the one place that knows both. What is still ours in
`src/core/`: ingestion and the workbook layer, the review *renderers* (the
workbook, the diff, the dropdown, the staged outline), the terminology machinery,
the typography binding and its backfill, pilot selection, and the export theme.
Both `toJob` and `toReviewJob` are in the adapter, and a review job carries a
translation job, so the two lifecycles cannot disagree about what a field is.

## Rules that must not be broken

These are the ones an agent can violate in the first five minutes. Everything
else is in `docs/`.

- **`data/source/*` is immutable input.** Never edit it. A defect in a source
  workbook is reported upstream, never patched.
- **`data/work/` and `data/output/` stay out of git** (they are `.gitignore`d);
  export QA renders to the OS temp directory. `data/reviewed/<id>/` *is* checked in, because
  a hand-validated workbook is manual work product.
- **Per-attempt logs under `data/work/<id>/attempts/` are evidence.** Do not
  delete them.
- **Each row commits in its own transaction.** Preserve that isolation or
  resume, quota-pause and worker-pool semantics all break.
- **Regenerate after editing `src/targets/terminology.yaml`**: run
  `termbase-render`, or the drift guard in `test/termbase.test.ts` fails. A pack
  edit during an open review run corrupts that run's provenance - land it
  before `review-init`.
- **No em dashes (U+2014)** in source, docs, prompts, the header and label
  strings rendered into workbooks. Use a hyphen or restructure. `charcheck`
  enforces it repo-wide, configured in `charcheck.config.ts` and run by
  `pnpm run lint:text` and `test/no-emdash.test.ts`, so `pnpm check` and CI
  both fail on one.
- **A prompt is written in the origin language or the destination language,
  never a third.** Each target declares all three in
  `src/targets/<id>/languages.yaml` (`source`, `target`, `prompts`, and nothing
  else); `source` and `target` restate `config.ts` and `test/languages.test.ts`
  holds them to it. `assertPromptLanguage` runs when a flow launches, so a
  target that breaks the rule fails the pass rather than a lint step. It is
  `grundschutz-2023-de` that breaks it today, knowingly: it reads German and
  writes French with both prompts in English, and its next run is blocked until
  they are rewritten. The other half of the risk - a code change putting English
  terms into a German prompt wholesale - is the structural test in
  `test/termbase.test.ts`.
- **Never write tests that make live model calls.** `--provider mock` runs the
  whole loop offline and deterministically.
- **Pass `--profile` or an explicit `--model`** on any run whose provenance will
  be published. Without one, a run records `config-default`, a pointer to the
  provider CLI's local config, which can change at any time.
- **Run a long pass as bounded foreground chunks, never as one backgrounded
  command.** Backgrounded agent runs have been killed silently and repeatedly.
  See [docs/operations.md](docs/operations.md).

## Where the documentation is

Read the page that owns the subject *before* changing the code, not after.

| About to touch | Read |
|---|---|
| `types.ts`, `ingest.ts`, `registry.ts`, `harness-adapter.ts`, `export.ts`, or adding a target | [docs/architecture.md](docs/architecture.md) |
| A provider, a model profile, or anything about what a row costs | [docs/providers.md](docs/providers.md) |
| A target's validators or a modal table | [docs/guardrails.md](docs/guardrails.md) |
| `review*.ts`, `calibration.ts`, or a review prompt | [docs/review.md](docs/review.md) |
| `terminology.yaml`, `glossary.ts`, `terminology-check.ts`, `term-analysis.ts`, `vocabulary.ts` | [docs/terminology.md](docs/terminology.md) |
| `typography.ts`, backfilling a corpus, or upgrading `@shbernal/typography` | [docs/typography.md](docs/typography.md) |
| `theme.ts`, or any exported workbook | [docs/workbooks.md](docs/workbooks.md) |
| A target with a non-English source | [docs/multilingual-sources.md](docs/multilingual-sources.md) |
| Running or settling a pass | [docs/operations.md](docs/operations.md) |
| The German Grundschutz target specifically | [docs/grundschutz-2023-de.md](docs/grundschutz-2023-de.md) |
| The Cyber Essentials target specifically | [docs/cyber-essentials.md](docs/cyber-essentials.md) |
| Either NIS2 NL target, or a target publishing something other than French | [docs/nis2-nl.md](docs/nis2-nl.md) |

[docs/index.md](docs/index.md) is the map, and it also states what belongs in
`docs/` and what belongs in a commit message.
