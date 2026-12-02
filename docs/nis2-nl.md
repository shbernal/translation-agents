---
doc-schema-version: 1
title: "NIS2 NL: one Dutch source, two destinations"
summary: "Why the Cyberbeveiligingswet is two targets, what the received workbook is checked against, why article 1 is split into its definitions, and the order a pass has to run in."
read_when:
  - Working on either nis2-nl target
  - Adding a target that publishes something other than French
  - Adding a second destination language for an existing source
  - Publishing a source and more than one destination as one workbook
doc_type: "decision"
---

# NIS2 NL: one Dutch source, two destinations

`nis2-nl-en` and `nis2-nl-fr` translate the Dutch **Cyberbeveiligingswet** - the
Act by which the Netherlands implements Directive (EU) 2022/2555 (NIS2) - into
English and into French. It is the largest corpus here after Grundschutz (584
translation units, 17,325 translatable words), the first with a Dutch source,
and the first where a target publishes something other than French.

The received workbook carries its own provenance on a second sheet, `Bron`:
BWB-id `BWBR0052872`, citeertitel `Cyberbeveiligingswet`, in force 2026-08-15,
16 chapters, 26 sections, 111 articles, and a typography stamp
`nl@54bd114c5488` (Nederlandse Taalunie) - so the Dutch reached us already
normalized, and nothing in this project renormalizes the source.

## The separation rule, run the other way round

[multilingual-sources.md](multilingual-sources.md) answers the question *one
destination, two source languages*: share the French canon, duplicate every
judgement about the source. This corpus asks the mirror question - *one source,
two destinations* - and the axis flips with it:

> **Share the reading of the Dutch. Duplicate every judgement about a
> destination.**

Shared, in `src/targets/nis2-nl/`, because it is a fact about the source
workbook or about structure: the decomposition (`corpus.ts`), the stems file
format (`stems.ts`), the field mapping, `precomputed`, `derived`, and the four
validators. Duplicated in each target directory, because it is prose a model
reads or a header a reader reads: both prompts, `promptContext`, the export
layout, the terminology pack.

`src/targets/nis2-nl/` is deliberately **not** a registered target id.
`getTarget('nis2-nl')` throws, and correctly. Putting the shared reading inside
one of the two target directories and importing it from the other would create
exactly the cross-target dependency the separation rule exists to prevent, with
the arbitrary part being which of the two got to own it.

The validators are the interesting case for that split. They read the
destination text, so they look like a judgement about it, but what they check is
structure that holds in any language: a figure the source states must still be
there, a definition must still be `term: definition`, a table must still have
its rows and columns, and a fragment must not open as a new sentence. None of
them encodes what good English or good French looks like, which is why one copy
serves both.

## The decomposition is checked, not inferred

The received workbook states the document twice, exactly as the Cyber Essentials
one does: `Eigen tekst` holds a provision's own contribution, `Tekst` holds the
same thing with every ancestor's lead-in quoted in front of it. `Tekst` is
therefore not translated at all. It is composed, in the destination language,
from the same atoms, by the same function that reproduces it in Dutch.

`decompose` in `src/targets/nis2-nl/corpus.ts` refuses to return unless all of
the following hold. They did, on the file as received:

| Property | Measured |
|---|---|
| Received rows | 497 |
| `Eigen tekst` is the exact tail of `Tekst` | 497/497 |
| `Tekst` recomposes exactly from ancestor lead-ins + own text | 497/497 |
| Distinct lead-ins quoted by children | 51 |
| Siblings disagreeing on their parent's lead-in | 0 |
| Lead-ins that are the exact tail of their row's own text | 51/51 |
| Rows quoting a non-prefix ancestor | 0 |
| Quoted ancestor chain disagreeing with the reference | 0 |
| Nesting depth | at most 3 |
| Translatable words / nested words | 17,325 / 26,525 |

`test/nis2-nl.test.ts` re-checks every one against the committed files and pins
the counts. **If the word counts converge, the workbook has stopped repeating
itself and this shape has stopped earning anything.**

## Two things that are not like Cyber Essentials

Both are load-bearing, and getting either wrong fails quietly rather than loudly.

### The reference is not a dotted path

`4.1` is article 4, lid 1, and **there is no row `4`**. Deriving a parent by
dropping the last dotted segment - which is what `cyber-essentials/corpus.ts`
does, its references being a true tree - orphans 217 of the 497 received rows.

The hierarchy is what the nested text quotes, and on this file the quoted chain
is always a chain of *existing prefixes*. So `parentReference` takes the set of
known references and returns the **longest existing prefix**, and `decompose`
checks that the result agrees with the quoting on every row. That check is the
one that would have caught the naive reading: it disagrees on 217 rows.

### No row has both a preamble and a lead-in

All 52 lead-in rows have an empty preamble, so a row's own text is *entirely* a
lead-in or *entirely* a preamble. `decompose` refuses to return if that ever
stops being true.

This removes the asymmetry [cyber-essentials.md](cyber-essentials.md) has to
document at length. There, ten of the fifteen lead-in rows also carry a preamble
only a model can settle, `precomputed` is all-or-nothing per row, and the
`Lead-in (FR)` column therefore has to be restricted to the five rows that can
read it - otherwise filling in the stems file resets rows a human had just
validated. Here `precomputed` accepts all 52, the column is written to every one
of them, and the hazard does not arise.

## Article 1 is split into its definitions

The received article 1 is **19,703 characters, 2,749 words, 87
`- term: definition;` lines**: 16% of the entire translatable corpus in a single
row. One row is one subprocess, so left whole it is a single call carrying a
sixth of the document, a review cell no human can read, and a failure mode where
one truncation costs the article that defines the terms every other article
uses.

`corpus.ts` splits it into one row per definition, `1` keeping the lead-in
`In deze wet en de daarop berustende bepalingen wordt verstaan onder:`. The
synthetic references are `1.d01` .. `1.d87`: the `d` prefix keeps them disjoint
from anything the statute can state (`1.1` would mean article 1 lid 1, which a
future edition could introduce) and the zero padding keeps them sorting in
document order as plain strings.

**This is decomposition, not a patch.** The received workbook is untouched, the
list is machine-readable, and `decompose` refuses to return unless the pieces
rejoin to the received cell byte for byte. The largest translation unit drops
from 19,703 characters to 2,782.

The marker itself is **stripped, not carried**. `splitDefinitions` drops the
leading `- ` and `joinDefinitions` restores it. The marker is U+2013 EN DASH,
one character away from the U+2014 EM DASH that `charcheck` fails the build on,
and "normalize the dash" is exactly the sort of tidying a model does unasked.
Stripping it means the corpus cannot acquire the banned character by that route
at all, and 87 markers stop being 87 things a model has to reproduce.

## Two canons, because a pack has one target side

`src/targets/terminology.yaml` is the French canon and gains a `source_nl:`
field, mirroring `source_de:`. `nis2-nl-fr` joins it.

`nis2-nl-en` could not. A pack's `target:` side is written in one language -
`filterForTarget` and `sourceTermsFor` vary the *source* side and nothing varies
the target side - so an English target could not have joined the French pack
without redefining what `target:` means for every existing entry.
`src/targets/terminology.en.yaml` is therefore the English canon, and
`loadTermbaseFor(targetLang)` in `src/targets/index.ts` picks between them. One
canon per destination language, not one per target: a concept has one rendering
however it is reached, so every target publishing French shares one file.

Two consequences worth knowing.

**`source:` is no longer required.** The rule is now *at least one of `source`,
`source_de`, `source_nl`*. The English canon's entries are anchored in Dutch
alone, and an English `source` beside an English `target` would have been the
same word written twice to satisfy a check.

**`renderMarkdown` is localized.** Its `eviter:` / `aussi:` / `origine:` labels
and its `Canon français` heading go *into the reviewer prompt*. An English canon
rendered with them would put a third language inside `nis2-nl-en`'s prompt -
which `assertPromptLanguage` cannot catch, because it reads `prompts/*.md` and
this text arrives from the termbase instead. Labels are keyed on the destination
language, falling back to French.

**The authority is the Directive, not the Dutch.** The Act transposes Directive
(EU) 2022/2555, which has official Dutch, English and French texts on EUR-Lex.
Wherever the Dutch renders a defined concept, the destination term already
exists and is what a practitioner reading the two side by side expects. That is
why `bijna-incident` is `near miss` and not `near-incident`, and why
`significant incident` is `incident important` in French and not the calque
`incident significatif`. The two canons were reached separately and disagree
where the Directive does: `meldplicht` is a *reporting* obligation in English
and an obligation de *notification* in French.

## The rule the whole thing turns on

**Dutch legislative drafting states duties in the plain present indicative.**
`De essentiële entiteit neemt passende maatregelen` is not a description of what
entities happen to do; it is a duty to do it. Across the corpus `moet` occurs 9
times and `mag` never, so the present tense is carrying essentially all of the
normative force.

Both prompts lead on this, and the two destinations answer it differently:

- **English** has no such convention, so the duty has to be made explicit:
  `shall`. A literal present tense demotes the obligation to a description, and
  the result is fluent English that says something the law does not.
- **French** has the same convention as Dutch, so the present indicative is kept
  and a `doit` is *not* introduced. Adding the modal is an alourdissement, and
  the French review prompt flags it as `minor`.

This is the failure mode both review prompts put first, because both readings
are fluent and no guardrail can see the difference.

## Prompts are written in the destination language

`nis2-nl-en` prompts in English, `nis2-nl-fr` prompts in French. Both are legal
under the origin-or-destination rule (Dutch would have been the other legal
choice for each). The destination was chosen so that the model stays in the
register it is writing, so each prompt can cite the Directive in its own
language, and so that wording ported between the two targets is structurally
visible rather than silent.

## The order a pass runs in

Fifty-two sentences govern the wording of 231 rows, so they are the one place in
this corpus where human attention pays for itself. Run the whole thing once per
target; the two are independent and share nothing but the Dutch.

```powershell
node scripts/build-nis2-nl-workbook.ts          # decompose (checks as it goes)
node src/cli.ts --target nis2-nl-fr init

# 1. the 52 rows that carry a lead-in, so the lead-ins exist at all.
#    `translate` has no predicate for "rows some other row quotes", so the
#    build script emits the list it already knows.
$ids = (node scripts/build-nis2-nl-workbook.ts --print-lead-ins) -split ' '
node src/cli.ts --target nis2-nl-fr translate --profile sonnet-5 @ids

# 2. lift them out and READ THEM
node scripts/extract-nis2-nl-stems.ts --target nis2-nl-fr
node scripts/build-nis2-nl-workbook.ts --target nis2-nl-fr
node src/cli.ts --target nis2-nl-fr init        # resets the rows that depend on one

# 3. the rest, in bounded foreground chunks (see operations.md)
node src/cli.ts --target nis2-nl-fr translate --profile sonnet-5 --concurrency 8 --limit 250
```

Once both targets have settled, the deliverable is one sheet rather than two:

```powershell
node src/cli.ts --target nis2-nl-en export-combined --with-target nis2-nl-fr
```

Step 2 is not ceremony. The stems file is committed and hand-checked for the
same reason `vocabularies/<field>.json` is: a value that repeats is translated
once, read by a human once, and then always renders identically. The extractor
keeps a committed wording over a newer pass's, so a resample cannot silently
overwrite a human's reading.

In step 3 the 52 lead-in rows settle as `precomputed` at zero cost, because
their translation is the file a human just read.

The dependency is visible to resume rather than being an ordering rule somebody
has to remember: the lead-in a row must continue rides into its prompt as a
**passthrough column** (`Ancestor lead-ins (T)`), and a passthrough field is
inside `hashInput`. Correcting a lead-in resets exactly the rows that depend on
it and leaves every other translation standing. Measured on a mock pass: two
lead-ins arriving reset 93 rows (87 definitions, 4 items, and the 2 lead-in rows
themselves, which now carry their own answer) and left every unrelated row
succeeded.

## Guardrails

Four, all in `src/targets/nis2-nl/shared.ts`, all scoped to `preamble` and
`stem`. The library's `missingReferences` is not usable here for the reason
[cyber-essentials.md](cyber-essentials.md) gives: it collects over *all* source
fields, and six of this target's columns exist precisely to carry references and
ancestor text the prose is told not to repeat.

- **`figuresPreserved`** - a statute's figures are the law. 170 received rows
  carry a digit and 143 cite an `artikel`.
- **`definitionKeepsItsTerm`** - the 87 definitions must keep the defined term
  and its colon. Scoped by the source having that shape, not by the reference
  looking synthetic, so a future edition that adds a definitions article
  elsewhere stays covered.
- **`continuesItsLeadIn`** - 231 rows are fragments, 223 of which open lower
  case. A fragment made into a free-standing sentence no longer continues its
  lead-in.
- **`tableShapePreserved`** - line and `|` counts. Exactly one row uses it, and
  it is the row that decides who regulates whom: `15.1` states which minister is
  the competent authority for which sector as a 40-line pipe-delimited table
  inside a single cell, with no markup at all. A model that reflows it into
  prose destroys the mapping and returns a well-formed paragraph no other
  guardrail would question.

## What no check here looks at

**Normative force is unchecked.** `modalForceShiftsFor` is opt-in per target
([guardrails.md](guardrails.md)) and reads modals; this corpus carries its
obligations in the *tense*, which no modal table can see. Both review prompts
put it first instead. This is the one to revisit after the first review pass,
with its findings as the evidence.

**`Onze Minister` is a canon entry rather than a validator.** It occurs in 48
rows and always with the ministry's name after it, so consistency matters more
than presence; the termbase and the review pass carry it.

## Both destinations on one sheet

The separation rule keeps the two passes apart, and it is right to: nothing about
the English may be decided by the French. It says nothing about the deliverable,
and the deliverable a reader wants is one file - the Dutch of article 21, its
English and its French on one row - not two files and a promise that row 342 is
the same provision in both.

`export-combined` is that render, and [workbooks.md](workbooks.md) documents what
it checks. What matters here is that it changes nothing about how the corpus is
produced: it joins two finished corpora on the identifier, refuses if they
disagree about a single source cell, and translates nothing. The two registries,
the two prompts, the two termbases and the two review lifecycles stay exactly as
separate as they were.

The interleaving is what makes it worth having. Each Dutch column is followed by
the English and then the French reading of it, `Hoofdstuk` / `Chapter - EN` /
`Chapitre - FR` all the way across to `Tekst (nested)` / `Full text - EN` /
`Texte complet - FR`, so the comparison the file exists for is a glance along a
row. The two canons disagree where the Directive does - `meldplicht` is a
*reporting* obligation in English and an obligation de *notification* in French -
and this sheet is where a reader sees that they do.

Three things make the comparison survive contact with a 20-column sheet, and
[workbooks.md](workbooks.md) states them in full. The English and the French each
carry a colour of their own, header and body, so which language a column holds is
legible where the eye lands and not only at the top of the sheet. The four atoms
and both renderings of each collapse into one outline group, so the file opens on
`Tekst (nested)` / `Full text - EN` / `Texte complet - FR` and expands to show how
they were composed. And a comments column sits at the very front, as on the
external-review render, because a reader comparing two destinations has something
to say about the comparison rather than about either one.

The target named first is the primary and decides the sheet's presentation, which
for this corpus is a real choice rather than a formality: `nis2-nl-en` first
gives Dutch headers stated in English and the sheet name `Requirements`,
`nis2-nl-fr` first gives them in French and `Exigences`. Name the language the
reader of the deliverable reads.

## The workbook says who wrote it

Both targets set `export.creator: 'nis2-nl'`, which `newWorkbook(creator)`
stamps onto every workbook they generate. The default names the pipeline, which
is right while the pipeline is also the thing being handed over and wrong once a
deliverable leaves for a client or a regulator.
