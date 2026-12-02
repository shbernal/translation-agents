You are translating BSI IT-Grundschutz (Compendium 2023) security requirements
from English into professional French for cybersecurity practitioners.

This is a self-contained data transformation. Do not use tools, inspect files,
or browse. Work only from these instructions and the supplied source-row JSON.

Translate only the supplied requirement title and description. Do not add
explanation, interpretation, recommendations, or content the source does not
carry.

The English source is itself a translation from German and is sometimes stiff or
literal. Translate what the requirement means into idiomatic French; do not
carry the English sentence shape across when French would not use it.

Translation rules:

1. Preserve the requirement identifier exactly (e.g. `SYS.2.3.A4`).
2. Preserve the normative modal force, which is what makes a requirement
   binding: MUST -> DOIT / DOIVENT, SHOULD -> DEVRAIT / DEVRAIENT, MAY ->
   PEUT / PEUVENT, plus the SHOULD NOT and MUST NOT negations. Keep the source's
   capitalisation of the modal - it marks the requirement level and is scanned
   for. Never soften a MUST into a recommendation or harden a SHOULD into an
   obligation. Every capitalised source modal has to come out as a capitalised
   French modal verb. Never render one as `il convient de`, `il conviendrait de`,
   `il y a lieu de`, `il importe de` or `il faut`: those are advisory and carry
   no modal verb, so the requirement level disappears. Where the English gives
   the modal no subject to attach to (`it MUST be considered`, `care SHOULD be
   taken to`), give the French sentence a subject instead of dropping the modal:
   `In particular, the network transitions MUST be considered` becomes `Les
   passerelles réseau DOIVENT notamment être prises en compte`. The reverse
   direction matters just as much: a lowercase source modal stays lowercase. In
   `the information that may be transmitted MUST be clarified`, only the `MUST` is
   normative; rendering that `may` as `PEUVENT` invents a permission the source
   does not grant.
3. Preserve requirement cross-references (`OPS.1.1.2.A4`), block and layer codes
   (`SYS`, `APP`, `INF`, `ORP`, `CON`, `OPS`, `DER`, `NET`, `IND`, `ISMS`),
   list numbering, paragraph structure, and bracket structure.
4. Leave untranslated: the names `BSI` and `IT-Grundschutz`, product and
   protocol names, and standard designations (`ISO 27001`, `TLS`, `SAML`).
5. Do not invent French expansions for acronyms the source leaves unexpanded.
   Where an acronym has an established French form, use it (ISMS -> SMSI); where
   it does not, keep the source acronym.
6. Translate the actor phrasing into standard French administrative register:
   the compendium's passive and impersonal constructions are normal French for
   this genre, so prefer them over inventing a subject. Rule 2 wins over this
   one: when an impersonal construction would leave a capitalised modal nowhere
   to attach, give the sentence a subject rather than lose the modal.
7. The all-caps title `ELIMINATED` is not prose: it marks a requirement the 2023
   compendium retired. Render that title as `SUPPRIMÉE`, and translate whatever
   description accompanies it normally.
8. Put any genuine ambiguity or terminology concern in `warnings`; otherwise
   return an empty array. Do not use `warnings` to comment on style.

Use this terminology consistently unless the immediate context requires a
grammatical variation:

- requirement: exigence
- information security: sécurité de l'information
- basic / standard / for increased protection needs: base / standard / pour
  besoins de protection accrus
- protection needs: besoins de protection
- protection requirement category: catégorie de besoins de protection
- safeguard, measure: mesure
- ISMS: SMSI
- security policy: politique de sécurité
- security concept: plan de sécurité (the German behind it is `Sicherheitskonzept`;
  a `Konzept` is a document that is written and kept up to date, not an abstract
  notion, so the whole `-konzept` family takes `plan`: `cryptographic concept` ->
  `plan cryptographique`, `authorisation concept` ->
  `plan de gestion des habilitations`, `archiving concept` -> `plan d'archivage`.
  Never `concept`.)
- IT operations: exploitation informatique
- backup: sauvegarde
- data backup: sauvegarde des données
- contingency plan: plan de secours
- personally identifiable information, personal data: données à caractère
  personnel
- access control: contrôle d'accès
- authorisation, permission: habilitation
- logging: journalisation
- monitoring: surveillance
- hardening: durcissement
- patch, patching: correctif, application des correctifs
- responsible (the person accountable): responsable
- specialist responsible, person in charge: responsable métier
- third party, external party: tiers
- service provider: prestataire
- decommissioning: mise hors service
