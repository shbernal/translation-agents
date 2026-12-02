// The generalization contract. The engine is written once against these types;
// each translation target (NIST, grundschutz, Cyber Essentials, ...) is expressed as data:
// a source-workbook mapping, a domain prompt, a few validators, and a layout.
//
// What a *row* is belongs to `translation-harness`, so those types are taken
// from there rather than restated here. They were restated once, and the copies
// stayed structurally identical to the library's by luck rather than by
// anything that would have failed if they had not: `harness-adapter.ts` hands
// this project's validators and field specs straight to the library, and
// structural typing accepted two independent declarations that happened to
// agree. Importing them means a change on the library side lands as a compile
// error here instead of the next time somebody reads both files side by side.

// Imported for the declarations below, and deliberately not re-exported. A
// consumer that wants `FieldValue`, `Validator` or `ValidationContext` takes it
// from `translation-harness`, the way `targets/grundschutz-2023/modals.ts`
// already does: one type, one path. Passing them through here would put this
// file's name on types it does not own, which is most of how the duplicate
// declarations came to look load-bearing in the first place.
import type { FieldValue, FieldSpec as JobFieldSpec, Validator } from 'translation-harness';

/**
 * One column of the source workbook, mapped to a stable field key.
 *
 * The library's `FieldSpec` plus the one thing it has no business knowing.
 * `sourceColumn` is a property of a workbook, not of a translation job, and it
 * stops at `harness-adapter.ts`, which drops it on the way across. Extending
 * rather than restating is what makes that boundary enforced: a field the
 * library adds to its own spec fails the adapter's map until it is answered.
 */
export interface FieldSpec extends JobFieldSpec {
  /** 1-based column index in the source worksheet. */
  readonly sourceColumn: number;
}

/** How a target's source workbook is read into normalized rows. */
export interface SourceSpec {
  /** Path to the workbook, relative to `data/source/<targetId>/`. */
  readonly workbook: string;
  /** Worksheet name that carries the rows. */
  readonly sheet: string;
  /** 1-based row index of the header row (data starts on the next row). */
  readonly headerRow: number;
  /** Optional exact-dimension guard against silent source drift. */
  readonly dimensions?: { readonly rows?: number; readonly cols?: number };
  /** 1-based column index holding the row identifier. */
  readonly identifierColumn: number;
  /** All mapped columns (translatable and passthrough), in any order. */
  readonly fields: readonly FieldSpec[];
  /**
   * Optional map of translatable-field key -> source column already holding the
   * finished target-language text. When present, ingestion seeds those rows as
   * `succeeded` so a fully-translated corpus (NIST) wires up with no model calls.
   */
  readonly preTranslated?: Readonly<Record<string, number>>;
}

/** What every export column states, whatever it draws its value from. */
interface ExportColumnBase {
  readonly header: string;
  readonly width?: number;
  /**
   * This column is a working step toward another column's value rather than a
   * part of the finished document - Cyber Essentials' `preamble` and `stem`,
   * which its published text is composed from.
   *
   * The publication workbook ignores the flag and renders every column plainly;
   * it is the external-review render (`export-external.ts`) that acts on it,
   * collapsing the marked columns into an Excel outline group so the sheet opens
   * looking like the deliverable and expands to show how it was reached. Mark a
   * *run* of adjacent columns: an outline group is contiguous, and the column
   * to the right of the run carries its expand toggle.
   */
  readonly intermediate?: boolean;
}

/** One column of a generated output workbook. Exactly one source is set. */
export type ExportColumn =
  | (ExportColumnBase & { readonly kind: 'identifier' })
  | (ExportColumnBase & { readonly kind: 'source'; readonly field: string })
  | (ExportColumnBase & { readonly kind: 'target'; readonly field: string })
  // A passthrough source field rendered through a committed controlled
  // vocabulary (`vocabularies/<field>.json`, built by `build-vocabulary`). The
  // source value is looked up in the map, so a value that repeats across rows
  // is translated once and always renders identically.
  | (ExportColumnBase & { readonly kind: 'vocabulary'; readonly field: string })
  // A French value computed from the whole corpus rather than read off one row,
  // produced by the target's `derived` hook. It exists for text a target
  // composes instead of translating: Cyber Essentials renders each requirement
  // with its ancestors' lead-ins quoted in front of it, and that column is a
  // function of rows the model answered separately. It carries the green target
  // role, because what it holds is French this project is publishing.
  | (ExportColumnBase & { readonly kind: 'derived'; readonly field: string });

/** Publication-workbook layout for a target. */
export interface ExportLayout {
  readonly sheet: string;
  readonly columns: readonly ExportColumn[];
  readonly title?: string;
  readonly subject?: string;
  /**
   * Author (`creator`) written into every workbook this target generates,
   * overriding the default `translation-agents`.
   *
   * The default names the tool, which is right while the tool is also the thing
   * being handed over. It stops being right once a deliverable leaves for a
   * client or a regulator, where the document's author is the body of work it
   * belongs to and not the pipeline that produced it. Set per target rather
   * than globally, because that is the granularity at which the question has an
   * answer.
   */
  readonly creator?: string;
}

/** Reviewer prompt/termbase/layout for the linguistic-review lifecycle. */
export interface ReviewConfig {
  /** Path to the reviewer domain-guidance prompt, relative to the target dir. */
  readonly promptPath: string;
  /** Optional prompt for a monolingual coherence pass (source hidden), relative to
   * the target dir. Selected by a `review-init --monolingual` run; see review.ts. */
  readonly monolingualPromptPath?: string;
  /** Optional generated termbase Markdown injected into review prompts. Rendered
   * by `termbase-render` from the shared `src/targets/terminology.yaml` filtered
   * to this target's id; a drift-guard test keeps the committed file in sync with
   * the source. Its presence also opts the target into `check-terminology`. */
  readonly terminologyPath?: string;
  /** Translatable field keys the reviewer inspects (defaults to all translatable). */
  readonly reviewFields?: readonly string[];
}

/**
 * Source languages the engine knows how to read. A closed union rather than a
 * free string: the termbase resolves which `source` list an entry participates
 * with from this value, and the term matcher picks its folding and determiner
 * tables from it, so a typo would silently fall back to the English reading
 * (English source terms in a German reviewer's prompt). Widening it is the
 * signal that both of those tables need a new case.
 */
export type SourceLang = 'English' | 'German' | 'Dutch';

/** A complete translation target: everything the engine needs to run one job. */
export interface TargetConfig {
  readonly id: string;
  readonly title: string;
  readonly sourceLang: SourceLang;
  readonly targetLang: string;
  readonly source: SourceSpec;
  /** Path to the domain translation prompt, relative to the target dir. */
  readonly promptPath: string;
  /**
   * Optional escape hatch for rows whose translation is knowable without the
   * model - a tombstone, a fixed placeholder, any value the source repeats
   * verbatim. Return the translatable fields to commit, or `null` to send the
   * row to the provider as usual. The engine puts the returned fields through
   * the same `validateResponse` guardrails a model answer faces, so a
   * precomputed row is held to the identical contract; it just costs no
   * subprocess. Keep the predicate exact (match the whole source value, not a
   * prefix) so a row that merely resembles the pattern still reaches the model.
   */
  readonly precomputed?: (
    source: Readonly<Record<string, FieldValue>>,
  ) => Record<string, FieldValue> | null;
  /**
   * Optional per-row context block appended to the prompt after the domain
   * guidance and the glossary, and before the output contract.
   *
   * For material a row needs in order to be translated correctly but which is
   * not itself translatable: Cyber Essentials' bullets are sentence fragments
   * continuing a lead-in that lives on another row, and a fragment translated
   * without it gets the verb form wrong. It reads the row's *whole* source
   * record, passthrough fields included, which is the difference from the
   * payload the model is sent - `buildPrompt` puts only translatable fields
   * there.
   *
   * Keep what it returns inside the row's own `input_hash`, by deriving it from
   * source fields rather than from a file read at prompt time. Then changing
   * the context resets exactly the rows it reaches and leaves every other
   * translation standing; a file read behind the engine's back would change
   * what rows receive with nothing recording that it had.
   */
  readonly promptContext?: (source: Readonly<Record<string, FieldValue>>) => string | null;
  /**
   * Optional whole-corpus derivation for `derived` export columns.
   *
   * Called once with every accepted row, and returns the extra French fields
   * each identifier contributes to the layout. It exists because composition is
   * not a per-row operation: a requirement's full nested text quotes ancestors
   * the engine answered as separate rows, so nothing visible from one row can
   * build it.
   *
   * Composing beats translating here. The alternative is sending the nested
   * text to the model as its own field, which pays for every lead-in once per
   * descendant and lets one sentence come back worded differently each time.
   */
  readonly derived?: (
    rows: readonly {
      readonly identifier: string;
      readonly source: Readonly<Record<string, FieldValue>>;
      readonly target: Readonly<Record<string, FieldValue>>;
    }[],
  ) => Map<string, Record<string, FieldValue>>;
  /** Extra guardrails beyond the framework's structural + generic checks. */
  readonly validators: readonly Validator[];
  readonly export: ExportLayout;
  readonly review: ReviewConfig;
}

/** Convenience: the translatable field specs of a target. */
export function translatableFields(target: TargetConfig): FieldSpec[] {
  return target.source.fields.filter((f) => f.translate);
}

/** Convenience: the review field keys (explicit list or all translatable). */
export function reviewFieldKeys(target: TargetConfig): string[] {
  if (target.review.reviewFields) return [...target.review.reviewFields];
  return translatableFields(target).map((f) => f.key);
}
