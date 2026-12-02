// The registry file, as this project opens it.
//
// Both halves belong to `translation-harness` now. The `items` / `runs` /
// `attempts` half always did; the `review_*` half moved there with the review
// lifecycle, and this file stopped carrying a copy of its DDL. What is left is
// the two decisions that are genuinely ours: which schema halves this project's
// registries have, and what a registry that needs converting should say.
//
// One file and one transactional world is still the property being protected,
// and it is now protected by construction: `sqliteStore(path).review(runId)`
// hands back a review store over the same connection, so a review run and the
// corpus it reviews cannot half-commit against each other without anyone here
// wiring that up.

import {
  applyReviewSchema,
  type MigrationResult,
  migrateRegistry as migrateRegistryFile,
  pendingMigrations,
  REGISTRY_MIGRATIONS,
  REVIEW_MIGRATIONS,
  type SqliteStore,
  type SqliteStoreOptions,
  type Status,
  sqliteStore,
} from 'translation-harness';

/**
 * One row of `items`, as this project's own SQL reads it.
 *
 * Declared here rather than imported: the library hands out `Item`, which is
 * camelCase with the JSON columns already parsed, and that is the right shape
 * for the runner. A caller writing its own `SELECT *` is in a different
 * position - it has chosen to depend on column names, so it should say which
 * ones, rather than have the library publish its DDL as a public type and
 * freeze them. Everything below that reads raw rows (`export.ts`, `review.ts`)
 * shares this declaration so at least there is one of them.
 */
export interface ItemRow {
  row_number: number;
  identifier: string;
  source_json: string;
  input_hash: string;
  status: Status;
  target_json: string | null;
  warnings_json: string | null;
  review_reasons_json: string | null;
  prompt_hash: string | null;
  model: string | null;
  attempt_count: number;
  last_error: string | null;
  updated_at: string;
}

/**
 * Both halves of the schema, which is what makes this project a review host.
 *
 * The library's default is the translate registry alone, deliberately: a host
 * who has never reviewed anything must not have review tables migrated into
 * their file behind their back. Every registry this project writes has them, so
 * this list is the place that says so, once, for the open guard and the
 * `migrate-registry` command alike.
 */
const PLANS = [REGISTRY_MIGRATIONS, REVIEW_MIGRATIONS];

/**
 * Bring a registry written before the library owned the schema up to date.
 *
 * A wrapper, and that is the whole of it. Everything this function used to
 * argue for itself - additive changes only, checkpoint the write-ahead log,
 * keep a backup, refuse rather than guess when the data does not satisfy a
 * constraint the new schema declares - is the library's now, applied to both
 * halves instead of one, and re-derivable from `pendingMigrations` before
 * anything is touched.
 */
export function migrateRegistry(path: string): MigrationResult {
  return migrateRegistryFile(path, { plans: PLANS });
}

export type { MigrationResult };

export interface OpenOptions extends SqliteStoreOptions {
  /**
   * Named in the refusal below, so a registry that will not open says the exact
   * command that converts it. Optional because a caller who has no target in
   * hand still deserves the guard, just with a placeholder in the message.
   */
  targetId?: string;
}

/**
 * Open the registry, refusing one that needs converting first.
 *
 * The guard lives here rather than at each caller because the failure it
 * prevents is silent. `applyReviewSchema` below stamps the review half at the
 * version this release writes; run against tables that are still the old shape
 * it would mark them current and every later read would quietly misinterpret
 * them. Asking first is what makes the stamp mean something.
 *
 * The review tables are created eagerly, although the library creates them
 * lazily on `.review(runId)`. Every registry this project writes is a review
 * host's, and two commands (`normalize-typography`, and any exporter run
 * against a run id that turns out not to exist) read the review tables without
 * having opened a run - they should report nothing to do rather than fail on a
 * missing table.
 */
export function openStore(path: string, options: OpenOptions = {}): SqliteStore {
  const pending = pendingMigrations(path, { plans: PLANS });
  if (pending.length) {
    const what = pending.map((step) => `${step.plan} ${step.from} -> ${step.to}`).join(', ');
    throw new Error(
      `${path} was written against an older registry schema (${what}). Convert it once with:\n` +
        `  node src/cli.ts --target ${options.targetId ?? '<id>'} migrate-registry`,
    );
  }
  const { targetId: _targetId, ...storeOptions } = options;
  const store = sqliteStore(path, storeOptions);
  applyReviewSchema(store.db);
  return store;
}
