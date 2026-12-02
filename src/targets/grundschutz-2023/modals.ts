import type { ModalLevel, ValidationContext } from 'translation-harness';
import { modalForceShiftsFor } from 'translation-harness';

/**
 * EN -> FR normative modal levels, for `modalForceShiftsFor`.
 *
 * Only capitalised forms count on either side. The compendium capitalises a
 * modal to mark requirement level, and its own casing is not always consistent
 * (a lowercase `should` does appear among the capitalised ones), so mirroring
 * the source's case is the correct translation and comparing case-sensitively
 * is what distinguishes a real shift from a faithfully mirrored lowercase.
 *
 * The table lives with the target rather than in the engine, for the reason
 * stated beside its German counterpart: the counting loop is mechanism and is
 * shared, while which words mark which level is a linguistic judgement about
 * one source language and is target data exactly like the prompt and the
 * vocabulary dictionaries.
 */
const ENGLISH_MODAL_LEVELS: readonly ModalLevel[] = [
  { level: 'MUST', source: /\bMUST\b/g, target: /\b(?:DOIT|DOIVENT)\b/g },
  { level: 'SHOULD', source: /\bSHOULD\b/g, target: /\b(?:DEVRAIT|DEVRAIENT)\b/g },
  { level: 'MAY', source: /\bMAY\b/g, target: /\b(?:PEUT|PEUVENT)\b/g },
];

/** The EN -> FR binding of `modalForceShiftsFor`, used as a validator directly. */
export function modalForceShifts(ctx: ValidationContext): string[] {
  return modalForceShiftsFor(ENGLISH_MODAL_LEVELS, ctx);
}
