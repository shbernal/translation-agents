// The external-review render: the publication workbook plus a comments column
// and a collapsed outline group over the working columns.
//
// Rendered from the real Cyber Essentials corpus, because that is the target the
// layout flag exists for and its source workbook is committed. The corpus is
// ingested but untranslated here - what is under test is a layout, and the
// values it carries are `export.ts`'s, checked where the two renders are
// compared below.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MAX_ROW_HEIGHT } from '@shbernal/ts-xlsx';
import { commentsHeader, exportWorkbook } from '../src/core/export.ts';
import { exportExternalReviewWorkbook } from '../src/core/export-external.ts';
import { toRecords } from '../src/core/harness-adapter.ts';
import { ingestSource } from '../src/core/ingest.ts';
import { openStore } from '../src/core/registry.ts';
import { loadSheet } from '../src/core/xlsx.ts';
import { getTarget, TARGET_IDS } from '../src/targets/index.ts';

const DATA_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

const target = getTarget('cyber-essentials');
const { config } = target;

/** The 1-based column a header sits in, or a failure naming the header. */
function headerIndex(sheet: ReturnType<typeof loadSheet>, header: string): number {
  for (let col = 1; col <= sheet.columnCount; col++) {
    if (sheet.text(1, col) === header) return col;
  }
  throw new Error(`header not found: ${header}`);
}

/** Both renders of the same ingested corpus, as loaded sheets. */
async function bothRenders<T>(
  fn: (external: ReturnType<typeof loadSheet>, plain: ReturnType<typeof loadSheet>) => T,
): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'xt-external-'));
  try {
    const store = openStore(join(dir, 'registry.sqlite3'), { pathBase: dir });
    await store.initialize(toRecords(ingestSource(DATA_ROOT, config)));
    const options = {
      dataRoot: DATA_ROOT,
      allowPartial: true,
      targetDir: target.dir,
    };
    const external = join(dir, 'external.xlsx');
    const plain = join(dir, 'plain.xlsx');
    exportExternalReviewWorkbook(store.db, config, { ...options, outputPath: external });
    exportWorkbook(store.db, config, { ...options, outputPath: plain });
    await store.close();
    return fn(loadSheet(external, config.export.sheet), loadSheet(plain, config.export.sheet));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the external render is the publication layout, shifted one column right', async () => {
  await bothRenders((external, plain) => {
    assert.equal(external.text(1, 1), 'Commentaires');
    assert.equal(external.columnCount, plain.columnCount + 1);
    assert.equal(external.rowCount, plain.rowCount);
    for (let col = 1; col <= plain.columnCount; col++) {
      assert.equal(external.text(1, col + 1), plain.text(1, col), `header of column ${col}`);
      // Same corpus, same cells: the two deliverables differ in how a column is
      // laid out, never in what it says.
      for (let row = 2; row <= plain.rowCount; row++)
        assert.equal(external.text(row, col + 1), plain.text(row, col), `r${row}c${col}`);
    }
  });
});

test('the working columns are a collapsed outline group; the deliverable is not', async () => {
  await bothRenders((external, plain) => {
    const intermediates = config.export.columns.filter((c) => c.intermediate).map((c) => c.header);
    assert.deepEqual(intermediates, [
      'Requirement text',
      'Texte de l’exigence - FR',
      'Lead-in',
      'Phrase d’introduction - FR',
    ]);

    for (const header of intermediates) {
      const props = external.sheet.getColumn(headerIndex(external, header)).properties;
      assert.equal(props?.hidden, true, `${header} is hidden`);
      assert.equal(props?.outlineLevel, 1, `${header} is in the group`);
    }

    // The toggle sits on the first column after the run - the composed English
    // text - and the columns a reader opens the file for stay visible.
    const summary = external.sheet.getColumn(headerIndex(external, 'Text (nested)'));
    assert.equal(summary.properties?.collapsed, true);
    for (const header of ['Commentaires', 'Référence', 'Text (nested)', 'Texte complet - FR']) {
      const props = external.sheet.getColumn(headerIndex(external, header)).properties;
      assert.notEqual(props?.hidden, true, `${header} stays visible`);
      assert.notEqual(props?.outlineLevel, 1, `${header} is ungrouped`);
    }

    // The flag is the external render's alone: the published workbook shows
    // every column plainly, which is what makes it the document.
    for (let col = 1; col <= plain.columnCount; col++) {
      const props = plain.sheet.getColumn(col).properties;
      assert.notEqual(props?.hidden, true, `published column ${col} is visible`);
      assert.notEqual(props?.outlineLevel, 1, `published column ${col} is ungrouped`);
    }
  });
});

test('the comments column reads as an input cell, and every row states a height', async () => {
  await bothRenders((external) => {
    // An empty input cell must still look like one: the tint and the box are
    // painted over the data rows, never onto the column handle, which Excel
    // would render to the foot of the sheet.
    const comments = external.sheet.getCell('A2');
    assert.equal(comments.value, null, 'the comments column ships empty');
    for (const edge of ['top', 'left', 'right', 'bottom'] as const)
      assert.ok(comments.border?.[edge], `the comments body cell has a ${edge} edge`);
    assert.ok(comments.fill, 'the comments body cell is tinted');
    assert.equal(external.sheet.getColumn(1).properties?.fill, undefined);
    assert.equal(external.sheet.getColumn(1).properties?.border, undefined);
    // The reference column beside it carries no box.
    assert.equal(external.sheet.getCell('B2').border?.top, undefined);

    for (let row = 1; row <= external.sheet.rowCount; row++) {
      const height = external.sheet.getRow(row).height;
      assert.ok(height, `row ${row} states a height`);
      assert.ok(height <= MAX_ROW_HEIGHT, `row ${row} is within the Excel ceiling`);
    }
  });
});

// The one column no layout heads, so the header is chosen by the language the
// target publishes rather than read off the layout. Cyber Essentials publishes
// French and gets `Commentaires`, above; `nis2-nl-en` is the target that would
// otherwise have been handed a French header on an English sheet.
test('the comments column is headed in the language the target publishes', () => {
  assert.equal(commentsHeader('French'), 'Commentaires');
  assert.equal(commentsHeader('English'), 'Comments');
  // French is the fallback because it is what every other deliverable here is
  // written in, and a target publishing a language nobody has worded a header
  // for should get one of the two rather than a blank.
  assert.equal(commentsHeader('Spanish'), 'Commentaires');
});

// A drift guard over every target, not only the one that uses the flag today: an
// Excel outline group is contiguous and its toggle lives on the column to the
// right of the run, so a layout that marks a scattered set - or that ends on an
// intermediate - describes a group Excel cannot draw.
for (const id of TARGET_IDS) {
  const { config: layout } = getTarget(id);
  const columns = layout.export.columns;
  if (!columns.some((c) => c.intermediate)) continue;
  test(`${id}: the intermediate columns are one run, with a column after it`, () => {
    const marked = columns.flatMap((c, i) => (c.intermediate ? [i] : []));
    const first = marked[0]!;
    assert.deepEqual(
      marked,
      marked.map((_, n) => first + n),
      'the marked columns must be adjacent',
    );
    assert.ok(
      marked[marked.length - 1]! < columns.length - 1,
      'a column must follow the run to carry the group toggle',
    );
  });
}
