import assert from 'node:assert/strict';
import { test } from 'node:test';
import { glossaryBlock, selectTerms, termsDigest } from 'translation-harness';
import { GLOSSARY_HEADING, glossaryTerms, sourceMatcher } from '../src/core/glossary.ts';
import type { TermEntry } from '../src/core/termbase.ts';
import type { SourceLang } from '../src/core/types.ts';

function entry(over: Partial<TermEntry>): TermEntry {
  return {
    source: [],
    source_de: [],
    source_nl: [],
    target: [],
    avoid: [],
    variants: [],
    sources: [],
    only: [],
    except: [],
    origin: [],
    ...over,
  };
}

const KONZEPT = entry({
  source: ['concept'],
  source_de: ['Konzept'],
  target: ['plan'],
  avoid: ['concept'],
  note: "faux ami: le Konzept du BSI est un document, l'anglais dit concept",
});
const MASSNAHME = entry({
  source_de: ['Maßnahme', 'Sicherheitsmaßnahme'],
  target: ['mesure'],
});
const CANON_ONLY = entry({
  source: ['contingency plan'],
  target: ['plan de secours'],
  avoid: ['plan de contingence'],
});

const PACK = [KONZEPT, MASSNAHME, CANON_ONLY];

/** Selection as the library performs it, over this project's projection and
 * matcher. `buildGlossary` used to be a function here; it is now these three
 * library calls, and what is worth testing is that the two things this project
 * still supplies feed them correctly. */
function block(pack: readonly TermEntry[], sourceLang: SourceLang, texts: readonly string[]) {
  const terms = glossaryTerms(pack, sourceLang);
  const matched = selectTerms(terms, texts.join('\n'), sourceMatcher(sourceLang));
  return glossaryBlock(matched, GLOSSARY_HEADING);
}

test('a German term matches through the German inflection and folding rules', () => {
  // `Maßnahmen` is the corpus form and bare `Maßnahme` never occurs, so the
  // eszett fold and the plural suffix are both load-bearing here. Neither is
  // the library's: `sourceMatcher` is what carries them across the seam, and
  // the library's own default matcher would find neither.
  assert.match(block(PACK, 'German', ['Die Massnahmen MÜSSEN greifen.']), /-> mesure/);
  assert.match(block(PACK, 'German', ['Ein Konzept MUSS vorliegen.']), /-> plan \(eviter/);
});

test('an entry with no form in the source language never matches', () => {
  // CANON_ONLY has an English source and no `source_de`, so `glossaryTerms`
  // projects it with an empty `match`. Absence is non-participation, the same
  // rule `scanCorpus` applies, and the library skips empty forms rather than
  // letting them fire on everything.
  assert.deepEqual(glossaryTerms([CANON_ONLY], 'German')[0]?.match, []);
  assert.equal(block(PACK, 'German', ['Ein Notfallplan MUSS existieren.']), '');
  assert.match(block(PACK, 'English', ['The contingency plan is documented.']), /plan de secours/);
});

test('the block renders the canon and the banned forms, and never the note', () => {
  const rendered = block(PACK, 'German', ['Konzept']);
  assert.match(rendered, /- Konzept -> plan \(eviter: concept\)/);
  // The note reasons about a text the model cannot see; injecting it would put
  // that reasoning into the prompt through the back door. `render` is the one
  // place that choice is made, and the library only copies it.
  assert.doesNotMatch(rendered, /faux ami/);
  assert.doesNotMatch(rendered, /BSI/);
});

test('every translatable field of the row is scanned, not just the first', () => {
  const rendered = block(PACK, 'German', ['', 'Die Maßnahmen sind umzusetzen.']);
  assert.match(rendered, /Maßnahme \/ Sicherheitsmaßnahme -> mesure/);
});

test('a row that matches nothing carries no block at all', () => {
  assert.equal(block(PACK, 'German', ['Der Server MUSS laufen.']), '');
  assert.equal(block(PACK, 'German', ['', '']), '');
  assert.equal(block([], 'German', ['Ein Konzept MUSS vorliegen.']), '');
});

test('the digest is empty without a pack and moves when the injected text would', () => {
  // Empty means a glossary-free target keeps the prompt hash it always had.
  assert.equal(termsDigest(glossaryTerms([], 'German')), '');
  const before = termsDigest(glossaryTerms(PACK, 'German'));
  const after = termsDigest(
    glossaryTerms([entry({ ...KONZEPT, target: ['plan directeur'] }), MASSNAHME], 'German'),
  );
  assert.notEqual(before, after);
  // A note edit changes no injected byte, so it must not invalidate a corpus.
  // The projection is what guarantees that: `note` reaches neither field.
  const renoted = termsDigest(
    glossaryTerms([entry({ ...KONZEPT, note: 'reworded' }), MASSNAHME, CANON_ONLY], 'German'),
  );
  assert.equal(renoted, before);
});

test('the injected bytes are exactly what they were before the library composed them', () => {
  // A golden rather than another property. Selection, ordering, the blank line
  // after the heading and the bullet syntax are now split across a projection
  // here and three functions in `translation-harness`, and the one thing that
  // must not have moved in that split is what a row is actually sent. Every
  // prompt hash in `data/work/` was produced against these bytes.
  assert.equal(
    block(PACK, 'German', ['Ein Konzept MUSS vorliegen.', 'Die Maßnahmen sind umzusetzen.']),
    `${GLOSSARY_HEADING}\n\n- Konzept -> plan (eviter: concept)\n- Maßnahme / Sicherheitsmaßnahme -> mesure`,
  );
});
