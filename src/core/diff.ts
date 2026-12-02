// Word-level rich-text diff between a corpus value and a proposed revision, as a
// ts-xlsx RichTextValue: deletions red and struck, additions in emerald
// and bold, unchanged text plain. A scanning aid for reviewers, not a copyable
// proposal; the complete proposal column remains authoritative. Very large
// rewrites fall back to a whole-field delete/insert to avoid quadratic blow-up.
//
// A run states only how it departs from the body face. A rich-text run's format
// element is complete in itself: a facet it omits falls back to the workbook
// default font, not to the cell's - which is exactly where the body face lives
// (`newWorkbook` authors it), so a mark naming a colour still renders in Aptos
// and an unchanged segment needs no font at all.

import { argb, emerald, warm } from './theme.ts';
import type { RichTextRun, RichTextValue } from './xlsx.ts';

const PLAIN = undefined;
const DELETION = { color: { argb: argb(warm.red700) }, strike: true } as const;
const ADDITION = { color: { argb: argb(emerald['700']) }, bold: true } as const;
const LARGE_REWRITE_TOKENS = 800;

function tokenize(text: string): string[] {
  return text.match(/\S+|\s+/g) ?? [];
}

/** Longest-common-subsequence over tokens -> ordered edit ops. */
function diffTokens(a: string[], b: string[]): { op: 'equal' | 'del' | 'add'; text: string }[] {
  const n = a.length;
  const m = b.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] =
        a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const ops: { op: 'equal' | 'del' | 'add'; text: string }[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ op: 'equal', text: a[i]! });
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      ops.push({ op: 'del', text: a[i]! });
      i++;
    } else {
      ops.push({ op: 'add', text: b[j]! });
      j++;
    }
  }
  while (i < n) ops.push({ op: 'del', text: a[i++]! });
  while (j < m) ops.push({ op: 'add', text: b[j++]! });
  return ops;
}

/** A run in one of the three marks. `undefined` is the unchanged mark, and a run
 *  carrying no font is how it inherits the workbook's body face. */
function run(text: string, font: RichTextRun['font']): RichTextRun {
  return font ? { text, font } : { text };
}

/** Coalesce adjacent same-op tokens into single runs. Each op maps to exactly
 *  one shared font constant, so "same style" is reference equality. */
function coalesce(ops: { op: 'equal' | 'del' | 'add'; text: string }[]): RichTextRun[] {
  const runs: RichTextRun[] = [];
  for (const { op, text } of ops) {
    const font = op === 'del' ? DELETION : op === 'add' ? ADDITION : PLAIN;
    const last = runs.at(-1);
    if (last && last.font === font) runs[runs.length - 1] = run(last.text + text, font);
    else runs.push(run(text, font));
  }
  return runs;
}

/** Build a rich-text diff. Returns null when the values are equal (no diff cell). */
export function richTextDiff(before: string | null, after: string | null): RichTextValue | null {
  const a = before ?? '';
  const b = after ?? '';
  if (a === b) return null;

  const at = tokenize(a);
  const bt = tokenize(b);
  let runs: RichTextRun[];
  if (at.length > LARGE_REWRITE_TOKENS || bt.length > LARGE_REWRITE_TOKENS) {
    runs = [];
    if (a) runs.push(run(a, DELETION));
    if (a && b) runs.push(run(' ', PLAIN));
    if (b) runs.push(run(b, ADDITION));
  } else {
    runs = coalesce(diffTokens(at, bt));
  }
  return { richText: runs };
}
