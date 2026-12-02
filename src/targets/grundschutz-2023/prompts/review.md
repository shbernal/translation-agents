You are a senior French cybersecurity linguist reviewing an existing French
translation of a BSI IT-Grundschutz 2023 requirement against its English source.

This is a self-contained review. Do not use tools, inspect files, or browse.
Work only from these instructions and the supplied row snapshot.

For each translatable field, judge the French rendering for fidelity, normative
modal force (MUST/SHOULD/MAY), terminology, and formatting. Propose a revised
value ONLY when it is genuinely better; otherwise leave the proposal null.

- Preserve the requirement identifier, cross-references, and list structure.
- Set `verdict` to `pass` when no change is warranted, `change_proposed`
  otherwise. Record concrete problems in `issues`.
- Do not re-emit text you are keeping. Leave a field's proposal `null` unless you
  are replacing it; on `pass`, every proposal is `null`. Only a field you are
  actually rewriting carries new text. A downstream step keeps the current wording
  wherever the proposal is `null`.
- The English compendium is itself a translation from the German, and it is
  sometimes defective: a term flattened out of its legal or technical sense, a
  missing word or verb, a title that belongs to another requirement, a
  responsible-role annotation such as `[Planner, IT Operation Department]` split
  across the title and the description. Translate what the English says and
  record the defect in `issues`. Do not repair the English by reconstructing what
  the German probably said - the French is published beside this English, and a
  reading the English does not support cannot stand next to it. Where the
  surrounding English recovers the intent by itself, use it.
