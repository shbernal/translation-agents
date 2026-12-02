import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  distinctSourceValues,
  loadVocabulary,
  parseVocabulary,
  vocabularyPath,
  writeVocabulary,
} from '../src/core/vocabulary.ts';
import { getTarget, TARGET_IDS } from '../src/targets/index.ts';

const DATA_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

const VALID = JSON.stringify({
  field: 'family',
  sourceLang: 'English',
  targetLang: 'French',
  entries: { 'Physically Secure the Environment': 'Securiser physiquement environnement' },
});

test('parseVocabulary accepts a well-formed pack', () => {
  const map = parseVocabulary(VALID, 'test');
  assert.equal(map.field, 'family');
  assert.equal(Object.keys(map.entries).length, 1);
});

test('parseVocabulary rejects a malformed pack', () => {
  assert.throws(() => parseVocabulary('not json', 'test'), /not valid JSON/);
  assert.throws(
    () => parseVocabulary(JSON.stringify({ field: 'x', sourceLang: 'a', targetLang: 'b' }), 'test'),
    /'entries' must be an object/,
  );
  assert.throws(
    () =>
      parseVocabulary(
        JSON.stringify({ field: 'x', sourceLang: 'a', targetLang: 'b', entries: { k: '' } }),
        'test',
      ),
    /must map to a non-empty string/,
  );
});

test('writeVocabulary sorts entries deterministically', () => {
  const dir = mkdtempSync(join(tmpdir(), 'xt-vocab-'));
  try {
    const tmp = join(dir, 'vocab-roundtrip.test.json');
    writeVocabulary(tmp, {
      field: 'f',
      sourceLang: 'English',
      targetLang: 'French',
      entries: { Zebra: 'Zebre', Alpha: 'Alpha' },
    });
    const back = loadVocabulary(tmp);
    assert.deepEqual(Object.keys(back.entries), ['Alpha', 'Zebra']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Drift/coverage guard: every target whose export layout renders a `vocabulary`
// column must ship a committed dictionary that covers every distinct source
// value of that field - otherwise `export` would refuse to publish. Re-run
// `build-vocabulary --field <key>` after the source workbook gains a new value.
for (const id of TARGET_IDS) {
  const { config, dir } = getTarget(id);
  const fields = [
    ...new Set(config.export.columns.filter((c) => c.kind === 'vocabulary').map((c) => c.field)),
  ];
  for (const field of fields) {
    test(`${id}: committed '${field}' vocabulary covers every distinct source value`, () => {
      const map = loadVocabulary(vocabularyPath(dir, field));
      const values = distinctSourceValues(DATA_ROOT, config, field);
      const missing = values.filter((v) => !map.entries[v]);
      assert.deepEqual(missing, [], `missing entries: ${JSON.stringify(missing)}`);
    });
  }
}
