// `analyze-terms`: turn a source corpus into a ranked worklist of terminology
// candidates with evidence. Advisory and deterministic, exactly as
// `terminology-check.ts` is - it proposes candidates, a human authors the YAML,
// and it never writes the pack. It is the mechanical form of "grep the workbook
// for the concept and take the attested form", which is how a term list is
// supposed to be reviewed, and it exists as a committed command rather than a
// scratch script because the next non-English source needs it again.
//
// Three legs, deliberately kept apart because they answer different questions
// and can point opposite ways for the same term:
//
//   A  alignment   Two workbooks of the same requirements keyed by the same
//                  identifier are a sentence-aligned parallel corpus, so the
//                  German form of a pinned English term is *measured* rather
//                  than looked up. Candidates are scored by Dice.
//   B  salience    Blast radius (`df`), spread across modules (dispersion), and
//                  how fixed the term's neighbourhood is (collocate entropy).
//                  Three numbers, never one score.
//   C  Komposita   German writes as one word what French writes as a phrase,
//                  and French inverts the order, so the *head* is the field an
//                  author most needs and most easily gets wrong.
//
// Leg A withholds the matching entry's French and emits only its index. That is
// what makes a blind-first review (derive the French from the German, *then*
// compare with the canon) mechanically possible instead of aspirational.
//
// Matching is delegated to `text-match.ts`, so a candidate scored here behaves
// exactly as it will when it becomes a `source_de` and `check-terminology`
// scans with it. Nothing here calls a model or touches the filesystem.
//
// It runs against any target, but legs B and C are built on two things a German
// source gives and an English one does not: a grouping column to measure spread
// over, and nouns that are capitalised. Against an English corpus it is honest
// but thin, and says so in its own report. Leg A is the leg that works in both
// directions, and it needs an aligned counterpart corpus rather than a language.

import type { TermEntry } from './termbase.ts';
import { foldTokens, foldWords, hasTerm, type MatchProfile } from './text-match.ts';

/** One corpus row reduced to the text the analysis reads. `group` is the
 * corpus's own grouping column (BSI's `Modul`); dispersion needs it, and a
 * source without one simply reports dispersion 0 across a single group. */
export interface AnalysisRow {
  readonly identifier: string;
  readonly text: string;
  readonly group: string | null;
}

/** A corpus prepared for repeated term lookup. The postings list makes
 * `rowsMatching` cheap enough to score thousands of candidates against
 * thousands of rows; it is an index over the *matcher's own* word boundaries,
 * so it is a prefilter and never a second opinion. */
export interface CorpusIndex {
  readonly rows: readonly AnalysisRow[];
  readonly profile: MatchProfile;
  /** Folded word -> the rows it occurs in. */
  readonly postings: ReadonlyMap<string, ReadonlySet<number>>;
  /** Folded word -> the commonest spelling it was written with. */
  readonly surface: ReadonlyMap<string, string>;
  /** Folded word -> the citation form of its inflection family. */
  readonly citation: ReadonlyMap<string, string>;
  /** Folded word -> capitalised / all occurrences, counting only the ones
   * inside a sentence (see `nounLike`). */
  readonly caps: ReadonlyMap<string, { upper: number; total: number }>;
  /** Each row's folded words in order, for collocates and compounds. */
  readonly words: readonly (readonly string[])[];
  readonly byIdentifier: ReadonlyMap<string, number>;
  /** Distinct non-null `group` values in the corpus - dispersion's denominator. */
  readonly groupCount: number;
}

/** Shortest word that can stand as a citation form or a compound constituent.
 * Below this, suffix-stripping starts merging unrelated words and compound
 * splitting starts finding parts in noise. */
const MIN_STEM = 4;

/**
 * Group inflected spellings under one citation form. `Maßnahme` and
 * `Maßnahmen` are one term, and an index that keeps them apart reports two
 * candidates with half the evidence each.
 *
 * A word's parent is the longest attested word it can be reduced to by
 * stripping one of the matcher's own inflection suffixes; roots are resolved
 * transitively, so `Systemen -> Systeme -> System`. Only *attested* stems
 * count, which is what keeps this from becoming a stemmer: `Institution` does
 * not lose its `n`, because `Institutio` is not a word in the corpus.
 */
function citationForms(
  words: ReadonlySet<string>,
  suffixes: readonly string[],
): Map<string, string> {
  const parent = new Map<string, string>();
  for (const word of words) {
    for (const suffix of suffixes) {
      if (!suffix || !word.endsWith(suffix)) continue;
      const stem = word.slice(0, word.length - suffix.length);
      if (stem.length >= MIN_STEM && words.has(stem)) {
        parent.set(word, stem);
        break;
      }
    }
  }
  const root = new Map<string, string>();
  for (const word of words) {
    let current = word;
    const seen = new Set<string>([word]);
    while (true) {
      const next = parent.get(current);
      if (next === undefined || seen.has(next)) break;
      seen.add(next);
      current = next;
    }
    root.set(word, current);
  }
  return root;
}

/** Index `rows` for term lookup, reading them with `profile`. */
export function buildIndex(rows: readonly AnalysisRow[], profile: MatchProfile): CorpusIndex {
  const postings = new Map<string, Set<number>>();
  const spellings = new Map<string, Map<string, number>>();
  const caps = new Map<string, { upper: number; total: number }>();
  const words: string[][] = [];
  const byIdentifier = new Map<string, number>();
  const groups = new Set<string>();

  rows.forEach((row, index) => {
    byIdentifier.set(row.identifier, index);
    if (row.group) groups.add(row.group);
    const rowWords: string[] = [];
    for (const { word, surface, initial } of foldTokens(row.text, profile)) {
      rowWords.push(word);
      let posting = postings.get(word);
      if (!posting) {
        posting = new Set();
        postings.set(word, posting);
      }
      posting.add(index);
      let bySpelling = spellings.get(word);
      if (!bySpelling) {
        bySpelling = new Map();
        spellings.set(word, bySpelling);
      }
      bySpelling.set(surface, (bySpelling.get(surface) ?? 0) + 1);
      const count = caps.get(word) ?? { upper: 0, total: 0 };
      if (!initial) {
        count.total++;
        if (/^\p{Lu}/u.test(surface)) count.upper++;
      }
      caps.set(word, count);
    }
    words.push(rowWords);
  });

  const surface = new Map<string, string>();
  for (const [word, bySpelling] of spellings) {
    // Commonest spelling, ties broken lexicographically so the output is stable.
    const best = [...bySpelling.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    if (best[0]) surface.set(word, best[0][0]);
  }

  return {
    rows,
    profile,
    postings,
    surface,
    citation: citationForms(new Set(postings.keys()), profile.suffixes),
    caps,
    words,
    byIdentifier,
    groupCount: groups.size,
  };
}

function intersect(a: ReadonlySet<number>, b: ReadonlySet<number>): Set<number> {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  const out = new Set<number>();
  for (const value of small) if (large.has(value)) out.add(value);
  return out;
}

/**
 * The rows `term` occurs in, under the index's own matching rules.
 *
 * The postings lookup is exact for a single word: the matcher accepts a corpus
 * token iff it equals the term's word or that word plus one inflection suffix,
 * and the index is cut on the matcher's word boundaries. A multi-word term
 * additionally requires adjacency, which the postings cannot express, so those
 * candidate rows are confirmed with the matcher itself.
 */
export function rowsMatching(index: CorpusIndex, term: string): Set<number> {
  const words = foldWords(term, index.profile);
  if (!words.length) return new Set();
  let rows: Set<number> | null = null;
  for (const word of words) {
    const forms = new Set<number>();
    for (const posting of [
      index.postings.get(word),
      ...index.profile.suffixes.map((s) => index.postings.get(word + s)),
    ]) {
      if (posting) for (const row of posting) forms.add(row);
    }
    rows = rows === null ? forms : intersect(rows, forms);
    if (!rows.size) return rows;
  }
  const candidates = rows ?? new Set<number>();
  if (words.length === 1) return candidates;
  const confirmed = new Set<number>();
  for (const row of candidates) {
    const text = index.rows[row]?.text;
    if (text && hasTerm(text, term, index.profile)) confirmed.add(row);
  }
  return confirmed;
}

/** The citation key a candidate is identified by: its words reduced to their
 * citation forms. Two spellings of one term share a key, so a term already
 * pinned in the pack is recognised however the corpus inflected it. */
function keyOf(index: CorpusIndex, term: string): string {
  return foldWords(term, index.profile)
    .map((w) => index.citation.get(w) ?? w)
    .join(' ');
}

/** Print a candidate in the spelling the corpus actually attests. */
function surfaceOf(index: CorpusIndex, key: string): string {
  return key
    .split(' ')
    .map((w) => index.surface.get(w) ?? w)
    .join(' ');
}

/**
 * Whether a word is noun-like. German capitalises its nouns, which is a free
 * part-of-speech signal English does not give - but only after two corrections,
 * both of which this corpus makes unmissable:
 *
 *   sentence-initial   every word is capitalised at the start of a sentence, so
 *                      `Dies` (544 rows) and `Wenn` (239) looked like the most
 *                      salient nouns in the corpus. Only capitalisation *inside*
 *                      a sentence is evidence; a word attested nowhere else
 *                      falls back to its spelling rather than being dropped.
 *   ALL-CAPS           BSI writes its modal verbs `MUSS` / `SOLLTE` / `DÜRFEN`
 *                      and its tombstone `ENTFALLEN` in full capitals, and they
 *                      are in almost every row. A German noun is Capitalised,
 *                      not CAPITALISED, so an all-caps token is a modal or an
 *                      acronym and never the common noun being looked for.
 *
 * Majority rather than unanimity, and high recall on purpose: the scoring is
 * what discriminates.
 */
function nounLike(index: CorpusIndex, word: string): boolean {
  if (word.length < MIN_STEM || /^\d+$/.test(word)) return false;
  const spelling = index.surface.get(word);
  if (!spelling || spelling === spelling.toUpperCase()) return false;
  const count = index.caps.get(word);
  if (!count) return false;
  if (count.total === 0) return /^\p{Lu}/u.test(spelling);
  return count.upper * 2 >= count.total;
}

// ---------------------------------------------------------------------------
// Leg A - harvest source terms by row alignment, never by dictionary
// ---------------------------------------------------------------------------

/** Step zero of leg A. A mismatch is itself a finding and invalidates every
 * alignment below it, so it is reported rather than tolerated. */
export interface AlignmentCheck {
  readonly aligned: number;
  readonly onlyLeft: readonly string[];
  readonly onlyRight: readonly string[];
}

export function checkAlignment(left: CorpusIndex, right: CorpusIndex): AlignmentCheck {
  const onlyLeft: string[] = [];
  const onlyRight: string[] = [];
  let aligned = 0;
  for (const id of left.byIdentifier.keys()) {
    if (right.byIdentifier.has(id)) aligned++;
    else onlyLeft.push(id);
  }
  for (const id of right.byIdentifier.keys()) if (!left.byIdentifier.has(id)) onlyRight.push(id);
  return { aligned, onlyLeft: onlyLeft.sort(), onlyRight: onlyRight.sort() };
}

export interface AlignedCandidate {
  /** The candidate in its attested spelling. */
  readonly term: string;
  /** `2 * |R+ n Rg| / (|R+| + |Rg|)`. */
  readonly dice: number;
  readonly overlap: number;
  /** `|Rg|` - the candidate's own row count across the whole corpus. */
  readonly rows: number;
  readonly examples: readonly { readonly identifier: string; readonly text: string }[];
}

export interface AlignmentFinding {
  /** 1-based position in the pack, matching `terminology term N` in loader
   * errors. **The entry's French is deliberately absent** - see the blind-first
   * protocol at the top of this file. */
  readonly entryIndex: number;
  readonly source: readonly string[];
  /** The entry's scope, so a reader can see why a term has no counterpart
   * without the analysis needing to know any target id. */
  readonly only: readonly string[];
  /** Forms already pinned for the analysed language; non-empty means this row
   * is a confirmation rather than a question. */
  readonly anchored: readonly string[];
  /** `|R+|` - rows whose source cell uses the entry. Zero means the entry's
   * concept is absent from this corpus, which is itself the answer. */
  readonly sourceRows: number;
  readonly candidates: readonly AlignedCandidate[];
}

/** Dice rather than raw co-occurrence or PMI: it penalises both a candidate
 * that misses most of `R+` and one that is everywhere in the corpus, which are
 * exactly the two ways an aligned candidate goes wrong. */
function dice(overlap: number, left: number, right: number): number {
  return left + right === 0 ? 0 : (2 * overlap) / (left + right);
}

/** Candidates harvested from a set of rows: every noun-like word, plus every
 * bigram ending in one (`personenbezogene Daten`, `sensible Daten` - the two
 * shapes German does not write as one word). Keyed by citation form. */
function harvest(index: CorpusIndex, rows: Iterable<number>): Map<string, Set<number>> {
  const found = new Map<string, Set<number>>();
  const add = (key: string, row: number) => {
    let seen = found.get(key);
    if (!seen) {
      seen = new Set();
      found.set(key, seen);
    }
    seen.add(row);
  };
  for (const row of rows) {
    const words = index.words[row];
    if (!words) continue;
    words.forEach((word, position) => {
      if (!nounLike(index, word)) return;
      const head = index.citation.get(word) ?? word;
      add(head, row);
      const before = words[position - 1];
      if (before && before.length >= 5) add(`${index.citation.get(before) ?? before} ${head}`, row);
    });
  }
  return found;
}

export interface AlignOptions {
  /** Candidates reported per entry (default 5). */
  readonly maxCandidates?: number;
  /** Example rows shown per candidate (default 3). */
  readonly examples?: number;
}

/**
 * Leg A. For each entry, find the rows whose `left` cell uses its source
 * term(s), then rank the terms the aligned `right` cells actually use.
 *
 * `entries` is the whole pack, unfiltered: an entry that is out of scope for
 * the analysed target still produces the useful answer (no counterpart in this
 * corpus), and passing the whole pack is what keeps `entryIndex` pointing at
 * the YAML the author is about to edit.
 */
export function alignEntries(
  left: CorpusIndex,
  right: CorpusIndex,
  entries: readonly TermEntry[],
  sourceOf: (entry: TermEntry) => readonly string[],
  anchorOf: (entry: TermEntry) => readonly string[],
  options: AlignOptions = {},
): AlignmentFinding[] {
  const maxCandidates = options.maxCandidates ?? 5;
  const exampleCount = options.examples ?? 3;
  const findings: AlignmentFinding[] = [];

  entries.forEach((entry, position) => {
    const source = sourceOf(entry);
    if (!source.length) return;
    // R+, carried across to the aligned corpus by identifier.
    const plus = new Set<number>();
    for (const term of source) {
      for (const row of rowsMatching(left, term)) {
        const identifier = left.rows[row]?.identifier;
        const counterpart =
          identifier === undefined ? undefined : right.byIdentifier.get(identifier);
        if (counterpart !== undefined) plus.add(counterpart);
      }
    }
    // Below two rows there is nothing to align: every word of the single
    // counterpart cell co-occurs perfectly with the entry and scores a Dice of
    // 1, so the ranking is pure noise dressed as certainty. Report the row
    // count and no candidates, which is the honest answer.
    const candidates: AlignedCandidate[] = [];
    for (const [key, seen] of plus.size >= 2 ? harvest(right, plus) : []) {
      if (seen.size < 2) continue;
      const term = surfaceOf(right, key);
      const all = rowsMatching(right, term);
      const overlap = intersect(all, plus).size;
      if (!overlap) continue;
      const examples = [...intersect(all, plus)]
        .sort((a, b) => a - b)
        .slice(0, exampleCount)
        .map((row) => ({
          identifier: right.rows[row]?.identifier ?? '',
          text: right.rows[row]?.text ?? '',
        }));
      candidates.push({
        term,
        dice: dice(overlap, plus.size, all.size),
        overlap,
        rows: all.size,
        examples,
      });
    }
    candidates.sort(
      (a, b) => b.dice - a.dice || b.overlap - a.overlap || a.term.localeCompare(b.term),
    );
    findings.push({
      entryIndex: position + 1,
      source: [...source],
      only: [...entry.only],
      anchored: [...anchorOf(entry)],
      sourceRows: plus.size,
      candidates: candidates.slice(0, maxCandidates),
    });
  });

  return findings;
}

// ---------------------------------------------------------------------------
// Leg B - salience: three signals, kept separate
// ---------------------------------------------------------------------------

export type Tier = 'must-pin' | 'consider' | 'noise';

/** What *kind* of entry a candidate wants, which is a different question from
 * whether to pin it at all. Advisory: it changes the entry an author writes,
 * never the tier. */
export type Shape =
  /** Heads a large compound family: the compounds are the entries, and pinning
   * the bare head risks a rule that fires on half the corpus. */
  | 'generic-head'
  /** Lives in one fixed phrase; pin the phrase, not the word. */
  | 'fixed-phrase'
  /** An ordinary term: pin it as it stands. */
  | 'term';

export interface Salience {
  readonly term: string;
  /** Rows the term appears in. Blast radius: a term in 187 rows is 187 chances
   * to word one concept differently. */
  readonly df: number;
  readonly groups: number;
  /** Normalised Shannon entropy of the term's distribution over the corpus's
   * grouping column, `H / log(corpus groups)`. Normalising against the *corpus*
   * count rather than the term's own is the whole point: it separates 200 rows
   * spread over 40 modules (a corpus-wide anchor) from 200 rows inside one
   * module (local jargon), which have identical `df`. */
  readonly dispersion: number;
  /** Entropy of the term's immediate neighbours over `log(occurrences)`: 1 means
   * every neighbour was different, near 0 means the term lives in one fixed
   * phrase. Feeds `shape`, not `tier` - see `TIERS`. */
  readonly collocateEntropy: number;
  /** Distinct compounds this term heads (leg C). Feeds `shape`, not `tier`. */
  readonly headOf: number;
  readonly tier: Tier;
  readonly shape: Shape;
  /** Already listed as a source form by some entry in the pack. */
  readonly pinned: boolean;
  readonly examples: readonly string[];
}

/**
 * Thresholds, named and exported rather than buried in the comparisons, so the
 * tiering stays auditable and a caller can see what it would take to move a
 * term. All four are calibrated against this corpus and the terms a human
 * pinned by hand in the first German pass.
 *
 * **The tier is `df` and dispersion alone.** The plan this was built from
 * expected collocate entropy and head fan-out to gate it too - a generic head
 * being demoted because "its compounds are the entry and it is not" - and the
 * measurement says they cannot. Collocate entropy runs from 0.30 (`Erstellung`,
 * a nominalisation living in `zur Erstellung ...`) to 1.13 (`Segmentierung`)
 * across hand-pinned and unpinned terms alike, and fan-out fires on
 * `Anforderung` (12 compounds), BSI's own fundamental unit and the most
 * obviously pin-worthy noun in the corpus, as hard as on `System` (31). Both
 * measure how *productive* a German noun is, which every important abstract
 * noun is. They answer "what shape of entry" and are reported as `shape`; only
 * blast radius and spread answer "pin it or not".
 *
 * Recall against the hand-pinned set: 12 of the 24 pinned terms clear
 * `mustPinDf`, and 11 of those 12 land in `must-pin`. The one that does not is
 * `Outsourcing` (42 rows, dispersion 0.17), which is genuinely confined to
 * three modules - dispersion working as designed. It was pinned anyway, because
 * its French is contested, which is why this is advisory and not a gate.
 */
export const TIERS = {
  /** Below this many rows a term cannot be a corpus-wide consistency risk. */
  noiseBelowDf: 8,
  /** `must-pin` needs both a real blast radius ... */
  mustPinDf: 20,
  /** ... and real spread; a frequent term confined to one module is its
   * module's jargon, worth local consistency and noise if pinned corpus-wide. */
  mustPinDispersion: 0.45,
  /** Compounds headed, at or above which `shape` reports `generic-head`. */
  genericHeadFanout: 15,
  /** Collocate entropy at or below which `shape` reports `fixed-phrase`. Set
   * between `Erstellung` (0.30, which really does live in `zur Erstellung von
   * ...`) and `Anforderung` (0.45, which does not). */
  fixedPhraseCollocate: 0.4,
} as const;

/** Shannon entropy in nats. Takes an array, not an iterable: it reads the
 * counts twice, and a map iterator would be empty on the second pass. */
function shannon(counts: readonly number[]): number {
  let total = 0;
  for (const count of counts) total += count;
  if (total <= 0) return 0;
  let entropy = 0;
  for (const count of counts) {
    if (count <= 0) continue;
    const p = count / total;
    entropy -= p * Math.log(p);
  }
  return entropy;
}

function tierOf(df: number, dispersion: number): Tier {
  if (df < TIERS.noiseBelowDf) return 'noise';
  if (df < TIERS.mustPinDf || dispersion < TIERS.mustPinDispersion) return 'consider';
  return 'must-pin';
}

function shapeOf(headOf: number, collocateEntropy: number): Shape {
  if (headOf >= TIERS.genericHeadFanout) return 'generic-head';
  return collocateEntropy <= TIERS.fixedPhraseCollocate ? 'fixed-phrase' : 'term';
}

/** Leg B for one candidate. `headOf` comes from leg C and is passed in rather
 * than recomputed, because the two legs must agree about what heads what. */
function salienceOf(
  index: CorpusIndex,
  key: string,
  rows: ReadonlySet<number>,
  headOf: number,
  pinned: boolean,
): Salience {
  const byGroup = new Map<string, number>();
  for (const row of rows) {
    const group = index.rows[row]?.group ?? '';
    byGroup.set(group, (byGroup.get(group) ?? 0) + 1);
  }
  const dispersion =
    index.groupCount > 1 ? shannon([...byGroup.values()]) / Math.log(index.groupCount) : 0;

  const neighbours = new Map<string, number>();
  let occurrences = 0;
  const target = key.split(' ');
  const last = target[target.length - 1] ?? key;
  for (const row of rows) {
    const words = index.words[row] ?? [];
    words.forEach((word, position) => {
      if ((index.citation.get(word) ?? word) !== last) return;
      occurrences++;
      for (const side of [words[position - 1], words[position + 1]]) {
        if (!side) continue;
        const form = index.citation.get(side) ?? side;
        neighbours.set(form, (neighbours.get(form) ?? 0) + 1);
      }
    });
  }
  const collocateEntropy =
    occurrences > 1 ? shannon([...neighbours.values()]) / Math.log(occurrences) : 0;

  return {
    term: surfaceOf(index, key),
    df: rows.size,
    groups: byGroup.size,
    dispersion,
    collocateEntropy,
    headOf,
    tier: tierOf(rows.size, dispersion),
    shape: shapeOf(headOf, collocateEntropy),
    pinned,
    examples: [...rows]
      .sort((a, b) => a - b)
      .slice(0, 3)
      .map((row) => index.rows[row]?.identifier ?? ''),
  };
}

/** Leg B for one named term, for inspecting a single candidate (and for tests).
 * `headOf` is leg C's fan-out, which only the whole-corpus pass knows; a caller
 * asking about one term supplies it or accepts 0. */
export function salienceFor(
  index: CorpusIndex,
  term: string,
  headOf = 0,
  pinned = false,
): Salience {
  return salienceOf(index, keyOf(index, term), rowsMatching(index, term), headOf, pinned);
}

// ---------------------------------------------------------------------------
// Leg C - Komposita and Bandwurmwörter
// ---------------------------------------------------------------------------

/** Linking elements German inserts at a compound join. The empty string is the
 * common case and is listed for completeness of the model, not as a special. */
const LINKS = ['', 'es', 'en', 'er', 's', 'n', 'e'] as const;

/** A compound is worth splitting from this length up: German capitalises its
 * nouns and writes them together, so length alone is a good enough filter and
 * the split itself rejects what is not decomposable. */
const MIN_COMPOUND = 12;

/** 3+ constituents, or this long. Top priority regardless of `df`: there is no
 * short idiomatic French, so the model constructs a phrase per row and will
 * construct a different one each time. */
const BANDWURM_LENGTH = 20;

/** Cap on reported alternative splits; ambiguity is a finding, a combinatorial
 * explosion is not. */
const MAX_SPLITS = 8;

/**
 * Split `word` into attested constituents, minimising the number of parts.
 *
 * The lexicon is the corpus's own shorter noun tokens, so this needs no
 * dictionary and no morphology: 2125 rows of dense domain German supply
 * `Daten`, `Sicherung`, `Schutz`, `Bedarf`, `Richtlinie`, `Konzept`. Ambiguous
 * splits are all returned rather than silently resolved - `Wachstube` is
 * `Wach|stube` or `Wachs|tube` and no amount of scoring knows which.
 *
 * Returns `[]` when the word does not decompose into at least two parts.
 */
export function splitCompound(word: string, lexicon: ReadonlySet<string>): string[][] {
  const n = word.length;
  const best = new Array<number>(n + 1).fill(Number.POSITIVE_INFINITY);
  const from: { at: number; part: string }[][] = Array.from({ length: n + 1 }, () => []);
  best[0] = 0;

  for (let p = 0; p <= n; p++) {
    if (best[p] === Number.POSITIVE_INFINITY) continue;
    for (let q = p + MIN_STEM; q <= n; q++) {
      // The whole word is itself in the lexicon (it is attested); taking it as
      // a single part is the one split we never want, so it is excluded here
      // rather than filtered out afterwards.
      if (p === 0 && q === n) continue;
      const part = word.slice(p, q);
      if (!lexicon.has(part)) continue;
      for (const link of LINKS) {
        const r = q + link.length;
        if (r > n || word.slice(q, r) !== link) continue;
        // A link joins two parts, so the word may not end on one.
        if (r === n && link !== '') continue;
        const cost = (best[p] ?? Number.POSITIVE_INFINITY) + 1;
        const current = best[r] ?? Number.POSITIVE_INFINITY;
        if (cost < current) {
          best[r] = cost;
          from[r] = [{ at: p, part }];
        } else if (cost === current) {
          from[r]?.push({ at: p, part });
        }
      }
    }
  }

  if (best[n] === Number.POSITIVE_INFINITY) return [];
  const paths = (end: number): string[][] => {
    if (end === 0) return [[]];
    const out: string[][] = [];
    for (const { at, part } of from[end] ?? []) {
      if ((best[at] ?? Number.POSITIVE_INFINITY) + 1 !== best[end]) continue;
      for (const prefix of paths(at)) out.push([...prefix, part]);
    }
    return out;
  };
  const splits = paths(n).filter((parts) => parts.length >= 2);
  splits.sort((a, b) => a.join('|').localeCompare(b.join('|')));

  // Collapse the one ambiguity that is not an ambiguity. BSI writes suspended
  // compounds (`Sicherheits- und Schulungsmaßnahmen`), which leaves `sicherheits`
  // in the corpus as a token of its own, so `Sicherheitsanforderungen` splits
  // both as `sicherheit|s|anforderungen` and as `sicherheits|anforderungen` -
  // the same analysis twice, differing only in which side of the join owns the
  // linking element. Two splits that agree once the links are stripped are one
  // reading, and the shorter stem is the right representative. A real ambiguity
  // (`wach|stube` vs `wachs|tube`) survives, because stripping the link from
  // `wachs` does not make the two agree.
  const canonical = (parts: readonly string[]): string =>
    parts
      .map((part, position) => {
        if (position === parts.length - 1) return part;
        for (const link of LINKS) {
          if (!link || !part.endsWith(link)) continue;
          const stem = part.slice(0, part.length - link.length);
          if (stem.length >= MIN_STEM && lexicon.has(stem)) return stem;
        }
        return part;
      })
      .join('|');
  const distinct = new Map<string, string[]>();
  for (const parts of splits)
    if (!distinct.has(canonical(parts))) distinct.set(canonical(parts), parts);
  return [...distinct.values()].slice(0, MAX_SPLITS);
}

export interface CompoundSplit {
  /** The compound in its attested spelling. */
  readonly word: string;
  readonly splits: readonly (readonly string[])[];
  /** Distinct final constituents across the minimal splits. French puts the
   * head first, so getting it wrong produces fluent French that says something
   * else, and no other guardrail in the pipeline looks at this. More than one
   * head means the split is genuinely ambiguous. */
  readonly heads: readonly string[];
  readonly bandwurm: boolean;
  readonly df: number;
}

export interface CompoundFamily {
  /** The shared head or modifier, in its attested spelling. */
  readonly stem: string;
  /** Member compounds, attested spelling, most frequent first. */
  readonly members: readonly string[];
}

/** Leg C over a whole corpus: split every long noun, then index the results by
 * head and by modifier. The two family indexes are the highest-leverage
 * artifact of the analysis - pinning one head makes a whole family consistent
 * at a stroke. */
export function analyzeCompounds(index: CorpusIndex): {
  compounds: CompoundSplit[];
  byHead: CompoundFamily[];
  byModifier: CompoundFamily[];
} {
  const lexicon = new Set<string>();
  for (const word of index.postings.keys()) if (word.length >= MIN_STEM) lexicon.add(word);

  const compounds: CompoundSplit[] = [];
  const heads = new Map<string, Map<string, number>>();
  const modifiers = new Map<string, Map<string, number>>();

  const seen = new Set<string>();
  for (const [word, rows] of index.postings) {
    const key = index.citation.get(word) ?? word;
    if (seen.has(key) || key.length < MIN_COMPOUND || !nounLike(index, word)) continue;
    seen.add(key);
    const splits = splitCompound(key, lexicon);
    if (!splits.length) continue;
    const spelling = surfaceOf(index, key);
    const headSet = [...new Set(splits.map((parts) => parts[parts.length - 1] ?? ''))].sort();
    compounds.push({
      word: spelling,
      splits,
      heads: headSet,
      bandwurm: (splits[0]?.length ?? 0) >= 3 || key.length >= BANDWURM_LENGTH,
      df: rows.size,
    });
    const preferred = splits[0] ?? [];
    // Key a family by the citation form of its stem, not by the literal
    // substring: `Betriebssystem` ends in `system` and `Detektionssysteme` in
    // `systeme`, and two families twenty rows apart would under-report the very
    // fan-out that marks `System` as a generic head.
    const record = (into: Map<string, Map<string, number>>, stem: string) => {
      const key = index.citation.get(stem) ?? stem;
      let family = into.get(key);
      if (!family) {
        family = new Map();
        into.set(key, family);
      }
      family.set(spelling, rows.size);
    };
    const head = preferred[preferred.length - 1];
    const modifier = preferred[0];
    if (head) record(heads, head);
    if (modifier) record(modifiers, modifier);
  }

  compounds.sort((a, b) => b.df - a.df || a.word.localeCompare(b.word));
  const families = (from: Map<string, Map<string, number>>): CompoundFamily[] =>
    [...from.entries()]
      .filter(([, members]) => members.size >= 2)
      .map(([stem, members]) => ({
        stem: surfaceOf(index, stem),
        members: [...members.entries()]
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .map(([word]) => word),
      }))
      .sort((a, b) => b.members.length - a.members.length || a.stem.localeCompare(b.stem));

  return { compounds, byHead: families(heads), byModifier: families(modifiers) };
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

export interface Analysis {
  readonly rows: number;
  readonly groups: number;
  readonly alignment?: {
    readonly check: AlignmentCheck;
    readonly findings: readonly AlignmentFinding[];
  };
  readonly salience: readonly Salience[];
  readonly compounds: readonly CompoundSplit[];
  readonly byHead: readonly CompoundFamily[];
  readonly byModifier: readonly CompoundFamily[];
}

/** The source forms already pinned in the pack for the analysed language,
 * reduced to citation keys so a pinned term is recognised however the corpus
 * inflected it. */
function pinnedKeys(
  index: CorpusIndex,
  entries: readonly TermEntry[],
  anchorOf: (entry: TermEntry) => readonly string[],
): Set<string> {
  const keys = new Set<string>();
  for (const entry of entries) for (const term of anchorOf(entry)) keys.add(keyOf(index, term));
  return keys;
}

/**
 * Legs B and C over one corpus, plus leg A when an aligned counterpart corpus
 * is supplied. Entry-driven alignment is the *coverage* check (which pinned
 * entry has no attested counterpart); the salience list run the other way is
 * where this flow's own value is, since it surfaces the terms the pack never
 * needed to pin because the other source language flattened them.
 */
export function analyzeTerms(
  index: CorpusIndex,
  entries: readonly TermEntry[],
  anchorOf: (entry: TermEntry) => readonly string[],
  against?: {
    readonly index: CorpusIndex;
    readonly sourceOf: (entry: TermEntry) => readonly string[];
  },
  options: AlignOptions = {},
): Analysis {
  const { compounds, byHead, byModifier } = analyzeCompounds(index);
  const fanout = new Map<string, number>();
  for (const family of byHead) fanout.set(keyOf(index, family.stem), family.members.length);
  const pinned = pinnedKeys(index, entries, anchorOf);

  const byKey = new Map<string, Set<number>>();
  for (const [word, rows] of index.postings) {
    if (!nounLike(index, word)) continue;
    const key = index.citation.get(word) ?? word;
    let merged = byKey.get(key);
    if (!merged) {
      merged = new Set();
      byKey.set(key, merged);
    }
    for (const row of rows) merged.add(row);
  }

  const salience: Salience[] = [];
  for (const [key, rows] of byKey) {
    if (rows.size < TIERS.noiseBelowDf) continue; // the noise tier is not worth printing
    salience.push(salienceOf(index, key, rows, fanout.get(key) ?? 0, pinned.has(key)));
  }
  salience.sort(
    (a, b) =>
      Number(b.tier === 'must-pin') - Number(a.tier === 'must-pin') ||
      b.dispersion * b.df - a.dispersion * a.df ||
      a.term.localeCompare(b.term),
  );

  return {
    rows: index.rows.length,
    groups: index.groupCount,
    alignment: against
      ? {
          check: checkAlignment(against.index, index),
          findings: alignEntries(
            against.index,
            index,
            entries,
            against.sourceOf,
            anchorOf,
            options,
          ),
        }
      : undefined,
    salience,
    compounds,
    byHead,
    byModifier,
  };
}

function round(value: number): string {
  return value.toFixed(2);
}

/** Human-readable worklist. `--json` carries the raw numbers, so this is free
 * to be a summary: it prints what an author reads top to bottom. */
export function formatAnalysis(analysis: Analysis, limit = 40): string {
  const lines: string[] = [];
  lines.push(`corpus: ${analysis.rows} rows, ${analysis.groups} groups`);

  if (analysis.alignment) {
    const { check, findings } = analysis.alignment;
    lines.push('');
    lines.push(
      `leg A - alignment: ${check.aligned} rows aligned, ${check.onlyLeft.length} left-only, ${check.onlyRight.length} right-only`,
    );
    if (check.onlyLeft.length || check.onlyRight.length)
      lines.push('  WARNING: the corpora are not the same requirement set; leg A below is unsound');
    const unmatched = findings.filter((f) => !f.anchored.length && !f.candidates.length);
    const proposed = findings.filter((f) => !f.anchored.length && f.candidates.length);
    lines.push(
      `  ${findings.length} entries: ${findings.length - unmatched.length - proposed.length} already anchored, ${proposed.length} with candidates, ${unmatched.length} with none`,
    );
    for (const finding of proposed.slice(0, limit)) {
      lines.push(
        `  [${finding.entryIndex}] ${finding.source.join(' / ')}  (${finding.sourceRows} rows)`,
      );
      for (const candidate of finding.candidates)
        lines.push(
          `      ${candidate.term}  dice=${round(candidate.dice)} overlap=${candidate.overlap}/${candidate.rows}`,
        );
      const first = finding.candidates[0]?.examples[0];
      if (first) lines.push(`      e.g. ${first.identifier}: ${first.text.slice(0, 140)}`);
    }
    if (unmatched.length)
      lines.push(
        `  no candidate (a decision to record): ${unmatched.map((f) => `[${f.entryIndex}] ${f.source[0] ?? ''}`).join(', ')}`,
      );
  }

  const mustPin = analysis.salience.filter((s) => s.tier === 'must-pin');
  lines.push('');
  const unpinned = mustPin.filter((s) => !s.pinned);
  lines.push(
    `leg B - salience: ${mustPin.length} must-pin (${unpinned.length} not yet pinned), ${analysis.salience.length} scored`,
  );
  if (analysis.groups <= 1)
    lines.push(
      '  NOTE: this source has no grouping column, so dispersion is 0 and nothing can reach',
      '  must-pin. Candidate detection also leans on German capitalising its nouns, so legs B',
      '  and C are thin for an English source by construction, not by accident.',
    );
  lines.push('  term / df / groups / dispersion / collocate / heads / shape / pinned');
  for (const term of mustPin.slice(0, limit))
    lines.push(
      `  ${term.term}\t${term.df}\t${term.groups}\t${round(term.dispersion)}\t${round(term.collocateEntropy)}\t${term.headOf}\t${term.shape}\t${term.pinned ? 'pinned' : 'NEW'}`,
    );

  const bandwurm = analysis.compounds.filter((c) => c.bandwurm);
  lines.push('');
  lines.push(
    `leg C - compounds: ${analysis.compounds.length} split, ${bandwurm.length} Bandwurm, ${analysis.byHead.length} head families`,
  );
  for (const compound of bandwurm.slice(0, limit))
    lines.push(
      `  ${compound.word}\t${compound.df}\t${compound.splits.map((s) => s.join('|')).join('  or  ')}`,
    );
  for (const family of analysis.byHead.slice(0, limit))
    lines.push(`  *${family.stem} (${family.members.length}): ${family.members.join(', ')}`);

  return lines.join('\n');
}
