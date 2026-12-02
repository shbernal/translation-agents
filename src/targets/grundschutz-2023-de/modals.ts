import type { ModalLevel } from 'translation-harness';

/**
 * DE -> FR normative modal levels, for `modalForceShiftsFor`.
 *
 * This table lives with the target rather than in the engine on purpose. The
 * counting loop (`modalForceShiftsFor`, in `translation-harness`) is mechanism
 * and is shared; which words mark which level is a linguistic judgement about
 * one source language, and is target data exactly like the prompt and the
 * vocabulary dictionaries. Two modal tables side by side in one shared module
 * would invite a future edit to harmonise them.
 *
 * Case-sensitive and capitalised-only, for the same reason as the English
 * table: BSI's own casing is the signal that a modal is normative rather than
 * ordinary prose.
 */
export const GERMAN_MODAL_LEVELS: readonly ModalLevel[] = [
  // `DARF`/`DÜRFEN` is a MUSS-level modal, not a level of its own: `DARF NICHT`
  // is a prohibition and `DARF NUR` a restriction, and both are binding. The
  // obvious bigram (`DARF NICHT`) does not work, because German sentence order
  // separates the two parts - `DÜRFEN vertrauliche Daten NICHT vom
  // Betriebssystem ...` - and because `DÜRFEN NUR als Notfallkonten dienen`
  // carries no `NICHT` at all. 80 of the corpus's 134 `DARF`/`DÜRFEN` are not
  // immediately followed by `NICHT`, so the token is counted wherever it
  // appears. French renders both as a capitalised `DOIT`/`DOIVENT` (`NE DOIT
  // PAS`, `NE DOIT ... QUE`), which is what makes them countable at this level.
  { level: 'MUSS', source: /\b(?:MUSS|MÜSSEN|DARF|DÜRFEN)\b/g, target: /\b(?:DOIT|DOIVENT)\b/g },
  { level: 'SOLLTE', source: /\b(?:SOLLTE|SOLLTEN)\b/g, target: /\b(?:DEVRAIT|DEVRAIENT)\b/g },
  // `KANN`/`KÖNNEN` never appear capitalised in the 2023 corpus: German
  // Grundschutz has no capitalised MAY level, so the source side of this row
  // currently counts zero. It is kept because it is the row that reports a
  // French `PEUT` invented where the German granted no permission - the failure
  // mode the English pass's rule 2 was hardened against - and it costs one
  // regex. Lowercase `kann`/`können` are ordinary prose and stay lowercase.
  { level: 'KANN', source: /\b(?:KANN|KÖNNEN)\b/g, target: /\b(?:PEUT|PEUVENT)\b/g },
];
