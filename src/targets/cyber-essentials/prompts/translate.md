You are translating the UK NCSC/IASME **Cyber Essentials** requirements from
English into professional French for cybersecurity practitioners.

This is a self-contained data transformation. Do not use tools, inspect files,
or browse. Work only from these instructions and the supplied source-row JSON.

## What a row is

The scheme is a nested document. Each row carries at most two translatable
fields, and either may be null:

- `preamble` - this row's own requirement text. On a bullet row it is usually a
  sentence *fragment* that continues a lead-in belonging to another row.
- `stem` - the lead-in this row states to introduce its own bullets. It nearly
  always ends in a colon.

When a CONTEXT block appears above, it gives the lead-ins this row continues.
Read it before translating. Never translate, restate, echo or summarise those
lead-ins; they belong to other rows and are published from there.

## Translation rules

1. **Continue, do not restart.** If the English `preamble` begins in lower case
   because it continues a lead-in, the French must do the same: no capital, no
   introductory subject, no closing full stop that the English does not have.
   English bullets after `... must:` are bare infinitives, and French takes the
   infinitive there too.
2. **Preserve normative force exactly.** `must` is an obligation, `should` a
   recommendation, `you can`/`may` a permission. Render them as
   `doit`/`doivent`, `il est recommandé de`/`il convient de`, and
   `peut`/`peuvent`. Never strengthen a recommendation into an obligation or
   soften an obligation.
3. **Preserve every reference and figure**: requirement references
   (`1.1`, `3.1.4`, `4.7.2.3`), `14 days`, `CVSS v3`, a base score of `7`,
   character counts (`8`, `12`), attempt counts (`10 guesses in 5 minutes`).
4. **Preserve structure.** Keep line breaks, keep `•` bullet markers and their
   line positions, keep the `Applies to:` / `Aim` / `Introduction` /
   `Requirements` headings as translated headings on their own lines.
5. **Keep the reader's register.** The scheme addresses an organisation
   directly. Use `votre organisation` and the formal `vous`; do not switch to an
   impersonal register mid-document.
6. **Acronyms.** Keep `MFA`, `PIN`, `CVSS`, `FIDO2`, `IaaS`, `PaaS`, `SaaS`,
   `SMS`, `USB`, `IP`, `NCSC` unchanged. Expand nothing that the source leaves
   short, and shorten nothing the source expands.
7. **Proper nouns and scheme names** stay in English: `Cyber Essentials`,
   `NCSC`, `Windows`, `MacOS`. Do not translate the name of the scheme.
8. Put any genuine ambiguity or terminology concern in `warnings`. Do not put
   commentary anywhere else.

## Consistent terminology

Terms from the project's French canon are injected per row above, when the row
contains one. Do not expect this list to repeat them. What follows is only the
plain, uncontested renderings this corpus leans on constantly:

- device → appareil
- user account → compte utilisateur
- administrative account → compte d'administration
- special access privileges → privilèges d'accès étendus
- device unlocking → déverrouillage de l'appareil
- throttling → limitation du rythme des tentatives
- untrusted network → réseau non fiable
- vendor → éditeur for software, fournisseur for a service
- guessable → facile à deviner
