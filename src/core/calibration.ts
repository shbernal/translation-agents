// Deterministic stratified pilot selection for a review run. Groups review rows
// by identifier family and round-robins across families so a fixed-size pilot
// spans the corpus. No randomness - the same run + size yields the same pilot.
//
// Two things the first DE pilot got wrong, both fixed here. Only `pending` rows
// are candidates: a run's precomputed passes are settled by construction, and
// including them spent 4 of a 30-row pilot on rows the reviewer never reads, so
// the requested size was not the size that ran. And a family's picks are drawn
// in recursive-bisection order rather than from the front: corpus order is
// module order, so a per-family cursor took the first module's A1, A2, A3 every
// time and returned a pilot that was 25 `Basis` / 1 `Standard` / 0 `Hoch`
// against a corpus that is 563 / 867 / 405. Family coverage was bought at the
// cost of every other axis.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { RegisteredTarget } from '../targets/index.ts';

/** Restricts candidates to rows whose source field holds an exact value. */
export interface PilotFilter {
  field: string;
  value: string;
}

export interface PilotManifest {
  review_run_id: string;
  size: number;
  selected_count: number;
  coverage: { families: number; total_families: number };
  filter: PilotFilter | null;
  identifiers: string[];
}

function family(identifier: string): string {
  return identifier.split(/[.\-(\s]/)[0] ?? identifier;
}

/**
 * Indices of an `n`-item list in recursive-bisection order, so that any prefix
 * of the result is spread across the whole list instead of hugging its start.
 *
 * The pilot takes a prefix of each family's rows and cannot know in advance how
 * long that prefix will be, so the spread has to be a property of the ordering
 * rather than of a stride computed from a target count.
 */
function spreadOrder(n: number): number[] {
  const out: number[] = [];
  const queue: [number, number][] = [[0, n - 1]];
  while (queue.length) {
    const [lo, hi] = queue.shift()!;
    if (lo > hi) continue;
    const mid = (lo + hi) >> 1;
    out.push(mid);
    queue.push([lo, mid - 1], [mid + 1, hi]);
  }
  return out;
}

export function selectPilot(
  db: DatabaseSync,
  _target: RegisteredTarget,
  runId: string,
  size: number,
  filter: PilotFilter | null = null,
): PilotManifest {
  const rows = db
    .prepare(
      `SELECT row_number, identifier, source_json FROM review_items
       WHERE review_run_id = ? AND outcome = 'pending' ORDER BY row_number`,
    )
    .all(runId) as { row_number: number; identifier: string; source_json: string }[];
  if (!rows.length)
    throw new Error(`Review run ${runId} has no pending items (run review-init first)`);

  const candidates = filter
    ? rows.filter((row) => {
        const source = JSON.parse(row.source_json) as Record<string, unknown>;
        return String(source[filter.field] ?? '') === filter.value;
      })
    : rows;
  if (!candidates.length)
    throw new Error(
      `No pending rows have ${filter?.field} = ${filter?.value} in review run ${runId}`,
    );

  const groups = new Map<string, string[]>();
  for (const row of candidates) {
    const key = family(row.identifier);
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(row.identifier);
  }
  const families = [...groups.keys()].sort();
  const orders = new Map(families.map((f) => [f, spreadOrder(groups.get(f)!.length)]));

  const selected: string[] = [];
  const cursors = new Map(families.map((f) => [f, 0]));
  let exhausted = false;
  while (selected.length < size && !exhausted) {
    exhausted = true;
    for (const f of families) {
      if (selected.length >= size) break;
      const list = groups.get(f)!;
      const order = orders.get(f)!;
      const idx = cursors.get(f)!;
      if (idx < order.length) {
        selected.push(list[order[idx]!]!);
        cursors.set(f, idx + 1);
        exhausted = false;
      }
    }
  }

  const coveredFamilies = new Set(selected.map(family));
  return {
    review_run_id: runId,
    size,
    selected_count: selected.length,
    coverage: { families: coveredFamilies.size, total_families: families.length },
    filter,
    identifiers: selected,
  };
}

export function writePilotManifest(manifest: PilotManifest, path: string): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return path;
}

export function loadPilotIdentifiers(db: DatabaseSync, path: string, runId: string): string[] {
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as PilotManifest;
  if (manifest.review_run_id !== runId) {
    throw new Error(`Pilot manifest is for run ${manifest.review_run_id}, not ${runId}`);
  }
  const known = new Set(
    (
      db.prepare('SELECT identifier FROM review_items WHERE review_run_id = ?').all(runId) as {
        identifier: string;
      }[]
    ).map((r) => r.identifier),
  );
  const missing = manifest.identifiers.filter((id) => !known.has(id));
  if (missing.length)
    throw new Error(`Pilot references unknown identifiers: ${missing.slice(0, 5).join(', ')}`);
  return manifest.identifiers;
}
