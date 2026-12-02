// Turns a hand-validated review workbook into the final publication workbook.
//
// The human edits the single-run review export (see `review-export.ts`): per
// field they pick a decision from the dropdown - keep the corpus, take the
// reviewer's proposition, or write a custom rewrite - and optionally fill the
// custom cell. This reads those four columns per field back and republishes
// through the standard `export` layout (which re-checks source drift),
// overriding only the reviewed target fields. It never mutates `items` or
// `review_items`; the reviewed workbook is the only new input.
//
// **Resolving the decision is `resolveDecisions`'s job now**, and what is left
// here is reading spreadsheet cells - which is the whole of the split. Two
// things follow that are worth stating rather than discovering.
//
// The three dropdown labels stay ours. They are French, because the human
// reading them is; the library's kinds are `keep | proposal | custom`, because a
// published enum should not be in one language. So this file keeps a
// three-entry map and lost everything else it used to do.
//
// And the rows handed to the library are built from the *workbook*, not from
// the run's stored snapshot. The workbook is the record of what the human was
// looking at when they chose "keep the corpus", and `review-finalize` takes no
// run id precisely so that two inputs cannot disagree about what a decision was
// about. (They would: the corpus a run snapshotted is exactly what its export
// wrote into that column, but a run whose snapshot was rewritten afterwards -
// see `normalize-typography` - no longer matches the workbook taken from it.)

import type { DatabaseSync } from 'node:sqlite';
import {
  type Fields,
  type ReviewDecision,
  type ReviewDecisionKind,
  type ReviewDecisionRow,
  resolveDecisions,
} from 'translation-harness';
import type { RegisteredTarget } from '../targets/index.ts';
import { exportWorkbook } from './export.ts';
import {
  DECISION_CORPUS,
  DECISION_CUSTOM,
  DECISION_PROPOSAL,
  reviewColumnHeader,
} from './review-export.ts';
import { reviewFieldKeys } from './types.ts';
import { loadSheet } from './xlsx.ts';

/**
 * The dropdown, as the library's three kinds.
 *
 * `corpus` maps to `keep` rather than being renamed on either side. The library
 * calls it `keep` because a chained run's "keep" is the previous stage's output
 * and not the corpus at all; this workbook calls it `corpus` because a workbook
 * exported from an unchained run is showing a corpus column. Both are right
 * about their own context, which is exactly why the map exists.
 */
const DECISION_KIND: Record<string, ReviewDecisionKind> = {
  [DECISION_CORPUS]: 'keep',
  [DECISION_PROPOSAL]: 'proposal',
  [DECISION_CUSTOM]: 'custom',
};

/** The label to report a count under, back from the kind that was counted. */
const DECISION_LABEL: Record<ReviewDecisionKind, string> = {
  keep: DECISION_CORPUS,
  proposal: DECISION_PROPOSAL,
  custom: DECISION_CUSTOM,
};

export interface ReviewFinalizeOptions {
  dataRoot: string;
  /** The hand-validated single-run review workbook. */
  inputPath: string;
  outputPath: string;
  allowPartial?: boolean;
}

export interface ReviewFinalizeResult {
  output: string;
  /** Data rows read from the reviewed workbook. */
  rows: number;
  /** Count of applied decisions, keyed by the dropdown label. */
  decisions: Record<string, number>;
  /** Non-fatal issues (blank/unknown decisions, unmatched identifiers). */
  warnings: string[];
}

/** What the human decided, as the exporters take it: `targetOverrides`, plus
 *  what to report about the reading. */
export interface ReviewDecisionsResult {
  /** identifier -> the resolved target fields, ready as `targetOverrides`. */
  overrides: Map<string, Fields>;
  rows: number;
  decisions: Record<string, number>;
  warnings: string[];
}

interface FieldColumns {
  field: string;
  label: string;
  corpus: number;
  proposition: number;
  decision: number;
  custom: number;
}

/**
 * Read a hand-validated review workbook and resolve it to per-identifier target
 * overrides.
 *
 * Separate from the publish below because a validated workbook is what *every*
 * rendering of the finished translation is published from - the deliverable, and
 * the external-review render beside it. Reading it twice from one function keeps
 * them from disagreeing about a decision.
 */
export function readReviewDecisions(
  db: DatabaseSync,
  target: RegisteredTarget,
  inputPath: string,
): ReviewDecisionsResult {
  const config = target.config;
  const sheet = loadSheet(inputPath, config.export.sheet);

  // Map header text -> 1-based column from the reviewed workbook's header row.
  const headerCol = new Map<string, number>();
  for (let col = 1; col <= sheet.columnCount; col++) {
    const header = sheet.text(1, col);
    if (header !== null) headerCol.set(header, col);
  }
  const require = (header: string): number => {
    const col = headerCol.get(header);
    if (col === undefined)
      throw new Error(
        `Reviewed workbook is missing the column ${JSON.stringify(header)}; ` +
          'it must be a single-run review-export workbook',
      );
    return col;
  };

  const identifierCol = require('Identifier');
  const labelOf = new Map(config.source.fields.map((f) => [f.key, f.label]));
  const fieldColumns: FieldColumns[] = reviewFieldKeys(config).map((field) => {
    const label = labelOf.get(field) ?? field;
    return {
      field,
      label,
      corpus: require(reviewColumnHeader(label, 'corpus')),
      proposition: require(reviewColumnHeader(label, 'proposition')),
      decision: require(reviewColumnHeader(label, 'decision')),
      custom: require(reviewColumnHeader(label, 'custom')),
    };
  });

  const knownIdentifiers = new Set(
    (db.prepare('SELECT identifier FROM items').all() as { identifier: string }[]).map(
      (r) => r.identifier,
    ),
  );

  const reviewed: ReviewDecisionRow[] = [];
  const decisions = new Map<string, Record<string, ReviewDecision>>();
  const identifierOf = new Map<number, string>();
  const warnings: string[] = [];
  let rows = 0;

  for (let row = 2; row <= sheet.rowCount; row++) {
    const identifier = sheet.text(row, identifierCol);
    if (identifier === null) continue; // blank spacer row
    rows++;
    // Checked here rather than left to the library, because the two questions
    // are different: the library asks whether a decision names a row of the
    // thing being resolved, and this asks whether it names a row of the corpus
    // the final workbook is published from. A workbook row for a requirement
    // that has since left the corpus cannot be exported however well decided.
    if (!knownIdentifiers.has(identifier)) {
      warnings.push(`row ${row}: identifier ${identifier} is not in the corpus (ignored)`);
      continue;
    }

    const target: Fields = {};
    const proposals: Fields = {};
    const perField: Record<string, ReviewDecision> = {};
    for (const fc of fieldColumns) {
      // Keyed by the workbook's own label ("Titre"), not by the field key
      // ("title"), and consistently on both sides so the library's idea of what
      // a field of this thing is matches. It is what makes a warning name a
      // column somebody can find: these are read against a spreadsheet, and
      // nothing in a spreadsheet is called `title`.
      target[fc.label] = sheet.text(row, fc.corpus);
      proposals[fc.label] = sheet.text(row, fc.proposition);
      // A blank dropdown is a decision to keep, and is counted as one. The
      // export writes the column blank and a human who reads a row and moves on
      // has decided about it; the counts below partition every field of every
      // row, which is what makes them add up to the grid.
      const chosen = sheet.text(row, fc.decision);
      perField[fc.label] = {
        // An unrecognised label reaches the library as itself, so the warning
        // names the text somebody typed rather than a kind they never chose.
        kind: chosen === null ? 'keep' : ((DECISION_KIND[chosen] ?? chosen) as ReviewDecisionKind),
        custom: sheet.text(row, fc.custom),
      };
    }
    // The sheet row is the key: the workbook is what is being resolved, and its
    // rows are numbered by where they are in it. The run's own row numbers are
    // not in the workbook, and reaching for them would mean reading a run this
    // command deliberately does not take.
    reviewed.push({ rowNumber: row, identifier, target, proposals });
    identifierOf.set(row, identifier);
    decisions.set(identifier, perField);
  }

  const resolution = resolveDecisions(reviewed, decisions);
  warnings.push(...resolution.warnings);

  // Back from workbook labels to field keys, which is what the exporter writes
  // by. The label was the right key while a human was in the loop and is the
  // wrong one the moment they are not.
  const overrides = new Map<string, Fields>();
  for (const [rowNumber, byLabel] of resolution.resolved) {
    const fields: Fields = {};
    for (const fc of fieldColumns) fields[fc.field] = byLabel[fc.label] ?? null;
    overrides.set(identifierOf.get(rowNumber)!, fields);
  }

  const decisionCounts: Record<string, number> = {};
  for (const [kind, count] of Object.entries(resolution.counts))
    decisionCounts[DECISION_LABEL[kind as ReviewDecisionKind]] = count;
  return { overrides, rows, decisions: decisionCounts, warnings };
}

/** Publish the final workbook from a hand-validated review workbook. */
export function finalizeReview(
  db: DatabaseSync,
  target: RegisteredTarget,
  options: ReviewFinalizeOptions,
): ReviewFinalizeResult {
  const { overrides, rows, decisions, warnings } = readReviewDecisions(
    db,
    target,
    options.inputPath,
  );
  const output = exportWorkbook(db, target.config, {
    dataRoot: options.dataRoot,
    outputPath: options.outputPath,
    allowPartial: options.allowPartial,
    targetOverrides: overrides,
    targetDir: target.dir,
  });
  return { output, rows, decisions, warnings };
}
