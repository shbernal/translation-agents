// The runner's progress lines.
//
// `translation-harness` reports events and prints nothing, so what an operator
// sees during a long pass is now this project's decision. These are the exact
// lines the in-repo runner printed before the engine moved, character for
// character, because somebody watching a two-hour translate should not have to
// relearn the output to find out the engine changed underneath them.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RunEvent } from 'translation-harness';
import { printRunEvent } from '../src/cli.ts';

function printed(event: RunEvent): string[] {
  const lines: string[] = [];
  const original = console.log;
  console.log = (...args: unknown[]) => {
    lines.push(args.join(' '));
  };
  try {
    printRunEvent(event);
  } finally {
    console.log = original;
  }
  return lines;
}

const settled = (over: Partial<Extract<RunEvent, { kind: 'row-settled' }>> = {}): RunEvent => ({
  kind: 'row-settled',
  identifier: '1.1',
  outcome: 'succeeded',
  durationSeconds: 12.34,
  precomputed: false,
  completed: 3,
  total: 20,
  ...over,
});

test('a settled row reports its position, outcome and provider time', () => {
  assert.deepEqual(printed(settled()), ['[3/20] 1.1: succeeded (12.3s)']);
  assert.deepEqual(printed(settled({ outcome: 'review_required' })), [
    '[3/20] 1.1: review_required (12.3s)',
  ]);
});

test('a precomputed row says so instead of reporting a duration', () => {
  // No provider ran, so a time would be a fiction. The counter is the same
  // sequence, which is what keeps one run one numbering.
  assert.deepEqual(printed(settled({ precomputed: true, durationSeconds: 0 })), [
    '[3/20] 1.1: succeeded (precomputed)',
  ]);
});

test('a failed row carries no duration either', () => {
  assert.deepEqual(printed(settled({ outcome: 'failed', durationSeconds: 0 })), [
    '[3/20] 1.1: failed',
  ]);
});

test('a retry reports the settled count, not a position it has not reached', () => {
  assert.deepEqual(
    printed({
      kind: 'row-retrying',
      identifier: '1.1',
      category: 'timeout',
      waitMs: 2500,
      completed: 3,
      total: 20,
    }),
    ['[3/20] 1.1: timeout; retrying in 2.5s'],
  );
});

test('a quota failure announces that the batch is pausing', () => {
  assert.deepEqual(
    printed({
      kind: 'quota-paused',
      identifier: '1.1',
      message: 'usage limit reached',
      completed: 4,
      total: 20,
    }),
    ['[4/20] 1.1: quota reached; pausing batch'],
  );
});

test('the final sweep reports rows it had to release', () => {
  assert.deepEqual(printed({ kind: 'rows-released', count: 2 }), ['Released 2 claimed rows']);
});
