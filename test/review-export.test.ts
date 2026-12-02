import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { numberToColumn } from '@shbernal/ts-xlsx';
import type { Fields, ReviewVerdict, SqliteStore } from 'translation-harness';
import { toRecords } from '../src/core/harness-adapter.ts';
import { ingestSource } from '../src/core/ingest.ts';
import { openStore } from '../src/core/registry.ts';
import {
  DECISION_CORPUS,
  DECISION_CUSTOM,
  DECISION_OPTIONS,
  DECISION_PROPOSAL,
  exportReviewWorkbook,
} from '../src/core/review-export.ts';
import { finalizeReview } from '../src/core/review-finalize.ts';
import type { TargetConfig } from '../src/core/types.ts';
import { loadSheet, saveWorkbook, Workbook } from '../src/core/xlsx.ts';
import type { RegisteredTarget } from '../src/targets/index.ts';

// A minimal two-field target: source columns 1..5 are identifier, name_en,
// name_fr, desc_en, desc_fr; both French columns are pre-translated so the
// corpus seeds `succeeded` with no model calls.
const CONFIG: TargetConfig = {
  id: 't',
  title: 'Test target',
  sourceLang: 'English',
  targetLang: 'French',
  source: {
    workbook: 'src.xlsx',
    sheet: 'Src',
    headerRow: 1,
    identifierColumn: 1,
    fields: [
      { key: 'name', label: 'Name', sourceColumn: 2, translate: true, required: true },
      { key: 'description', label: 'Desc', sourceColumn: 4, translate: true, required: false },
    ],
    preTranslated: { name: 3, description: 5 },
  },
  promptPath: 'prompts/translate.md',
  validators: [],
  export: {
    sheet: 'Out',
    columns: [
      { kind: 'identifier', header: 'Identifier', width: 18 },
      { kind: 'target', field: 'name', header: 'Nom FR', width: 40 },
      { kind: 'target', field: 'description', header: 'Desc FR', width: 40 },
    ],
  },
  review: { promptPath: 'prompts/review.md', reviewFields: ['name', 'description'] },
};

const TARGET: RegisteredTarget = { config: CONFIG, dir: '/unused' };

async function withDir<T>(fn: (dir: string) => T | Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'xt-review-'));
  try {
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

interface SeedRow {
  rowNumber: number;
  identifier: string;
  source: Fields;
  target: Fields;
  outcome?: ReviewVerdict;
  proposals?: Fields;
}

/**
 * A completed review run holding given verdicts.
 *
 * The run and its rows go in through `createRun`, which is the API - the run id
 * is the caller's here rather than derived, because what is under test is the
 * workbook and not the derivation. The verdicts are one raw `UPDATE`: reaching
 * them properly means running a reviewer, and a fixture that has to invoke a
 * model to set up a spreadsheet test is a fixture nobody will keep.
 */
async function seedRun(
  store: SqliteStore,
  runId: string,
  rows: SeedRow[],
  options: Record<string, unknown> = {},
): Promise<void> {
  const review = store.review(runId);
  await review.createRun(
    {
      runId,
      provider: null,
      model: null,
      profile: null,
      reasoningEffort: null,
      options,
      inputs: { snapshot: 'cs', schema: 's' },
      baseRunId: null,
    },
    rows.map((r) => ({
      rowNumber: r.rowNumber,
      identifier: r.identifier,
      inputHash: 'h',
      sourceHash: 'sh',
      targetHash: 'th',
      evidenceHash: 'eh',
      source: r.source,
      target: r.target,
    })),
  );
  const update = store.db.prepare(
    'UPDATE review_items SET outcome = ?, proposals_json = ? WHERE review_run_id = ? AND row_number = ?',
  );
  for (const r of rows) {
    if (!r.outcome) continue;
    update.run(r.outcome, r.proposals ? JSON.stringify(r.proposals) : null, runId, r.rowNumber);
  }
  await review.setRunStatus('completed');
}

/** Column index (1-based) of a header in a loaded sheet's first row. */
function headerIndex(sheet: ReturnType<typeof loadSheet>, header: string): number {
  for (let col = 1; col <= sheet.columnCount; col++) {
    if (sheet.text(1, col) === header) return col;
  }
  throw new Error(`header not found: ${header}`);
}

test('review-export adds a decision dropdown that defaults to corpus vs. proposition', async () => {
  await withDir(async (dir) => {
    // A review run is a snapshot; no corpus rows are needed for this path.
    const store = openStore(join(dir, 'r.sqlite3'));
    const src = { name: 'Name', description: 'Desc' };
    const tgt = { name: 'Nom', description: 'Description' };
    await seedRun(store, 'run1', [
      {
        rowNumber: 2,
        identifier: 'A-1',
        source: src,
        target: tgt,
        outcome: 'change_proposed',
        proposals: { name: 'Nom revu', description: null },
      },
      { rowNumber: 3, identifier: 'A-2', source: src, target: tgt, outcome: 'pass' },
    ]);

    const out = join(dir, 'review.xlsx');
    await exportReviewWorkbook(store.review, TARGET, {
      dataRoot: dir,
      workDir: dir,
      runIds: ['run1'],
      outputPath: out,
    });
    await store.close();

    const sheet = loadSheet(out, 'Out');
    const decisionCol = headerIndex(sheet, 'Name - décision');
    // Row 2 was changed → defaults to the proposition; row 3 passed → corpus.
    assert.equal(sheet.text(2, decisionCol), DECISION_PROPOSAL);
    assert.equal(sheet.text(3, decisionCol), DECISION_CORPUS);
    // A custom-translation column exists and starts blank.
    assert.equal(sheet.text(2, headerIndex(sheet, 'Name - traduction personnalisée')), null);

    // The filter spans the data, not just the header - a header-only ref
    // filters nothing (rows 2-3 here, so the last row is 3).
    assert.equal(
      sheet.sheet.autoFilter?.ref,
      `A1:${numberToColumn(sheet.columnCount)}3`,
      'autoFilter covers the data rows',
    );

    // The decision column carries a list validation over its data range.
    const validations = sheet.sheet.dataValidations;
    assert.ok(validations.length >= 1, 'at least one dropdown');
    const rule = validations[0]!.rule;
    assert.equal(rule.type, 'list');
    assert.equal(rule.formulae?.[0], `"${DECISION_OPTIONS.join(',')}"`);
  });
});

test('an empty proposal defaults to the corpus, as nothing proposed', async () => {
  await withDir(async (dir) => {
    // The shape harness#1 was about: a reviewer that emits `''` for a field it
    // kept. The library reads that as nothing proposed, and this sheet has to
    // agree - a dropdown pre-set to Option 2 against a blank proposition column
    // is an offer the finalizer refuses.
    const store = openStore(join(dir, 'r.sqlite3'));
    const src = { name: 'Name', description: 'Desc' };
    const tgt = { name: 'Nom', description: 'Description' };
    await seedRun(store, 'run1', [
      {
        rowNumber: 2,
        identifier: 'A-1',
        source: src,
        target: tgt,
        outcome: 'change_proposed',
        proposals: { name: '', description: 'Description revue' },
      },
    ]);

    const out = join(dir, 'review.xlsx');
    await exportReviewWorkbook(store.review, TARGET, {
      dataRoot: dir,
      workDir: dir,
      runIds: ['run1'],
      outputPath: out,
    });
    await store.close();

    const sheet = loadSheet(out, 'Out');
    // The emptied field keeps the corpus; its neighbour, proposed for real on
    // the same row, still defaults to the proposition.
    assert.equal(sheet.text(2, headerIndex(sheet, 'Name - décision')), DECISION_CORPUS);
    assert.equal(sheet.text(2, headerIndex(sheet, 'Desc - décision')), DECISION_PROPOSAL);
    assert.equal(sheet.text(2, headerIndex(sheet, 'Name - proposition')), null);
  });
});

test('review-finalize applies per-field decisions into the published workbook', async () => {
  await withDir(async (dir) => {
    // Build the source workbook and seed the registry from it.
    const srcWb = new Workbook();
    const s = srcWb.addWorksheet('Src');
    s.addRow(['Identifier', 'name_en', 'name_fr', 'desc_en', 'desc_fr']);
    s.addRow(['A-1', 'Name1', 'Nom actuel 1', 'Desc1', 'Desc actuel 1']);
    s.addRow(['A-2', 'Name2', 'Nom actuel 2', 'Desc2', 'Desc actuel 2']);
    s.addRow(['A-3', 'Name3', 'Nom actuel 3', 'Desc3', 'Desc actuel 3']);
    saveWorkbook(srcWb, join(dir, 'source', 't', 'src.xlsx'));

    const store = openStore(join(dir, 'r.sqlite3'));
    const db = store.db;
    await store.initialize(toRecords(ingestSource(dir, CONFIG)));

    // Author the hand-validated review workbook.
    const revWb = new Workbook();
    const r = revWb.addWorksheet('Out');
    r.addRow([
      'Identifier',
      'Name - corpus',
      'Name - proposition',
      'Name - décision',
      'Name - traduction personnalisée',
      'Desc - corpus',
      'Desc - proposition',
      'Desc - décision',
      'Desc - traduction personnalisée',
    ]);
    // A-1: take the reviewer's name; keep the corpus description.
    r.addRow([
      'A-1',
      'Nom actuel 1',
      'Nom revu 1',
      DECISION_PROPOSAL,
      '',
      'Desc actuel 1',
      '',
      DECISION_CORPUS,
      '',
    ]);
    // A-2: custom name; take the reviewer's description.
    r.addRow([
      'A-2',
      'Nom actuel 2',
      '',
      DECISION_CUSTOM,
      'Nom perso 2',
      'Desc actuel 2',
      'Desc revue 2',
      DECISION_PROPOSAL,
      '',
    ]);
    // A-3: keep everything.
    r.addRow([
      'A-3',
      'Nom actuel 3',
      '',
      DECISION_CORPUS,
      '',
      'Desc actuel 3',
      '',
      DECISION_CORPUS,
      '',
    ]);
    const reviewedPath = join(dir, 'reviewed.xlsx');
    saveWorkbook(revWb, reviewedPath);

    const finalPath = join(dir, 'final.xlsx');
    const result = finalizeReview(db, TARGET, {
      dataRoot: dir,
      inputPath: reviewedPath,
      outputPath: finalPath,
    });
    db.close();

    assert.equal(result.rows, 3);
    assert.deepEqual(result.warnings, []);
    assert.deepEqual(result.decisions, {
      [DECISION_CORPUS]: 3, // A-1 desc, A-3 name, A-3 desc
      [DECISION_PROPOSAL]: 2, // A-1 name, A-2 desc
      [DECISION_CUSTOM]: 1, // A-2 name
    });

    const out = loadSheet(finalPath, 'Out');
    const byId = new Map<string, { name: string | null; desc: string | null }>();
    for (let row = 2; row <= out.rowCount; row++) {
      const id = out.text(row, 1);
      if (id) byId.set(id, { name: out.text(row, 2), desc: out.text(row, 3) });
    }
    assert.deepEqual(byId.get('A-1'), { name: 'Nom revu 1', desc: 'Desc actuel 1' });
    assert.deepEqual(byId.get('A-2'), { name: 'Nom perso 2', desc: 'Desc revue 2' });
    assert.deepEqual(byId.get('A-3'), { name: 'Nom actuel 3', desc: 'Desc actuel 3' });
    // The published workbook filters its three data rows, not the header alone.
    assert.equal(out.sheet.autoFilter?.ref, `A1:${numberToColumn(out.columnCount)}4`);
  });
});

test('review-finalize warns when a chosen source is empty and keeps the corpus', async () => {
  await withDir(async (dir) => {
    const srcWb = new Workbook();
    const s = srcWb.addWorksheet('Src');
    s.addRow(['Identifier', 'name_en', 'name_fr', 'desc_en', 'desc_fr']);
    s.addRow(['A-1', 'Name1', 'Nom actuel 1', 'Desc1', 'Desc actuel 1']);
    saveWorkbook(srcWb, join(dir, 'source', 't', 'src.xlsx'));

    const store = openStore(join(dir, 'r.sqlite3'));
    const db = store.db;
    await store.initialize(toRecords(ingestSource(dir, CONFIG)));

    const revWb = new Workbook();
    const rr = revWb.addWorksheet('Out');
    rr.addRow([
      'Identifier',
      'Name - corpus',
      'Name - proposition',
      'Name - décision',
      'Name - traduction personnalisée',
      'Desc - corpus',
      'Desc - proposition',
      'Desc - décision',
      'Desc - traduction personnalisée',
    ]);
    // Option 3 chosen but the custom cell is empty → warn and keep the corpus.
    rr.addRow([
      'A-1',
      'Nom actuel 1',
      '',
      DECISION_CUSTOM,
      '',
      'Desc actuel 1',
      '',
      DECISION_CORPUS,
      '',
    ]);
    const reviewedPath = join(dir, 'reviewed.xlsx');
    saveWorkbook(revWb, reviewedPath);

    const result = finalizeReview(db, TARGET, {
      dataRoot: dir,
      inputPath: reviewedPath,
      outputPath: join(dir, 'final.xlsx'),
    });
    db.close();

    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0]!, /'custom' chosen but no rewrite was supplied/);
    const out = loadSheet(join(dir, 'final.xlsx'), 'Out');
    assert.equal(out.text(2, 2), 'Nom actuel 1');
  });
});
