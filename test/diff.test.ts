import assert from 'node:assert/strict';
import { test } from 'node:test';
import { richTextDiff } from '../src/core/diff.ts';
import { argb, emerald, warm } from '../src/core/theme.ts';

test('equal values produce no diff', () => {
  assert.equal(richTextDiff('le chat', 'le chat'), null);
  assert.equal(richTextDiff(null, null), null);
});

test('word-level diff marks deletions struck and additions bold', () => {
  const diff = richTextDiff('le chat noir', 'le chien noir');
  assert.ok(diff);
  const runs = diff.richText;
  const deletion = runs.find((r) => r.text.includes('chat'));
  const addition = runs.find((r) => r.text.includes('chien'));
  assert.ok(deletion?.font?.strike, 'deletion is struck');
  assert.equal(deletion?.font?.color?.argb, argb(warm.red700));
  assert.ok(addition?.font?.bold, 'addition is bold');
  assert.equal(addition?.font?.color?.argb, argb(emerald['700']));
  // Unchanged text carries no font at all: a run's format element is complete in
  // itself, so an omitted facet falls back to the workbook default font - which
  // is where the body face lives. Naming it again would only bloat the styles.
  const plain = runs.find((r) => r.text.startsWith('le'));
  assert.ok(plain, 'unchanged text is a run of its own');
  assert.equal(plain?.font, undefined, 'unchanged text inherits the body face');
  // A mark states only its departure from that face.
  assert.equal(deletion?.font?.name, undefined);
  assert.equal(addition?.font?.name, undefined);
});

test('pure insertion has no deletion run', () => {
  const diff = richTextDiff('alpha', 'alpha beta');
  assert.ok(diff);
  assert.ok(diff.richText.every((r) => !r.font?.strike));
  assert.ok(diff.richText.some((r) => r.font?.bold));
});

test('large rewrites fall back to whole-field replace', () => {
  const before = Array.from({ length: 900 }, (_, i) => `w${i}`).join(' ');
  const after = Array.from({ length: 900 }, (_, i) => `x${i}`).join(' ');
  const diff = richTextDiff(before, after);
  assert.ok(diff);
  const struck = diff.richText.filter((r) => r.font?.strike);
  const bold = diff.richText.filter((r) => r.font?.bold);
  assert.equal(struck.length, 1);
  assert.equal(bold.length, 1);
});
