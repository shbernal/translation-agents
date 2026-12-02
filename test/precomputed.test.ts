import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateResponse } from 'translation-harness';
import { toJob } from '../src/core/harness-adapter.ts';
import { ingestSource } from '../src/core/ingest.ts';
import { translatableFields } from '../src/core/types.ts';
import { getTarget, TARGET_IDS } from '../src/targets/index.ts';

const DATA_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

const grundschutzTarget = getTarget('grundschutz-2023');
const { config: grundschutz } = grundschutzTarget;
const { config: grundschutzDe } = getTarget('grundschutz-2023-de');

test('grundschutz precomputes the retired-requirement tombstone', () => {
  const answer = grundschutz.precomputed?.({
    title: 'ELIMINATED',
    type: 'B',
    description: 'This requirement has been eliminated.',
  });
  assert.deepEqual(answer, { title: 'SUPPRIMÉE', description: 'Cette exigence a été supprimée.' });
});

test('a precomputed answer clears the same guardrails a model answer faces', () => {
  const source = {
    title: 'ELIMINATED',
    type: 'B',
    description: 'This requirement has been eliminated.',
  };
  const answer = grundschutz.precomputed?.(source);
  assert.ok(answer);
  const validated = validateResponse(toJob(grundschutzTarget), source, 'APP.1.1.A1', {
    identifier: 'APP.1.1.A1',
    translations: answer,
    warnings: [],
  });
  assert.equal(validated.reviewReasons.length, 0);
  for (const field of translatableFields(grundschutz)) {
    assert.equal(typeof validated.translations[field.key], 'string');
  }
});

test('a row that only resembles the tombstone still reaches the model', () => {
  // Title matches but the description carries real prose: not a tombstone.
  assert.equal(
    grundschutz.precomputed?.({
      title: 'ELIMINATED',
      type: 'B',
      description: 'This requirement has been merged into SYS.1.1.A5.',
    }),
    null,
  );
  // Description matches but the title does not.
  assert.equal(
    grundschutz.precomputed?.({
      title: 'Limiting Active Content',
      type: 'B',
      description: 'This requirement has been eliminated.',
    }),
    null,
  );
  // A title that merely starts with the marker is not the marker.
  assert.equal(
    grundschutz.precomputed?.({
      title: 'ELIMINATED IN 2023',
      type: 'B',
      description: 'This requirement has been eliminated.',
    }),
    null,
  );
});

// What a `precomputed` hook is *for* differs by target, and the drift guard has
// to know which kind it is looking at, because the two have opposite invariants.
//
//   tombstone - one fixed French answer repeated over however many rows the
//               source marks as retired. Many rows, one distinct answer, and
//               zero rows means the source stopped phrasing the marker the way
//               the predicate reads it.
//   committed - one answer per row, read from a hand-checked file that is part
//               of the corpus. Every answer differs, and none exists until a
//               human has done the reading, so an empty result is a legitimate
//               state rather than drift.
//
// A new hook has to declare itself here, which is the point: the question "what
// happens when this answers nothing?" has a different right answer each time.
const PRECOMPUTED_SHAPE: Record<string, 'tombstone' | 'committed'> = {
  'grundschutz-2023': 'tombstone',
  'grundschutz-2023-de': 'tombstone',
  'cyber-essentials': 'committed',
  'nis2-nl-en': 'committed',
  'nis2-nl-fr': 'committed',
};

// Drift guard: a target's `precomputed` predicate is written against the source
// workbook as it stands. If the source later phrases a tombstone differently,
// those rows silently start costing model calls again and may be worded several
// ways. Nothing here calls a model.
for (const id of TARGET_IDS) {
  const { config } = getTarget(id);
  if (!config.precomputed) continue;
  test(`${id}: precomputed still covers the source rows it was written for`, () => {
    const shape = PRECOMPUTED_SHAPE[id];
    assert.ok(shape, `add '${id}' to PRECOMPUTED_SHAPE: what is its precomputed hook for?`);
    const rows = ingestSource(DATA_ROOT, config);
    const answered = rows.filter((r) => config.precomputed?.(r.source));
    const distinct = new Set(answered.map((r) => JSON.stringify(config.precomputed?.(r.source))));
    if (shape === 'tombstone') {
      assert.ok(answered.length > 0, 'precomputed answers no row in the current source');
      // Every answered row must produce the identical translation - that
      // identity is the whole reason these bypass the model.
      assert.equal(distinct.size, 1, `precomputed emits ${distinct.size} distinct answers`);
    } else {
      // The failure that matters here is the mirror image: one committed value
      // reaching a row it was not written for, which is exactly the divergence
      // the hook exists to prevent. Sharing an answer is not by itself that
      // failure - a corpus may say the same sentence twice, and NIS2 NL does:
      // articles 80 and 87 both open their fine schedule with `De boete
      // bedraagt ten hoogste:`, so one French rendering of it belongs on both
      // rows and two would be the defect. What must not happen is two rows with
      // *different* source text answering the same way, so that is what is
      // asserted.
      const bySource = new Map<string, Set<string>>();
      for (const row of answered) {
        const text = JSON.stringify(
          translatableFields(config).map((f) => row.source[f.key] ?? null),
        );
        const answers = bySource.get(text) ?? new Set<string>();
        answers.add(JSON.stringify(config.precomputed?.(row.source)));
        bySource.set(text, answers);
      }
      const answerToSources = new Map<string, string[]>();
      for (const [text, answers] of bySource) {
        assert.equal(
          answers.size,
          1,
          `one source text is precomputed ${answers.size} different ways: ${text.slice(0, 120)}`,
        );
        const answer = [...answers][0] as string;
        answerToSources.set(answer, [...(answerToSources.get(answer) ?? []), text]);
      }
      for (const [answer, sources] of answerToSources)
        assert.equal(
          sources.length,
          1,
          `${sources.length} different source texts share the precomputed answer ${answer.slice(0, 120)}`,
        );
    }
  });
}

test('grundschutz-2023-de precomputes the retired-requirement tombstone', () => {
  const answer = grundschutzDe.precomputed?.({
    module: 'APP.1.1',
    title: 'ENTFALLEN',
    type: 'Basis',
    description: 'Diese Anforderung ist entfallen.',
  });
  // Identical French to the English target's, but derived from the German
  // rather than imported from it - see the derivation in the DE config.
  assert.deepEqual(answer, { title: 'SUPPRIMÉE', description: 'Cette exigence a été supprimée.' });
});

test('grundschutz-2023-de: every retired requirement in the source is precomputed', () => {
  const rows = ingestSource(DATA_ROOT, grundschutzDe);
  const retired = rows.filter((r) => (r.source.title ?? '').trim() === 'ENTFALLEN');
  const missed = retired.filter((r) => !grundschutzDe.precomputed?.(r.source));
  assert.deepEqual(
    missed.map((r) => r.identifier),
    [],
    'retired rows the predicate declines (their description drifted from the fixed sentence)',
  );
  // The same 290 as the English target: both sheets carry the same edition.
  assert.equal(retired.length, 290);
});

test('grundschutz-2023: every retired requirement in the source is precomputed', () => {
  const rows = ingestSource(DATA_ROOT, grundschutz);
  const retired = rows.filter((r) => (r.source.title ?? '').trim() === 'ELIMINATED');
  const missed = retired.filter((r) => !grundschutz.precomputed?.(r.source));
  assert.deepEqual(
    missed.map((r) => r.identifier),
    [],
    'retired rows the predicate declines (their description drifted from the fixed sentence)',
  );
  assert.equal(retired.length, 290);
});
