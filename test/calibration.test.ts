import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { selectPilot } from '../src/core/calibration.ts';
import type { TargetConfig } from '../src/core/types.ts';
import type { RegisteredTarget } from '../src/targets/index.ts';

const RUN = 'run-1';

/** `selectPilot` reads `review_items` and nothing else, so the fixture builds
 * that table directly rather than driving a whole target through review-init. */
function withRun<T>(
  rows: { identifier: string; type: string; outcome?: string }[],
  fn: (db: DatabaseSync, target: RegisteredTarget) => T,
): T {
  const dir = mkdtempSync(join(tmpdir(), 'xt-calibration-'));
  const db = new DatabaseSync(join(dir, 'r.sqlite3'));
  try {
    db.exec(`CREATE TABLE review_items (
      review_run_id TEXT NOT NULL, row_number INTEGER NOT NULL, identifier TEXT NOT NULL,
      source_json TEXT NOT NULL, outcome TEXT NOT NULL DEFAULT 'pending')`);
    const insert = db.prepare(
      'INSERT INTO review_items (review_run_id, row_number, identifier, source_json, outcome) VALUES (?, ?, ?, ?, ?)',
    );
    rows.forEach((r, i) => {
      insert.run(
        RUN,
        i + 1,
        r.identifier,
        JSON.stringify({ type: r.type }),
        r.outcome ?? 'pending',
      );
    });
    return fn(db, { config: {} as TargetConfig, dir });
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

/** `n` rows in one family, in corpus order, all of the same requirement level. */
function family(prefix: string, n: number, type = 'Basis') {
  return Array.from({ length: n }, (_, i) => ({ identifier: `${prefix}.A${i + 1}`, type }));
}

test('a pilot never spends its size on rows the reviewer will not read', () => {
  withRun(
    [
      { identifier: 'APP.A1', type: 'Basis', outcome: 'pass' },
      { identifier: 'APP.A2', type: 'Basis' },
      { identifier: 'SYS.A1', type: 'Basis', outcome: 'pass' },
      { identifier: 'SYS.A2', type: 'Basis' },
    ],
    (db, target) => {
      const manifest = selectPilot(db, target, RUN, 4);
      // Two of the four rows are settled by construction; asking for four rows
      // yields the two that are actually pending, not four names of which half
      // are never sent.
      assert.deepEqual(manifest.identifiers.sort(), ['APP.A2', 'SYS.A2']);
    },
  );
});

test('a pilot spreads across each family instead of taking its first rows', () => {
  withRun([...family('APP', 20), ...family('SYS', 20)], (db, target) => {
    const manifest = selectPilot(db, target, RUN, 6);
    const app = manifest.identifiers.filter((id) => id.startsWith('APP.'));
    assert.equal(app.length, 3);
    // The old cursor returned A1, A2, A3 every time. Whatever the spread picks,
    // three rows drawn from twenty must not all sit in the first quarter.
    const positions = app.map((id) => Number(id.slice('APP.A'.length)));
    assert.ok(
      Math.max(...positions) > 5,
      `expected a spread across the family, got ${app.join(', ')}`,
    );
  });
});

test('a filter calibrates on one requirement level, and an empty stratum is an error', () => {
  withRun([...family('APP', 6, 'Basis'), ...family('SYS', 4, 'Hoch')], (db, target) => {
    const manifest = selectPilot(db, target, RUN, 3, { field: 'type', value: 'Hoch' });
    assert.equal(manifest.selected_count, 3);
    assert.ok(manifest.identifiers.every((id) => id.startsWith('SYS.')));
    assert.deepEqual(manifest.filter, { field: 'type', value: 'Hoch' });
    // Coverage counts the families the stratum actually has, so a filtered
    // pilot does not look like it missed the families it excluded.
    assert.deepEqual(manifest.coverage, { families: 1, total_families: 1 });
    // A stratum nobody is in is a mistake worth stopping for, not an empty run.
    assert.throws(
      () => selectPilot(db, target, RUN, 3, { field: 'type', value: 'Mittel' }),
      /No pending rows have type = Mittel/,
    );
  });
});
