// The quality gate as this project composes it. The structural checks and the
// counting loop belong to `translation-harness` and are tested there; what is
// tested here is the composition - our validators, our normalizer, our modal
// tables - because a passing library and a passing target config can still be
// wired together wrong.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_THRESHOLDS,
  genericReviewReasons,
  missingReferences,
  modalForceShiftsFor,
  TransientFailure,
  type TranslationJob,
  validateResponse,
} from 'translation-harness';
import { typographyFor } from '../src/core/typography.ts';
import { modalForceShifts } from '../src/targets/grundschutz-2023/modals.ts';
import { GERMAN_MODAL_LEVELS } from '../src/targets/grundschutz-2023-de/modals.ts';

const REF = /\b[A-Z]{2}-\d+(?:\(\d+\))?\b/g;

// The same four attachments `harness-adapter.ts` makes for a real target, minus
// the glossary: a field list, a template, this project's validators and its
// orthotypography.
const job: TranslationJob = {
  id: 'test',
  sourceLang: 'English',
  targetLang: 'French',
  fields: [
    { key: 'name', label: 'Name', translate: true, required: true },
    { key: 'description', label: 'Description', translate: true, required: false },
  ],
  promptTemplate: 'DOMAIN GUIDANCE',
  validators: [(ctx) => missingReferences(REF, ctx)],
  normalize: typographyFor('French'),
};

const goodValue = {
  identifier: 'AC-1',
  translations: { name: 'Politique', description: 'Voir AC-2 et AC-3.' },
  warnings: [],
};

test('a clean response yields no review reasons', () => {
  const source = { name: 'Policy', description: 'See AC-2 and AC-3.' };
  const result = validateResponse(job, source, 'AC-1', goodValue);
  assert.deepEqual(result.translations, { name: 'Politique', description: 'Voir AC-2 et AC-3.' });
  assert.deepEqual(result.reviewReasons, []);
});

test('identifier mismatch is a hard failure', () => {
  const source = { name: 'Policy', description: 'x' };
  assert.throws(() => validateResponse(job, source, 'AC-9', goodValue), TransientFailure);
});

test('blank source field must translate to null', () => {
  const source = { name: 'Policy', description: null };
  const value = {
    identifier: 'AC-1',
    translations: { name: 'Politique', description: 'oops' },
    warnings: [],
  };
  assert.throws(() => validateResponse(job, source, 'AC-1', value), /blank/i);
});

test('a non-empty translation is required for a non-blank source', () => {
  const source = { name: 'Policy', description: 'text' };
  const value = {
    identifier: 'AC-1',
    translations: { name: 'Politique', description: '' },
    warnings: [],
  };
  assert.throws(() => validateResponse(job, source, 'AC-1', value), /non-empty/);
});

test('dropped control references become a review reason', () => {
  const source = { name: 'Policy', description: 'See AC-2 and AC-3.' };
  const value = {
    identifier: 'AC-1',
    translations: { name: 'Politique', description: 'Voir AC-2.' },
    warnings: [],
  };
  const result = validateResponse(job, source, 'AC-1', value);
  assert.ok(result.reviewReasons.some((r) => r.includes('AC-3')));
});

test('model warnings surface as review reasons', () => {
  const source = { name: 'Policy', description: 'See AC-2 and AC-3.' };
  const value = { ...goodValue, warnings: ['ambiguous term'] };
  const result = validateResponse(job, source, 'AC-1', value);
  assert.ok(result.reviewReasons.some((r) => r.includes('ambiguous term')));
});

test('an accepted value reaches translations already normalized', () => {
  // The `normalize` hook runs at the assignment, so `target_json`, the review
  // snapshot and the workbook all see one canonical text. This is the whole
  // reason typography is attached to the job rather than applied at export.
  const source = { name: 'Policy', description: "The system's log" };
  const value = {
    identifier: 'AC-1',
    translations: { name: "l'acces", description: '« journal » du systeme : voir' },
    warnings: [],
  };
  const result = validateResponse(job, source, 'AC-1', value);
  assert.equal(result.translations.name, 'l’acces');
  assert.equal(result.translations.description, '« journal » du systeme : voir');
});

test('generic checks flag bracket drift and identical output', () => {
  const reasons = (source: string, translated: string) =>
    genericReviewReasons(source, translated, DEFAULT_THRESHOLDS);
  assert.ok(reasons('a [x] b', 'a b').some((r) => r.includes('bracket')));
  assert.ok(reasons('same', 'same').some((r) => r.includes('identical')));
});

const modalCtx = (source: Record<string, string | null>, translated: Record<string, string>) => ({
  identifier: 'X.1.A1',
  source,
  translated,
});

test('matching modal force yields no reason', () => {
  const shifts = modalForceShifts(
    modalCtx(
      { description: 'The key MUST be stored separately. Logs SHOULD be checked.' },
      {
        description: 'La clé DOIT être conservée séparément. Les journaux DEVRAIENT être vérifiés.',
      },
    ),
  );
  assert.deepEqual(shifts, []);
});

test('a MUST rendered as an advisory impersonal is flagged', () => {
  // The real defect this exists for: `il convient de` is good French carrying no
  // modal verb, so the obligation silently becomes a suggestion.
  const shifts = modalForceShifts(
    modalCtx(
      { description: 'In particular, the network transitions MUST be considered.' },
      { description: 'Il convient notamment de prendre en compte les passerelles réseau.' },
    ),
  );
  assert.equal(shifts.length, 1);
  assert.match(shifts[0]!, /MUST 1 -> 0/);
});

test('a MUST swapped for a SHOULD is flagged even though the total matches', () => {
  const shifts = modalForceShifts(
    modalCtx({ description: 'It MUST be encrypted.' }, { description: 'Il DEVRAIT être chiffré.' }),
  );
  assert.equal(shifts.length, 1);
  assert.match(shifts[0]!, /MUST 1 -> 0/);
  assert.match(shifts[0]!, /SHOULD 0 -> 1/);
});

test('a lowercase source modal mirrored in lowercase is not a shift', () => {
  // BSI's own casing is inconsistent: a lowercase `should` appears among the
  // capitalised ones, and mirroring it is the correct translation.
  const shifts = modalForceShifts(
    modalCtx(
      { description: 'Reviews should be coordinated. Delays SHOULD be reported.' },
      {
        description:
          'Les contrôles devraient être coordonnés. Les retards DEVRAIENT être signalés.',
      },
    ),
  );
  assert.deepEqual(shifts, []);
});

test('a French surplus is reported too, since it can mean a promoted modal', () => {
  const shifts = modalForceShifts(
    modalCtx(
      { description: 'A register SHOULD list the systems and their owners.' },
      {
        description:
          'Un registre DEVRAIT recenser les systèmes. Il DEVRAIT indiquer leurs responsables.',
      },
    ),
  );
  assert.equal(shifts.length, 1);
  assert.match(shifts[0]!, /SHOULD 1 -> 2/);
});

test('negations carry their modal and do not double-count', () => {
  const shifts = modalForceShifts(
    modalCtx(
      { description: 'Keys MUST NOT be stored with the device. They MUST be separate.' },
      {
        description:
          'Les clés NE DOIVENT PAS être stockées avec l’appareil. Elles DOIVENT être séparées.',
      },
    ),
  );
  assert.deepEqual(shifts, []);
});

test('a passthrough field cannot contribute a phantom source modal', () => {
  // `type` is exported verbatim and never translated, so it is absent from
  // `translated` and must be excluded from the comparison.
  const shifts = modalForceShifts(
    modalCtx(
      { type: 'MUST', description: 'It MUST be encrypted.' },
      { description: 'Il DOIT être chiffré.' },
    ),
  );
  assert.deepEqual(shifts, []);
});

const germanShifts = (source: Record<string, string | null>, translated: Record<string, string>) =>
  modalForceShiftsFor(GERMAN_MODAL_LEVELS, modalCtx(source, translated));

test('matching German modal force yields no reason', () => {
  const shifts = germanShifts(
    {
      description:
        'Der Schlüssel MUSS getrennt aufbewahrt werden. Die Protokolle SOLLTEN geprüft werden.',
    },
    {
      description: 'La clé DOIT être conservée séparément. Les journaux DEVRAIENT être vérifiés.',
    },
  );
  assert.deepEqual(shifts, []);
});

test('a MUSS softened to an advisory impersonal is flagged', () => {
  // The German impersonal passive pulls French toward `il convient de` exactly as
  // the English one did, and the result carries no modal verb at all.
  const shifts = germanShifts(
    { description: 'Insbesondere MÜSSEN die Netzübergänge betrachtet werden.' },
    { description: 'Il convient notamment de prendre en compte les passerelles réseau.' },
  );
  assert.equal(shifts.length, 1);
  assert.match(shifts[0]!, /MUSS 1 -> 0/);
});

test('a SOLLTE rendered DOIT is one level short and another long', () => {
  const shifts = germanShifts(
    { description: 'Die Daten SOLLTEN verschlüsselt werden.' },
    { description: 'Les données DOIVENT être chiffrées.' },
  );
  assert.equal(shifts.length, 1);
  assert.match(shifts[0]!, /MUSS 0 -> 1/);
  assert.match(shifts[0]!, /SOLLTE 1 -> 0/);
});

test('DÜRFEN NUR counts at MUSS level, however far the qualifier sits', () => {
  // A `DARF NICHT` bigram would miss both of these: `NUR` carries no negation,
  // and German sentence order puts the object between the modal and its `NICHT`.
  const restriction = germanShifts(
    { description: 'Diese Konten DÜRFEN NUR als Notfallkonten dienen.' },
    { description: 'Ces comptes NE DOIVENT servir QUE de comptes d’urgence.' },
  );
  assert.deepEqual(restriction, []);

  const separated = germanShifts(
    { description: 'Benutzer DÜRFEN vertrauliche Daten NICHT vom Betriebssystem kopieren.' },
    {
      description:
        'Les utilisateurs NE DOIVENT PAS copier de données confidentielles depuis le système d’exploitation.',
    },
  );
  assert.deepEqual(separated, []);
});

test('a lowercase kann rendered PEUT reports a KANN surplus', () => {
  // German Grundschutz has no capitalised MAY level, so every French `PEUT` is a
  // permission the source never granted - which is what keeps the level in the
  // table despite a source count of zero.
  const shifts = germanShifts(
    { description: 'Die Prüfung kann durch Dritte erfolgen.' },
    { description: 'Le contrôle PEUT être réalisé par des tiers.' },
  );
  assert.equal(shifts.length, 1);
  assert.match(shifts[0]!, /KANN 0 -> 1/);
});
