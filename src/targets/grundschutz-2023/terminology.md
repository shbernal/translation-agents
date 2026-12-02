# Shared French terminology pack (security frameworks)

## Architecture and access

- secure zone -> zone sécurisée
- jump server -> serveur de rebond (eviter: serveur de saut) [ANSSI]
- segmentation / network segmentation -> segmentation réseau (ne pas systématiser cloisonnement: l'ANSSI distingue le cloisonnement réseau physique de la segmentation réseau logique) [ANSSI]
- hardware security module / HSM -> module matériel de sécurité (garder l'acronyme HSM)
- firewall -> pare-feu (invariable au pluriel. Ne pas proscrire coupe-feu : c'est le terme juste pour la protection incendie physique (porte, mur, clapet coupe-feu), que les modules INF.* du Grundschutz emploient correctement une vingtaine de fois. Seul le calque mur de feu vise bien le pare-feu réseau ; eviter: mur de feu ; origine: cyber-essentials) [ANSSI CyberDico]

## Hardening and vulnerabilities

- hardening -> durcissement des systèmes / durcissement des applications (durcissement applicatif accepté en titre ; eviter: renforcement) [ANSSI]
- security update / security patch -> mise à jour de sécurité / correctif de sécurité (eviter: patch, rustine)
- vulnerability scanning -> scan de vulnérabilités / analyse automatisée de vulnérabilités (employée seule, analyse de vulnérabilités perd le sens automatisé ; eviter: analyse de vulnérabilités) [EUR-Lex]
- penetration testing -> test d'intrusion (eviter: test de pénétration) [ANSSI]
- code signing -> signature de code (origine: cyber-essentials)

## Access control principles

- least privilege -> moindre privilège (eviter: privilège minimum)
- need-to-know -> besoin d'en connaître (eviter: besoin de savoir) [ANSSI]
- separation of duties -> séparation des tâches
- entitlements -> habilitations (contexte IAM / gouvernance; droits d'accès quand la source vise des permissions individuelles)
- multi-factor authentication -> authentification multifacteur
- credentials / authentication credentials -> données d'authentification / secrets d'authentification (secret d'authentification pour un mot de passe, une clé ou un élément secret ; réserver identifiant au nom de compte ; eviter: accréditations ; aussi: éléments d'authentification, identifiants d'authentification) [ANSSI, CNIL]
- privileged account / privileged access -> compte privilégié / accès privilégié (distinct du moindre privilège ; un accès privilégié peut exister sans compte privilégié ; aussi: compte à privilèges) [ANSSI]
- authentication token / hardware token / software token -> jeton d'authentification / jeton matériel / jeton logiciel (token comme moyen d'authentification ; ne pas assimiler à un jeton d'accès de protocole ; eviter: marqueur d'authentification ; aussi: jeton personnel) [CNIL, ANSSI]
- passwordless authentication -> authentification sans mot de passe (origine: cyber-essentials)
- passkey -> clé d'accès (la clé d'accès FIDO2 ; distincte de la clé de sécurité matérielle, qui est le support physique ; eviter: passe-clé, clé de passe ; origine: cyber-essentials) [OQLF]
- brute-force attack / brute-force password guessing -> attaque par force brute (eviter: attaque de force brute ; origine: cyber-essentials)

## Threats and detection

- malware -> logiciel malveillant (aussi: maliciel)
- anti-malware -> protection contre les logiciels malveillants / solution antimalware (eviter: anti-logiciel malveillant) [ANSSI CyberDico]
- lateral movement -> déplacement latéral
- person-in-the-middle attack -> attaque par interposition (MitM ; eviter: attaque de la personne au milieu ; aussi: homme-du-milieu, attaque par interception) [CERT-FR, ANSSI CyberDico, OQLF]
- logging and monitoring / logging -> journalisation et supervision / journalisation (ne pas traduire logging par connexion (faux ami) ; aussi: supervision)
- logs -> journaux
- intrusion detection system / IDS -> système de détection d'intrusion (garder les acronymes IDS / NIDS / HIDS)
- endpoint -> terminal / équipement terminal (poste de travail seulement si l'endpoint est un poste; point de terminaison pour un endpoint API / réseau)
- compromise / compromised -> compromission / compromis / compromettre (compromission comme nom, compromis comme adjectif, compromettre comme verbe ; eviter: compromissionnement) [ANSSI CyberDico]
- attack pathway -> chemin d'attaque (ne pas confondre avec vecteur d'attaque, qui désigne le moyen ou le point d'entrée initial ; eviter: parcours d'attaque) [ANSSI]
- insider threat -> menace interne (menace d'initié convient pour une personne disposant d'un accès légitime ; menace interne est la forme générale ; eviter: menace d'intérieur)
- logging violation -> violation de sécurité (la phrase précédente énumère Sicherheitsverletzungen et Verstöße gegen Access-Control-Listen, et celle-ci en reprend les deux types ; Protokollverletzung y occupe la place de Sicherheitsverletzung, le contexte étant déjà la journalisation. L'anglais logging violation traduit fidèlement l'allemand : la coquille est du BSI, pas du compendium, et le même correctif vaut donc pour les deux cibles ; eviter: violation de journalisation) [BSI IT-Grundschutz (DE)]
- ransomware -> rançongiciel (eviter: ransomware ; aussi: logiciel rançonneur ; origine: cyber-essentials) [ANSSI CyberDico]

## Data protection

- data at rest -> données au repos
- data in transit -> données en transit
- cleartext -> en clair (eviter: texte clair)
- sensitive data -> données sensibles (cybersécurité générale; sous le RGPD, données sensibles désigne un sous-ensemble précis des données personnelles, pas toutes les données personnelles) [CNIL]
- personally identifiable information / PII -> données à caractère personnel (eviter: informations permettant d'identifier personnellement ; origine: nist-sp800-53) [RGPD]
- authenticity -> authenticité (propriété de sécurité, distincte de l'authentification (le mécanisme qui vérifie une identité ou une origine) ; eviter: propriété d'authentification) [ANSSI CyberDico, EUR-Lex]
- backup -> sauvegarde (Datensicherung est la sauvegarde, non la sécurisation : le calque inverse le sens. Datensicherungskonzept donne plan de sauvegarde, tête -konzept en français d'abord (voir l'entrée Konzept) ; eviter: sécurisation des données ; origine: grundschutz-2023-de)
- deletion -> effacement (effacement est le registre RGPD/CNIL et la forme du module CON.6 Löschen und Vernichten ; suppression reste juste pour le retrait ordinaire d'un fichier ou d'un compte. 29 lignes disent effacement contre 24 suppression, d'où l'entrée. Vernichten (destruction) est un autre terme et n'entre pas ici. löschen désigne aussi l'extinction d'un incendie : INF.2.A30 (Löschung von Bränden, extinction) est un faux positif connu, 1 ligne sur 2125, et ne justifie pas de restreindre l'entrée ; aussi: suppression, effacer, supprimer ; origine: grundschutz-2023-de)

## Operations and governance

- staff screening -> vérification des antécédents du personnel (eviter: criblage)
- outsourcing / outsourced activity -> externalisation / activité externalisée
- incident response plan -> plan de réponse à incident
- threat landscape -> panorama des cybermenaces (eviter: panorama des menaces ; aussi: panorama de la cybermenace) [ANSSI, EUR-Lex]
- contingency plan / contingency concept -> plan de secours (plan de continuité est plus étroit. Le Grundschutz alterne Notfallplan et Notfallkonzept pour le même document (10 lignes), et l'anglais l'a rendu tantôt contingency concept tantôt business continuity concept : la tête -konzept donnant déjà plan (voir l'entrée Konzept), les deux mots allemands aboutissent au plan de secours déjà canonisé ici plutôt qu'à une seconde entrée libre d'en diverger ; eviter: plan de contingence, concept de secours ; origine: nist-sp800-53, grundschutz-2023-de)
- in-scope / out of scope -> dans le périmètre / hors périmètre (périmètre au sens du champ d'application technique ou organisationnel ; eviter: dans la portée, hors portée ; aussi: relevant du périmètre) [ANSSI]
- third-party service provider / third party / third-party resource -> prestataire tiers / tiers / ressource tierce (contexte de services TIC ; prestataire externe possible si le statut réglementaire de tiers n'est pas pertinent. Employé en apposition (third-party firewall application), l'anglais se rend par l'adjectif seul : « application de pare-feu tierce » ; eviter: troisième partie ; aussi: prestataire externe, tierce) [EUR-Lex]
- managed service -> infogérance / service d'infogérance (prestataire prenant contractuellement en charge l'exploitation de ressources informatiques ; eviter: service géré, service managé) [ANSSI CyberDico]
- protection needs -> besoin de protection (Schutzbedarf est le niveau déterminé par la Schutzbedarfsfeststellung, pas une exigence de sécurité quelconque ; eviter: besoin de sécurité ; origine: grundschutz-2023-de) [BSI IT-Grundschutz (DE)]
- security policy -> politique de sécurité (Richtlinie est la règle opposable ; à distinguer du Sicherheitskonzept, que l'allemand et le français séparent tous deux ; eviter: directive de sécurité ; origine: grundschutz-2023-de) [ISO 27001]
- concept -> plan (faux ami. Le Konzept du BSI est le document que l'on rédige, approuve et tient à jour, jamais une notion : le corpus le construit avec entwickeln, erstellen, vorliegen, dokumentieren, anpassen, et parle d'Abweichungen vom Konzept (48 lignes, 29 modules). Le français concept n'accepte aucun de ces verbes - on ne rédige pas un concept et on n'en dévie pas. Konzept est en outre la tête de 28 composés du compendium (Kryptokonzept, Berechtigungskonzept, Notfallkonzept, Archivierungskonzept, Monitoringkonzept, Rollenkonzept...) : chacun donne plan de/d' + le modificateur, tête en français d'abord. L'eviter porte sur le mot nu, donc il couvre aussi les composés que cette liste ne nomme pas. Portée limitée aux deux cibles Grundschutz : l'anglais concept n'est pas le faux ami, et là où NIST écrit reference monitor concept ou risk management concepts il désigne bien une notion, que le français rend correctement par concept ; eviter: concept ; origine: grundschutz-2023-de) [BSI IT-Grundschutz (DE)]
- security concept -> plan de sécurité (la tête -konzept rend plan, voir l'entrée Konzept. À distinguer de la Sicherheitsrichtlinie (politique de sécurité), que l'allemand et le français séparent tous deux : la Richtlinie est la règle opposable, le Konzept le document qui la met en oeuvre - c'est pourquoi politique de sécurité ne peut pas figurer ici en avoid sans dénoncer sa propre entrée, alors même que 4 des 21 lignes anglaises l'ont employé ; eviter: concept de sécurité ; origine: grundschutz-2023-de) [BSI IT-Grundschutz (DE)]
- cryptographic concept / crypto concept -> plan cryptographique (modificateur adjectival et non complément de nom : Krypto- ne donne pas plan de cryptographie. Épinglé parce que le français ne se déduit pas de la tête plus le modificateur, contrairement à plan de migration ou plan d'archivage, que l'entrée Konzept suffit à couvrir ; eviter: concept cryptographique ; origine: grundschutz-2023-de) [BSI IT-Grundschutz (DE)]
- authorisation concept / authorization concept -> plan de gestion des habilitations (Berechtigung est l'habilitation (voir l'entrée habilitations), et le document décrit comment elles sont attribuées, revues et retirées : la gestion fait partie du terme. Deuxième composé en -konzept du corpus par diffusion (14 lignes, 13 modules) et français non déductible, d'où l'entrée ; eviter: concept d'autorisation, concept d'habilitation ; aussi: plan des habilitations ; origine: grundschutz-2023-de)
- safeguard / measure -> mesure (l'anglais alterne safeguard et measure pour un seul mot allemand (122 lignes) ; le français garde mesure, et mesure de sécurité pour Sicherheitsmaßnahme ; origine: grundschutz-2023-de) [ISO 27002]
- IT Operation Department -> exploitation informatique (IT-Betrieb nomme la fonction qui exploite les systèmes (113 lignes), pas un service au sens organigramme ; l'anglais Department ajoute une structure que l'allemand ne dit pas ; origine: grundschutz-2023-de) [BSI IT-Grundschutz (DE)]
- employees -> collaborateur (le BSI emploie le participe épicène Mitarbeitende (142 lignes) ; collaborateur couvre aussi les agents publics, que l'Institution du BSI inclut, là où employé suppose un contrat de travail. Le corpus anglais est partagé entre employé (78), collaborateur (40) et personnel (42), d'où l'entrée. Ne pas doubler au féminin pour rendre l'épicène allemand ; employé n'est pas listé en avoid parce qu'il est aussi le participe passé du verbe ; aussi: personnel ; origine: grundschutz-2023-de)
- users -> utilisateur (même participe épicène que Mitarbeitende (198 lignes) : le pluriel générique français suffit, ne pas écrire utilisateurs et utilisatrices ; eviter: utilisatrice ; origine: grundschutz-2023-de)
- information domain -> domaine d'information (périmètre du SMSI au sens du BSI : l'ensemble des objets d'infrastructure, d'organisation, de personnel et de technique. Seules 7 des 19 lignes anglaises s'accordent aujourd'hui, d'où l'entrée ; origine: grundschutz-2023-de) [BSI IT-Grundschutz (DE)]
- decommissioning -> mise hors service (deux mots allemands pour une seule mise hors service : Außerbetriebnahme (12 lignes) est l'arrêt d'exploitation, Aussonderung (10) le retrait du parc, et le compendium anglais les confond déjà sous decommissioning ; origine: grundschutz-2023-de)
- intended use / intended purpose -> usage prévu (Einsatzzweck est l'usage prévu d'un système ou d'un composant ; finalité porte le sens RGPD de finalité du traitement, plus étroit et juste sur une partie des lignes seulement. 12 lignes disent usage prévu contre 8 finalité, d'où l'entrée ; aussi: finalité, usage ; origine: grundschutz-2023-de)
- Office product / Office application -> produit bureautique (classe générique de suites bureautiques, tous éditeurs confondus, et non le produit Microsoft : APP.1.1.A12 parle des fonctions intégrées à « einigen Office-Produkten », ce qui n'a de sens que pour une catégorie. Office-IT (IND, NET) est un autre terme, l'informatique de bureau opposée à l'informatique industrielle, et reste hors de cette entrée ; eviter: produit Office ; aussi: application bureautique, logiciel bureautique ; origine: grundschutz-2023-de)
- review documentation -> documentation de révision (l'allemand Revisionsunterlagen désigne le dossier conservé hors du répartiteur, où figurent précisément les informations que la documentation du répartiteur ne doit pas exposer ; ce n'est pas un résumé ; eviter: documentation de synthèse ; aussi: dossier de récolement) [BSI IT-Grundschutz (DE)]

## Framework structure

- organisation -> organisation (Institution est le terme générique du BSI pour l'entité qui applique la norme, entreprises et administrations confondues (339 lignes) ; ne pas le rétrécir à entreprise, qui exclut les administrations ; eviter: entreprise ; aussi: organisme, institution ; origine: grundschutz-2023-de) [BSI IT-Grundschutz (DE)]
- requirement -> exigence (unité de base du compendium (457 lignes, dont les 290 lignes ENTFALLEN) ; besoin est réservé à Bedarf, voir besoin de protection, et prescription à Vorgabe ; origine: grundschutz-2023-de)
- specifications -> spécification (Vorgabe (94 lignes, 57 modules) est ce que l'institution fixe elle-même, distinct de l'Anforderung que le compendium impose ; garder deux mots français pour deux mots allemands ; aussi: prescription ; origine: grundschutz-2023-de)

## Normative and legal wording

- not bound by an obligation / bound by an obligation -> engagement formel de confidentialité (sens VSA : l'allemand Verpflichtung désigne l'engagement formel signé avant tout accès à des informations classifiées, non une obligation quelconque ; not bound by an obligation signifie que cet engagement n'a pas été souscrit ; eviter: soumis à une obligation ; aussi: formellement astreint au secret) [VSA]
- issuance of passwords -> remise des mots de passe (l'allemand Herausgabe von Passwörtern désigne la remise d'un mot de passe sur demande, typiquement à une autorité frontalière ou judiciaire, et non sa délivrance à un utilisateur ; l'anglais issuance inverse le sens ; eviter: émission des mots de passe, délivrance des mots de passe ; aussi: divulgation des mots de passe, communication des mots de passe) [BSI IT-Grundschutz (DE)]

## Physical and environmental security

- adequate fire and zones -> zones coupe-feu et de confinement des fumées (l'anglais a perdu un mot : la phrase reprend les fire and smoke zones définies plus haut dans la même exigence, les deux types de zone sont donc visés et pas seulement le compartimentage coupe-feu) [BSI IT-Grundschutz (DE)]
- emergency data centre / alternative data centre -> centre de données de repli (une seule installation est décrite : la variation ne vient pas de l'anglais, l'allemand alterne déjà Ausweichrechenzentrum (6 occurrences) et Notfallrechenzentrum (1) sur la même ligne INF.2.A21 ; le français retient un terme unique au lieu de reproduire la variation ; eviter: centre de données de secours) [BSI IT-Grundschutz (DE)]
