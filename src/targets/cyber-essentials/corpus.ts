// Reads the Cyber Essentials requirements workbook as it was received and
// decomposes it into the atoms this project translates.
//
// Every other target maps worksheet columns straight to fields. This one cannot,
// because its source carries the same sentence several times over: the `Text`
// column renders each requirement with its ancestors' lead-ins quoted in front
// of it, so a corpus of 79 rows states 3,906 words to say 2,735. Translating
// that column would pay for every lead-in once per descendant and let the same
// sentence come back worded differently each time.
//
// So `Text` is not translated at all. It is *derived*, and this module is where
// that is established rather than assumed - `decompose` refuses to return unless
// the whole column reconstructs exactly from the atoms. What the model sees is
// `preamble` and `stem`; what the reader sees is composed back from them by
// `composeOwnText` and `composeNestedText`, in French exactly as in English.
//
// The generator lives in `src/` rather than in `scripts/` for the reason
// `kubernetes-glossary/corpus.ts` gives: the test that guards the committed
// .xlsx against drift calls exactly what produced it, not a second
// implementation that agrees with it today.

import { join } from 'node:path';
import type { FieldValue } from 'translation-harness';
import { loadSheet, newPlainWorkbook, type Workbook } from '../../core/xlsx.ts';

/** Worksheet the received workbook carries its rows on. */
export const RECEIVED_SHEET = 'Requirements';

/** The received workbook, relative to `data/source/cyber-essentials/`. */
export const RECEIVED_WORKBOOK = join('original', 'cyber-essentials-requirements.xlsx');

/** Sheet name of the generated, decomposed source workbook. */
export const CORPUS_SHEET = 'Requirements';

/** 1-based columns of the received workbook. */
const RECEIVED = {
  id: 1,
  reference: 2,
  theme: 3,
  themeTitle: 4,
  appliesTo: 5,
  subHeading: 6,
  block: 7,
  bullet: 8,
  nestedText: 9,
  ownText: 10,
} as const;

/**
 * One requirement, decomposed.
 *
 * `preamble` and `stem` partition the row's own text and are the only
 * translatable content. `stem` is the lead-in that this row's children quote
 * when they state their own context, and it is null for a row with no children.
 * `preamble` is everything before it, and is null for the five mid-level rows
 * whose entire text *is* the lead-in.
 */
export interface CeRequirement {
  /** Dotted reference, e.g. `1.1.2.1`. The row identifier. */
  readonly reference: string;
  /** The scheme's own id, e.g. `CE_01.01.02.01`. Passthrough. */
  readonly id: string;
  readonly theme: string;
  readonly themeTitle: string;
  readonly appliesTo: string;
  readonly subHeading: string | null;
  readonly block: string;
  readonly bullet: string | null;
  /** Dotted reference of the parent, or null at the top level. */
  readonly parent: string | null;
  readonly preamble: string | null;
  readonly stem: string | null;
}

/**
 * Normalize a cell to the text this project stores.
 *
 * Runs of spaces and tabs collapse, because the received workbook is
 * inconsistent about them and a difference nobody can see must not produce two
 * translation units. Newlines are kept: three rows carry bulleted lists inside
 * one cell and the line breaks are the only thing marking them.
 */
function norm(value: string | null): string {
  if (value === null) return '';
  return value
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();
}

function blankToNull(value: string): string | null {
  return value === '' ? null : value;
}

/** The dotted reference of a reference's parent, or null at the top level. */
export function parentReference(reference: string): string | null {
  const parts = reference.split('.');
  return parts.length > 2 ? parts.slice(0, -1).join('.') : null;
}

/** Every ancestor of a reference, outermost first. */
export function ancestorReferences(reference: string): string[] {
  const chain: string[] = [];
  for (let parent = parentReference(reference); parent; parent = parentReference(parent)) {
    chain.unshift(parent);
  }
  return chain;
}

/**
 * What separates a row's preamble from its lead-in: a blank line.
 *
 * Checked, not assumed - `decompose` refuses a row that separates them any
 * other way. It holds for all ten rows that have both halves, and it is what
 * makes the split a slice with nothing dropped in the middle.
 */
export const PREAMBLE_SEPARATOR = '\n\n';

/** How a row's own text is put back together from its two halves. */
export function composeOwnText(preamble: string | null, stem: string | null): string {
  return [preamble, stem].filter((part) => part).join(PREAMBLE_SEPARATOR);
}

/** What separates the quoted lead-ins from each other and from the own text. */
const NESTED_SEPARATOR = '\n';

/** One ancestor's quoted lead-in, as the received `Text` column renders it. */
function quoteStem(reference: string, stem: string): string {
  return `[${reference} - ${stem}]`;
}

/**
 * A row's nested text: every ancestor's lead-in, then the row's own text.
 *
 * This is the received `Text` column, and reproducing it byte for byte from the
 * atoms is what `decompose` checks. Once it holds in English it holds in French
 * for free, because the same function runs over the translated atoms.
 */
export function composeNestedText(
  reference: string,
  ownText: string,
  stemFor: (reference: string) => string | null,
): string {
  const quoted = ancestorReferences(reference)
    .map((ancestor) => {
      const stem = stemFor(ancestor);
      return stem === null ? null : quoteStem(ancestor, stem);
    })
    .filter((part): part is string => part !== null);
  return [...quoted, ownText].join(NESTED_SEPARATOR);
}

/** What `decompose` proved about the workbook it read. */
export interface DecomposeReport {
  readonly rows: number;
  readonly stems: number;
  readonly translatableWords: number;
  readonly nestedWords: number;
}

export interface Decomposed {
  readonly requirements: readonly CeRequirement[];
  readonly report: DecomposeReport;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed === '' ? 0 : trimmed.split(/\s+/).length;
}

/**
 * Read the received workbook and decompose it, or throw saying what is wrong.
 *
 * The refusals are the point. Each one guards a property the rest of the target
 * is built on, and none of them is inferred by pattern-matching the text: the
 * children state their parent's lead-in verbatim, so the split point is given
 * by the data. If NCSC reships this workbook shaped differently, this throws
 * and a test fails, rather than the French going quietly wrong.
 */
export function decompose(dataRoot: string): Decomposed {
  const path = join(dataRoot, 'source', 'cyber-essentials', RECEIVED_WORKBOOK);
  const sheet = loadSheet(path, RECEIVED_SHEET);

  interface Raw {
    readonly reference: string;
    readonly ownText: string;
    readonly nestedText: string;
    readonly rowNumber: number;
    readonly cells: Record<keyof typeof RECEIVED, string>;
  }

  const raw: Raw[] = [];
  for (let row = 2; row <= sheet.rowCount; row++) {
    const reference = norm(sheet.text(row, RECEIVED.reference));
    if (reference === '') continue;
    const cells = Object.fromEntries(
      Object.entries(RECEIVED).map(([key, col]) => [key, norm(sheet.text(row, col))]),
    ) as Record<keyof typeof RECEIVED, string>;
    raw.push({
      reference,
      ownText: cells.ownText,
      nestedText: cells.nestedText,
      rowNumber: row,
      cells,
    });
  }
  if (raw.length === 0) throw new Error(`[cyber-essentials] no rows found in ${path}`);

  const byReference = new Map(raw.map((r) => [r.reference, r]));
  if (byReference.size !== raw.length) {
    throw new Error('[cyber-essentials] duplicate reference in the received workbook');
  }
  for (const row of raw) {
    const parent = parentReference(row.reference);
    if (parent !== null && !byReference.has(parent)) {
      throw new Error(`[cyber-essentials] ${row.reference} has no parent row ${parent}`);
    }
  }

  // Every row's own text must be the exact tail of its nested text; the head is
  // its ancestors' quoted lead-ins and nothing else.
  for (const row of raw) {
    if (!row.nestedText.endsWith(row.ownText)) {
      throw new Error(
        `[cyber-essentials] ${row.reference}: 'Own text' is not the tail of 'Text'; ` +
          'the workbook no longer states its nesting the way this target reads it',
      );
    }
  }

  // Harvest each lead-in from the children that quote it, and refuse if two
  // siblings disagree about what their parent said.
  const stems = new Map<string, string>();
  for (const row of raw) {
    const head = row.nestedText.slice(0, row.nestedText.length - row.ownText.length).trim();
    if (head === '') continue;
    const opens = [...head.matchAll(/\[([\d.]+) - /g)];
    for (const [index, open] of opens.entries()) {
      const reference = open[1] as string;
      const bodyStart = (open.index as number) + (open[0] as string).length;
      const bodyEnd = index + 1 < opens.length ? (opens[index + 1]!.index as number) : head.length;
      const body = head.slice(bodyStart, bodyEnd).trim().replace(/]$/, '').trim();
      const seen = stems.get(reference);
      if (seen !== undefined && seen !== body) {
        throw new Error(
          `[cyber-essentials] siblings disagree on the lead-in of ${reference}:\n` +
            `  ${JSON.stringify(seen)}\n  ${JSON.stringify(body)}`,
        );
      }
      stems.set(reference, body);
    }
  }

  // Each lead-in must be the exact tail of the row it belongs to, which is what
  // makes the preamble/stem split a slice rather than a guess.
  for (const [reference, stem] of stems) {
    const row = byReference.get(reference);
    if (!row) throw new Error(`[cyber-essentials] lead-in quoted for missing row ${reference}`);
    if (!row.ownText.endsWith(stem)) {
      throw new Error(
        `[cyber-essentials] ${reference}: the lead-in its children quote is not the tail of ` +
          'its own text, so there is no split point',
      );
    }
    const head = row.ownText.slice(0, row.ownText.length - stem.length);
    if (head !== '' && !head.endsWith(PREAMBLE_SEPARATOR)) {
      throw new Error(
        `[cyber-essentials] ${reference}: the lead-in is not separated from its preamble by a ` +
          `blank line (found ${JSON.stringify(head.slice(-4))}); the split would drop characters`,
      );
    }
  }

  // A row with children must have a lead-in; otherwise a child's context is a
  // silent blank rather than a reported gap.
  for (const row of raw) {
    const parent = parentReference(row.reference);
    if (parent !== null && !stems.has(parent)) {
      throw new Error(`[cyber-essentials] ${parent} has children but no quoted lead-in`);
    }
  }

  const requirements: CeRequirement[] = raw.map((row) => {
    const stem = stems.get(row.reference) ?? null;
    const preamble =
      stem === null ? row.ownText : row.ownText.slice(0, row.ownText.length - stem.length).trim();
    return {
      reference: row.reference,
      id: row.cells.id,
      theme: row.cells.theme,
      themeTitle: row.cells.themeTitle,
      appliesTo: row.cells.appliesTo,
      subHeading: blankToNull(row.cells.subHeading),
      block: row.cells.block,
      bullet: blankToNull(row.cells.bullet),
      parent: parentReference(row.reference),
      preamble: blankToNull(preamble),
      stem,
    };
  });

  // The whole point, checked rather than trusted: the received `Text` column is
  // exactly what the atoms compose back to.
  const stemFor = (reference: string) => stems.get(reference) ?? null;
  for (const [index, requirement] of requirements.entries()) {
    const row = raw[index] as Raw;
    const ownText = composeOwnText(requirement.preamble, requirement.stem);
    if (ownText !== row.ownText) {
      throw new Error(`[cyber-essentials] ${requirement.reference}: own text does not recompose`);
    }
    const nested = composeNestedText(requirement.reference, ownText, stemFor);
    if (nested !== row.nestedText) {
      throw new Error(
        `[cyber-essentials] ${requirement.reference}: nested text does not recompose\n` +
          `  built:    ${JSON.stringify(nested.slice(0, 200))}\n` +
          `  received: ${JSON.stringify(row.nestedText.slice(0, 200))}`,
      );
    }
  }

  return {
    requirements,
    report: {
      rows: requirements.length,
      stems: stems.size,
      translatableWords: requirements.reduce(
        (total, r) => total + countWords(r.preamble ?? '') + countWords(r.stem ?? ''),
        0,
      ),
      nestedWords: raw.reduce((total, r) => total + countWords(r.nestedText), 0),
    },
  };
}

/** Column headers of the generated source workbook, in order. */
export const CORPUS_HEADERS = [
  'Reference',
  'CE ID',
  'Theme',
  'Theme title',
  'Applies to',
  'Sub-heading',
  'Block',
  'Bullet',
  'Parent',
  'Preamble',
  'Lead-in',
  'Lead-in (FR)',
  'Ancestor lead-ins (EN)',
  'Ancestor lead-ins (FR)',
  'Text',
] as const;

/**
 * The ancestor lead-in block a row carries into its prompt, one `ref: text` per
 * line, outermost first. Empty for a top-level row.
 *
 * It rides in the workbook as a passthrough column rather than being looked up
 * at prompt time, and that is deliberate: a passthrough field is inside
 * `hashInput`, so filling in a French lead-in resets exactly the rows that
 * depend on it and leaves every other row's translation standing. The
 * parent/child dependency becomes something resume enforces instead of an
 * ordering rule somebody has to remember.
 */
export function ancestorBlock(
  reference: string,
  stemFor: (reference: string) => string | null,
): string | null {
  const lines = ancestorReferences(reference)
    .map((ancestor) => {
      const stem = stemFor(ancestor);
      return stem === null || stem === '' ? null : `${ancestor}: ${stem}`;
    })
    .filter((line): line is string => line !== null);
  return lines.length ? lines.join('\n') : null;
}

/**
 * The decomposed source workbook.
 *
 * `frenchStems` is the committed, hand-checked `stems.fr.json`, and is empty on
 * the first pass. A row whose ancestors are not in it yet carries no French
 * block and its prompt falls back to the English one; filling the file in and
 * regenerating is what releases the next depth of the corpus.
 *
 * Deliberately `newPlainWorkbook()`, for the reason the glossary generator
 * gives: a source workbook is an input, and dressing an input in the
 * publication theme would make the export tests agree for the wrong reason.
 */
export function buildSourceWorkbook(
  requirements: readonly CeRequirement[],
  frenchStems: Readonly<Record<string, string>> = {},
): Workbook {
  const workbook = newPlainWorkbook();
  const sheet = workbook.addWorksheet(CORPUS_SHEET);
  sheet.addRow([...CORPUS_HEADERS]);

  const englishStem = new Map(requirements.map((r) => [r.reference, r.stem]));
  const stemEn = (reference: string) => englishStem.get(reference) ?? null;
  const stemFr = (reference: string) => frenchStems[reference] ?? null;

  for (const requirement of requirements) {
    const row: FieldValue[] = [
      requirement.reference,
      requirement.id,
      requirement.theme,
      requirement.themeTitle,
      requirement.appliesTo,
      requirement.subHeading,
      requirement.block,
      requirement.bullet,
      requirement.parent,
      requirement.preamble,
      requirement.stem,
      // This row's *own* lead-in in French, once a human has read it, and only
      // on the five rows that can consume it. `precomputed` in `config.ts` is
      // its sole reader and is all-or-nothing per row, so it declines any row
      // that also has a preamble - carrying the column there would be a value
      // nothing reads.
      //
      // Which would not be harmless: every column is inside `input_hash`, so a
      // lead-in written onto the ten rows that also have a preamble resets them
      // the moment `stems.fr.json` is filled in, and phase 2 re-asks a model for
      // a stem a human just validated. `derived` composes the published text
      // from the *registry* stem, so the new wording would ship while the
      // descendants continued the committed one, and nothing would report it.
      // Restricting the column to the five rows that read it is what makes the
      // ten stand, which is what `config.ts` promises.
      requirement.preamble === null ? stemFr(requirement.reference) : null,
      ancestorBlock(requirement.reference, stemEn),
      ancestorBlock(requirement.reference, stemFr),
      // The received `Text` column, carried so the export can put the English
      // reading beside the French one. It is written from the atoms rather than
      // copied, which is the same equality `decompose` already refused to
      // return without - so the column cannot drift from what is translated.
      composeNestedText(
        requirement.reference,
        composeOwnText(requirement.preamble, requirement.stem),
        stemEn,
      ),
    ];
    sheet.addRow(row);
  }
  return workbook;
}
