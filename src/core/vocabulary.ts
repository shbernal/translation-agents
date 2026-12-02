// Controlled-vocabulary translation. Some source columns (e.g. Cyber Essentials'
// `appliesTo`) hold a small, closed set of values that repeat across many rows.
// Translating them per row wastes model calls and risks the same value being
// rendered several ways. Instead we build a committed source->target dictionary once
// (`build-vocabulary`) and look each source value up at export time - so a value
// is translated exactly once and always renders identically.
//
// The file lives under the target dir at `vocabularies/<field>.json`, next to
// `prompts/` and `terminology.md`, and is git-tracked (it is hand-reviewable
// generated data). A coverage guard in `export.ts` refuses to publish if a
// source value has no entry, and a drift-guard test keeps the committed map in
// sync with the source workbook.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import {
  buildPrompt,
  buildResponseSchema,
  type ProviderOptions,
  TransientFailure,
  type TranslationJob,
} from 'translation-harness';
import { invokeProvider } from 'translation-harness/providers';
import { ingestSource } from './ingest.ts';
import { assertPromptLanguage, readLanguageCard } from './languages.ts';
import { loadPromptTemplate } from './prompt.ts';
import type { TargetConfig } from './types.ts';

/** A committed source->target dictionary for one closed-set source field. */
export interface VocabularyMap {
  /** The source field key this vocabulary translates. */
  readonly field: string;
  readonly sourceLang: string;
  readonly targetLang: string;
  /** Source value -> target value. Keys are the exact source strings. */
  readonly entries: Record<string, string>;
}

/** Path to a target's committed vocabulary for `field`. */
export function vocabularyPath(targetDir: string, field: string): string {
  return join(targetDir, 'vocabularies', `${field}.json`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parse and shape-validate a vocabulary file. Throws on a malformed file. */
export function parseVocabulary(text: string, source: string): VocabularyMap {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new Error(`${source}: not valid JSON (${(error as Error).message})`);
  }
  if (!isRecord(raw)) throw new Error(`${source}: expected a JSON object`);
  const { field, sourceLang, targetLang, entries } = raw;
  if (typeof field !== 'string' || !field)
    throw new Error(`${source}: 'field' must be a non-empty string`);
  if (typeof sourceLang !== 'string' || typeof targetLang !== 'string')
    throw new Error(`${source}: 'sourceLang' and 'targetLang' must be strings`);
  if (!isRecord(entries)) throw new Error(`${source}: 'entries' must be an object`);
  for (const [key, value] of Object.entries(entries)) {
    if (typeof value !== 'string' || !value)
      throw new Error(`${source}: entry ${JSON.stringify(key)} must map to a non-empty string`);
  }
  return { field, sourceLang, targetLang, entries: entries as Record<string, string> };
}

/** Load a committed vocabulary from disk. Throws if the file is absent. */
export function loadVocabulary(path: string): VocabularyMap {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new Error(
      `vocabulary file not found: ${path} (run 'build-vocabulary --field <key>' first)`,
    );
  }
  return parseVocabulary(text, path);
}

/** Serialize a vocabulary deterministically (entries sorted by source value). */
export function writeVocabulary(path: string, map: VocabularyMap): void {
  const entries = Object.fromEntries(
    Object.entries(map.entries).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  const ordered = {
    field: map.field,
    sourceLang: map.sourceLang,
    targetLang: map.targetLang,
    entries,
  };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(ordered, null, 2)}\n`, 'utf8');
}

/** The distinct, non-null source values of `field`, in first-seen order. */
export function distinctSourceValues(
  dataRoot: string,
  target: TargetConfig,
  field: string,
): string[] {
  const spec = target.source.fields.find((f) => f.key === field);
  if (!spec) throw new Error(`[${target.id}] no source field '${field}'`);
  const seen = new Set<string>();
  const values: string[] = [];
  for (const row of ingestSource(dataRoot, target)) {
    const value = row.source[field];
    if (value === null || value === undefined) continue;
    if (!seen.has(value)) {
      seen.add(value);
      values.push(value);
    }
  }
  return values;
}

/**
 * A vocabulary reuses the standard row contract with a single synthetic field
 * (`term`), so every provider - including `mock` - translates it exactly the way
 * it translates a real row, with no special-casing. A one-field job derived from
 * the real target reuses `buildResponseSchema`/`buildPrompt` verbatim.
 *
 * No validators and no `normalize`: this path never reaches `validateResponse`,
 * it reads `translations.term` straight out of the response, so attaching
 * either would be decoration. The typographic pass a vocabulary needs runs over
 * the committed file, not here.
 */
function vocabularyContractJob(
  target: TargetConfig,
  targetDir: string,
  field: string,
): TranslationJob {
  // The same launch check `toJob` makes, for the same reason: this path builds
  // its job without the adapter, but it does hand the target's own prompt to a
  // model.
  assertPromptLanguage(readLanguageCard(targetDir, target.id), target.id);
  const spec = target.source.fields.find((f) => f.key === field);
  const label = spec ? spec.label : field;
  return {
    id: target.id,
    sourceLang: target.sourceLang,
    targetLang: target.targetLang,
    fields: [{ key: 'term', label, translate: true, required: true }],
    promptTemplate: loadPromptTemplate(targetDir, target.promptPath),
    validators: [],
  };
}

/**
 * Attempts per value before a vocabulary build gives up on it.
 *
 * Five rather than three, and the extra two were bought with a measurement. The
 * failure this absorbs is the model emitting invalid JSON - observed on
 * `nis2-nl-en/chapterTitle`, where a long comma-heavy title came back as
 *
 *   {"identifier":"...","translations":{"term":"..."}},"warnings":[]}
 *
 * with the object closed one brace early and `,"warnings":[]}` trailing. It is
 * not a decoration the extractor could strip, it is malformed, and it is
 * intermittent rather than certain: the same value settles on a resample. Three
 * attempts were not enough to clear it reliably; a whole field is a handful of
 * short calls, so the extra retries are the cheapest thing in this file.
 *
 * A value that fails five times is a prompt problem rather than an
 * infrastructure one, which is what the error then says.
 */
const VOCABULARY_ATTEMPTS = 5;

export interface BuildVocabularyOptions extends ProviderOptions {
  target: TargetConfig;
  targetDir: string;
  dataRoot: string;
  workDir: string;
  field: string;
  /** Retranslate every value, ignoring existing entries. */
  force?: boolean;
}

export interface BuildVocabularyResult {
  path: string;
  /** Distinct source values found. */
  total: number;
  /** Values translated on this run (missing, or all when `force`). */
  translated: number;
  /** Values kept from the existing file. */
  reused: number;
}

/**
 * Build (or extend) a target field's vocabulary by translating each distinct
 * source value once. Incremental by default: existing entries are kept and only
 * missing values hit the model, so re-running is cheap and keeps prior wording.
 */
export async function buildVocabulary(
  options: BuildVocabularyOptions,
): Promise<BuildVocabularyResult> {
  const { target, targetDir, dataRoot, workDir, field } = options;
  const path = vocabularyPath(targetDir, field);
  const values = distinctSourceValues(dataRoot, target, field);

  let existing: Record<string, string> = {};
  if (!options.force) {
    try {
      existing = { ...loadVocabulary(path).entries };
    } catch {
      existing = {};
    }
  }

  const contractJob = vocabularyContractJob(target, targetDir, field);
  const schema = buildResponseSchema(contractJob);
  const schemaDir = join(workDir, 'vocabularies', field);
  mkdirSync(schemaDir, { recursive: true });
  const schemaPath = join(schemaDir, 'response.schema.json');
  writeFileSync(schemaPath, schema.text, 'utf8');
  const rel = (p: string) => relative(options.cwd, p);

  const entries: Record<string, string> = { ...existing };
  let translated = 0;
  let reused = 0;
  // A `for` loop rather than `forEach`, because the provider is awaited now and a
  // callback cannot wait for it. Still one value at a time: the vocabulary is a
  // handful of terms, so there is nothing here for a worker pool to win.
  for (const [index, value] of values.entries()) {
    if (entries[value]) {
      reused++;
      continue;
    }
    const identifier = `${field}-${index + 1}`;
    const prompt = buildPrompt(contractJob, identifier, { term: value });
    const responsePath = join(schemaDir, `${String(index + 1).padStart(3, '0')}.response.json`);

    // A `TransientFailure` is, by the library's own definition, "one attempt
    // failed in a way worth another attempt", and it documents `invalid_json`
    // and friends as the agent answering badly rather than failing: they retry.
    // This loop did not, and the cost was not one lost value but the whole
    // field - the throw escaped before `writeVocabulary` below, so every value
    // already translated in that run was discarded too. Measured on
    // `nis2-nl-en/chapterTitle`: three consecutive runs each died on a
    // different value and each wrote nothing, so the file never appeared. At
    // 100 distinct article titles a field would essentially never complete.
    //
    // `quota` is the one category that must not retry, for the reason the
    // library gives: retrying costs the same refusal, and a batch that mistakes
    // it for a flaky answer burns the remaining allowance discovering that.
    let term: string | null = null;
    let lastFailure: unknown = null;
    for (let attempt = 1; attempt <= VOCABULARY_ATTEMPTS; attempt++) {
      rmSync(responsePath, { force: true });
      try {
        const { value: raw } = await invokeProvider({ prompt, responsePath, schemaPath, options });
        term = extractTerm(raw);
        if (term !== null) break;
        lastFailure = new Error(`model returned no translation (audit: ${rel(responsePath)})`);
      } catch (error) {
        if (error instanceof TransientFailure && error.category === 'quota') throw error;
        if (!(error instanceof TransientFailure)) throw error;
        lastFailure = error;
      }
    }
    if (term === null) {
      // Keep what this run did earn. The file is the point of the command, and
      // an incremental re-run skips everything already in it, so writing before
      // giving up turns a flaky field into a second cheap attempt instead of a
      // fresh start.
      writeVocabulary(path, {
        field,
        sourceLang: target.sourceLang,
        targetLang: target.targetLang,
        entries,
      });
      throw new Error(
        `[${target.id}] vocabulary '${field}': gave up on ${JSON.stringify(value)} after ` +
          `${VOCABULARY_ATTEMPTS} attempts (${(lastFailure as Error)?.message ?? 'unknown'}). ` +
          `Wrote the ${translated} value(s) this run did settle to ${rel(path)}; re-run to continue.`,
      );
    }
    entries[value] = term;
    translated++;
  }

  const map: VocabularyMap = {
    field,
    sourceLang: target.sourceLang,
    targetLang: target.targetLang,
    entries,
  };
  writeVocabulary(path, map);
  return { path, total: values.length, translated, reused };
}

/** Pull the non-empty `translations.term` out of a provider response. */
function extractTerm(raw: unknown): string | null {
  if (!isRecord(raw)) return null;
  const translations = raw.translations;
  if (!isRecord(translations)) return null;
  const term = translations.term;
  return typeof term === 'string' && term.length ? term : null;
}
