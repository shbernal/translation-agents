// Lifts the translated lead-ins out of the cyber-essentials registry into
// `src/targets/cyber-essentials/stems.fr.json`, for a human to read before the
// rest of the corpus is translated against them.
//
// Fifteen sentences govern the wording of fifty-seven rows. This is the one
// place in the target where a few minutes of human attention buys the most, so
// the file it writes is committed and hand-checked rather than consumed
// straight out of the database.
//
// Then regenerate the source workbook. The French lead-ins ride into each
// descendant as a passthrough column, so they are inside those rows'
// `input_hash`: `init` will reset exactly the rows that depend on a lead-in
// that changed, and leave every other translation standing.
//
//   node scripts/extract-cyber-essentials-stems.ts            # write the file
//   node scripts/extract-cyber-essentials-stems.ts --check    # report only
//   node scripts/build-cyber-essentials-workbook.ts           # then this
//   node src/cli.ts --target cyber-essentials init            # and this
//
// `--check` never writes, and is what a run uses to see how much of the corpus
// is still waiting on a lead-in.

import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseFields } from 'translation-harness';
import { openStore } from '../src/core/registry.ts';
import { decompose } from '../src/targets/cyber-essentials/corpus.ts';
import {
  compareReferences,
  type FrenchStems,
  loadFrenchStems,
  renderStemsFile,
  stemsPath,
} from '../src/targets/cyber-essentials/stems.ts';

const PROJECT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_ROOT = join(PROJECT_ROOT, 'data');
const TARGET_DIR = join(PROJECT_ROOT, 'src', 'targets', 'cyber-essentials');
const REGISTRY = join(DATA_ROOT, 'work', 'cyber-essentials', 'registry.sqlite3');

const checkOnly = process.argv.includes('--check');

if (!existsSync(REGISTRY)) {
  process.stderr.write(`No registry at ${REGISTRY}; run a translate pass first.\n`);
  process.exit(1);
}

const { requirements } = decompose(DATA_ROOT);
const needsStem = new Set(requirements.filter((r) => r.stem !== null).map((r) => r.reference));
const childrenOf = new Map<string, number>();
for (const requirement of requirements) {
  if (requirement.parent === null) continue;
  childrenOf.set(requirement.parent, (childrenOf.get(requirement.parent) ?? 0) + 1);
}

const store = openStore(REGISTRY);
let rows: { identifier: string; status: string; target_json: string }[];
try {
  rows = store.db
    .prepare('SELECT identifier, status, target_json FROM items ORDER BY row_number')
    .all() as unknown as { identifier: string; status: string; target_json: string }[];
} finally {
  store.close();
}

const existing = loadFrenchStems(TARGET_DIR);
const collected: Record<string, string> = { ...existing };
const pending: string[] = [];
const changed: string[] = [];

for (const row of rows) {
  if (!needsStem.has(row.identifier)) continue;
  const stem = parseFields(row.target_json).stem;
  if (row.status !== 'succeeded' || typeof stem !== 'string' || stem.trim() === '') {
    pending.push(row.identifier);
    continue;
  }
  if (existing[row.identifier] !== undefined && existing[row.identifier] !== stem) {
    // The committed file wins. It is the hand-checked artifact; a later pass
    // that resampled the row must not silently overwrite a human's reading.
    changed.push(row.identifier);
    continue;
  }
  collected[row.identifier] = stem;
}

const ordered = Object.keys(collected).sort(compareReferences);
const releasable = requirements.filter(
  (r) => r.parent !== null && collected[r.parent] !== undefined,
).length;

process.stdout.write(`Lead-ins: ${ordered.length}/${needsStem.size} translated\n`);
for (const reference of ordered) {
  const kids = childrenOf.get(reference) ?? 0;
  process.stdout.write(
    `  ${reference.padEnd(8)} (${String(kids).padStart(2)} rows depend on it)  ${collected[reference]}\n`,
  );
}
if (pending.length) {
  process.stdout.write(`\nNot yet translated: ${pending.sort(compareReferences).join(', ')}\n`);
}
if (changed.length) {
  process.stdout.write(
    `\nKept the committed wording over a newer pass for: ${changed.join(', ')}\n` +
      '  (edit stems.fr.json by hand if the new one is better)\n',
  );
}
process.stdout.write(`\n${releasable}/${requirements.length} rows have a French lead-in.\n`);

if (checkOnly) {
  process.stdout.write('\n--check: nothing written.\n');
} else {
  const path = stemsPath(TARGET_DIR);
  writeFileSync(path, renderStemsFile(collected as FrenchStems));
  process.stdout.write(
    `\nWrote ${path}\n` +
      'READ IT before going further, then:\n' +
      '  node scripts/build-cyber-essentials-workbook.ts\n' +
      '  node src/cli.ts --target cyber-essentials init\n',
  );
}
