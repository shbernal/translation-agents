---
doc-schema-version: 1
title: "Terminology and controlled vocabularies"
summary: "The shared termbase, how one French canon is reached from several source languages, and the three commands that author, inject and check it."
read_when:
  - Editing src/targets/terminology.yaml or any generated terminology.md
  - Working on glossary.ts, terminology-check.ts, term-analysis.ts or vocabulary.ts
  - Deciding whether a term is worth pinning, or why a scan missed one
doc_type: "guide"
---

# Terminology and controlled vocabularies

A target's terminology pack is not decoration. The generated `terminology.md`
(wired via `review.terminologyPath`) is injected into the reviewer prompt and
hashed into the review run id, so it is the corpus-wide anchor that keeps one
concept from being rendered three different ways across hundreds of rows.
Skipping it does not surface as an error; it surfaces later as revision noise,
when the same term is re-litigated row by row.

Two case studies drive the practice:

- **`contingency plan` -> `plan de secours`.** Absent from the NIST termbase at
  first. Because it recurs across the whole Contingency Planning family,
  translations drifted: some used `plan de contingence` (an anglicism, and
  simply wrong) and others `plan de continuité` (defensible but narrower - it
  maps to *continuity*, not *contingency*). Each variant generated review churn
  until the canonical form was pinned. The fix is one termbase line; the cost of
  omitting it was paid many times over in revisions.
- **`personally identifiable information` -> `données à caractère personnel`.**
  The intuitive gloss (`informations permettant de les identifier
  personnellement`) is understandable but non-standard. The correct term is the
  official RGPD wording. The lesson generalizes: for any regulated or legal
  concept, the canonical French comes from the authoritative source (RGPD/GDPR,
  ANSSI, official public glossaries), not from translating the English
  literally.

## One shared source of truth

The termbase is one structured YAML per destination language:
`src/targets/terminology.yaml` is the French canon and
`src/targets/terminology.en.yaml` the English one, which only `nis2-nl-en`
reads (see [nis2-nl.md](nis2-nl.md) for why the split is forced). Tooling
reaches a pack through `loadTermbaseFor(targetLang)` in `src/targets/index.ts`,
which loads it with `loadTermbase` and checks its target ids; a language with
no pack of its own falls back to the French one. Every target writing a language
draws from that language's pack, so each translation's terms enrich the others.
`termbase.ts` validates a pack against a fixed shape (`source`/`target`
required; `source_de`, `source_nl`, `avoid`, `variants`, `sources`, `note`,
`domain`, `only`, `except`, `origin` optional; unknown fields rejected), so
tooling consumes real data instead of parsing prose.

Three scope and provenance fields keep a shared canon workable:

- **`only: [target-id, ...]`** - SCOPE. Absent (default) means the term is
  shared with every target. Present means it participates only in the listed
  targets, keeping a niche term (NIST's `[Assignment]`/`[Selection]` parameter
  syntax, `control enhancement`, `system`) out of the other corpora's noise.
  Validated against the real target-id registry by `assertKnownTargets`.
- **`except: [target-id, ...]`** - SCOPE, inverted. The term is withheld from
  the listed targets and shared with every other one, **including targets added
  later**. Mutually exclusive with `only`, which is checked: an entry that names
  both states its scope twice and the two can disagree.

  The distinction is not stylistic. `only` says *this term is niche*; `except`
  says *this term is general and one corpus is closed*. `allow list` and `deny
  list` are the case it was added for: ANSSI's `liste d'autorisation`/`liste de
  blocage` is right everywhere, and the two Grundschutz corpora are translated
  and closed on `liste blanche`/`liste noire`, so the entry would only have
  produced findings nobody was going to act on. Expressed as `only`, the list
  would have to be extended by hand every time a target is added, and whoever
  forgot would silently lose the canon rather than see an error.

  A typo is the asymmetric risk: a misspelled `only` id makes a term vanish and
  somebody notices, while a misspelled `except` id withholds nothing and the
  corpus it was meant to spare picks the term up anyway. `assertKnownTargets`
  covers `except` for exactly that reason, and a test pins it.
- **`origin: [target-id, ...]`** - PROVENANCE, informational only; never affects
  scanning. Surfaced as `(origine: ...)` in the rendered note and in
  `check-terminology` findings, so a reader of a Cyber Essentials finding
  sees a NIST-pinned term's origin. A scoped term with no explicit `origin`
  displays its `only` list, and a term is never annotated with its own reader's target.

Each target's `terminology.md` is a **generated artifact**: `termbase-render`
loads the shared source, filters it with `filterForTarget`, and renders per
target. It regenerates every target's `.md` in one run regardless of `--target`.
A drift-guard test (`test/termbase.test.ts`) fails if a committed `.md` does not
match what the shared source renders for its target, **so regenerate after every
YAML edit.**

The pack's `intro` is validated and kept on the parsed pack but deliberately
**not** rendered: it documents the YAML's own field syntax for whoever edits the
file, who is already reading the YAML, while a reviewer handed the Markdown can
act on none of it and pays for it in tokens on every prompt. Nothing parses the
Markdown.

A target opts into the termbase (both render and `check-terminology`) by
declaring a `terminologyPath`. On 2026-12-02 the French pack held **120
entries**, **54 with a German anchor** and **37 with a Dutch one**; after
scoping, `nis2-nl-fr` reads 99, NIST 77, the English Grundschutz target 72, the
German one 71 and Cyber Essentials 69. The English pack's 37 are all
`nis2-nl-en`'s. Shared entries a corpus never uses cost nothing, because both
scan rules fire only on what the source says.

## One French canon, reached from more than one source language (`source_de`)

A pack entry is one *concept*, not one language pair: a French canon plus the
source forms that reach it. `source` holds the English form(s) and is required;
`source_de` holds the German form(s) for the same concept, taken from the corpus
rather than from a dictionary. So `grundschutz-2023` and `grundschutz-2023-de`
share one entry and one French decision instead of two entries free to drift
apart. `sourceTermsFor(entry, sourceLang)` is the only place that chooses
between the lists, and `TargetConfig.sourceLang` (`'English' | 'German' |
'Dutch'`, a closed union) is what it reads. `source_nl` is the Dutch anchor and
works exactly like `source_de`.

- **Absence of `source_de` is non-participation, never fallback.** An entry with
  no German form is skipped by the German `missing-canonical` scan rather than
  scanned through its English forms. A fallback would be two characters to write
  (`?? entry.source`) and would put every English source form the pack holds
  into a reviewer prompt meant to hold none, silently and all at once. That is
  why `test/termbase.test.ts` asserts it structurally - every left-hand side of
  a German render must be a `source_de` list - instead of grepping the output
  for the word "English", which would only ever catch prose.
- **`avoid` fires either way**, because it scans the French and knows nothing
  about the source language.
- **The render has two sections.** Entries with a form in the reading target's
  source language render as `source -> canon` under their domain; entries with
  none fall to a trailing `## Canon français` section carrying the French, its
  `avoid` list and its provenance with no left-hand side at all. Dropping them
  instead would throw away consistency the pack has already paid for: the
  reviewer still needs to know that `plan de secours` is canonical and `plan de
  contingence` banned, whatever language the row was translated from. The
  section split is deterministic and ordering-stable, so the pack still yields a
  stable review-run hash.

## The pack reaches the translator too (`src/core/glossary.ts`)

`check-terminology` and the reviewer both read the pack *after* a term has
already been rendered wrongly. The glossary puts it in front of the first pass
instead: each row's prompt carries the entries whose source term occurs in that
row, matched with `text-match.ts` - the same rule the later scan uses, so the
translator is shown the standard it will be held to rather than a paraphrase of
it. Wired through `toJob(target, termbase)` in `harness-adapter.ts`, which the
CLI fills from `filterForTarget(loadTermbaseFor(targetLang), id)`; the pack
lives in `src/targets`, which imports the core layer, so it is passed in rather
than loaded there.

**Selecting, rendering and digesting are the library's** (`glossaryHook`, from
`translation-harness`), and this file is two functions. `glossaryTerms`
projects an entry onto the `{ match, render }` pair the library understands -
the forms it compares and the line it copies - and `sourceMatcher` fills the
library's matcher seam with `text-match.ts`'s word-by-word rule. Both of those
are judgements about French and German, which is exactly why they stayed: the
library composes no pattern and renders no entry, so it never has to know what
an eszett or an elided article is.

- It is cheap enough to be uninteresting: over the 2125 German Grundschutz rows,
  median 1 entry and max 7, median 25 bytes and max 274. 728 rows match nothing
  and carry no block at all, in which case `buildPrompt` returns exactly what it
  always did.
- **`note` is not injected.** It is authoring rationale - corpus counts,
  provenance, how the sibling edition rendered the same word - and several notes
  reason about a text the translating model cannot see, which is the failure
  the language card exists to prevent (see
  [multilingual-sources.md](multilingual-sources.md)), arriving through
  generated text rather than a hand-written prompt. Canon and `eviter` forms
  only.
- `items.prompt_hash` folds in the pack's digest, because once the pack reaches
  the model a pack edit changes what a row was told without touching a prompt
  file. An empty pack digests to `''`, so a target with no termbase keeps the
  hash it has always had - `kubernetes-glossary`'s 79 rows are unmoved.
- **The digest changed value once, when the library took it over, and 4,282
  stored `prompt_hash` values no longer recompute.** The library hashes both
  fields of every entry; the implementation it replaced hashed the rendered
  lines alone. For this project's projection those carry the same information
  (the rendered left-hand side *is* the match list), so nothing was gained here
  beyond a re-encoding - it is a cost, recorded rather than argued away. It is
  affordable because `prompt_hash` is provenance and nothing selects on it: no
  row was re-run and none is stale. What it does mean is that a row translated
  before the swap and one translated after carry different hashes for the same
  pack, so a hash is only comparable within an era.

This made an earlier worry obsolete. Before the glossary existed, the translate
prompt's hand-written inline list was the only terminology a translator saw, and
contested terms deliberately kept out of it were expected to drift. Measured on
the German pilot, they did not: `Institution` rendered `organisation` 4 times
out of 4 with zero `institution`, and every other contested term held.
**Do not generate an inline prompt list from the pack** - a second
hand-maintained copy is exactly what the glossary was written to avoid.

## Authoring an entry: measure it before committing

Target non-trivial technical or regulated terms, the ones with a
tempting-but-wrong rendering, and cite the official source. Put the rejected
alternative in `avoid` and other attested forms in `variants`. Share
broadly-useful regulated terms with an `origin`; scope framework-structural
terms with `only`.

**Then run `check-terminology` over the whole corpus and read the delta before
committing.** This is not ceremony; it has changed roughly half the entries
authored this way:

- **A loose `avoid` buries real findings.** A first German draft took the
  English corpus from 112 findings to 502. Four `avoid` terms were far too
  loose and were removed: `politique de sécurité` on `Sicherheitskonzept` (127
  findings, because it is another entry's own canonical form), `employé` on
  `Mitarbeitende` (94, because it is also a past participle), `consigne` on
  `Vorgabe` (38) and `prescription` on `Anforderung` (18, because it is
  `Vorgabe`'s variant). Final count 301.
- **A loose *source* form buries them too.** `purpose` touches 147 English rows
  and was dropped in favour of `intended use` (9) and `intended purpose` (4).
- **Write source lists from the corpus, not from reflex.** `erasure` was in a
  draft on RGPD instinct; the English side of those rows says `deletion` 24
  times and `erasure` once, so the list is `[deletion]` alone.
- **Nominal and verbal forms are not interchangeable.** Keying `source_de` on
  the verb `Löschen` flagged 17 rows of correct French where German nominalises
  and French simply uses a verb. Narrowed to the nominal forms
  (`Löschung`/`Löschfrist`/`Löschkonzept`) with the verbs as variants: 17
  findings down to 1.
- **A single-row source form is a perfectly good entry.** The recurrence test
  decides whether a term is *worth* pinning, not whether the mechanism works. A
  loose form like `data centre` or `documentation` would bury the real finding
  under noise.
- **Record a known false positive in the entry's own note** so a later
  maintainer does not "fix" the entry to chase it. `INF.2.A30` fires
  `Löschung` on `Anlagen zur Löschung ... von Bränden`, which is extinguishing a
  fire and correctly `extinction`: German homonymy the entry cannot see, 1 row
  of 2125.
- **An `avoid` term must not be another entry's canonical or variant form.**
  This is the `Sicherheitskonzept` lesson restated, and it is the easiest one to
  re-commit: a draft of the `Berechtigung` entry carried `privilèges` in
  `avoid`, which fires on `compte à privilèges` and `moindre privilège`, both
  pinned elsewhere in the pack (13 rows across the two Grundschutz corpora).
  Dropped. `privilèges` is only 4 rows of real drift, so the entry would have
  traded a correct pin for a marginal one.
- **A term that exists to preserve a source-side distinction cannot be keyed on
  a source language that has already collapsed it.** The strongest form of the
  measure-first rule, and the reason the `Berechtigung` and `Zugriffsrecht`
  entries are scoped `only: [grundschutz-2023-de]` rather than shared. See
  [the section below](#a-distinction-only-one-source-language-still-carries).

Editing the termbase changes a target's generated `.md` hash, so an
already-finalized corpus only picks up new terms on a fresh `review-init`; the
finalized workbook is unaffected. **A pack edit must land before `review-init`,
never after** - see [review.md](review.md).

## `check-terminology`, and what it is structurally blind to

`check-terminology` turns the pack (filtered to the target) into a static scan
over the translated corpus, so an agent gets a targeted worklist instead of
ingesting the whole pack against the whole corpus. `terminology-check.ts` scans
review-field values with two advisory rules: `avoid` (a translation contains an
`avoid` term - high precision) and `missing-canonical` (the source uses a term
whose canonical French, including `variants`, is absent - a noisier review
candidate). It is warnings only: it never mutates rows or blocks the pipeline,
and exits 0. `--json` emits the findings for an agent to act on.

Two limits are properties of the design and not bugs to chase, and three more
below are gaps that do have a fix:

- **An `avoid` rule matches the French and cannot see which source noun produced
  it.** Of 48 red flags on the German corpus, 39 were `"entreprise" -> use
  "organisation"`, and 24 of those rows carry no `Institution` in the source at
  all: they render `Unternehmen`, `Hersteller`, `Firma` or `Anbietende`, where
  `entreprise` is correct and `organisation` would be wrong. Only 9 rows had
  both words and were worth opening.
- **An entry keyed on a compound is structurally blind to its head.** This is
  the important one. `Berechtigungskonzept` was pinned, and bare `Berechtigungen`
  drifted across 76 rows into four different renderings (`autorisations` 43,
  `droits` 21, `habilitations` 15, `privilèges`), and `check-terminology` could
  not see any of it, because the check matches the entry's source strings and
  the head is not one of them. **That is a property of every `-konzept`,
  `-recht` and `-richtlinie` entry in the pack**, not a fact about that word.
  The review pass found it; the static scan could not. **Now closed for this
  word**: bare `Berechtigung` and `Zugriffsrecht` are pinned in their own right,
  which is what the next `-konzept` entry should do at authoring time rather
  than waiting for a review pass to notice.

Three more are gaps rather than properties. All three were found in one
`cyber-essentials` pass over 79 rows, and each has its fix at a different layer,
which is the reason to keep them apart.

- **The English source profile absorbs only the plural, so an inflected source
  form has to be listed in the entry.** `text-match.ts` reads English with the
  French profile, whose suffix list is `['s', 'x']`, so `allow list` matches
  `allow lists` and nothing else - not `allow-listed`, not `allow listing`. The
  hyphen is a separator and matches fine; the miss is the suffix. Measured on
  row `5.1`, whose English says `only trusted (allow-listed) applications`: the
  entry did not fire, and **the same predicate selects the per-row glossary**,
  so the entry was absent from that row's prompt and the model was never shown
  `liste d'autorisation` or its `eviter: liste blanche`. It answered `sur liste
  blanche`. Only the target-side `avoid` rule caught that, and it needs no
  source match, so on an entry whose corpus form is a participle or a gerund the
  gap is silent in both directions at once: no glossary line going in, no
  `missing-canonical` coming out. Fixed per entry (`allow listing` and `allow
  listed` are now source forms) rather than by widening the shared profile,
  which would move every English target's glossary in one edit.
- **A more specific entry does not suppress a general one over the same span.**
  `malware` matches inside `anti-malware`, so a row whose English says
  `Anti-malware software` and whose French says `solution antimalware` - the
  `anti-malware` entry's *own* canonical form, from ANSSI CyberDico - still
  draws a `missing-canonical` finding for `malware`, twice on row `5.2`. The
  matcher blocks an *intervening* content word, which is why `analyse de
  vulnérabilités` does not fire inside `analyse automatisée de vulnérabilités`,
  but nothing blocks a preceding one. Putting the compound's French into the
  general entry's `variants` would silence it and would be wrong, because
  `malware` alone must never render `antimalware`. The fix is longest-match
  suppression in `scanCorpus`: a report-precision change that touches no prompt.
- **A bare source form collides with a phrasal verb.** `logging` fires on
  `logging on to a laptop` (row `2.2`), which is `se connecter` and has nothing
  to do with `journalisation`. The entry's note warns against precisely the
  reverse error (`ne pas traduire logging par connexion (faux ami)`), and on
  this row `connexion` is the right answer. Word boundaries do not help, since
  the token genuinely is `logging`; only sense would, and the pack has no
  mechanism for sense. Left as noise and recorded here rather than narrowed,
  because `logging` is the form the audit-log corpora need.

The French side has the same shape of gap as the first of those, and `variants`
is where it lands. `third party` used in apposition (`a third-party firewall
application`) is correctly rendered by the adjective alone (`application de
pare-feu tierce`), and the entry's canonical `tiers` cannot reach `tierce`: that
is a stem change, not a suffix, so no widening of the French suffix list would
find it either. `tierce` is now a `variants` form, which `scanCorpus` accepts as
present, and the entry's `note` records the apposition case so the next
maintainer does not read the variant as sloppy.

### Fixing the entry leaves the row, and this is the one case `--redo` is right for

An entry edit changes what a future row is told and nothing about a row already
translated. Two things follow. A pack edit does not move `input_hash`, so the
row stays `succeeded` and normal selection will never return it: re-running it
needs an explicit `--redo`. And the usual objection to `--redo` does not apply
here. Elsewhere it is a blind resample that would as likely reproduce a wording
as change it ([operations.md](operations.md)); when the *pack* was the cause, the
input has genuinely changed, and the re-run is against a corrected prompt rather
than a hopeful second roll. Measure that before spending the call - with the
project's own matcher, the two forms added for `allow list` changed exactly one
row-field, `5.1`'s preamble, from unmatched to matched.

The alternative is to carry the row to hand validation as a one-phrase
correction. It is deterministic and surgical, and its cost is that a known
`avoid`-term violation goes into the corpus `review-init` freezes, so the
reviewer spends a call on a question already answered and may not catch it.
`5.1` was re-run. Expect the rest of the cell to move as any fresh translation
would; that is only safe because nothing quotes it, and on a row whose stem
other rows continue it would not be.

## A distinction only one source language still carries

The `Berechtigung` entry is the case that generalises, because the obvious way
to write it is wrong in two different directions and both only show up when
measured.

German separates four notions the French translation kept fusing:
`Berechtigung` (76 rows), `Zugriffsrecht` (22), `Autorisierung` (14) and
`Privileg` (2). Every rendering the German leg drifted to already belonged to
one of the other three, so this is three collisions rather than synonymy. On the
63 rows carrying no rival German term the French says `autorisations` 36,
`habilitations` 13, `droits` 9 and `privilèges` 4. **The collision only closes
if `Zugriffsrecht` is pinned to `droits d'accès` in the same edit**, otherwise
the next corpus re-opens it from the other end - and `droits d'accès` must not
become an `avoid` term, because it is the correct French on the 22
`Zugriffsrecht` rows.

The entry looks shareable, and is not:

- **NIST runs the opposite convention, correctly.** `nist-sp800-53` renders
  `access authorization` as `autorisations d'accès` on 50 rows against 3
  `habilitations`, and keeps the ATO sense properly separate (`authorizing
  official` -> `autorité d'homologation`). That is a settled convention in a
  different standard with its own source vocabulary, not drift. Forcing two
  standards to converge is the mirror of the `Institution` case, where the
  project declined to force two deliverables of the *same* requirements apart.
- **The English Grundschutz needs no pin: it is already 110 of 110.** Every
  English row carrying `authorisation` renders some `habilitation` form. Adding
  the English key produced 35 `missing-canonical` findings and *all* of them
  were false, because the canonical form is the plural `habilitations` and 29 of
  those rows correctly use a singular or adjectival inflection
  (`contrôles d'habilitation`, `utilisateurs habilités`). A canon stored as one
  inflection cannot score a language that inflects it.
- **The English edition has already collapsed the very distinction the entry
  defends.** `INF.5.A3` says `site access rights` for German `Zutrittsregelung`,
  physical entry, correctly rendered `accès aux locaux`. An English `access
  right` key demands `droits d'accès` there, which is exactly the
  `Zutritt`/`Zugang`/`Zugriff` confusion the German prompt's dedicated rule
  exists to prevent. English cannot key a rule whose whole content is a
  distinction English does not make.

Both entries are therefore `only: [grundschutz-2023-de]`. They still carry
English `source` forms because the schema requires a non-empty `source`; under
that scope the forms never scan and serve only to name the concept.

The resulting worklist on the German corpus is **88 findings over 76 rows** (81
to 169 in total), of which 75 are the `autorisations` avoid. Roughly 7 are the
known `avoid` blind spot - rows carrying `Autorisierung` or `privilegiert`,
where the French is right. The rest is the drift the review pass independently
proposed to fix on 53 of these rows, so the static scan and the reviewer now
agree.

## `analyze-terms`: ranking candidates before a pack exists

`check-terminology` scans a corpus against a pack that already exists.
`analyze-terms` (`src/core/term-analysis.ts`) is the pass before that one: it
turns a source corpus into a ranked worklist of terminology candidates with
evidence, so a pack for a new source language is authored from what the corpus
actually says rather than from what an agent remembers. It is the mechanical
form of "grep the workbook for the concept and take the attested form".
Advisory and deterministic like `check-terminology`: it calls no model, writes
nothing, and never touches the pack. Whole corpus in ~2.3 s, byte-identical
across runs.

Three legs, kept apart because they answer different questions and can point
opposite ways for the same term. One blended score would hide exactly that.

- **A, alignment (`--against <target-id>`).** Two workbooks of the same
  requirements keyed by the same identifier are a sentence-aligned parallel
  corpus, so the German form of an already-pinned English term is *measured*, by
  Dice over the rows each form occurs in, rather than looked up. **Leg A
  withholds the matching entry's French and emits only its index**, which is
  what makes a blind-first review (derive the French from the German, *then*
  compare it with the canon) mechanically possible instead of aspirational. An
  entry matching fewer than two rows gets no candidates at all: with one row
  every word of the counterpart cell scores a Dice of 1, which is noise dressed
  as certainty.
- **B, salience.** Three numbers, never one: `df` (blast radius), dispersion
  across the corpus's grouping column (`--group`, normalised Shannon entropy
  over BSI's `Modul`, so a term concentrated in one module is that module's
  jargon and not corpus terminology), and collocate entropy. The tier gate is
  `df >= 20` **and** dispersion `>= 0.45`.
- **C, Komposita.** German writes as one word what French writes as a phrase,
  and French inverts the order, so the *head* is the field an author most needs
  and most easily gets wrong. Compounds are split by dynamic programming over
  the corpus's own vocabulary, never a dictionary, and indexed by head and by
  modifier so a whole family is visible at once, with a Bandwurm tier for the
  very long ones.

Matching is delegated to `text-match.ts`, so a candidate scored here behaves
exactly as it will once it is a `source_de` and `check-terminology` scans the
corpus with it.

### Four design points that only running it produced

- **Collocate entropy and head fan-out cannot gate the tier.** The expectation
  was that a generic head would be demoted because "its compounds are the entry
  and it is not". Fan-out fires on `Anforderung` (12 compounds), BSI's
  fundamental unit and the most obviously pin-worthy noun there is, as hard as
  on `System` (31); collocate entropy runs 0.30 to 1.13 across hand-pinned and
  unpinned terms alike. Both measure how *productive* a German noun is, which
  every important abstract noun is. They are reported as a `shape` label
  (`generic-head` / `fixed-phrase` / `term`) which answers "what shape of entry"
  and never "pin it or not". **The tier is `df` and dispersion alone.**
- **Capitalisation needs two corrections before it is a part-of-speech signal.**
  Without them the corpus's most salient "nouns" were `Dies` (544 rows) and
  `MUSS` (623): every word is capitalised at a sentence start, and BSI writes
  its modals and its `ENTFALLEN` tombstone in full capitals. Only mid-sentence
  capitalisation counts, and an all-caps token is never a common noun.
- **The Fugen-s is not an ambiguity.** BSI's suspended compounds
  (`Sicherheits- und Schulungsmaßnahmen`) leave `sicherheits` in the corpus as a
  token, so every `Sicherheits*` word split two ways with the same head. Splits
  that agree once the linking elements are stripped are collapsed;
  `wach|stube` against `wachs|tube` survives, and is the test.
- **Family indexes key on the head's citation form.** `Betriebssystem` ends in
  `system` and `Detektionssysteme` in `systeme`, and two families twenty rows
  apart halved the fan-out they exist to measure.

### Calibration, recorded because the thresholds are otherwise unfalsifiable

`must-pin` = `df >= 20` and dispersion `>= 0.45`: 177 of 549 scored candidates
on the German corpus, 166 of them not yet pinned. Of the 24 pack terms the
corpus attests, 12 clear `df >= 20` and 11 of those 12 land in `must-pin`. The
one that does not is `Outsourcing` (42 rows, dispersion 0.17), genuinely
confined to three modules - dispersion working as designed. It was pinned
anyway because its French is contested, **which is the argument for this being
advisory and never a gate.**

Leg C is the strongest leg: 1608 compounds split, 548 in the Bandwurm tier, 262
head families, the largest being `*Konzept` (26), `*Management` (26), `*Daten`
(21), `*Verfahren` (21) and `*Maßnahmen` (19).

Legs B and C lean on two things a German source gives and an English one does
not: a grouping column to measure spread over, and capitalised nouns. Run
against an English corpus the command is honest but thin, and says so in its own
report. Leg A is the leg that works in both directions, and what it needs is an
aligned counterpart corpus rather than a particular language.

### Known gap: finding unpinned terms that split

Leg A finds the German form of an *already pinned* term. It cannot find a term
like `Office-Produkt` that is unpinned by definition, which is the gap that let
that compound ship split across both Grundschutz corpora.

The obvious idea does not work, and is recorded so nobody builds it twice. Run
over the 165 unpinned `must-pin` candidates, Dice over French n-grams flagged 32
terms as split and most were artefacts: `Produkt`'s second reading is `mise en
production`, `Vertrag`'s three are one root inflected, `Notfall`'s are one
phrase cut by n-gram trimming. **Leg A works because two workbooks are
sentence-aligned on the identifier; the same method run source-to-target inside
one cell has no alignment to stand on.** A committed version needs a different
mechanism, not a port of leg A.

## Controlled vocabularies (`src/core/vocabulary.ts`)

Some source columns hold a small, closed set of values that repeat across many
rows - Grundschutz's `Typ` is three values across 2125. Translating such a
field per row wastes model calls and lets the same value be rendered several ways.
Instead the field stays a passthrough (`translate: false`, so the per-row model
contract and any existing corpus are untouched) and its distinct values are
translated once into a committed dictionary.

- **`build-vocabulary --field <key>`** reads the field's distinct source values
  (via `ingestSource`), translates each one through the *same* row contract with
  a single synthetic `term` field (so every provider, `mock` included, behaves
  exactly as it does for a real row), and writes `vocabularies/<field>.json`
  under the target dir. It is incremental: existing entries are kept and only
  new values hit the model, so re-running is cheap and prior wording is stable.
  `--force` retranslates all. The file is git-tracked, hand-reviewable generated
  data (like `terminology.md`), sorted deterministically by source value.
- **The `vocabulary` export column** (`{ kind: 'vocabulary', field, header }`)
  looks each row's source value up in the loaded dictionary, so a value that
  repeats always renders identically - consistency by construction, zero per-row
  cost. `export` loads the file from `options.targetDir` and refuses to publish
  if any source value has no entry, so there is never a blank French cell. A
  drift-guard test (`test/vocabulary.test.ts`) fails if the committed dictionary
  stops covering the source workbook's distinct values, so re-run
  `build-vocabulary` after the source gains a value.
