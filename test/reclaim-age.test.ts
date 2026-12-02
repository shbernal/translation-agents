// `--reclaim-age`, whose whole point is a value that looks like nothing.
//
// Zero is the reason this parser exists rather than an `intOpt(v, 30)` call:
// "release every claimed row now" and "the flag was not passed" are different
// requests, and every idiom that would collapse them (`|| 30`, a falsy test, a
// default argument reached by `NaN`) is one keystroke away. The library reads
// an absent age as its own 30-minute default, so `undefined` has to survive the
// trip too.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reclaimAgeOpt } from '../src/cli.ts';

test('an absent flag stays absent, so the library applies its own default', () => {
  assert.equal(reclaimAgeOpt(undefined), undefined);
});

test('zero is a value, not an absence', () => {
  assert.equal(reclaimAgeOpt('0'), 0);
});

test('an ordinary age is read as minutes', () => {
  assert.equal(reclaimAgeOpt('45'), 45);
});

test('a negative age is refused rather than passed to a cutoff in the future', () => {
  assert.throws(() => reclaimAgeOpt('-1'), /non-negative/);
});

test('a value that is not a number is refused', () => {
  assert.throws(() => reclaimAgeOpt('soon'), /non-negative/);
});
