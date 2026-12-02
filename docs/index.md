---
doc-schema-version: 1
title: "Documentation index"
summary: "Map of the engineering documentation for translation-agents, and which page answers which question."
read_when:
  - Starting work in this repository
  - Looking for the invariant behind a piece of code
  - Deciding where a new finding should be written down
doc_type: "overview"
---

# Documentation

`README.md` is the human entry point: what the project is, how to install it, and
the command surface. `AGENTS.md` is the session-start briefing for an agent: the
done gate and the rules that must not be broken. This tree is
everything else, and it is where a durable finding belongs.

## Pages

| Page | Read it before |
|---|---|
| [architecture.md](architecture.md) | Changing the `TargetConfig` contract, the registry schema, ingestion, export, or the worker pool. Adding a target. |
| [providers.md](providers.md) | Choosing which provider the CLI registers, registering a new one, choosing a model profile, or reasoning about what one row costs. |
| [terminology.md](terminology.md) | Editing `terminology.yaml`, the glossary, `check-terminology`, `analyze-terms`, or a controlled vocabulary. |
| [review.md](review.md) | Touching the linguistic-review lifecycle, the staged chain, or either review exporter. |
| [guardrails.md](guardrails.md) | Changing a validator, especially the normative-modal check. |
| [typography.md](typography.md) | Changing where output is normalized, upgrading `@shbernal/typography`, or backfilling a corpus. |
| [workbooks.md](workbooks.md) | Writing or restyling any exported workbook, including the external-review and combined renders. |
| [multilingual-sources.md](multilingual-sources.md) | Adding a non-English source language, or asking why the two Grundschutz targets both exist. |
| [operations.md](operations.md) | Running a translation or review pass, or settling a review queue. |
| [grundschutz-2023-de.md](grundschutz-2023-de.md) | Working on the German-source target, or planning the next non-English corpus. |
| [cyber-essentials.md](cyber-essentials.md) | Working on the Cyber Essentials target, adding a target whose source repeats its own text across rows, or using the `promptContext` / `derived` hooks. |
| [nis2-nl.md](nis2-nl.md) | Working on either NIS2 NL target, adding a target that publishes something other than French, or adding a second destination language for a source that already has one. |

## Where a finding goes

The distinction that keeps this tree from rotting:

- **Durable** - an invariant, a measured property of the machinery, a decision
  with a reason that would otherwise be re-litigated. It goes on the page above
  that owns the subject.
- **Bookkeeping** - step ordering, per-row commentary, counts of a particular
  run, what was tried before it worked. It stays in git history and in the
  commit message. Do not carry it here.

A run's own numbers are the exception when they are the *evidence* for a
decision, in which case they belong beside the decision they support. That is
what [grundschutz-2023-de.md](grundschutz-2023-de.md) is: a run record kept
because the next non-English corpus inherits its conclusions.
