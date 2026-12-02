import { missingReferences } from 'translation-harness';
import type { TargetConfig } from '../../core/types.ts';

// NIST control cross-references, e.g. AC-3, AC-2(10).
const CONTROL_REFERENCE = /\b[A-Z]{2}-\d+(?:\(\d+\))?\b/g;

export const nistSp80053: TargetConfig = {
  id: 'nist-sp800-53',
  title: 'NIST SP 800-53 Rev. 5 - traduction française',
  sourceLang: 'English',
  targetLang: 'French',
  source: {
    // The finished French workbook is the source: English source columns plus the
    // accepted French columns, imported so the corpus wires up with no model calls.
    workbook: 'sp800-53r5-controls-fr.xlsx',
    sheet: 'SP 800-53 Revision 5',
    headerRow: 1,
    dimensions: { rows: 1190, cols: 7 },
    identifierColumn: 1,
    fields: [
      {
        key: 'name',
        label: 'Control (or Control Enhancement) Name',
        sourceColumn: 2,
        translate: true,
        required: true,
      },
      {
        key: 'description',
        label: 'Control (or Control Enhancement)',
        sourceColumn: 4,
        translate: true,
        required: false,
      },
      {
        key: 'discussion',
        label: 'Discussion',
        sourceColumn: 6,
        translate: false,
        required: false,
      },
      {
        key: 'related',
        label: 'Related Controls',
        sourceColumn: 7,
        translate: false,
        required: false,
      },
    ],
    preTranslated: { name: 3, description: 5 },
  },
  promptPath: 'prompts/translate.md',
  validators: [(ctx) => missingReferences(CONTROL_REFERENCE, ctx)],
  export: {
    sheet: 'SP 800-53 Revision 5',
    title: 'NIST SP 800-53 Rev. 5 - traduction française',
    columns: [
      { kind: 'identifier', header: 'Control Identifier', width: 18 },
      { kind: 'source', field: 'name', header: 'Control (or Control Enhancement) Name', width: 46 },
      {
        kind: 'target',
        field: 'name',
        header: 'Nom du contrôle (ou amélioration) - FR',
        width: 46,
      },
      {
        kind: 'source',
        field: 'description',
        header: 'Control (or Control Enhancement)',
        width: 88,
      },
      {
        kind: 'target',
        field: 'description',
        header: 'Contrôle (ou amélioration) - FR',
        width: 88,
      },
      { kind: 'source', field: 'discussion', header: 'Discussion', width: 88 },
      { kind: 'source', field: 'related', header: 'Related Controls', width: 38 },
    ],
  },
  review: {
    promptPath: 'prompts/review.md',
    terminologyPath: 'terminology.md',
    reviewFields: ['name', 'description'],
  },
};
