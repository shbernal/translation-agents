// Staged review workbook exporter. Unlike `review-export` (which lays out one or
// more sibling runs against a shared corpus with a decision dropdown), this renders
// an ordered *chain* of review runs - stage 1 (bilingual checker), stage 2
// (monolingual coherence), ... - where each stage reviewed the previous stage's
// output. For every translated field it shows, left to right:
//
//   source (EN) | corpus | stage1 review | stage1 diff | [stage2 review | diff ...] | final
//
// The intermediary columns (corpus + each stage's review/diff) are collapsed by an
// Excel outline group, so the sheet opens showing only comments / id / source /
// final; the reviewer expands a field's group to audit how it got there. The first
// column is a free-text comments column (warm, boxed) for the human reviewer.
// `final` takes the latest stage's resolved value - the most authoritative
// rendering.
//
// An optional `comparison` appends two more visible columns per field: the same
// requirement as translated by a sibling target through a different source
// language, in red because it is shown to be read against the final value and
// not adopted, and the diff between the two. They sit outside the outline group
// on purpose - the collapsed columns record how the final value was reached,
// these are the inspection the workbook is being opened for.
//
// A stage column is headed by WHAT the stage did ("revue bilingue"), never by
// which model did it. Naming the model in a header ships an internal
// implementation detail to whoever opens the deliverable, and invites the reader
// to weigh a proposal by its brand rather than on its merits. The provenance is
// not lost: the export returns it as `stages`, the CLI prints it beside the
// written path, and `review_runs` keeps the exact provider/model/profile.

import { type Fields, type ReviewStoreProvider, resolveRunOutput } from 'translation-harness';
import type { RegisteredTarget } from '../targets/index.ts';
import { richTextDiff } from './diff.ts';
import { type RunProvenance, showSourceOf } from './review.ts';
import { bodyStyle, ROLE, type RoleStyle } from './theme.ts';
import { reviewFieldKeys, type SourceLang } from './types.ts';
import {
  BODY_ALIGNMENT,
  type CellValue,
  estimateRowHeight,
  HEADER_ALIGNMENT,
  newWorkbook,
  saveWorkbook,
  styleBlock,
} from './xlsx.ts';

/** How a column participates in the outline group that hides the intermediate
 * stages: `hidden` columns collapse; `summary` is the visible column the group
 * collapses toward; plain columns stay visible and ungrouped. */
type Outline = 'hidden' | 'summary' | undefined;

interface StagedColumn {
  header: string;
  width: number;
  style: RoleStyle;
  outline: Outline;
  value(row: BaseRow): CellValue;
}

interface BaseRow {
  rowNumber: number;
  identifier: string;
  source: Fields;
  corpus: Fields;
}

interface Stage {
  runId: string;
  /** The header-facing name of this stage: what it did, not what ran it. */
  label: string;
  resolved: Map<number, Fields>;
}

export interface StagedReviewExportResult {
  path: string;
  /** Which run produced each stage. Never rendered; printed by the CLI. */
  stages: RunProvenance[];
}

/**
 * A second translation of the same requirements, reached through a different
 * source language, laid beside the chain for inspection and marked as the one
 * NOT to adopt. Keyed by identifier because row numbers belong to one workbook.
 */
export interface StagedComparison {
  /** What the column is, in the workbook's own language. Names a source
   *  language, never a target id and never a model. */
  label: string;
  /** identifier -> that translation's fields, as `translationsByIdentifier`
   *  reads them from the other target's registry. */
  values: Map<string, Fields>;
}

export interface StagedReviewExportOptions {
  dataRoot: string;
  workDir: string;
  /** The review runs in stage order: [stage1] or [stage1, stage2, ...]. */
  runIds: string[];
  outputPath: string;
  allowPartial?: boolean;
  /** Render a rejected sibling translation and its distance from the final. */
  comparison?: StagedComparison;
}

/** How a source language is named in a French header. A closed record over
 *  `SourceLang`, so adding a source language is a compile error here rather
 *  than an English word appearing in a French deliverable. */
const SOURCE_LANGUAGE_FR: Record<SourceLang, string> = {
  English: "l'anglais",
  German: "l'allemand",
  Dutch: 'le néerlandais',
};

/** The header-facing name of a comparison column: the route the translation
 *  took, plus the fact that it is not the one to use. */
export function comparisonLabel(sourceLang: SourceLang): string {
  return `traduction via ${SOURCE_LANGUAGE_FR[sourceLang]} (rejetée)`;
}

/**
 * The header name for a stage: its ordinal, qualified by the kind of pass it
 * was. Whether the reviewer saw the source is recorded in the run's options at
 * init, and is the one distinction a reviewer needs to read a column - a
 * bilingual pass checked the French against the English, a monolingual one only
 * read the French. The ordinal alone carries the chain order when the flag is
 * absent, which is what a run written before it was recorded looks like.
 */
function stageLabel(index: number, options: Readonly<Record<string, unknown>>): string {
  const showSource = showSourceOf(options);
  const kind = showSource === true ? ' (bilingue)' : showSource === false ? ' (monolingue)' : '';
  return `revue ${index + 1}${kind}`;
}

export async function exportStagedReviewWorkbook(
  openReview: ReviewStoreProvider,
  target: RegisteredTarget,
  options: StagedReviewExportOptions,
): Promise<StagedReviewExportResult> {
  if (!options.runIds.length)
    throw new Error('exportStagedReviewWorkbook: at least one run id is required');
  const config = target.config;

  const provenance: RunProvenance[] = [];
  const stages: Stage[] = [];
  // The corpus (original translation) and the row identity come from the first
  // stage's snapshot: its target is the accepted corpus that stage 1 reviewed.
  let base: BaseRow[] | null = null;

  for (const [i, runId] of options.runIds.entries()) {
    const store = openReview(runId);
    const record = await store.run();
    if (!record) throw new Error(`Unknown review run ${runId}`);
    if (record.status !== 'completed' && !options.allowPartial)
      throw new Error(
        `Review run ${runId} is ${record.status}; pass --allow-partial to export it unfinished`,
      );
    const label = stageLabel(i, record.options);
    provenance.push({
      position: i + 1,
      label,
      runId,
      provider: record.provider,
      model: record.model,
      reviewerProfile: record.profile,
    });
    const snapshot = await store.snapshot();
    base ??= snapshot.map((item) => ({
      rowNumber: item.rowNumber,
      identifier: item.identifier,
      source: { ...item.source },
      corpus: { ...item.target },
    }));
    // The library's, not a copy of it. What a resolved run means has to be one
    // answer: a chained run snapshots it as its own target and this renders it
    // as the stage's result, and two halves of one database disagreeing about
    // that is the split the library exists to prevent.
    stages.push({ runId, label, resolved: resolveRunOutput(snapshot) });
  }
  const primary = options.runIds[0]!;
  base ??= [];

  // Every stage must cover the same rows, or the chain does not line up.
  const baseRows = new Set(base.map((r) => r.rowNumber));
  for (const stage of stages) {
    if (stage.resolved.size !== baseRows.size || [...baseRows].some((n) => !stage.resolved.has(n)))
      throw new Error(
        `Review run ${stage.runId} does not cover the same rows as ${primary}; the runs are not a chain`,
      );
  }

  const reviewFields = reviewFieldKeys(config);
  const labelOf = new Map(config.source.fields.map((f) => [f.key, f.label]));
  const comparison = options.comparison;

  // The resolved value of a field at a given stage, falling back to the corpus.
  const stageValue = (stageIndex: number, row: BaseRow, field: string): string | null =>
    stages[stageIndex]!.resolved.get(row.rowNumber)?.[field] ?? row.corpus[field] ?? null;
  // The value the stage BEFORE `stageIndex` produced: the previous stage, or the
  // corpus for stage 0. Used as the "before" side of the diff.
  const beforeValue = (stageIndex: number, row: BaseRow, field: string): string | null =>
    stageIndex === 0 ? (row.corpus[field] ?? null) : stageValue(stageIndex - 1, row, field);

  const columns: StagedColumn[] = [
    {
      header: 'Commentaires',
      width: 28,
      style: ROLE.comments,
      outline: undefined,
      value: () => null,
    },
    {
      header: 'Identifier',
      width: 16,
      style: ROLE.identifier,
      outline: undefined,
      value: (row) => row.identifier,
    },
  ];

  for (const f of reviewFields) {
    const label = labelOf.get(f) ?? f;
    columns.push({
      header: label,
      width: 48,
      style: ROLE.source,
      outline: undefined,
      value: (row) => row.source[f] ?? null,
    });
    columns.push({
      header: `${label} - corpus`,
      width: 48,
      style: ROLE.corpus,
      outline: 'hidden',
      value: (row) => row.corpus[f] ?? null,
    });
    stages.forEach((stage, i) => {
      columns.push({
        header: `${label} - ${stage.label}`,
        width: 48,
        style: ROLE.review,
        outline: 'hidden',
        value: (row) => stageValue(i, row, f),
      });
      columns.push({
        header: `${label} - ${stage.label} diff`,
        width: 48,
        style: ROLE.diff,
        outline: 'hidden',
        value: (row) => richTextDiff(beforeValue(i, row, f), stageValue(i, row, f)),
      });
    });
    columns.push({
      header: `${label} - version finale`,
      width: 48,
      style: ROLE.final,
      outline: 'summary',
      value: (row) => stageValue(stages.length - 1, row, f),
    });
    // The rejected sibling translation and its distance from the final one.
    // Both stay visible and outside the outline group: unlike the stage
    // intermediates, which record how the final value was reached, these exist
    // to be read against it, and a column collapsed on open is not inspected.
    if (comparison) {
      const other = (row: BaseRow): string | null =>
        comparison.values.get(row.identifier)?.[f] ?? null;
      columns.push({
        header: `${label} - ${comparison.label}`,
        width: 48,
        style: ROLE.rejected,
        outline: undefined,
        value: other,
      });
      columns.push({
        // The diff runs rejected -> final, matching the stage diffs' direction
        // (what was there, then what replaced it): struck red is what the
        // rejected rendering said, bold green what the final one says.
        header: `${label} - écart avec la version finale`,
        width: 48,
        style: ROLE.diff,
        outline: undefined,
        value: (row) => richTextDiff(other(row), stageValue(stages.length - 1, row, f)),
      });
    }
  }

  // Passthrough source fields (Family, ...) trail the content, muted.
  for (const f of config.source.fields.filter((s) => !s.translate)) {
    columns.push({
      header: f.label,
      width: 30,
      style: ROLE.passthrough,
      outline: undefined,
      value: (row) => row.source[f.key] ?? null,
    });
  }

  const workbook = newWorkbook(config.export.creator);
  const sheet = workbook.addWorksheet(config.export.sheet);
  // The collapse toggle sits on the column to the right of a group, over `final`.
  sheet.outline.summaryRight = true;

  // A column handle carries what is true of the whole axis - its width and its
  // place in the outline. The body face is the workbook's default font, and a
  // role's tint or input box is painted over the data rows below, once they
  // exist.
  columns.forEach((c, i) => {
    const col = sheet.getColumn(i + 1);
    col.width = c.width;
    if (c.outline === 'hidden') {
      col.outlineLevel = 1;
      col.hidden = true;
    } else if (c.outline === 'summary') {
      col.collapsed = true;
    }
  });

  const headerCells = sheet.addRow(columns.map((c) => c.header));
  headerCells.forEach((cell, i) => {
    const style = columns[i]!.style;
    cell.font = style.headerFont;
    cell.fill = style.headerFill;
    cell.alignment = HEADER_ALIGNMENT;
  });
  sheet.getRow(1).height = 40;

  // Every data row states its own height - see `estimateRowHeight`. The hidden
  // stage columns are left out of the estimate: they are collapsed on open, and a
  // diff of a 2000-character field would otherwise pin every row to the cap.
  const widths = columns.map((c) => (c.outline === 'hidden' ? null : c.width));
  base.forEach((row, i) => {
    const values = columns.map((c) => c.value(row));
    sheet.addRow(values);
    sheet.getRow(i + 2).height = estimateRowHeight(values, widths);
  });

  // Body styling covers the data rows as blocks, so it reaches the cells a row
  // left empty - the comments column is entirely empty on export, and an input
  // cell that renders neither its tint nor its box does not read as one.
  const lastRow = base.length + 1;
  styleBlock(sheet, 2, 1, lastRow, columns.length, { alignment: BODY_ALIGNMENT });
  columns.forEach((c, i) => {
    const style = bodyStyle(c.style);
    if (style) styleBlock(sheet, 2, i + 1, lastRow, i + 1, style);
  });

  // No frozen pane, as in `export.ts`: the header row scrolls with the data.
  // The filter has to span the data, not the header alone; the used range is
  // that block, read after the rows and their styling exist.
  sheet.autoFilter = sheet.usedRange?.address;

  return { path: saveWorkbook(workbook, options.outputPath), stages: provenance };
}
