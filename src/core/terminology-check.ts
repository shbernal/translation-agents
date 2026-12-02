// Static terminology check: scan translated rows against a target's termbase
// and surface a targeted worklist instead of asking a human or agent to read
// the whole pack against the whole corpus. Two rules, both advisory (this never
// blocks the pipeline - it draws attention, the caller decides):
//
//   avoid             a row's translation contains a term the pack marks
//                     `eviter:` (high precision - these are known-bad).
//   missing-canonical the source uses a term whose canonical French is absent
//                     from the translation (a review candidate; inherently
//                     noisier because of inflection and legitimate rephrasing).
//
// Both sides are matched term by term through `text-match.ts`, which holds the
// folding, inflection and determiner rules. The target side is always French;
// the source side is read with the profile for the scanned target's source
// language, so a German corpus is not searched for English terms with French
// determiners.

import { originFor, sourceTermsFor, type TermEntry } from './termbase.ts';
import { findTerm, hasTerm, matchProfileFor } from './text-match.ts';
import type { SourceLang } from './types.ts';

export type Rule = 'avoid' | 'missing-canonical';

export interface CorpusRow {
  readonly identifier: string;
  readonly source: Readonly<Record<string, string | null>>;
  readonly target: Readonly<Record<string, string | null>>;
}

export interface Finding {
  readonly identifier: string;
  readonly field: string;
  readonly rule: Rule;
  /** The offending avoid term, or the source term missing its canonical. */
  readonly term: string;
  /** Recommended canonical French (joined with ` / ` when several). */
  readonly suggest: string;
  /** Provenance target ids to display, e.g. `['nist-sp800-53']`; empty when the
   * term is native to the scanned target or carries no provenance. */
  readonly origin: string[];
  /** Context around the match; set for the `avoid` rule only. */
  readonly snippet?: string;
}

function snippet(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 24);
  const end = Math.min(text.length, index + length + 24);
  const body = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '...' : ''}${body}${end < text.length ? '...' : ''}`;
}

/**
 * Scan `rows` against `entries`, checking each of `fields`. When an avoid term
 * fires for an entry in a field, the `missing-canonical` check for that same
 * entry/field is suppressed - the avoid finding already names the fix. Pass
 * `targetId` (the scanned target) so each finding carries the term's provenance
 * relative to that target, and `sourceLang` (that target's source language) so
 * the source side is read in the language it is written in. An entry with no
 * form in `sourceLang` never reaches `missing-canonical` here, but its `avoid`
 * terms are still scanned: those are French, and independent of the source.
 */
export function scanCorpus(
  entries: TermEntry[],
  rows: CorpusRow[],
  fields: string[],
  targetId?: string,
  sourceLang: SourceLang = 'English',
): Finding[] {
  const sourceProfile = matchProfileFor(sourceLang);
  const findings: Finding[] = [];
  for (const row of rows) {
    for (const field of fields) {
      const target = row.target[field];
      if (typeof target !== 'string' || !target) continue;
      const source = row.source[field];
      for (const entry of entries) {
        const suggest = entry.target.join(' / ');
        const origin = originFor(entry, targetId);
        let flaggedAvoid = false;
        for (const bad of entry.avoid) {
          const at = findTerm(target, bad);
          if (at >= 0) {
            flaggedAvoid = true;
            findings.push({
              identifier: row.identifier,
              field,
              rule: 'avoid',
              term: bad,
              suggest,
              origin,
              snippet: snippet(target, at, bad.length),
            });
          }
        }
        if (flaggedAvoid || typeof source !== 'string' || !source) continue;
        const sourceTerms = sourceTermsFor(entry, sourceLang);
        const usedInSource = sourceTerms.some((t) => hasTerm(source, t, sourceProfile));
        if (!usedInSource) continue;
        const accepted = [...entry.target, ...entry.variants];
        const hasCanonical = accepted.some((t) => findTerm(target, t) >= 0);
        if (!hasCanonical) {
          findings.push({
            identifier: row.identifier,
            field,
            rule: 'missing-canonical',
            term: sourceTerms.join(' / '),
            suggest,
            origin,
          });
        }
      }
    }
  }
  return findings;
}

/** ` (origine: ...)` provenance suffix for a finding, or '' when native. */
function originTag(f: Finding): string {
  return f.origin.length ? ` (origine: ${f.origin.join(', ')})` : '';
}

/** Human-readable worklist grouped by rule, red flags first. */
export function formatReport(findings: Finding[]): string {
  const avoid = findings.filter((f) => f.rule === 'avoid');
  const missing = findings.filter((f) => f.rule === 'missing-canonical');
  const lines: string[] = [];
  lines.push(`red flags - avoid term used (${avoid.length}):`);
  for (const f of avoid) {
    lines.push(`  ${f.identifier}  [${f.field}]  "${f.term}" -> use "${f.suggest}"${originTag(f)}`);
    if (f.snippet) lines.push(`      ${f.snippet}`);
  }
  lines.push('');
  lines.push(`review candidates - canonical term missing (${missing.length}):`);
  for (const f of missing) {
    lines.push(
      `  ${f.identifier}  [${f.field}]  source uses "${f.term}", target lacks "${f.suggest}"${originTag(f)}`,
    );
  }
  return lines.join('\n');
}
