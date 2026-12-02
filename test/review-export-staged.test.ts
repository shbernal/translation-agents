import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { MAX_ROW_HEIGHT, numberToColumn } from '@shbernal/ts-xlsx';
import { resolveRunOutput, type SqliteStore } from 'translation-harness';
import { openStore } from '../src/core/registry.ts';
import { comparisonLabel, exportStagedReviewWorkbook } from '../src/core/review-export-staged.ts';
import { argb, warm } from '../src/core/theme.ts';
import type { TargetConfig } from '../src/core/types.ts';
import { BODY_ROW_HEIGHT_CAP, loadSheet } from '../src/core/xlsx.ts';
import type { RegisteredTarget } from '../src/targets/index.ts';

// A minimal two-field target; both fields are review fields.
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
  },
  promptPath: 'prompts/translate.md',
  validators: [],
  export: { sheet: 'Out', columns: [{ kind: 'identifier', header: 'Identifier' }] },
  review: {
    promptPath: 'prompts/review.md',
    monolingualPromptPath: 'prompts/review-monolingual.md',
    reviewFields: ['name', 'description'],
  },
};

const TARGET: RegisteredTarget = { config: CONFIG, dir: '/unused' };

async function withDir<T>(fn: (dir: string) => T | Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'xt-staged-'));
  try {
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function headerIndex(sheet: ReturnType<typeof loadSheet>, header: string): number {
  for (let col = 1; col <= sheet.columnCount; col++) {
    if (sheet.text(1, col) === header) return col;
  }
  throw new Error(`header not found: ${header}`);
}

/**
 * A completed review run holding given verdicts.
 *
 * The run and its rows go in through `createRun`, which is the API. The
 * verdicts are one raw `UPDATE`, because reaching them properly means running a
 * reviewer and what is under test here is a workbook.
 */
async function seedRun(
  store: SqliteStore,
  runId: string,
  profile: string,
  rows: {
    rowNumber: number;
    identifier: string;
    source: Record<string, string | null>;
    target: Record<string, string | null>;
    outcome: 'pass' | 'change_proposed';
    proposals?: Record<string, string | null>;
  }[],
  options: Record<string, unknown> = {},
): Promise<void> {
  const review = store.review(runId);
  await review.createRun(
    {
      runId,
      provider: null,
      model: null,
      profile,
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
  for (const r of rows)
    update.run(r.outcome, r.proposals ? JSON.stringify(r.proposals) : null, runId, r.rowNumber);
  await review.setRunStatus('completed');
}

test('resolveRunOutput merges non-null proposals over the target snapshot', async () => {
  await withDir(async (dir) => {
    const store = openStore(join(dir, 'r.sqlite3'));
    await seedRun(store, 'run1', 'gpt-5-6-high', [
      {
        rowNumber: 2,
        identifier: 'A-1',
        source: { name: 'Name', description: 'Desc' },
        target: { name: 'Nom', description: 'Description' },
        outcome: 'change_proposed',
        proposals: { name: 'Nom revu', description: null },
      },
      {
        rowNumber: 3,
        identifier: 'A-2',
        source: { name: 'Name', description: 'Desc' },
        target: { name: 'Nom2', description: 'Desc2' },
        outcome: 'pass',
      },
    ]);
    // The library's `resolveRunOutput`, over the library's snapshot. Kept as a
    // test here although neither half is ours any more: this is the exact
    // computation the staged exporter renders as a stage's result, and a
    // consumer that stopped checking it would not notice a change in what the
    // chain means until a deliverable went out.
    const resolved = resolveRunOutput(await store.review('run1').snapshot());
    await store.close();
    // Changed field takes the proposal; null proposal keeps the corpus.
    assert.deepEqual(resolved.get(2), { name: 'Nom revu', description: 'Description' });
    // A pass row is unchanged.
    assert.deepEqual(resolved.get(3), { name: 'Nom2', description: 'Desc2' });
  });
});

test('staged export: final takes the review, diff is empty on a pass, intermediates group', async () => {
  await withDir(async (dir) => {
    const store = openStore(join(dir, 'r.sqlite3'));
    await seedRun(store, 'run1', 'gpt-5-6-high', [
      {
        rowNumber: 2,
        identifier: 'A-1',
        source: { name: 'Name', description: 'Desc' },
        target: { name: 'Nom', description: 'Description' },
        outcome: 'change_proposed',
        proposals: { name: 'Nom revu', description: null },
      },
      {
        rowNumber: 3,
        identifier: 'A-2',
        source: { name: 'Name', description: 'Desc' },
        target: { name: 'Nom2', description: 'Desc2' },
        outcome: 'pass',
      },
    ]);

    const out = join(dir, 'staged.xlsx');
    await exportStagedReviewWorkbook(store.review, TARGET, {
      dataRoot: dir,
      workDir: dir,
      runIds: ['run1'],
      outputPath: out,
    });
    await store.close();

    const sheet = loadSheet(out, 'Out');
    // Comments is the first column; Identifier second.
    assert.equal(sheet.text(1, 1), 'Commentaires');
    assert.equal(sheet.text(1, 2), 'Identifier');

    const finalCol = headerIndex(sheet, 'Name - version finale');
    const reviewCol = headerIndex(sheet, 'Name - revue 1');
    const diffCol = headerIndex(sheet, 'Name - revue 1 diff');
    const corpusCol = headerIndex(sheet, 'Name - corpus');

    // A-1 (row 2) was changed → final + review take the proposal, diff is populated.
    assert.equal(sheet.text(2, finalCol), 'Nom revu');
    assert.equal(sheet.text(2, reviewCol), 'Nom revu');
    assert.ok(sheet.text(2, diffCol));
    // A-2 (row 3) passed → final keeps the corpus and the diff cell is empty.
    assert.equal(sheet.text(3, finalCol), 'Nom2');
    assert.equal(sheet.text(3, diffCol), null);

    // The intermediates (corpus, review, diff) are a hidden outline group; the
    // final column is the collapsed summary; comments/source stay visible.
    for (const col of [corpusCol, reviewCol, diffCol]) {
      const props = sheet.sheet.getColumn(col).properties;
      assert.equal(props?.hidden, true, `column ${col} hidden`);
      assert.equal(props?.outlineLevel, 1, `column ${col} outlineLevel`);
    }
    assert.equal(sheet.sheet.getColumn(finalCol).properties?.collapsed, true);
    assert.notEqual(sheet.sheet.getColumn(1).properties?.hidden, true);

    // The comments column is the one a human types into, so its body cells carry
    // a box border - an empty input cell must look like an input cell.
    const commentsBody = sheet.sheet.getCell('A2');
    assert.ok(commentsBody.border?.top, 'comments body cell has a top edge');
    assert.ok(commentsBody.border?.left, 'comments body cell has a left edge');
    assert.ok(commentsBody.border?.right, 'comments body cell has a right edge');
    assert.ok(commentsBody.border?.bottom, 'comments body cell has a bottom edge');
    // ... and the reference columns beside it do not.
    assert.equal(sheet.sheet.getCell('B2').border?.top, undefined);

    // The tint and the box belong to the data rows, not to the whole axis: a
    // column-level fill renders to the foot of the sheet, ending the workbook in
    // a stripe of colour under the last row.
    assert.ok(sheet.sheet.getCell('A2').fill, 'the comments body cell is tinted');
    assert.equal(sheet.sheet.getColumn(1).properties?.fill, undefined);
    assert.equal(sheet.sheet.getColumn(1).properties?.border, undefined);
    assert.equal(sheet.sheet.rowCount, 3, 'styling created no rows past the data');

    // The filter spans the two data rows; a header-only ref filters nothing.
    assert.equal(sheet.sheet.autoFilter?.ref, `A1:${numberToColumn(sheet.columnCount)}3`);

    // Every row states its own height. A row that states none is left for Excel
    // to auto-fit while painting, which on a sheet of wrapped multi-thousand-
    // character cells it does lazily: whole bands of columns open blank until
    // they are clicked, and laying one band out costs another its layout.
    for (let r = 1; r <= sheet.sheet.rowCount; r++) {
      const height = sheet.sheet.getRow(r).height;
      assert.ok(height, `row ${r} states a height`);
      assert.ok(height <= MAX_ROW_HEIGHT, `row ${r} is within the Excel ceiling`);
    }
  });
});

test('staged export: a huge cell is capped, and a hidden one sets no height', async () => {
  await withDir(async (dir) => {
    const store = openStore(join(dir, 'r.sqlite3'));
    const long = 'mot '.repeat(700); // ~2800 characters, as the real corpus runs
    await seedRun(store, 'run1', 'gpt-5-6-high', [
      // A long value in `description`, which is visible in the final column.
      {
        rowNumber: 2,
        identifier: 'A-1',
        source: { name: 'Name', description: 'Desc' },
        target: { name: 'Nom', description: long },
        outcome: 'pass',
      },
      // Short everywhere the reader can see; the stage columns holding the diff
      // of a rewritten long field are hidden behind the outline group.
      {
        rowNumber: 3,
        identifier: 'A-2',
        source: { name: 'Name', description: 'Desc' },
        target: { name: 'Nom2', description: 'court' },
        outcome: 'pass',
      },
    ]);

    const out = join(dir, 'staged.xlsx');
    await exportStagedReviewWorkbook(store.review, TARGET, {
      dataRoot: dir,
      workDir: dir,
      runIds: ['run1'],
      outputPath: out,
    });
    await store.close();

    const sheet = loadSheet(out, 'Out');
    // The long row is pinned to the cap, not to the ~760pt its text would want.
    assert.equal(sheet.sheet.getRow(2).height, BODY_ROW_HEIGHT_CAP);
    // The short row stays short: the estimate reads the visible columns only.
    assert.ok(
      (sheet.sheet.getRow(3).height ?? 0) < BODY_ROW_HEIGHT_CAP,
      'a row whose visible cells are short is not pinned to the cap',
    );
  });
});

test('staged export: two chained stages, final follows the last stage', async () => {
  await withDir(async (dir) => {
    const store = openStore(join(dir, 'r.sqlite3'));
    // Stage 1: rewrites the name only.
    await seedRun(store, 'run1', 'gpt-5-6-high', [
      {
        rowNumber: 2,
        identifier: 'A-1',
        source: { name: 'Name', description: 'Desc' },
        target: { name: 'Nom', description: 'Desc' },
        outcome: 'change_proposed',
        proposals: { name: 'Nom v1', description: null },
      },
    ]);
    // Stage 2 input is stage 1's resolved output; it rewrites the description only.
    await seedRun(store, 'run2', 'opus-4-8', [
      {
        rowNumber: 2,
        identifier: 'A-1',
        source: { name: 'Name', description: 'Desc' },
        target: { name: 'Nom v1', description: 'Desc' },
        outcome: 'change_proposed',
        proposals: { name: null, description: 'Desc v2' },
      },
    ]);

    const out = join(dir, 'staged2.xlsx');
    await exportStagedReviewWorkbook(store.review, TARGET, {
      dataRoot: dir,
      workDir: dir,
      runIds: ['run1', 'run2'],
      outputPath: out,
    });
    await store.close();

    const sheet = loadSheet(out, 'Out');
    // Final follows the latest (stage 2) resolved value for each field.
    assert.equal(sheet.text(2, headerIndex(sheet, 'Name - version finale')), 'Nom v1');
    assert.equal(sheet.text(2, headerIndex(sheet, 'Desc - version finale')), 'Desc v2');
    // Stage 1 review shows its own output; stage 2's name is unchanged (diff empty),
    // stage 2's description diff is populated.
    assert.equal(sheet.text(2, headerIndex(sheet, 'Name - revue 1')), 'Nom v1');
    assert.equal(sheet.text(2, headerIndex(sheet, 'Name - revue 2 diff')), null);
    assert.ok(sheet.text(2, headerIndex(sheet, 'Desc - revue 2 diff')));
  });
});

test('staged export: a compared translation is red, visible, and diffed against the final', async () => {
  await withDir(async (dir) => {
    const store = openStore(join(dir, 'r.sqlite3'));
    await seedRun(store, 'run1', 'gpt-5-6-high', [
      {
        rowNumber: 2,
        identifier: 'A-1',
        source: { name: 'Name', description: 'Desc' },
        target: { name: 'Nom', description: 'Desc' },
        outcome: 'change_proposed',
        proposals: { name: 'Nom revu', description: null },
      },
      {
        rowNumber: 3,
        identifier: 'A-2',
        source: { name: 'Name', description: 'Desc' },
        target: { name: 'Nom2', description: 'Desc2' },
        outcome: 'pass',
      },
    ]);

    const out = join(dir, 'staged-cmp.xlsx');
    await exportStagedReviewWorkbook(store.review, TARGET, {
      dataRoot: dir,
      workDir: dir,
      runIds: ['run1'],
      outputPath: out,
      comparison: {
        label: comparisonLabel('German'),
        // Keyed by identifier, not row number: the sibling registry numbers its
        // own workbook's rows and only the identifier is shared. A-2 is absent,
        // standing in for a row the other target has not answered.
        values: new Map([['A-1', { name: 'Nom rejeté', description: 'Desc' }]]),
      },
    });
    await store.close();

    const sheet = loadSheet(out, 'Out');
    const rejectedCol = headerIndex(sheet, "Name - traduction via l'allemand (rejetée)");
    const gapCol = headerIndex(sheet, 'Name - écart avec la version finale');
    const finalCol = headerIndex(sheet, 'Name - version finale');

    assert.equal(sheet.text(2, rejectedCol), 'Nom rejeté');
    // An identifier the compared corpus does not carry leaves a blank cell
    // rather than borrowing another row's text.
    assert.equal(sheet.text(3, rejectedCol), null);
    // The final value differs from the rejected one, so the gap column is filled;
    // it is a diff of the two, not of the review chain.
    assert.ok(sheet.text(2, gapCol));
    assert.equal(sheet.text(2, finalCol), 'Nom revu');

    // The comparison is what the workbook is opened for, so it stays out of the
    // collapsed outline group that hides the stage intermediates.
    for (const col of [rejectedCol, gapCol]) {
      const props = sheet.sheet.getColumn(col).properties;
      assert.notEqual(props?.hidden, true, `column ${col} stays visible`);
      assert.notEqual(props?.outlineLevel, 1, `column ${col} is ungrouped`);
    }

    // Red down the body as well as in the header: the warning has to hold
    // wherever in the column the eye lands.
    const ref = numberToColumn(rejectedCol);
    const fillArgb = (cell: string): string | undefined => {
      const fill = sheet.sheet.getCell(cell).fill;
      return fill?.type === 'pattern' ? fill.fgColor?.argb : undefined;
    };
    assert.equal(fillArgb(`${ref}1`), argb(warm.red700));
    assert.equal(fillArgb(`${ref}2`), argb(warm.red50));
    // ... and the tint is bounded to the data rows, not painted down the axis.
    assert.equal(sheet.sheet.getColumn(rejectedCol).properties?.fill, undefined);
    assert.equal(sheet.sheet.rowCount, 3);
  });
});

test('staged export: headers name the stage, never the model behind it', async () => {
  await withDir(async (dir) => {
    const store = openStore(join(dir, 'r.sqlite3'));
    await seedRun(
      store,
      'run1',
      'gpt-5-6-high',
      [
        {
          rowNumber: 2,
          identifier: 'A-1',
          source: { name: 'Name', description: 'Desc' },
          target: { name: 'Nom', description: 'Desc' },
          outcome: 'pass',
        },
      ],
      // Deliberately the *old* spelling, which is what the runs already in
      // `data/work/` carry: this project recorded `monolingual` before the flag
      // became the job's `showSource`. A workbook exported from one of them
      // should not lose a header it used to have, so both are read.
      { monolingual: false },
    );
    await store.review('run1').bindProvider({
      provider: 'codex',
      model: 'gpt-5.6-sol',
      reasoningEffort: null,
    });

    const out = join(dir, 'staged3.xlsx');
    const result = await exportStagedReviewWorkbook(store.review, TARGET, {
      dataRoot: dir,
      workDir: dir,
      runIds: ['run1'],
      outputPath: out,
    });
    await store.close();

    // The kind of pass reaches the header; the model does not.
    const sheet = loadSheet(out, 'Out');
    assert.equal(headerIndex(sheet, 'Name - revue 1 (bilingue)') > 0, true);
    for (let col = 1; col <= sheet.columnCount; col++) {
      const header = sheet.text(1, col) ?? '';
      for (const secret of ['gpt', 'opus', 'claude', 'codex', 'sonnet']) {
        assert.ok(!header.toLowerCase().includes(secret), `header ${header} names a model`);
      }
    }
    // It is not lost, though: the caller gets it back for the CLI to print.
    assert.deepEqual(result.stages, [
      {
        position: 1,
        label: 'revue 1 (bilingue)',
        runId: 'run1',
        provider: 'codex',
        model: 'gpt-5.6-sol',
        reviewerProfile: 'gpt-5-6-high',
      },
    ]);
  });
});
