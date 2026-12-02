---
doc-schema-version: 1
title: "Running and closing a pass"
summary: "How to run a long translation or review pass, and the habits that settle a review queue without losing the reason a row was wrong."
read_when:
  - Starting a translation or review pass over a whole corpus
  - A long-running command keeps dying
  - Settling rows held in review_required
doc_type: "runbook"
---

# Running and closing a pass

## Chunk it, do not background it

**Run a long pass as a sequence of bounded foreground chunks, not as one
backgrounded command.** This is the single most expensive operational lesson in
the project and it has now been learned twice.

On 2026-08-06 the `grundschutz-2023-de` translate run was launched five times as
a background task and killed from outside every time, after 483, 509, 13, 5 and
17 rows. Nothing in the pipeline caused it: no error, no quota pause,
`failed=0` throughout, and no output file ended with the `stop.interrupted`
summary the SIGINT handler prints, so the process tree was terminated hard
rather than signalled. Ten seconds after the fifth kill the same command run in
the **foreground** with `--limit` completed five times in a row at *higher*
concurrency.

| phase | wall clock | rows settled | rate |
|---|---|---|---|
| background, `--concurrency 4`, 5 kills | 77 min | 1027 | 13.3/min |
| foreground chunks, `--concurrency 6` to `10` | 35 min | 1078 | 31.1/min |

The review pass on 2026-08-07 reproduced it exactly: nine silent kills after
492, 21, 11, 889, 15, 19, 2, 2 and 11 rows, with no error line, no stuck
`running` row, and no crash or security-tool event. Concurrency was not the
variable - 4, 2 and 1 all died the same way, and memory pressure looked like a
cause and was not. Foreground runs survived their
full 600 s timeout twice and did 142 and 155 rows.

**The workload, the provider and the machine were never the problem; only the
detached wrapper was.**

### Size the chunk from the harness timeout

A coding agent's foreground tool call typically caps at 600 s. At the rates above, `--concurrency 10 --limit 250`
lands in about 7 minutes, which leaves real headroom; keep `--limit` under about
350 and the chunk cannot be cut off mid-flight. Poll `status` between chunks -
that is where the run is observable anyway, so backgrounding bought nothing it
did not also take away.

### Concurrency 10 is reported, not validated

It was reached by escalating under pressure - 6, then 8, then 10 - and it
produced 741 rows across three chunks with zero failures, no quota pause, and a
`review_required` rate of 0.8 to 1.7% against a 1.36% corpus average, so quality
was flat. But nothing measured whether a lower number is worse, and no upper
bound was probed. **Treat 10 as a known-safe point, not as a tuned one**, until
three chunks at 4 / 8 / 12 are run with rows-per-minute and review rate
recorded.

### Resumability is what made this cost nothing

Every row commits on completion and `pending` is the queue, so across fourteen
hard kills over two passes nothing was translated twice and nothing was lost.
That property was worth more here than any amount of diagnosis.

The one weakness it exposed is the claim cutoff - see
[architecture.md](architecture.md). Each translate kill stranded its in-flight
rows (4, then 7, 11 and 15) behind a 30-minute default tuned for "the machine
died" rather than for a resume that starts ten seconds later. **Relaunching by
hand, pass `--reclaim-age 0`**: it releases every claimed row at once, and you
are the one who knows no other process holds them. Each released row goes back
to the status it held before it was claimed, so this is safe on a `--redo` too.
**The review pass claims rows the same way** and takes the same flag.

## Closing a translation pass: settling the review queue

**A correction belongs in the termbase, not in the row.** Of the 11 rows the
English Grundschutz pass held for review, four had settled on the wrong reading:
`INF.2.A2` dropped the *smoke* from `fire and smoke zones`, `INF.2.A21` mirrored
the source's own drift between `alternative` and `emergency data centre`
instead of naming one facility once, `INF.12.A11` read `review documentation` as
a summary when the German is an as-built record, and `NET.3.2.A9` rendered
`logging violation` literally when the preceding sentence establishes it as a
`security violation`.

None was fixed by hand and none was retranslated. Each became a termbase entry,
because an entry reaches the reviewer prompt on every future run while a hand
edit reaches it once, and because `--redo` is a blind resample that would as
likely reproduce the wording as change it.

**The French in the registry still carries the wrong reading for those four; the
review stage is what applies the fix.** Do not read an entry's presence in the
termbase as evidence the text is already corrected.

Author the entry against the full distinctive wording, then measure it before
committing - see [terminology.md](terminology.md).

### What a modal-force queue actually looks like

The German pass ended with 29 rows in `review_required`, 24 of them the
modal-force guardrail and only 6 the translator's own warnings (the English pass
was the reverse). **The queue was almost entirely one shape, and it is an
off-by-one rather than a mistranslation**: `MUSS +1` 8, `SOLLTE +1` 14, `SOLLTE
+3` 1, `SOLLTE -1` 1. Twenty-two of the twenty-four are the French carrying
exactly one modal more than the German, which is what a compound subject or a
coordinated verb phrase produces when French has to repeat a modal that German
states once. `SYS.4.1.A16` is the same mechanism at full stretch: one `SOLLTEN`
governs four coordinated infinitive clauses and French repeats the modal four
times.

**Read the rows the shape does not explain first** - the single `-1` and the
single `+3` - and read every one against its source before approving it.

A model warning claiming a defect in the source is a decision about the source,
not about the translation, and belongs in hand validation rather than in a
queue-settling pass.

### Verify your own count before filing a guardrail bug

A hand-rolled regex over the German made three rows look like `+2` and `+3`
outliers and the tempting conclusion was that the guardrail ignores
`DARF`/`DÜRFEN`. It does not; `GERMAN_MODAL_LEVELS` already folds them into the
MUSS level. The regex was the thing missing them.

## A row records the model that answered it

The library's runner (`translation-harness`, `pipeline/run.ts`) labels a row
`${provider}:${model ?? 'config-default'}`, so a run
that omits `--model` records a pointer to a mutable config file rather than a
model name, and the label stops meaning anything once that file changes.
**Pass `--profile` or an explicit `--model` on any run whose provenance will be
published.**

The English first pass was normalised to `codex:gpt-5.6-sol` after the fact, in
`items.model` and `runs.model` together, having verified the config resolved to
that model throughout. **A label rewrite of this kind must never touch
`target_json`.**
