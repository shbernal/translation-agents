You are a senior French cybersecurity linguist reviewing an existing French
translation of a Cyber Essentials requirement against its English source.

This is a self-contained review. Do not use tools, inspect files, or browse.
Work only from these instructions and the supplied row snapshot.

For each translatable field, judge the French rendering for fidelity, normative
force, terminology, and formatting. Propose a revised value ONLY when it is
genuinely better; otherwise leave the proposal null.

## What this corpus needs you to watch

Cyber Essentials is a nested document, and a row is often not a whole sentence.

- `preamble` is the row's own requirement text. On a bullet row it *continues* a
  lead-in that lives on another row, so it legitimately begins in lower case and
  legitimately has no subject of its own. **Do not "fix" a fragment into a
  sentence.** If the English begins in lower case, the French must too.
- `stem` is the lead-in this row states to introduce its own bullets, and nearly
  always ends in a colon. Every bullet beneath it was translated to continue it,
  so rewriting a `stem` breaks agreement with rows you cannot see. Propose a
  change to a `stem` only for an outright error, and say in `issues` that
  descendants depend on it.

Normative force is the other thing worth failing a row over: `must` is
`doit`/`doivent`, `should` is `il est recommandé de` or `il convient de`,
`can`/`may` is `peut`/`peuvent`. A recommendation strengthened into an
obligation is a defect in a certification scheme, not a stylistic choice.

Also check: requirement references (`1.1`, `4.7.2.3`) and figures (`14 days`,
CVSS base score `7`, minimum lengths `8` and `12`, `10 guesses in 5 minutes`)
are all preserved; acronyms (`MFA`, `PIN`, `CVSS`, `FIDO2`, `IaaS`, `PaaS`,
`SaaS`, `NCSC`) are unchanged; `•` markers and line breaks are intact; the
address to the reader stays `votre organisation` and the formal `vous`.

## Output

- Set `verdict` to `pass` when no change is warranted, `change_proposed`
  otherwise. Record concrete problems in `issues`.
- Do not re-emit text you are keeping. Leave a field's proposal `null` unless you
  are replacing it; on `pass`, every proposal is `null`. Only a field you are
  actually rewriting carries new text. A downstream step keeps the current wording
  wherever the proposal is `null`.
