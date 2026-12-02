// Reads the Dutch Cyberbeveiligingswet workbook as it was received and
// decomposes it into the atoms this project translates.
//
// This module is shared by `nis2-nl-en` and `nis2-nl-fr` and belongs to neither.
// The decomposition is a fact about the Dutch source - which rows quote which
// lead-in, where a definitions list splits - and not a judgement about English
// or about French, so the separation rule in docs/multilingual-sources.md puts
// it in the shared column. `src/targets/nis2-nl/` is deliberately not a
// registered target id: `getTarget('nis2-nl')` throws, and correctly. Putting
// this file inside one of the two target directories and importing it from the
// other would create exactly the cross-target dependency that rule exists to
// prevent, with the arbitrary part being which of the two got to own it.
//
// The received workbook states the document twice, as Cyber Essentials' does:
// `Eigen tekst` holds a row's own contribution, `Tekst` holds the same thing
// with every ancestor's lead-in quoted in front of it. 497 rows spend 26,525
// words saying 17,412. `Tekst` is therefore not translated at all - it is
// derived, and `decompose` refuses to return unless the whole column
// reconstructs exactly from the atoms.
//
// Two things differ from Cyber Essentials and both are load-bearing.
//
//   The reference is not a dotted path. `4.1` is article 4 lid 1 and there is
//   no row `4`; splitting on dots to find a parent orphans 217 of 497 rows. The
//   hierarchy is what the nested text quotes, which is always a prefix chain,
//   so the parent is the longest *existing* prefix and `parentReference` needs
//   the set of references to answer at all.
//
//   No row carries both a preamble and a lead-in. All 51 lead-in rows have an
//   empty preamble, so a row's own text is entirely one or entirely the other.
//   That removes the ten-row asymmetry Cyber Essentials documents: every lead-in
//   row here is fully precomputable once its translation has been read.

import { join } from 'node:path';
import type { FieldValue } from 'translation-harness';
import { loadSheet, newPlainWorkbook, type Workbook } from '../../core/xlsx.ts';

/** Worksheet the received workbook carries its rows on. */
export const RECEIVED_SHEET = 'Vereisten';

/** The received workbook, relative to `data/source/nis2-nl/`. Shared by both
 * targets: it is one file and neither owns it. */
export const RECEIVED_WORKBOOK = join('original', 'nis2-nl-requirements.xlsx');

/** Directory under `data/source/` holding the received workbook. */
const RECEIVED_DIR = 'nis2-nl';

/** Sheet name of the generated, decomposed source workbook. */
export const CORPUS_SHEET = 'Vereisten';

/** 1-based columns of the received workbook. */
const RECEIVED = {
  id: 1,
  reference: 2,
  chapter: 3,
  chapterTitle: 4,
  section: 5,
  sectionTitle: 6,
  article: 7,
  articleTitle: 8,
  paragraph: 9,
  item: 10,
  nestedText: 11,
  ownText: 12,
} as const;

/**
 * One requirement, decomposed.
 *
 * `preamble` and `stem` partition the row's own text and are the only
 * translatable content. `stem` is the lead-in this row's children quote when
 * they state their own context; `preamble` is everything else. In this corpus
 * exactly one of the two is set on every row, which `decompose` checks rather
 * than assumes - the partition is written as two nullable fields anyway, so the
 * shape matches Cyber Essentials' and the export layout can be read across.
 */
export interface Nis2Requirement {
  /** Reference as the received workbook states it, e.g. `4.3.b`. The row id. */
  readonly reference: string;
  /** The generator's own id, e.g. `NIS2NL_004.3.b`. Passthrough. */
  readonly id: string;
  readonly chapter: string;
  readonly chapterTitle: string;
  readonly section: string | null;
  readonly sectionTitle: string | null;
  readonly article: string;
  readonly articleTitle: string;
  readonly paragraph: string | null;
  readonly item: string | null;
  /** Reference of the parent row, or null at the top of the quoting tree. */
  readonly parent: string | null;
  readonly preamble: string | null;
  readonly stem: string | null;
}

/**
 * Normalize a cell to the text this project stores.
 *
 * Identical to Cyber Essentials': runs of spaces and tabs collapse, newlines are
 * kept. Newlines carry the definitions list in article 1, which is the whole
 * reason `splitDefinitions` below can find it.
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

/**
 * The reference of `reference`'s parent, or null.
 *
 * The longest proper prefix that is itself a row, which is *not* the same as
 * dropping the last dotted segment: article 4 lid 1 is `4.1` and no row `4`
 * exists, so a naive split would hand back a parent that is not in the corpus.
 * 217 of 497 rows are in that position. Taking the longest existing prefix
 * agrees with what the nested text quotes on every row of the received file,
 * which is what `decompose` checks.
 */
export function parentReference(reference: string, known: ReadonlySet<string>): string | null {
  const parts = reference.split('.');
  for (let cut = parts.length - 1; cut >= 1; cut--) {
    const candidate = parts.slice(0, cut).join('.');
    if (known.has(candidate)) return candidate;
  }
  return null;
}

/** Every ancestor of a reference, outermost first. */
export function ancestorReferences(reference: string, known: ReadonlySet<string>): string[] {
  const chain: string[] = [];
  for (
    let parent = parentReference(reference, known);
    parent;
    parent = parentReference(parent, known)
  ) {
    chain.unshift(parent);
  }
  return chain;
}

/** How a row's own text is put back together from its two halves. Cyber
 * Essentials separates them with a blank line; here no row has both, so the
 * separator never actually renders and is kept only so the two corpora compose
 * the same way. `decompose` checks that it never has to. */
export const PREAMBLE_SEPARATOR = '\n\n';

export function composeOwnText(preamble: string | null, stem: string | null): string {
  return [preamble, stem].filter((part) => part).join(PREAMBLE_SEPARATOR);
}

/** What separates the quoted lead-ins from each other and from the own text. */
const NESTED_SEPARATOR = '\n';

/** One ancestor's quoted lead-in, as the received `Tekst` column renders it. */
function quoteStem(reference: string, stem: string): string {
  return `[${reference} - ${stem}]`;
}

/**
 * A row's nested text: every ancestor's lead-in, then the row's own text.
 *
 * This is the received `Tekst` column, and reproducing it byte for byte from
 * the atoms is what `decompose` checks. Once it holds in Dutch it holds in the
 * destination for free, because the same function runs over the translated
 * atoms - which is what makes a lead-in read identically in the row that states
 * it and in every row that quotes it.
 */
export function composeNestedText(
  reference: string,
  ownText: string,
  known: ReadonlySet<string>,
  stemFor: (reference: string) => string | null,
): string {
  const quoted = ancestorReferences(reference, known)
    .map((ancestor) => {
      const stem = stemFor(ancestor);
      return stem === null ? null : quoteStem(ancestor, stem);
    })
    .filter((part): part is string => part !== null);
  return [...quoted, ownText].join(NESTED_SEPARATOR);
}

// ---------------------------------------------------------------------------
// Article 1, the definitions list
// ---------------------------------------------------------------------------

/**
 * The marker every definition in article 1 opens with.
 *
 * U+2013 EN DASH, which is the Dutch legislative convention for a definition
 * list and is what the received file uses. Not a hyphen and not a bullet: the
 * character is checked, because the split below is a slice at exactly these
 * positions and a different dash would silently produce one enormous "first
 * definition" instead of failing.
 */
const DEFINITION_MARKER = '– ';

/**
 * The reference of the `index`-th definition of an article, zero-padded.
 *
 * `1.d01`, not `1.1`: the reference space is the statute's own and `1.1` would
 * mean article 1 lid 1, which is a different thing that a future edition could
 * introduce. The `d` prefix keeps the synthetic references disjoint from
 * anything the source can state, and the padding keeps them sorting in document
 * order as plain strings.
 */
export function definitionReference(article: string, index: number): string {
  return `${article}.d${String(index + 1).padStart(2, '0')}`;
}

/**
 * Split a definitions article into its lead-in and one entry per definition.
 *
 * Returns null for text that is not a definitions list, which is every row but
 * one - the caller treats null as "nothing to split here" rather than as an
 * error, because 496 of 497 rows are legitimately not this shape.
 *
 * **Why this is decomposition and not a patch.** Article 1 is 19,703 characters
 * and 2,749 words: 16% of the whole translatable corpus in one row, and one row
 * is one subprocess. Left whole it is a single call carrying a sixth of the
 * document, a review cell no human can read, and a failure mode where one
 * truncation costs the article that defines the terms every other article uses.
 * The list is machine-readable - 87 lines, each opening `– ` and closing `;` -
 * so the split is a slice the data gives, exactly like the preamble/stem split,
 * and `decompose` refuses to return unless the pieces rejoin to the received
 * cell byte for byte. The received workbook is not touched.
 */
export function splitDefinitions(ownText: string): { stem: string; definitions: string[] } | null {
  const lines = ownText.split('\n');
  const first = lines[0];
  if (first === undefined || lines.length < 2) return null;
  const rest = lines.slice(1);
  if (!rest.length || !rest.every((line) => line.startsWith(DEFINITION_MARKER))) return null;
  // The marker is stripped, not carried into the translatable text. It is
  // structure - `joinDefinitions` puts it back on every line - and leaving it in
  // would hand a model a dash to reproduce 87 times. That is not a hypothetical
  // cost here: the marker is U+2013 EN DASH, the neighbouring U+2014 EM DASH is
  // banned repo-wide and `charcheck` fails the build on it, and "normalize the
  // dash" is exactly the sort of tidying a model does unasked. Stripping it
  // means the corpus cannot acquire the banned character by that route at all.
  return { stem: first, definitions: rest.map((line) => line.slice(DEFINITION_MARKER.length)) };
}

/** Rejoin what `splitDefinitions` returned, restoring the marker. The inverse,
 * stated once so the check in `decompose` compares against something rather
 * than restating the split in reverse and agreeing with itself. */
export function joinDefinitions(stem: string, definitions: readonly string[]): string {
  return [stem, ...definitions.map((text) => `${DEFINITION_MARKER}${text}`)].join('\n');
}

// ---------------------------------------------------------------------------
// Decomposition
// ---------------------------------------------------------------------------

/** What `decompose` proved about the workbook it read. */
export interface DecomposeReport {
  readonly receivedRows: number;
  readonly rows: number;
  readonly stems: number;
  readonly definitions: number;
  readonly translatableWords: number;
  readonly nestedWords: number;
  readonly longestRowChars: number;
}

export interface Decomposed {
  readonly requirements: readonly Nis2Requirement[];
  readonly report: DecomposeReport;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed === '' ? 0 : trimmed.split(/\s+/).length;
}

/**
 * Read the received workbook and decompose it, or throw saying what is wrong.
 *
 * The refusals are the point, and each one guards a property the two targets are
 * built on. None of them pattern-matches prose: the children state their
 * parent's lead-in verbatim and the definitions list marks its own entries, so
 * every split point is given by the data. If the generator reships this workbook
 * shaped differently this throws and a test fails, rather than the translations
 * going quietly wrong.
 */
export function decompose(dataRoot: string): Decomposed {
  const path = join(dataRoot, 'source', RECEIVED_DIR, RECEIVED_WORKBOOK);
  const sheet = loadSheet(path, RECEIVED_SHEET);

  interface Raw {
    readonly reference: string;
    readonly ownText: string;
    readonly nestedText: string;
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
      cells,
    });
  }
  if (raw.length === 0) throw new Error(`[nis2-nl] no rows found in ${path}`);

  const byReference = new Map(raw.map((r) => [r.reference, r]));
  if (byReference.size !== raw.length) {
    throw new Error('[nis2-nl] duplicate reference in the received workbook');
  }
  const received = new Set(byReference.keys());

  // Every row's own text must be the exact tail of its nested text; the head is
  // its ancestors' quoted lead-ins and nothing else.
  for (const row of raw) {
    if (!row.nestedText.endsWith(row.ownText)) {
      throw new Error(
        `[nis2-nl] ${row.reference}: 'Eigen tekst' is not the tail of 'Tekst'; ` +
          'the workbook no longer states its nesting the way this target reads it',
      );
    }
  }

  // Harvest each lead-in from the rows that quote it, and refuse if two
  // siblings disagree about what their parent said.
  const stems = new Map<string, string>();
  const quotedChain = new Map<string, string[]>();
  for (const row of raw) {
    const head = row.nestedText.slice(0, row.nestedText.length - row.ownText.length).trim();
    const opens = [...head.matchAll(/\[([^\]\s]+) - /g)];
    quotedChain.set(
      row.reference,
      opens.map((open) => open[1] as string),
    );
    if (head === '') continue;
    for (const [index, open] of opens.entries()) {
      const reference = open[1] as string;
      const bodyStart = (open.index as number) + (open[0] as string).length;
      const bodyEnd = index + 1 < opens.length ? (opens[index + 1]?.index as number) : head.length;
      const body = head.slice(bodyStart, bodyEnd).trim().replace(/]$/, '').trim();
      const seen = stems.get(reference);
      if (seen !== undefined && seen !== body) {
        throw new Error(
          `[nis2-nl] siblings disagree on the lead-in of ${reference}:\n` +
            `  ${JSON.stringify(seen)}\n  ${JSON.stringify(body)}`,
        );
      }
      stems.set(reference, body);
    }
  }

  // The quoted chain is the hierarchy, so the reference-derived one must agree
  // with it on every row. This is the check that would have caught a dotted
  // `parentReference`: it disagrees with the quoting on 217 rows.
  for (const row of raw) {
    const quoted = quotedChain.get(row.reference) ?? [];
    const derivedChain = ancestorReferences(row.reference, received);
    if (quoted.join('>') !== derivedChain.join('>')) {
      throw new Error(
        `[nis2-nl] ${row.reference}: the ancestors quoted in 'Tekst' are ` +
          `[${quoted.join(', ')}] but the reference implies [${derivedChain.join(', ')}]`,
      );
    }
  }

  for (const [reference, stem] of stems) {
    const row = byReference.get(reference);
    if (!row) throw new Error(`[nis2-nl] lead-in quoted for missing row ${reference}`);
    if (!row.ownText.endsWith(stem)) {
      throw new Error(
        `[nis2-nl] ${reference}: the lead-in its children quote is not the tail of ` +
          'its own text, so there is no split point',
      );
    }
    const head = row.ownText.slice(0, row.ownText.length - stem.length);
    if (head !== '') {
      throw new Error(
        `[nis2-nl] ${reference}: the lead-in is preceded by ${JSON.stringify(head.slice(0, 60))}. ` +
          'Every lead-in row in this corpus is entirely its lead-in, and the two targets ' +
          'precompute all of them on that basis; a row with both halves needs the Cyber ' +
          'Essentials treatment instead',
      );
    }
  }

  // A row with children must have a lead-in; otherwise a child's context is a
  // silent blank rather than a reported gap.
  for (const row of raw) {
    const parent = parentReference(row.reference, received);
    if (parent !== null && !stems.has(parent)) {
      throw new Error(`[nis2-nl] ${parent} has children but no quoted lead-in`);
    }
  }

  // Article 1's definitions list, split into one row per definition. A row that
  // is a lead-in for real children is never split: it already has a stem, and
  // the two decompositions would fight over the same text.
  const definitionsOf = new Map<string, string[]>();
  for (const row of raw) {
    if (stems.has(row.reference)) continue;
    const split = splitDefinitions(row.ownText);
    if (!split) continue;
    if (joinDefinitions(split.stem, split.definitions) !== row.ownText) {
      throw new Error(`[nis2-nl] ${row.reference}: the definitions list does not rejoin`);
    }
    stems.set(row.reference, split.stem);
    definitionsOf.set(row.reference, split.definitions);
  }

  const requirements: Nis2Requirement[] = [];
  const stemFor = (reference: string) => stems.get(reference) ?? null;

  for (const row of raw) {
    const stem = stems.get(row.reference) ?? null;
    const isDefinitionParent = definitionsOf.has(row.reference);
    const preamble = stem === null ? row.ownText : null;
    requirements.push({
      reference: row.reference,
      id: row.cells.id,
      chapter: row.cells.chapter,
      chapterTitle: row.cells.chapterTitle,
      section: blankToNull(row.cells.section),
      sectionTitle: blankToNull(row.cells.sectionTitle),
      article: row.cells.article,
      articleTitle: row.cells.articleTitle,
      paragraph: blankToNull(row.cells.paragraph),
      item: blankToNull(row.cells.item),
      parent: parentReference(row.reference, received),
      preamble: blankToNull(preamble ?? ''),
      stem,
    });
    if (!isDefinitionParent) continue;
    for (const [index, definition] of (definitionsOf.get(row.reference) ?? []).entries()) {
      requirements.push({
        reference: definitionReference(row.reference, index),
        id: `${row.cells.id}.d${String(index + 1).padStart(2, '0')}`,
        chapter: row.cells.chapter,
        chapterTitle: row.cells.chapterTitle,
        section: blankToNull(row.cells.section),
        sectionTitle: blankToNull(row.cells.sectionTitle),
        article: row.cells.article,
        articleTitle: row.cells.articleTitle,
        paragraph: blankToNull(row.cells.paragraph),
        item: blankToNull(row.cells.item),
        parent: row.reference,
        preamble: definition,
        stem: null,
      });
    }
  }

  // No row may be empty of both halves.
  for (const requirement of requirements) {
    if (requirement.preamble === null && requirement.stem === null) {
      throw new Error(`[nis2-nl] ${requirement.reference}: neither a preamble nor a lead-in`);
    }
  }

  // The whole point, checked rather than trusted: the received `Tekst` column is
  // exactly what the atoms compose back to. Synthetic definition rows are
  // excluded because the received file has no row to compare them against - the
  // check that covers them is the rejoin above.
  const known = new Set(requirements.map((r) => r.reference));
  const decomposed = new Map(requirements.map((r) => [r.reference, r]));
  for (const row of raw) {
    const requirement = decomposed.get(row.reference) as Nis2Requirement;
    const definitions = definitionsOf.get(row.reference);
    const ownText = definitions
      ? joinDefinitions(requirement.stem as string, definitions)
      : composeOwnText(requirement.preamble, requirement.stem);
    if (ownText !== row.ownText) {
      throw new Error(`[nis2-nl] ${row.reference}: own text does not recompose`);
    }
    const nested = composeNestedText(row.reference, ownText, known, stemFor);
    if (nested !== row.nestedText) {
      throw new Error(
        `[nis2-nl] ${row.reference}: nested text does not recompose\n` +
          `  built:    ${JSON.stringify(nested.slice(0, 200))}\n` +
          `  received: ${JSON.stringify(row.nestedText.slice(0, 200))}`,
      );
    }
  }

  return {
    requirements,
    report: {
      receivedRows: raw.length,
      rows: requirements.length,
      stems: stems.size,
      definitions: [...definitionsOf.values()].reduce((total, list) => total + list.length, 0),
      translatableWords: requirements.reduce(
        (total, r) => total + countWords(r.preamble ?? '') + countWords(r.stem ?? ''),
        0,
      ),
      nestedWords: raw.reduce((total, r) => total + countWords(r.nestedText), 0),
      longestRowChars: requirements.reduce(
        (longest, r) => Math.max(longest, (r.preamble ?? r.stem ?? '').length),
        0,
      ),
    },
  };
}

// ---------------------------------------------------------------------------
// The generated source workbook
// ---------------------------------------------------------------------------

/** Column headers of the generated source workbook, in order.
 *
 * `Lead-in (T)` and `Ancestor lead-ins (T)` name the destination generically:
 * one builder produces both targets' workbooks, and a header naming French
 * would be a lie in half of them. The header text is inside no hash and reaches
 * no reader - the export layout states its own headers - so the generic name
 * costs nothing. */
export const CORPUS_HEADERS = [
  'Verwijzing',
  'NIS2 ID',
  'Hoofdstuk',
  'Hoofdstuk (titel)',
  'Paragraaf',
  'Paragraaf (titel)',
  'Artikel',
  'Artikel (titel)',
  'Lid',
  'Onderdeel',
  'Bovenliggend',
  'Eigen tekst',
  'Aanhef',
  'Lead-in (T)',
  'Ancestor lead-ins (NL)',
  'Ancestor lead-ins (T)',
  'Tekst',
] as const;

/**
 * The ancestor lead-in block a row carries into its prompt, one `ref: text` per
 * line, outermost first. Empty for a row at the top of the quoting tree.
 *
 * It rides in the workbook as a passthrough column rather than being looked up
 * at prompt time, and that is deliberate: a passthrough field is inside
 * `hashInput`, so filling in a translated lead-in resets exactly the rows that
 * depend on it and leaves every other row's translation standing. The
 * parent/child dependency becomes something resume enforces instead of an
 * ordering rule somebody has to remember.
 */
export function ancestorBlock(
  reference: string,
  known: ReadonlySet<string>,
  stemFor: (reference: string) => string | null,
): string | null {
  const lines = ancestorReferences(reference, known)
    .map((ancestor) => {
      const stem = stemFor(ancestor);
      return stem === null || stem === '' ? null : `${ancestor}: ${stem}`;
    })
    .filter((line): line is string => line !== null);
  return lines.length ? lines.join('\n') : null;
}

/**
 * The decomposed source workbook for one destination.
 *
 * `translatedStems` is that target's committed, hand-checked stems file, and is
 * empty on the first pass. A row whose ancestors are not in it yet carries no
 * translated block and its prompt falls back to the Dutch one; filling the file
 * in and regenerating is what releases the next depth of the corpus.
 *
 * Unlike Cyber Essentials, `Lead-in (T)` is written to **every** lead-in row.
 * That target has to restrict the column to the five rows that read it, because
 * ten of its lead-in rows also carry a preamble that only a model can settle,
 * and writing a value nothing reads onto them would reset them anyway once the
 * stems file was filled in. Here no lead-in row has a preamble at all, so
 * `precomputed` accepts every one of the 52 (the 51 the received file quotes,
 * plus article 1's definitions lead-in) and the column is read wherever it is
 * written.
 *
 * Deliberately `newPlainWorkbook()`: a source workbook is an input, and dressing
 * an input in the publication theme would let an export test pass because both
 * ends were painted from the same palette.
 */
export function buildSourceWorkbook(
  requirements: readonly Nis2Requirement[],
  translatedStems: Readonly<Record<string, string>> = {},
): Workbook {
  const workbook = newPlainWorkbook();
  const sheet = workbook.addWorksheet(CORPUS_SHEET);
  sheet.addRow([...CORPUS_HEADERS]);

  const known = new Set(requirements.map((r) => r.reference));
  const dutchStem = new Map(requirements.map((r) => [r.reference, r.stem]));
  const stemNl = (reference: string) => dutchStem.get(reference) ?? null;
  const stemT = (reference: string) => translatedStems[reference] ?? null;

  for (const requirement of requirements) {
    const row: FieldValue[] = [
      requirement.reference,
      requirement.id,
      requirement.chapter,
      requirement.chapterTitle,
      requirement.section,
      requirement.sectionTitle,
      requirement.article,
      requirement.articleTitle,
      requirement.paragraph,
      requirement.item,
      requirement.parent,
      requirement.preamble,
      requirement.stem,
      stemT(requirement.reference),
      ancestorBlock(requirement.reference, known, stemNl),
      ancestorBlock(requirement.reference, known, stemT),
      // The received `Tekst` column, carried so the export can put the Dutch
      // reading beside the translation. Written from the atoms rather than
      // copied, which is the same equality `decompose` already refused to
      // return without, so the column cannot drift from what is translated.
      composeNestedText(
        requirement.reference,
        composeOwnText(requirement.preamble, requirement.stem),
        known,
        stemNl,
      ),
    ];
    sheet.addRow(row);
  }
  return workbook;
}
