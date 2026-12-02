// Drift guards for the Dutch NIS2 corpus, shared by both destinations.
//
// The two targets rest on a claim about the received workbook: that its `Tekst`
// column is derived, that every provision's own text is either a preamble or a
// lead-in its children quote verbatim, and that article 1's definitions list
// splits into one entry per line and rejoins exactly. `decompose` refuses to
// return unless all of that holds, so most of what is checked here is that the
// claim is still true of the file on disk, and that the committed .xlsx files
// are what the generator produces from it.
//
// If the upstream generator reships the workbook shaped differently, these fail
// rather than two deliverables going quietly wrong.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ingestSource, sourceWorkbookPath } from '../src/core/ingest.ts';
import { loadSheet, saveWorkbook } from '../src/core/xlsx.ts';
import { getTarget } from '../src/targets/index.ts';
import {
  ancestorReferences,
  buildSourceWorkbook,
  CORPUS_HEADERS,
  CORPUS_SHEET,
  composeNestedText,
  composeOwnText,
  decompose,
  definitionReference,
  joinDefinitions,
  parentReference,
  splitDefinitions,
} from '../src/targets/nis2-nl/corpus.ts';
import { compareReferences, loadStems } from '../src/targets/nis2-nl/stems.ts';

const PROJECT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_ROOT = join(PROJECT_ROOT, 'data');

const TARGET_IDS = ['nis2-nl-en', 'nis2-nl-fr'] as const;

/** U+2014, named rather than written. `charcheck` scans this file like any
 * other, so a test asserting the corpus contains no em dash cannot spell one. */
const EM_DASH = String.fromCharCode(0x2014);

const { requirements, report } = decompose(DATA_ROOT);
const byReference = new Map(requirements.map((r) => [r.reference, r]));
const known = new Set(requirements.map((r) => r.reference));

// --- The claim the targets rest on -----------------------------------------

test('the received workbook still decomposes, at the size it was measured at', () => {
  assert.equal(report.receivedRows, 497);
  assert.equal(report.rows, 584);
  assert.equal(report.stems, 52);
  assert.equal(report.definitions, 87);
});

test('the decomposition still earns its keep', () => {
  // If these converge the workbook has stopped repeating itself and the whole
  // atoms-and-composition shape has stopped buying anything. 17,325 words are
  // translated where the nested column states 26,525.
  assert.equal(report.translatableWords, 17325);
  assert.equal(report.nestedWords, 26525);
  assert.ok(
    report.nestedWords > report.translatableWords * 1.4,
    'the nested column no longer repeats enough to be worth composing',
  );
});

test('splitting article 1 is what caps the largest translation unit', () => {
  // The received article 1 is 19,703 characters: 16% of the corpus in one row,
  // one subprocess, and one review cell nobody can read. After the split the
  // largest unit is an ordinary long provision.
  assert.equal(report.longestRowChars, 2782);
  assert.ok(report.longestRowChars < 3000);
});

test('every row is exactly one of a preamble and a lead-in', () => {
  const both = requirements.filter((r) => r.preamble !== null && r.stem !== null);
  const neither = requirements.filter((r) => r.preamble === null && r.stem === null);
  assert.deepEqual(both, [], 'a row with both halves needs the Cyber Essentials treatment');
  assert.deepEqual(neither, []);
  // This is the property that lets `precomputed` accept all 52 lead-in rows and
  // lets the source workbook write `Lead-in (T)` to every one of them. Cyber
  // Essentials cannot do either, because ten of its lead-in rows carry a
  // preamble a model still has to settle.
  assert.equal(requirements.filter((r) => r.stem !== null).length, 52);
  assert.equal(requirements.filter((r) => r.preamble !== null).length, 532);
});

test('the hierarchy comes from the quoting, not from splitting the reference', () => {
  // 217 of the received rows have a dotted "parent" that is not a row: `4.1` is
  // article 4 lid 1 and there is no row `4`. Reading ancestry off the dots would
  // orphan all of them, which is why `parentReference` takes the known set.
  const dotted = (reference: string) => {
    const parts = reference.split('.');
    return parts.length > 1 ? parts.slice(0, -1).join('.') : null;
  };
  const disagree = requirements.filter(
    (r) => parentReference(r.reference, known) !== dotted(r.reference),
  );
  assert.ok(
    disagree.length > 200,
    `expected the naive reading to be wrong on many rows, got ${disagree.length}`,
  );
  // And every parent this target does derive is a real row.
  for (const r of requirements) {
    if (r.parent === null) continue;
    assert.ok(known.has(r.parent), `${r.reference} has parent ${r.parent}, which is not a row`);
  }
});

test('nesting is at most three deep and every ancestor is a prefix', () => {
  let deepest = 0;
  for (const r of requirements) {
    const chain = ancestorReferences(r.reference, known);
    deepest = Math.max(deepest, chain.length);
    for (const ancestor of chain) {
      assert.ok(
        r.reference.startsWith(`${ancestor}.`),
        `${r.reference} quotes non-prefix ${ancestor}`,
      );
    }
  }
  assert.equal(deepest, 2);
});

test('a row with children has a lead-in for them to continue', () => {
  for (const r of requirements) {
    if (r.parent === null) continue;
    const parent = byReference.get(r.parent);
    assert.ok(parent, `${r.reference} has no parent row`);
    assert.ok(parent.stem, `${r.parent} has children but no lead-in`);
  }
});

// --- Article 1, the definitions list ----------------------------------------

test('article 1 splits into one row per definition and rejoins exactly', () => {
  const article = byReference.get('1');
  assert.ok(article);
  assert.equal(article.preamble, null);
  assert.equal(
    article.stem,
    'In deze wet en de daarop berustende bepalingen wordt verstaan onder:',
  );

  const definitions = requirements.filter((r) => r.parent === '1');
  assert.equal(definitions.length, 87);
  assert.equal(definitions[0]?.reference, definitionReference('1', 0));
  assert.equal(definitions.at(-1)?.reference, definitionReference('1', 86));

  // Against the received cell, not against the split's own inverse.
  const received = loadSheet(
    join(DATA_ROOT, 'source', 'nis2-nl', 'original', 'nis2-nl-requirements.xlsx'),
    'Vereisten',
  );
  let ownText: string | null = null;
  for (let row = 2; row <= received.rowCount; row++) {
    if (received.text(row, 2) === '1') ownText = received.text(row, 12);
  }
  assert.ok(ownText);
  const normalized = ownText
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();
  assert.equal(
    joinDefinitions(
      article.stem as string,
      definitions.map((d) => d.preamble as string),
    ),
    normalized,
  );
});

test('the definition marker is structure and never reaches a translatable field', () => {
  // U+2013 is one character from the U+2014 charcheck fails the build on, and
  // "normalize the dash" is exactly what a model does unasked. Stripping it
  // means the corpus cannot acquire the banned character down this path.
  for (const r of requirements) {
    for (const text of [r.preamble, r.stem]) {
      if (typeof text !== 'string') continue;
      assert.ok(!text.startsWith('–'), `${r.reference} carries the list marker into its text`);
      // Escaped, not literal: `charcheck` scans this file too, and a test that
      // asserts the corpus has no em dash cannot itself contain one.
      assert.ok(!text.includes(EM_DASH), `${r.reference} carries an em dash`);
    }
  }
});

test('splitDefinitions declines anything that is not a definitions list', () => {
  assert.equal(splitDefinitions('one line only'), null);
  assert.equal(splitDefinitions('lead-in:\nnot a marked line'), null);
  assert.equal(splitDefinitions('lead-in:\n– a;\nnot marked'), null);
  const split = splitDefinitions('lead-in:\n– a;\n– b.');
  assert.deepEqual(split, { stem: 'lead-in:', definitions: ['a;', 'b.'] });
  assert.equal(joinDefinitions(split.stem, split.definitions), 'lead-in:\n– a;\n– b.');
});

// --- Composition ------------------------------------------------------------

test('a nested row quotes its ancestors ahead of its own text', () => {
  // `decompose` already refuses to return unless the composition reproduces
  // every received row byte for byte. This only makes the shape visible in the
  // suite on a sample: the own text survives, and an ancestor is quoted first.
  const stemFor = (reference: string) => byReference.get(reference)?.stem ?? null;
  for (const reference of ['2.a', '4.3.b', '69.a.1', '95.1.c.2']) {
    const r = byReference.get(reference);
    assert.ok(r, reference);
    const nested = composeNestedText(reference, composeOwnText(r.preamble, r.stem), known, stemFor);
    assert.ok(nested.includes(r.preamble ?? r.stem ?? ''), `${reference} lost its own text`);
    assert.ok(nested.startsWith('['), `${reference} should quote at least one ancestor`);
  }
});

test('references sort in document order, letters and synthetic ids included', () => {
  const shuffled = ['95.1.c.2', '1.d10', '2.a', '1', '4.1', '1.d02', '2', '95.1.c'];
  assert.deepEqual(shuffled.toSorted(compareReferences), [
    '1',
    '1.d02',
    '1.d10',
    '2',
    '2.a',
    '4.1',
    '95.1.c',
    '95.1.c.2',
  ]);
});

// --- The committed workbooks -------------------------------------------------

for (const id of TARGET_IDS) {
  const { config, dir } = getTarget(id);

  test(`${id}: the committed source workbook is what the generator produces`, () => {
    const stems = loadStems(dir, config.targetLang);
    const tmp = mkdtempSync(join(tmpdir(), 'nis2-nl-'));
    try {
      const built = saveWorkbook(buildSourceWorkbook(requirements, stems), join(tmp, 'built.xlsx'));
      const fresh = loadSheet(built, CORPUS_SHEET);
      const committed = loadSheet(sourceWorkbookPath(DATA_ROOT, config), config.source.sheet);
      assert.equal(fresh.rowCount, committed.rowCount);
      assert.equal(fresh.columnCount, committed.columnCount);
      for (let row = 1; row <= fresh.rowCount; row++) {
        for (let col = 1; col <= fresh.columnCount; col++) {
          assert.equal(
            fresh.text(row, col),
            committed.text(row, col),
            `${id} r${row}c${col} differs; re-run scripts/build-nis2-nl-workbook.ts`,
          );
        }
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test(`${id}: the workbook header is the one the field mapping reads`, () => {
    const sheet = loadSheet(sourceWorkbookPath(DATA_ROOT, config), config.source.sheet);
    for (const [index, header] of CORPUS_HEADERS.entries()) {
      assert.equal(sheet.text(1, index + 1), header);
    }
    // Every mapped column is inside the header row, so a field can never point
    // past the end of the sheet.
    for (const field of config.source.fields) {
      assert.ok(
        field.sourceColumn <= CORPUS_HEADERS.length,
        `${field.key} maps column ${field.sourceColumn}, past the last header`,
      );
    }
  });

  test(`${id}: ingestion reads every decomposed row`, () => {
    const rows = ingestSource(DATA_ROOT, config);
    assert.equal(rows.length, report.rows);
    const identifiers = new Set(rows.map((r) => r.identifier));
    assert.equal(identifiers.size, report.rows);
    for (const r of requirements)
      assert.ok(identifiers.has(r.reference), `${r.reference} not ingested`);
  });

  test(`${id}: every row reaches the model with something to translate`, () => {
    for (const row of ingestSource(DATA_ROOT, config)) {
      const preamble = row.source.preamble;
      const stem = row.source.stem;
      assert.ok(
        (typeof preamble === 'string' && preamble.trim() !== '') ||
          (typeof stem === 'string' && stem.trim() !== ''),
        `${row.identifier} has neither half`,
      );
    }
  });

  test(`${id}: the export names this corpus's own author`, () => {
    assert.equal(config.export.creator, 'nis2-nl');
  });
}

test('the two targets read one source and publish two languages', () => {
  const en = getTarget('nis2-nl-en').config;
  const fr = getTarget('nis2-nl-fr').config;
  assert.equal(en.sourceLang, 'Dutch');
  assert.equal(fr.sourceLang, 'Dutch');
  assert.equal(en.targetLang, 'English');
  assert.equal(fr.targetLang, 'French');
  // The field mapping is shared, so the two can never disagree about which
  // column is what; only the destination-facing halves differ.
  assert.deepEqual(en.source.fields, fr.source.fields);
  assert.notDeepEqual(en.export.columns, fr.export.columns);
});
