// The combined render: one source, every destination beside it.
//
// Rendered from the two real NIS2 NL targets, because they are the pair the
// deliverable exists for and both source workbooks are committed. The corpora
// are ingested but untranslated here - what is under test is a layout and a
// join, and that the joined cells are the per-target exports' own cells, which
// is checked against those exports below rather than against fixed strings.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { encodeAddress, MAX_ROW_HEIGHT } from '@shbernal/ts-xlsx';
import { exportWorkbook } from '../src/core/export.ts';
import { combinedColumns, exportCombinedWorkbook } from '../src/core/export-combined.ts';
import { toRecords } from '../src/core/harness-adapter.ts';
import { ingestSource } from '../src/core/ingest.ts';
import { openStore } from '../src/core/registry.ts';
import type { ExportColumn, SourceLang, TargetConfig } from '../src/core/types.ts';
import { loadSheet } from '../src/core/xlsx.ts';
import { getTarget } from '../src/targets/index.ts';

const DATA_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

const en = getTarget('nis2-nl-en');
const fr = getTarget('nis2-nl-fr');

type Sheet = ReturnType<typeof loadSheet>;

/** The 1-based column a header sits in, or null when the sheet has no such
 *  column - which is the answer for a header the combined sheet drops. */
function headerIndex(sheet: Sheet, header: string): number | null {
  for (let col = 1; col <= sheet.columnCount; col++) {
    if (sheet.text(1, col) === header) return col;
  }
  return null;
}

/** The combined render of both targets, and each target's own publication
 *  workbook over the same ingested corpus. */
async function renders<T>(fn: (combined: Sheet, plainEn: Sheet, plainFr: Sheet) => T): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'xt-combined-'));
  try {
    const stores = [];
    for (const target of [en, fr]) {
      const store = openStore(join(dir, `${target.config.id}.sqlite3`), { pathBase: dir });
      await store.initialize(toRecords(ingestSource(DATA_ROOT, target.config)));
      stores.push(store);
    }
    const [enStore, frStore] = stores;
    const shared = { dataRoot: DATA_ROOT, allowPartial: true };
    const combined = join(dir, 'combined.xlsx');
    const plainEn = join(dir, 'en.xlsx');
    const plainFr = join(dir, 'fr.xlsx');
    exportCombinedWorkbook(
      [
        { target: en.config, db: enStore!.db, targetDir: en.dir },
        { target: fr.config, db: frStore!.db, targetDir: fr.dir },
      ],
      { ...shared, outputPath: combined },
    );
    exportWorkbook(enStore!.db, en.config, { ...shared, outputPath: plainEn, targetDir: en.dir });
    exportWorkbook(frStore!.db, fr.config, { ...shared, outputPath: plainFr, targetDir: fr.dir });
    for (const store of stores) await store.close();
    return fn(
      loadSheet(combined, en.config.export.sheet),
      loadSheet(plainEn, en.config.export.sheet),
      loadSheet(plainFr, fr.config.export.sheet),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('each source column is followed by every destination reading of it', async () => {
  await renders((combined) => {
    const headers = [];
    for (let col = 1; col <= combined.columnCount; col++) headers.push(combined.text(1, col));
    // The Dutch, then the English, then the French, all the way across: the
    // point of the sheet is that a reader comparing the two renderings of one
    // provision never has to scroll away from its source.
    assert.deepEqual(headers, [
      // The reader's own column, headed in the language the primary publishes.
      'Comments',
      'Reference',
      'NIS2 ID',
      'Hoofdstuk',
      'Chapter - EN',
      'Chapitre - FR',
      'Paragraaf',
      'Section - EN',
      'Section - FR',
      'Artikel',
      'Article - EN',
      'Article - FR',
      'Eigen tekst',
      'Provision text - EN',
      'Texte de la disposition - FR',
      'Aanhef',
      'Lead-in - EN',
      'Phrase d’introduction - FR',
      'Tekst (nested)',
      'Full text - EN',
      'Texte complet - FR',
    ]);
  });
});

test('every joined cell is the cell that target publishes on its own', async () => {
  await renders((combined, plainEn, plainFr) => {
    assert.equal(combined.rowCount, plainEn.rowCount);
    assert.equal(combined.rowCount, plainFr.rowCount);
    for (const [plain, config] of [
      [plainEn, en.config],
      [plainFr, fr.config],
    ] as const) {
      config.export.columns.forEach((column, i) => {
        const col = headerIndex(combined, column.header);
        if (col === null) {
          // The only columns the combined sheet drops are the second target's
          // identifier and source, because the primary already states them.
          assert.ok(
            column.kind === 'identifier' || column.kind === 'source',
            `${config.id} column ${column.header} is missing from the combined sheet`,
          );
          return;
        }
        for (let row = 1; row <= plain.rowCount; row++)
          assert.equal(
            combined.text(row, col),
            plain.text(row, i + 1),
            `${config.id} ${column.header} at row ${row}`,
          );
      });
    }
  });
});

test('each destination carries a colour of its own, header and body', async () => {
  await renders((combined) => {
    const at = (header: string, row: number) =>
      combined.sheet.getCell(encodeAddress(headerIndex(combined, header)!, row));

    // The question this sheet puts to a reader is not "is this a translation"
    // but "which language is this", so the two destinations cannot share the
    // green `ROLE.target` gives a single-destination export.
    for (const [dutch, english, french] of [
      ['Hoofdstuk', 'Chapter - EN', 'Chapitre - FR'],
      ['Tekst (nested)', 'Full text - EN', 'Texte complet - FR'],
    ] as const) {
      assert.notDeepEqual(at(english, 1).fill, at(french, 1).fill, `${english} vs ${french}`);
      assert.notDeepEqual(at(english, 1).fill, at(dutch, 1).fill, `${english} vs ${dutch}`);
      assert.notDeepEqual(at(french, 1).fill, at(dutch, 1).fill, `${french} vs ${dutch}`);
    }

    // And it holds where the eye actually lands, a long way down a 70-character
    // column, which a header alone cannot do. The source stays untinted: white
    // is what was received, each colour is one destination's answer to it.
    const body = 2;
    assert.ok(at('Full text - EN', body).fill, 'the English body is tinted');
    assert.ok(at('Texte complet - FR', body).fill, 'the French body is tinted');
    assert.notDeepEqual(at('Full text - EN', body).fill, at('Texte complet - FR', body).fill);
    assert.equal(at('Tekst (nested)', body).fill, undefined, 'the Dutch body is untinted');

    // The same language is the same colour in every column it answers.
    assert.deepEqual(at('Full text - EN', 1).fill, at('Chapter - EN', 1).fill);
    assert.deepEqual(at('Texte complet - FR', 1).fill, at('Chapitre - FR', 1).fill);
  });
});

test('the atoms collapse and the three full-text columns are what is left', async () => {
  await renders((combined) => {
    // One run: each source atom and every destination's reading of it. It is a
    // property of the combined list, not of either layout - the two targets'
    // intermediate columns are interleaved here.
    for (const header of [
      'Eigen tekst',
      'Provision text - EN',
      'Texte de la disposition - FR',
      'Aanhef',
      'Lead-in - EN',
      'Phrase d’introduction - FR',
    ]) {
      const props = combined.sheet.getColumn(headerIndex(combined, header)!).properties;
      assert.equal(props?.hidden, true, `${header} is hidden`);
      assert.equal(props?.outlineLevel, 1, `${header} is in the group`);
    }

    // The toggle sits on the first column after the run, and what the file opens
    // on is the document: the Dutch of a provision and both readings of it.
    assert.equal(
      combined.sheet.getColumn(headerIndex(combined, 'Tekst (nested)')!).properties?.collapsed,
      true,
    );
    for (const header of [
      'Comments',
      'Reference',
      'Chapter - EN',
      'Chapitre - FR',
      'Tekst (nested)',
      'Full text - EN',
      'Texte complet - FR',
    ]) {
      const props = combined.sheet.getColumn(headerIndex(combined, header)!).properties;
      assert.notEqual(props?.hidden, true, `${header} stays visible`);
      assert.notEqual(props?.outlineLevel, 1, `${header} is ungrouped`);
    }
  });
});

test('the comments column reads as an input cell, and nothing is frozen', async () => {
  await renders((combined) => {
    const cell = combined.sheet.getCell('A2');
    assert.equal(cell.value, null, 'the comments column ships empty');
    for (const edge of ['top', 'left', 'right', 'bottom'] as const)
      assert.ok(cell.border?.[edge], `the comments body cell has a ${edge} edge`);
    assert.ok(cell.fill, 'the comments body cell is tinted');
    // Painted over the data rows, never onto the column handle, which Excel
    // would render to the foot of the sheet.
    assert.equal(combined.sheet.getColumn(1).properties?.fill, undefined);

    // No frozen pane, as in the other two renders: a pinned header fights the
    // tall wrapped cells these sheets are made of, since a reader who scrolls a
    // 300-pixel row into view loses it again to the header.
    assert.notEqual(combined.sheet.view.state, 'frozen');

    for (let row = 1; row <= combined.sheet.rowCount; row++) {
      const height = combined.sheet.getRow(row).height;
      assert.ok(height, `row ${row} states a height`);
      assert.ok(height <= MAX_ROW_HEIGHT, `row ${row} is within the Excel ceiling`);
    }
  });
});

/** A layout, and only what `combinedColumns` reads of a target: the rest of a
 *  `TargetConfig` is a prompt, a registry and a lifecycle, none of which a
 *  layout check touches. */
function target(id: string, sourceLang: SourceLang, columns: ExportColumn[]): TargetConfig {
  return { id, sourceLang, export: { sheet: id, columns } } as unknown as TargetConfig;
}

const DUTCH_SOURCE: ExportColumn[] = [
  { kind: 'identifier', header: 'Reference' },
  { kind: 'source', field: 'stem', header: 'Aanhef' },
];

test('a destination column with no source column to sit beside is refused', () => {
  const primary = target('a', 'Dutch', [
    ...DUTCH_SOURCE,
    { kind: 'target', field: 'stem', header: 'Lead-in - EN' },
  ]);
  const second = target('b', 'Dutch', [
    ...DUTCH_SOURCE,
    { kind: 'target', field: 'stem', header: 'Phrase - FR' },
    { kind: 'target', field: 'title', header: 'Titre - FR' },
  ]);
  assert.throws(() => combinedColumns([primary, second]), /nowhere to go/);
});

test('two targets that would head a column the same are refused', () => {
  const columns: ExportColumn[] = [
    ...DUTCH_SOURCE,
    { kind: 'target', field: 'stem', header: 'Lead-in' },
  ];
  assert.throws(
    () => combinedColumns([target('a', 'Dutch', columns), target('b', 'Dutch', columns)]),
    /each target's layout has to name its own language/,
  );
});

test('targets that do not read the same source are refused', () => {
  const columns: ExportColumn[] = [
    ...DUTCH_SOURCE,
    { kind: 'target', field: 'stem', header: 'Lead-in - EN' },
  ];
  assert.throws(
    () =>
      combinedColumns([
        target('a', 'Dutch', columns),
        target('b', 'German', [
          ...DUTCH_SOURCE,
          { kind: 'target', field: 'stem', header: 'Phrase - FR' },
        ]),
      ]),
    /have to read the same source/,
  );
  assert.throws(
    () =>
      combinedColumns([
        target('a', 'Dutch', columns),
        target('b', 'Dutch', [
          { kind: 'identifier', header: 'Référence' },
          { kind: 'source', field: 'preamble', header: 'Eigen tekst' },
          { kind: 'target', field: 'preamble', header: 'Texte - FR' },
        ]),
      ]),
    /agree on what it is/,
  );
});

test('one target is not a combined workbook', () => {
  assert.throws(() => combinedColumns([en.config]), /at least two targets/);
  assert.throws(() => combinedColumns([en.config, en.config]), /cannot appear twice/);
});

// The join is over the fields the sheet renders, not over every field the
// registry holds. NIS2 NL is exactly the corpus that makes the difference
// matter: each row carries its own and its ancestors' lead-ins already in the
// destination language, so `ownStemT` and `ancestorsT` differ between the two
// targets *by construction*. Comparing them refused every join this render
// exists to perform, which is what the two real corpora below would do again.
test('destination-language working fields do not defeat the join', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'xt-combined-fields-'));
  try {
    const stores: ReturnType<typeof openStore>[] = [];
    for (const target of [en, fr]) {
      const store = openStore(join(dir, `${target.config.id}.sqlite3`), { pathBase: dir });
      await store.initialize(toRecords(ingestSource(DATA_ROOT, target.config)));
      stores.push(store);
    }
    const [enStore, frStore] = stores;

    // The premise: the two ingested corpora really do disagree here, so the
    // check below is not passing for want of anything to find.
    const lead = (db: DatabaseSync) =>
      (
        db.prepare('SELECT source_json FROM items ORDER BY row_number').all() as unknown as {
          source_json: string;
        }[]
      ).map((r) => JSON.parse(r.source_json).ancestorsT ?? null);
    assert.notDeepEqual(lead(enStore!.db), lead(frStore!.db));

    exportCombinedWorkbook(
      [
        { target: en.config, db: enStore!.db, targetDir: en.dir },
        { target: fr.config, db: frStore!.db, targetDir: fr.dir },
      ],
      { dataRoot: DATA_ROOT, allowPartial: true, outputPath: join(dir, 'combined.xlsx') },
    );
    for (const store of stores) await store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
