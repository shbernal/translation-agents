// Publication workbook builder. Rather than mutating the source workbook, we
// build a fresh sheet from the registry per the target's ExportLayout - which
// sidesteps column-insertion semantics entirely. Before writing, we re-ingest
// the source and assert per-row identifier + source-field equality, so a drifted
// source can never be silently published.
//
// Reading the corpus and rendering it are two functions, because there is more
// than one workbook to render from one corpus: `resolveExportCorpus` settles
// what every cell holds (overrides merged, drift refused, vocabularies checked)
// and `exportWorkbook` lays it out. The external-review render in
// `export-external.ts` is the second caller, and the split is what stops the two
// deliverables from ever disagreeing about a translation.

import type { DatabaseSync } from 'node:sqlite';
import { type Fields, parseFields } from 'translation-harness';
import { ingestSource } from './ingest.ts';
import type { ItemRow } from './registry.ts';
import { bodyStyle, ROLE, type RoleStyle } from './theme.ts';
import type { ExportColumn, TargetConfig } from './types.ts';
import { loadVocabulary, type VocabularyMap, vocabularyPath } from './vocabulary.ts';
import {
  BODY_ALIGNMENT,
  DEFAULT_COLUMN_WIDTH,
  estimateRowHeight,
  HEADER_ALIGNMENT,
  newWorkbook,
  saveWorkbook,
  styleBlock,
} from './xlsx.ts';

export interface ExportOptions {
  dataRoot: string;
  outputPath: string;
  allowPartial?: boolean;
  /**
   * Per-identifier target-field replacements merged over the accepted corpus
   * before rendering. `review-finalize` uses this to publish the human-chosen
   * translation without ever mutating `items`; absent identifiers/fields keep
   * their registry values.
   */
  targetOverrides?: Map<string, Fields>;
  /**
   * The target's source directory, holding `vocabularies/<field>.json`. Required
   * only when the layout has `vocabulary` columns; export throws otherwise.
   */
  targetDir?: string;
}

/** The style for a layout column. A vocabulary column carries a French
 *  value like a target column does, so the two share the green target role. */
export function styleFor(kind: ExportColumn['kind']): RoleStyle {
  switch (kind) {
    case 'identifier':
      return ROLE.identifier;
    case 'source':
      return ROLE.source;
    case 'target':
    case 'vocabulary':
    case 'derived':
      return ROLE.target;
  }
}

/**
 * The reader's own column: the one cell on a rendered sheet a human is invited
 * to type into, at the very front, warm and boxed (`ROLE.comments`).
 *
 * Two renders carry it, `export-external.ts` and `export-combined.ts`, and it is
 * the one column no target's layout states a header for - so the header has to
 * be chosen rather than read. It is chosen by the language the target publishes,
 * exactly as the termbase chooses its own labels (`termbase.ts`), and falls back
 * to French for the same reason: it is what every other deliverable here is
 * written in. On a combined sheet the primary answers, because the primary
 * decides that sheet's presentation throughout.
 *
 * It lives here rather than in either render because a reviewer who is handed
 * both files should not find the same column headed two different ways.
 */
const COMMENTS_HEADER: Readonly<Record<string, string>> = {
  English: 'Comments',
  French: 'Commentaires',
};

export function commentsHeader(targetLang: string): string {
  return COMMENTS_HEADER[targetLang] ?? (COMMENTS_HEADER.French as string);
}

/** Wide enough to hold a sentence without being the widest thing on the sheet. */
export const COMMENTS_WIDTH = 28;

/** One row of the corpus a workbook is rendered from, fields already parsed and
 *  any review overrides already merged. */
export interface ResolvedRow {
  readonly item: ItemRow;
  readonly identifier: string;
  readonly source: Record<string, string | null>;
  readonly target: Record<string, string | null>;
}

/** Everything a layout column can read: the rows, the controlled vocabularies
 *  its `vocabulary` columns look through, and the whole-corpus derivation. */
export interface ExportCorpus {
  readonly rows: readonly ResolvedRow[];
  readonly vocabularies: Map<string, VocabularyMap>;
  readonly derived: Map<string, Record<string, string | null>>;
}

/** The value a layout column renders for one row. */
export function columnValue(
  column: ExportColumn,
  row: ResolvedRow,
  corpus: ExportCorpus,
): string | null {
  switch (column.kind) {
    case 'identifier':
      return row.item.identifier;
    case 'source':
      return row.source[column.field] ?? null;
    case 'target':
      return row.target[column.field] ?? null;
    case 'vocabulary': {
      const value = row.source[column.field];
      if (value === null || value === undefined) return null;
      return corpus.vocabularies.get(column.field)?.entries[value] ?? null;
    }
    case 'derived':
      return corpus.derived.get(row.identifier)?.[column.field] ?? null;
  }
}

/**
 * Read the corpus a workbook is published from, and refuse to return anything a
 * renderer would have to paper over: an unfinished pass, a drifted source, a
 * vocabulary value nobody has translated, a row the derived hook skipped.
 *
 * Shared by the publication workbook below and the external-review render
 * (`export-external.ts`), so the two cannot disagree about what a cell holds -
 * they differ in how a column is laid out, never in what it says.
 */
export function resolveExportCorpus(
  db: DatabaseSync,
  target: TargetConfig,
  options: ExportOptions,
): ExportCorpus {
  const incomplete = db
    .prepare(
      "SELECT status, COUNT(*) AS count FROM items WHERE status != 'succeeded' GROUP BY status",
    )
    .all() as { status: string; count: number }[];
  if (incomplete.length && !options.allowPartial) {
    const detail = incomplete.map((r) => `${r.status}=${r.count}`).join(', ');
    throw new Error(`Cannot export until every row is accepted: ${detail}`);
  }

  const items = db.prepare('SELECT * FROM items ORDER BY row_number').all() as unknown as ItemRow[];

  // Integrity: re-ingest the source and confirm each row still matches.
  const fresh = new Map(ingestSource(options.dataRoot, target).map((r) => [r.rowNumber, r]));
  for (const item of items) {
    const src = fresh.get(item.row_number);
    if (!src) throw new Error(`Source row ${item.row_number} vanished since ingestion`);
    if (src.identifier !== item.identifier)
      throw new Error(`Identifier drift at row ${item.row_number}`);
    if (src.inputHash !== item.input_hash)
      throw new Error(`Source field drift at row ${item.row_number} (${item.identifier})`);
  }

  // Load any controlled vocabularies the layout references, then confirm every
  // source value is covered - a missing entry must fail the publish, never emit
  // a blank French cell.
  const vocabularies = new Map<string, VocabularyMap>();
  const vocabFields = [
    ...new Set(target.export.columns.filter((c) => c.kind === 'vocabulary').map((c) => c.field)),
  ];
  if (vocabFields.length) {
    if (!options.targetDir)
      throw new Error('export: targetDir is required for a layout with vocabulary columns');
    for (const field of vocabFields) {
      vocabularies.set(field, loadVocabulary(vocabularyPath(options.targetDir, field)));
    }
    for (const item of items) {
      const source = parseFields(item.source_json);
      for (const field of vocabFields) {
        const value = source[field];
        if (value === null || value === undefined) continue;
        if (!vocabularies.get(field)?.entries[value])
          throw new Error(
            `No '${field}' vocabulary entry for ${JSON.stringify(value)} at row ${item.row_number} (${item.identifier}); run 'build-vocabulary --field ${field}'`,
          );
      }
    }
  }

  // Resolve every row's fields before rendering any of them. A `derived`
  // column composes across rows - Cyber Essentials' nested text quotes
  // ancestors answered as separate rows - so the whole corpus has to be
  // resolved, overrides included, before the first cell can be written.
  const rows: ResolvedRow[] = items.map((item) => ({
    item,
    identifier: item.identifier,
    source: parseFields(item.source_json),
    target: options.targetOverrides?.has(item.identifier)
      ? {
          ...parseFields(item.target_json),
          ...(options.targetOverrides.get(item.identifier) as Fields),
        }
      : parseFields(item.target_json),
  }));

  const derived: Map<string, Record<string, string | null>> = target.derived?.(rows) ?? new Map();
  const derivedColumns = target.export.columns.filter((c) => c.kind === 'derived');
  if (derivedColumns.length && !target.derived) {
    throw new Error(
      `export: layout has derived columns but target '${target.id}' has no derived hook`,
    );
  }
  for (const row of rows) {
    const produced = derived.get(row.identifier);
    for (const column of derivedColumns) {
      if (produced?.[column.field] === undefined)
        throw new Error(
          `No derived '${column.field}' for ${row.identifier}; the target's derived hook must ` +
            'answer every row, with null for a genuinely empty cell',
        );
    }
  }

  return { rows, vocabularies, derived };
}

/**
 * The publication workbook: one column per layout entry, nothing hidden and
 * nothing a human is meant to type into. This is what `export` writes, and what
 * `review-finalize` republishes with the validated translations.
 */
export function exportWorkbook(
  db: DatabaseSync,
  target: TargetConfig,
  options: ExportOptions,
): string {
  const corpus = resolveExportCorpus(db, target, options);

  const workbook = newWorkbook(target.export.creator);
  const sheet = workbook.addWorksheet(target.export.sheet);

  const columns = target.export.columns;
  columns.forEach((col, i) => {
    if (col.width) sheet.getColumn(i + 1).width = col.width;
  });

  const headerCells = sheet.addRow(columns.map((c) => c.header));
  headerCells.forEach((cell, i) => {
    const style = styleFor(columns[i]!.kind);
    cell.font = style.headerFont;
    cell.fill = style.headerFill;
    cell.alignment = HEADER_ALIGNMENT;
  });
  sheet.getRow(1).height = 32;

  // Every data row states its own height - see `estimateRowHeight`.
  const widths = columns.map((c) => c.width ?? DEFAULT_COLUMN_WIDTH);
  corpus.rows.forEach((row, i) => {
    const values = columns.map((c) => columnValue(c, row, corpus));
    sheet.addRow(values);
    sheet.getRow(i + 2).height = estimateRowHeight(values, widths);
  });

  const lastRow = corpus.rows.length + 1;
  styleBlock(sheet, 2, 1, lastRow, columns.length, { alignment: BODY_ALIGNMENT });
  columns.forEach((col, i) => {
    const style = bodyStyle(styleFor(col.kind));
    if (style) styleBlock(sheet, 2, i + 1, lastRow, i + 1, style);
  });

  // No frozen pane: the header row scrolls with the data. A frozen row fights
  // the tall wrapped cells these sheets are made of, since a reader who scrolls
  // a 300-pixel row into view loses it again to the pinned header.
  // The filter has to span the data, not the header alone - Excel filters exactly
  // the ref it is given, and dropdowns over `A1:AE1` sort and filter nothing. The
  // used range is that block, read after the rows and their styling exist.
  sheet.autoFilter = sheet.usedRange?.address;

  if (target.export.title) workbook.properties.lastModifiedBy = target.export.title;

  return saveWorkbook(workbook, options.outputPath);
}
