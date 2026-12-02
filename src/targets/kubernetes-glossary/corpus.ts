// Reads the committed Kubernetes glossary corpus and builds the source workbook
// from it.
//
// Every other target's source workbook arrives from outside as a workbook: it is
// the thing somebody sent us, and there is nothing behind it. This one is
// generated, because upstream is a directory of Markdown files and what is
// committed here is the extraction of it that the library's fixtures already
// carry. The generator lives in `src/` rather than in `scripts/` so the test
// that guards the committed .xlsx against corpus drift can call exactly what
// produced it, rather than a second implementation that agrees with it today.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FieldValue } from 'translation-harness';
import { newPlainWorkbook, type Workbook } from '../../core/xlsx.ts';

/** One glossary entry, as the corpus stores it. */
export interface GlossaryEntry {
  readonly identifier: string;
  readonly fields: Readonly<Record<string, FieldValue>>;
}

/** Field keys in workbook column order, after the identifier. */
export const CORPUS_FIELDS = ['title', 'shortDescription', 'definition', 'detail'] as const;

/** Column headers of the generated source workbook, including the identifier. */
export const CORPUS_HEADERS = [
  'Term ID',
  'Term',
  'Short description',
  'Definition',
  'Detail',
] as const;

/** The sheet the generated workbook carries its rows on. */
export const CORPUS_SHEET = 'Glossary';

/** Absolute path to the committed corpus directory. */
export function corpusDir(dataRoot: string): string {
  return join(dataRoot, 'source', 'kubernetes-glossary', 'corpus');
}

/**
 * One language of the corpus, in file order.
 *
 * An absent field and an empty string both read as `null`, which is what the
 * ingest layer means by a blank cell: upstream omits `detail` on entries with no
 * body after the separator, and writing `''` into the workbook would turn "this
 * entry has no detail" into "this entry's detail is empty text".
 */
export function readCorpus(corpusDir: string, lang: string): GlossaryEntry[] {
  const text = readFileSync(join(corpusDir, `${lang}.jsonl`), 'utf8');
  return text
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => {
      const row = JSON.parse(line) as { identifier: string; fields: Record<string, string> };
      const fields: Record<string, FieldValue> = {};
      for (const key of CORPUS_FIELDS) {
        const value = row.fields[key];
        fields[key] = value === undefined || value === '' ? null : value;
      }
      return { identifier: row.identifier, fields };
    });
}

/**
 * The source workbook for a set of entries: a header row and one row per entry,
 * with no styling at all.
 *
 * Deliberately not `newWorkbook()`. That one stamps the workbook theme and the body
 * face, which belong to what this project *publishes*; a source workbook is an
 * input, and dressing an input in the output's identity would make the export
 * tests agree with themselves for the wrong reason.
 */
export function buildSourceWorkbook(entries: readonly GlossaryEntry[]): Workbook {
  const workbook = newPlainWorkbook();
  const sheet = workbook.addWorksheet(CORPUS_SHEET);
  sheet.addRow([...CORPUS_HEADERS]);
  for (const entry of entries) {
    sheet.addRow([entry.identifier, ...CORPUS_FIELDS.map((key) => entry.fields[key] ?? null)]);
  }
  return workbook;
}
