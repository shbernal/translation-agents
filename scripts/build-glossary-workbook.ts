// Regenerates `data/source/kubernetes-glossary/kubernetes-glossary.xlsx` from the
// committed corpus.
//
// The workbook is committed, like every other target's source, so that `ingest`
// works on a fresh clone with no build step in front of it. It is generated
// rather than received, so this script is the only thing allowed to write it and
// `test/kubernetes-glossary.test.ts` fails if what is committed and what this
// produces have drifted apart.
//
//   node scripts/build-glossary-workbook.ts

import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { saveWorkbook } from '../src/core/xlsx.ts';
import {
  buildSourceWorkbook,
  corpusDir,
  readCorpus,
} from '../src/targets/kubernetes-glossary/corpus.ts';

const PROJECT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_ROOT = join(PROJECT_ROOT, 'data');

const entries = readCorpus(corpusDir(DATA_ROOT), 'en');
const path = saveWorkbook(
  buildSourceWorkbook(entries),
  join(DATA_ROOT, 'source', 'kubernetes-glossary', 'kubernetes-glossary.xlsx'),
);
process.stdout.write(`${entries.length} entries -> ${path}\n`);
