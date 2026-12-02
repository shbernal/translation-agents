import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { FieldValue } from 'translation-harness';
import { registerMockProvider, runTranslation, validateResponse } from 'translation-harness';
import { exportWorkbook } from '../src/core/export.ts';
import { toJob, toRecords } from '../src/core/harness-adapter.ts';
import { ingestSource } from '../src/core/ingest.ts';
import { openStore } from '../src/core/registry.ts';
import { loadSheet, saveWorkbook } from '../src/core/xlsx.ts';
import { getTarget } from '../src/targets/index.ts';
import {
  buildSourceWorkbook,
  CORPUS_FIELDS,
  CORPUS_HEADERS,
  corpusDir,
  type GlossaryEntry,
  readCorpus,
} from '../src/targets/kubernetes-glossary/corpus.ts';

const PROJECT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_ROOT = join(PROJECT_ROOT, 'data');
const CORPUS = corpusDir(DATA_ROOT);

const target = getTarget('kubernetes-glossary');
const { config } = target;

const en = readCorpus(CORPUS, 'en');
const fr = readCorpus(CORPUS, 'fr');

interface Meta {
  commit: string;
  license: string;
  languages: Record<string, number>;
  files: Record<string, string>;
}
const meta = JSON.parse(readFileSync(join(CORPUS, 'meta.json'), 'utf8')) as Meta;

// --- Provenance ------------------------------------------------------------
//
// The corpus is third-party material redistributed here under CC BY 4.0. What
// makes that honest is that it is unaltered, and the only way to keep saying so
// is to check. `meta.json` was written by the extraction, so an edit on either
// side of the boundary shows up as a hash that no longer agrees.

test('the committed corpus is byte-identical to what the extraction recorded', () => {
  for (const name of ['en.jsonl', 'fr.jsonl']) {
    const digest = createHash('sha256')
      .update(readFileSync(join(CORPUS, name)))
      .digest('hex');
    assert.equal(digest, meta.files[name], `${name} differs from meta.json`);
  }
  assert.equal(meta.license, 'CC-BY-4.0');
  assert.match(meta.commit, /^[0-9a-f]{40}$/);
  assert.equal(en.length, meta.languages.en);
  assert.equal(fr.length, meta.languages.fr);
  assert.ok(readFileSync(join(CORPUS, 'LICENSE'), 'utf8').includes('Creative Commons'));
});

// --- The generated workbook ------------------------------------------------

test('the committed workbook is what the corpus builds', () => {
  const sheet = loadSheet(
    join(DATA_ROOT, 'source', 'kubernetes-glossary', config.source.workbook),
    config.source.sheet,
  );
  CORPUS_HEADERS.forEach((header, i) => {
    assert.equal(sheet.text(1, i + 1), header, `header ${i + 1}`);
  });
  assert.equal(sheet.rowCount, en.length + 1);
  en.forEach((entry, i) => {
    const row = i + 2;
    assert.equal(sheet.text(row, 1), entry.identifier, `row ${row} identifier`);
    CORPUS_FIELDS.forEach((key, c) => {
      assert.equal(sheet.text(row, c + 2), entry.fields[key] ?? null, `row ${row} ${key}`);
    });
  });
});

test('rebuilding the workbook produces the same cells', () => {
  // Byte comparison would be a comparison of zip metadata; the invariant is the
  // sheet. Run `node scripts/build-glossary-workbook.ts` when this fails.
  const dir = mkdtempSync(join(tmpdir(), 'xt-glossary-build-'));
  try {
    const path = join(dir, 'rebuilt.xlsx');
    saveWorkbook(buildSourceWorkbook(en), path);
    const rebuilt = loadSheet(path, config.source.sheet);
    const committed = loadSheet(
      join(DATA_ROOT, 'source', 'kubernetes-glossary', config.source.workbook),
      config.source.sheet,
    );
    assert.equal(rebuilt.rowCount, committed.rowCount);
    assert.equal(rebuilt.columnCount, committed.columnCount);
    for (let row = 1; row <= committed.rowCount; row++) {
      for (let col = 1; col <= committed.columnCount; col++) {
        assert.equal(rebuilt.text(row, col), committed.text(row, col), `cell ${row}:${col}`);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// --- Ingest ----------------------------------------------------------------

test('ingest reads every entry, in corpus order, blanks intact', () => {
  const rows = ingestSource(DATA_ROOT, config);
  assert.equal(rows.length, en.length);
  assert.deepEqual(
    rows.map((r) => r.identifier),
    en.map((e) => e.identifier),
  );
  // A missing field must arrive as null, not as ''. The difference is the whole
  // blank-source contract: null means "this entry has no detail", and '' would
  // mean "its detail is empty text", which the guardrail answers differently.
  const blanks = rows.flatMap((r) =>
    Object.entries(r.source)
      .filter(([, v]) => v === null)
      .map(([k]) => k),
  );
  assert.deepEqual(
    blanks.reduce<Record<string, number>>((acc, k) => {
      acc[k] = (acc[k] ?? 0) + 1;
      return acc;
    }, {}),
    { shortDescription: 4, detail: 2 },
  );
  assert.ok(rows.every((r) => typeof r.source.title === 'string'));
});

// --- The whole lifecycle, offline ------------------------------------------

test('init, translate and export run end to end on the public corpus', async (t) => {
  registerMockProvider();
  const dir = mkdtempSync(join(tmpdir(), 'xt-glossary-run-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const store = openStore(join(dir, 'registry.sqlite3'), { pathBase: dir });
  const rows = ingestSource(DATA_ROOT, config);
  const { inserted } = await store.initialize(toRecords(rows));
  assert.equal(inserted, rows.length);

  const summary = await runTranslation(store, toJob(target), await store.selectCandidates({}), {
    cwd: PROJECT_ROOT,
    workDir: join(dir, 'work'),
    provider: 'mock',
    timeoutSeconds: 30,
    maxAttempts: 2,
    delaySeconds: 0,
    concurrency: 8,
  });
  assert.equal(summary.failed, 0, JSON.stringify(summary));
  assert.equal(summary.succeeded + summary.review_required, rows.length);

  // Every attempt keeps its evidence, and the registry knows where it is.
  const attempts = store.db.prepare('SELECT COUNT(*) AS n FROM attempts').get() as { n: number };
  assert.equal(attempts.n, rows.length);

  const outputPath = join(dir, 'kubernetes-glossary.xlsx');
  exportWorkbook(store.db, config, { dataRoot: DATA_ROOT, outputPath, allowPartial: true });
  const out = loadSheet(outputPath, config.export.sheet);
  assert.equal(out.rowCount, rows.length + 1);
  assert.equal(out.text(1, 1), 'Term ID');
  assert.equal(out.text(2, 1), en[0]!.identifier);
  // Column 4 is the French short description; the mock prefixes what it is
  // given, so this is where its output surfaces in the deliverable.
  assert.match(out.text(2, 4) ?? '', /^mock: /);
  store.close();
});

// --- The human reference, through this project's job -----------------------

/** The French entry for each English one, where upstream has both. */
function alignedPairs(): { source: GlossaryEntry; reference: GlossaryEntry }[] {
  const byId = new Map(fr.map((e) => [e.identifier, e]));
  return en.flatMap((source) => {
    const reference = byId.get(source.identifier);
    return reference ? [{ source, reference }] : [];
  });
}

test('the human French translation, measured through this target', () => {
  const job = toJob(target);
  const pairs = alignedPairs();
  assert.equal(pairs.length, 77, 'two English entries have no French page upstream');

  const structural: string[] = [];
  const reasons = new Map<string, number>();
  let flagged = 0;

  for (const { source, reference } of pairs) {
    const translations: Record<string, FieldValue> = {};
    for (const field of config.source.fields) {
      if (field.translate) translations[field.key] = reference.fields[field.key] ?? null;
    }
    let result: ReturnType<typeof validateResponse>;
    try {
      result = validateResponse(job, source.fields, source.identifier, {
        identifier: source.identifier,
        translations,
        warnings: [],
      });
    } catch (error) {
      structural.push(`${source.identifier}: ${(error as Error).message}`);
      continue;
    }
    if (result.reviewReasons.length) flagged++;
    for (const reason of result.reviewReasons) {
      // Reasons carry their numbers; the kind is the part before the colon.
      const kind = reason.split(':')[0]!;
      reasons.set(kind, (reasons.get(kind) ?? 0) + 1);
    }
  }

  // Three entries fail structurally, and they are the interesting result of
  // this whole test. Each is a French page that answers a field the English no
  // longer asks, or leaves one it does: upstream's French edition tracks an
  // older revision. The structural contract is right to refuse them - from a
  // model, that shape is a row to retry - and pinning them here means the day
  // the corpus is repinned to a newer commit, the change announces itself.
  //
  // The library's own calibration reached the same three entries from the other
  // direction, as length-ratio outliers, and hand-checking them is what
  // established that its flagged rows were true positives rather than a
  // threshold set too tight.
  assert.deepEqual(structural, [
    "cluster-operations: Field 'detail' needs a non-empty translation",
    "control-plane: Field 'detail' needs a non-empty translation",
    "replica-set: Blank source 'shortDescription' must translate to null",
  ]);

  // The library measured a 2.2% generic flag rate on this corpus with its own
  // defaults and no `normalize`. Here, with French orthotypography rewriting the
  // accepted value before it is checked, it is 6 of 77: one length ratio and
  // five bracket counts, the latter being the same stale-link drift the
  // validators below report, arriving through a different door.
  //
  // The bound is what this asserts, not the exact count. A number pinned to the
  // digit would turn any change to a library threshold into a failure here that
  // says nothing about this repo; a bound that far above the measurement only
  // moves when the guardrails have genuinely tightened around real translations.
  const generic =
    (reasons.get('suspicious combined length ratio') ?? 0) +
    (reasons.get('square-bracket count differs from source') ?? 0) +
    (reasons.get('translation is identical to source') ?? 0);
  assert.ok(
    generic / pairs.length < 0.1,
    `generic guardrails flag ${generic}/${pairs.length} human rows: ${JSON.stringify([...reasons])}`,
  );

  // The target's own validators, by contrast, are supposed to fire here: the
  // French edition upstream tracks an older revision, so on some entries it
  // carries links the current English source does not have and drops links it
  // does. That is exactly the drift the check exists to catch, and finding it in
  // committed material is better evidence that it works than any fixture we
  // could write.
  const missing = reasons.get('missing references') ?? 0;
  assert.ok(missing > 0, 'the reference-preservation validators found nothing to say');
  assert.ok(flagged < pairs.length, 'every single human row was flagged; the job is too strict');
});

test('the glossary hook reaches this target when a termbase is supplied', () => {
  // This target ships no terminology of its own, so the hook is dark in a real
  // run. It is still the consumer's hook, and this is the cheapest place to
  // prove the wiring on data anybody can read.
  const job = toJob(target, [
    {
      domain: 'Test',
      source: ['cluster'],
      source_de: [],
      source_nl: [],
      target: ['cluster'],
      only: [],
      except: [],
      origin: [],
      variants: [],
      avoid: [],
      sources: [],
    },
  ]);
  assert.ok(job.promptExtras, 'the adapter left promptExtras unwired');
  // Only the translatable fields are searched, so a term that appears in the
  // passthrough `title` alone must not pull an entry into the prompt.
  assert.match(
    job.promptExtras({ title: 'Cluster', definition: 'A cluster of nodes.' }),
    /cluster/,
  );
  assert.equal(job.promptExtras({ title: 'Cluster', definition: 'A key-value pair.' }), '');
});
