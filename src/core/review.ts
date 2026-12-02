// What is left of the review lifecycle once the mechanism moved out.
//
// Init, the run-id derivation, the consistency analysis, the worker pool, the
// response schema, the prompt frame, the validator and the persistence are all
// `translation-harness` now, and the things below are what turned out to be
// genuinely ours.
//
// - **Provenance rendering.** The exporters label a run by position ("revue 2",
//   "relecteur 1") on purpose, so the mapping back to a model has to be printed
//   somewhere, and where is a decision about a deliverable.
// - **The shape of `review-status`'s JSON**, which is a CLI output format and
//   was never the library's business.
// - **Reading a stored run's framing** (`showSourceOf`), under the spelling
//   this project's own init used before the library recorded it.

import type { ReviewStore } from 'translation-harness';

/**
 * Which run stands behind a column an exported workbook labels by position
 * ("revue 2", "relecteur 1"), and what actually ran it.
 *
 * Repo-internal by construction. The exporters put only the positional label in
 * the workbook, so this is the record that ties a deliverable back to the model
 * that produced it. The CLI prints it beside the written path; `review_runs`
 * holds the durable copy.
 */
export interface RunProvenance {
  /** 1-based position in the exported workbook, matching its column label. */
  position: number;
  /** The label the workbook actually shows for this run. */
  label: string;
  runId: string;
  provider: string | null;
  model: string | null;
  reviewerProfile: string | null;
}

/** Render provenance as one line per run, for the CLI to print on export. */
export function formatProvenance(runs: RunProvenance[]): string {
  return runs
    .map((r) => {
      const who = [r.provider, r.model].filter(Boolean).join('/') || 'unknown';
      const profile = r.reviewerProfile ? ` profile=${r.reviewerProfile}` : '';
      return `  ${r.label}: run=${r.runId} ${who}${profile}`;
    })
    .join('\n');
}

/**
 * Whether a stored run showed its reviewer the source.
 *
 * Two spellings, because the runs in `data/work/` predate the rename. The
 * library records `showSource`; this project's own init recorded `monolingual`,
 * which is its inverse. A run that says neither answers `null` - it is older
 * than the distinction, and a caller should say nothing rather than guess
 * "bilingual" and put a wrong word in a workbook header.
 */
export function showSourceOf(options: Readonly<Record<string, unknown>>): boolean | null {
  if (typeof options.showSource === 'boolean') return options.showSource;
  if (typeof options.monolingual === 'boolean') return !options.monolingual;
  return null;
}

/** Where one review run has got to, in the shape `review-status` prints. */
export async function reviewStatus(store: ReviewStore): Promise<Record<string, unknown>> {
  const run = await store.run();
  if (!run) throw new Error(`Unknown review run ${store.reviewRunId}`);
  const counts = await store.counts();
  // Only the outcomes actually present, as before: a run reporting `failed=0`
  // reads as a run somebody checked, and every run would report it.
  const outcomes = Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0));
  return {
    review_run_id: run.runId,
    status: run.status,
    reviewer_profile: run.profile,
    provider: run.provider,
    model: run.model,
    reasoning_effort: run.reasoningEffort,
    item_count: Object.values(counts).reduce((n, c) => n + c, 0),
    outcomes,
  };
}
