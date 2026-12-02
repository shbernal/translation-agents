import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  assertKnownTargets,
  filterForTarget,
  loadTermbase,
  originFor,
  renderMarkdown,
  sourceTermsFor,
} from '../src/core/termbase.ts';
import {
  getTarget,
  loadSharedTermbase,
  loadTermbaseFor,
  TARGET_IDS,
  terminologyPaths,
} from '../src/targets/index.ts';

const VALID = `
title: Test pack
terms:
  - source: [penetration testing]
    target: [test d'intrusion]
    avoid: [test de pénétration]
    sources: [ANSSI]
  - domain: Detection
    source: [logs]
    target: [journaux]
`;

const SCOPED = `
title: Scoped pack
terms:
  - source: [control enhancement]
    target: [amélioration de contrôle]
    only: [nist-sp800-53]
  - source: [contingency plan]
    target: [plan de secours]
    origin: [nist-sp800-53]
  - source: [jump server]
    target: [serveur de rebond]
    origin: [cyber-essentials]
`;

test('loadTermbase parses a valid pack and defaults optional lists', () => {
  const pack = loadTermbase(VALID);
  assert.equal(pack.title, 'Test pack');
  assert.equal(pack.terms.length, 2);
  const [first, second] = pack.terms;
  assert.ok(first && second);
  assert.deepEqual(first.avoid, ['test de pénétration']);
  assert.deepEqual(second.avoid, []);
  assert.deepEqual(second.variants, []);
  assert.deepEqual(second.only, []);
  assert.deepEqual(second.origin, []);
  assert.equal(second.domain, 'Detection');
});

test('loadTermbase enforces the shape', () => {
  assert.throws(() => loadTermbase('terms: []'), /'title'/);
  assert.throws(() => loadTermbase('title: x\nterms: {}'), /'terms' must be a list/);
  assert.throws(
    () => loadTermbase('title: x\nterms:\n  - target: [a]'),
    /needs at least one source side/,
  );
  // Any one of the three satisfies it: the English canon's entries are anchored
  // in Dutch alone, and an English `source` beside an English `target` would be
  // the same word written twice to satisfy a check.
  assert.equal(
    loadTermbase('title: x\nterms:\n  - source_nl: [entiteit]\n    target: [entity]').terms.length,
    1,
  );
  assert.throws(
    () => loadTermbase('title: x\nterms:\n  - source: hello\n    target: [a]'),
    /'source' must be a list of strings/,
  );
  assert.throws(
    () => loadTermbase('title: x\nterms:\n  - source: [a]\n    target: [b]\n    avoids: [c]'),
    /unknown field 'avoids'/,
  );
});

test('renderMarkdown is deterministic and groups by first-seen domain', () => {
  const md = renderMarkdown(loadTermbase(VALID));
  assert.match(md, /^# Test pack/);
  assert.match(
    md,
    /- penetration testing -> test d'intrusion \(eviter: test de pénétration\) \[ANSSI\]/,
  );
  assert.match(md, /## Detection/);
  assert.equal(md, renderMarkdown(loadTermbase(VALID)));
});

test('filterForTarget keeps shared terms and only the in-scope scoped ones', () => {
  const pack = loadTermbase(SCOPED);
  const nist = filterForTarget(pack, 'nist-sp800-53').terms.map((t) => t.source[0]);
  const ce = filterForTarget(pack, 'cyber-essentials').terms.map((t) => t.source[0]);
  // `control enhancement` is only:[nist] -> present for NIST, absent for Cyber Essentials.
  assert.deepEqual(nist, ['control enhancement', 'contingency plan', 'jump server']);
  assert.deepEqual(ce, ['contingency plan', 'jump server']);
});

test('filterForTarget withholds an except-scoped term and shares it with everyone else', () => {
  const pack = loadTermbase(`
title: x
terms:
  - source: [allow list]
    target: [liste d'autorisation]
    except: [grundschutz-2023, grundschutz-2023-de]
  - source: [contingency plan]
    target: [plan de secours]
`);
  const forTarget = (id: string) => filterForTarget(pack, id).terms.map((t) => t.source[0]);
  assert.deepEqual(forTarget('grundschutz-2023'), ['contingency plan']);
  assert.deepEqual(forTarget('grundschutz-2023-de'), ['contingency plan']);
  // The point of `except` over `only`: a target nobody listed still takes it,
  // which is what makes it survive the next target being added.
  assert.deepEqual(forTarget('nist-sp800-53'), ['allow list', 'contingency plan']);
  assert.deepEqual(forTarget('a-target-that-does-not-exist-yet'), [
    'allow list',
    'contingency plan',
  ]);
});

test('an entry may not state its scope twice', () => {
  assert.throws(
    () =>
      loadTermbase(`
title: x
terms:
  - source: [a]
    target: [b]
    only: [nist-sp800-53]
    except: [cyber-essentials]
`),
    /'only' and 'except' are mutually exclusive/,
  );
});

test('originFor derives provenance and hides it from the native target', () => {
  const pack = loadTermbase(SCOPED);
  const [enhancement, contingency, jump] = pack.terms;
  assert.ok(enhancement && contingency && jump);
  // scoped term: origin falls back to `only`, hidden when read from that target
  assert.deepEqual(originFor(enhancement, 'nist-sp800-53'), []);
  // shared term with explicit origin: shown to a different target, hidden to its own
  assert.deepEqual(originFor(contingency, 'cyber-essentials'), ['nist-sp800-53']);
  assert.deepEqual(originFor(contingency, 'nist-sp800-53'), []);
  assert.deepEqual(originFor(jump, 'nist-sp800-53'), ['cyber-essentials']);
});

test('renderMarkdown surfaces origin for a shared term read from another target', () => {
  const filtered = filterForTarget(loadTermbase(SCOPED), 'cyber-essentials');
  const md = renderMarkdown(filtered, 'cyber-essentials');
  assert.match(md, /- contingency plan -> plan de secours \(.*origine: nist-sp800-53\)/);
  // `jump server` is native to Cyber Essentials -> no provenance annotation
  assert.match(md, /- jump server -> serveur de rebond\n/);
});

const BILINGUAL = `
title: Bilingual pack
terms:
  - source: [safeguard, measure]
    source_de: [Maßnahme]
    target: [mesure]
    avoid: [mesure de sauvegarde]
  - domain: Continuity
    source: [contingency plan]
    target: [plan de secours]
    avoid: [plan de contingence]
    origin: [nist-sp800-53]
`;

test('loadTermbase parses source_de and defaults it to empty', () => {
  const [anchored, shared] = loadTermbase(BILINGUAL).terms;
  assert.ok(anchored && shared);
  assert.deepEqual(anchored.source_de, ['Maßnahme']);
  assert.deepEqual(shared.source_de, []);
});

test('sourceTermsFor picks the list for the reading target source language', () => {
  const [anchored, shared] = loadTermbase(BILINGUAL).terms;
  assert.ok(anchored && shared);
  assert.deepEqual(sourceTermsFor(anchored, 'English'), ['safeguard', 'measure']);
  assert.deepEqual(sourceTermsFor(anchored, 'German'), ['Maßnahme']);
  // No German anchor: non-participation, never a fallback to the English forms.
  assert.deepEqual(sourceTermsFor(shared, 'German'), []);
});

test('renderMarkdown shows the German source form and never the English one', () => {
  const md = renderMarkdown(loadTermbase(BILINGUAL), 'grundschutz-2023-de', 'German');
  assert.match(md, /- Maßnahme -> mesure \(eviter: mesure de sauvegarde\)/);
  assert.doesNotMatch(md, /safeguard|measure/);
});

test('renderMarkdown sends entries with no German form to a target-only section', () => {
  const md = renderMarkdown(loadTermbase(BILINGUAL), 'grundschutz-2023-de', 'German');
  // The shared entry keeps its French canon, its avoid list and its provenance,
  // but has no source side to print, so it leaves its domain group.
  assert.doesNotMatch(md, /## Continuity/);
  const canon = md.slice(md.indexOf('## Canon français'));
  assert.match(canon, /- plan de secours \(eviter: plan de contingence ; origine: nist-sp800-53\)/);
  assert.doesNotMatch(canon, /->/);
  assert.equal(md, renderMarkdown(loadTermbase(BILINGUAL), 'grundschutz-2023-de', 'German'));
});

test('renderMarkdown for an English-source target is unchanged by source_de', () => {
  const md = renderMarkdown(loadTermbase(BILINGUAL), 'cyber-essentials');
  assert.match(md, /- safeguard \/ measure -> mesure/);
  assert.doesNotMatch(md, /Maßnahme|Canon français/);
  assert.match(md, /## Continuity/);
});

test('assertKnownTargets rejects an only/origin id that is not a registered target', () => {
  const bad = loadTermbase(`
title: x
terms:
  - source: [a]
    target: [b]
    only: [made-up-target]
`);
  assert.throws(() => assertKnownTargets(bad, TARGET_IDS), /unknown target id 'made-up-target'/);
  assert.doesNotThrow(() => assertKnownTargets(loadTermbase(SCOPED), TARGET_IDS));
});

test('assertKnownTargets rejects a misspelled except id, which would otherwise be silent', () => {
  // A typo in `only` makes a term vanish and somebody notices. A typo in
  // `except` withholds nothing, and the corpus it was meant to spare picks the
  // term up anyway - so this check is the only thing that reports it.
  const bad = loadTermbase(`
title: x
terms:
  - source: [a]
    target: [b]
    except: [grundshutz-2023]
`);
  assert.throws(() => assertKnownTargets(bad, TARGET_IDS), /unknown target id 'grundshutz-2023'/);
});

test('renderMarkdown does not render the pack intro', () => {
  const withIntro = `title: Test pack\nintro: |\n  How to author the YAML fields.\nterms: []\n`;
  assert.equal(loadTermbase(withIntro).intro, 'How to author the YAML fields.');
  assert.doesNotMatch(renderMarkdown(loadTermbase(withIntro)), /How to author/);
});

const shared = loadSharedTermbase();

// The load-bearing assertion for the German target, and structural on purpose.
// A grep for the word "English" would only ever catch prose. The failure this
// guards is a code change: `sourceTermsFor` gaining an innocent-looking
// `?? entry.source` fallback would put every English source form the pack holds
// into a reviewer prompt that is meant to hold none, at a stroke and silently.
// So the assertion is over the render's actual left-hand sides: each one must be
// a `source_de` list, and there must be exactly as many as there are entries
// carrying one. Anchoring on the arrow rather than searching the whole document
// keeps it immune to the French notes that quote an English phrase on purpose,
// which are doing their job.
test('a German render shows only source_de forms, never a fallback to English', () => {
  const pack = filterForTarget(shared, 'grundschutz-2023-de');
  const md = renderMarkdown(pack, 'grundschutz-2023-de', 'German');

  const rendered = md
    .split('\n')
    .filter((line) => line.startsWith('- '))
    .map((line) => line.match(/^- (.+?) -> /)?.[1])
    .filter((lhs): lhs is string => lhs !== undefined);

  const anchored = pack.terms.filter((t) => t.source_de.length);
  assert.ok(anchored.length > 0, 'the shared pack has no German-anchored entry to check');
  assert.deepEqual([...rendered].sort(), anchored.map((t) => t.source_de.join(' / ')).sort());
});

// Drift guard: every committed terminology.md must equal what its canon renders
// for that target, so the generated artifact can never fall out of sync with the
// source of truth. Run `termbase-render` after editing a pack.
//
// The canon is chosen by the language the target publishes, not by a single
// shared file: `nis2-nl-en` reads the English pack and everything else the
// French one. Rendering every target against the French pack would have passed
// for the six French targets and produced a diff nobody could act on for the
// seventh.
for (const id of TARGET_IDS) {
  const { config, dir } = getTarget(id);
  const { terminologyPath } = config.review;
  if (!terminologyPath) continue;
  test(`${id}: committed terminology.md matches its canon (run 'termbase-render')`, () => {
    const pack = filterForTarget(loadTermbaseFor(config.targetLang), id);
    const rendered = renderMarkdown(pack, id, config.sourceLang, config.targetLang);
    const committed = readFileSync(join(dir, terminologyPath), 'utf8');
    assert.equal(committed, rendered);
  });
}

// Every canon must itself be loadable and reference only known targets, which
// `loadTermbaseFor` asserts. Rendering covers a pack only if some target
// publishes its language, so this is what keeps a pack from rotting unnoticed
// after the last target that read it was removed or renamed.
test('every terminology canon loads and scopes to known targets', () => {
  for (const [lang, path] of Object.entries(terminologyPaths())) {
    const pack = loadTermbaseFor(lang);
    assert.ok(pack.terms.length > 0, `${path} has no terms`);
  }
});
