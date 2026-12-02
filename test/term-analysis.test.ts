import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type AnalysisRow,
  alignEntries,
  analyzeCompounds,
  buildIndex,
  checkAlignment,
  rowsMatching,
  salienceFor,
  splitCompound,
} from '../src/core/term-analysis.ts';
import { loadTermbase } from '../src/core/termbase.ts';
import { matchProfileFor } from '../src/core/text-match.ts';

const GERMAN = matchProfileFor('German');
const ENGLISH = matchProfileFor('English');

function rows(...cells: [string, string, string | null][]): AnalysisRow[] {
  return cells.map(([identifier, text, group]) => ({ identifier, text, group }));
}

// --- the shared normaliser -------------------------------------------------

test('the German normaliser folds the eszett and the umlauts', () => {
  const index = buildIndex(
    rows(
      ['A', 'Die Maßnahmen zur Härtung MÜSSEN geprüft werden.', 'M1'],
      ['B', 'Eine einzelne Maßnahme genügt nicht.', 'M2'],
      ['C', 'Ohne Bezug zum Thema.', 'M3'],
    ),
    GERMAN,
  );
  // `ß` has no single-letter fold; left alone `Maßnahme` splits into `ma` +
  // `nahme` and never matches itself.
  assert.deepEqual([...rowsMatching(index, 'Maßnahme')].sort(), [0, 1]);
  // ... and its `ss` spelling reaches the same rows.
  assert.deepEqual([...rowsMatching(index, 'Massnahme')].sort(), [0, 1]);
  assert.deepEqual([...rowsMatching(index, 'Härtung')], [0]);
  assert.deepEqual([...rowsMatching(index, 'Hartung')], [0]);
});

test('inflected spellings are one candidate, under the shortest attested form', () => {
  const index = buildIndex(
    rows(
      ['A', 'Die Systeme und ihre Systemen.', 'M1'],
      ['B', 'Ein System steht bereit.', 'M2'],
      ['C', 'Die Institutionen melden. Jede Institution meldet.', 'M3'],
    ),
    GERMAN,
  );
  assert.equal(index.citation.get('systeme'), 'system');
  assert.equal(index.citation.get('systemen'), 'system');
  // `Institution` keeps its `n`: only *attested* stems count, and `Institutio`
  // is not a word. This is what stops the family grouping being a stemmer.
  assert.equal(index.citation.get('institutionen'), 'institution');
  assert.equal(index.citation.get('institution'), 'institution');
});

test('a capitalised sentence opener and an all-caps modal are not nouns', () => {
  const index = buildIndex(
    rows(
      ['A', 'Dies MUSS geregelt werden. Die Institution MUSS dies prüfen.', 'M1'],
      ['B', 'Dies SOLLTE dokumentiert werden. Jede Institution meldet dies.', 'M2'],
    ),
    GERMAN,
  );
  const { compounds } = analyzeCompounds(index);
  assert.equal(compounds.length, 0);
  // Both `Dies` and `MUSS` appear in every row, so a naive capitalisation test
  // ranks them as the corpus's most salient nouns. `Dies` is only ever
  // sentence-initial, and a German noun is Capitalised and never CAPITALISED.
  assert.equal(index.caps.get('dies')?.upper, 0);
  assert.equal(index.surface.get('muss'), 'MUSS');
  assert.ok((index.caps.get('institution')?.upper ?? 0) > 0);
});

// --- leg A: alignment ------------------------------------------------------

const EN = rows(
  ['R1', 'The institution must define a backup concept.', 'M1'],
  ['R2', 'A backup concept must be reviewed yearly.', 'M2'],
  ['R3', 'The backup concept covers every system.', 'M3'],
  ['R4', 'Staff must be trained on fire safety.', 'M4'],
);
const DE = rows(
  ['R1', 'Die Institution MUSS ein Datensicherungskonzept festlegen.', 'M1'],
  ['R2', 'Ein Datensicherungskonzept MUSS jährlich geprüft werden.', 'M2'],
  ['R3', 'Das Datensicherungskonzept umfasst jedes System.', 'M3'],
  ['R4', 'Mitarbeitende MÜSSEN im Brandschutz geschult werden.', 'M4'],
);

test('checkAlignment reports the identifier sets, and a mismatch is a finding', () => {
  const left = buildIndex(EN, ENGLISH);
  assert.deepEqual(checkAlignment(left, buildIndex(DE, GERMAN)), {
    aligned: 4,
    onlyLeft: [],
    onlyRight: [],
  });
  const short = buildIndex(DE.slice(0, 3), GERMAN);
  const check = checkAlignment(left, short);
  assert.equal(check.aligned, 3);
  assert.deepEqual(check.onlyLeft, ['R4']);
});

test('leg A scores the attested counterpart top by Dice, and withholds the French', () => {
  const pack = loadTermbase(`
title: alignment fixture
terms:
  - source: [backup concept]
    target: [concept de sauvegarde]
`);
  const findings = alignEntries(
    buildIndex(EN, ENGLISH),
    buildIndex(DE, GERMAN),
    pack.terms,
    (entry) => entry.source,
    (entry) => entry.source_de,
  );
  assert.equal(findings.length, 1);
  const finding = findings[0];
  assert.ok(finding);
  assert.equal(finding.entryIndex, 1);
  assert.equal(finding.sourceRows, 3); // R1..R3, not R4
  const best = finding.candidates[0];
  assert.ok(best);
  assert.equal(best.term, 'Datensicherungskonzept');
  // Present in all 3 of R+ and in no other row: 2*3/(3+3) = 1.
  assert.equal(best.dice, 1);
  assert.equal(best.overlap, 3);
  assert.equal(best.examples[0]?.identifier, 'R1');
  // `Institution` occurs in R1 only, so it cannot beat a candidate in all three.
  assert.ok((finding.candidates[1]?.dice ?? 0) < 1);

  // The load-bearing invariant: the blind-first protocol only works if the
  // analysis cannot show the author the answer it is asking them to derive.
  assert.ok(!JSON.stringify(findings).includes('sauvegarde'));
});

test('leg A reports an entry with no counterpart rather than inventing one', () => {
  const pack = loadTermbase(`
title: alignment fixture
terms:
  - source: [penetration testing]
    target: [test d'intrusion]
`);
  const findings = alignEntries(
    buildIndex(EN, ENGLISH),
    buildIndex(DE, GERMAN),
    pack.terms,
    (entry) => entry.source,
    (entry) => entry.source_de,
  );
  assert.equal(findings[0]?.sourceRows, 0);
  assert.deepEqual(findings[0]?.candidates, []);
});

// --- leg B: salience -------------------------------------------------------

test('dispersion is the entropy of the module distribution, not the row count', () => {
  // Four modules in the corpus, so the denominator is log(4). `Ueberall`
  // appears once in each (H = log 4, dispersion 1); `Lokal` four times inside
  // one (H = 0); `Halb` twice in each of two (H = log 2, dispersion 0.5).
  const index = buildIndex(
    rows(
      ['A1', 'Ueberall Lokal Lokal Halb', 'M1'],
      ['A2', 'Ueberall Lokal Lokal Halb', 'M1'],
      ['B1', 'Ueberall Halb', 'M2'],
      ['B2', 'Ueberall Halb', 'M2'],
      ['C1', 'Nichts', 'M3'],
      ['D1', 'Nichts', 'M4'],
    ),
    GERMAN,
  );
  assert.equal(index.groupCount, 4);
  const everywhere = salienceFor(index, 'Ueberall');
  assert.equal(everywhere.df, 4);
  assert.equal(everywhere.groups, 2);
  // Two groups of two rows out of four corpus groups: log(2)/log(4) = 0.5.
  assert.equal(Number(everywhere.dispersion.toFixed(6)), 0.5);
  const local = salienceFor(index, 'Lokal');
  assert.equal(local.df, 2);
  assert.equal(local.dispersion, 0); // one module: H = 0
});

test('tiers gate on blast radius and spread, and shape is advisory only', () => {
  const corpus: AnalysisRow[] = [];
  for (let i = 0; i < 30; i++)
    corpus.push({ identifier: `W${i}`, text: 'Die Anforderung gilt.', group: `M${i}` });
  for (let i = 0; i < 30; i++)
    corpus.push({ identifier: `E${i}`, text: 'Die Enklave gilt.', group: 'M0' });
  const index = buildIndex(corpus, GERMAN);

  const spread = salienceFor(index, 'Anforderung');
  assert.equal(spread.df, 30);
  assert.equal(spread.tier, 'must-pin');
  // Same df, all inside one module: local jargon, not a corpus-wide anchor.
  const local = salienceFor(index, 'Enklave');
  assert.equal(local.df, 30);
  assert.equal(local.tier, 'consider');

  // A generic head is labelled, never demoted: `Anforderung` heads a dozen
  // compounds in the real corpus and is still the term most worth pinning.
  assert.equal(salienceFor(index, 'Anforderung', 40).tier, 'must-pin');
  assert.equal(salienceFor(index, 'Anforderung', 40).shape, 'generic-head');
});

// --- leg C: Komposita ------------------------------------------------------

test('a compound splits into attested parts and reports its head', () => {
  const lexicon = new Set(['daten', 'sicherung', 'datensicherung', 'konzept']);
  const splits = splitCompound('datensicherungskonzept', lexicon);
  // Minimal part count wins, and the Fugen-s is absorbed at the join, so this
  // is `Datensicherung + s + Konzept` and not `Daten + Sicherung + s + Konzept`.
  assert.deepEqual(splits, [['datensicherung', 'konzept']]);
  assert.equal(splits[0]?.at(-1), 'konzept');
});

test('an ambiguous compound emits both readings instead of picking one', () => {
  // The textbook case: `Wachstube` is a guard room (Wach + Stube) or a tube of
  // wax (Wachs + Tube), and nothing in the corpus can decide which.
  const lexicon = new Set(['wach', 'wachs', 'stube', 'tube']);
  const splits = splitCompound('wachstube', lexicon);
  const heads = [...new Set(splits.map((parts) => parts.at(-1)))].sort();
  assert.deepEqual(heads, ['stube', 'tube']);
});

test('the Fugen-s is not an ambiguity, and does not double every family', () => {
  // BSI writes suspended compounds (`Sicherheits- und Schulungsmaßnahmen`),
  // which leaves `sicherheits` in the corpus as a token of its own. Without the
  // collapse, every `Sicherheits*` compound reports two readings of one word.
  const lexicon = new Set(['sicherheit', 'sicherheits', 'anforderung']);
  assert.deepEqual(splitCompound('sicherheitsanforderung', lexicon), [
    ['sicherheit', 'anforderung'],
  ]);
});

test('a word that does not decompose is not a compound', () => {
  const lexicon = new Set(['institution', 'stitut']);
  assert.deepEqual(splitCompound('institution', lexicon), []);
});

test('leg C indexes families by head, merging the head’s own inflections', () => {
  // The constituents have to be attested too: the lexicon is the corpus's own
  // shorter nouns, which is what makes this need no dictionary.
  const index = buildIndex(
    rows(
      ['A', 'Der Betrieb, die Datenbank und die Detektion sind geregelt.', 'M1'],
      ['B', 'Das Betriebssystem und das Datenbanksystem sind Systeme.', 'M2'],
      ['C', 'Die Detektionssysteme melden. Ein System meldet.', 'M3'],
      ['D', 'Betriebssystem, Datenbanksystem, Detektionssysteme.', 'M4'],
    ),
    GERMAN,
  );
  const { byHead, compounds } = analyzeCompounds(index);
  assert.ok(compounds.some((c) => c.word === 'Betriebssystem'));
  const system = byHead.find((f) => f.stem === 'System');
  assert.ok(system, 'expected a *System family');
  // `Betriebssystem` ends in `system` and `Detektionssysteme` in `systeme`;
  // keying the family on the literal substring would report two families and
  // halve the fan-out that marks `System` as a generic head.
  assert.deepEqual([...system.members].sort(), [
    'Betriebssystem',
    'Datenbanksystem',
    'Detektionssysteme',
  ]);
});
