// The committed French lead-ins, and how they are read and written.
//
// Fifteen sentences govern the wording of fifty-seven rows. Each one is the tail
// of a parent requirement and the grammatical head of every bullet beneath it,
// so a bullet translated without knowing how its lead-in was rendered is a
// fragment continuing a sentence it has not seen. Pinning them is what lets the
// rest of the corpus be translated row by row, with no ordering rule and no
// dependency the resume machinery cannot see.
//
// The file is data, and it is committed for the same reason
// `vocabularies/<field>.json` is: a value that repeats is translated once, read
// by a human once, and then always renders identically. It is produced by
// `scripts/extract-cyber-essentials-stems.ts` from a finished pass and
// hand-checked before it is trusted - this is the one place in the target where
// five minutes of human attention buys the most.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** French lead-ins by dotted reference, e.g. `{"1.1": "Pour tous les ..."}`. */
export type FrenchStems = Readonly<Record<string, string>>;

interface StemsFile {
  readonly targetLang: string;
  readonly note?: string;
  readonly entries: Record<string, string>;
}

/** Path to a target directory's committed French lead-ins. */
export function stemsPath(targetDir: string): string {
  return join(targetDir, 'stems.fr.json');
}

/**
 * The committed French lead-ins, or `{}` when the file is absent.
 *
 * Absent is a legitimate state, not an error: it is what the first pass runs
 * against, and every row then falls back to the English lead-in block. The
 * alternative - refusing to build a source workbook until the French exists -
 * would leave no way to produce the French in the first place.
 */
export function loadFrenchStems(targetDir: string): FrenchStems {
  const path = stemsPath(targetDir);
  if (!existsSync(path)) return {};
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as StemsFile;
  if (!parsed.entries || typeof parsed.entries !== 'object') {
    throw new Error(`${path}: expected an 'entries' object`);
  }
  for (const [reference, text] of Object.entries(parsed.entries)) {
    if (typeof text !== 'string' || text.trim() === '') {
      throw new Error(`${path}: entry '${reference}' is empty`);
    }
  }
  return parsed.entries;
}

/** Serialize lead-ins to the committed file's shape, references in order. */
export function renderStemsFile(entries: FrenchStems): string {
  const ordered = Object.keys(entries).sort(compareReferences);
  const file: StemsFile = {
    targetLang: 'French',
    note:
      'Lead-ins quoted by child requirements. Hand-checked: each one is the ' +
      'grammatical head of every bullet beneath it. Regenerate the source ' +
      'workbook after editing (node scripts/build-cyber-essentials-workbook.ts).',
    entries: Object.fromEntries(ordered.map((key) => [key, entries[key] as string])),
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** Dotted references in document order: `1.1` before `1.1.2` before `1.2`. */
export function compareReferences(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? -1) - (right[i] ?? -1);
    if (diff !== 0) return diff;
  }
  return 0;
}
