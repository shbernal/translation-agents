// Regenerates both NIS2 NL targets' source workbooks from the workbook as it
// was received, decomposing its nested `Tekst` column - and article 1's
// definitions list - into the atoms this project translates.
//
// The received workbook under `data/source/nis2-nl/original/` is the immutable
// input and is never touched. This script is the only thing allowed to write
// the decomposed ones, and `test/nis2-nl.test.ts` fails if what is committed
// and what this produces have drifted apart.
//
// One decomposition, two workbooks. The Dutch atoms are the same for both
// destinations; what differs is the committed lead-ins folded in from each
// target's own stems file, which is what releases the next depth of that
// target's corpus: a row whose ancestors have a translated lead-in carries it
// into its prompt, and because the column is part of the row's `input_hash`,
// filling one in resets exactly the rows that depend on it.
//
//   node scripts/build-nis2-nl-workbook.ts
//   node scripts/build-nis2-nl-workbook.ts --target nis2-nl-fr

import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { saveWorkbook } from '../src/core/xlsx.ts';
import { getTarget } from '../src/targets/index.ts';
import { buildSourceWorkbook, decompose } from '../src/targets/nis2-nl/corpus.ts';
import { loadStems } from '../src/targets/nis2-nl/stems.ts';

const PROJECT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_ROOT = join(PROJECT_ROOT, 'data');

/** The two targets this corpus feeds. Named rather than discovered, so adding a
 * destination is a visible edit here and not a directory-listing accident. */
const TARGET_IDS = ['nis2-nl-en', 'nis2-nl-fr'] as const;

const only = process.argv.includes('--target')
  ? process.argv[process.argv.indexOf('--target') + 1]
  : null;
if (only !== null && !TARGET_IDS.includes(only as (typeof TARGET_IDS)[number])) {
  process.stderr.write(`--target must be one of ${TARGET_IDS.join(', ')}\n`);
  process.exit(1);
}

const { requirements, report } = decompose(DATA_ROOT);

// Phase 1 translates exactly the rows that carry a lead-in, and `translate` has
// no predicate for "rows some other row quotes" - nor should it, since that is a
// property of this corpus and not of the engine. So the list is emitted here,
// where it is already known, rather than being kept in a doc for somebody to
// retype 52 times and get wrong once.
//
//   $ids = (node scripts/build-nis2-nl-workbook.ts --print-lead-ins) -split ' '
//   node src/cli.ts --target nis2-nl-fr translate --profile sonnet-5 @ids
if (process.argv.includes('--print-lead-ins')) {
  const ids = requirements.filter((r) => r.stem !== null).map((r) => `--id ${r.reference}`);
  process.stdout.write(`${ids.join(' ')}\n`);
  process.exit(0);
}

process.stdout.write(
  `${report.receivedRows} received rows -> ${report.rows} translation units ` +
    `(${report.definitions} definitions split out of article 1), ` +
    `${report.stems} lead-ins, ${report.translatableWords} translatable words ` +
    `(the nested column would have been ${report.nestedWords}), ` +
    `longest unit ${report.longestRowChars} chars\n`,
);

for (const id of TARGET_IDS) {
  if (only !== null && id !== only) continue;
  const { config, dir } = getTarget(id);
  const stems = loadStems(dir, config.targetLang);
  const path = saveWorkbook(
    buildSourceWorkbook(requirements, stems),
    join(DATA_ROOT, 'source', id, config.source.workbook),
  );
  const translated = Object.keys(stems).length;
  process.stdout.write(
    `  ${id} (${config.targetLang}): ${translated}/${report.stems} lead-ins translated -> ${path}\n`,
  );
}
