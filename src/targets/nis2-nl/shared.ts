// What `nis2-nl-en` and `nis2-nl-fr` share: the reading of the Dutch source.
//
// The line this file draws is the one docs/multilingual-sources.md draws, run
// the other way round. There the question was one destination reached from two
// source languages, and the answer was that the French canon is shared and every
// judgement about German is duplicated. Here it is one source read into two
// destinations, so the axis flips: **the reading of the Dutch is shared and
// every judgement about a destination is duplicated.**
//
// Shared, because it is a fact about the source workbook or about structure:
//   - the field mapping (which column is what)
//   - `precomputedLeadIn`, which returns a committed string and decides nothing
//   - `derived`, which composes with the same function in both languages
//   - the four validators, which count digits, colons, table cells and opening
//     case
//
// Duplicated in each target's own `config.ts`, because it is prose a model reads
// or a header a reader reads:
//   - both prompts, written fresh in the destination language
//   - `promptContext`, which is instructions and not data
//   - the export layout's headers
//   - the terminology pack and its rendered Markdown
//
// The validators are the interesting case for that split. They read the
// destination text, so they look like a judgement about it, but what they check
// is structure that holds in any language: a figure the source states must still
// be there, a definition must still be `term: definition`, a table must still
// have its rows and columns, and a fragment that continues a lead-in must not
// open as a new sentence. None of them encodes what good English or good French
// looks like, which is why one copy serves both.

import type { FieldValue, ValidationContext } from 'translation-harness';
import type { FieldSpec } from '../../core/types.ts';
import { composeNestedText, composeOwnText } from './corpus.ts';

/** The two fields a validator may read; everything else on a row is context. */
const TRANSLATABLE = ['preamble', 'stem'] as const;

/**
 * The translatable halves of a row, source and destination, paired by key.
 *
 * Every validator below is scoped this way, and deliberately not written with
 * the library's `missingReferences`, for the reason `cyber-essentials/config.ts`
 * gives at greater length: that helper collects over *all* source fields, and
 * six of this target's columns exist precisely to carry references and ancestor
 * text the prose is told not to repeat. Pointed here it would report every
 * ancestor's reference as dropped from every descendant.
 */
function translatedPairs(ctx: ValidationContext): [string, string, string][] {
  const pairs: [string, string, string][] = [];
  for (const key of TRANSLATABLE) {
    const source = ctx.source[key];
    const translated = ctx.translated[key];
    if (typeof source === 'string' && typeof translated === 'string')
      pairs.push([key, source, translated]);
  }
  return pairs;
}

/**
 * Numbers must survive translation.
 *
 * This is a statute, so its figures are the law: article and lid cross-
 * references (`artikel 3:4, tweede lid`), directive numbers (`2022/2555`),
 * deadlines, thresholds and the annex numbers that decide which entities are in
 * scope. 170 of 497 received rows carry a digit and 143 cite an `artikel`. A
 * dropped or altered digit points a reader at the wrong provision.
 */
function figuresPreserved(ctx: ValidationContext): string[] {
  const problems: string[] = [];
  for (const [key, source, translated] of translatedPairs(ctx)) {
    const wanted = [...source.matchAll(/\d+/g)].map((m) => m[0]);
    const got = [...translated.matchAll(/\d+/g)].map((m) => m[0]);
    const remaining = [...got];
    const missing = wanted.filter((figure) => {
      const at = remaining.indexOf(figure);
      if (at === -1) return true;
      remaining.splice(at, 1);
      return false;
    });
    if (missing.length) problems.push(`${key}: figures dropped or changed: ${missing.join(', ')}`);
  }
  return problems;
}

/**
 * A definition keeps its defined term and the colon that introduces it.
 *
 * The 87 rows split out of article 1 are each `term: definition`, and the term
 * is what the other 496 rows are read against. A translation that drops the
 * colon has turned a definition into a sentence, and the entry stops being
 * findable as the definition of anything.
 *
 * Scoped by the source having exactly this shape rather than by the reference
 * looking synthetic: a future edition could add a definitions article somewhere
 * else, and a check keyed on `1.d..` would quietly stop covering it.
 */
function definitionKeepsItsTerm(ctx: ValidationContext): string[] {
  const source = ctx.source.preamble;
  const translated = ctx.translated.preamble;
  if (typeof source !== 'string' || typeof translated !== 'string') return [];
  if (ctx.source.item !== null && ctx.source.item !== undefined) return [];
  if (!/^[^:\n]{1,120}: /.test(source)) return [];
  if (!/^[^:\n]{1,200}: /.test(translated)) {
    return [
      'preamble: the source defines a term as `term: definition` but the translation has no ' +
        'introducing colon; the defined term must stay in front of it',
    ];
  }
  return [];
}

/**
 * A fragment must stay a continuation, not become a sentence.
 *
 * This is the failure the whole target is shaped to prevent. 231 of 497 received
 * rows are fragments continuing a lead-in that lives on another row; a model
 * that translates one in isolation writes a well-formed sentence, which is
 * exactly wrong. The source's own opening case is the signal, and it is a
 * reliable one here: 223 of those 231 open lower-case, the exceptions being
 * rows that open on a proper noun or a defined term.
 */
function continuesItsLeadIn(ctx: ValidationContext): string[] {
  if (!ctx.source.ancestorsNl) return [];
  const source = ctx.source.preamble;
  const translated = ctx.translated.preamble;
  if (typeof source !== 'string' || typeof translated !== 'string') return [];
  const opensLower = (text: string) => /^[\p{Ll}\p{N}‘'"(]/u.test(text.trim());
  if (opensLower(source) && !opensLower(translated)) {
    return [
      'preamble: the source continues its lead-in mid-sentence but the translation opens as a ' +
        'new sentence; it must continue the lead-in',
    ];
  }
  return [];
}

/**
 * A row that carries a table keeps its shape.
 *
 * Exactly one row does: `15.1` states which minister is the competent authority
 * for which sector as a pipe-delimited table of 40-odd lines inside a single
 * cell, and it is the row that decides who regulates whom. There is no markup -
 * the line break and the `|` are the whole of the structure - so a model that
 * reflows it into prose destroys the mapping while returning a perfectly
 * well-formed paragraph that no other guardrail would question.
 *
 * Counting rather than parsing, because the check has to survive a translation
 * legitimately rewording every cell of the table. One row uses this today; it is
 * written against the shape rather than against `15.1` so that a future edition
 * moving the table elsewhere stays covered.
 */
function tableShapePreserved(ctx: ValidationContext): string[] {
  const problems: string[] = [];
  const count = (text: string, ch: string) => text.split(ch).length - 1;
  for (const [key, source, translated] of translatedPairs(ctx)) {
    if (!source.includes('\n')) continue;
    const wantedLines = count(source, '\n');
    const gotLines = count(translated, '\n');
    if (wantedLines !== gotLines) {
      problems.push(
        `${key}: ${wantedLines + 1} lines in the source, ${gotLines + 1} in the translation`,
      );
    }
    const wantedPipes = count(source, '|');
    const gotPipes = count(translated, '|');
    if (wantedPipes !== gotPipes) {
      problems.push(
        `${key}: ${wantedPipes} column separators in the source, ${gotPipes} in the translation`,
      );
    }
  }
  return problems;
}

/** The four guardrails, shared by both destinations. */
export const NIS2_VALIDATORS = [
  figuresPreserved,
  definitionKeepsItsTerm,
  continuesItsLeadIn,
  tableShapePreserved,
];

/**
 * A row whose entire own text is a lead-in somebody has already read.
 *
 * All 52 lead-in rows in this corpus have a null `preamble`, so their `stem` is
 * the whole of what they translate. Once that stem is in the target's committed
 * stems file the row has nothing left for a model to decide, and asking one
 * anyway is the two-phase design's single failure mode: many of those 52 are
 * themselves continuations, so re-init gives them an ancestor lead-in, which
 * resets them, which retranslates them - and the new wording can differ from the
 * one their own descendants were translated against. The corpus would then
 * publish a lead-in that its own items do not continue, and nothing would report
 * it, because both rows are individually well-formed.
 *
 * Returning the committed text makes that impossible rather than detectable. The
 * 52 settle at zero cost with the model label `precomputed`, and the human's
 * reading is the one that ships.
 *
 * Cyber Essentials has to restrict the equivalent column to five of its fifteen
 * lead-in rows, because ten of them also carry a preamble only a model can
 * settle and `precomputed` is all-or-nothing per row. That asymmetry does not
 * exist here: `decompose` refuses to return if any lead-in row has a preamble,
 * so this hook accepts every row the column is written to.
 *
 * Null on the first pass, when the file does not exist yet.
 */
export function precomputedLeadIn(
  source: Readonly<Record<string, FieldValue>>,
): Record<string, FieldValue> | null {
  if (source.preamble) return null;
  const translated = source.ownStemT;
  if (typeof translated !== 'string' || !translated.trim()) return null;
  return { preamble: null, stem: translated };
}

/**
 * A row's own text and its full nested text, in the destination language,
 * composed rather than translated.
 *
 * The nested text quotes ancestors the engine answered as separate rows, so
 * nothing visible from one row can build it. Composing it here is what
 * guarantees a lead-in reads identically in the provision that states it and in
 * every provision that quotes it; translating the column instead would pay for
 * each lead-in once per descendant and let the wordings drift apart.
 */
export function derivedText(
  rows: readonly {
    readonly identifier: string;
    readonly source: Readonly<Record<string, FieldValue>>;
    readonly target: Readonly<Record<string, FieldValue>>;
  }[],
): Map<string, Record<string, FieldValue>> {
  const known = new Set(rows.map((row) => row.identifier));
  const stemT = new Map(rows.map((row) => [row.identifier, row.target.stem ?? null]));
  const out = new Map<string, Record<string, FieldValue>>();
  for (const row of rows) {
    const ownText = composeOwnText(
      (row.target.preamble as string | null) ?? null,
      (row.target.stem as string | null) ?? null,
    );
    out.set(row.identifier, {
      ownTextT: ownText === '' ? null : ownText,
      nestedTextT: composeNestedText(
        row.identifier,
        ownText,
        known,
        (reference) => (stemT.get(reference) as string | null) ?? null,
      ),
    });
  }
  return out;
}

/**
 * The source-workbook field mapping, identical for both destinations because it
 * describes one generated file that `build-nis2-nl-workbook.ts` writes twice.
 *
 * `label` is what the model sees naming a field in its payload, so the two
 * translatable ones are stated in Dutch: they name a part of the Dutch source,
 * the prompt is in the destination language, and a label is the one place where
 * saying it in the source's own words costs nothing and removes an ambiguity.
 * Every other field is passthrough and its label never reaches a model.
 */
const NIS2_FIELDS: readonly FieldSpec[] = [
  { key: 'nis2Id', label: 'NIS2 ID', sourceColumn: 2, translate: false, required: true },
  { key: 'chapter', label: 'Hoofdstuk', sourceColumn: 3, translate: false, required: true },
  {
    key: 'chapterTitle',
    label: 'Hoofdstuk (titel)',
    sourceColumn: 4,
    translate: false,
    required: true,
  },
  { key: 'section', label: 'Paragraaf', sourceColumn: 5, translate: false, required: false },
  {
    key: 'sectionTitle',
    label: 'Paragraaf (titel)',
    sourceColumn: 6,
    translate: false,
    required: false,
  },
  { key: 'article', label: 'Artikel', sourceColumn: 7, translate: false, required: true },
  {
    key: 'articleTitle',
    label: 'Artikel (titel)',
    sourceColumn: 8,
    translate: false,
    required: true,
  },
  { key: 'paragraph', label: 'Lid', sourceColumn: 9, translate: false, required: false },
  { key: 'item', label: 'Onderdeel', sourceColumn: 10, translate: false, required: false },
  { key: 'parent', label: 'Bovenliggend', sourceColumn: 11, translate: false, required: false },
  // The two translatable halves of a row's own text. Both are optional because
  // the partition is uneven: 532 rows are all preamble and no lead-in, 52 are
  // all lead-in and no preamble. What no row may be is empty of both, which
  // `decompose` refuses and `test/nis2-nl.test.ts` re-checks.
  { key: 'preamble', label: 'Eigen tekst', sourceColumn: 12, translate: true, required: false },
  { key: 'stem', label: 'Aanhef', sourceColumn: 13, translate: true, required: false },
  // This row's own lead-in in the destination language, from the hand-checked
  // stems file and empty until it has been read. `precomputedLeadIn` is its only
  // consumer; it deliberately does not reach the prompt, because a row that has
  // one is never sent to a model.
  { key: 'ownStemT', label: 'Lead-in (T)', sourceColumn: 14, translate: false, required: false },
  {
    key: 'ancestorsNl',
    label: 'Ancestor lead-ins (NL)',
    sourceColumn: 15,
    translate: false,
    required: false,
  },
  {
    key: 'ancestorsT',
    label: 'Ancestor lead-ins (T)',
    sourceColumn: 16,
    translate: false,
    required: false,
  },
  { key: 'nestedTextNl', label: 'Tekst', sourceColumn: 17, translate: false, required: true },
];

/** The generated source workbook, as both targets read it. The row count is the
 * decomposed one (584), not the received one (497). */
export const NIS2_SOURCE = {
  sheet: 'Vereisten',
  headerRow: 1,
  dimensions: { rows: 585, cols: 17 },
  identifierColumn: 1,
  fields: NIS2_FIELDS,
} as const;
