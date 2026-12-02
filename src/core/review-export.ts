// Review workbook exporter. Reads immutable review_items snapshots (never the
// live items) and renders a human-review workbook. One run writes a per-field
// source / corpus / proposition / rich-text-diff layout, followed by a decision
// dropdown (corpus vs. proposition vs. a custom rewrite) and a custom-translation
// cell the human fills in - the inputs `review-finalize` reads back. Multiple
// compatible runs instead add a verdict + proposal + diff group per reviewer.
// Passthrough source fields (Discussion, Type, Family, ...) trail the content.

import { type DataValidation, numberToColumn } from '@shbernal/ts-xlsx';
import type { Fields, ReviewStoreProvider } from 'translation-harness';
import type { RegisteredTarget } from '../targets/index.ts';
import { richTextDiff } from './diff.ts';
import type { RunProvenance } from './review.ts';
import { bodyStyle, ROLE, type RoleStyle } from './theme.ts';
import { reviewFieldKeys } from './types.ts';
import {
  BODY_ALIGNMENT,
  type CellValue,
  estimateRowHeight,
  HEADER_ALIGNMENT,
  newWorkbook,
  saveWorkbook,
  styleBlock,
} from './xlsx.ts';

// The per-field decision the human records in the review workbook and that
// `review-finalize` reads back. The three labels are also the dropdown source,
// so they must stay comma-free (an inline Excel list is comma-separated) and
// identical between export and finalize - hence shared constants.
export const DECISION_CORPUS = 'Option 1 - corpus (traduction actuelle)';
export const DECISION_PROPOSAL = 'Option 2 - proposition (revue)';
export const DECISION_CUSTOM = 'Option 3 - traduction personnalisée';
export const DECISION_OPTIONS = [DECISION_CORPUS, DECISION_PROPOSAL, DECISION_CUSTOM] as const;

const DECISION_VALIDATION: DataValidation = {
  type: 'list',
  allowBlank: true,
  showErrorMessage: true,
  errorStyle: 'stop',
  errorTitle: 'Décision invalide',
  error: `Choisir une option dans la liste : ${DECISION_OPTIONS.join(' / ')}`,
  formulae: [`"${DECISION_OPTIONS.join(',')}"`],
};

/** The reviewer sub-columns rendered for each field, in order. `decision` and
 * `custom` are the human inputs consumed by `review-finalize`. */
export type ReviewColumnKind = 'corpus' | 'proposition' | 'diff' | 'decision' | 'custom';

const REVIEW_COLUMN_SUFFIX: Record<ReviewColumnKind, string> = {
  corpus: 'corpus',
  proposition: 'proposition',
  diff: 'diff',
  decision: 'décision',
  custom: 'traduction personnalisée',
};

/** Stable header for a field's reviewer sub-column. Shared by the exporter and
 * `review-finalize` so the finalizer can locate cells by header text. */
export function reviewColumnHeader(label: string, kind: ReviewColumnKind): string {
  return `${label} - ${REVIEW_COLUMN_SUFFIX[kind]}`;
}

// Column roles, in the shared palette (see `theme.ts`): the read-only
// reference columns (identifier / English source / current corpus / reviewer
// proposition / diff) sit in the cool blues and slate neutrals, while
// the two human-input columns (decision, custom) are warm, so "act here" is a
// hue the reference columns do not use. Passthrough source fields are muted.
// `proposition` reuses the `review` role: both hold what a reviewer produced.
type ColumnRole =
  | 'identifier'
  | 'source'
  | 'corpus'
  | 'proposition'
  | 'diff'
  | 'decision'
  | 'custom'
  | 'passthrough';

const ROLE_STYLE: Record<ColumnRole, RoleStyle> = {
  identifier: ROLE.identifier,
  source: ROLE.source,
  corpus: ROLE.corpus,
  proposition: ROLE.review,
  diff: ROLE.diff,
  decision: ROLE.decision,
  custom: ROLE.custom,
  passthrough: ROLE.passthrough,
};

export interface ReviewExportOptions {
  dataRoot: string;
  workDir: string;
  runIds: string[];
  outputPath: string;
  allowPartial?: boolean;
}

export interface ReviewExportResult {
  path: string;
  /** Which run stands behind each `relecteur N`. Never rendered into the
   *  workbook; printed by the CLI so the mapping stays in the repo. */
  reviewers: RunProvenance[];
}

interface RunData {
  runId: string;
  label: string;
  items: Map<number, { verdict: string; proposals: Fields }>;
}

interface BaseRow {
  rowNumber: number;
  identifier: string;
  source: Fields;
  corpus: Fields;
}

interface Column {
  header: string;
  width: number;
  value(row: BaseRow): CellValue;
  /** Header colour role; drives the per-role fill/font. Defaults to `source`. */
  role?: ColumnRole;
  /** When set, the column's data cells carry this validation (a decision dropdown). */
  validation?: DataValidation;
}

export async function exportReviewWorkbook(
  openReview: ReviewStoreProvider,
  target: RegisteredTarget,
  options: ReviewExportOptions,
): Promise<ReviewExportResult> {
  const config = target.config;
  const runs: RunData[] = [];
  const provenance: RunProvenance[] = [];
  let base: BaseRow[] | null = null;
  let snapshotHash: string | null = null;
  let schemaHash: string | null = null;

  for (const runId of options.runIds) {
    const store = openReview(runId);
    const record = await store.run();
    if (!record) throw new Error(`Unknown review run ${runId}`);
    if (record.status !== 'completed' && !options.allowPartial) {
      throw new Error(
        `Review run ${runId} is ${record.status}; pass --allow-partial to export it unfinished`,
      );
    }
    // The two hashes a comparison has to agree on, out of the bag the run
    // derives its id from. Which hashes a run id is made of belongs to the
    // review contract rather than to the schema, so they are named rather than
    // being columns - and these two are the ones that decide whether two runs
    // are talking about the same corpus under the same contract.
    if (snapshotHash === null) {
      snapshotHash = record.inputs.snapshot ?? null;
      schemaHash = record.inputs.schema ?? null;
    } else if (record.inputs.snapshot !== snapshotHash || record.inputs.schema !== schemaHash) {
      throw new Error(
        'Selected runs are not compatible (different snapshot or schema); cannot compare',
      );
    }
    const snapshot = await store.snapshot();
    const items = new Map<number, { verdict: string; proposals: Fields }>();
    for (const item of snapshot)
      items.set(item.rowNumber, { verdict: item.outcome, proposals: item.proposals ?? {} });
    // The corpus and the row identity come from the first run's snapshot: its
    // target is the accepted corpus that run reviewed. Taken from the same read
    // as the verdicts, since a snapshot is the whole of a run.
    base ??= snapshot.map((item) => ({
      rowNumber: item.rowNumber,
      identifier: item.identifier,
      source: { ...item.source },
      corpus: { ...item.target },
    }));
    // Reviewers are numbered, not named. A comparison workbook exists to weigh
    // two proposals against each other; heading a column with the model that
    // wrote it leaks an internal detail and biases the comparison. The run's
    // provider/model/profile stay in `review_runs`, and the CLI prints the
    // relecteur-to-run mapping beside the written path.
    const label = `relecteur ${runs.length + 1}`;
    provenance.push({
      position: runs.length + 1,
      label,
      runId,
      provider: record.provider,
      model: record.model,
      reviewerProfile: record.profile,
    });
    runs.push({ runId, label, items });
  }
  if (!base) throw new Error('exportReviewWorkbook: at least one run id is required');

  const reviewFields = reviewFieldKeys(config);
  const labelOf = new Map(config.source.fields.map((f) => [f.key, f.label]));
  const passthrough = config.source.fields.filter((f) => !f.translate);
  const columns =
    runs.length === 1
      ? singleRunColumns(reviewFields, labelOf, runs[0]!)
      : multiRunColumns(reviewFields, labelOf, runs);

  // Passthrough source fields at the end.
  for (const f of passthrough) {
    columns.push({
      header: f.label,
      width: 40,
      role: 'passthrough',
      value: (row) => row.source[f.key] ?? null,
    });
  }

  const workbook = newWorkbook(config.export.creator);
  const sheet = workbook.addWorksheet(config.export.sheet);
  // The column handle carries only the width; the body face comes from the
  // workbook default and the input tint/box is painted over the data rows below.
  columns.forEach((c, i) => {
    sheet.getColumn(i + 1).width = c.width;
  });
  const headerCells = sheet.addRow(columns.map((c) => c.header));
  headerCells.forEach((cell, i) => {
    const style = ROLE_STYLE[columns[i]?.role ?? 'source'];
    cell.font = style.headerFont;
    cell.fill = style.headerFill;
    cell.alignment = HEADER_ALIGNMENT;
  });
  sheet.getRow(1).height = 40;
  // Every data row states its own height - see `estimateRowHeight`.
  const widths = columns.map((c) => c.width);
  base.forEach((row, i) => {
    const values = columns.map((c) => c.value(row));
    sheet.addRow(values);
    sheet.getRow(i + 2).height = estimateRowHeight(values, widths);
  });

  // Body styling covers the data rows as blocks, so it reaches the cells a row
  // left empty - the custom-translation column is blank on export, and an input
  // cell that renders neither its tint nor its box does not read as one.
  const lastDataRow = base.length + 1;
  styleBlock(sheet, 2, 1, lastDataRow, columns.length, { alignment: BODY_ALIGNMENT });
  columns.forEach((c, i) => {
    const style = bodyStyle(ROLE_STYLE[c.role ?? 'source']);
    if (style) styleBlock(sheet, 2, i + 1, lastDataRow, i + 1, style);
  });

  // A decision column carries one list validation over its whole data range.
  if (base.length) {
    columns.forEach((column, i) => {
      if (!column.validation) return;
      const letter = numberToColumn(i + 1);
      sheet.addDataValidation(`${letter}2:${letter}${lastDataRow}`, column.validation);
    });
  }
  // No frozen pane, as in `export.ts`: the header row scrolls with the data.
  // The filter has to span the data, not the header alone; the used range is
  // that block, read after the rows and their styling exist.
  sheet.autoFilter = sheet.usedRange?.address;

  return { path: saveWorkbook(workbook, options.outputPath), reviewers: provenance };
}

/**
 * The proposal for one field, or `null` where there is nothing to propose.
 *
 * `''` counts as nothing, which is the same reading `resolveDecisions` applies
 * on the way back in. Keeping the two the same is what stops this sheet from
 * offering a decision the finalizer will not carry out: an empty proposal
 * renders as a blank proposition column whichever way it is read, so a `''`
 * treated as a value would pre-select Option 2 against an empty cell and then
 * resolve to the corpus with a warning. Nothing has emitted `''` yet - the
 * schema is `string|null` per field and the reviewers emit `null` - and the
 * cost of being ready for it is this line.
 */
function proposedValue(run: RunData, rowNumber: number, field: string): string | null {
  const entry = run.items.get(rowNumber);
  if (entry?.verdict !== 'change_proposed') return null;
  const proposed = entry.proposals[field] ?? null;
  return proposed === '' ? null : proposed;
}

function singleRunColumns(fields: string[], labelOf: Map<string, string>, run: RunData): Column[] {
  const columns: Column[] = [
    { header: 'Identifier', width: 18, role: 'identifier', value: (row) => row.identifier },
  ];
  for (const f of fields) {
    const label = labelOf.get(f) ?? f;
    columns.push({
      header: label,
      width: 50,
      role: 'source',
      value: (row) => row.source[f] ?? null,
    });
    columns.push({
      header: reviewColumnHeader(label, 'corpus'),
      width: 50,
      role: 'corpus',
      value: (row) => row.corpus[f] ?? null,
    });
    columns.push({
      header: reviewColumnHeader(label, 'proposition'),
      width: 50,
      role: 'proposition',
      value: (row) => proposedValue(run, row.rowNumber, f),
    });
    columns.push({
      header: reviewColumnHeader(label, 'diff'),
      width: 50,
      role: 'diff',
      value: (row) => proposedDiff(run, row, f),
    });
    // Human inputs read back by `review-finalize`. A row the reviewer changed
    // defaults to the proposition; an unreviewed row (no proposition) keeps the
    // corpus. The custom cell is left blank - filled only when picking option 3.
    columns.push({
      header: reviewColumnHeader(label, 'decision'),
      width: 24,
      role: 'decision',
      validation: DECISION_VALIDATION,
      value: (row) =>
        proposedValue(run, row.rowNumber, f) !== null ? DECISION_PROPOSAL : DECISION_CORPUS,
    });
    columns.push({
      header: reviewColumnHeader(label, 'custom'),
      width: 50,
      role: 'custom',
      value: () => null,
    });
  }
  return columns;
}

function multiRunColumns(
  fields: string[],
  labelOf: Map<string, string>,
  runs: RunData[],
): Column[] {
  const columns: Column[] = [
    { header: 'Identifier', width: 18, role: 'identifier', value: (row) => row.identifier },
  ];
  for (const f of fields) {
    const label = labelOf.get(f) ?? f;
    columns.push({
      header: label,
      width: 48,
      role: 'source',
      value: (row) => row.source[f] ?? null,
    });
    columns.push({
      header: `${label} - corpus`,
      width: 48,
      role: 'corpus',
      value: (row) => row.corpus[f] ?? null,
    });
  }
  for (const run of runs) {
    columns.push({
      header: `${run.label} - verdict`,
      width: 16,
      value: (row) => run.items.get(row.rowNumber)?.verdict ?? null,
    });
    for (const f of fields) {
      const label = labelOf.get(f) ?? f;
      columns.push({
        header: `${run.label} - ${label}`,
        width: 48,
        role: 'proposition',
        value: (row) => proposedValue(run, row.rowNumber, f),
      });
      columns.push({
        header: `${run.label} - ${label} diff`,
        width: 48,
        role: 'diff',
        value: (row) => proposedDiff(run, row, f),
      });
    }
  }
  return columns;
}

function proposedDiff(run: RunData, row: BaseRow, field: string): CellValue {
  const proposed = proposedValue(run, row.rowNumber, field);
  if (proposed === null) return null;
  return richTextDiff(row.corpus[field] ?? null, proposed);
}
