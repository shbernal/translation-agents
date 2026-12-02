// What this project's own configuration does when it reaches the library's
// review init. The derivation, the hashes, the idempotency and the
// accepted-corpus rule are `translation-harness`'s and are tested there; what
// is checked here is the wiring - that a `TargetConfig` becomes a `ReviewJob`
// carrying the things a target actually declares, and that the corpus read back
// out of the store arrives intact.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  initializeReview,
  reviewedFields,
  type SqliteStore,
  settledByConstruction,
} from 'translation-harness';
import { toJob, toRecords, toReviewJob } from '../src/core/harness-adapter.ts';
import type { SourceRow } from '../src/core/ingest.ts';
import { openStore } from '../src/core/registry.ts';
import type { TargetConfig } from '../src/core/types.ts';
import type { RegisteredTarget } from '../src/targets/index.ts';

const TOMBSTONE = { title: 'ELIMINATED', description: 'This one has been eliminated.' };
const TOMBSTONE_FR = { title: 'SUPPRIMÉE', description: 'Celle-ci a été supprimée.' };

const CONFIG: TargetConfig = {
  id: 't',
  title: 'Test target',
  sourceLang: 'English',
  targetLang: 'French',
  source: {
    workbook: 'src.xlsx',
    sheet: 'Src',
    headerRow: 1,
    identifierColumn: 1,
    fields: [
      { key: 'title', label: 'Title', sourceColumn: 2, translate: true, required: true },
      { key: 'description', label: 'Desc', sourceColumn: 3, translate: true, required: false },
    ],
  },
  promptPath: 'prompts/translate.md',
  precomputed: (source) =>
    source.title === TOMBSTONE.title && source.description === TOMBSTONE.description
      ? { ...TOMBSTONE_FR }
      : null,
  validators: [],
  export: {
    sheet: 'Out',
    columns: [{ kind: 'identifier', header: 'Identifier', width: 18 }],
  },
  review: { promptPath: 'prompts/review.md', reviewFields: ['title', 'description'] },
};

function row(
  rowNumber: number,
  identifier: string,
  source: Record<string, string>,
  target: Record<string, string>,
): SourceRow {
  return {
    rowNumber,
    identifier,
    source,
    target,
    seedSucceeded: true,
    inputHash: createHash('sha256').update(JSON.stringify(source)).digest('hex'),
  };
}

/** A throwaway target directory plus its registry. Windows refuses to unlink a
 * directory whose files are still open, so the registry is closed here rather
 * than in the body - an assertion failure would otherwise leave it open and the
 * cleanup error would mask the real one. */
async function withTarget<T>(
  fn: (dir: string, target: RegisteredTarget, store: SqliteStore) => T | Promise<T>,
): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'xt-review-init-'));
  mkdirSync(join(dir, 'prompts'), { recursive: true });
  writeFileSync(join(dir, 'prompts', 'review.md'), 'Review it.\n', 'utf8');
  // The review job carries the translation job, so the translation prompt has
  // to exist. That is the coupling working: a review whose idea of the fields
  // differs from the pass that produced them is reviewing a corpus that does
  // not exist.
  writeFileSync(join(dir, 'prompts', 'translate.md'), 'Translate it.\n', 'utf8');
  // Same coupling one level up: the review job carries the translation job,
  // and `toJob` reads the target's language card on the way to building it.
  writeFileSync(
    join(dir, 'languages.yaml'),
    'source: English\ntarget: French\nprompts: English\n',
    'utf8',
  );
  const store = openStore(join(dir, 'r.sqlite3'));
  try {
    return await fn(dir, { config: CONFIG, dir }, store);
  } finally {
    await store.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a target's precomputed answer reaches the library through the translation job", async () => {
  await withTarget(async (_dir, target) => {
    const job = toJob(target);
    assert.equal(settledByConstruction(job, TOMBSTONE, TOMBSTONE_FR), true);
    // Drifted French: the row is a normal row again.
    assert.equal(
      settledByConstruction(job, TOMBSTONE, { ...TOMBSTONE_FR, title: 'ANNULÉE' }),
      false,
    );
    // A row the target does not answer is never settled, however it is worded.
    assert.equal(
      settledByConstruction(job, { title: 'Real title', description: 'Real prose.' }, TOMBSTONE_FR),
      false,
    );
  });
});

test('a review job takes its fields, its prompt and its framing from the target config', async () => {
  await withTarget(async (_dir, target) => {
    const bilingual = toReviewJob(target, { showSource: true });
    assert.deepEqual(reviewedFields(bilingual), ['title', 'description']);
    assert.equal(bilingual.promptTemplate, 'Review it.\n');
    assert.equal(bilingual.showSource, true);
    // No `terminologyPath` on this target, so no TERMINOLOGY block exists to
    // hash - which is what makes adding a termbase later a visibly different
    // run rather than a silent change to this one.
    assert.equal(bilingual.terminology, undefined);
    // The one refusal this adapter owns: a monolingual pass needs its own
    // guidance, and a target that declares none cannot run one.
    assert.throws(() => toReviewJob(target, { showSource: false }), /has no monolingualPromptPath/);
  });
});

test('review-init seeds a precomputed row `pass` and leaves every other row pending', async () => {
  await withTarget(async (_dir, target, store) => {
    await store.initialize(
      toRecords([
        row(
          2,
          'A-1',
          { title: 'Real title', description: 'Real prose.' },
          { title: 'Vrai titre', description: 'Vraie prose.' },
        ),
        row(3, 'A-2', TOMBSTONE, TOMBSTONE_FR),
        // Same tombstone source, but the French drifted: it must reach the reviewer.
        row(4, 'A-3', TOMBSTONE, { ...TOMBSTONE_FR, title: 'ANNULÉE' }),
      ]),
    );

    const result = await initializeReview(store.review, {
      job: toReviewJob(target, { showSource: true }),
      corpus: await store.items(),
    });
    assert.equal(result.itemCount, 3);
    assert.equal(result.settledCount, 1);

    const snapshot = await store.review(result.runId).snapshot();
    assert.deepEqual(
      snapshot.map((item) => `${item.identifier}=${item.outcome}`),
      ['A-1=pending', 'A-2=pass', 'A-3=pending'],
    );
    // Seeded `pass` carries no proposal, so every consumer falls back to the
    // corpus wording exactly as it does for a reviewed `pass`.
    assert.deepEqual(
      snapshot.filter((item) => item.outcome === 'pass').map((item) => item.proposals),
      [null],
    );

    // Idempotent by derivation: the same corpus and the same job find the run
    // that is already there rather than building a second one.
    const again = await initializeReview(store.review, {
      job: toReviewJob(target, { showSource: true }),
      corpus: await store.items(),
    });
    assert.equal(again.runId, result.runId);
    assert.equal(again.created, false);
  });
});
