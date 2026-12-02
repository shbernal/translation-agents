// External-review workbook builder: the publication workbook, handed to a
// reviewer outside the project.
//
// It renders the target's own `ExportLayout` - the same columns, the same
// values, the same palette as `export.ts`, from the same `resolveExportCorpus` -
// and adds exactly two things:
//
//   * a free-text comments column at the very front, warm and boxed, the one
//     cell on the sheet a human is invited to type into, headed in the language
//     the target publishes (`commentsHeader`);
//   * an Excel outline group over the columns the layout marks `intermediate`,
//     collapsed on open.
//
// So the sheet opens looking like the deliverable, and a reviewer who wants to
// see how a value was reached expands the group rather than opening a second
// file. For Cyber Essentials the intermediates are the atoms - `preamble` and
// `stem`, English and French - because the published text is composed from them
// rather than translated as itself; the composed columns are what the group
// collapses toward and get no intermediates of their own.
//
// Nothing here reads a review run. This is a render of the corpus, not a stage
// of the review lifecycle: what a reviewer writes in the comments column comes
// back as prose, and is acted on by hand.

import type { DatabaseSync } from 'node:sqlite';
import {
  COMMENTS_WIDTH,
  columnValue,
  commentsHeader,
  type ExportCorpus,
  type ExportOptions,
  resolveExportCorpus,
  styleFor,
} from './export.ts';
import { bodyStyle, ROLE } from './theme.ts';
import type { ExportColumn, TargetConfig } from './types.ts';
import {
  BODY_ALIGNMENT,
  DEFAULT_COLUMN_WIDTH,
  estimateRowHeight,
  HEADER_ALIGNMENT,
  newWorkbook,
  saveWorkbook,
  styleBlock,
} from './xlsx.ts';

/**
 * How a layout column takes part in the outline: `hidden` collapses into the
 * group, `summary` is the visible column the group collapses toward (Excel puts
 * the expand toggle there, and marks it `collapsed`), and everything else stays
 * plain. A run of `intermediate` columns therefore ends at the first column that
 * is not one - which is why `intermediate` has to be set on adjacent columns.
 */
type Outline = 'hidden' | 'summary' | undefined;

function outlineOf(columns: readonly ExportColumn[], i: number): Outline {
  if (columns[i]?.intermediate) return 'hidden';
  return columns[i - 1]?.intermediate ? 'summary' : undefined;
}

export function exportExternalReviewWorkbook(
  db: DatabaseSync,
  target: TargetConfig,
  options: ExportOptions,
): string {
  const corpus: ExportCorpus = resolveExportCorpus(db, target, options);
  const columns = target.export.columns;

  const workbook = newWorkbook(target.export.creator);
  const sheet = workbook.addWorksheet(target.export.sheet);
  // The collapse toggle sits on the column to the right of a group, over the
  // first column of the finished document that follows the working ones.
  sheet.outline.summaryRight = true;

  // A column handle carries what is true of the whole axis - its width and its
  // place in the outline. The body face is the workbook's default font, and a
  // role's tint or input box is painted over the data rows below, once they
  // exist.
  sheet.getColumn(1).width = COMMENTS_WIDTH;
  columns.forEach((col, i) => {
    const handle = sheet.getColumn(i + 2);
    if (col.width) handle.width = col.width;
    const outline = outlineOf(columns, i);
    if (outline === 'hidden') {
      handle.outlineLevel = 1;
      handle.hidden = true;
    } else if (outline === 'summary') {
      handle.collapsed = true;
    }
  });

  const headerCells = sheet.addRow([
    commentsHeader(target.targetLang),
    ...columns.map((c) => c.header),
  ]);
  headerCells.forEach((cell, i) => {
    const column = columns[i - 1];
    const style = column ? styleFor(column.kind) : ROLE.comments;
    cell.font = style.headerFont;
    cell.fill = style.headerFill;
    cell.alignment = HEADER_ALIGNMENT;
  });
  sheet.getRow(1).height = 32;

  // Every data row states its own height - see `estimateRowHeight`. The hidden
  // columns are left out of the estimate: they are collapsed on open, and the
  // atoms of a 2000-character requirement would otherwise pin every row to the
  // cap for text nobody has expanded.
  const widths = [
    COMMENTS_WIDTH,
    ...columns.map((c, i) =>
      outlineOf(columns, i) === 'hidden' ? null : (c.width ?? DEFAULT_COLUMN_WIDTH),
    ),
  ];
  corpus.rows.forEach((row, i) => {
    const values = [null, ...columns.map((c) => columnValue(c, row, corpus))];
    sheet.addRow(values);
    sheet.getRow(i + 2).height = estimateRowHeight(values, widths);
  });

  // Body styling covers the data rows as blocks, so it reaches the cells a row
  // left empty - the comments column is entirely empty on export, and an input
  // cell that renders neither its tint nor its box does not read as one.
  const lastRow = corpus.rows.length + 1;
  styleBlock(sheet, 2, 1, lastRow, columns.length + 1, { alignment: BODY_ALIGNMENT });
  const commentsStyle = bodyStyle(ROLE.comments);
  if (commentsStyle) styleBlock(sheet, 2, 1, lastRow, 1, commentsStyle);
  columns.forEach((col, i) => {
    const style = bodyStyle(styleFor(col.kind));
    if (style) styleBlock(sheet, 2, i + 2, lastRow, i + 2, style);
  });

  // No frozen pane, as in `export.ts`: the header row scrolls with the data.
  // The filter has to span the data, not the header alone; the used range is
  // that block, read after the rows and their styling exist.
  sheet.autoFilter = sheet.usedRange?.address;

  if (target.export.title) workbook.properties.lastModifiedBy = target.export.title;

  return saveWorkbook(workbook, options.outputPath);
}
