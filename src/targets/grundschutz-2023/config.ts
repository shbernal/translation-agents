import { missingReferences } from 'translation-harness';
import type { TargetConfig } from '../../core/types.ts';
import { modalForceShifts } from './modals.ts';

// Grundschutz requirement identifiers, e.g. SYS.2.3.A4, INF.14.A23.
const REQUIREMENT_REFERENCE = /\b[A-Z]{2,4}(?:\.\d+)+\.A\d+\b/g;

// 290 of the 2125 requirements are tombstones: the 2023 compendium retires a
// requirement by blanking it to a fixed marker rather than dropping the row, so
// the whole set carries one distinct title and one distinct description. Their
// French is knowable up front and identical every time, so sending them row by
// row would spend an eighth of the corpus re-deriving the same two strings - and
// invite 290 chances to phrase them differently. Both fields must match exactly:
// a retired requirement that ever carries real prose falls through to the model.
const ELIMINATED_TITLE = 'ELIMINATED';
const ELIMINATED_DESCRIPTION = 'This requirement has been eliminated.';
// The marker is a word the compendium sets in caps, not an opaque code, so it is
// translated like one; `exigence` is feminine, hence the agreement.
const ELIMINATED_FR = {
  title: 'SUPPRIMÉE',
  description: 'Cette exigence a été supprimée.',
};

function precomputedRequirement(
  source: Readonly<Record<string, string | null>>,
): Record<string, string | null> | null {
  if (source.title?.trim() !== ELIMINATED_TITLE) return null;
  if (source.description?.trim() !== ELIMINATED_DESCRIPTION) return null;
  return { ...ELIMINATED_FR };
}

export const grundschutz2023: TargetConfig = {
  id: 'grundschutz-2023',
  title: 'BSI IT-Grundschutz 2023 - traduction française',
  sourceLang: 'English',
  targetLang: 'French',
  source: {
    workbook: 'grundschutz-requirements-2023.xlsx',
    sheet: 'Requirements',
    headerRow: 1,
    dimensions: { rows: 2126, cols: 4 },
    identifierColumn: 1,
    fields: [
      { key: 'title', label: 'Title', sourceColumn: 2, translate: true, required: true },
      { key: 'type', label: 'Type', sourceColumn: 3, translate: false, required: false },
      {
        key: 'description',
        label: 'Description',
        sourceColumn: 4,
        translate: true,
        required: false,
      },
    ],
  },
  promptPath: 'prompts/translate.md',
  precomputed: precomputedRequirement,
  validators: [(ctx) => missingReferences(REQUIREMENT_REFERENCE, ctx), modalForceShifts],
  export: {
    sheet: 'Requirements',
    title: 'BSI IT-Grundschutz 2023 - traduction française',
    columns: [
      { kind: 'identifier', header: 'Requirement ID', width: 16 },
      { kind: 'source', field: 'title', header: 'Title', width: 55 },
      { kind: 'target', field: 'title', header: 'Titre - FR', width: 55 },
      { kind: 'source', field: 'type', header: 'Type', width: 8 },
      { kind: 'source', field: 'description', header: 'Description', width: 100 },
      { kind: 'target', field: 'description', header: 'Description - FR', width: 100 },
    ],
  },
  review: {
    promptPath: 'prompts/review.md',
    terminologyPath: 'terminology.md',
    reviewFields: ['title', 'description'],
  },
};
