// The terminology pack is authored as structured YAML (the source of truth) and
// validated against a fixed shape here, so tooling consumes real data instead
// of parsing prose. The human-readable / reviewer-prompt `terminology.md` is a
// generated artifact rendered from the same data (see `renderMarkdown` and the
// `termbase-render` CLI command); a test asserts the committed Markdown matches
// what the YAML renders, so the two never drift.

import { parse } from 'yaml';
import type { SourceLang } from './types.ts';

export interface TermEntry {
  /** English source term(s) for one concept; any may match the source text. */
  readonly source: string[];
  /** German source term(s) for the same concept, for targets that translate
   * from German. Optional, and its absence is non-participation rather than
   * fallback: the entry is skipped by the German `missing-canonical` scan
   * instead of being scanned through its English forms, and it renders with no
   * source side at all. Falling back would put English words into a reviewer
   * prompt that is meant to hold none. `avoid` still fires either way, because
   * `avoid` scans the French and knows nothing about the source. */
  readonly source_de: string[];
  /** Dutch source term(s) for the same concept, on the same terms as
   * `source_de`: taken from the corpus rather than from a dictionary, and its
   * absence is non-participation rather than fallback. */
  readonly source_nl: string[];
  /** Canonical target-language rendering(s); the preferred form(s). */
  readonly target: string[];
  /** Mistranslations to steer away from (drives the `avoid` scan rule). */
  readonly avoid: string[];
  /** Other attested-but-not-preferred forms; accepted, so they suppress the
   * `missing-canonical` rule but are not suggested. */
  readonly variants: string[];
  /** Cited authorities, e.g. `['ANSSI', 'EUR-Lex']`. */
  readonly sources: string[];
  /** Freeform usage context, rendered as a parenthetical note. */
  readonly note?: string;
  /** Optional section grouping for the rendered Markdown. */
  readonly domain?: string;
  /** SCOPE: target ids the term is restricted to. Empty (default) = shared with
   * every target - the enrichment. Non-empty = participates only in these. */
  readonly only: string[];
  /** SCOPE, the other way round: target ids the term is withheld from. Every
   * other target takes it, **including targets added later**, which is the
   * whole reason this exists beside `only`: an entry that is right everywhere
   * except in one or two corpora cannot be expressed as an allowlist without
   * someone remembering to extend that list every time a target is added.
   *
   * Reach for it when a corpus has already settled on a different rendering and
   * is not being re-opened. `allow list` / `deny list` are the case it was added
   * for: ANSSI's `liste d'autorisation` / `liste de blocage` is right, and both
   * Grundschutz corpora are translated and closed with `liste blanche` /
   * `liste noire`, so the entry would only generate findings nobody will act on.
   *
   * Mutually exclusive with `only`, which is checked: an entry that names both
   * is stating its scope twice and the two can disagree. */
  readonly except: string[];
  /** PROVENANCE: target ids this term originated from, informational only; never
   * affects scanning. Surfaced as "(origine: ...)" in findings and the rendered
   * note. A scoped term with no explicit origin displays its `only` list. */
  readonly origin: string[];
}

export interface TermPack {
  readonly title: string;
  /** Authoring documentation for whoever edits the YAML. Validated so a typo is
   * still caught, kept on the parsed pack, and never rendered (`renderMarkdown`). */
  readonly intro?: string;
  readonly terms: TermEntry[];
}

const TERM_FIELDS = new Set([
  'source',
  'source_de',
  'source_nl',
  'target',
  'avoid',
  'variants',
  'sources',
  'note',
  'domain',
  'only',
  'except',
  'origin',
]);

function asStringList(value: unknown, ctx: string): string[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string'))
    throw new Error(`${ctx} must be a list of strings`);
  return (value as string[]).map((s) => s.trim()).filter(Boolean);
}

function asOptString(value: unknown, ctx: string): string | undefined {
  if (value == null) return undefined;
  if (typeof value !== 'string') throw new Error(`${ctx} must be a string`);
  return value.trim() || undefined;
}

/** Parse and validate a terminology pack. Throws with a located message on any
 * shape violation - the enforcement point for the YAML schema. */
export function loadTermbase(yamlText: string): TermPack {
  const doc = parse(yamlText) as unknown;
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc))
    throw new Error('terminology: top-level YAML must be a mapping');
  const root = doc as Record<string, unknown>;

  const title = asOptString(root.title, "terminology: 'title'");
  if (!title) throw new Error("terminology: 'title' (string) is required");
  const intro = asOptString(root.intro, "terminology: 'intro'");
  if (!Array.isArray(root.terms)) throw new Error("terminology: 'terms' must be a list");

  const terms: TermEntry[] = root.terms.map((raw, i) => {
    const ctx = `terminology term ${i + 1}`;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
      throw new Error(`${ctx} must be a mapping`);
    const entry = raw as Record<string, unknown>;
    for (const key of Object.keys(entry))
      if (!TERM_FIELDS.has(key)) throw new Error(`${ctx}: unknown field '${key}'`);
    const source = asStringList(entry.source, `${ctx} 'source'`);
    const source_de = asStringList(entry.source_de, `${ctx} 'source_de'`);
    const source_nl = asStringList(entry.source_nl, `${ctx} 'source_nl'`);
    const target = asStringList(entry.target, `${ctx} 'target'`);
    // At least one source side, not `source` specifically. The stricter rule
    // was right while every pack was reached from English and `source` was the
    // one that could not be absent; the English canon broke it, because its
    // entries are anchored in Dutch and an English `source` beside an English
    // `target` would be the same word written twice to satisfy a check. What
    // has to hold either way is that an entry is findable from *some* source
    // language - an entry findable from none participates in no scan and
    // renders with no left-hand side anywhere, which is a typo rather than a
    // decision.
    if (!source.length && !source_de.length && !source_nl.length)
      throw new Error(
        `${ctx}: needs at least one source side ('source', 'source_de' or 'source_nl')`,
      );
    if (!target.length) throw new Error(`${ctx}: 'target' must be a non-empty list of strings`);
    const only = asStringList(entry.only, `${ctx} 'only'`);
    const except = asStringList(entry.except, `${ctx} 'except'`);
    if (only.length && except.length)
      throw new Error(`${ctx}: 'only' and 'except' are mutually exclusive; state the scope once`);
    return {
      source,
      source_de,
      source_nl,
      target,
      avoid: asStringList(entry.avoid, `${ctx} 'avoid'`),
      variants: asStringList(entry.variants, `${ctx} 'variants'`),
      sources: asStringList(entry.sources, `${ctx} 'sources'`),
      note: asOptString(entry.note, `${ctx} 'note'`),
      domain: asOptString(entry.domain, `${ctx} 'domain'`),
      only,
      except,
      origin: asStringList(entry.origin, `${ctx} 'origin'`),
    };
  });

  return { title, intro, terms };
}

/** Keep the entries in scope for `targetId`: those with no `only` (shared) or
 * whose `only` list names the target, minus those whose `except` list names it.
 * Returns a new pack, `title`/`intro` kept. */
export function filterForTarget(pack: TermPack, targetId: string): TermPack {
  return {
    ...pack,
    terms: pack.terms.filter(
      (t) => (t.only.length === 0 || t.only.includes(targetId)) && !t.except.includes(targetId),
    ),
  };
}

/** The source forms `entry` participates with when read from a target that
 * translates out of `sourceLang`. One French canon is reached from several
 * source languages, so the side that varies is chosen here and nowhere else.
 * An empty result means the entry has no anchor in that language: it does not
 * take part in source-side matching, and it renders without a source side. */
export function sourceTermsFor(entry: TermEntry, sourceLang: SourceLang): string[] {
  switch (sourceLang) {
    case 'German':
      return entry.source_de;
    case 'Dutch':
      return entry.source_nl;
    default:
      return entry.source;
  }
}

/** Provenance labels to show for `entry` when read from `targetId`: the explicit
 * `origin`, else the `only` scope, with the current target removed (a term
 * native to the current target carries no provenance annotation). */
export function originFor(entry: TermEntry, targetId?: string): string[] {
  const labels = entry.origin.length ? entry.origin : entry.only;
  return targetId ? labels.filter((id) => id !== targetId) : [...labels];
}

/** Assert every `only`/`except`/`origin` id references a known target. The pure
 * schema layer does not know the target registry, so the caller supplies the id
 * set; `src/targets` wires this to `TARGET_IDS`.
 *
 * `except` matters most here: a typo in an allowlist makes a term vanish, which
 * someone notices, while a typo in a denylist silently withholds nothing and the
 * corpus it was meant to spare picks the term up anyway. */
export function assertKnownTargets(pack: TermPack, validIds: Iterable<string>): void {
  const valid = new Set(validIds);
  pack.terms.forEach((t, i) => {
    for (const id of [...t.only, ...t.except, ...t.origin])
      if (!valid.has(id)) throw new Error(`terminology term ${i + 1}: unknown target id '${id}'`);
  });
}

/**
 * The words this file writes around the data, in the language of the pack it is
 * rendering.
 *
 * These are not decoration. The rendered Markdown is injected verbatim into the
 * reviewer prompt, so a label here is prose the model reads - and the rule every
 * target is held to is that a prompt is written in the origin language or the
 * destination language and never a third. While every pack was French the
 * labels could be French constants; an English canon rendered with `eviter:`
 * and `Canon français` would put a third language inside `nis2-nl-en`'s prompt,
 * which `assertPromptLanguage` cannot catch because it reads `prompts/*.md` and
 * this text arrives from the termbase instead.
 */
interface CanonLabels {
  readonly avoid: string;
  readonly also: string;
  readonly origin: string;
  readonly heading: string;
  readonly intro: string;
}

const LABELS: Readonly<Record<string, CanonLabels>> = {
  French: {
    avoid: 'eviter',
    also: 'aussi',
    origin: 'origine',
    heading: 'Canon français',
    intro:
      'Entrées sans forme attestée dans la langue source : le rendu français ' +
      'ci-dessous reste le canon, et les formes marquées "eviter" restent proscrites.',
  },
  English: {
    avoid: 'avoid',
    also: 'also',
    origin: 'origin',
    heading: 'English canon',
    intro:
      'Entries with no attested form in the source language: the English rendering ' +
      'below is still the canon, and the forms marked "avoid" are still proscribed.',
  },
};

/** Labels for a destination language, falling back to French - which is what
 * every pack was before there were two, so an unlisted language renders exactly
 * as it did rather than throwing on a call site that never passed one. */
function labelsFor(targetLang: string): CanonLabels {
  return LABELS[targetLang] ?? (LABELS.French as CanonLabels);
}

/** One entry as a Markdown bullet. `source` is the entry's forms in the reading
 * target's source language; when it is empty the bullet carries the target side
 * alone (see the canon section at the end of `renderMarkdown`). */
function renderEntry(
  entry: TermEntry,
  origin: string[],
  source: string[],
  labels: CanonLabels,
): string {
  const notes: string[] = [];
  if (entry.note) notes.push(entry.note);
  if (entry.avoid.length) notes.push(`${labels.avoid}: ${entry.avoid.join(', ')}`);
  if (entry.variants.length) notes.push(`${labels.also}: ${entry.variants.join(', ')}`);
  if (origin.length) notes.push(`${labels.origin}: ${origin.join(', ')}`);
  const target = entry.target.join(' / ');
  let line = source.length ? `- ${source.join(' / ')} -> ${target}` : `- ${target}`;
  if (notes.length) line += ` (${notes.join(' ; ')})`;
  if (entry.sources.length) line += ` [${entry.sources.join(', ')}]`;
  return line;
}

/** Render a pack to the Markdown that is injected into the reviewer prompt and
 * read by humans. Deterministic: terms are grouped by `domain` in first-seen
 * order, so a stable pack yields a stable file (and a stable review hash). Pass
 * `targetId` (the target this file is rendered for) so a shared term's origin is
 * surfaced only when it differs from the reader's own target, and `sourceLang`
 * so each entry shows the source form that target actually reads.
 *
 * The pack's `intro` is deliberately NOT rendered. It documents the YAML's own
 * field syntax (`only:`, `origin:`, `source:`, `source_de:`) for whoever edits
 * the pack, who is already reading the YAML; a reviewer handed the Markdown can
 * act on none of it, it costs tokens in every reviewer prompt, and in the German
 * pack it was the only English prose left in the file.
 *
 * Entries with no form in `sourceLang` have no left-hand side to print, so they
 * fall to a trailing target-only section instead of being dropped: the reviewer
 * still learns that `plan de secours` is canonical and that its `avoid` variants
 * are banned, which costs nothing to keep and is consistency the pack already
 * paid for. The split is derived from the pack, so it stays ordering-stable. */
export function renderMarkdown(
  pack: TermPack,
  targetId?: string,
  sourceLang: SourceLang = 'English',
  targetLang = 'French',
): string {
  const labels = labelsFor(targetLang);
  const out: string[] = [`# ${pack.title}`, ''];

  const order: string[] = [];
  const groups = new Map<string, TermEntry[]>();
  const targetOnly: TermEntry[] = [];
  for (const term of pack.terms) {
    if (!sourceTermsFor(term, sourceLang).length) {
      targetOnly.push(term);
      continue;
    }
    const domain = term.domain ?? '';
    let bucket = groups.get(domain);
    if (!bucket) {
      bucket = [];
      groups.set(domain, bucket);
      order.push(domain);
    }
    bucket.push(term);
  }

  for (const domain of order) {
    if (domain) out.push(`## ${domain}`, '');
    for (const term of groups.get(domain) ?? [])
      out.push(
        renderEntry(term, originFor(term, targetId), sourceTermsFor(term, sourceLang), labels),
      );
    out.push('');
  }

  if (targetOnly.length) {
    out.push(`## ${labels.heading}`, '', labels.intro, '');
    for (const term of targetOnly)
      out.push(renderEntry(term, originFor(term, targetId), [], labels));
    out.push('');
  }

  return `${out.join('\n').trimEnd()}\n`;
}
