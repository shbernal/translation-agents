import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadTermbase } from '../src/core/termbase.ts';
import { type CorpusRow, formatReport, scanCorpus } from '../src/core/terminology-check.ts';

const PACK = loadTermbase(`
title: scan test
terms:
  - source: [penetration testing]
    target: [test d'intrusion]
    avoid: [test de pénétration]
  - source: [segmentation, network segmentation]
    target: [segmentation réseau]
  - source: [contingency plan]
    target: [plan de secours]
    avoid: [plan de contingence]
  - source: [threat landscape]
    target: [panorama des cybermenaces]
    variants: [panorama de la cybermenace]
`).terms;

test('scanCorpus flags avoid terms and missing canonicals, ignores clean rows', () => {
  const rows: CorpusRow[] = [
    // A: uses an avoid term (diacritic- and case-insensitive match)
    {
      identifier: 'A',
      source: { f: 'penetration testing' },
      target: { f: 'le Test de Penetration est fait' },
    },
    // B: canonical French absent -> review candidate
    {
      identifier: 'B',
      source: { f: 'a contingency plan' },
      target: { f: 'un plan de continuité' },
    },
    // C: clean - canonical present, no avoid term
    {
      identifier: 'C',
      source: { f: 'penetration testing' },
      target: { f: "un test d'intrusion complet" },
    },
  ];
  const findings = scanCorpus(PACK, rows, ['f']);

  const aHits = findings.filter((x) => x.identifier === 'A');
  assert.equal(aHits.length, 1);
  const a = aHits[0];
  assert.ok(a);
  assert.equal(a.rule, 'avoid');
  assert.match(a.term, /pénétration/);

  const bHits = findings.filter((x) => x.identifier === 'B');
  assert.equal(bHits.length, 1);
  const b = bHits[0];
  assert.ok(b);
  assert.equal(b.rule, 'missing-canonical');
  assert.match(b.suggest, /plan de secours/);

  assert.equal(findings.filter((x) => x.identifier === 'C').length, 0);
});

test('scanCorpus accepts a variant form as satisfying the canonical', () => {
  const rows: CorpusRow[] = [
    {
      identifier: 'V',
      source: { f: 'the threat landscape' },
      target: { f: 'le panorama de la cybermenace' },
    },
  ];
  assert.equal(scanCorpus(PACK, rows, ['f']).length, 0);
});

test('scanCorpus tags findings with provenance and the report surfaces it', () => {
  const pack = loadTermbase(`
title: origin test
terms:
  - source: [contingency plan]
    target: [plan de secours]
    avoid: [plan de contingence]
    origin: [nist-sp800-53]
`).terms;
  const rows: CorpusRow[] = [
    {
      identifier: 'X',
      source: { f: 'the contingency plan' },
      target: { f: 'le plan de contingence' },
    },
  ];
  // Read from Cyber Essentials: the NIST-origin term shows its provenance.
  const ce = scanCorpus(pack, rows, ['f'], 'cyber-essentials');
  assert.equal(ce.length, 1);
  assert.deepEqual(ce[0]?.origin, ['nist-sp800-53']);
  assert.match(formatReport(ce), /origine: nist-sp800-53/);
  // Read from NIST itself: native term, no provenance annotation.
  const nist = scanCorpus(pack, rows, ['f'], 'nist-sp800-53');
  assert.deepEqual(nist[0]?.origin, []);
  assert.doesNotMatch(formatReport(nist), /origine:/);
});

test('scanCorpus matches across a typographic apostrophe (U+2019 vs U+0027)', () => {
  // Termbase authors the ASCII `'`; models emit the typographic `’`. The
  // canonical must still register as present (no missing-canonical), and an
  // apostrophe-bearing avoid term must still fire.
  const pack = loadTermbase(`
title: apostrophe test
terms:
  - source: [penetration testing]
    target: [test d'intrusion]
    avoid: [test d'effraction]
`).terms;
  const clean: CorpusRow[] = [
    { identifier: 'C', source: { f: 'penetration testing' }, target: { f: 'un test d’intrusion' } },
  ];
  assert.equal(scanCorpus(pack, clean, ['f']).length, 0);

  const bad: CorpusRow[] = [
    {
      identifier: 'B',
      source: { f: 'penetration testing' },
      target: { f: 'un test d’effraction' },
    },
  ];
  const hits = scanCorpus(pack, bad, ['f']);
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.rule, 'avoid');
});

test('scanCorpus tolerates plural inflection on term words', () => {
  const pack = loadTermbase(`
title: plural test
terms:
  - source: [malware]
    target: [logiciel malveillant]
`).terms;
  const rows: CorpusRow[] = [
    // Correct plural rendering: the canonical is present, nothing to flag.
    { identifier: 'P', source: { f: 'malware' }, target: { f: 'des logiciels malveillants' } },
  ];
  assert.equal(scanCorpus(pack, rows, ['f']).length, 0);
});

test('scanCorpus tolerates an inserted determiner and fires the avoid form', () => {
  const pack = loadTermbase(`
title: determiner test
terms:
  - source: [operator PC]
    target: [poste opérateur]
    avoid: [PC opérateur]
`).terms;
  const rows: CorpusRow[] = [
    // "les PC des opérateurs" = the avoid form with an inserted "des" and plural.
    {
      identifier: 'D',
      source: { f: 'operator PC' },
      target: { f: 'protéger les PC des opérateurs' },
    },
  ];
  const hits = scanCorpus(pack, rows, ['f']);
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.rule, 'avoid');
  assert.match(hits[0]?.term ?? '', /PC opérateur/);
});

test('scanCorpus does not let a determiner-bearing avoid term fire inside its canonical', () => {
  // "analyse de vulnérabilités" is an avoid term, but the canonical
  // "analyse automatisée de vulnérabilités" contains the same words with a
  // content word between them: the intervening "automatisée" must block it.
  const pack = loadTermbase(`
title: no-overmatch test
terms:
  - source: [vulnerability scanning]
    target: [analyse automatisée de vulnérabilités]
    avoid: [analyse de vulnérabilités]
`).terms;
  const rows: CorpusRow[] = [
    {
      identifier: 'N',
      source: { f: 'vulnerability scanning' },
      target: { f: 'une analyse automatisée de vulnérabilités' },
    },
  ];
  assert.equal(scanCorpus(pack, rows, ['f']).length, 0);
});

// German source. The pack is one French canon reached from two source
// languages: `Maßnahme` is anchored in German, `contingency plan` is not.
const DE_PACK = loadTermbase(`
title: scan test, German source
terms:
  - source: [safeguard, measure]
    source_de: [Maßnahme]
    target: [mesure]
  - source: [contingency plan]
    target: [plan de secours]
    avoid: [plan de contingence]
`).terms;

test('scanCorpus reads the German source form and names it in the finding', () => {
  const rows: CorpusRow[] = [
    // `Maßnahmen` is how the corpus writes it: the eszett has to fold and the
    // plural has to be absorbed, or this entry matches nothing at all.
    {
      identifier: 'A',
      source: { f: 'Die Maßnahmen MÜSSEN dokumentiert werden.' },
      target: { f: 'Les dispositions DOIVENT être documentées.' },
    },
    {
      identifier: 'B',
      source: { f: 'Die Maßnahmen MÜSSEN dokumentiert werden.' },
      target: { f: 'Les mesures DOIVENT être documentées.' },
    },
  ];
  const findings = scanCorpus(DE_PACK, rows, ['f'], 'grundschutz-2023-de', 'German');
  assert.equal(findings.length, 1);
  const [only] = findings;
  assert.ok(only);
  assert.equal(only.identifier, 'A');
  assert.equal(only.rule, 'missing-canonical');
  // The German form, not `safeguard / measure`: no English reaches the worklist.
  assert.equal(only.term, 'Maßnahme');
});

test('scanCorpus matches the source with the profile for its language', () => {
  // Same needle in both source lists, so the only variable is the profile: the
  // French one cannot fold `ß`, cannot absorb the German plural, and does not
  // know `der`. Reading a German corpus through it silently finds nothing.
  const pack = loadTermbase(`
title: profile test
terms:
  - source: [Sperrung Maßnahmenkonten]
    source_de: [Sperrung Maßnahmenkonten]
    target: [blocage des comptes]
`).terms;
  const rows: CorpusRow[] = [
    {
      identifier: 'P',
      source: { f: 'Die Sperrung der Maßnahmenkonten MUSS erfolgen.' },
      target: { f: 'La désactivation DOIT avoir lieu.' },
    },
  ];
  assert.equal(scanCorpus(pack, rows, ['f'], 'grundschutz-2023-de', 'German').length, 1);
  assert.equal(scanCorpus(pack, rows, ['f'], 'grundschutz-2023', 'English').length, 0);
});

test('scanCorpus skips an entry with no German form but still scans its avoid list', () => {
  const rows: CorpusRow[] = [
    // The German source names the concept, but the entry has no `source_de`:
    // the scan must not reach for its English forms to reinstate it.
    {
      identifier: 'C',
      source: { f: 'Ein Notfallplan MUSS erstellt werden.' },
      target: { f: 'Un plan de continuité DOIT être établi.' },
    },
    // `avoid` scans the French and is source-language-independent, so it fires.
    {
      identifier: 'D',
      source: { f: 'Ein Notfallplan MUSS erstellt werden.' },
      target: { f: 'Un plan de contingence DOIT être établi.' },
    },
  ];
  const findings = scanCorpus(DE_PACK, rows, ['f'], 'grundschutz-2023-de', 'German');
  assert.deepEqual(
    findings.map((f) => f.identifier),
    ['D'],
  );
  assert.equal(findings[0]?.rule, 'avoid');
});

test('scanCorpus suppresses missing-canonical when an avoid term already fired', () => {
  const rows: CorpusRow[] = [
    {
      identifier: 'A',
      source: { f: 'penetration testing' },
      target: { f: 'le test de pénétration' },
    },
  ];
  const findings = scanCorpus(PACK, rows, ['f']);
  assert.equal(findings.length, 1);
  const only = findings[0];
  assert.ok(only);
  assert.equal(only.rule, 'avoid');
});
