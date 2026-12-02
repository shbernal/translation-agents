// Registry of translation targets. Each entry pairs a TargetConfig with the
// directory that holds its prompts/terminology, resolved from this module.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertKnownTargets, loadTermbase, type TermPack } from '../core/termbase.ts';
import type { TargetConfig } from '../core/types.ts';
import { cyberEssentials } from './cyber-essentials/config.ts';
import { grundschutz2023 } from './grundschutz-2023/config.ts';
import { grundschutz2023De } from './grundschutz-2023-de/config.ts';
import { kubernetesGlossary } from './kubernetes-glossary/config.ts';
import { nis2NlEn } from './nis2-nl-en/config.ts';
import { nis2NlFr } from './nis2-nl-fr/config.ts';
import { nistSp80053 } from './nist-sp800-53/config.ts';

const TARGETS_DIR = dirname(fileURLToPath(import.meta.url));

/**
 * The terminology canon per destination language.
 *
 * One canon per language a target publishes, not one per target: the whole
 * point of a pack is that a concept has *one* rendering however it is reached,
 * so every target writing French shares the French file and every target
 * writing English shares the English one. Scoping inside a pack stays the job
 * of `only`/`except`.
 *
 * The split is forced rather than chosen. A pack's `target:` side is written in
 * one language - `filterForTarget` and `sourceTermsFor` vary the *source* side
 * and nothing varies the target side - so `nis2-nl-en` could not have joined
 * the French pack without redefining what `target:` means for every existing
 * entry. Two files keep each canon a flat list somebody can read.
 */
const TERMINOLOGY_PATHS: Readonly<Record<string, string>> = {
  French: join(TARGETS_DIR, 'terminology.yaml'),
  English: join(TARGETS_DIR, 'terminology.en.yaml'),
};

/** The French canon: the one every target but `nis2-nl-en` reads, and the
 * fallback for a language with no pack of its own. Tooling that means "the
 * French pack" reaches it through `loadSharedTermbase`. */
const SHARED_TERMINOLOGY_PATH = TERMINOLOGY_PATHS.French as string;

export interface RegisteredTarget {
  config: TargetConfig;
  /** Absolute path to the target's directory (prompts, terminology). */
  dir: string;
}

const REGISTRY: TargetConfig[] = [
  nistSp80053,
  grundschutz2023,
  grundschutz2023De,
  cyberEssentials,
  nis2NlEn,
  nis2NlFr,
  kubernetesGlossary,
];

export const TARGET_IDS = REGISTRY.map((t) => t.id);

export function getTarget(id: string): RegisteredTarget {
  const config = REGISTRY.find((t) => t.id === id);
  if (!config) throw new Error(`Unknown target '${id}'. Available: ${TARGET_IDS.join(', ')}`);
  return { config, dir: join(TARGETS_DIR, id) };
}

/** Load and validate the canon for a destination language, rejecting any
 * `only`/`except`/`origin` id that is not a registered target. The one entry
 * point tooling should use. A language with no pack of its own falls back to
 * the French canon, which is what every caller meant before there were two. */
export function loadTermbaseFor(targetLang: string): TermPack {
  const path = TERMINOLOGY_PATHS[targetLang] ?? SHARED_TERMINOLOGY_PATH;
  const pack = loadTermbase(readFileSync(path, 'utf8'));
  assertKnownTargets(pack, TARGET_IDS);
  return pack;
}

/** The French canon. `loadTermbaseFor` is what a target-driven call site wants;
 * this stays for the tooling that means the French pack specifically. */
export function loadSharedTermbase(): TermPack {
  return loadTermbaseFor('French');
}

/** Every canon, by the destination language it is written in. For tooling that
 * has to touch all of them - `termbase-render` walks the targets, but a check
 * that no pack is malformed has to name the packs themselves. */
export function terminologyPaths(): Readonly<Record<string, string>> {
  return TERMINOLOGY_PATHS;
}
