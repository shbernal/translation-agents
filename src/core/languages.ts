// The language card a target declares beside its prompts.
//
// Three lines of YAML in `src/targets/<id>/languages.yaml`: the language the
// corpus is read from, the language it is written into, and the language the
// prompts themselves are written in. The first two restate what `config.ts`
// already knows, and a test holds them to it; the third is the one fact the
// config has never carried, and it is the whole reason the card exists.
//
// It replaces a token grep over the prompts of every non-English-source target.
// That guard scanned for `English`, `anglais`, `compendium` and `ELIMINATED` -
// the words most likely to survive a paragraph ported from an English-source
// sibling and quietly send the model reasoning about a text that is not in
// front of it. A word list is a proxy, and it was always the wrong shape: it
// could only ever catch the four spellings someone thought of, and it said
// nothing at all about the prompt a target actually has.
//
// The card states the thing directly instead. A prompt must be written in one
// of the two languages of the pair it serves, because those are the only two
// languages in the room: the model is reading a source in one and answering in
// the other, and a prompt in a third language is asking it to hold a text it
// cannot see. `assertPromptLanguage` is the whole rule, and it runs when a flow
// launches rather than at lint time, so it fails the run it would have spoiled
// rather than a check someone can skip.
//
// The other half of the original risk was never a word list anyway: a code
// change putting English terms wholesale into a German prompt is the structural
// assertion in `test/termbase.test.ts` that a German render carries no entry's
// English `source`. That guard is untouched and is the stronger of the two.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

/** Filename of the card, relative to a target's directory. */
export const LANGUAGE_CARD_FILE = 'languages.yaml';

/** What a target declares about the languages in play. Free strings rather than
 * `SourceLang`, because `prompts` is not a language the engine reads with and
 * `target` never was one either; the test that pins `source` and `target` to
 * the config is what keeps the vocabulary shared. */
export interface LanguageCard {
  /** Language of the corpus being read. Matches the config's `sourceLang`. */
  readonly source: string;
  /** Language being written. Matches the config's `targetLang`. */
  readonly target: string;
  /** Language the target's `prompts/*.md` are written in. */
  readonly prompts: string;
}

const FIELDS = ['source', 'target', 'prompts'] as const;

/** Parse a card's text. Separated from the read so the shape check is testable
 * without a fixture target on disk. */
export function parseLanguageCard(text: string, id: string): LanguageCard {
  const raw: unknown = parse(text);
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
    throw new Error(`target '${id}': ${LANGUAGE_CARD_FILE} must be a mapping of three fields`);
  const card = raw as Record<string, unknown>;
  for (const field of FIELDS) {
    const value = card[field];
    if (typeof value !== 'string' || value.trim() === '')
      throw new Error(`target '${id}': ${LANGUAGE_CARD_FILE} is missing '${field}'`);
  }
  const unknown = Object.keys(card).filter((k) => !FIELDS.includes(k as (typeof FIELDS)[number]));
  if (unknown.length)
    throw new Error(
      `target '${id}': ${LANGUAGE_CARD_FILE} has unexpected field(s) ${unknown.join(', ')}. ` +
        `The card is deliberately three lines; anything else belongs in config.ts or in docs/.`,
    );
  return {
    source: card.source as string,
    target: card.target as string,
    prompts: card.prompts as string,
  };
}

/** Read a target's card from its directory. */
export function readLanguageCard(dir: string, id: string): LanguageCard {
  return parseLanguageCard(readFileSync(join(dir, LANGUAGE_CARD_FILE), 'utf8'), id);
}

/**
 * The rule: a prompt is written in the origin language or the destination
 * language, never a third.
 *
 * Both readings are legitimate and a target picks one. Writing the prompt in
 * the source language puts the instructions in the same language as the text
 * being read, which is where the terminology and the modal vocabulary live;
 * writing it in the target language puts them in the language the answer has
 * to come out in. A third language is neither, and it is how an English
 * paragraph about an English edition ends up in front of a model that was
 * handed German.
 */
export function assertPromptLanguage(card: LanguageCard, id: string): void {
  if (card.prompts === card.source || card.prompts === card.target) return;
  throw new Error(
    `target '${id}': ${LANGUAGE_CARD_FILE} declares prompts in ${card.prompts}, which is ` +
      `neither the origin language (${card.source}) nor the destination language ` +
      `(${card.target}). Rewrite the target's prompts/*.md in one of the two, or correct ` +
      `the card if it is the card that is wrong.`,
  );
}
