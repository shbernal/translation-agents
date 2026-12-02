#!/usr/bin/env node

// Command-line entry point. `translation-agents --target <id> <command> [options]`
// drives the same lifecycle for every registered target.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  DEFAULT_PROFILES,
  initializeReview,
  type ProviderName,
  parseFields,
  type ReviewStore,
  registerMockProvider,
  registerReviewMockProvider,
  resolveProfile,
  runReview,
  runTranslation,
  type SqliteStore,
  tx,
  utcnow,
} from 'translation-harness';
import type { RunEvent } from 'translation-harness/batch';
import { providerNames } from 'translation-harness/providers';
import { loadPilotIdentifiers, selectPilot, writePilotManifest } from './core/calibration.ts';
import { exportWorkbook } from './core/export.ts';
import { type CombinedEntry, exportCombinedWorkbook } from './core/export-combined.ts';
import { exportExternalReviewWorkbook } from './core/export-external.ts';
import { toJob, toRecords, toReviewJob } from './core/harness-adapter.ts';
import { ingestSource } from './core/ingest.ts';
import { migrateRegistry, openStore } from './core/registry.ts';
import { formatProvenance, reviewStatus, showSourceOf } from './core/review.ts';
import { exportReviewWorkbook } from './core/review-export.ts';
import {
  comparisonLabel,
  exportStagedReviewWorkbook,
  type StagedComparison,
} from './core/review-export-staged.ts';
import { finalizeReview, readReviewDecisions } from './core/review-finalize.ts';
import {
  type AnalysisRow,
  analyzeTerms,
  buildIndex,
  formatAnalysis,
} from './core/term-analysis.ts';
import {
  filterForTarget,
  renderMarkdown,
  sourceTermsFor,
  type TermEntry,
} from './core/termbase.ts';
import { type CorpusRow, formatReport, scanCorpus } from './core/terminology-check.ts';
import { matchProfileFor } from './core/text-match.ts';
import { reviewFieldKeys, type TargetConfig, translatableFields } from './core/types.ts';
import {
  formatReviewTypographyReport,
  formatTypographyReport,
  formatWidthReport,
  type ReviewRowChange,
  scanReviewTypography,
  scanTypography,
  surveyTypographyWidth,
  typographyStyleFor,
} from './core/typography.ts';
import { buildVocabulary } from './core/vocabulary.ts';
import { getTarget, loadTermbaseFor, type RegisteredTarget, TARGET_IDS } from './targets/index.ts';

const PROJECT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// `codex` and `claude` register themselves; the offline providers do not, and
// the library is right not to do it for us - a provider that fabricates
// plausible French should not be one typo away from a production run in a
// library nobody in this repo wrote. They have always been reachable here as
// `--provider mock`, so this is where the opt-in belongs.
//
// Two of them, one per loop. `review-mock` answers a review schema rather than
// a translation one, so the two are separate names and neither can be handed to
// the other's pass by accident.
registerMockProvider();
registerReviewMockProvider();

/** Registered provider names: codex, claude, mock, review-mock. */
const PROVIDERS = providerNames();

interface Paths {
  dataRoot: string;
  workDir: string;
  registryPath: string;
  outputDir: string;
  reviewedDir: string;
}

function resolvePaths(
  target: RegisteredTarget,
  dataRootOpt: string | undefined,
  registryOpt: string | undefined,
): Paths {
  const dataRoot = dataRootOpt ? absolute(dataRootOpt) : join(PROJECT_ROOT, 'data');
  const workDir = join(dataRoot, 'work', target.config.id);
  const registryPath = registryOpt ? absolute(registryOpt) : join(workDir, 'registry.sqlite3');
  const outputDir = join(dataRoot, 'output', target.config.id);
  // Persistent (git-tracked) home for the human-validated review workbook, the
  // input to `review-finalize`. Unlike output/ and work/, it is not ignored.
  const reviewedDir = join(dataRoot, 'reviewed', target.config.id);
  return { dataRoot, workDir, registryPath, outputDir, reviewedDir };
}

function absolute(p: string): string {
  return isAbsolute(p) ? p : join(process.cwd(), p);
}

/**
 * Open the registry and sync it from the source workbook.
 *
 * Both halves of the schema belong to `translation-harness` now, and `openStore`
 * refuses a file stamped at a version it does not write rather than run new code
 * against an old layout - naming `migrate-registry` when it does.
 */
async function openRegistry(target: RegisteredTarget, paths: Paths): Promise<SqliteStore> {
  const store = openStore(paths.registryPath, {
    pathBase: PROJECT_ROOT,
    targetId: target.config.id,
  });
  const rows = ingestSource(paths.dataRoot, target.config);
  const { inserted, reset } = await store.initialize(toRecords(rows));
  if (inserted || reset) console.log(`Registry synchronized: inserted=${inserted}, reset=${reset}`);
  return store;
}

/**
 * Reproduce, line for line, what the in-repo runner used to print.
 *
 * The library reports and does not print: it owns no output stream, so a
 * consumer decides whether an event means a log line, a progress bar or
 * nothing. This is that decision, and it is deliberately the same decision as
 * before - an operator watching a long pass should not have to relearn it
 * because the engine moved.
 *
 * One printer for both lifecycles, which is what "one runner, one event union"
 * buys. It takes the batch layer's generic `RunEvent` rather than the
 * translation-shaped alias, because a review row settles as `pass` or
 * `change_proposed` and a printer is the one place that does not need to know
 * which words those are.
 */
export function printRunEvent(event: RunEvent): void {
  switch (event.kind) {
    case 'row-settled': {
      const detail = event.precomputed
        ? ' (precomputed)'
        : event.outcome === 'failed'
          ? ''
          : ` (${event.durationSeconds.toFixed(1)}s)`;
      console.log(
        `[${event.completed}/${event.total}] ${event.identifier}: ${event.outcome}${detail}`,
      );
      break;
    }
    case 'row-retrying':
      console.log(
        `[${event.completed}/${event.total}] ${event.identifier}: ${event.category}; ` +
          `retrying in ${(event.waitMs / 1000).toFixed(1)}s`,
      );
      break;
    case 'quota-paused':
      console.log(
        `[${event.completed}/${event.total}] ${event.identifier}: quota reached; pausing batch`,
      );
      break;
    case 'rows-released':
      console.log(`Released ${event.count} claimed rows`);
      break;
  }
}

/** A target's source corpus as `analyze-terms` reads it: the translatable cells
 * joined (the analysis is about the source language, so the passthrough columns
 * are not part of the text), and one passthrough column carried as the grouping
 * key that dispersion needs. `Modul` is the only such column in the registry
 * today, so it is the default; `--group` names another. */
function analysisRows(
  dataRoot: string,
  config: TargetConfig,
  groupKey: string | undefined,
): AnalysisRow[] {
  const fields = translatableFields(config).map((f) => f.key);
  const group =
    groupKey ?? config.source.fields.find((f) => !f.translate && f.key === 'module')?.key;
  if (groupKey && !config.source.fields.some((f) => f.key === groupKey))
    throw new Error(`--group '${groupKey}' is not a field of target '${config.id}'`);
  return ingestSource(dataRoot, config).map((row) => ({
    identifier: row.identifier,
    text: fields
      .map((key) => row.source[key] ?? '')
      .filter(Boolean)
      .join('\n'),
    group: group ? (row.source[group] ?? null) : null,
  }));
}

async function printStatus(store: SqliteStore): Promise<void> {
  const db = store.db;
  const values = await store.counts();
  console.log(
    Object.entries(values)
      .map(([k, v]) => `${k}=${v}`)
      .join(' '),
  );
  const rows = db
    .prepare(
      `SELECT identifier, status, review_reasons_json, last_error FROM items
       WHERE status IN ('review_required','failed') ORDER BY row_number LIMIT 50`,
    )
    .all() as {
    identifier: string;
    status: string;
    review_reasons_json: string | null;
    last_error: string | null;
  }[];
  for (const row of rows) {
    let detail = row.review_reasons_json || row.last_error || '';
    if (row.last_error) detail = row.last_error.trim().split('\n').at(-1) ?? '';
    console.log(`${row.identifier}\t${row.status}\t${detail.slice(0, 500)}`);
  }
}

const GLOBAL_OPTIONS = {
  help: { type: 'boolean', short: 'h' },
  target: { type: 'string' },
  'data-root': { type: 'string' },
  registry: { type: 'string' },
  limit: { type: 'string' },
  id: { type: 'string', multiple: true },
  provider: { type: 'string' },
  model: { type: 'string' },
  'reasoning-effort': { type: 'string' },
  timeout: { type: 'string' },
  'max-attempts': { type: 'string' },
  delay: { type: 'string' },
  concurrency: { type: 'string' },
  'reclaim-age': { type: 'string' },
  'retry-failed': { type: 'boolean' },
  redo: { type: 'boolean' },
  'include-review': { type: 'boolean' },
  'allow-partial': { type: 'boolean' },
  field: { type: 'string' },
  force: { type: 'boolean' },
  apply: { type: 'boolean' },
  output: { type: 'string' },
  input: { type: 'string' },
  profile: { type: 'string' },
  'base-run-id': { type: 'string' },
  monolingual: { type: 'boolean' },
  'run-id': { type: 'string', multiple: true },
  'compare-target': { type: 'string' },
  'with-target': { type: 'string', multiple: true },
  pilot: { type: 'string' },
  size: { type: 'string' },
  value: { type: 'string' },
  json: { type: 'boolean' },
  against: { type: 'string' },
  group: { type: 'string' },
} as const;

function printHelp(stream: NodeJS.WriteStream): void {
  const providers = PROVIDERS.join(' | ');
  const profiles = Object.keys(DEFAULT_PROFILES).join(', ');
  stream.write(
    `translation-agents - AI-agent-driven translation of structured workbooks

Usage:
  node src/cli.ts --target <id> <command> [options]

Every command requires --target (one of: ${TARGET_IDS.join(', ')}).

Commands:
  status                 Show per-row status counts and details (alias: init)
  translate              Translate eligible rows (pending, or --retry-failed)
  approve --id <id>      Accept review_required rows (repeat --id for several)
  export                 Build the publication workbook from accepted rows
  export-external        Render the same workbook for an external reviewer: a
                         comments column first, the working columns collapsed
  export-combined        One sheet holding the source and every destination
                         (--with-target <id>, repeatable): each source column is
                         followed by each target's rendering of it
  build-vocabulary       Translate a passthrough field's distinct values once (--field)
  check-terminology      Scan translations against the termbase (advisory worklist)
  normalize-typography   Report French typographic normalization over the corpus
                         and every review run; --apply writes the corpus only
  analyze-terms          Rank source-corpus terminology candidates (advisory; --against)
  termbase-render        Render terminology.md from the YAML source of truth
  review-init            Snapshot the accepted corpus and open a review run
  review-status          Show progress for one review run
  review-pilot           Select a representative pilot subset for a run
  review                 Run the reviewer model over a run's rows
  review-export          Export the human-review workbook (repeat --run-id to compare)
  review-export-staged   Export a staged review workbook (repeat --run-id in stage order)
  review-finalize        Publish the final workbook from the validated review sheet
  migrate-registry       Convert a registry written before the schema moved into
                         translation-harness (keeps a .bak beside it)
  help                   Show this help (also --help, -h)

Common options:
  --target <id>          Required. Translation target to operate on
  --provider <${providers}>  Model provider (translate / build-vocabulary default: codex;
                         review: the provider bound to the run)
  --model <name>         Override the provider's model
  --reasoning-effort <e> Reviewer/Codex reasoning effort
  --limit <n>            Cap the number of rows processed
  --id <identifier>      Restrict to specific rows (repeatable)
  --retry-failed         Re-attempt rows left in failed status
  --include-review       translate: also re-attempt rows left in review_required
  --redo                 Re-run named rows even if already answered (needs --id)
  --allow-partial        Export before every row is accepted
  --field <key>          build-vocabulary: the passthrough source field to translate;
                         review-pilot: see --value
  --force                build-vocabulary: retranslate every value (default: only new);
                         normalize-typography: allow --apply on a pre-translated corpus
  --apply                normalize-typography: write target_json (default: dry run)
  --output <path>        Override the output workbook path
  --input <path>         review-finalize / export-external: the validated review
                         workbook to read (export-external defaults to it if present)
  --profile <name>       translate / review-init / build-vocabulary: bind
                         provider+model+effort
                         (${profiles}). Overrides --provider/--model/--reasoning-effort;
                         review-init reads only --profile and ignores those three
  --base-run-id <id>     review-init: chain on a completed run's output (stage 2 input)
  --monolingual          review-init: hide the source (French coherence pass)
  --run-id <id>          Review run id (repeatable for review-export comparison / stages)
  --compare-target <id>  review-export-staged: also render this target's corpus, in red
                         as the rejected rendering, plus its diff with the final value.
                         Must translate the same rows from a different source language
  --with-target <id>     export-combined: a further destination to render beside
                         --target (repeatable). Must translate the same source
  --pilot <path>         review: restrict to a pilot manifest's rows
  --size <n>             review-pilot: pilot size (pending rows only)
  --value <v>            review-pilot: with --field, restrict the pilot to rows
                         whose source field holds this value (e.g. --field type
                         --value Hoch to calibrate on one requirement level)
  --json                 check-terminology / analyze-terms: emit findings as JSON
  --against <id>         analyze-terms: aligned counterpart target (enables leg A)
  --group <key>          analyze-terms: passthrough field to measure dispersion over
  --timeout <s>          Per-row provider timeout (default 180)
  --max-attempts <n>     Retries per row before failing (default 3)
  --delay <s>            Pause after each row, per worker (default 2)
  --concurrency <n>      translate/review: rows in flight at once (default 1).
                         --delay stays per worker, so the effective rate is about
                         n / (latency + delay); it is not a global rate limit
  --reclaim-age <min>    translate/review: how old a claim must be before this
                         run takes it back (default 30). Pass 0 when relaunching
                         after a kill and nothing else is running
  --data-root <path>     Override the data/ root
  --registry <path>      Override the registry.sqlite3 path

See AGENTS.md and docs/ for architecture, invariants, and how to add a target.
`,
  );
}

function intOpt(value: string | undefined, fallback: number): number {
  return value === undefined ? fallback : Number.parseInt(value, 10);
}

function concurrencyOpt(value: string | undefined): number {
  if (value === undefined) return 1;
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n < 1) throw new Error('--concurrency must be a positive integer');
  return n;
}

/**
 * How old a claim must be before a relaunch takes it back, in minutes.
 *
 * The library's 30-minute default is tuned for "the machine died", and the
 * question it cannot answer is whether the process holding a row is dead or
 * merely slow. An operator relaunching by hand after a kill *can* answer it, so
 * `--reclaim-age 0` is how they say so: it releases every claimed row at once.
 *
 * Opt-in rather than the default, because a second CLI process on the same
 * registry is supported and is exactly what a zero cutoff would rob.
 */
export function reclaimAgeOpt(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n < 0)
    throw new Error('--reclaim-age must be a non-negative integer number of minutes');
  return n;
}

function providerOpt(value: string | undefined, fallback: ProviderName): ProviderName {
  if (value === undefined) return fallback;
  if (!PROVIDERS.includes(value))
    throw new Error(`--provider must be one of ${PROVIDERS.join(', ')}`);
  return value;
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: GLOBAL_OPTIONS,
    allowPositionals: true,
  });
  const command = positionals[0];
  if (values.help || command === 'help') {
    printHelp(process.stdout);
    return 0;
  }
  if (!command) {
    printHelp(process.stderr);
    return 2;
  }
  if (!values.target) {
    console.error(`error: --target is required (one of ${TARGET_IDS.join(', ')})`);
    return 2;
  }
  const target = getTarget(values.target);
  const paths = resolvePaths(target, values['data-root'], values.registry);

  // Handled before the registry is opened, because being unable to open it is
  // the whole reason to run this.
  if (command === 'migrate-registry') {
    try {
      const result = migrateRegistry(paths.registryPath);
      // Versions are per half now - the translate registry and the review
      // tables carry independent stamps, because a host who never reviews must
      // never be migrated for review. So the report names each half.
      const versions = (v: Record<string, number>): string =>
        Object.entries(v)
          .map(([plan, version]) => `${plan}=${version}`)
          .join(', ');
      if (result.kind === 'absent') console.log(`No registry at ${paths.registryPath}`);
      else if (result.kind === 'current')
        console.log(`Already at ${versions(result.versions)}; nothing to do`);
      else {
        for (const step of result.applied)
          console.log(`${step.plan} ${step.from} -> ${step.to}: ${step.summary}`);
        console.log(
          `Migrated to ${versions(result.versions)}` +
            (result.backup ? `; backup at ${result.backup}` : ''),
        );
      }
    } catch (error) {
      console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
      return 2;
    }
    return 0;
  }

  // Opening is outside the command `try` below, whose `finally` closes the
  // store, so it reports its own failure. A registry that will not open (a
  // drifted source, an unmigrated schema) is an ordinary error with something
  // to say, not a stack trace.
  let store: SqliteStore;
  try {
    store = await openRegistry(target, paths);
  } catch (error) {
    console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
  const db = store.db;
  // Further registries some commands read beside the primary one
  // (`review-export-staged --compare-target`, `export-combined --with-target`).
  // Declared here so the one `finally` closes them however the command exits.
  let compareStore: SqliteStore | undefined;
  const withStores: SqliteStore[] = [];

  try {
    switch (command) {
      case 'init':
      case 'status':
        await printStatus(store);
        break;

      case 'translate': {
        // --redo overwrites answers a row already has, so it only ever runs on
        // rows named outright. Without this guard a stray flag retranslates the
        // whole corpus and spends it.
        if (values.redo && !values.id?.length)
          throw new Error('--redo requires explicit --id values (it re-runs settled rows)');
        // Validated before any work, so a typo is rejected whether or not the
        // selection happens to be empty.
        const concurrency = concurrencyOpt(values.concurrency);
        // Two sweeps, because they answer different questions. A row whose
        // claiming run is already recorded as ended is provably stranded and
        // needs no clock - which is the run that died on a fatal error, since
        // that path records the failure and rethrows without unclaiming, the
        // store being what may have broken. A run killed outright never records
        // anything, so its rows are the cutoff's business and `--reclaim-age 0`
        // is how an operator who knows the process is gone says so.
        const released = await store.releaseSettledRunClaims();
        if (released) console.log(`Released ${released} rows held by a run that had already ended`);
        const reclaimed = await store.reclaimStale(reclaimAgeOpt(values['reclaim-age']));
        if (reclaimed) console.log(`Reclaimed ${reclaimed} stale running rows`);
        const candidates = await store.selectCandidates({
          limit: values.limit ? intOpt(values.limit, 0) : null,
          identifiers: values.id ?? null,
          retryFailed: Boolean(values['retry-failed']),
          includeReview: Boolean(values['include-review']),
          redo: Boolean(values.redo),
        });
        if (!candidates.length) {
          console.log('No eligible rows');
        } else {
          // A profile fixes provider, model and effort together; without one the
          // three flags stand alone and an unset model inherits the machine's
          // config, which is how a pass meant to run at effort `high` can
          // silently run at whatever `~/.codex/config.toml` says.
          const { profile } = resolveProfile(values.profile);
          const provider = profile?.provider ?? providerOpt(values.provider, 'codex');
          const model = profile?.model ?? values.model ?? null;
          const reasoningEffort = profile?.reasoningEffort ?? values['reasoning-effort'] ?? null;
          // The termbase reaches the translator, not only the reviewer: each row
          // carries the entries whose source term it actually contains. Scoped to
          // this target, so a term another target pinned never leaks in.
          const termbase = target.config.review.terminologyPath
            ? filterForTarget(loadTermbaseFor(target.config.targetLang), target.config.id).terms
            : [];
          console.log(
            `Translating ${candidates.length} rows with ${provider}:${model ?? 'config-default'}` +
              `${reasoningEffort ? ` (effort ${reasoningEffort})` : ''}, ` +
              `${termbase.length} termbase entries in scope`,
          );
          // A library must not install a process-wide signal handler, so the
          // interrupt is wired here. `Ctrl-C` stops the pool pulling new rows;
          // the ones in flight finish, because they are work already paid for.
          const controller = new AbortController();
          const onSigint = () => controller.abort();
          process.on('SIGINT', onSigint);
          let summary: Awaited<ReturnType<typeof runTranslation>>;
          try {
            summary = await runTranslation(store, toJob(target, termbase), candidates, {
              cwd: PROJECT_ROOT,
              workDir: paths.workDir,
              provider,
              model,
              reasoningEffort,
              timeoutSeconds: intOpt(values.timeout, 180),
              maxAttempts: intOpt(values['max-attempts'], 3),
              delaySeconds: values.delay ? Number.parseFloat(values.delay) : 2,
              concurrency,
              signal: controller.signal,
              onEvent: printRunEvent,
            });
          } finally {
            process.off('SIGINT', onSigint);
          }
          console.log(JSON.stringify(summary));
        }
        await printStatus(store);
        break;
      }

      case 'approve': {
        if (!values.id?.length) throw new Error('--id is required');
        const changed = tx(db, () => {
          const cursor = db
            .prepare(
              `UPDATE items SET status = 'succeeded', updated_at = ?
               WHERE status = 'review_required' AND identifier IN (${values.id!.map(() => '?').join(',')})`,
            )
            .run(utcnow(), ...values.id!);
          return Number(cursor.changes);
        });
        if (changed !== new Set(values.id).size)
          throw new Error('Some requested rows were not in review_required status');
        console.log(`Approved ${changed} translations`);
        break;
      }

      case 'export': {
        const output = values.output
          ? absolute(values.output)
          : join(paths.outputDir, `${target.config.id}.xlsx`);
        const result = exportWorkbook(db, target.config, {
          dataRoot: paths.dataRoot,
          outputPath: output,
          allowPartial: Boolean(values['allow-partial']),
          targetDir: target.dir,
        });
        console.log(result);
        break;
      }

      // The same deliverable, laid out for a reviewer outside the project: a
      // comments column in front, the working columns collapsed. It publishes
      // the validated translations when there is a reviewed workbook to read
      // them from - the same input `review-finalize` takes - and says which
      // corpus it used, since the two differ by exactly the human's decisions.
      case 'export-external': {
        const output = values.output
          ? absolute(values.output)
          : join(paths.outputDir, `${target.config.id}-external.xlsx`);
        const requested = values.input ? absolute(values.input) : null;
        const reviewed = requested ?? join(paths.reviewedDir, `${target.config.id}-review.xlsx`);
        // An explicit --input must exist; the default one is simply absent for a
        // target nobody has reviewed yet, and that renders the corpus as it is.
        const decisions =
          requested || existsSync(reviewed) ? readReviewDecisions(db, target, reviewed) : null;
        const result = exportExternalReviewWorkbook(db, target.config, {
          dataRoot: paths.dataRoot,
          outputPath: output,
          allowPartial: Boolean(values['allow-partial']),
          targetDir: target.dir,
          targetOverrides: decisions?.overrides,
        });
        console.log(result);
        console.log(
          decisions
            ? `decisions read from ${reviewed} (${decisions.rows} rows)`
            : 'no validated review workbook; rendered the corpus as it stands',
        );
        for (const warning of decisions?.warnings ?? []) console.warn(`warning: ${warning}`);
        break;
      }

      // The deliverable a reader who wants both languages opens: the source
      // once, and every destination's rendering beside the column it answers.
      // One source and two destinations is a property of this corpus rather
      // than of the pipeline, which stays per target - see docs/nis2-nl.md - so
      // this joins finished corpora and translates nothing.
      case 'export-combined': {
        const withIds = values['with-target'] ?? [];
        if (!withIds.length)
          throw new Error('--with-target <id> is required (repeat it to join a third destination)');
        const output = values.output
          ? absolute(values.output)
          : join(paths.outputDir, `${target.config.id}-combined.xlsx`);

        const participants = [{ registered: target, targetPaths: paths, db }];
        for (const id of withIds) {
          if (id === target.config.id)
            throw new Error(`--with-target must name a target other than '${target.config.id}'`);
          const other = getTarget(id);
          const otherPaths = resolvePaths(other, values['data-root'], undefined);
          // `openStore` alone, never `openRegistry`, for the reason
          // `review-export-staged` gives: this command reads a second target's
          // corpus and must not re-ingest and reset rows of a pass it is not
          // running. --registry names the primary's registry only.
          const otherStore = openStore(otherPaths.registryPath, {
            pathBase: PROJECT_ROOT,
            targetId: id,
          });
          withStores.push(otherStore);
          participants.push({ registered: other, targetPaths: otherPaths, db: otherStore.db });
        }

        // Each destination publishes its validated review workbook when it has
        // one, which is the default `export-external` takes. Without it a
        // joined sheet could state a superseded translation beside a validated
        // one, and nothing on the sheet would say which was which.
        const provenance: string[] = [];
        const entries: CombinedEntry[] = participants.map(
          ({ registered, targetPaths, db: own }) => {
            const id = registered.config.id;
            const reviewed = join(targetPaths.reviewedDir, `${id}-review.xlsx`);
            const validated = existsSync(reviewed)
              ? readReviewDecisions(own, registered, reviewed)
              : null;
            provenance.push(
              validated
                ? `${id}: decisions read from ${reviewed} (${validated.rows} rows)`
                : `${id}: no validated review workbook; the corpus as it stands`,
            );
            for (const warning of validated?.warnings ?? [])
              provenance.push(`warning: ${id}: ${warning}`);
            return {
              target: registered.config,
              db: own,
              targetDir: registered.dir,
              targetOverrides: validated?.overrides,
            };
          },
        );

        const combined = exportCombinedWorkbook(entries, {
          dataRoot: paths.dataRoot,
          outputPath: output,
          allowPartial: Boolean(values['allow-partial']),
        });
        console.log(combined);
        for (const line of provenance) console.log(line);
        break;
      }

      case 'build-vocabulary': {
        if (!values.field) throw new Error('--field is required (a passthrough source field key)');
        // A profile binds provider, model and effort together here for the same
        // reason it does for `translate`: a vocabulary is published in the
        // export, so it is a run whose provenance matters, and without one it
        // records `config-default` - a pointer to a mutable file on one machine.
        // It used to read --provider/--model only, so `--profile sonnet-5` was
        // accepted and silently ignored, which is the worst of the three
        // outcomes.
        const { profile: vocabProfile } = resolveProfile(values.profile);
        const result = await buildVocabulary({
          target: target.config,
          targetDir: target.dir,
          dataRoot: paths.dataRoot,
          workDir: paths.workDir,
          field: values.field,
          force: Boolean(values.force),
          cwd: PROJECT_ROOT,
          provider: vocabProfile?.provider ?? providerOpt(values.provider, 'codex'),
          model: vocabProfile?.model ?? values.model ?? null,
          reasoningEffort: vocabProfile?.reasoningEffort ?? values['reasoning-effort'] ?? null,
          timeoutSeconds: intOpt(values.timeout, 180),
        });
        console.log(JSON.stringify(result));
        break;
      }

      case 'normalize-typography': {
        // Backfill for a corpus translated before the normalizer existed. Dry run
        // by default; --apply rewrites `target_json` and nothing else. Status,
        // model, prompt_hash and attempt_count stay put - they record how a row was
        // produced, which this does not change. (The mirror of the rule for a model
        // label rewrite, which must never touch `target_json`.)
        const rows = (
          db
            .prepare(
              `SELECT row_number, identifier, target_json FROM items
               WHERE target_json IS NOT NULL ORDER BY row_number`,
            )
            .all() as { row_number: number; identifier: string; target_json: string }[]
        ).map((r) => ({
          rowNumber: r.row_number,
          identifier: r.identifier,
          target: parseFields(r.target_json),
        }));
        // The era stamp, derived from the rule list, so it moves exactly when a
        // rule changes. Two counts taken under the same stamp are comparable and
        // two taken under different ones are not - the first French era retyped
        // the inside of every quotation and the current one does not.
        const style = typographyStyleFor(target.config.targetLang);
        console.log(
          `typography: ${style ? style.id : `no style for ${target.config.targetLang}`}\n`,
        );
        const changes = scanTypography(target.config.targetLang, rows);
        console.log(formatTypographyReport(rows.length, changes));

        // The corpus-wide width question, which nothing above can see: the rule
        // that picks a no-break space reads the evidence inside one value, so two
        // rows can settle on different widths and each be individually correct.
        // Reported and never repaired - imposing a width retypes correct text and
        // moves the era stamp. See src/core/typography.ts.
        const width = formatWidthReport(surveyTypographyWidth(target.config.targetLang, rows));
        if (width) console.log(`\n${width}`);

        // A review run keeps its own copy of the French - the snapshot it read
        // and the proposals it wrote - and the review exporters read only those.
        // So the runs are scanned too, and reported. They are no longer
        // *rewritten*: see the refusal below.
        const reviewRuns = (
          db.prepare('SELECT review_run_id FROM review_runs ORDER BY created_at').all() as {
            review_run_id: string;
          }[]
        ).map((r) => r.review_run_id);
        const reviewChanges = new Map<string, ReviewRowChange[]>();
        for (const runId of reviewRuns) {
          const reviewRows = (
            db
              .prepare(
                `SELECT row_number, identifier, target_json, proposals_json FROM review_items
                 WHERE review_run_id = ? ORDER BY row_number`,
              )
              .all(runId) as {
              row_number: number;
              identifier: string;
              target_json: string;
              proposals_json: string | null;
            }[]
          ).map((r) => ({
            rowNumber: r.row_number,
            identifier: r.identifier,
            target: parseFields(r.target_json),
            proposals: r.proposals_json === null ? null : parseFields(r.proposals_json),
          }));
          const scanned = scanReviewTypography(target.config.targetLang, reviewRows);
          reviewChanges.set(runId, scanned);
          console.log(`\n${formatReviewTypographyReport(runId, reviewRows.length, scanned)}`);
        }
        const reviewTotal = [...reviewChanges.values()].reduce((n, c) => n + c.length, 0);
        // The in-pipeline rule cannot reach a pre-translated corpus, because those
        // rows are seeded `succeeded` at ingest and never enter `validateResponse`
        // - that is the whole reason it lives there rather than at export. This
        // command reads the registry directly and would walk straight through that
        // protection, rewriting French that was imported as finished, published
        // text rather than produced here. So it stops, and says whose text it is.
        if (values.apply && target.config.source.preTranslated && !values.force) {
          throw new Error(
            `target '${target.config.id}' imports finished target text at ingest; its French is a published deliverable, not our output. ` +
              'Re-run with --force only if you mean to rewrite it.',
          );
        }
        if (!values.apply) {
          console.log(
            changes.length || reviewTotal
              ? '\ndry run: pass --apply to write these'
              : '\nnothing to apply',
          );
          break;
        }
        tx(db, () => {
          const now = utcnow();
          const update = db.prepare(
            'UPDATE items SET target_json = ?, updated_at = ? WHERE row_number = ?',
          );
          for (const row of changes) update.run(JSON.stringify(row.normalized), now, row.rowNumber);
        });
        console.log(`\napplied: ${changes.length} corpus rows`);
        // The review half of this command used to write, and it was wrong to.
        //
        // A review run's snapshot is what its id was derived from. Rewriting
        // `review_items.target_json` in place leaves the hash columns alone -
        // deliberately, because there is nowhere else to put them - so the run
        // stops agreeing with itself and no implementation can ever reproduce
        // it again. It really happened: 818 of `grundschutz-2023`'s 2,125 rows
        // were rewritten this way, and that run is the one whose stored hashes
        // reproduce under neither the library nor the code it was extracted
        // from.
        //
        // The library offers no method that could do it, which is the same
        // argument stated as an API. What replaces it is above: normalize the
        // corpus, then `review-init` again. A corrected corpus derives a
        // different run id, so the corrected review is a new run that says so,
        // instead of an old run quietly claiming to have reviewed text it never
        // saw.
        if (reviewTotal)
          console.log(
            `\n${reviewTotal} rows across ${reviewChanges.size} review runs still carry the old ` +
              'forms, and are left alone: a snapshot is what a run id was derived from, so ' +
              'rewriting one makes the run disagree with itself. Re-run review-init to open a ' +
              'run over the corrected corpus.',
          );
        break;
      }

      case 'termbase-render': {
        // A canon is shared by every target that publishes its language, so
        // regenerate every participating target's .md from one load per canon,
        // keeping them consistent regardless of --target. Loaded lazily and
        // memoized rather than eagerly for all of them, so a malformed pack for
        // a language nobody is rendering does not fail the render of the others.
        const packs = new Map<string, ReturnType<typeof loadTermbaseFor>>();
        const packFor = (lang: string) => {
          const seen = packs.get(lang);
          if (seen) return seen;
          const loaded = loadTermbaseFor(lang);
          packs.set(lang, loaded);
          return loaded;
        };
        let rendered = 0;
        for (const id of TARGET_IDS) {
          const t = getTarget(id);
          const outPath = t.config.review.terminologyPath;
          if (!outPath) continue;
          const filtered = filterForTarget(packFor(t.config.targetLang), id);
          writeFileSync(
            join(t.dir, outPath),
            renderMarkdown(filtered, id, t.config.sourceLang, t.config.targetLang),
          );
          console.log(`Rendered ${filtered.terms.length} terms -> ${id}/${outPath}`);
          rendered++;
        }
        if (!rendered) console.log('No targets have terminologyPath configured');
        break;
      }

      case 'check-terminology': {
        if (!target.config.review.terminologyPath)
          throw new Error(
            `target '${target.config.id}' does not participate in the termbase (no terminologyPath)`,
          );
        const pack = filterForTarget(loadTermbaseFor(target.config.targetLang), target.config.id);
        const entries = pack.terms;
        const fields = reviewFieldKeys(target.config);
        const rows: CorpusRow[] = (
          db
            .prepare(
              `SELECT identifier, source_json, target_json FROM items
               WHERE target_json IS NOT NULL ORDER BY row_number`,
            )
            .all() as { identifier: string; source_json: string; target_json: string }[]
        ).map((r) => ({
          identifier: r.identifier,
          source: parseFields(r.source_json),
          target: parseFields(r.target_json),
        }));
        const findings = scanCorpus(
          entries,
          rows,
          fields,
          target.config.id,
          target.config.sourceLang,
        );
        if (values.json) {
          console.log(
            JSON.stringify(
              { target: target.config.id, terms: entries.length, rows: rows.length, findings },
              null,
              2,
            ),
          );
        } else {
          console.log(
            `check-terminology: ${entries.length} terms vs ${rows.length} translated rows (advisory - warnings only)`,
          );
          console.log(formatReport(findings));
        }
        break;
      }

      case 'analyze-terms': {
        // Advisory and read-only, like check-terminology: it proposes candidates
        // with evidence and never writes the YAML. The whole pack is passed in
        // unfiltered so a reported entry index matches `terminology term N` in
        // the loader's own errors, and so an out-of-scope entry still produces
        // its useful answer (no counterpart attested in this corpus).
        const pack = loadTermbaseFor(target.config.targetLang);
        const sourceLang = target.config.sourceLang;
        const index = buildIndex(
          analysisRows(paths.dataRoot, target.config, values.group),
          matchProfileFor(sourceLang),
        );
        let against:
          | { index: ReturnType<typeof buildIndex>; sourceOf: (e: TermEntry) => readonly string[] }
          | undefined;
        if (values.against) {
          const other = getTarget(values.against);
          if (other.config.id === target.config.id)
            throw new Error('--against must name a different target');
          against = {
            index: buildIndex(
              analysisRows(paths.dataRoot, other.config, values.group),
              matchProfileFor(other.config.sourceLang),
            ),
            sourceOf: (entry) => sourceTermsFor(entry, other.config.sourceLang),
          };
        }
        const analysis = analyzeTerms(
          index,
          pack.terms,
          (entry) => sourceTermsFor(entry, sourceLang),
          against,
        );
        console.log(values.json ? JSON.stringify(analysis, null, 2) : formatAnalysis(analysis));
        break;
      }

      case 'review-init': {
        // A profile binds provider, model and effort together, and only its
        // *name* is hashed into the run id - the binding itself may legitimately
        // arrive later, so an input that can post-date the id cannot be one of
        // the id's inputs. Both halves are passed, and the library keeps them
        // apart.
        const { name: profileName, profile } = resolveProfile(values.profile);
        const showSource = !values.monolingual;
        const result = await initializeReview(store.review, {
          job: toReviewJob(target, { showSource }),
          corpus: await store.items(),
          profile: profileName,
          baseRunId: values['base-run-id'] ?? null,
          provider: profile?.provider ?? null,
          model: profile?.model ?? null,
          reasoningEffort: profile?.reasoningEffort ?? null,
        });
        // Written for a human to read, and nothing reads it back: a run
        // reproduces its own analysis from its own snapshot, hash included, so
        // the run directory holds evidence rather than state. It used to be an
        // input to `review`, which is the reason it is worth saying so.
        const analysisPath = join(paths.workDir, 'review', result.runId, 'corpus-terms.json');
        mkdirSync(dirname(analysisPath), { recursive: true });
        writeFileSync(analysisPath, result.analysis.text, 'utf8');
        console.log(
          JSON.stringify(
            {
              review_run_id: result.runId,
              created: result.created,
              item_count: result.itemCount,
              precomputed_pass: result.settledCount,
              corpus_snapshot_hash: result.snapshotHash,
              corpus_analysis_output_hash: result.analysis.hash,
              corpus_analysis_path: analysisPath,
              reviewer_profile: result.profile,
              provider: result.provider,
              model: result.model,
              reasoning_effort: result.reasoningEffort,
              monolingual: !result.showSource,
              base_review_run_id: result.baseRunId,
            },
            null,
            2,
          ),
        );
        break;
      }

      case 'review-status': {
        const runId = values['run-id']?.[0];
        if (!runId) throw new Error('--run-id is required');
        console.log(JSON.stringify(await reviewStatus(store.review(runId)), null, 2));
        break;
      }

      case 'review': {
        const runId = values['run-id']?.[0];
        if (!runId) throw new Error('--run-id is required');
        const reviewStore: ReviewStore = store.review(runId);
        const record = await reviewStore.run();
        if (!record) throw new Error(`Unknown review run ${runId} (run review-init first)`);

        // Which prompt this run uses is the run's own record, not this
        // invocation's flags: `showSource` is one of the inputs the run id was
        // derived from, so resuming under the other framing would be reviewing
        // a different run under this one's id.
        const showSource = showSourceOf(record.options);
        if (showSource === null)
          throw new Error(
            `Review run ${runId} does not record whether the reviewer sees the source; ` +
              'it predates that being recorded and cannot be resumed. Initialize a new run.',
          );
        const job = toReviewJob(target, { showSource });

        // The binding is the run's unless this invocation says otherwise, and
        // the library refuses a disagreement rather than letting the stored one
        // quietly win. Passing the held value back is how "no opinion" is said.
        const provider = values.provider
          ? providerOpt(values.provider, 'claude')
          : (record.provider ?? null);
        if (!provider)
          throw new Error(
            'This run has no bound provider; pass --provider (and --model) on first run',
          );

        // The same pair as `translate`, and for the same reasons: `review_items`
        // has a claim, a `pass_id` and a `running` outcome exactly as `items`
        // does, so a killed review strands rows exactly as a killed translate
        // does.
        const releasedRows = await reviewStore.releaseSettledRunClaims();
        if (releasedRows)
          console.log(`Released ${releasedRows} rows held by a pass that had already ended`);
        const reclaimed = await reviewStore.reclaimStale(reclaimAgeOpt(values['reclaim-age']));
        if (reclaimed) console.log(`Reclaimed ${reclaimed} stale running rows`);

        // `--pilot` names rows from a manifest selected once, so by the second
        // pass most of them have settled and are no longer eligible. That is a
        // fact about the manifest rather than about the request, so the pilot is
        // applied as a filter over what *is* eligible instead of being asked for
        // by name - which is what the old `strictIdentifiers: false` meant. An
        // explicit `--id` still goes to the store, which refuses one it cannot
        // offer, because there a typo is the likely explanation.
        const pilot = values.pilot ? loadPilotIdentifiers(db, absolute(values.pilot), runId) : null;
        const limit = values.limit ? intOpt(values.limit, 0) : null;
        let candidates = await reviewStore.selectCandidates({
          identifiers: pilot ? null : (values.id ?? null),
          retryFailed: Boolean(values['retry-failed']),
          limit: pilot ? null : limit,
        });
        if (pilot) {
          const wanted = new Set(pilot);
          candidates = candidates.filter((c) => wanted.has(c.identifier));
          if (limit !== null) candidates = candidates.slice(0, limit);
        }

        // A library must not install a process-wide signal handler, so the
        // interrupt is wired here, exactly as the translate pass does it.
        const controller = new AbortController();
        const onSigint = () => controller.abort();
        process.on('SIGINT', onSigint);
        let summary: Awaited<ReturnType<typeof runReview>>;
        try {
          summary = await runReview(reviewStore, job, candidates, {
            cwd: PROJECT_ROOT,
            workDir: paths.workDir,
            provider,
            model: values.model ?? record.model,
            reasoningEffort: values['reasoning-effort'] ?? record.reasoningEffort,
            timeoutSeconds: intOpt(values.timeout, 180),
            maxAttempts: intOpt(values['max-attempts'], 3),
            delaySeconds: values.delay ? Number.parseFloat(values.delay) : 2,
            concurrency: concurrencyOpt(values.concurrency),
            signal: controller.signal,
            onEvent: printRunEvent,
          });
        } finally {
          process.off('SIGINT', onSigint);
        }
        console.log(JSON.stringify(summary));
        console.log(JSON.stringify(await reviewStatus(reviewStore), null, 2));
        break;
      }

      case 'review-pilot': {
        const runId = values['run-id']?.[0];
        if (!runId) throw new Error('--run-id is required');
        const size = intOpt(values.size, 75);
        // Both halves or neither: a --field with no --value would silently
        // select the rows whose field is empty, which is not what anyone means.
        if (Boolean(values.field) !== Boolean(values.value))
          throw new Error('--field and --value are used together to restrict a pilot');
        const filter =
          values.field && values.value ? { field: values.field, value: values.value } : null;
        const manifest = selectPilot(db, target, runId, size, filter);
        const suffix = filter ? `-${filter.field}-${filter.value}` : '';
        const output = values.output
          ? absolute(values.output)
          : join(paths.workDir, 'review', runId, `pilot-${size}${suffix}.json`);
        writePilotManifest(manifest, output);
        console.log(
          JSON.stringify(
            {
              output,
              selected_count: manifest.selected_count,
              coverage: manifest.coverage,
              filter: manifest.filter,
            },
            null,
            2,
          ),
        );
        break;
      }

      case 'review-export': {
        const runIds = values['run-id'] ?? [];
        if (!runIds.length) throw new Error('--run-id is required (repeat to compare runs)');
        const output = values.output
          ? absolute(values.output)
          : join(paths.outputDir, `${target.config.id}-review.xlsx`);
        const result = await exportReviewWorkbook(store.review, target, {
          dataRoot: paths.dataRoot,
          workDir: paths.workDir,
          runIds,
          outputPath: output,
          allowPartial: Boolean(values['allow-partial']),
        });
        console.log(result.path);
        // The workbook names reviewers by position only; this is where the
        // model behind each one is reported.
        if (result.reviewers.length > 1) console.log(formatProvenance(result.reviewers));
        break;
      }

      case 'review-export-staged': {
        const runIds = values['run-id'] ?? [];
        if (!runIds.length)
          throw new Error('--run-id is required (repeat in stage order: stage 1 then stage 2)');
        const compareId = values['compare-target'];
        // The comparison corpus is a second registry, opened read-only in the
        // sense that matters: `openStore` alone, never `openRegistry`, which
        // would re-ingest and could reset rows of a target this command is only
        // reading. It is closed in the same `finally` as the primary store below.
        let comparison: StagedComparison | undefined;
        if (compareId) {
          if (compareId === target.config.id)
            throw new Error('--compare-target must name a different target');
          const other = getTarget(compareId);
          if (other.config.sourceLang === target.config.sourceLang)
            throw new Error(
              `--compare-target '${compareId}' translates from ${other.config.sourceLang}, the same source language as '${target.config.id}'; the column would not say which is which`,
            );
          compareStore = openStore(
            resolvePaths(other, values['data-root'], undefined).registryPath,
            {
              targetId: compareId,
            },
          );
          comparison = {
            label: comparisonLabel(other.config.sourceLang),
            values: await compareStore.translationsByIdentifier(),
          };
        }
        const output = values.output
          ? absolute(values.output)
          : join(
              paths.outputDir,
              // A comparison render is a different deliverable from the plain
              // chain, so it does not silently overwrite it.
              `${target.config.id}-review-staged${compareId ? '-comparaison' : ''}.xlsx`,
            );
        const result = await exportStagedReviewWorkbook(store.review, target, {
          dataRoot: paths.dataRoot,
          workDir: paths.workDir,
          runIds,
          outputPath: output,
          allowPartial: Boolean(values['allow-partial']),
          comparison,
        });
        console.log(result.path);
        // Stage headers carry the ordinal and the kind of pass, never the model;
        // this is where the model behind each stage is reported.
        console.log(formatProvenance(result.stages));
        break;
      }

      case 'review-finalize': {
        const input = values.input
          ? absolute(values.input)
          : join(paths.reviewedDir, `${target.config.id}-review.xlsx`);
        const output = values.output
          ? absolute(values.output)
          : join(paths.outputDir, `${target.config.id}-final.xlsx`);
        const result = finalizeReview(db, target, {
          dataRoot: paths.dataRoot,
          inputPath: input,
          outputPath: output,
          allowPartial: Boolean(values['allow-partial']),
        });
        console.log(JSON.stringify(result, null, 2));
        break;
      }

      default:
        console.error(`error: unknown command '${command}'`);
        return 2;
    }
  } catch (error) {
    console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  } finally {
    await store.close();
    await compareStore?.close();
    for (const extra of withStores) await extra.close();
  }
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('cli.ts')) {
  main().then((code) => process.exit(code));
}
