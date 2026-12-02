// Per-row terminology injection for the first translation pass.
//
// The termbase already reaches the reviewer, which is late: by then a term has
// been rendered wrongly and the flow is paying a second model call to notice.
// This puts the same canon in front of the translator instead, cut down to the
// entries whose source form actually occurs in the row being translated. The
// matching is `text-match.ts`'s, so an entry fires here under exactly the rule
// `check-terminology` will later scan the answer with - the translator is shown
// the standard it will be held to, not a paraphrase of it.
//
// It is cheap enough to be uninteresting. Over the 2125 German Grundschutz
// rows: median 1 entry, p95 3, max 7, and 728 rows match nothing at all and
// carry no block. Median 25 bytes, worst case 274.
//
// **Selection, rendering and the digest are `translation-harness`'s now.** What
// is left here is the two things the library declines to have an opinion about,
// and the file is smaller for it:
//
//   - the *projection*, which decides what a term's forms are and what its line
//     says (`glossaryTerms`), and
//   - the *matcher*, which decides what "occurs in" means (`sourceMatcher`).
//
// That split is the reason the library could ship this at all. `TermEntry`
// there is `{ match, render }`: forms it compares and a line it copies. Every
// French decision below - that the banned forms are labelled `eviter`, that an
// arrow separates source from target, that `Maßnahme` matches `Maßnahmen` -
// lands on this side of the boundary, and none of it had to be published as a
// language pack for the mechanism to be publishable.
//
// Only the canonical target forms and the banned ones are rendered. `note` is
// deliberately left out: it is authoring rationale (corpus counts, provenance,
// how a sibling edition rendered the same word) written to justify an entry to
// whoever maintains the pack, and several notes reason about a text this model
// cannot see - the exact failure the language card exists to prevent (see
// `languages.ts`), arriving through generated text instead of a hand-written
// prompt.
// `sources`, `origin` and `only` are provenance and answer no question a
// translator is asking.

import type { TermEntry as HarnessTerm, TermMatcher } from 'translation-harness';
import { sourceTermsFor, type TermEntry } from './termbase.ts';
import { hasTerm, matchProfileFor } from './text-match.ts';
import type { SourceLang } from './types.ts';

/** Heading for the injected block. Names the pack as binding, since the entries
 * arrive with no argument for themselves once `note` is dropped. */
export const GLOSSARY_HEADING =
  'Termbase entries whose source term occurs in this row. These renderings are ' +
  'settled for this corpus: use them unless the sentence forces a grammatical ' +
  'variation, and never use a form marked `eviter`.';

/** One entry as a prompt bullet: source forms, canonical target forms, and the
 * banned forms when the entry names any. */
function renderEntry(entry: TermEntry, sourceLang: SourceLang): string {
  const source = sourceTermsFor(entry, sourceLang).join(' / ');
  const line = `- ${source} -> ${entry.target.join(' / ')}`;
  return entry.avoid.length ? `${line} (eviter: ${entry.avoid.join(', ')})` : line;
}

/**
 * This project's entries as the library's, read from a target that translates
 * out of `sourceLang`.
 *
 * `match` is `sourceTermsFor`, so an entry with no form in the source language
 * gets an empty list and can never fire - absence stays non-participation
 * rather than becoming a fallback, which is the same rule `scanCorpus` applies
 * and the same rule the reviewer's rendered pack follows.
 *
 * Order is the pack's, and it survives into the injected block, so a pack whose
 * entries are reordered is a different pack. That is what the digest reports.
 */
export function glossaryTerms(
  entries: readonly TermEntry[],
  sourceLang: SourceLang,
): HarnessTerm[] {
  return entries.map((entry) => ({
    match: sourceTermsFor(entry, sourceLang),
    render: renderEntry(entry, sourceLang),
  }));
}

/**
 * The library's matcher seam, filled with this project's word-by-word rule.
 *
 * `TermMatcher` is a predicate rather than a table of folds and determiners,
 * which is the whole reason `text-match.ts` never had to be extracted: the
 * library composes no pattern, so it needs to know nothing about an eszett or
 * an elided article. The profile is resolved once and closed over, since the
 * matcher runs once per entry per row.
 */
export function sourceMatcher(sourceLang: SourceLang): TermMatcher {
  const profile = matchProfileFor(sourceLang);
  return (text, term) => hasTerm(text, term, profile);
}
