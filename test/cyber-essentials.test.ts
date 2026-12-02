// Drift guards for the one target whose source workbook is not what was
// received but a decomposition of it.
//
// The target rests on a claim about the received workbook: that its `Text`
// column is derived, and that every requirement's own text splits cleanly into
// a preamble and a lead-in its children quote verbatim. `decompose` refuses to
// return unless that holds, so most of what is checked here is that the claim
// is still true of the file on disk, and that the committed .xlsx is what the
// generator produces from it. If NCSC reships the workbook shaped differently,
// these fail rather than the French going quietly wrong.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ingestSource, sourceWorkbookPath } from '../src/core/ingest.ts';
import { loadSheet, saveWorkbook } from '../src/core/xlsx.ts';
import {
  ancestorReferences,
  buildSourceWorkbook,
  CORPUS_HEADERS,
  CORPUS_SHEET,
  composeNestedText,
  composeOwnText,
  decompose,
  parentReference,
} from '../src/targets/cyber-essentials/corpus.ts';
import { compareReferences, loadFrenchStems } from '../src/targets/cyber-essentials/stems.ts';
import { getTarget } from '../src/targets/index.ts';

const PROJECT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_ROOT = join(PROJECT_ROOT, 'data');
const TARGET_DIR = join(PROJECT_ROOT, 'src', 'targets', 'cyber-essentials');

const target = getTarget('cyber-essentials');
const { config } = target;
const { requirements, report } = decompose(DATA_ROOT);
const byReference = new Map(requirements.map((r) => [r.reference, r]));

// --- The claim the target rests on -----------------------------------------

test('the received workbook still decomposes, at the size it was measured at', () => {
  assert.equal(report.rows, 79);
  assert.equal(report.stems, 15);
  // Not translating the nested column is the whole saving. If these converge,
  // the workbook has stopped repeating its ancestors and the target's shape is
  // no longer earning anything.
  assert.equal(report.translatableWords, 2735);
  assert.equal(report.nestedWords, 3906);
});

test('every row carries at least one translatable half', () => {
  for (const requirement of requirements) {
    assert.ok(
      requirement.preamble !== null || requirement.stem !== null,
      `${requirement.reference} has neither a preamble nor a lead-in`,
    );
  }
});

test('a row has a lead-in exactly when it has children', () => {
  const hasChildren = new Set(
    requirements.map((r) => r.parent).filter((p): p is string => p !== null),
  );
  for (const requirement of requirements) {
    assert.equal(
      requirement.stem !== null,
      hasChildren.has(requirement.reference),
      `${requirement.reference}: lead-in present=${requirement.stem !== null}, ` +
        `has children=${hasChildren.has(requirement.reference)}`,
    );
  }
});

test('the corpus is a tree: every parent exists and no reference is its own ancestor', () => {
  for (const requirement of requirements) {
    for (const ancestor of ancestorReferences(requirement.reference)) {
      assert.ok(
        byReference.has(ancestor),
        `${requirement.reference}: missing ancestor ${ancestor}`,
      );
      assert.notEqual(ancestor, requirement.reference);
    }
    assert.equal(requirement.parent, parentReference(requirement.reference));
  }
});

test('nesting is at most three deep, which is what the prompt context assumes', () => {
  const deepest = Math.max(...requirements.map((r) => ancestorReferences(r.reference).length));
  assert.equal(deepest, 2);
});

// --- Composition, in both directions ---------------------------------------

test('composing the atoms reproduces the received text exactly', () => {
  const stemFor = (reference: string) => byReference.get(reference)?.stem ?? null;
  const received = loadSheet(
    join(DATA_ROOT, 'source', 'cyber-essentials', 'original', 'cyber-essentials-requirements.xlsx'),
    'Requirements',
  );
  const norm = (value: string | null) =>
    (value ?? '')
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .trim();

  let checked = 0;
  for (let row = 2; row <= received.rowCount; row++) {
    const reference = norm(received.text(row, 2));
    if (reference === '') continue;
    const requirement = byReference.get(reference);
    assert.ok(requirement, `no decomposed row for ${reference}`);
    const ownText = composeOwnText(requirement.preamble, requirement.stem);
    assert.equal(ownText, norm(received.text(row, 10)), `${reference}: own text`);
    assert.equal(
      composeNestedText(reference, ownText, stemFor),
      norm(received.text(row, 9)),
      `${reference}: nested text`,
    );
    checked++;
  }
  assert.equal(checked, requirements.length);
});

test('the derived export column composes French, never the source', () => {
  // A fake corpus where every atom is recognisably French. If the nested column
  // is built from the source instead of the translation, or from a parent's own
  // text instead of its lead-in, one of these shows up as English.
  const rows = requirements.map((r) => ({
    identifier: r.reference,
    source: { preamble: r.preamble, stem: r.stem } as Record<string, string | null>,
    target: {
      preamble: r.preamble === null ? null : `FR-P<${r.reference}>`,
      stem: r.stem === null ? null : `FR-S<${r.reference}>`,
    } as Record<string, string | null>,
  }));
  const derived = config.derived?.(rows);
  assert.ok(derived, 'the target must publish a derived hook');

  for (const requirement of requirements) {
    const produced = derived.get(requirement.reference);
    assert.ok(produced, `no derived fields for ${requirement.reference}`);
    const nested = produced.nestedTextFr as string;
    // Every ancestor contributes its own *lead-in*, in French, and nothing else.
    for (const ancestor of ancestorReferences(requirement.reference)) {
      assert.ok(
        nested.includes(`[${ancestor} - FR-S<${ancestor}>]`),
        `${requirement.reference}: missing French lead-in of ${ancestor}`,
      );
      assert.ok(
        !nested.includes(`FR-P<${ancestor}>`),
        `${requirement.reference}: quoted ${ancestor}'s preamble, not its lead-in`,
      );
    }
    if (requirement.preamble !== null) {
      assert.ok(nested.includes(`FR-P<${requirement.reference}>`));
    }
  }
});

// --- The committed workbook -------------------------------------------------

test('the committed source workbook is what the generator produces', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ce-source-'));
  try {
    const fresh = saveWorkbook(
      buildSourceWorkbook(requirements, loadFrenchStems(TARGET_DIR)),
      join(dir, 'cyber-essentials.xlsx'),
    );
    const built = loadSheet(fresh, CORPUS_SHEET);
    const committed = loadSheet(sourceWorkbookPath(DATA_ROOT, config), CORPUS_SHEET);

    assert.equal(built.rowCount, committed.rowCount, 'row count');
    assert.equal(built.columnCount, committed.columnCount, 'column count');
    for (let row = 1; row <= built.rowCount; row++) {
      for (let col = 1; col <= built.columnCount; col++) {
        assert.equal(
          built.text(row, col),
          committed.text(row, col),
          `cell r${row}c${col} differs; run 'node scripts/build-cyber-essentials-workbook.ts'`,
        );
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the generated workbook matches what the config says it maps', () => {
  const sheet = loadSheet(sourceWorkbookPath(DATA_ROOT, config), CORPUS_SHEET);
  CORPUS_HEADERS.forEach((header, i) => {
    assert.equal(sheet.text(1, i + 1), header, `header ${i + 1}`);
  });
  assert.equal(config.source.dimensions?.cols, CORPUS_HEADERS.length);
  assert.equal(config.source.dimensions?.rows, requirements.length + 1);
  for (const field of config.source.fields) {
    assert.ok(
      field.sourceColumn >= 1 && field.sourceColumn <= CORPUS_HEADERS.length,
      `field '${field.key}' maps column ${field.sourceColumn}, outside the sheet`,
    );
  }
});

test('ingestion reads the generated workbook into the rows the corpus describes', () => {
  const rows = ingestSource(DATA_ROOT, config);
  assert.equal(rows.length, requirements.length);
  rows.forEach((row, i) => {
    const requirement = requirements[i];
    assert.ok(requirement);
    assert.equal(row.identifier, requirement.reference);
    assert.equal(row.source.preamble, requirement.preamble);
    assert.equal(row.source.stem, requirement.stem);
  });
});

// --- The lead-in file -------------------------------------------------------

test('every committed French lead-in names a row that has one', () => {
  const stems = loadFrenchStems(TARGET_DIR);
  for (const reference of Object.keys(stems)) {
    const requirement = byReference.get(reference);
    assert.ok(requirement, `stems.fr.json names unknown row ${reference}`);
    assert.notEqual(
      requirement.stem,
      null,
      `stems.fr.json gives ${reference} a lead-in, but it has no children`,
    );
  }
});

test('a row carries the French lead-ins of exactly its own ancestors', () => {
  const stems = loadFrenchStems(TARGET_DIR);
  const rows = ingestSource(DATA_ROOT, config);
  for (const row of rows) {
    const expected = ancestorReferences(row.identifier)
      .map((ancestor) => (stems[ancestor] ? `${ancestor}: ${stems[ancestor]}` : null))
      .filter((line): line is string => line !== null);
    assert.equal(
      row.source.ancestorsFr ?? null,
      expected.length ? expected.join('\n') : null,
      `${row.identifier}: French ancestor block`,
    );
  }
});

// The two-phase order's load-bearing property, measured rather than argued:
// committing the French lead-ins must release the rows that quote one and leave
// every row that publishes one standing. A lead-in written onto a row that also
// has a preamble would reset it - `precomputed` is all-or-nothing and declines
// that row - so phase 2 would re-ask a model for a stem a human had just read,
// and `derived` would publish the new wording while the descendants continued
// the committed one. Nothing downstream reports that, so it is caught here.
test('committing the lead-ins resets exactly the rows that quote one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ce-reset-'));
  try {
    const stems = Object.fromEntries(
      requirements
        .filter((r) => r.stem !== null)
        .map((r) => [r.reference, `stand-in ${r.reference}`]),
    );
    const ingestAt = (dataRoot: string, french: Record<string, string>) => {
      const path = join(dataRoot, 'source', config.id);
      mkdirSync(path, { recursive: true });
      saveWorkbook(buildSourceWorkbook(requirements, french), join(path, config.source.workbook));
      return ingestSource(dataRoot, config);
    };
    const before = ingestAt(join(dir, 'empty'), {});
    const after = ingestAt(join(dir, 'filled'), stems);

    const priorHash = new Map(before.map((row) => [row.identifier, row.inputHash]));
    const reset = after
      .filter((row) => priorHash.get(row.identifier) !== row.inputHash)
      .map((row) => row.identifier);
    const quotesALeadIn = requirements.filter((r) => r.parent !== null).map((r) => r.reference);

    assert.deepEqual(reset, quotesALeadIn, 'the reset set is the rows with an ancestor, exactly');
    assert.equal(reset.length, 57);

    const publishesItsOwn = requirements
      .filter((r) => r.stem !== null && r.preamble !== null)
      .map((r) => r.reference);
    assert.equal(publishesItsOwn.length, 10);
    for (const reference of publishesItsOwn) {
      assert.ok(
        !reset.includes(reference),
        `${reference} publishes a lead-in and has a preamble, so it must not reset: ` +
          'phase 2 would retranslate a stem a human validated in phase 1',
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('references sort in document order', () => {
  const sorted = ['4.7.2', '1.1', '4.7', '1.1.2.1', '10.1', '2.2', '1.1.2'].sort(compareReferences);
  assert.deepEqual(sorted, ['1.1', '1.1.2', '1.1.2.1', '2.2', '4.7', '4.7.2', '10.1']);
});

// --- Guardrails -------------------------------------------------------------

test('a bullet turned into a standalone sentence is sent to review', () => {
  const ctx = {
    identifier: '1.1.1',
    source: { bullet: '1', preamble: 'change default administrative passwords', stem: null },
    translated: { preamble: 'Modifier les mots de passe par défaut.', stem: null },
  };
  const problems = config.validators.flatMap((v) => v(ctx));
  assert.equal(problems.length, 1);
  assert.match(problems[0] as string, /continue the lead-in/);
});

test('a bullet that stays a continuation passes', () => {
  const ctx = {
    identifier: '1.1.1',
    source: { bullet: '1', preamble: 'change default administrative passwords', stem: null },
    translated: { preamble: 'modifier les mots de passe par défaut', stem: null },
  };
  assert.deepEqual(
    config.validators.flatMap((v) => v(ctx)),
    [],
  );
});

test('a dropped figure is sent to review', () => {
  const ctx = {
    identifier: '3.1.4',
    source: { bullet: '4', preamble: null, stem: 'be updated within 14 days* of release, where:' },
    translated: { preamble: null, stem: 'être mises à jour dans un délai de quelques jours :' },
  };
  const problems = config.validators.flatMap((v) => v(ctx));
  assert.equal(problems.length, 1);
  assert.match(problems[0] as string, /figures dropped or changed: 14/);
});

test('a lost bullet marker is sent to review', () => {
  const ctx = {
    identifier: '2.1',
    source: {
      bullet: null,
      preamble: 'Aim\n• reduce vulnerabilities\n• provide services',
      stem: null,
    },
    translated: {
      preamble: 'Objectif\n• réduire les vulnérabilités\nfournir les services',
      stem: null,
    },
  };
  const problems = config.validators.flatMap((v) => v(ctx));
  assert.equal(problems.length, 1);
  assert.match(problems[0] as string, /2 bullet markers in source, 1 in French/);
});

test('an ancestor reference the prose never repeats is not reported as dropped', () => {
  // The regression that shaped these validators: four passthrough columns exist
  // to carry references and ancestor text, and a guardrail reading the whole
  // source record reports every one of them as missing from every descendant.
  const ctx = {
    identifier: '4.7.1.1',
    source: {
      bullet: '1.1',
      ceId: 'CE_04.07.01.01',
      parent: '4.7.1',
      ancestorsEn:
        '4.7: Where authentication is carried out using a password:\n4.7.1: at least one of:',
      nestedTextEn: '[4.7 - ...] [4.7.1 - ...] multi-factor authentication (see above)',
      preamble: 'multi-factor authentication (see above)',
      stem: null,
    },
    translated: { preamble: 'authentification multifacteur (voir ci-dessus)', stem: null },
  };
  assert.deepEqual(
    config.validators.flatMap((v) => v(ctx)),
    [],
  );
});

test('a lead-in-only row is precomputed from the committed French, never re-asked', () => {
  const precomputed = config.precomputed;
  assert.ok(precomputed, 'the target must precompute its lead-in-only rows');

  // The five mid-level rows: null preamble, so the stem is the whole row.
  assert.deepEqual(
    precomputed({
      preamble: null,
      stem: 'at least one of:',
      ownStemFr: "l'un au moins des éléments suivants :",
    }),
    {
      preamble: null,
      stem: "l'un au moins des éléments suivants :",
    },
  );

  // Before a human has read the lead-ins the column is empty, and the row has
  // to reach the model like any other. This is phase 1.
  assert.equal(precomputed({ preamble: null, stem: 'at least one of:', ownStemFr: null }), null);
  assert.equal(precomputed({ preamble: null, stem: 'at least one of:', ownStemFr: '   ' }), null);

  // A row with real text of its own is not settled by its lead-in alone, even
  // once the lead-in is committed: `precomputed` is all-or-nothing per row.
  assert.equal(
    precomputed({
      preamble: 'For all firewalls, your organisation must:',
      stem: 'x',
      ownStemFr: 'y',
    }),
    null,
  );
});

test('exactly the five lead-in-only rows are the ones precomputation can settle', () => {
  // If this set changes, NCSC reshaped the document and the two-phase order in
  // docs/cyber-essentials.md has to be re-read rather than patched.
  const leadInOnly = requirements.filter((r) => !r.preamble && r.stem).map((r) => r.reference);
  assert.deepEqual(leadInOnly, ['1.1.2', '3.1.4', '4.7.1', '4.7.2', '4.7.3']);

  // And every one of them has a parent, which is why they reset on re-init and
  // why leaving them to a second model pass was a divergence risk at all.
  for (const reference of leadInOnly)
    assert.ok(parentReference(reference), `${reference} should have a parent`);
});
