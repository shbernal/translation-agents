import { missingReferences } from 'translation-harness';
import type { TargetConfig } from '../../core/types.ts';
import { CORPUS_SHEET } from './corpus.ts';

// A Markdown link's target: the text inside `](...)`, without the parentheses.
// A link is two things and only one of them is prose - the label is translated,
// the path is an address. This is the check that keeps them apart.
const MARKDOWN_LINK_TARGET = /(?<=\]\()[^)\s]+(?=\))/g;

// An inline code span, backticks included. Everything a glossary marks up this
// way is an identifier the reader will type: a resource kind, a field name, a
// command. Translating inside one produces French that does not run.
const CODE_SPAN = /`[^`\n]+`/g;

/**
 * The Kubernetes documentation glossary, English into French.
 *
 * The one target in this repo built on redistributable material, and the reason
 * it exists: every other corpus here is a client's or a standards body's, so the
 * whole lifecycle - ingest, translate, export - could only ever be demonstrated
 * on data that cannot leave the machine. This one runs the same path on a CC BY
 * corpus committed beside it.
 *
 * It is not a demo in the sense of being simplified. The register is one nothing
 * else here covers: forty-word definitions rather than control prose, Markdown
 * links and code spans throughout, and a `detail` field that is genuinely absent
 * on some entries rather than merely short.
 *
 * See `data/source/kubernetes-glossary/README.md` for provenance and for how the
 * workbook is regenerated.
 */
export const kubernetesGlossary: TargetConfig = {
  id: 'kubernetes-glossary',
  title: 'Kubernetes glossary - traduction française',
  sourceLang: 'English',
  targetLang: 'French',
  source: {
    workbook: 'kubernetes-glossary.xlsx',
    sheet: CORPUS_SHEET,
    headerRow: 1,
    dimensions: { rows: 80, cols: 5 },
    identifierColumn: 1,
    fields: [
      // The term itself is passthrough, not a translatable field: 54 of the 78
      // French entries upstream keep the English term verbatim, because a
      // glossary names its concepts and the concept is named `StatefulSet`.
      { key: 'title', label: 'Term', sourceColumn: 2, translate: false, required: true },
      {
        key: 'shortDescription',
        label: 'Short description',
        sourceColumn: 3,
        translate: true,
        required: false,
      },
      { key: 'definition', label: 'Definition', sourceColumn: 4, translate: true, required: true },
      { key: 'detail', label: 'Detail', sourceColumn: 5, translate: true, required: false },
    ],
  },
  promptPath: 'prompts/translate.md',
  validators: [
    (ctx) => missingReferences(MARKDOWN_LINK_TARGET, ctx),
    (ctx) => missingReferences(CODE_SPAN, ctx),
  ],
  export: {
    sheet: CORPUS_SHEET,
    title: 'Kubernetes glossary - traduction française',
    columns: [
      { kind: 'identifier', header: 'Term ID', width: 24 },
      { kind: 'source', field: 'title', header: 'Term', width: 28 },
      { kind: 'source', field: 'shortDescription', header: 'Short description', width: 60 },
      { kind: 'target', field: 'shortDescription', header: 'Description courte - FR', width: 60 },
      { kind: 'source', field: 'definition', header: 'Definition', width: 70 },
      { kind: 'target', field: 'definition', header: 'Définition - FR', width: 70 },
      { kind: 'source', field: 'detail', header: 'Detail', width: 80 },
      { kind: 'target', field: 'detail', header: 'Détail - FR', width: 80 },
    ],
  },
  review: {
    promptPath: 'prompts/review.md',
    // No `terminologyPath`, so no termbase reaches this target's prompts. That
    // is deliberate: the shared canon is a security-framework canon, and a
    // Kubernetes glossary has no business either drawing from it or adding to
    // it. The consequence is that this target exercises `normalize` but not
    // `promptExtras`; the private targets are where that hook earns its keep.
    reviewFields: ['shortDescription', 'definition', 'detail'],
  },
};
