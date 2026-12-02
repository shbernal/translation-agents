---
doc-schema-version: 1
title: "Providers and harness cost"
summary: "How a row reaches a model, and what an agentic CLI injects around it that a translation row cannot use."
read_when:
  - Adding a provider, or changing the flags a provider is invoked with
  - Reasoning about what one row costs
doc_type: "reference"
---

# Providers and harness cost

Each row is one non-interactive subprocess. The layer lives in
`translation-harness/providers`. Everything in this page describes that layer;
what is local is the CLI's choice of which provider to register and how it is
named on the command line.

## The layer

- The registry is open: `registerProvider(name, invoker)` adds one and
  `providerNames()` is what drives the CLI's `--provider` choices and its help
  text. `codex` and `claude` register themselves on import; `mock` does not,
  and `src/cli.ts` opts in explicitly with `registerMockProvider()` - a
  provider that fabricates plausible French should not be one typo away from a
  production run.
- `mock` is an offline provider (`--provider mock`): it launches no subprocess,
  parses the prompt's source payload, and echoes each field with a `mock:`
  prefix, so the full ingest -> translate -> export loop runs deterministically
  with no model or API cost.
- Each `invoke<Name>` shares the signature
  `({prompt, responsePath, schemaPath, options}) -> Promise<{value, stdout, stderr, exitCode, duration}>`
  and must write the parsed object to `responsePath` and raise `TransientFailure`
  with a category (`quota` pauses the whole batch; `timeout`, `launcher`,
  `invalid_json`, `missing_output`, `exit_code`, `invalid_shape`, ...
  otherwise).
- **The layer is async because `spawnSync` was what made the pipeline serial.**
  It held the event loop for the whole subprocess, so N workers awaiting a
  provider would still have run strictly one at a time and a worker pool would
  have been a no-op. `run()` is built on `child_process.spawn`, and everything
  `spawnSync` gave implicitly is restated by hand: prompt on stdin then closed,
  `cwd`, an explicit timeout timer, `error` -> `launcher` kept distinct from
  timeout, and the 32 MiB output cap, which has no async equivalent. Without it
  a runaway provider is an OOM rather than a failed row. On Windows a timeout
  kills the **tree** (`taskkill /T /F`), because killing the `%COMSPEC% /d /c`
  wrapper leaves the CLI it launched running and holding its quota slot.
  The library's own provider tests pin all of this against `node -e`, offline
  and free.
- `invokeMock` is `async` only to share the signature; it launches nothing and
  its body runs to completion synchronously, so the offline path stays instant
  and deterministic however many workers pull on it.
- **Codex** uses native structured output
  (`--output-schema --output-last-message`); reviewer effort binds via
  `--config model_reasoning_effort`. **Claude** (`--print --output-format json
  --max-turns 1`) returns a JSON envelope parsed on stdout; the schema is
  injected via `--append-system-prompt-file`, and exact model usage is verified
  from the envelope. Both resolve their `.cmd` shim through `%COMSPEC% /d /c` on
  Windows.

### Adding a provider

Implement `async invoke<name>` with the shared signature (reuse `run()` from
`translation-harness/providers` rather than spawning yourself, so the timeout,
launch-failure and output-cap behaviour comes for free), call
`registerProvider('<name>', invoke<name>)` before the CLI reads
`providerNames()`, confirm quota detection maps its limit message to
`TransientFailure('quota', ...)`, and update the docs. Nothing else changes,
and none of it requires touching the library: the registry is open precisely so
a consumer with its own backend never has to fork it.

## What a harness injects that a translation row cannot use

Both CLIs are agentic coding harnesses being used as single-shot text
functions, so most of what they send per row is context for work this project
never asks for. This is the largest controllable cost in the system and it is
invisible from the call site.

### Codex, measured and remediated

codex-cli 0.145.0, `gpt-5.6-sol`, effort `high`, one real Grundschutz row, one
flag flipped at a time, reading `turn.completed.usage.input_tokens`, 2026-08-06.
**29,382 input tokens as shipped, of which the project's own prompt was 2,230 -
8%.**

| Component | tokens | removed by |
|---|---|---|
| Codex base instructions and core tool defs | ~12,350 | nothing; this is the floor |
| this repo's project doc, then `AGENTS.md` | 8,060 | `-c project_doc_max_bytes=0` |
| `features.memories = true` | 4,047 | `-c features.memories=false` |
| apps, plugins, hooks, tool_suggest, web search | 1,714 | `-c features.*=false` |
| shell and apply_patch tool defs | 540 | `-c features.shell_tool=false` |
| browser, computer use, image generation | 435 | `-c features.*=false` |

End state **15,116 tokens per row, a 49% cut**, with the content we control up
from 2,230 to ~2,750. Over 1,835 model-answered rows that is 53.9M -> 27.7M
input tokens per pass. The trims live in `CODEX_CONTEXT_TRIMS`, each carrying
its own measured figure; the table above is the shape of the finding, and the
module is the authority on the current list.

Four things generalise beyond this measurement:

- **`--ignore-rules` does not cover the project doc.** It skips execpolicy
  `.rules` files. The briefing arrives as the *project doc*, governed by
  `project_doc_max_bytes`, because `run()` spawns with `cwd: projectRoot`. It
  was the largest single removable item and the flag's name is why nobody
  looked.

  The 8,060 was `AGENTS.md`, which is still the project doc. The trim is what
  keeps it off every row, so the per-row cost stays independent of how long the
  briefing grows; a **human** Codex session in this repo still gets it.
- **Prefer `-c features.X=false` over `--disable X`.** They are equivalent until
  a release retires a feature name, at which point `--disable` exits 1 on an
  unknown flag and fails every row of a pass; the config path ignores it. Both
  behaviours were verified before choosing.
- **Measure, do not reason from flag names.** `base_instructions` and
  `experimental_instructions_file` both looked like the way to replace Codex's
  ~12.3k base prompt and both were byte-identical no-ops (the second no longer
  exists in 0.145). The base prompt is a floor to plan around, not a target.
- **There is no prompt caching to rely on.** Three byte-identical consecutive
  `codex exec --ephemeral` calls each reported `cached_input_tokens: 0`.
  `--ephemeral` opens a fresh session per row and nothing is reused, so every
  row pays full freight. An earlier measurement recorded 5,717 tokens read back
  cached; it did not reproduce, and a batch pass must not be costed on it.

### Claude, measured and *not* remediated

Measured 2026-08-05/06 against the same target. The reasoning above is
unapplied on this side, and the measured cost is worse. These numbers describe
`invokeClaude` as it still ships:

| Invocation | input tok/row | cached (0.1x) | rewritten (2x) | $/row |
|---|---|---|---|---|
| as shipped | 30,217 | 22,599 | 7,618 | $0.0945 |
| `--tools "" --safe-mode` | 5,161 | 3,174 | 1,987 | $0.0302 |
| lean plus `--model sonnet` | 7,572 | 5,259 | 2,313 | $0.0196 |

- **~19k tokens per row, two thirds of the whole cost, are definitions for tools
  the prompt explicitly forbids using.** `CLAUDE_SYSTEM_PROMPT` opens with "You
  are a non-interactive translation function. Do not use tools, read files, or
  browse", and the harness then ships ~19,000 tokens of tool schemas and spends
  instruction budget asking the model to ignore them. `--tools ""` removes them
  and the output stays schema-valid: well-formed JSON, correct identifier,
  correct French, no prose, no fences.
- **~80% of the dollar cost is cache-write churn.** Claude Code writes to the
  **1-hour** cache tier (the envelope reports `ephemeral_1h_input_tokens`),
  which bills at 2x base input against a 0.1x read, a 20x ratio. Row-to-row
  variation is only ~1.3k tokens, but project instructions, memory, cwd/env/git
  status and system-reminders sit in the same cache segment as the user
  message, so everything after the last breakpoint is rewritten when any of it
  changes. In effective base-rate units Claude is actually *cheaper* per row
  (~17,500 against Codex's ~23,100); it is the Opus multiplier stacked on the
  rewrite that produces the burn.
- **An unidentified second model call fires every session**, ~1,850 input tokens
  of `claude-haiku-4-5`, present in every variant tested. The auto-permission
  classifier was the hypothesis and it was disproved: `--safe-mode`,
  `--no-session-persistence` and `--permission-mode dontAsk` all still fire it.
  Small per row ($0.00198), ~$3.60 over a 1,835-row pass.
- **No `--ephemeral` equivalent is passed**, so every row leaves a session
  transcript. Disk, not tokens: past passes had accumulated 1,948 `.jsonl` files
  and 113 MB that nothing ever reads.

The proposed change, confined to the `invokeClaude` arg array, is `--tools ""`
(-19k), `--safe-mode` (-4.3k, the `--ignore-rules` equivalent for project docs,
skills and hooks), `--no-session-persistence` (the `--ephemeral` equivalent) and
`--strict-mcp-config`. Expected 5.9x fewer input tokens per row before any
model-tier decision. **It was never applied**, because the Grundschutz German
flow moved to Codex `gpt-5.6-sol` at effort `high` instead. If it is applied,
document why each flag is there: `--tools ""` looks removable to anyone who does
not know it is worth 19k tokens a row. Validate with a bounded A/B on real rows
comparing `succeeded` / `review_required` / failure categories and not just
tokens, since better translation quality is the only thing that would justify
the current cost, and that was never measured.

### Negative results worth not re-investigating

- **`--bare` is unusable here.** It looks like Claude's analogue to
  `--ephemeral`, but it forces auth through `ANTHROPIC_API_KEY` / `apiKeyHelper`
  and never reads OAuth or the keychain, so it would break subscription auth
  outright.
- **`--json-schema` was never tested.** It is Claude's native structured-output
  flag and the true analogue of Codex's `--output-schema`, and it could replace
  the `--append-system-prompt-file` schema-injection hack. Flagged as the next
  thing to probe, not as a finding.

### The measurement trap

**A probe that reuses one prompt measures a warm cache rather than a row.** The
first harness sent two fixed row prompts that had already been sent minutes
earlier during exploratory work, and every conclusion drawn from it was
backwards. Any re-measurement must stamp each prompt uniquely so the per-row
cache segment cannot be pre-warmed, run at least three times per variant, and
report runs 2 and 3 as steady state with run 1 discarded as the prefix warm-up.
Probe from the repo root, because `run()` spawns with `cwd: projectRoot` and
project-doc discovery is part of what is being measured.

## Model inheritance is asymmetric, and silent

The library's runner labels a row `${provider}:${model ?? 'config-default'}`, and each
invoker passes `--model` only when one is configured. So a translate run that
names no model inherits `~/.claude/settings.json` on one side and
`~/.codex/config.toml` on the other - two very different quota weights from the
same code path, with `'config-default'` the only trace left in the logs. With a
typical local setup that can be the difference between every row running Opus and every
row running `gpt-5.6-sol` at effort `medium` where the pass called for `high`.

**Pass `--profile` (or an explicit `--model`) on any run whose provenance will
be published.** `DEFAULT_PROFILES` (from `translation-harness`) binds provider,
model and reasoning effort together and serves `translate` as well as
`review-init`; the run prints what it resolved before it starts. The table is a
dependency now, so what `gpt-5-6-high` means is pinned by the version range in
`package.json` and can only change through a reviewed bump. `resolveProfile`
takes a table as its second argument if this project ever needs one of its own.
