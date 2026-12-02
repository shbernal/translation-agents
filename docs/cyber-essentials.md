---
doc-schema-version: 1
title: "Cyber Essentials: a nested corpus, decomposed"
summary: "Why this target translates atoms and composes the document, what the received workbook is checked against, and the order a pass has to run in."
read_when:
  - Working on the cyber-essentials target
  - Adding a target whose source repeats its own text across rows
  - Using the `promptContext` or `derived` hooks on `TargetConfig`
doc_type: "decision"
---

# Cyber Essentials: a nested corpus, decomposed

`cyber-essentials` translates the UK NCSC/IASME Cyber Essentials requirements
from English into French (79 rows, 2,735 translatable words). It was the first
target whose source workbook is not the file that was received but a
**decomposition** of it; [nis2-nl.md](nis2-nl.md) is the second.

## What is different about the source

The received workbook states the document twice. Column `Own text` holds each
requirement's own contribution; column `Text` holds the same thing with every
ancestor's lead-in quoted in front of it:

```
Own text  change default administrative passwords to a strong and unique password
Text      [1.1 - For all firewalls (...), your organisation must:]
          change default administrative passwords to a strong and unique password
```

So 79 rows spend 3,906 words saying 2,735. Translating `Text` would pay for
every lead-in once per descendant, and - the part that actually matters - would
let the same sentence come back worded differently in each of the rows that
quote it.

`Text` is therefore not translated at all. It is composed, in French, from the
same atoms, by the same function that reproduces it in English.

## The decomposition is checked, not inferred

Nothing here pattern-matches prose to find a split point. The children state
their parent's lead-in *verbatim*, so the data gives the boundary, and
`decompose` in `src/targets/cyber-essentials/corpus.ts` refuses to return unless
all of the following hold. They did, on the file as received:

| Property | Measured |
|---|---|
| Rows | 79 |
| `Own text` is the exact tail of `Text` | 79/79 |
| `Text` recomposes exactly from ancestor lead-ins + own text | 79/79 |
| Distinct lead-ins quoted by children | 15 |
| Siblings disagreeing on their parent's lead-in | 0 |
| Lead-ins that are the exact tail of their parent's own text | 15/15 |
| Rows separating preamble from lead-in by anything but a blank line | 0 |
| Nesting depth | at most 3 |

`test/cyber-essentials.test.ts` re-checks every one against the committed file,
and pins the word counts. **If the counts converge, the workbook has stopped
repeating itself and this target's shape has stopped earning anything.** If a
structural check fails, NCSC reshipped the workbook differently and the target
needs rereading, not patching.

## A row is two fields

`preamble` and `stem` partition a row's own text, and either may be null.

- `stem` is the lead-in a row states to introduce its own bullets. It nearly
  always ends in a colon. Null for the 64 rows with no children.
- `preamble` is everything before it. Null for the five mid-level rows whose
  entire text *is* the lead-in (`1.1.2`, `3.1.4`, `4.7.1`, `4.7.2`, `4.7.3`).

No row may be empty of both, which is checked.

## The dependency, and why it is visible to resume

57 of 79 rows are sentence fragments continuing a lead-in that lives on another
row. Translated in isolation a model writes a well-formed French sentence, which
is exactly wrong: the bullet has to continue its parent's verb form, number and
register.

The lead-in a row must continue therefore rides into its prompt as a
**passthrough column** (`Ancestor lead-ins (FR)`), filled from the committed
`stems.fr.json`, and `promptContext` renders it. Carrying it as data rather than
looking it up at prompt time is the whole trick:

> A passthrough field is inside `hashInput`. So correcting a lead-in resets
> exactly the rows that depend on it and leaves every other translation
> standing. The parent/child dependency becomes something `init` enforces
> instead of an ordering rule somebody has to remember.

Nothing is added to `promptSalt`, deliberately: a salt would move every row in
the corpus, which is the wrong blast radius for a per-row input.

## The order a pass runs in

Fifteen sentences govern the wording of fifty-seven rows, so they are the one
place in this target where human attention pays for itself.

```powershell
node scripts/build-cyber-essentials-workbook.ts     # decompose (checks as it goes)
node src/cli.ts --target cyber-essentials init

# 1. the 15 rows that carry a lead-in, so the lead-ins exist at all
node src/cli.ts --target cyber-essentials translate --profile sonnet-5 `
  --id 1.1 --id 1.1.2 --id 2.1 --id 2.2 --id 3.1 --id 3.1.4 --id 4.1 --id 4.2 `
  --id 4.4 --id 4.7 --id 4.7.1 --id 4.7.2 --id 4.7.3 --id 5.2 --id 5.3

# 2. lift them out and READ THEM
node scripts/extract-cyber-essentials-stems.ts
node scripts/build-cyber-essentials-workbook.ts
node src/cli.ts --target cyber-essentials init      # reset=57, the rows with an ancestor

# 3. the remaining 64 rows, now with French lead-ins in context
#    (69 pending: 5 of them settle as `precomputed`, 64 reach the model)
node src/cli.ts --target cyber-essentials translate --profile sonnet-5
```

Step 2 is not ceremony. `stems.fr.json` is committed and hand-checked for the
same reason `vocabularies/<field>.json` is: a value that repeats is translated
once, read once, and then always renders identically. The extractor keeps a
committed wording over a newer pass's, so a resample cannot silently overwrite a
human's reading.

## Why the five mid-level lead-ins are precomputed

Two phases have one failure mode, and it is not obvious. Five lead-ins
(`1.1.2`, `3.1.4`, `4.7.1`, `4.7.2`, `4.7.3`) are themselves continuations, so
the rebuild in step 2 gives them an ancestor lead-in of their own, which changes
their `input_hash`, which resets them, which means **step 3 would retranslate
the very rows a human just read in step 2**. The new wording may differ from the one their descendants were
translated against, and the corpus then publishes a lead-in its own bullets do
not continue. Nothing reports that: both rows are individually well-formed.

The fix is to make it impossible rather than detectable. Those five have a null
`preamble`, so their `stem` is the whole of what they translate, and once it is
in `stems.fr.json` the row has nothing left for a model to decide. The build
script writes it into a `Lead-in (FR)` column and `precomputed` in `config.ts`
returns it, so the five settle at zero cost with the model label `precomputed`
and the human's reading is the one that ships.

It is a *column* rather than a lookup at translate time for the same reason the
ancestor lead-ins are: it has to be inside `input_hash` for `init` to notice
that a lead-in arrived and act on it.

In step 1 the file is empty, `precomputed` declines every row, and all fifteen
lead-ins reach the model with English context. That is the state the hook is
written for, not an edge case.

## Why the column stops at those five

The ten remaining lead-in rows also carry a preamble, so `precomputed` - which
is all-or-nothing per row - declines them, and they have real text only a model
can settle. `buildSourceWorkbook` therefore writes `Lead-in (FR)` **only onto
the five rows that read it**.

That restriction is load-bearing, and the reason is `hashInput`: it covers every
mapped column, not just the translatable ones. A lead-in written onto the other
ten would be a value nothing reads that resets the row anyway, the moment
`stems.fr.json` is filled in - so step 3 would retranslate a stem a human had
just validated in step 2, `derived` would compose the published text from the
new one, and the 52 descendants would go on continuing the committed one. The
same divergence the five are precomputed to prevent, on the ten rows that govern
the most. Measured before it could happen: writing the column to all fifteen
resets 67 rows instead of 57. `test/cyber-essentials.test.ts` builds the
workbook both ways and diffs the hashes, so the property is checked rather than
asserted.

What is left over is one asymmetry worth knowing while reading step 2: an edit
to one of the five *is* that row's translation, while an edit to one of the ten
reaches every descendant through `Ancestor lead-ins (FR)` but not the publishing
row, which keeps its phase-1 stem.
`node scripts/extract-cyber-essentials-stems.ts --check` reports it under
"Kept the committed wording over a newer pass", and the review workbook's
`Phrase d’introduction - FR` cell is where the correction lands - not a hand
edit to the registry, and not `--redo`.

## Guardrails

The library's `missingReferences` is **not usable here**, and this is a property
of the corpus rather than a defect: it collects over `ctx.source`, documented as
*all* source fields, and four of this target's columns exist precisely to carry
references and ancestor text the prose is instructed not to repeat. Pointed at
this target it reports every ancestor's reference as dropped from every
descendant - 79 rows to review, all spurious. The three validators in
`config.ts` are scoped to `preamble` and `stem` instead, and check what actually
matters in a certification scheme: figures preserved (14 days, CVSS 7, lengths 8
and 12), `•` markers preserved, and a bullet still opening lower-case when its
source does.

## What no check here looks at

Two of the corpus's real risks have no validator. Both are recorded rather than
fixed, because both fixes are decisions rather than code.

**Normative force is unchecked, and it failed once.** `modalForceShiftsFor` is
in `translation-harness` and opt-in per target ([guardrails.md](guardrails.md)); this target's
validators are the three above and none of them reads a modal. The convention
the corpus follows is `must` -> `devoir` and `should` -> `il est recommandé de`,
settled by hand across the fifteen lead-ins and carried by the prompt alone. It
slipped on `4.5`: `Additional factors should be chosen` came back
`doivent être choisis`, promoting a recommendation to an obligation in a
certification scheme. Every guardrail passed the row, the first pass's own
warning on it was about something cosmetic, and the reviewer caught the shift
underneath at `major`. Opting in is the obvious next step; the reason to think
first is that 57 of 79 rows are fragments, so a bullet's modal frequently sits
on the lead-in row rather than on the row that carries the obligation, and a
per-row count would read the two apart.

**A preamble gets no human read, by design.** Phase 1's human attention is spent
on lead-ins because they are what other rows quote, so a preamble ships with
whatever the pass gave it. `3.1` is the worked example: its requirement text
opened `Applies to :`, an English heading with a French spaced colon, where its
four siblings say `S’applique à :`. The convention was never in doubt and the
row is one of the fifteen a human read - the human read its *lead-in*. The
sharper half is that the full-corpus review pass read that preamble and returned
`pass`, so a reviewer whose whole job is fidelity read a French sentence opening
on an English word and did not flag it. The tempting wrong diagnosis is the
vocabulary pack: `appliesTo` is a separate `translate: false` passthrough with
its own pack, and this `Applies to` is plain text inside the *translatable*
preamble, which no pack governs. The U+00A0 before the colon proves the string
went through the orthotypography normalizer, so only the word itself was missed.
Corrected as a custom decision in the review workbook; see
[review.md](review.md) for why a custom cell is derived and never retyped.

## Two rows decided by hand, and why they are not termbase entries

Both are single occurrences in single rows, so neither is a term, and the
registry is never hand-edited. Both landed as review decisions.

- **`4.1`, gender agreement.** The source's worked example uses `Jody`, a name
  chosen so that English needs no gender; French forces agreement and the pass
  wrote `Jody est connecté`. Decided: **restructure to drop the participle**,
  `Jody se connecte avec un compte d’administration`, rather than reach for an
  inclusive form the rest of the corpus does not use. The present tense carries
  no agreement, so the source's neutrality survives. Nothing else in the
  paragraph agrees with `Jody`.
- **`3.1`, person.** The pass wrote `Votre organisation doit s’assurer que...`
  against an English that says `You must make sure that...`. `1.1` and `4.1` say
  `votre organisation` because their English does; `3.1`'s does not, so the pass
  had flattened a distinction the source draws. Now `Vous devez vous assurer
  que...`. This is the asymmetry above in practice: the edit reached the four
  descendants through `Ancestor lead-ins (FR)` the moment `stems.fr.json`
  changed, and reached the publishing row only through the review workbook.

## Terminology, and one finding worth keeping

The target opts into the shared pack. Ten entries were authored from this corpus
(`origin: [cyber-essentials]`), of which two are scoped to it because they name a
device class the scheme itself defines (`boundary firewall`, `software
firewall`).

**`coupe-feu` must not be an `avoid` form for `firewall`.** It was, briefly, and
`check-terminology` reported 17 rows per Grundschutz corpus where the French was
correct: `coupe-feu` is the right French for physical fire protection (`porte`,
`mur`, `clapet coupe-feu`), and the `INF.*` modules are physical-security
chapters. Only the calque `mur de feu` actually targets the network sense. This
is the documented delta-reading rule earning its keep on the first try.

Two of the ten carry `except: [grundschutz-2023, grundschutz-2023-de]`. `allow
list` and `deny list` raised nine genuine findings against those corpora -
`liste blanche`/`liste noire` where ANSSI wants `liste d'autorisation`/`liste de
blocage` - and both are translated and closed, so the entry would only have
generated findings nobody was going to act on. `except` rather than an `only`
listing the other targets, because the canon *is* right in general and the next
target added should inherit it without anyone remembering to extend a list. See
[terminology.md](terminology.md).

With that, the ten entries raised **zero** findings across the four French
corpora that existed when they were authored, which is the measurement to repeat
after any future edit.

## Handing it to an external reviewer

The decomposition is invisible in the deliverable, which is the point: what a
reader gets is `Texte complet - FR`, one requirement's text with its ancestors'
lead-ins in front of it. A reviewer from outside the project usually wants both -
the document, and, on the rows they stop at, the atoms it was composed from.

```powershell
node src/cli.ts --target cyber-essentials export-external
```

That is the publication layout with a `Commentaires` column in front and the four
atom columns - `Requirement text`, `Texte de l’exigence - FR`, `Lead-in`,
`Phrase d’introduction - FR` - collapsed into an outline group whose toggle sits
on `Text (nested)`. They are the columns marked `intermediate` in the layout;
[workbooks.md](workbooks.md) has the mechanics and the rule that they must be
adjacent. The composed pair needs no intermediates of its own, being a function
of exactly those four.

It publishes the validated translations whenever
`data/reviewed/cyber-essentials/cyber-essentials-review.xlsx` is there to read
them from - the same input `review-finalize` takes, resolved by the same
function - and prints which corpus it used. Every cell is identical to the final
workbook's; the difference is entirely layout.

## Two hooks this target added

Both are generic and both are on `TargetConfig`; see
[architecture.md](architecture.md).

- **`promptContext(source)`** - a per-row block appended after the glossary and
  before the output contract, reading the row's *whole* source record. It exists
  because `buildPrompt` puts only translatable fields in the payload, so a
  passthrough column cannot otherwise reach the model.
- **`derived(rows)`** - a whole-corpus derivation feeding `derived` export
  columns. Composition is not a per-row operation: nothing visible from one row
  can build text that quotes rows the engine answered separately.
