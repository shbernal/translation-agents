// Multi-destination publication workbook: one source, every destination beside
// it, on one sheet.
//
// The pipeline is per target and stays that way - one registry, one prompt, one
// review lifecycle per destination language, because every judgement about a
// destination is duplicated rather than shared (docs/nis2-nl.md). What is
// shared is the reading of the source, and that is exactly what makes a joined
// deliverable meaningful: `nis2-nl-en` and `nis2-nl-fr` answer the same 584
// rows of the same Dutch, so a reader comparing the English and the French of
// article 21 should not have to open two files and trust that row 342 is the
// same provision in both.
//
// So this reads N finished corpora and renders them as one sheet. It joins on
// the identifier and refuses to return if the corpora disagree about a single
// source cell, which is the only way two registries built from two copies of
// one workbook can silently drift apart.
//
// It is a third render of the same values, beside `export.ts` and
// `export-external.ts`, and like them it draws every cell from
// `resolveExportCorpus`: overrides merged, drift refused, vocabularies checked.
// The three deliverables differ in how a column is laid out, never in what it
// says.
//
// Layout-wise it is the external render's shape rather than the plain export's,
// because a sheet holding every destination is read by a human comparing them
// and not by a machine: a comments column at the very front, and an outline
// group over the columns the layouts mark `intermediate`, collapsed on open, so
// the file opens on the finished document and expands to show how it was
// reached. What it adds beyond that is a colour per destination, which is the
// one thing a single-destination sheet never needs - green is enough when
// everything green is the translation, and stops being enough the moment two
// languages are answering the same column.

import type { DatabaseSync } from 'node:sqlite';
import type { Fields } from 'translation-harness';
import {
  COMMENTS_WIDTH,
  columnValue,
  commentsHeader,
  type ExportCorpus,
  resolveExportCorpus,
} from './export.ts';
import { bodyStyle, DESTINATION, ROLE, type RoleStyle } from './theme.ts';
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

/** One destination taking part in the combined sheet: its layout, its registry,
 *  and whatever a human has already decided about its translations. */
export interface CombinedEntry {
  readonly target: TargetConfig;
  readonly db: DatabaseSync;
  /** The target's source directory, required when its layout has vocabulary
   *  columns (each destination looks its values up in its own pack). */
  readonly targetDir?: string;
  /** Per-identifier replacements merged over this destination's corpus, read
   *  from its validated review workbook exactly as `export-external` reads it. */
  readonly targetOverrides?: Map<string, Fields>;
}

export interface CombinedOptions {
  readonly dataRoot: string;
  readonly outputPath: string;
  readonly allowPartial?: boolean;
}

/** One column of the combined sheet, and which entry's corpus answers it. */
export interface CombinedColumn {
  readonly column: ExportColumn;
  /** Index into the entries. The source and identifier columns are always the
   *  primary's, every destination column is its own target's. */
  readonly entry: number;
}

/** The source fields a layout renders, in layout order. */
function sourceFields(target: TargetConfig): string[] {
  return target.export.columns.flatMap((c) => (c.kind === 'source' ? [c.field] : []));
}

/**
 * The style for one column of the combined sheet.
 *
 * `styleFor` in `export.ts` answers by kind alone, which is right for a sheet
 * with one destination on it: everything a target published is green. Here the
 * kind says only *that* a column is a destination's, and the reader's question
 * is *whose*, so a destination column takes the colour of the entry it came
 * from. The source and the identifier are the primary's and keep their roles.
 */
function combinedStyleFor(kind: ExportColumn['kind'], entry: number): RoleStyle {
  switch (kind) {
    case 'identifier':
      return ROLE.identifier;
    case 'source':
      return ROLE.source;
    case 'target':
    case 'vocabulary':
    case 'derived':
      return DESTINATION[entry] as RoleStyle;
  }
}

/**
 * How a column takes part in the outline group, exactly as `export-external.ts`
 * reads it: `hidden` collapses into the group, `summary` is the visible column
 * the group collapses toward and carries its toggle, and anything else stays
 * plain.
 *
 * The flag is read off the combined column list rather than off any one target's
 * layout, so what is grouped is a source atom together with every destination's
 * answer to it. On NIS2 NL that is one run of six - `Eigen tekst` and both
 * renderings of it, `Aanhef` and both renderings of it - collapsing toward
 * `Tekst (nested)`, which leaves the sheet open on the three full-text columns
 * the deliverable exists for. Destinations that disagree about which of their
 * columns are working ones simply produce more than one group, each with its own
 * toggle; nothing here has to refuse that, because every group is still a run.
 */
type Outline = 'hidden' | 'summary' | undefined;

function outlineOf(columns: readonly CombinedColumn[], i: number): Outline {
  if (columns[i]?.column.intermediate) return 'hidden';
  return columns[i - 1]?.column.intermediate ? 'summary' : undefined;
}

/**
 * The combined layout, and every static check the join rests on.
 *
 * The shape is *interleaved*, not concatenated: each source column is followed
 * immediately by every destination's reading of it, so `Hoofdstuk` is followed
 * by `Chapter - EN` and `Chapitre - FR`, and `Tekst (nested)` by `Full text -
 * EN` and `Texte complet - FR`. Concatenating the two layouts instead would put
 * the Dutch of a provision and its French forty columns apart, which is the one
 * thing this workbook exists to avoid.
 *
 * A destination column is anchored by the *field* it reads: a `target` or
 * `vocabulary` column follows the `source` column of the same field, and a
 * `derived` column follows the primary's `derived` column of the same field.
 * That is inference rather than declaration, and it is deliberate - a combined
 * layout declared somewhere would be a third place to keep in step with the two
 * target layouts, and would drift the first time a column was added to one of
 * them. Anything it cannot anchor fails loudly below rather than being dropped.
 *
 * Exported so a layout can be checked without building two registries.
 */
export function combinedColumns(targets: readonly TargetConfig[]): CombinedColumn[] {
  if (targets.length < 2)
    throw new Error(
      'A combined workbook needs at least two targets; export one target with `export`',
    );
  const primary = targets[0]!;
  const ids = new Set(targets.map((t) => t.id));
  if (ids.size !== targets.length)
    throw new Error('A target cannot appear twice in one combined workbook');
  // Each destination is told apart by its colour, so there has to be one left to
  // give. Refusing beats handing two languages the same fill, which is the
  // failure this sheet is least able to survive: every cell would be right and
  // the reader would have no way to tell which language they were reading.
  if (targets.length > DESTINATION.length)
    throw new Error(
      `A combined sheet gives each destination a colour of its own and ${DESTINATION.length} are defined, so it cannot hold ${targets.length}; add a role to DESTINATION in theme.ts`,
    );

  for (const target of targets.slice(1)) {
    // The sheet states the source once, so what "the source" is has to be one
    // thing. Same language and the same columns in the same order.
    if (target.sourceLang !== primary.sourceLang)
      throw new Error(
        `'${target.id}' translates from ${target.sourceLang} and '${primary.id}' from ${primary.sourceLang}; a combined sheet renders the source once, so its targets have to read the same source`,
      );
    const fields = sourceFields(target);
    const expected = sourceFields(primary);
    if (fields.join('\0') !== expected.join('\0'))
      throw new Error(
        `'${target.id}' lays its source columns out as [${fields.join(', ')}] and '${primary.id}' as [${expected.join(', ')}]; a combined sheet renders the source once, so the layouts have to agree on what it is`,
      );
  }

  const claimed = targets.map(() => new Set<ExportColumn>());
  const columns: CombinedColumn[] = [];
  const place = (entry: number, column: ExportColumn): void => {
    columns.push({ entry, column });
    claimed[entry]!.add(column);
  };
  // Every destination's answer to one source column, in the order the targets
  // were named, so the same language sits in the same relative position all the
  // way across the sheet.
  const destinations = (match: (c: ExportColumn) => boolean): void => {
    targets.forEach((target, entry) => {
      for (const column of target.export.columns) if (match(column)) place(entry, column);
    });
  };

  for (const column of primary.export.columns) {
    switch (column.kind) {
      case 'identifier':
        place(0, column);
        break;
      case 'source':
        place(0, column);
        destinations(
          (c) => (c.kind === 'target' || c.kind === 'vocabulary') && c.field === column.field,
        );
        break;
      case 'derived':
        destinations((c) => c.kind === 'derived' && c.field === column.field);
        break;
      case 'target':
      case 'vocabulary':
        // Already placed, at the source column it reads.
        break;
    }
  }

  targets.forEach((target, entry) => {
    for (const column of target.export.columns) {
      if (column.kind === 'identifier' || column.kind === 'source') continue;
      if (claimed[entry]!.has(column)) continue;
      const anchor = column.kind === 'derived' ? 'derived' : 'source';
      throw new Error(
        `'${target.id}' column ${JSON.stringify(column.header)} reads '${column.field}', which '${primary.id}' does not render as a ${anchor} column; every destination column is placed beside the one it answers, so this one has nowhere to go`,
      );
    }
  });

  // A header is the only thing on this sheet that says which language a column
  // holds. Two identical ones would make the deliverable unreadable in exactly
  // the way it exists to fix, and this is also what stops two targets
  // publishing the *same* language from being joined: their layouts would have
  // headed both columns the same.
  const owner = new Map<string, string>();
  for (const { column, entry } of columns) {
    const first = owner.get(column.header);
    if (first !== undefined)
      throw new Error(
        `Two columns would be headed ${JSON.stringify(column.header)}, one from '${first}' and one from '${targets[entry]!.id}'; on a sheet holding more than one destination each target's layout has to name its own language`,
      );
    owner.set(column.header, targets[entry]!.id);
  }

  return columns;
}

/**
 * Confirm the corpora are answers to the same rows, cell for cell.
 *
 * Each target ingests its own copy of the generated workbook under
 * `data/source/<id>/`, and `resolveExportCorpus` has already held each one
 * against the copy it was ingested from. What it cannot see is the two copies
 * differing from *each other*, which is what happens when a corpus is rebuilt
 * for one target and not the other: both registries are internally consistent
 * and the joined sheet would state one target's Dutch beside another's
 * translation of a different sentence.
 *
 * The comparison is over the source fields the sheet *renders*, not over every
 * field the registry holds, and the difference is the whole point. A generated
 * corpus can carry per-destination working fields: NIS2 NL passes each row its
 * own and its ancestors' lead-ins already in the destination language
 * (`ownStemT`, `ancestorsT`), which is how a translated lead-in reaches its
 * descendants and why correcting one resets exactly the rows that depend on it.
 * Those fields are *supposed* to differ between two destinations - identical
 * ones would mean one target was reading the other's language - so comparing
 * them would refuse every join this render exists to perform. A field no column
 * reads cannot make a cell of the joined sheet false, so the rendered fields are
 * both the sound comparison and the complete one.
 */
function assertSameCorpus(
  targets: readonly TargetConfig[],
  corpora: readonly ExportCorpus[],
  fields: readonly string[],
): void {
  const primary = corpora[0]!;
  corpora.forEach((corpus, entry) => {
    if (entry === 0) return;
    const id = targets[entry]!.id;
    if (corpus.rows.length !== primary.rows.length)
      throw new Error(
        `'${id}' has ${corpus.rows.length} rows and '${targets[0]!.id}' has ${primary.rows.length}; rebuild both corpora from the same source before joining them`,
      );
    corpus.rows.forEach((row, i) => {
      const reference = primary.rows[i]!;
      if (row.identifier !== reference.identifier)
        throw new Error(
          `Row ${i + 1}: '${id}' holds ${row.identifier} where '${targets[0]!.id}' holds ${reference.identifier}; the two corpora are not in the same order`,
        );
      for (const field of fields) {
        if ((row.source[field] ?? null) === (reference.source[field] ?? null)) continue;
        throw new Error(
          `${reference.identifier}: '${id}' and '${targets[0]!.id}' disagree about the source field '${field}'; they were built from different versions of the source workbook`,
        );
      }
    });
  });
}

/**
 * The combined publication workbook.
 *
 * The first entry is the primary, and it decides how the sheet presents itself:
 * the sheet name, the identifier and source headers (both targets state the
 * Dutch ones in their own tongue), the title, the subject and the creator. A
 * workbook has one of each, so somebody has to own them, and composing a third
 * voice out of N layouts would put wording on the deliverable that no target's
 * layout was reviewed for.
 */
export function exportCombinedWorkbook(
  entries: readonly CombinedEntry[],
  options: CombinedOptions,
): string {
  const targets = entries.map((e) => e.target);
  const columns = combinedColumns(targets);
  const corpora = entries.map((entry) =>
    resolveExportCorpus(entry.db, entry.target, {
      dataRoot: options.dataRoot,
      outputPath: options.outputPath,
      allowPartial: options.allowPartial,
      targetDir: entry.targetDir,
      targetOverrides: entry.targetOverrides,
    }),
  );
  // `combinedColumns` has already held every target to the primary's sequence of
  // source columns, so the primary's is every target's.
  assertSameCorpus(targets, corpora, sourceFields(targets[0]!));

  const primary = targets[0]!;
  const workbook = newWorkbook(primary.export.creator);
  const sheet = workbook.addWorksheet(primary.export.sheet);
  // The collapse toggle sits on the column to the right of a group, over the
  // first column of the finished document that follows the working ones.
  sheet.outline.summaryRight = true;

  // A column handle carries what is true of the whole axis - its width and its
  // place in the outline. The comments column is column 1; every layout column
  // is shifted one to the right of where it sits in `columns`.
  sheet.getColumn(1).width = COMMENTS_WIDTH;
  columns.forEach(({ column }, i) => {
    const handle = sheet.getColumn(i + 2);
    if (column.width) handle.width = column.width;
    const outline = outlineOf(columns, i);
    if (outline === 'hidden') {
      handle.outlineLevel = 1;
      handle.hidden = true;
    } else if (outline === 'summary') {
      handle.collapsed = true;
    }
  });

  const headerCells = sheet.addRow([
    commentsHeader(primary.targetLang),
    ...columns.map(({ column }) => column.header),
  ]);
  headerCells.forEach((cell, i) => {
    const placed = columns[i - 1];
    const style = placed ? combinedStyleFor(placed.column.kind, placed.entry) : ROLE.comments;
    cell.font = style.headerFont;
    cell.fill = style.headerFill;
    cell.alignment = HEADER_ALIGNMENT;
  });
  sheet.getRow(1).height = 32;

  // Every data row states its own height - see `estimateRowHeight`. A combined
  // row is the tallest thing this project renders, since it holds the source
  // and both renderings of it, and the cap is what keeps it inside Excel's
  // ceiling. The hidden columns pass null and drop out of the estimate: they are
  // collapsed on open, and the atoms of a provision would otherwise pin every
  // row to the cap for text nobody has expanded.
  const widths = [
    COMMENTS_WIDTH,
    ...columns.map(({ column }, i) =>
      outlineOf(columns, i) === 'hidden' ? null : (column.width ?? DEFAULT_COLUMN_WIDTH),
    ),
  ];
  corpora[0]!.rows.forEach((_, i) => {
    const values = [
      null,
      ...columns.map(({ column, entry }) => {
        const corpus = corpora[entry]!;
        return columnValue(column, corpus.rows[i]!, corpus);
      }),
    ];
    sheet.addRow(values);
    sheet.getRow(i + 2).height = estimateRowHeight(values, widths);
  });

  // Body styling covers the data rows as blocks, so it reaches the cells a row
  // left empty - the comments column is entirely empty on export, and an input
  // cell that renders neither its tint nor its box does not read as one.
  const lastRow = corpora[0]!.rows.length + 1;
  styleBlock(sheet, 2, 1, lastRow, columns.length + 1, { alignment: BODY_ALIGNMENT });
  const commentsStyle = bodyStyle(ROLE.comments);
  if (commentsStyle) styleBlock(sheet, 2, 1, lastRow, 1, commentsStyle);
  columns.forEach(({ column, entry }, i) => {
    const style = bodyStyle(combinedStyleFor(column.kind, entry));
    if (style) styleBlock(sheet, 2, i + 2, lastRow, i + 2, style);
  });

  // No frozen pane, as in `export.ts`: the header row scrolls with the data.
  // The filter has to span the data, not the header alone; the used range is
  // that block, read after the rows and their styling exist.
  sheet.autoFilter = sheet.usedRange?.address;

  if (primary.export.title) workbook.properties.lastModifiedBy = primary.export.title;

  return saveWorkbook(workbook, options.outputPath);
}
