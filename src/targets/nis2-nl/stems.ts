// The committed translated lead-ins, and how they are read and written.
//
// Fifty-two sentences govern the wording of two hundred and thirty-one rows.
// Each one is the tail of a parent provision and the grammatical head of every
// item beneath it, so an item translated without knowing how its lead-in was
// rendered is a fragment continuing a sentence it has not seen. Pinning them is
// what lets the rest of the corpus be translated row by row, with no ordering
// rule and no dependency the resume machinery cannot see.
//
// Shared by both destinations and parameterized by language, which is the one
// place this file departs from `cyber-essentials/stems.ts`: there is a single
// Dutch source and two sets of lead-ins translated out of it, so the file name,
// the `targetLang` stamp and the regeneration note vary while the shape does
// not. Nothing about one destination's wording reaches the other - each target
// directory holds its own file and neither imports the other's.
//
// The file is data, and it is committed for the same reason
// `vocabularies/<field>.json` is: a value that repeats is translated once, read
// by a human once, and then always renders identically. It is produced by
// `extract-nis2-nl-stems` from a finished pass and hand-checked before it is
// trusted - this is the one place in the target where a few minutes of human
// attention buys the most.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Translated lead-ins by reference, e.g. `{"2": "This Act aims to ..."}`. */
export type TranslatedStems = Readonly<Record<string, string>>;

interface StemsFile {
  readonly targetLang: string;
  readonly note?: string;
  readonly entries: Record<string, string>;
}

/** File extension per destination language: `stems.en.json`, `stems.fr.json`.
 * A closed table rather than a lowercased `targetLang`, so a target that
 * publishes a language nobody has thought about fails here instead of silently
 * writing `stems.portuguese.json` that no build step reads. */
const SUFFIX: Readonly<Record<string, string>> = { English: 'en', French: 'fr' };

/** Path to a target directory's committed lead-ins for its destination. */
export function stemsPath(targetDir: string, targetLang: string): string {
  const suffix = SUFFIX[targetLang];
  if (!suffix)
    throw new Error(`[nis2-nl] no stems file naming for target language '${targetLang}'`);
  return join(targetDir, `stems.${suffix}.json`);
}

/**
 * The committed lead-ins, or `{}` when the file is absent.
 *
 * Absent is a legitimate state, not an error: it is what the first pass runs
 * against, and every row then falls back to the Dutch lead-in block. The
 * alternative - refusing to build a source workbook until the translation
 * exists - would leave no way to produce it in the first place.
 */
export function loadStems(targetDir: string, targetLang: string): TranslatedStems {
  const path = stemsPath(targetDir, targetLang);
  if (!existsSync(path)) return {};
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as StemsFile;
  if (!parsed.entries || typeof parsed.entries !== 'object') {
    throw new Error(`${path}: expected an 'entries' object`);
  }
  if (parsed.targetLang !== targetLang) {
    throw new Error(
      `${path}: declares targetLang '${parsed.targetLang}' but was read for '${targetLang}'`,
    );
  }
  for (const [reference, text] of Object.entries(parsed.entries)) {
    if (typeof text !== 'string' || text.trim() === '') {
      throw new Error(`${path}: entry '${reference}' is empty`);
    }
  }
  return parsed.entries;
}

/** Serialize lead-ins to the committed file's shape, references in order. */
export function renderStemsFile(entries: TranslatedStems, targetLang: string): string {
  const ordered = Object.keys(entries).sort(compareReferences);
  const file: StemsFile = {
    targetLang,
    note:
      'Lead-ins quoted by child provisions. Hand-checked: each one is the ' +
      'grammatical head of every item beneath it. Regenerate the source ' +
      'workbooks after editing (node scripts/build-nis2-nl-workbook.ts).',
    entries: Object.fromEntries(ordered.map((key) => [key, entries[key] as string])),
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/**
 * References in document order: `2` before `2.a` before `4.1`, and `1.d02`
 * before `1.d10`.
 *
 * Segments compare numerically when both are numbers and lexically otherwise,
 * because this reference space mixes them: `4.3.b` is article 4, lid 3,
 * onderdeel b, and `1.d07` is a synthetic definition. Comparing everything as
 * `Number` - which is what the Cyber Essentials comparator does, its references
 * being purely numeric - turns every letter segment into `NaN`, and `NaN - NaN`
 * is `NaN`, which sorts as equal and leaves the order to whatever the input was.
 */
export function compareReferences(a: string, b: string): number {
  const left = a.split('.');
  const right = b.split('.');
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const l = left[i];
    const r = right[i];
    if (l === undefined) return -1;
    if (r === undefined) return 1;
    const ln = Number(l);
    const rn = Number(r);
    if (Number.isFinite(ln) && Number.isFinite(rn)) {
      if (ln !== rn) return ln - rn;
      continue;
    }
    if (l !== r) return l < r ? -1 : 1;
  }
  return 0;
}
