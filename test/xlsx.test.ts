import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_ROW_HEIGHT } from '@shbernal/ts-xlsx';
import { BODY_ROW_HEIGHT_CAP, estimateRowHeight } from '../src/core/xlsx.ts';

// Addresses, the used range behind an autofilter and wrapped-line counting are
// the library's, and tested there. What is ours is the row-height policy: which
// columns count, and the cap.

test('estimateRowHeight grows with the wrapped line count', () => {
  // One line in a 48-wide column stays at Excel's default row height.
  assert.equal(estimateRowHeight(['short'], [48]), 15);
  // Two columns: the taller one wins.
  const twoLines = estimateRowHeight(['x'.repeat(96), 'short'], [48, 48]);
  const oneLine = estimateRowHeight(['short', 'short'], [48, 48]);
  assert.ok(twoLines > oneLine, 'more wrapped lines is a taller row');
  // A hard break opens a line of its own even when the text would not wrap.
  assert.ok(estimateRowHeight(['a\nb\nc'], [48]) > estimateRowHeight(['abc'], [48]));
});

test('estimateRowHeight never exceeds the cap, which clears the Excel ceiling', () => {
  // The case that made Excel leave bands of the sheet undrawn: a 2600-character
  // cell in a 48-wide wrapped column wants ~700pt, well past what a row can be.
  const huge = estimateRowHeight(['x'.repeat(2600)], [48]);
  assert.equal(huge, BODY_ROW_HEIGHT_CAP);
  assert.ok(BODY_ROW_HEIGHT_CAP < MAX_ROW_HEIGHT, 'the cap stays under the hard ceiling');
});

test('estimateRowHeight ignores a column whose width is null', () => {
  // Hidden columns pass null: a collapsed diff of a long field must not set the
  // height of a row whose visible cells are short. The library's line count
  // throws on a non-positive width, so this screening is the caller's job.
  assert.equal(estimateRowHeight(['x'.repeat(2600)], [null]), 15);
  assert.equal(estimateRowHeight(['x'.repeat(2600), 'short'], [null, 48]), 15);
  assert.equal(estimateRowHeight(['x'.repeat(2600)], [0]), 15);
});

test('estimateRowHeight treats an empty cell as no text at all', () => {
  assert.equal(estimateRowHeight([null, ''], [48, 48]), 15);
});

test('estimateRowHeight reads a cell that is not a plain string', () => {
  // The height comes from the value's text, whatever kind of value it is - a
  // rich-text diff is the one every review workbook actually carries.
  const runs = { richText: [{ text: 'x'.repeat(96) }] };
  assert.equal(estimateRowHeight([runs], [48]), estimateRowHeight(['x'.repeat(96)], [48]));
});
