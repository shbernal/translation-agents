// Thin, typed helpers over @shbernal/ts-xlsx: read a source workbook into plain
// cell values, and build/serialize styled output workbooks. All I/O is the
// library's synchronous Uint8Array boundary; disk access lives here.
//
// What is *not* here is as much the point: addresses (`encodeAddress`,
// `numberToColumn`), the used range behind an autofilter, wrapped-line counting
// and the plain text of a cell value all come from the library, and callers
// import them from it directly rather than through a re-export of ours.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  type Alignment,
  type Border,
  type CellStyle,
  type CellValue,
  cellValueToText,
  encodeAddress,
  estimateWrappedLines,
  type Fill,
  type Font,
  type RichTextRun,
  type RichTextValue,
  readXlsx,
  Workbook,
  type Worksheet,
  writeXlsx,
} from '@shbernal/ts-xlsx';
import { BODY_FONT, WORKBOOK_THEME } from './theme.ts';

// Column colours live in `theme.ts` (the shared palette); this module keeps
// only the geometry-ish defaults every sheet shares.
export const BODY_ALIGNMENT: Alignment = { vertical: 'top', wrapText: true };
export const HEADER_ALIGNMENT: Alignment = { vertical: 'center', wrapText: true };

/**
 * A new workbook carrying this project's identity, palette and body face.
 * Every exporter starts here so no sheet is left on the Office default theme,
 * whose accents a reader's own charts and table styles would otherwise follow.
 *
 * `setDefaultFont` is what makes the body face reach a cell nothing styled -
 * it writes the styles part's font 0. It also settles what a rich-text run
 * inherits: a run's format element is complete in itself, so a facet it omits
 * (the diff's plain segments name no font at all) falls back here rather than
 * to the cell's own font.
 */
export function newWorkbook(creator = 'translation-agents'): Workbook {
  const workbook = new Workbook();
  workbook.properties.creator = creator;
  workbook.properties.created = new Date();
  workbook.setTheme(WORKBOOK_THEME);
  workbook.setDefaultFont(BODY_FONT);
  return workbook;
}

/**
 * A new workbook with no identity of ours on it at all.
 *
 * For generating an *input*: a source workbook stands in for something a client
 * sent us, and a generated one that carries the publication theme would let an
 * export test pass because both ends were painted from the same palette.
 */
export function newPlainWorkbook(): Workbook {
  return new Workbook();
}

/**
 * Paint a style over a rectangular block of body cells, bounded to the rows
 * that hold data.
 *
 * A tint or an input box belongs to the rows a reviewer reads, not to the
 * column: a column-level fill is one attribute that Excel renders all the way
 * down to row 1048576, so the sheet ends in a stripe of colour under the last
 * control. A range states the same thing about exactly the cells it covers, and
 * materializes them, which is also what makes an empty input cell render its
 * fill at all. Call it after the rows are written - a materialized cell counts
 * toward the used range, so styling first would push `addRow` past the block.
 */
export function styleBlock(
  sheet: Worksheet,
  top: number,
  left: number,
  bottom: number,
  right: number,
  style: CellStyle,
): void {
  if (bottom < top || right < left) return;
  sheet.getRange(top, left, bottom, right).style = style;
}

/** Points one wrapped line of the 10pt body face occupies. */
const LINE_HEIGHT = 13;

/** A row holding a single line of body text - Excel's own `defaultRowHeight`. */
const SINGLE_LINE_HEIGHT = 15;

/**
 * The width to estimate a column at when it states none of its own.
 *
 * A guess, and the library declines to publish it as a constant for a good
 * reason: a width is counted in digits of the default font's maximum digit
 * width, so 8.43 is Calibri 11's answer and not every workbook's. It stands
 * here only because a fallback that is roughly right beats dropping a narrow
 * column out of a height estimate entirely. No target's layout leaves a column
 * widthless today, so nothing currently reaches it.
 */
export const DEFAULT_COLUMN_WIDTH = 8.43;

/**
 * How tall a data row may get. Far below the library's `MAX_ROW_HEIGHT`, and set
 * against the other limit that bounds this: Excel draws at most 1024 characters
 * of a cell in the grid however tall its row is (the whole value stays readable
 * in the formula bar, and by widening the row). At the 48-character width the
 * content columns use, 1024 characters is about 21 lines - so a taller row would
 * buy no more visible text, only more layout for Excel to do.
 */
export const BODY_ROW_HEIGHT_CAP = 21 * LINE_HEIGHT;

/**
 * The height to give a data row, from the text it holds and the widths of the
 * columns holding it.
 *
 * That a height is written at all matters more than the exact number. A row left
 * without one carries no `ht`/`customHeight`, which leaves Excel to auto-fit it
 * at paint time - and auto-fitting a sheet whose columns all wrap and whose cells
 * run to a couple of thousand characters is work Excel does lazily and
 * incompletely: bands of the sheet open blank until they are clicked, and laying
 * one band out costs another its layout. An explicit height settles the geometry
 * before the file is ever opened, so there is nothing left to compute.
 *
 * A null width drops its column from the estimate. Hidden columns pass null: they
 * sit collapsed behind an outline group, and letting the widest thing on the
 * sheet - a diff nobody has expanded - set every row height would pin the whole
 * sheet to the cap.
 */
export function estimateRowHeight(
  values: readonly CellValue[],
  widths: readonly (number | null | undefined)[],
  cap: number = BODY_ROW_HEIGHT_CAP,
): number {
  let lines = 1;
  values.forEach((value, i) => {
    const width = widths[i];
    // `estimateWrappedLines` throws on a non-positive width rather than answer
    // Infinity; a dropped column is the caller's intent, so screen for it here.
    if (!width || width <= 0) return;
    lines = Math.max(lines, estimateWrappedLines(cellValueToText(value), width));
  });
  return Math.min(cap, Math.max(SINGLE_LINE_HEIGHT, lines * LINE_HEIGHT));
}

export interface LoadedSheet {
  readonly workbook: Workbook;
  readonly sheet: Worksheet;
  readonly rowCount: number;
  readonly columnCount: number;
  cell(row: number, col: number): CellValue;
  /**
   * The cell as plain text, or null when it holds none. Null rather than the
   * library's `""` because a blank is a decision upstream: ingestion skips a row
   * whose identifier is blank and rejects a blank required field, and neither
   * reads as an empty string.
   */
  text(row: number, col: number): string | null;
}

/** Read one worksheet from an .xlsx file for value inspection. */
export function loadSheet(path: string, sheetName: string): LoadedSheet {
  const workbook = readXlsx(new Uint8Array(readFileSync(path)));
  // `requireWorksheet` over `getWorksheet`: a miss here is a typo, a renamed tab
  // or a stale template, and it throws naming every sheet the file does have.
  const sheet = workbook.requireWorksheet(sheetName);
  return {
    workbook,
    sheet,
    rowCount: sheet.rowCount,
    columnCount: sheet.columnCount,
    cell: (row, col) => sheet.getCell(encodeAddress(col, row)).value,
    text: (row, col) => sheet.getCell(encodeAddress(col, row)).text || null,
  };
}

/** Serialize a workbook to disk, creating parent directories as needed. */
export function saveWorkbook(workbook: Workbook, path: string): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, writeXlsx(workbook));
  return path;
}

export type {
  Alignment,
  Border,
  CellStyle,
  CellValue,
  Fill,
  Font,
  RichTextRun,
  RichTextValue,
  Worksheet,
};
export { Workbook };
