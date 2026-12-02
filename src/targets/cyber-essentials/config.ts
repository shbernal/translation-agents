import type { FieldValue, ValidationContext } from 'translation-harness';
import type { TargetConfig } from '../../core/types.ts';
import { composeNestedText, composeOwnText } from './corpus.ts';

/** The two fields a validator may read; everything else on a row is context. */
const TRANSLATABLE = ['preamble', 'stem'] as const;

/**
 * The translatable halves of a row, source and French, paired by key.
 *
 * Every validator below is scoped this way, and deliberately not written with
 * the library's `missingReferences`. That helper collects over `ctx.source`,
 * which is documented as *all* source fields - correct for a corpus whose
 * columns are all content, and wrong for this one, where four passthrough
 * columns exist precisely to carry references and ancestor text the prose is
 * told not to repeat. Pointed at this target it reports every ancestor's
 * reference as dropped from every descendant.
 */
function translatedPairs(ctx: ValidationContext): [string, string, string][] {
  const pairs: [string, string, string][] = [];
  for (const key of TRANSLATABLE) {
    const source = ctx.source[key];
    const french = ctx.translated[key];
    if (typeof source === 'string' && typeof french === 'string') pairs.push([key, source, french]);
  }
  return pairs;
}

/**
 * Numbers must survive translation.
 *
 * This is a certification scheme, so its figures are the requirement: 14 days,
 * a CVSS base score of 7, minimum lengths of 8 and 12 characters, 10 guesses in
 * 5 minutes. A dropped or altered digit changes what an assessor checks.
 */
function figuresPreserved(ctx: ValidationContext): string[] {
  const problems: string[] = [];
  for (const [key, source, french] of translatedPairs(ctx)) {
    const wanted = [...source.matchAll(/\d+/g)].map((m) => m[0]);
    const got = [...french.matchAll(/\d+/g)].map((m) => m[0]);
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
 * The three long narrative rows carry bulleted lists inside one cell, marked
 * only by `•` and a line break. Losing a marker collapses a list into
 * prose and the structure the reader navigates by is gone.
 */
function bulletMarkersPreserved(ctx: ValidationContext): string[] {
  const problems: string[] = [];
  const count = (text: string) => (text.match(/•/g) ?? []).length;
  for (const [key, source, french] of translatedPairs(ctx)) {
    const wanted = count(source);
    const got = count(french);
    if (wanted !== got)
      problems.push(`${key}: ${wanted} bullet markers in source, ${got} in French`);
  }
  return problems;
}

/**
 * A bullet must stay a continuation, not become a sentence.
 *
 * This is the failure the whole target is shaped to prevent. Fifty-seven rows
 * are fragments that continue a lead-in living on another row; a model that
 * translates one in isolation writes a well-formed French sentence, which is
 * exactly wrong. The source's own opening case is the signal, and it is a
 * reliable one here: every bullet in this corpus opens lower-case unless it
 * opens on a proper noun or a defined term.
 */
function continuesItsLeadIn(ctx: ValidationContext): string[] {
  if (!ctx.source.bullet) return [];
  const source = ctx.source.preamble;
  const french = ctx.translated.preamble;
  if (typeof source !== 'string' || typeof french !== 'string') return [];
  const opensLower = (text: string) => /^[\p{Ll}\p{N}‘'"(]/u.test(text.trim());
  if (opensLower(source) && !opensLower(french)) {
    return [
      'preamble: the source continues its lead-in mid-sentence but the French opens as a new ' +
        'sentence; it must continue the lead-in',
    ];
  }
  return [];
}

/**
 * The lead-in a row must continue, as its prompt states it.
 *
 * French when the committed `stems.fr.json` has reached this row's ancestors,
 * English until then. The fallback is what makes the first pass possible at
 * all: nothing can produce the French lead-ins before something has translated
 * them, so depth by depth the corpus releases itself.
 */
function promptContext(source: Readonly<Record<string, FieldValue>>): string | null {
  const french = source.ancestorsFr;
  const english = source.ancestorsEn;
  const chain = french ?? english;
  if (!chain) return null;

  const language = french ? 'French, already translated' : 'English, not yet translated';
  return [
    'CONTEXT - this row continues a sentence that belongs to another row.',
    '',
    `Lead-in of each ancestor (${language}), outermost first:`,
    chain,
    '',
    french
      ? 'The French above is settled and published. Translate `preamble` and `stem` so that they' +
        ' read as a grammatical continuation of the last line: match its verb form, its number' +
        ' and its register. Do NOT translate, restate or repeat the lead-ins themselves - they' +
        ' are shown only so your fragment continues them correctly.'
      : 'These lead-ins have not been translated yet. Translate `preamble` and `stem` so that' +
        ' they would continue the last line naturally once it is in French. Do NOT translate,' +
        ' restate or repeat the lead-ins themselves.',
  ].join('\n');
}

/**
 * A row whose entire own text is a lead-in somebody has already read.
 *
 * Five mid-level rows (`1.1.2`, `3.1.4`, `4.7.1`, `4.7.2`, `4.7.3`) have a null
 * `preamble`, so their `stem` is the whole of what they translate. Once that
 * stem is in the hand-checked `stems.fr.json` the row has nothing left for a
 * model to decide, and asking one anyway is the two-phase design's single
 * failure mode: those five are themselves continuations, so re-init gives them
 * an ancestor lead-in, which resets them, which retranslates them - and the new
 * wording can differ from the one their own descendants were translated
 * against. The corpus would then publish a lead-in that its bullets do not
 * continue, and nothing would report it.
 *
 * Returning the committed text makes that impossible rather than detectable.
 * The five settle at zero cost with the model label `precomputed`, and the
 * human's reading is the one that ships.
 *
 * Null on the first pass, when the file does not exist yet, and null for the
 * ten lead-in rows that also carry a preamble: `precomputed` is all-or-nothing
 * per row, and those ten have real text to translate.
 *
 * Those ten are kept out of divergence by the source workbook rather than by
 * this hook: `buildSourceWorkbook` writes `Lead-in (FR)` only onto the five
 * rows read here, so filling in `stems.fr.json` leaves the ten rows'
 * `input_hash` untouched and phase 2 never re-asks them. Were the column
 * written to all fifteen they would reset and be retranslated after a human had
 * read them, which is the same divergence in the other direction. The residue
 * is that a hand *edit* to one of those ten lead-ins cannot reach the registry
 * by re-running; `scripts/extract-cyber-essentials-stems.ts --check` names it,
 * and the review workbook is where it lands.
 */
function precomputedLeadIn(
  source: Readonly<Record<string, FieldValue>>,
): Record<string, FieldValue> | null {
  if (source.preamble) return null;
  const french = source.ownStemFr;
  if (typeof french !== 'string' || !french.trim()) return null;
  return { preamble: null, stem: french };
}

/**
 * A row's own text and its full nested text, in French, composed rather than
 * translated.
 *
 * The nested text quotes ancestors the engine answered as separate rows, so
 * nothing visible from one row can build it. Composing it here is what
 * guarantees a lead-in reads identically in the parent that states it and in
 * every descendant that quotes it; translating the column instead would pay for
 * each lead-in once per descendant and let the wordings drift apart.
 */
function derived(
  rows: readonly {
    readonly identifier: string;
    readonly source: Readonly<Record<string, FieldValue>>;
    readonly target: Readonly<Record<string, FieldValue>>;
  }[],
): Map<string, Record<string, FieldValue>> {
  const stemFr = new Map(rows.map((row) => [row.identifier, row.target.stem ?? null]));
  const out = new Map<string, Record<string, FieldValue>>();
  for (const row of rows) {
    const ownText = composeOwnText(row.target.preamble ?? null, row.target.stem ?? null);
    out.set(row.identifier, {
      ownTextFr: ownText === '' ? null : ownText,
      nestedTextFr: composeNestedText(
        row.identifier,
        ownText,
        (reference) => stemFr.get(reference) ?? null,
      ),
    });
  }
  return out;
}

export const cyberEssentials: TargetConfig = {
  id: 'cyber-essentials',
  title: 'Cyber Essentials - exigences - traduction française',
  sourceLang: 'English',
  targetLang: 'French',
  source: {
    // Generated by `scripts/build-cyber-essentials-workbook.ts` from the
    // received workbook under `original/`, which is never touched. See
    // `corpus.ts` for what the decomposition proves before it will write this.
    workbook: 'cyber-essentials.xlsx',
    sheet: 'Requirements',
    headerRow: 1,
    dimensions: { rows: 80, cols: 15 },
    identifierColumn: 1,
    fields: [
      { key: 'ceId', label: 'CE ID', sourceColumn: 2, translate: false, required: true },
      { key: 'theme', label: 'Theme', sourceColumn: 3, translate: false, required: true },
      {
        key: 'themeTitle',
        label: 'Theme title',
        sourceColumn: 4,
        translate: false,
        required: true,
      },
      {
        key: 'appliesTo',
        label: 'Applies to',
        sourceColumn: 5,
        translate: false,
        required: true,
      },
      {
        key: 'subHeading',
        label: 'Sub-heading',
        sourceColumn: 6,
        translate: false,
        required: false,
      },
      { key: 'block', label: 'Block', sourceColumn: 7, translate: false, required: true },
      { key: 'bullet', label: 'Bullet', sourceColumn: 8, translate: false, required: false },
      { key: 'parent', label: 'Parent', sourceColumn: 9, translate: false, required: false },
      // The two translatable halves of a row's own text. Both are optional
      // because the partition is genuinely uneven: sixty-four rows are all
      // preamble and no lead-in, and five mid-level rows are all lead-in and no
      // preamble. What no row may be is empty of both, which `decompose`
      // refuses and `test/cyber-essentials.test.ts` re-checks.
      {
        key: 'preamble',
        label: 'Requirement text',
        sourceColumn: 10,
        translate: true,
        required: false,
      },
      {
        key: 'stem',
        label: 'Lead-in introducing this row’s bullets',
        sourceColumn: 11,
        translate: true,
        required: false,
      },
      // This row's own lead-in in French, from the hand-checked `stems.fr.json`
      // and empty until it has been read. `precomputed` below is its only
      // consumer; it deliberately does not reach the prompt, because a row that
      // has one is never sent to a model.
      {
        key: 'ownStemFr',
        label: 'Lead-in (FR)',
        sourceColumn: 12,
        translate: false,
        required: false,
      },
      {
        key: 'ancestorsEn',
        label: 'Ancestor lead-ins (EN)',
        sourceColumn: 13,
        translate: false,
        required: false,
      },
      {
        key: 'ancestorsFr',
        label: 'Ancestor lead-ins (FR)',
        sourceColumn: 14,
        translate: false,
        required: false,
      },
      {
        key: 'nestedTextEn',
        label: 'Text',
        sourceColumn: 15,
        translate: false,
        required: true,
      },
    ],
  },
  promptPath: 'prompts/translate.md',
  precomputed: precomputedLeadIn,
  promptContext,
  derived,
  validators: [figuresPreserved, bulletMarkersPreserved, continuesItsLeadIn],
  export: {
    sheet: 'Exigences',
    title: 'Cyber Essentials - exigences - traduction française',
    columns: [
      { kind: 'identifier', header: 'Référence', width: 12 },
      { kind: 'source', field: 'ceId', header: 'CE ID', width: 16 },
      { kind: 'source', field: 'themeTitle', header: 'Theme', width: 24 },
      { kind: 'vocabulary', field: 'themeTitle', header: 'Thème - FR', width: 24 },
      { kind: 'source', field: 'appliesTo', header: 'Applies to', width: 34 },
      { kind: 'vocabulary', field: 'appliesTo', header: 'Périmètre - FR', width: 34 },
      { kind: 'source', field: 'subHeading', header: 'Sub-heading', width: 26 },
      { kind: 'vocabulary', field: 'subHeading', header: 'Sous-titre - FR', width: 26 },
      // The four atoms, marked `intermediate` because the published text is
      // composed from them rather than translated as itself: they are how the
      // two columns below were reached, not part of the document. The
      // publication workbook renders them like any other column; the
      // external-review render collapses the run of them into an outline group
      // whose toggle sits on `Text (nested)`, the first column after it. The
      // composed pair needs no intermediates of its own - it is a function of
      // exactly these four.
      {
        kind: 'source',
        field: 'preamble',
        header: 'Requirement text',
        width: 60,
        intermediate: true,
      },
      {
        kind: 'target',
        field: 'preamble',
        header: 'Texte de l’exigence - FR',
        width: 60,
        intermediate: true,
      },
      { kind: 'source', field: 'stem', header: 'Lead-in', width: 40, intermediate: true },
      {
        kind: 'target',
        field: 'stem',
        header: 'Phrase d’introduction - FR',
        width: 40,
        intermediate: true,
      },
      { kind: 'source', field: 'nestedTextEn', header: 'Text (nested)', width: 70 },
      { kind: 'derived', field: 'nestedTextFr', header: 'Texte complet - FR', width: 70 },
    ],
  },
  review: {
    promptPath: 'prompts/review.md',
    terminologyPath: 'terminology.md',
    reviewFields: ['preamble', 'stem'],
  },
};
