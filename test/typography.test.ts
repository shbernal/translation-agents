import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatWidthReport,
  scanReviewTypography,
  scanTypography,
  surveyTypographyWidth,
  typographyFor,
  typographyStyleFor,
} from '../src/core/typography.ts';

// The rules live in `@shbernal/typography` now. These stay because they are this
// project's contract with the style rather than the package's own unit tests:
// every case below was written against the implementation that was extracted
// into it, and a package update that moved any of them would be a change to what
// this pipeline writes into a deliverable.
const normalize = typographyFor('French');

const NBSP = ' ';
const NNBSP = ' ';

test('a straight apostrophe between two letters becomes a curly one', () => {
  assert.equal(normalize("l'acces d'un systeme"), 'l’acces d’un systeme');
});

test('consecutive apostrophes are all converted', () => {
  // A rule that consumed the letter after the apostrophe would start its next
  // scan past the following one and leave it straight.
  assert.equal(normalize("d'l'a"), 'd’l’a');
});

test('a quote character used as a quote is left alone', () => {
  assert.equal(normalize("'cite' et 'autre'"), "'cite' et 'autre'");
});

test('an apostrophe adjacent to a digit or a bracket is left alone', () => {
  assert.equal(normalize("[Assignment]'x"), "[Assignment]'x");
  assert.equal(normalize("O'2 et 3'a"), "O'2 et 3'a");
});

test('a plain space before : ; ! ? becomes a no-break space', () => {
  assert.equal(normalize('Note : ceci'), `Note${NBSP}: ceci`);
  assert.equal(normalize('a ; b ! c ?'), `a${NNBSP}; b${NNBSP}! c${NNBSP}?`);
});

test('the punctuation rule converts and never inserts', () => {
  // Inserting before a colon would fire on every URL, and inserting before ! or ?
  // cannot tell a French sentence from a code literal.
  assert.equal(normalize('https://exemple.fr'), 'https://exemple.fr');
  assert.equal(normalize('Attention! a!=b'), 'Attention! a!=b');
});

test('guillemets always carry a no-break space, inserted if absent', () => {
  assert.equal(normalize('« texte »'), `«${NNBSP}texte${NNBSP}»`);
  assert.equal(normalize('«texte»'), `«${NNBSP}texte${NNBSP}»`);
});

test('a value already set in the full no-break space keeps it', () => {
  // The one behaviour that changed when the rules moved into the package, and the
  // reason it is worth a test rather than a note. The implementation this project
  // used to hold rewrote the inside of every guillemet to U+202F; run past 2.4M
  // characters of professionally typeset French it retyped 6,462 guillemets out
  // of 6,466, because publishers use U+00A0. The pack now repairs only spacing
  // that is wrong under either reading of the Lexique, in whichever of the two
  // widths the value already uses.
  //
  // Nothing in this project's corpora exercised it: the package's reproduction
  // gate reports zero differences against the old implementation over all 11,058
  // fields it ever touched. It bites on new output, not on what is stored.
  //
  // Two correctly set guillemets carrying U+00A0, and a third with no space at
  // all. The defect is repaired in the width the value already votes for.
  const houseFull = `«${NBSP}un${NBSP}» et «defaut»`;
  assert.equal(normalize(houseFull), `«${NBSP}un${NBSP}» et «${NBSP}defaut${NBSP}»`);
});

test('a tie, and text with no evidence either way, goes to the narrow space', () => {
  // Which is what keeps the corpora already normalized under the old rules stable,
  // and what makes the fix idempotent: every repair moves the count further toward
  // the side already chosen.
  assert.equal(normalize('«texte» et a ;'), `«${NNBSP}texte${NNBSP}» et a${NNBSP};`);
});

test('the style is stamped with an era, not just a package version', () => {
  // A corpus normalized under the first French era had the inside of every
  // quotation retyped and one under the current era did not, so a count with no
  // stamp beside it is not comparable to the next one. Since 0.3.0 the stamp is
  // derived from the rule list rather than written by hand, so the shape to
  // assert is the derivation and not a semver.
  assert.match(typographyStyleFor('French')?.id ?? '', /^fr@[0-9a-f]{12}$/);
  assert.equal(typographyStyleFor('Spanish'), null);
});

test('normalization is idempotent', () => {
  const input = "« l'acces »  : voir ; puis ?";
  const once = normalize(input);
  assert.equal(normalize(once), once);
});

test('an already-normalized string is returned unchanged', () => {
  const clean = `«${NNBSP}l’acces${NNBSP}»${NBSP}: voir`;
  assert.equal(normalize(clean), clean);
});

test('typographyFor dispatches on the target language and is identity otherwise', () => {
  assert.equal(typographyFor('French')("l'acces"), 'l’acces');
  assert.equal(typographyFor('Spanish')("l'acces"), "l'acces");
});

// The corpus-wide width ballot. The per-field rule cannot see this: each value
// below is individually correct, and the corpus they make is not.
const corpusRow = (rowNumber: number, target: Record<string, string | null>) => ({
  rowNumber,
  identifier: `A.${rowNumber}`,
  target,
});

test('a corpus set in one width reports no minority', () => {
  const report = surveyTypographyWidth('French', [
    corpusRow(1, { name: `«${NNBSP}un${NNBSP}»` }),
    corpusRow(2, { name: `«${NNBSP}deux${NNBSP}»` }),
  ]);
  assert.equal(report?.stored.minority, null);
  assert.equal(report?.stored.minorityCount, 0);
  assert.match(formatWidthReport(report), /all "<NNBSP>"/);
});

test('two rows each correct alone are reported as a split', () => {
  // The defect this survey exists for. Row 1 and row 2 both pass `normalize`
  // unchanged - the pack keeps whichever width a value already uses - so no
  // per-row guardrail and no backfill scan will ever mention them.
  const rows = [
    corpusRow(1, { name: `«${NNBSP}un${NNBSP}»` }),
    corpusRow(2, { name: `«${NBSP}deux${NBSP}»` }),
    corpusRow(3, { name: `«${NBSP}trois${NBSP}»` }),
  ];
  assert.deepEqual(scanTypography('French', rows), []);
  const report = surveyTypographyWidth('French', rows);
  assert.equal(report?.stored.minority, NNBSP);
  assert.equal(report?.stored.minorityCount, 2);
  const text = formatWidthReport(report);
  assert.match(text, /6 no-break space positions, 4 "<NBSP>" and 2 "<NNBSP>"/);
  assert.match(text, /decision rather than a backfill/);
});

test('inserted positions are reported apart from the ones already stored', () => {
  // `normalize` inserts inside a bare guillemet, and an inserted space has no
  // evidence to follow so it takes the tiebreak. Counting those into the
  // measurement would manufacture a split out of positions we created.
  const report = surveyTypographyWidth('French', [
    corpusRow(1, { name: `«${NBSP}un${NBSP}»` }),
    corpusRow(2, { name: '«deux»' }),
  ]);
  assert.equal(report?.stored.minorityCount, 0);
  assert.equal(report?.normalized.minorityCount, 2);
  const text = formatWidthReport(report);
  assert.match(text, /width: 2 no-break space positions, all "<NBSP>"/);
  // A 2/2 tie takes the pack's own tiebreak, so the narrow space is the verdict
  // and the stored full-width pair is what reads as the minority.
  assert.match(text, /after normalization: 4 no-break space positions, 2 "<NNBSP>" and 2 "<NBSP>"/);
});

test('a corpus with nothing to ballot on names no verdict', () => {
  // `surveyWidth` returns the tiebreak for an empty ballot; repeating it would
  // assert a house width on a corpus that gave no evidence for one.
  const report = surveyTypographyWidth('French', [corpusRow(1, { name: 'sans guillemets' })]);
  assert.equal(formatWidthReport(report), 'width: no no-break space positions');
});

test('a language with no width question surveys to null, not to an empty ballot', () => {
  // Absent from WIDTH_SURVEYS is not the same as absent from PACKS: the two
  // no-break spaces are a French problem, so another language may have a pack
  // and no ballot. An empty report would read as "checked, clean".
  const rows = [corpusRow(1, { name: `«${NBSP}uno${NBSP}»` })];
  assert.equal(surveyTypographyWidth('Spanish', rows), null);
  assert.equal(formatWidthReport(null), '');
});

const reviewRow = (
  rowNumber: number,
  identifier: string,
  target: Record<string, string | null>,
  proposals: Record<string, string | null> | null,
) => ({ rowNumber, identifier, target, proposals });

test('the review scan reports the snapshot and the proposal as separate columns', () => {
  // They are separate records: the snapshot is the corpus the reviewer read, the
  // proposal is what it wrote. A caller writing one must not be told it wrote both.
  const [change] = scanReviewTypography('French', [
    reviewRow(1, 'A.1', { name: "l'acces" }, { name: "d'un systeme" }),
  ]);
  assert.deepEqual(
    change?.changes.map((c) => `${c.column}.${c.field}`),
    ['corpus.name', 'proposal.name'],
  );
  assert.equal(change?.target.name, 'l’acces');
  assert.equal(change?.proposals?.name, 'd’un systeme');
});

test('a passed row carries no proposal and keeps a null proposals column', () => {
  // `outcome = pass` stores no proposal at all; normalizing must not invent an
  // empty object where the column was null.
  const [change] = scanReviewTypography('French', [reviewRow(1, 'A.1', { name: "l'acces" }, null)]);
  assert.equal(change?.proposals, null);
  assert.equal(change?.target.name, 'l’acces');
});

test('a review row whose proposal alone is unclean is still reported', () => {
  // The case the corpus backfill cannot see: a clean snapshot reviewed by a model
  // that wrote a straight apostrophe back.
  const [change] = scanReviewTypography('French', [
    reviewRow(1, 'A.1', { name: 'l’acces' }, { name: "d'un systeme" }),
  ]);
  assert.deepEqual(
    change?.changes.map((c) => `${c.column}.${c.field}`),
    ['proposal.name'],
  );
});

test('review rows already canonical are absent from the scan', () => {
  assert.deepEqual(
    scanReviewTypography('French', [reviewRow(1, 'A.1', { name: 'l’acces' }, { name: 'clair' })]),
    [],
  );
});

test('a null field survives the review round trip', () => {
  const [change] = scanReviewTypography('French', [
    reviewRow(1, 'A.1', { name: "l'acces", description: null }, null),
  ]);
  assert.equal(change?.target.description, null);
});
