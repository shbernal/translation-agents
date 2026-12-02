// Bridge from this project's vocabulary to `translation-harness`.
//
// The library knows about a language pair, some fields, a prompt and some
// validators. It does not know about workbooks, sheets, column indices, or a
// French terminology canon, and it should not. Everything this repo has that
// the library deliberately lacks attaches here, through the hooks the library
// exposes for exactly that purpose.
//
// The size of this file is itself a result: if bridging a real consumer took
// hundreds of lines, the library's contract would be the wrong shape.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  glossaryHook,
  type ReviewJob,
  type SourceRecord,
  type TranslationJob,
} from 'translation-harness';
import type { RegisteredTarget } from '../targets/index.ts';
import { GLOSSARY_HEADING, glossaryTerms, sourceMatcher } from './glossary.ts';
import type { SourceRow } from './ingest.ts';
import { assertPromptLanguage, readLanguageCard } from './languages.ts';
import { loadPromptTemplate } from './prompt.ts';
import type { TermEntry } from './termbase.ts';
import type { TargetConfig } from './types.ts';
import { typographyFor } from './typography.ts';

/**
 * A `TargetConfig` plus this run's termbase, as a `TranslationJob`.
 *
 * Four of this project's concerns attach through library hooks rather than
 * living inside the engine:
 *
 * - **The prompt template is read here, not there.** The library takes text;
 *   resolving a path inside a target directory is ours.
 * - **French orthotypography becomes `normalize`.** It runs at the same line it
 *   always did, the one where an accepted value is written, so the invariant
 *   holds: what is checked is what is stored.
 * - **The termbase becomes `promptExtras` and `promptSalt` together**, through
 *   the library's `glossaryHook`. The block lands at the same position in the
 *   prompt, so a row that matches no term produces the bytes it always
 *   produced, and the pack that shaped those bytes is recorded in the hash
 *   without appearing in the text. Both come off one entry list on purpose: the
 *   failure the hook exists to prevent is injecting from one pack and salting
 *   from another, which nothing reports and which a resume then acts on. An
 *   empty pack digests to `''` and leaves the hash where it was.
 *
 * What crosses in the glossary case is `glossaryTerms`' projection and
 * `sourceMatcher`'s predicate: which forms a term has, what its line says, and
 * what "occurs in this row" means. The library holds no French and no German.
 *
 * The target's language card is checked here, which is the one place every
 * flow passes through: `toReviewJob` carries a `TranslationJob`, so translate
 * and review cannot disagree about whether a target may run. It is a launch
 * check rather than a lint rule on purpose - what it protects is a pass that
 * costs money and writes rows, not a file someone is editing.
 */
export function toJob(
  target: RegisteredTarget,
  termbase: readonly TermEntry[] = [],
): TranslationJob {
  const config = target.config;
  assertPromptLanguage(readLanguageCard(target.dir, config.id), config.id);
  // `sourceColumn` is a property of one workbook and stops at this boundary.
  const fields = config.source.fields.map((f) => ({
    key: f.key,
    label: f.label,
    translate: f.translate,
    required: f.required,
  }));
  return {
    id: config.id,
    sourceLang: config.sourceLang,
    targetLang: config.targetLang,
    fields,
    promptTemplate: loadPromptTemplate(target.dir, config.promptPath),
    precomputed: config.precomputed,
    validators: config.validators,
    normalize: typographyFor(config.targetLang),
    // `fields` rather than the translatable keys: the hook reads `translate`
    // itself, so the row text it matches against cannot drift from the row
    // text the model is sent.
    ...withPromptContext(
      glossaryHook({
        entries: glossaryTerms(termbase, config.sourceLang),
        heading: GLOSSARY_HEADING,
        matcher: sourceMatcher(config.sourceLang),
        fields,
      }),
      config.promptContext,
    ),
  };
}

/**
 * The glossary hook, plus a target's own per-row context block after it.
 *
 * `promptExtras` is one slot and the glossary already occupies it, so a target
 * that also needs to say something per row has to compose rather than replace.
 * Order matters and is the same order the prompt reads in: standing guidance,
 * then the terms this row happens to contain, then what this row needs in order
 * to be translated at all.
 *
 * A target with no `promptContext` gets the hook back untouched, so every
 * existing corpus keeps producing the bytes it always produced - and with them
 * its `prompt_hash`, which is what a resume compares.
 *
 * Nothing is added to `promptSalt`. A context block is derived from the row's
 * own source fields, so it is already inside that row's `input_hash`: changing
 * it resets exactly the rows it reaches. Salting would instead move every row
 * in the corpus, which is the wrong blast radius for a per-row input.
 */
function withPromptContext(
  hook: Pick<TranslationJob, 'promptExtras' | 'promptSalt'>,
  promptContext: TargetConfig['promptContext'],
): Pick<TranslationJob, 'promptExtras' | 'promptSalt'> {
  if (!promptContext) return hook;
  return {
    ...hook,
    promptExtras: (source) => {
      const blocks = [hook.promptExtras?.(source) ?? '', promptContext(source) ?? ''];
      return blocks.filter((block) => block.trim() !== '').join('\n\n');
    },
  };
}

/**
 * The same `TargetConfig`, as a `ReviewJob`.
 *
 * It carries the `TranslationJob` rather than restating the language pair and
 * the fields, which is what stops a review from judging a corpus the pass that
 * produced it would not recognise. Three of this project's concerns cross here
 * and none of them reaches the library as a concept:
 *
 * - **Two prompts, selected by `showSource`.** `monolingual` used to be a flag
 *   on the run; it is a property of the job, so a coherence pass and a fidelity
 *   pass are two jobs built from one config. The refusal below is the same one
 *   `review-init --monolingual` always made, moved to where the choice is.
 * - **The terminology pack becomes text.** The library takes the `TERMINOLOGY`
 *   block as a string, because what a term entry looks like is a judgement
 *   about one language pair. Rendering ours from `terminology.yaml` stays here.
 * - **French orthotypography arrives through `translation.normalize`.** A
 *   proposal is an accepted French value exactly as a translation is, and it is
 *   normalized at the one line where it is accepted.
 *
 * Nothing is passed for `extraInputs`: the termbase reaches the *reviewer*
 * inside the prompt, so it is already in the run id through `terminologyHash`,
 * and folding its digest in again would move every run id that exists for no
 * new information. (`promptSalt` exists on the translate side because the pack
 * shapes a prompt it does not appear in. Here it appears in it.)
 *
 * `terminology` is this project's own rendering rather than the library's
 * `glossaryBlock`, and there is no review-side counterpart to `glossaryHook`
 * to decline. Both follow from the same fact: what this project hands the
 * reviewer is not a list of entries. `renderMarkdown` groups by domain, emits
 * headings, and splits off a `Canon français` section for entries with no
 * source-side form, and a flat block cannot express any of that. The translate
 * side has no such structure to lose, which is why the same pack goes through
 * the library on one side and around it on the other.
 */
export function toReviewJob(target: RegisteredTarget, options: { showSource: boolean }): ReviewJob {
  const config = target.config;
  const promptRelPath = options.showSource
    ? config.review.promptPath
    : config.review.monolingualPromptPath;
  if (!promptRelPath) {
    throw new Error(
      `target '${config.id}' has no monolingualPromptPath; it cannot run a monolingual review`,
    );
  }
  return {
    id: config.id,
    translation: toJob(target),
    reviewFields: config.review.reviewFields,
    promptTemplate: readFileSync(join(target.dir, promptRelPath), 'utf8'),
    showSource: options.showSource,
    terminology: config.review.terminologyPath
      ? readFileSync(join(target.dir, config.review.terminologyPath), 'utf8')
      : undefined,
  };
}

/**
 * Ingested rows as the library's records.
 *
 * Near enough an identity function, which is the point: `ingestSource` was
 * already producing the right shape, minus the field-spec coupling. The one
 * real difference is that `Readonly<Fields>` is what crosses the boundary.
 */
export function toRecords(rows: readonly SourceRow[]): SourceRecord[] {
  return rows.map((row) => ({
    rowNumber: row.rowNumber,
    identifier: row.identifier,
    source: row.source,
    target: row.target,
    seedSucceeded: row.seedSucceeded,
    inputHash: row.inputHash,
  }));
}
