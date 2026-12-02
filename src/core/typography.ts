// Typographic normalization of the target language, applied deterministically to
// every accepted field value rather than left to the model.
//
// Why this is mechanism and not target data: it is a judgement about the
// *target* language, not about any one source language. docs/multilingual-sources.md's
// separation rule places it here explicitly - "Typographic conventions for a
// French deliverable belong here too" - so one module serves every target
// publishing a language and there is no per-target table to drift.
//
// Why it is needed at all: each row is translated in isolation, so nothing in the
// pipeline ever compares two rows' typography. The finished `grundschutz-2023`
// corpus split 711/974 between the straight and the curly apostrophe across 2125
// rows, with 4 rows carrying both - a corpus-wide inconsistency no guardrail
// looks at, because every row is individually correct.
//
// **The rules themselves are no longer here.** They are `@shbernal/typography`,
// which was extracted from the implementation this file used to hold and held
// itself, until the corpora were retired at 0.3.0, to byte-for-byte agreement
// with it over 11,058 fields, 827 of which it rewrites. What is left here is
// everything registry-shaped: which style a target gets, and the backfill that
// walks `items` and `review_items`. A style is a plain `{ id, normalize }` as far
// as this pipeline is concerned, so it satisfies the harness's `job.normalize`
// structurally and neither package imports the other - which is why this binding
// lives in this repo rather than in `translation-harness`. See
// docs/typography.md.

import { reveal, type Style } from '@shbernal/typography';
import { en } from '@shbernal/typography/en';
import { fr, surveyWidth, type WidthSurvey } from '@shbernal/typography/fr';
import type { FieldValue } from 'translation-harness';

/**
 * The style for a target language, by the display name a `TargetConfig` uses.
 *
 * Two dispatches rather than one, on purpose. The package keys its own
 * `styleFor` on a BCP 47 tag and refuses to fall back from a region to a bare
 * language; `TargetConfig.targetLang` is a display name written to read well
 * inside a prompt. This table is the one place the two vocabularies meet, and it
 * is where a future `German` target has to say whether it means `de-DE` or
 * `de-CH` - a question the package declines to answer on a host's behalf,
 * correctly, since the two point their quotation marks in opposite directions.
 *
 * Importing the `/fr` and `/en` subpaths rather than the barrel is the
 * package's intended consumer shape: a host takes the languages it publishes.
 */
const STYLES: Readonly<Record<string, Style>> = { French: fr, English: en };

/**
 * The style a target is normalized under, or null.
 *
 * Its `id` is an era stamp, so a report that names it can be compared with the
 * next one; a count with no stamp beside it cannot. Since 0.3.0 the stamp is
 * `<name>@<12 hex>` derived from the rule list rather than a hand-written
 * version, so it moves exactly when a rule's pattern, parameters, severity or
 * citation move and never for a release that touches none of them. That is why
 * nothing here parses it: two ids are equal or they are not, and a hex is not
 * ordered.
 */
export function typographyStyleFor(targetLang: string): Style | null {
  return STYLES[targetLang] ?? null;
}

/**
 * The normalizer for a target language, or identity for one we have no pack for.
 *
 * The dispatch reads `TargetConfig.targetLang` rather than a per-target opt-in:
 * a target does not get to choose whether its French follows French convention.
 * The claim that a non-French target would cost one row of `STYLES` and nothing
 * else was tested by `nis2-nl-en`, the first target to publish English, and it
 * held: `English: en` is the entire change. What the English style fixes is a
 * much smaller set than the French one - Chicago wants curly quotes and
 * apostrophes and the proper elisions, and has no equivalent of the no-break
 * space rules that make up most of `fr` - so a target publishing English gets
 * less normalization, not none.
 *
 * What this binds is `style.normalize`, which is the style's *fixable* rules and
 * only those. The rules that report without repairing cannot arrive down this
 * path even by accident, which is what makes it safe to run unattended at the
 * line where a value is accepted.
 */
export function typographyFor(targetLang: string): (value: string) => string {
  return typographyStyleFor(targetLang)?.normalize ?? ((value) => value);
}

// ---------------------------------------------------------------------------
// Backfill over an already-translated corpus (`normalize-typography`).
//
// A corpus translated before this module existed carries whatever the model
// happened to emit. The scan below is pure - it reads rows and returns what would
// change - so the CLI's dry run and its `--apply` path compute the same thing and
// cannot disagree about what is about to be written.
// ---------------------------------------------------------------------------

/** One row's translated fields, as read from `items.target_json`. */
export interface TypographyRow {
  readonly rowNumber: number;
  readonly identifier: string;
  readonly target: Readonly<Record<string, FieldValue>>;
}

export interface FieldChange {
  readonly field: string;
  readonly before: string;
  readonly after: string;
}

export interface RowChange {
  readonly rowNumber: number;
  readonly identifier: string;
  /** The full normalized field map, ready to replace `target_json`. */
  readonly normalized: Record<string, FieldValue>;
  readonly changes: readonly FieldChange[];
}

/** Normalize one stored field map, reporting what moved. A non-string value is
 * carried through untouched, so a null field survives the round trip. */
function normalizeFields(
  normalize: (value: string) => string,
  fields: Readonly<Record<string, FieldValue>>,
): { normalized: Record<string, FieldValue>; changes: FieldChange[] } {
  const normalized: Record<string, FieldValue> = {};
  const changes: FieldChange[] = [];
  for (const [field, value] of Object.entries(fields)) {
    if (typeof value !== 'string') {
      normalized[field] = value ?? null;
      continue;
    }
    const after = normalize(value);
    normalized[field] = after;
    if (after !== value) changes.push({ field, before: value, after });
  }
  return { normalized, changes };
}

/** Rows whose typography would change, with the normalized map for each. Rows
 * already canonical are absent, so the caller writes only what it must. */
export function scanTypography(targetLang: string, rows: readonly TypographyRow[]): RowChange[] {
  const normalize = typographyFor(targetLang);
  const out: RowChange[] = [];
  for (const row of rows) {
    const { normalized, changes } = normalizeFields(normalize, row.target);
    if (changes.length)
      out.push({ rowNumber: row.rowNumber, identifier: row.identifier, normalized, changes });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The corpus-wide width question (`surveyWidth`).
//
// Everything above is per-field. `normalize` picks the no-break space width from
// the evidence inside the one value it was handed, which is the only grain this
// pipeline has: each row is translated in isolation, so nothing ever compares
// two rows. Two rows can therefore settle on different widths, each correct
// alone, and the corpus splits - the same shape as the 711/974 apostrophe split
// this module exists for, one level down and invisible to every per-row
// guardrail. `mixed-no-break-space` is the right rule at the wrong scope: its
// own survey runs within one value and never sees the second row.
//
// `surveyWidth` is that ballot folded across many values. It is the style's own
// tally rather than a second implementation of it - the tally is additive, so
// summing per-value tallies is exactly tallying the concatenation - which is
// what stops this repo drifting from the rule it is checking the first time that
// rule moves.
//
// **This reports and never repairs.** The package's `withWidth` would impose a
// verdict, but imposing one retypes text that is correct and returns a style
// carrying a different derived stamp, so it is a decision for a human holding a
// measured split, not something a backfill does on its way past. See
// docs/typography.md.
// ---------------------------------------------------------------------------

/**
 * Which languages have a width question at all.
 *
 * Deliberately not folded into `STYLES`: the two no-break spaces are a French
 * problem, which is why `surveyWidth` ships on the `/fr` subpath rather than on
 * the barrel. A language absent from this table has a style and no ballot, which
 * is a different thing from having no style, so the two tables are allowed to
 * disagree and a missing key here is not drift.
 */
const WIDTH_SURVEYS: Readonly<Record<string, (values: Iterable<string>) => WidthSurvey>> = {
  French: surveyWidth,
};

/**
 * The ballot as the corpus stands, and as it would stand once normalized.
 *
 * The two differ, and the difference is ours rather than the model's: the
 * guillemet rule *inserts* a no-break space where a quotation carries none, and
 * an inserted one has no evidence to follow so it takes the tiebreak. Reporting
 * only the normalized ballot would therefore manufacture a split out of
 * positions we created. `stored` is the measurement; `normalized` is only where
 * the backfill would land.
 */
export interface WidthReport {
  readonly stored: WidthSurvey;
  readonly normalized: WidthSurvey;
}

/** Fold the width ballot over a corpus, or null for a language that has no
 * width question. Reads the same rows the backfill scan reads. */
export function surveyTypographyWidth(
  targetLang: string,
  rows: readonly TypographyRow[],
): WidthReport | null {
  const survey = WIDTH_SURVEYS[targetLang];
  if (!survey) return null;
  const normalize = typographyFor(targetLang);
  const stored: string[] = [];
  const normalized: string[] = [];
  for (const row of rows)
    for (const value of Object.values(row.target)) {
      if (typeof value !== 'string') continue;
      stored.push(value);
      normalized.push(normalize(value));
    }
  return { stored: survey(stored), normalized: survey(normalized) };
}

/** One ballot as a line. `reveal` names the widths because printing them raw
 * would print two characters that look identical and mostly like nothing. A
 * corpus with no positions gets no verdict named: `surveyWidth` still returns
 * the tiebreak for an empty ballot, and repeating it here would assert a house
 * width on no evidence. */
function formatWidthSurvey(survey: WidthSurvey): string {
  const total = survey.full + survey.narrow;
  if (!total) return 'no no-break space positions';
  if (!survey.minority) return `${total} no-break space positions, all ${reveal(survey.verdict)}`;
  return (
    `${total} no-break space positions, ${total - survey.minorityCount} ${reveal(survey.verdict)} ` +
    `and ${survey.minorityCount} ${reveal(survey.minority)}`
  );
}

/**
 * The width report, or empty for a language with no width question.
 *
 * A split is the finding, but a consistent corpus is printed too: "we looked and
 * it is clean" and "nobody looked" are not the same report, and the second is
 * what this line exists to stop the command from silently being.
 */
export function formatWidthReport(report: WidthReport | null): string {
  if (!report) return '';
  const positions = (s: WidthSurvey) => s.full + s.narrow;
  const lines = [`width: ${formatWidthSurvey(report.stored)}`];
  if (
    positions(report.normalized) !== positions(report.stored) ||
    report.normalized.minorityCount !== report.stored.minorityCount
  )
    lines.push(`  after normalization: ${formatWidthSurvey(report.normalized)}`);
  if (report.stored.minority)
    lines.push(
      '  two widths in one corpus is a split no per-row rule can see. Imposing one retypes',
      '  correct text and moves the era stamp, so it is a decision rather than a backfill.',
    );
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Backfill over a review run's stored rows.
//
// A review run keeps its own copy of the French: `review_items.target_json` is
// the snapshot the reviewer read, and `proposals_json` is what it wrote back.
// Neither is `items.target_json`, so the corpus backfill above does not reach
// them and the review exporters - which read only these two columns - would
// still render the old forms. The two are separate records and are reported
// separately for that reason: the snapshot is the corpus as it stood when the
// run opened, the proposal is the reviewer's own text.
// ---------------------------------------------------------------------------

/** One review row's two normalizable columns. `proposals` is null for a row the
 * reviewer passed, which stores no proposal at all. */
export interface TypographyReviewRow {
  readonly rowNumber: number;
  readonly identifier: string;
  readonly target: Readonly<Record<string, FieldValue>>;
  readonly proposals: Readonly<Record<string, FieldValue>> | null;
}

export interface ReviewFieldChange extends FieldChange {
  readonly column: 'corpus' | 'proposal';
}

export interface ReviewRowChange {
  readonly rowNumber: number;
  readonly identifier: string;
  /** Ready to replace `review_items.target_json`. */
  readonly target: Record<string, FieldValue>;
  /** Ready to replace `proposals_json`, or null to leave the column alone. */
  readonly proposals: Record<string, FieldValue> | null;
  readonly changes: readonly ReviewFieldChange[];
}

/** Review rows whose typography would change, with both normalized maps. */
export function scanReviewTypography(
  targetLang: string,
  rows: readonly TypographyReviewRow[],
): ReviewRowChange[] {
  const normalize = typographyFor(targetLang);
  const out: ReviewRowChange[] = [];
  for (const row of rows) {
    const target = normalizeFields(normalize, row.target);
    const proposals = row.proposals ? normalizeFields(normalize, row.proposals) : null;
    const changes: ReviewFieldChange[] = [
      ...target.changes.map((c) => ({ ...c, column: 'corpus' as const })),
      ...(proposals?.changes ?? []).map((c) => ({ ...c, column: 'proposal' as const })),
    ];
    if (changes.length)
      out.push({
        rowNumber: row.rowNumber,
        identifier: row.identifier,
        target: target.normalized,
        proposals: proposals?.normalized ?? null,
        changes,
      });
  }
  return out;
}

/** A window around the first divergence, with the invisible characters named.
 * A sample that printed the raw text would show two identical-looking strings,
 * which is the whole difficulty with no-break spaces. `reveal` is the package's
 * own, and names U+2009, the guillemets and the curved quotation marks besides -
 * characters the hand-rolled version this replaced left looking like ordinary
 * text. */
function excerpt(before: string, after: string): string {
  let i = 0;
  while (i < before.length && i < after.length && before[i] === after[i]) i++;
  const from = Math.max(0, i - 30);
  const show = (s: string) => reveal(s.slice(from, from + 60));
  return `${show(before)} -> ${show(after)}`;
}

/** Human-readable dry-run report: how many rows and fields move, and samples. */
export function formatTypographyReport(scanned: number, changes: readonly RowChange[]): string {
  if (!changes.length) return `${scanned} rows scanned; typography is already canonical`;
  const perField = new Map<string, number>();
  for (const row of changes)
    for (const c of row.changes) perField.set(c.field, (perField.get(c.field) ?? 0) + 1);
  const lines = [
    `${changes.length} of ${scanned} rows would change`,
    ...[...perField]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([field, n]) => `  ${field}: ${n} fields`),
    '',
    'samples:',
  ];
  for (const row of changes.slice(0, 5)) {
    const c = row.changes[0]!;
    lines.push(`  ${row.identifier} (${c.field}): ${excerpt(c.before, c.after)}`);
  }
  if (changes.length > 5) lines.push(`  ... and ${changes.length - 5} more rows`);
  return lines.join('\n');
}

/** The same report for a review run, split by which stored column moved so the
 * reader can see the reviewer's own text counted apart from the snapshot. */
export function formatReviewTypographyReport(
  runId: string,
  scanned: number,
  changes: readonly ReviewRowChange[],
): string {
  const head = `review run ${runId}`;
  if (!changes.length) return `${head}: ${scanned} rows scanned; typography is already canonical`;
  const perColumn = new Map<string, number>();
  for (const row of changes)
    for (const c of row.changes) {
      const key = `${c.column}.${c.field}`;
      perColumn.set(key, (perColumn.get(key) ?? 0) + 1);
    }
  const lines = [
    `${head}: ${changes.length} of ${scanned} rows would change`,
    ...[...perColumn]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, n]) => `  ${key}: ${n} fields`),
  ];
  for (const row of changes.slice(0, 3)) {
    const c = row.changes[0]!;
    lines.push(`  ${row.identifier} (${c.column}.${c.field}): ${excerpt(c.before, c.after)}`);
  }
  if (changes.length > 3) lines.push(`  ... and ${changes.length - 3} more rows`);
  return lines.join('\n');
}
