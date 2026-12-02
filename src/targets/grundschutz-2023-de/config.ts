import { missingReferences, modalForceShiftsFor } from 'translation-harness';
import type { TargetConfig } from '../../core/types.ts';
import { GERMAN_MODAL_LEVELS } from './modals.ts';

// Grundschutz requirement identifiers, e.g. SYS.2.3.A4, INF.14.A23. Identical to
// the English target's: the identifier scheme is the edition's, not a language's.
// 45 such tokens occur in 40 of the 2125 German rows, the same count as the
// English sheet, so this validator costs nothing here and will rarely fire.
const REQUIREMENT_REFERENCE = /\b[A-Z]{2,4}(?:\.\d+)+\.A\d+\b/g;

// The same 290 tombstones as the English target, in BSI's own wording: the 2023
// compendium retires a requirement by blanking it to a fixed marker rather than
// dropping the row, so the whole set carries one distinct title and one distinct
// description (both re-measured against this workbook). Both fields must match
// exactly - a retired requirement that ever carries real prose falls through to
// the model.
const ENTFALLEN_TITLE = 'ENTFALLEN';
const ENTFALLEN_DESCRIPTION = 'Diese Anforderung ist entfallen.';

// Derived from the German, not imported from the English target, because taking
// the other target's French by policy would be the smallest possible version of
// exactly the cross-contamination this whole flow exists to avoid. `entfallen`
// says the requirement has lapsed and no longer applies; French `supprimée` is
// the ordinary word for a provision withdrawn from a normative text, and the
// alternative reading (`gestrichen`, struck out by an editor) is not what the
// marker means here either. `exigence` is feminine, hence the agreement. The
// result is identical to the English target's string - reached, not copied,
// which is the outcome the plan expected for a sentence this simple.
const ENTFALLEN_FR = {
  title: 'SUPPRIMÉE',
  description: 'Cette exigence a été supprimée.',
};

function precomputedRequirement(
  source: Readonly<Record<string, string | null>>,
): Record<string, string | null> | null {
  if (source.title?.trim() !== ENTFALLEN_TITLE) return null;
  if (source.description?.trim() !== ENTFALLEN_DESCRIPTION) return null;
  return { ...ENTFALLEN_FR };
}

export const grundschutz2023De: TargetConfig = {
  id: 'grundschutz-2023-de',
  title: 'BSI IT-Grundschutz 2023 - traduction française (source allemande)',
  sourceLang: 'German',
  targetLang: 'French',
  source: {
    workbook: 'grundschutz-anforderungen-2023.xlsx',
    sheet: 'Anforderungen',
    headerRow: 1,
    dimensions: { rows: 2126, cols: 5 },
    identifierColumn: 1,
    fields: [
      // `Modul` has no counterpart in the English sheets. It is a code
      // (`APP.1.1`), so it passes through untranslated.
      { key: 'module', label: 'Modul', sourceColumn: 2, translate: false, required: false },
      { key: 'title', label: 'Titel', sourceColumn: 3, translate: true, required: true },
      // `Typ` is `Basis` / `Standard` / `Hoch` - German words, not the English
      // sheet's `B`/`S`/`H` codes. Three distinct values over 2125 rows, so it
      // is translated once through a controlled vocabulary rather than per row.
      { key: 'type', label: 'Typ', sourceColumn: 4, translate: false, required: false },
      {
        key: 'description',
        label: 'Beschreibung',
        sourceColumn: 5,
        translate: true,
        required: false,
      },
    ],
  },
  promptPath: 'prompts/translate.md',
  precomputed: precomputedRequirement,
  validators: [
    (ctx) => missingReferences(REQUIREMENT_REFERENCE, ctx),
    (ctx) => modalForceShiftsFor(GERMAN_MODAL_LEVELS, ctx),
  ],
  export: {
    sheet: 'Anforderungen',
    title: 'BSI IT-Grundschutz 2023 - traduction française (source allemande)',
    columns: [
      // No ` - FR` suffix on the French columns. The English target needs it
      // because `Title`/`Description` read the same in both languages; here the
      // German header and the French one are already distinct words, so the
      // suffix would be noise. `Type` is the French header for the vocabulary
      // column; the German `Typ` is not exported.
      { kind: 'identifier', header: 'Anforderungs-ID', width: 16 },
      { kind: 'source', field: 'module', header: 'Modul', width: 12 },
      { kind: 'source', field: 'title', header: 'Titel', width: 55 },
      { kind: 'target', field: 'title', header: 'Titre', width: 55 },
      { kind: 'vocabulary', field: 'type', header: 'Type', width: 10 },
      { kind: 'source', field: 'description', header: 'Beschreibung', width: 100 },
      { kind: 'target', field: 'description', header: 'Description', width: 100 },
    ],
  },
  review: {
    promptPath: 'prompts/review.md',
    terminologyPath: 'terminology.md',
    reviewFields: ['title', 'description'],
  },
};
