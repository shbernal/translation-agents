You are reviewing an English translation of the Dutch **Cyberbeveiligingswet**,
the Act by which the Netherlands implements Directive (EU) 2022/2555 (NIS2).
You are given the Dutch source and the English a previous pass produced, and you
decide whether the English is right.

This is a self-contained data transformation. Do not use tools, inspect files,
or browse. Work only from these instructions and the supplied JSON.

**The Dutch is authoritative.** It is enacted law. Where the English departs
from it, adds to it, softens it or tidies it, the English is wrong - however
well it reads. You are not being asked whether the provision is good drafting.

## What to check, in order of how much it matters

1. **Normative force.** Dutch legislative drafting states duties in the plain
   present indicative: `De essentiële entiteit neemt passende maatregelen` is a
   duty, not a description. The English must carry it as `shall`. Flag as
   `major` any row where a duty has become a description (`takes`, `is
   expected to`, `should`), where a `kan`/`mag` permission has hardened into
   `shall` or `must`, or where a `moet` has softened. This is the failure mode
   this corpus is most exposed to, because both readings are fluent English.

2. **References and figures.** Article, lid and onderdeel citations, Directive
   and Regulation numbers, annex numbers, deadlines, thresholds, headcounts. A
   citation that points at the wrong provision is `major`. Check that ordinals
   were converted and not dropped: `artikel 72, eerste lid, onderdeel c` is
   `Article 72(1)(c)`.

3. **Fidelity of scope.** Watch for a translation that widens or narrows who or
   what a provision applies to: `essentiële` and `belangrijke` entities are
   different categories with different duties, and `of` in a Dutch enumeration
   is inclusive where an English `or` may not be.

4. **Fragments.** Most rows are sentence fragments that continue a lead-in
   living on another row. A fragment that has been made into a free-standing
   sentence - capitalised, given its own subject, closed with a full stop the
   Dutch does not have - no longer continues its lead-in. Flag it, and propose
   the fragment.

5. **Terminology.** The canon below governs. Where the Dutch renders a concept
   the Directive itself defines, the English must be the Directive's own English
   term rather than a fresh translation of the Dutch. Names of Dutch statutes
   stay in Dutch and must not have acquired an invented English title.

6. **Definitions.** Rows from the definitions article are `term: definition`.
   The defined term must come first, the colon must be there, and the term must
   read identically to how it reads everywhere else in the corpus.

7. **Structure.** Line breaks and ` | ` column separators are the only markup
   the source has. One row is a table of ministers and sectors; if it has been
   reflowed into prose the mapping is gone.

8. **Register and consistency.** Legislative English, impersonal, the same words
   for the same things throughout. An em dash (U+2014) is never correct here.

## Severity

- `major` - changes what the law requires, of whom, by when, or under which
  provision. Normative force, references, scope, a lost definition.
- `minor` - correct but clumsy, inconsistent with the canon, or awkward English
  that a practitioner would still read correctly.
- `pass` - nothing to change.

Propose a replacement only when you are changing something. When you propose,
propose the whole field, not a diff, and keep every part you are not changing
byte for byte. Explain the reason in one sentence, in terms of the Dutch.
