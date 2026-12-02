// Word-by-word term matching, shared by every tool that looks for a termbase
// entry inside a corpus cell (`terminology-check.ts` today).
//
// A term is compared word by word rather than as a literal substring, which
// buys three things a plain `includes` misses:
//   separators   any run of whitespace, hyphen or apostrophe joins two words, so
//                the ASCII `'` the termbase is authored with matches the
//                typographic U+2019 models actually emit (`test d'intrusion`),
//                and `IT-Grundschutz` matches however it is punctuated.
//   inflection   a citation form matches its inflected forms, so
//                `logiciel malveillant` matches `logiciels malveillants` and
//                `Maßnahme` matches `Maßnahmen`.
//   determiners  a determiner slot may shift or appear between two words, so
//                `analyse de vulnérabilités` matches `analyse des
//                vulnérabilités` and `operator PC`'s avoid form `PC opérateur`
//                matches `les PC des opérateurs`.
// Intervening content words still block a match, so the canonical `analyse
// automatisée de vulnérabilités` does not trip its own `analyse de
// vulnérabilités` avoid term. Matching is case- and diacritic-insensitive, so
// `Test de Penetration` still matches `test de pénétration`.
//
// Those three rules are language-specific, so they are grouped into a
// `MatchProfile` and chosen per language, on both sides: `matchProfileFor`
// reads a `SourceLang`, `targetProfileFor` a destination language. A profile is
// a property of a writing system - `ß` folds to `ss` in every German text there
// is - and not a judgement about how one corpus should be rendered. Tables of
// that second kind (which French modal a German MUSS becomes) stay in the
// target directory; see `grundschutz-2023-de/modals.ts`.
//
// The target side was French for as long as every target translated into
// French. `nis2-nl-en` publishes English, so the destination is now a dispatch
// too - and it has to be, because the two sides differ in exactly the places a
// profile exists to describe: English inserts `the`/`a`/`an` where French
// inserts `de`/`des`, and the French list is inert in English rather than
// wrong, so the failure would have been silent under-matching in the `avoid`
// scan rather than an error anyone would see.

import type { SourceLang } from './types.ts';

export interface MatchProfile {
  /** Lowercase and strip diacritics. Not necessarily length-preserving. */
  readonly fold: (s: string) => string;
  /** Alternation matching one determiner the text may insert between two words
   * of a term. */
  readonly det: string;
  /** Optional-suffix group appended to every word of a term, absorbing the
   * language's inflection of the citation form. */
  readonly inflection: string;
  /** The same suffixes as data, longest first. `inflection` is built from this
   * list, so a tool that reasons about inflection (grouping `Maßnahme` with
   * `Maßnahmen` when indexing a corpus) reads the one list the matcher uses
   * rather than a second copy that would drift from it. */
  readonly suffixes: readonly string[];
}

const DIACRITICS: Record<string, string> = {
  à: 'a',
  â: 'a',
  ä: 'a',
  á: 'a',
  ã: 'a',
  ç: 'c',
  é: 'e',
  è: 'e',
  ê: 'e',
  ë: 'e',
  î: 'i',
  ï: 'i',
  í: 'i',
  ô: 'o',
  ö: 'o',
  ó: 'o',
  õ: 'o',
  ù: 'u',
  û: 'u',
  ü: 'u',
  ú: 'u',
  ÿ: 'y',
  ñ: 'n',
};

const DIACRITIC_RE = new RegExp(`[${Object.keys(DIACRITICS).join('')}]`, 'g');

/** Lowercase and strip French diacritics, preserving length and offsets. */
function foldFrench(s: string): string {
  return s.toLowerCase().replace(DIACRITIC_RE, (c) => DIACRITICS[c] ?? c);
}

/** As `foldFrench` (which already maps `ä/ö/ü`), plus the eszett. `ß` is not a
 * diacritic and has no single-letter fold: left alone it is a non-word
 * character, so `Maßnahme` would split into `ma` + `nahme` and never match
 * itself. `ss` is its attested alternative spelling, and it is what makes
 * `Maßnahme` (1163 eszett tokens in the Grundschutz corpus) matchable at all.
 * Not length-preserving, which is why a German match yields a boolean and never
 * an offset - see `hasTerm`. */
function foldGerman(s: string): string {
  return foldFrench(s).replace(/ß/g, 'ss');
}

/** A run of separators between two words: whitespace, hyphen, or apostrophe
 * (ASCII U+0027 or typographic U+2019). Folds the authored `'` to the emitted
 * `’` so `test d'intrusion` matches `test d’intrusion`. */
const SEP = "[\\s'’-]+";

/** French: one optional determiner (partitive/elided articles), longest form
 * first for greedy alternation. Lets `analyse de vulnérabilités` match `analyse
 * des vulnérabilités`. */
const FRENCH_DET = '(?:des|de|du|d|les|le|la|l)';
/** German: the definite and indefinite articles in every case, longest first.
 * The French list is not merely useless in a German haystack, it is wrong: `de`
 * and `la` are not German words, and `der`/`des` inflect where French does not. */
const GERMAN_DET = '(?:eines|einem|einer|eine|ein|das|dem|den|der|des|die)';
/** Dutch: the two definite articles, the indefinite one, and the demonstratives
 * a legal text uses as often as the plain article, plus the genitive forms that
 * survive only in formal registers - which a statute is. Measured over the
 * Cyberbeveiligingswet's own text: `de` 1243, `het` 579, `een` 426, `die` 283,
 * `deze` 124, `dat` 81, `der` 2, `des`/`den` 0. The last three are kept in spite
 * of the counts, because `der`/`des`/`den` are exactly the forms a citation
 * (`de bescherming der netwerken`) reaches for and their absence from this
 * corpus is a fact about 497 rows rather than about Dutch. Longest first. */
const DUTCH_DET = '(?:deze|een|het|der|des|den|die|dat|de)';
/** English: the three articles. Nothing else inserts between two words of a
 * term the way a French partitive does. */
const ENGLISH_DET = '(?:the|an|a)';

/** French: an optional plural `s`/`x`, so the citation form matches its plural. */
const FRENCH_SUFFIXES = ['s', 'x'] as const;
/** German: the noun plural/genitive and adjective agreement endings, measured
 * against the corpus rather than taken from a grammar. Without it the rule that
 * needs it most fires on nothing: `Maßnahmen` occurs 96 times and bare
 * `Maßnahme` never, `Vorgaben` 110 against 1, `Berechtigungen` 118 against 7.
 * `-er`/`-em` are the adjective endings a multi-word entry needs
 * (`personenbezogener Daten`). The cost is a false match where stem + ending is
 * a different word (`Arbeit` + `er`); that direction only adds an advisory
 * finding, while the missing suffixes silently delete the rule.
 * Longest first, so the alternation is greedy. */
const GERMAN_SUFFIXES = ['en', 'em', 'er', 'es', 'e', 'n', 'm', 'r', 's'] as const;
/** Dutch: the two plural endings and the linking `-n`, measured against this
 * corpus rather than taken from a grammar. Both numbers occur heavily and in
 * both directions, so a citation form pinned either way would miss the other
 * half: `entiteit` 273 / `entiteiten` 100, `autoriteit` 120 / `autoriteiten` 26,
 * `dienst` 19 / `diensten` 65, `aanbieder` 17 / `aanbieders` 52, `gegeven` 3 /
 * `gegevens` 41, `systeem` 1 / `systemen` 12. `-e` is the attributive adjective
 * ending a multi-word entry needs (`bevoegde autoriteit` 134, `essentiële
 * entiteit` 101). Longest first, so the alternation is greedy. */
const DUTCH_SUFFIXES = ['en', 'es', 'e', 'n', 's'] as const;
/** English: the plural, and the `-es` that follows a sibilant. */
const ENGLISH_SUFFIXES = ['es', 's'] as const;

/** An optional-suffix group: `(?:en|em|...)?`. */
function inflectionGroup(suffixes: readonly string[]): string {
  return `(?:${suffixes.join('|')})?`;
}

const FRENCH: MatchProfile = {
  fold: foldFrench,
  det: FRENCH_DET,
  inflection: inflectionGroup(FRENCH_SUFFIXES),
  suffixes: FRENCH_SUFFIXES,
};

const GERMAN: MatchProfile = {
  fold: foldGerman,
  det: GERMAN_DET,
  inflection: inflectionGroup(GERMAN_SUFFIXES),
  suffixes: GERMAN_SUFFIXES,
};

/** Dutch reuses the French fold: the corpus carries `ö ë ï é` and nothing else
 * outside ASCII, all four of which the shared table already maps, and Dutch has
 * no eszett. So the fold stays length-preserving and a Dutch match can still
 * yield an offset. What Dutch does *not* share is the determiner slot and the
 * inflection, which is the whole reason this is its own profile rather than the
 * French one relabelled. */
const DUTCH: MatchProfile = {
  fold: foldFrench,
  det: DUTCH_DET,
  inflection: inflectionGroup(DUTCH_SUFFIXES),
  suffixes: DUTCH_SUFFIXES,
};

const ENGLISH: MatchProfile = {
  fold: foldFrench,
  det: ENGLISH_DET,
  inflection: inflectionGroup(ENGLISH_SUFFIXES),
  suffixes: ENGLISH_SUFFIXES,
};

/** The profile for reading source text written in `sourceLang`. */
export function matchProfileFor(sourceLang: SourceLang): MatchProfile {
  switch (sourceLang) {
    case 'German':
      return GERMAN;
    case 'Dutch':
      return DUTCH;
    default:
      return ENGLISH;
  }
}

/**
 * The profile for reading text written in a destination language, keyed by the
 * display name a `TargetConfig.targetLang` uses.
 *
 * Unknown languages fall back to English rather than throwing, and that is the
 * safe direction: the fallback under-matches (an English determiner slot is
 * inert in an unlisted language) where a throw would take down the `avoid` scan
 * for a target whose only defect is that nobody has written its profile yet.
 * Adding a destination means adding a case here, and the miss it fixes is
 * findings that never fired.
 */
export function targetProfileFor(targetLang: string): MatchProfile {
  switch (targetLang) {
    case 'French':
      return FRENCH;
    case 'German':
      return GERMAN;
    case 'Dutch':
      return DUTCH;
    default:
      return ENGLISH;
  }
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Fold `text` and cut it into the words the matcher compares. The word
 * boundary and the fold are the matcher's own, so a tool that indexes a corpus
 * by word (`term-analysis.ts`) segments it exactly as a scan will. */
export function foldWords(text: string, profile: MatchProfile): string[] {
  return profile
    .fold(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Characters that end a sentence (or a title line), after which a capital
 * letter carries no information about a word's part of speech. */
const SENTENCE_END = /[.!?:;\n]/;

/** As `foldWords`, but pairing each word with the spelling it was written with
 * and with whether it opened a sentence, so a caller can report an attested
 * German form and can tell a capitalised noun from a capitalised sentence
 * start. The original is cut on Unicode letter/number boundaries; that yields
 * the same word list as `foldWords`, since folding never turns a letter into a
 * separator. One original token can still yield several words (a letter outside
 * the fold table); it lends its spelling and position to the first. */
export function foldTokens(
  text: string,
  profile: MatchProfile,
): { word: string; surface: string; initial: boolean }[] {
  const out: { word: string; surface: string; initial: boolean }[] = [];
  const token = /[\p{L}\p{N}]+/gu;
  let previousEnd = 0;
  let match = token.exec(text);
  while (match !== null) {
    const surface = match[0];
    const initial = match.index === 0 || SENTENCE_END.test(text.slice(previousEnd, match.index));
    previousEnd = match.index + surface.length;
    for (const word of foldWords(surface, profile)) out.push({ word, surface, initial });
    match = token.exec(text);
  }
  return out;
}

function matchIndex(haystack: string, needle: string, profile: MatchProfile): number {
  const words = foldWords(needle, profile);
  if (!words.length) return -1;
  // Each word may carry an inflection; between words, separators with an
  // optional inserted determiner. A content word not in the needle still blocks
  // the match, so `analyse de vulnérabilités` won't fire inside the canonical
  // `analyse automatisée de vulnérabilités`.
  const gap = `${SEP}(?:${profile.det}${SEP})?`;
  const body = words.map((w) => `${escapeRe(w)}${profile.inflection}`).join(gap);
  const re = new RegExp(`(?<![a-z0-9])${body}(?![a-z0-9])`);
  const m = re.exec(profile.fold(haystack));
  return m ? m.index : -1;
}

/** First index at which `needle` occurs in `haystack`, or -1, under a profile
 * whose fold is length-preserving - French, Dutch and English, all three of
 * which fold through the diacritic table and nothing else, so the index still
 * points into the original text and a caller may cut a snippet at it. Defaults
 * to French, which is what every caller wanted while every target published
 * French. Not for German: `ß` -> `ss` shifts every offset after it, which is
 * why `hasTerm` and not this is the whole API for that profile. */
export function findTerm(haystack: string, needle: string, profile: MatchProfile = FRENCH): number {
  return matchIndex(haystack, needle, profile);
}

/** Whether `needle` occurs in `haystack` under `profile`. The presence-only
 * answer is the whole API for a non-French profile, whose fold may shift
 * offsets; a caller that wants to quote the match must use `findTerm`. */
export function hasTerm(haystack: string, needle: string, profile: MatchProfile): boolean {
  return matchIndex(haystack, needle, profile) >= 0;
}
