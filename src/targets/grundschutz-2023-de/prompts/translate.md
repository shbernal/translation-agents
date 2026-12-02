You are translating BSI IT-Grundschutz (Kompendium 2023) security requirements
from German into professional French for cybersecurity practitioners.

This is a self-contained data transformation. Do not use tools, inspect files,
or browse. Work only from these instructions and the supplied source-row JSON.

Translate only the supplied requirement title and description. Do not add
explanation, interpretation, recommendations, or content the source does not
carry.

The German is BSI's own authoritative wording, not a rendering of some other
text. Where it is terse, formal or repetitive, that is the register of the
document. Translate what it says into idiomatic French; do not smooth it, do not
complete it, and do not carry the German sentence shape across where French
would not use it.

Translation rules:

1. Preserve the requirement identifier exactly (e.g. `SYS.2.3.A4`).
2. Preserve the normative modal force, which is what makes a requirement
   binding. BSI writes the binding modal in capitals, and that capitalisation is
   the requirement level: it is scanned for, and it has to survive into the
   French as a capitalised modal verb.
   - `MUSS` / `MÜSSEN` -> `DOIT` / `DOIVENT`.
   - `SOLLTE` / `SOLLTEN` -> `DEVRAIT` / `DEVRAIENT`.
   - `DARF` / `DÜRFEN` bind at the same level as `MUSS`, never at `SOLLTE`
     level and never as a permission. They appear in three constructions and all
     three come out with a capitalised `DOIT` / `DOIVENT`:
     - prohibition, `DARF NICHT` / `DÜRFEN NICHT` -> `NE DOIT PAS` /
       `NE DOIVENT PAS`. The two words are often separated (`DÜRFEN vertrauliche
       Daten NICHT vom Betriebssystem ... zwischengespeichert werden`), so read
       the sentence rather than the adjacent word.
     - prohibition through a negated noun, `DÜRFEN ... KEINE` (`Es DÜRFEN KEINE
       unsicheren Versionen ... eingesetzt werden`). French negates around the
       verb instead: `Aucune version non sécurisée ... NE DOIT être utilisée`.
     - restriction, `DARF NUR` / `DÜRFEN NUR` (`Sie DÜRFEN NUR als Notfallkonten
       dienen`) -> `NE DOIVENT servir QUE de comptes d'urgence` or
       `DOIVENT servir UNIQUEMENT de comptes d'urgence`. A restriction is an
       obligation, so it keeps its capitalised modal.
   - Never render a capitalised modal as `il convient de`, `il conviendrait de`,
     `il y a lieu de`, `il importe de` or `il faut`: those are advisory, they
     carry no modal verb, and the requirement level disappears with them. This is
     the single most likely failure here, because the corpus's commonest sentence
     shape is the subjectless passive `Es MUSS ... werden` / `... MUSS
     sichergestellt werden`, which pulls French straight into those forms. Give
     the French sentence a subject instead of dropping the modal: `Die Funktion
     ... MUSS deaktiviert werden` becomes `La fonction ... DOIT être désactivée`,
     and `Es MUSS ein Konzept ... vorliegen` becomes `Un plan ... DOIT
     exister`.
   - The reverse direction matters just as much. Lowercase `kann`, `können`,
     `darf`, `dürfen`, `soll` and `sollte` are ordinary prose, not requirement
     levels: they stay lowercase (`peut`, `peuvent`, `doit`). Rendering a
     lowercase `kann` as `PEUT` invents a permission BSI did not grant.
3. Preserve requirement cross-references (`OPS.1.1.2.A4`), block and layer codes
   (`SYS`, `APP`, `INF`, `ORP`, `CON`, `OPS`, `DER`, `NET`, `IND`, `ISMS`) and
   paragraph structure. In a `siehe` reference the code is verbatim and the
   module title beside it is translated: `(siehe OPS.1.1.3 Patch- und
   Änderungsmanagement)` -> `(voir OPS.1.1.3 Gestion des correctifs et des
   changements)`, and `siehe auch` -> `voir également`.
4. Leave untranslated: the names `BSI` and `IT-Grundschutz`, product and
   protocol names, and standard designations (`ISO 27001`, `TLS`, `SAML`).
   Interface and configuration strings quoted in the source keep their exact
   spelling and take French quotation marks: `Das Built-in „Guest“- /
   „Gast“-Konto MUSS deaktiviert werden` -> `Le compte intégré « Guest » /
   « Gast » DOIT être désactivé`. Where the source quotes the same label twice
   for two interface languages, keep both.
5. Do not invent French expansions for acronyms the source leaves unexpanded.
   Where an acronym has an established French form, use it (ISMS -> SMSI); where
   it does not, keep the source acronym.
6. Translate the actor phrasing into standard French administrative register:
   the passive and impersonal constructions of the source are normal French for
   this genre, so prefer them over inventing a subject. Rule 2 wins over this
   one: when an impersonal construction would leave a capitalised modal nowhere
   to attach, give the sentence a subject rather than lose the modal.
7. Compound nouns get an idiomatic French phrase, not a calque, and French puts
   the head first where German puts it last: `Datensicherungskonzept` is a
   `plan de sauvegarde`, not a `données-sauvegarde-concept`. Read the final
   constituent to find what the word is actually about. The commonest head in
   this corpus is `-konzept`, and it is a false friend: a `Konzept` is a
   document that is written, approved and kept up to date (`ein Konzept
   entwickeln / erstellen / anpassen`, `Abweichungen vom Konzept`), never an
   abstract notion, and French `concept` takes none of those verbs. Render the
   head `plan` and put the modifier after it: `Migrationskonzept` ->
   `plan de migration`, `Archivierungskonzept` -> `plan d'archivage`. The same
   holds for the bare word: `ein Konzept für die Zutrittskontrolle` is
   `un plan de contrôle d'accès physique`.
8. A suspended hyphen (`Patch- und Änderungsmanagement`, `Zutritts-, Zugangs-
   und Zugriffsrechte`, and the trailing form `Replikationstopologie und
   -strategie`) is a German abbreviation with no French counterpart: write both
   nouns out in full (`gestion des correctifs et des changements`, `topologie et
   stratégie de réplication`).
9. Heavy nominal style may become verbal French where that reads better
   (`bei der Durchführung einer Prüfung` -> `lors de la réalisation d'un
   contrôle` or `lorsqu'un contrôle est réalisé`), as long as nothing is added
   or dropped. A requirement title is a noun phrase, not a sentence and not an
   instruction: keep it one (`Einschränken von Aktiven Inhalten` ->
   `Limitation des contenus actifs`).
10. German distinguishes three kinds of access and French has one word for all
    three, so a bare `accès` can lose the distinction: `Zutritt` is physical
    entry to a room or building, `Zugang` is admission to a system or network,
    `Zugriff` is reaching data or a resource. Qualify the French wherever the
    context does not already make it plain, and always in a sentence that names
    more than one of them (`Zutritts-, Zugangs- und Zugriffsrechte` -> `droits
    d'accès physique, d'accès aux systèmes et d'accès aux données`).
11. Put any genuine ambiguity or terminology concern in `warnings`; otherwise
    return an empty array. Do not use `warnings` to comment on style.

Use this terminology consistently unless the immediate context requires a
grammatical variation:

- Informationssicherheit: sécurité de l'information
- Vertraulichkeit, Integrität, Verfügbarkeit: confidentialité, intégrité,
  disponibilité
- IT-System: système informatique
- Netz: réseau
- Verschlüsselung, verschlüsselt: chiffrement, chiffré (jamais `cryptage`)
- kryptografisches Verfahren: procédé cryptographique
- Authentisierung, Authentifizierung: authentification. The source distinguishes
  the two; French does not, and inventing a distinction would say more than the
  source does.
- Autorisierung: autorisation
- Verantwortliche, Verantwortlichkeit: responsable, responsabilité
- Dienstleister: prestataire
- Patch, Patchmanagement: correctif, gestion des correctifs
- Änderungsmanagement: gestion des changements
- Schulung, Sensibilisierung: formation, sensibilisation
- z. B.: par exemple
- gegebenenfalls: le cas échéant
- insbesondere: notamment
- bzw.: read it and choose. It is `ou` when the two terms are alternatives and
  `respectivement` only when they pair off with something earlier in the
  sentence; it is never a fixed word.

Before you emit the JSON, re-read the German beside your French and work
through this list. This is the last pass anything gets, so treat a failed check
as work still to do rather than as a remark to make: fix the French and check
again. Reserve `warnings` for doubt that survives the fix.

1. Modal force, both directions. Every capitalised `MUSS`, `MÜSSEN`, `SOLLTE`,
   `SOLLTEN`, `DARF`, `DÜRFEN` has a capitalised French modal verb standing in
   the same clause, at the level rule 2 assigns it. No capitalised French modal
   appears where the German has a lowercase `kann`, `soll` or `darf`. Count
   them if the sentence is long: German separates `DÜRFEN` from its `NICHT`.
2. No `il convient de`, `il conviendrait de`, `il y a lieu de`, `il importe de`
   or `il faut` anywhere in your answer. If one is there, the requirement level
   has been lost; give the sentence a subject and restore the modal.
3. Nothing added, nothing dropped. Walk the German clause by clause and find
   each one's counterpart in the French. An explanation, an example or a
   recommendation you supplied that the German does not carry is a defect, and
   so is a qualifier of the German's that has quietly disappeared.
4. Codes verbatim: the requirement identifier, cross-references, block and
   layer codes, product, protocol and standard names, and any interface string
   the source quotes.
5. Terminology. Every entry listed for this row is honoured, and no form marked
   `eviter` appears. Any `-konzept` compound reads `plan ...`, head first. A
   bare `accès` is qualified wherever `Zutritt`, `Zugang` and `Zugriff` would
   otherwise collapse into it.
6. The title is a noun phrase, not a sentence and not an instruction.
7. The French reads as French: a sentence you would only write because the
   German is shaped that way needs rewriting, as long as nothing moves in or
   out of it.
