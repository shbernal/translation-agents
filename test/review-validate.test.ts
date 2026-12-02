// French orthotypography reaching an accepted reviewer proposal.
//
// `validateReview` is the library's, and the rule it enforces is tested there.
// What is tested here is the wiring, which is ours and is the thing that would
// break silently: `toReviewJob` carries the `TranslationJob`, the translation
// job carries `typographyFor(targetLang)` as `normalize`, and the library
// normalizes a proposal at the one line where it is accepted. Drop any link in
// that chain and a clean corpus comes back inconsistent the moment a reviewer's
// column is taken - which is the corpus-wide defect the module exists to
// prevent, arriving through the one path that does not go through
// `validateResponse`.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { validateReview } from 'translation-harness';
import { toReviewJob } from '../src/core/harness-adapter.ts';
import type { TargetConfig } from '../src/core/types.ts';
import type { RegisteredTarget } from '../src/targets/index.ts';

/** Written as escapes on purpose: an expectation that spells these out
 * literally is indistinguishable from one holding a plain space, which is the
 * whole difficulty with no-break spaces. The guillemets and the apostrophe are
 * escaped alongside them for one reason - what a French typography test asserts
 * is which codepoint, never what it looks like in an editor. */
const NBSP = '\u00A0';
const NNBSP = '\u202F';
const LAQUO = '\u00AB';
const RAQUO = '\u00BB';
const APOS = '\u2019';

function config(targetLang: string): TargetConfig {
  return {
    id: 't',
    title: 'Test target',
    sourceLang: 'English',
    targetLang,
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
    validators: [],
    export: { sheet: 'Out', columns: [{ kind: 'identifier', header: 'Identifier' }] },
    review: { promptPath: 'prompts/review.md' },
  };
}

/** A target directory holding the two prompts a review job reads. */
function withTarget<T>(targetLang: string, fn: (target: RegisteredTarget) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'xt-review-validate-'));
  mkdirSync(join(dir, 'prompts'), { recursive: true });
  writeFileSync(join(dir, 'prompts', 'review.md'), 'Review it.\n', 'utf8');
  writeFileSync(join(dir, 'prompts', 'translate.md'), 'Translate it.\n', 'utf8');
  // A target directory is not complete without its language card: `toJob`
  // reads it on the way to building the job. English prompts against an
  // English source, so the rule holds whatever `targetLang` is.
  writeFileSync(
    join(dir, 'languages.yaml'),
    `source: English\ntarget: ${targetLang}\nprompts: English\n`,
    'utf8',
  );
  try {
    return fn({ config: config(targetLang), dir });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const response = (proposals: Record<string, string | null>) => ({
  identifier: 'A.1',
  verdict: 'change_proposed',
  severity: null,
  confidence: null,
  issues: [],
  proposals,
});

test('an accepted proposal is normalized where it is accepted', () => {
  withTarget('French', (target) => {
    const job = toReviewJob(target, { showSource: true });
    const parsed = validateReview(
      job,
      'A.1',
      response({
        title: "l'acces",
        description: `${LAQUO}journal${RAQUO} du systeme : voir`,
      }),
    );
    assert.equal(parsed.proposals.title, `l${APOS}acces`);
    assert.equal(
      parsed.proposals.description,
      `${LAQUO}${NNBSP}journal${NNBSP}${RAQUO} du systeme${NBSP}: voir`,
    );
  });
});

test('a field the reviewer left alone stays null rather than becoming a string', () => {
  withTarget('French', (target) => {
    const job = toReviewJob(target, { showSource: true });
    const parsed = validateReview(job, 'A.1', response({ title: "l'acces", description: null }));
    assert.equal(parsed.proposals.description, null);
  });
});

test('a non-French target normalizes nothing', () => {
  withTarget('Spanish', (target) => {
    const job = toReviewJob(target, { showSource: true });
    const parsed = validateReview(job, 'A.1', response({ title: "l'acces", description: null }));
    assert.equal(parsed.proposals.title, "l'acces");
  });
});
