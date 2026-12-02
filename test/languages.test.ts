// The language card, both halves of it.
//
// The card is three lines of YAML beside a target's prompts and it makes two
// claims. The first two lines restate `config.ts`, so the risk is drift: a card
// that says English about a German target is worse than no card, because it
// reads as settled. The third line is the claim nothing else makes, and it is
// checked when a flow launches rather than here - what this file pins is that
// the rule behaves, and which targets currently satisfy it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertPromptLanguage,
  parseLanguageCard,
  readLanguageCard,
} from '../src/core/languages.ts';
import { getTarget, TARGET_IDS } from '../src/targets/index.ts';

test('every target has a card, and it agrees with its config', () => {
  for (const id of TARGET_IDS) {
    const { config, dir } = getTarget(id);
    const card = readLanguageCard(dir, id);
    assert.equal(card.source, config.sourceLang, `${id}: card source drifted from sourceLang`);
    assert.equal(card.target, config.targetLang, `${id}: card target drifted from targetLang`);
  }
});

test('a prompt is written in the origin language or the destination language', () => {
  // Recorded as a list rather than asserted over the registry, because the one
  // target that fails is a real finding and not a fixture: `grundschutz-2023-de`
  // reads German and writes French, and both its prompts are in English. It
  // will not launch a pass until they are rewritten. A target added to this
  // list is a target whose next run is blocked, so the list only ever shrinks.
  const failing = TARGET_IDS.filter((id) => {
    const { dir } = getTarget(id);
    try {
      assertPromptLanguage(readLanguageCard(dir, id), id);
      return false;
    } catch {
      return true;
    }
  });
  assert.deepEqual(failing, ['grundschutz-2023-de']);
});

test('the rule accepts either language of the pair and refuses a third', () => {
  const pair = { source: 'German', target: 'French' };
  assert.doesNotThrow(() => assertPromptLanguage({ ...pair, prompts: 'German' }, 't'));
  assert.doesNotThrow(() => assertPromptLanguage({ ...pair, prompts: 'French' }, 't'));
  assert.throws(
    () => assertPromptLanguage({ ...pair, prompts: 'English' }, 't'),
    /prompts in English, which is neither the origin language \(German\)/,
  );
});

test('a malformed card is rejected with the target named', () => {
  assert.throws(
    () => parseLanguageCard('source: English\ntarget: French\n', 'x'),
    /missing 'prompts'/,
  );
  assert.throws(
    () => parseLanguageCard('source: English\ntarget: French\nprompts: ""\n', 'x'),
    /missing 'prompts'/,
  );
  assert.throws(() => parseLanguageCard('- English\n', 'x'), /must be a mapping/);
  assert.throws(
    () =>
      parseLanguageCard(
        'source: English\ntarget: French\nprompts: English\nregister: formal\n',
        'x',
      ),
    /unexpected field\(s\) register/,
  );
});

test('a flow will not launch for a target whose prompts are in a third language', async () => {
  // The check lives in `toJob`, which every flow passes through: `toReviewJob`
  // carries a `TranslationJob`, so translate and review cannot disagree.
  const { toJob } = await import('../src/core/harness-adapter.ts');
  assert.throws(() => toJob(getTarget('grundschutz-2023-de')), /neither the origin language/);
  assert.doesNotThrow(() => toJob(getTarget('grundschutz-2023')));
});
