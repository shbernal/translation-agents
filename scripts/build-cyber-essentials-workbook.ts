// Regenerates `data/source/cyber-essentials/cyber-essentials.xlsx` from the
// workbook as it was received, decomposing its nested `Text` column into the
// atoms this project translates.
//
// The received workbook under `original/` is the immutable input and is never
// touched. This script is the only thing allowed to write the decomposed one,
// and `test/cyber-essentials.test.ts` fails if what is committed and what this
// produces have drifted apart.
//
// It also folds in the committed French lead-ins (`stems.fr.json`), which is
// what releases the next depth of the corpus: a row whose ancestors have a
// French lead-in carries it into its prompt, and because the column is part of
// the row's `input_hash`, filling one in resets exactly the rows that depend on
// it.
//
//   node scripts/build-cyber-essentials-workbook.ts

import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { saveWorkbook } from '../src/core/xlsx.ts';
import { buildSourceWorkbook, decompose } from '../src/targets/cyber-essentials/corpus.ts';
import { loadFrenchStems } from '../src/targets/cyber-essentials/stems.ts';

const PROJECT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_ROOT = join(PROJECT_ROOT, 'data');
const TARGET_DIR = join(PROJECT_ROOT, 'src', 'targets', 'cyber-essentials');

const { requirements, report } = decompose(DATA_ROOT);
const stems = loadFrenchStems(TARGET_DIR);

const path = saveWorkbook(
  buildSourceWorkbook(requirements, stems),
  join(DATA_ROOT, 'source', 'cyber-essentials', 'cyber-essentials.xlsx'),
);

const translated = Object.keys(stems).length;
process.stdout.write(
  `${report.rows} rows, ${report.stems} lead-ins (${translated} translated), ` +
    `${report.translatableWords} translatable words ` +
    `(nested column would have been ${report.nestedWords}) -> ${path}\n`,
);
