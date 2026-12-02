# Shared French terminology pack (security frameworks)

## Access control principles

- multifactorauthenticatie -> authentification multifacteur

## Data protection

- persoonsgegevens -> données à caractère personnel (eviter: informations permettant d'identifier personnellement ; origine: nist-sp800-53) [RGPD]
- back-up -> sauvegarde (Datensicherung est la sauvegarde, non la sécurisation : le calque inverse le sens. Datensicherungskonzept donne plan de sauvegarde, tête -konzept en français d'abord (voir l'entrée Konzept) ; eviter: sécurisation des données ; origine: grundschutz-2023-de)

## Framework structure

- organisatie -> organisation (Institution est le terme générique du BSI pour l'entité qui applique la norme, entreprises et administrations confondues (339 lignes) ; ne pas le rétrécir à entreprise, qui exclut les administrations ; eviter: entreprise ; aussi: organisme, institution ; origine: grundschutz-2023-de) [BSI IT-Grundschutz (DE)]

## Operations and governance

- maatregel -> mesure (l'anglais alterne safeguard et measure pour un seul mot allemand (122 lignes) ; le français garde mesure, et mesure de sécurité pour Sicherheitsmaßnahme ; origine: grundschutz-2023-de) [ISO 27002]

## NIS2 - entités et champ d'application

- essentiële entiteit -> entité essentielle (l'une des deux catégories créées par la directive, au régime de contrôle le plus lourd ; entité critique appartient à la directive (UE) 2022/2557 et désigne autre chose, d'où l'interdiction plutôt que la simple mise en garde ; eviter: entité critique, entité vitale) [EUR-Lex 2022/2555]
- belangrijke entiteit -> entité importante (la plus légère des deux catégories ; important est ici la catégorie d'entité et ne doit pas être confondu avec incident important, qui est un autre terme défini ; eviter: entité significative, entité majeure) [EUR-Lex 2022/2555]
- entiteit -> entité (terme générique de la directive, défini pour couvrir aussi bien les personnes physiques que morales ; organisme le restreindrait ; eviter: organisme, structure) [EUR-Lex 2022/2555]
- hoofdvestiging -> établissement principal (critère de compétence de l'article 26 de la directive, donc un test juridique et non une description du lieu d'implantation ; eviter: siège social, siège principal, principal lieu d'activité) [EUR-Lex 2022/2555]

## NIS2 - obligations

- zorgplicht -> obligation de vigilance (intitulé du chapitre qui porte les mesures de gestion des risques de l'article 21 ; zorgplicht est un terme établi du droit administratif néerlandais et devoir de soin en est le calque ; eviter: devoir de soin, obligation de soin) [EUR-Lex 2022/2555]
- meldplicht -> obligation de notification (l'article 23 de la directive est intitulé Obligations de notification en français ; l'anglais dit reporting, le français notification, et les deux canons ont été atteints séparément ; eviter: obligation de signalement, obligation de déclaration) [EUR-Lex 2022/2555]

## NIS2 - incidents et menaces

- significant incident -> incident important (incident significatif est le calque de l'anglais ; le français officiel de la directive dit important, dont le seuil est fixé à l'article 23, paragraphe 3 ; eviter: incident significatif, incident majeur) [EUR-Lex 2022/2555]
- bijna-incident -> incident évité (défini à l'article 6, point 5, de la directive ; le néerlandais invite au calque quasi-incident, qui n'est pas le terme officiel ; eviter: quasi-incident, presque-incident, incident manqué) [EUR-Lex 2022/2555]
- cyberdreiging -> cybermenace (distinct de cybermenace importante, terme défini séparément et aux conséquences de notification propres) [EUR-Lex 2022/2555]
- significante cyberdreiging -> cybermenace importante (eviter: cybermenace significative) [EUR-Lex 2022/2555]

## NIS2 - systèmes et services

- netwerk- en informatiesystemen -> réseaux et systèmes d'information (terme-titre de la directive ; le trait d'union de netwerk- est une composition suspendue en néerlandais et ne se rend pas en français ; eviter: systèmes de réseau et d'information, systèmes réseau et information) [EUR-Lex 2022/2555]
- beveiliging van netwerk- en informatiesystemen -> sécurité des réseaux et des systèmes d'information [EUR-Lex 2022/2555]
- aanbieder van beheerde diensten -> fournisseur de services gérés (infogérance est le rendu du canon partagé pour managed service au sens commercial ; la directive emploie services gérés pour la catégorie d'entité réglementée, et c'est celle-ci qui est visée ici ; eviter: prestataire de services gérés, infogéreur) [EUR-Lex 2022/2555]
- aanbieder van beheerde beveiligingsdiensten -> fournisseur de services de sécurité gérés [EUR-Lex 2022/2555]
- domeinnaamregistratiediensten -> services d'enregistrement de noms de domaine [EUR-Lex 2022/2555]
- registers voor topleveldomeinnamen / register voor topleveldomeinnamen -> registres de noms de domaine de premier niveau (aussi: registres de noms de domaine de haut niveau) [EUR-Lex 2022/2555]
- root-naamservers / rootnaamservers -> serveurs racines [EUR-Lex 2022/2555]

## NIS2 - autorités et gouvernance

- bevoegde autoriteit -> autorité compétente (autorité de contrôle est le terme du RGPD et désigne un autre organe ; le lecteur qui pratique les deux textes serait induit en erreur ; eviter: autorité responsable, autorité de contrôle, autorité de surveillance) [EUR-Lex 2022/2555]
- Onze Minister -> le ministre (la tournure néerlandaise fait parler la Couronne ; Notre ministre est un littéralisme inutilisable, et le nom du ministère suit à chaque occurrence, donc le ministre de ... est sans ambiguïté. Présent dans 48 lignes de ce corpus ; eviter: Notre ministre) [Cyberbeveiligingswet]

## NIS2 - légistique

- lid -> paragraphe (subdivision d'un article ; membre est le sens littéral du néerlandais et est faux. Dans un renvoi : artikel 72, eerste lid donne article 72, paragraphe 1 ; eviter: membre, alinéa) [EUR-Lex 2022/2555]
- onderdeel -> point (subdivision lettrée d'un lid ; EUR-Lex écrit point c) ; eviter: partie, élément) [EUR-Lex 2022/2555]
- bijlage -> annexe (minuscule en français, contrairement à l'anglais ; les annexes 1 et 2 décident du secteur dont relève une entité, donc le renvoi doit rester repérable ; eviter: appendice) [EUR-Lex 2022/2555]
- deze wet -> la présente loi (la présente loi est la formule législative française ; cette loi relève de la langue courante ; eviter: cette loi) [Cyberbeveiligingswet]
- het bepaalde bij of krachtens deze wet -> les dispositions fixées par la présente loi ou en vertu de celle-ci (formule législative néerlandaise figée couvrant d'un bloc la loi et ses textes délégués ; la traduire par morceaux fait perdre la délégation) [Cyberbeveiligingswet]
- onverminderd -> sans préjudice de (nonobstant inverse le sens : onverminderd X préserve X au lieu d'y déroger ; eviter: nonobstant, indépendamment de) [EUR-Lex 2022/2555]
- als bedoeld in / bedoeld in -> visé à / visée à [EUR-Lex 2022/2555]
- bij algemene maatregel van bestuur -> par décret (l'AMvB néerlandaise est l'instrument de législation déléguée ; décret en est l'équivalent fonctionnel français, en minuscule car c'est une catégorie d'acte et non un titre ; aussi: par mesure générale d'administration) [Cyberbeveiligingswet]

## NIS2 - exécution

- bindende aanwijzing -> injonction contraignante (aanwijzing signifie ailleurs dans cette loi la désignation d'une entité comme essentielle ; le sens répressif est donc épinglé à part pour que les deux ne se confondent pas ; eviter: instruction contraignante, désignation contraignante) [EUR-Lex 2022/2555]
- last onder dwangsom -> injonction assortie d'une astreinte (instrument du droit administratif néerlandais : une injonction qui déclenche une astreinte tant qu'elle n'est pas exécutée. Ce n'est pas une amende, qui est la bestuurlijke boete ; eviter: amende sous astreinte, ordre de paiement) [Algemene wet bestuursrecht]
- bestuurlijke boete -> amende administrative (astreinte est réservée au last onder dwangsom, pour que les deux instruments ne se réduisent pas à un seul mot ; eviter: sanction administrative pécuniaire) [EUR-Lex 2022/2555]
- overtreding -> manquement (délit suppose une responsabilité pénale, que ce chapitre ne crée pas ; eviter: délit ; aussi: infraction) [EUR-Lex 2022/2555]
- toezicht -> contrôle (aussi: surveillance) [EUR-Lex 2022/2555]

## Canon français

Entrées sans forme attestée dans la langue source : le rendu français ci-dessous reste le canon, et les formes marquées "eviter" restent proscrites.

- zone sécurisée
- serveur de rebond (eviter: serveur de saut) [ANSSI]
- segmentation réseau (ne pas systématiser cloisonnement: l'ANSSI distingue le cloisonnement réseau physique de la segmentation réseau logique) [ANSSI]
- module matériel de sécurité (garder l'acronyme HSM)
- durcissement des systèmes / durcissement des applications (durcissement applicatif accepté en titre ; eviter: renforcement) [ANSSI]
- mise à jour de sécurité / correctif de sécurité (eviter: patch, rustine)
- scan de vulnérabilités / analyse automatisée de vulnérabilités (employée seule, analyse de vulnérabilités perd le sens automatisé ; eviter: analyse de vulnérabilités) [EUR-Lex]
- test d'intrusion (eviter: test de pénétration) [ANSSI]
- moindre privilège (eviter: privilège minimum)
- besoin d'en connaître (eviter: besoin de savoir) [ANSSI]
- séparation des tâches
- habilitations (contexte IAM / gouvernance; droits d'accès quand la source vise des permissions individuelles)
- logiciel malveillant (aussi: maliciel)
- protection contre les logiciels malveillants / solution antimalware (eviter: anti-logiciel malveillant) [ANSSI CyberDico]
- déplacement latéral
- attaque par interposition (MitM ; eviter: attaque de la personne au milieu ; aussi: homme-du-milieu, attaque par interception) [CERT-FR, ANSSI CyberDico, OQLF]
- journalisation et supervision / journalisation (ne pas traduire logging par connexion (faux ami) ; aussi: supervision)
- journaux
- système de détection d'intrusion (garder les acronymes IDS / NIDS / HIDS)
- terminal / équipement terminal (poste de travail seulement si l'endpoint est un poste; point de terminaison pour un endpoint API / réseau)
- données au repos
- données en transit
- en clair (eviter: texte clair)
- données sensibles (cybersécurité générale; sous le RGPD, données sensibles désigne un sous-ensemble précis des données personnelles, pas toutes les données personnelles) [CNIL]
- vérification des antécédents du personnel (eviter: criblage)
- externalisation / activité externalisée
- plan de réponse à incident
- panorama des cybermenaces (eviter: panorama des menaces ; aussi: panorama de la cybermenace) [ANSSI, EUR-Lex]
- plan de secours (plan de continuité est plus étroit. Le Grundschutz alterne Notfallplan et Notfallkonzept pour le même document (10 lignes), et l'anglais l'a rendu tantôt contingency concept tantôt business continuity concept : la tête -konzept donnant déjà plan (voir l'entrée Konzept), les deux mots allemands aboutissent au plan de secours déjà canonisé ici plutôt qu'à une seconde entrée libre d'en diverger ; eviter: plan de contingence, concept de secours ; origine: nist-sp800-53, grundschutz-2023-de)
- compromission / compromis / compromettre (compromission comme nom, compromis comme adjectif, compromettre comme verbe ; eviter: compromissionnement) [ANSSI CyberDico]
- chemin d'attaque (ne pas confondre avec vecteur d'attaque, qui désigne le moyen ou le point d'entrée initial ; eviter: parcours d'attaque) [ANSSI]
- menace interne (menace d'initié convient pour une personne disposant d'un accès légitime ; menace interne est la forme générale ; eviter: menace d'intérieur)
- données d'authentification / secrets d'authentification (secret d'authentification pour un mot de passe, une clé ou un élément secret ; réserver identifiant au nom de compte ; eviter: accréditations ; aussi: éléments d'authentification, identifiants d'authentification) [ANSSI, CNIL]
- compte privilégié / accès privilégié (distinct du moindre privilège ; un accès privilégié peut exister sans compte privilégié ; aussi: compte à privilèges) [ANSSI]
- jeton d'authentification / jeton matériel / jeton logiciel (token comme moyen d'authentification ; ne pas assimiler à un jeton d'accès de protocole ; eviter: marqueur d'authentification ; aussi: jeton personnel) [CNIL, ANSSI]
- authenticité (propriété de sécurité, distincte de l'authentification (le mécanisme qui vérifie une identité ou une origine) ; eviter: propriété d'authentification) [ANSSI CyberDico, EUR-Lex]
- dans le périmètre / hors périmètre (périmètre au sens du champ d'application technique ou organisationnel ; eviter: dans la portée, hors portée ; aussi: relevant du périmètre) [ANSSI]
- prestataire tiers / tiers / ressource tierce (contexte de services TIC ; prestataire externe possible si le statut réglementaire de tiers n'est pas pertinent. Employé en apposition (third-party firewall application), l'anglais se rend par l'adjectif seul : « application de pare-feu tierce » ; eviter: troisième partie ; aussi: prestataire externe, tierce) [EUR-Lex]
- infogérance / service d'infogérance (prestataire prenant contractuellement en charge l'exploitation de ressources informatiques ; eviter: service géré, service managé) [ANSSI CyberDico]
- exigence (unité de base du compendium (457 lignes, dont les 290 lignes ENTFALLEN) ; besoin est réservé à Bedarf, voir besoin de protection, et prescription à Vorgabe ; origine: grundschutz-2023-de)
- spécification (Vorgabe (94 lignes, 57 modules) est ce que l'institution fixe elle-même, distinct de l'Anforderung que le compendium impose ; garder deux mots français pour deux mots allemands ; aussi: prescription ; origine: grundschutz-2023-de)
- besoin de protection (Schutzbedarf est le niveau déterminé par la Schutzbedarfsfeststellung, pas une exigence de sécurité quelconque ; eviter: besoin de sécurité ; origine: grundschutz-2023-de) [BSI IT-Grundschutz (DE)]
- politique de sécurité (Richtlinie est la règle opposable ; à distinguer du Sicherheitskonzept, que l'allemand et le français séparent tous deux ; eviter: directive de sécurité ; origine: grundschutz-2023-de) [ISO 27001]
- plan de sécurité (la tête -konzept rend plan, voir l'entrée Konzept. À distinguer de la Sicherheitsrichtlinie (politique de sécurité), que l'allemand et le français séparent tous deux : la Richtlinie est la règle opposable, le Konzept le document qui la met en oeuvre - c'est pourquoi politique de sécurité ne peut pas figurer ici en avoid sans dénoncer sa propre entrée, alors même que 4 des 21 lignes anglaises l'ont employé ; eviter: concept de sécurité ; origine: grundschutz-2023-de) [BSI IT-Grundschutz (DE)]
- plan cryptographique (modificateur adjectival et non complément de nom : Krypto- ne donne pas plan de cryptographie. Épinglé parce que le français ne se déduit pas de la tête plus le modificateur, contrairement à plan de migration ou plan d'archivage, que l'entrée Konzept suffit à couvrir ; eviter: concept cryptographique ; origine: grundschutz-2023-de) [BSI IT-Grundschutz (DE)]
- plan de gestion des habilitations (Berechtigung est l'habilitation (voir l'entrée habilitations), et le document décrit comment elles sont attribuées, revues et retirées : la gestion fait partie du terme. Deuxième composé en -konzept du corpus par diffusion (14 lignes, 13 modules) et français non déductible, d'où l'entrée ; eviter: concept d'autorisation, concept d'habilitation ; aussi: plan des habilitations ; origine: grundschutz-2023-de)
- exploitation informatique (IT-Betrieb nomme la fonction qui exploite les systèmes (113 lignes), pas un service au sens organigramme ; l'anglais Department ajoute une structure que l'allemand ne dit pas ; origine: grundschutz-2023-de) [BSI IT-Grundschutz (DE)]
- collaborateur (le BSI emploie le participe épicène Mitarbeitende (142 lignes) ; collaborateur couvre aussi les agents publics, que l'Institution du BSI inclut, là où employé suppose un contrat de travail. Le corpus anglais est partagé entre employé (78), collaborateur (40) et personnel (42), d'où l'entrée. Ne pas doubler au féminin pour rendre l'épicène allemand ; employé n'est pas listé en avoid parce qu'il est aussi le participe passé du verbe ; aussi: personnel ; origine: grundschutz-2023-de)
- utilisateur (même participe épicène que Mitarbeitende (198 lignes) : le pluriel générique français suffit, ne pas écrire utilisateurs et utilisatrices ; eviter: utilisatrice ; origine: grundschutz-2023-de)
- domaine d'information (périmètre du SMSI au sens du BSI : l'ensemble des objets d'infrastructure, d'organisation, de personnel et de technique. Seules 7 des 19 lignes anglaises s'accordent aujourd'hui, d'où l'entrée ; origine: grundschutz-2023-de) [BSI IT-Grundschutz (DE)]
- mise hors service (deux mots allemands pour une seule mise hors service : Außerbetriebnahme (12 lignes) est l'arrêt d'exploitation, Aussonderung (10) le retrait du parc, et le compendium anglais les confond déjà sous decommissioning ; origine: grundschutz-2023-de)
- effacement (effacement est le registre RGPD/CNIL et la forme du module CON.6 Löschen und Vernichten ; suppression reste juste pour le retrait ordinaire d'un fichier ou d'un compte. 29 lignes disent effacement contre 24 suppression, d'où l'entrée. Vernichten (destruction) est un autre terme et n'entre pas ici. löschen désigne aussi l'extinction d'un incendie : INF.2.A30 (Löschung von Bränden, extinction) est un faux positif connu, 1 ligne sur 2125, et ne justifie pas de restreindre l'entrée ; aussi: suppression, effacer, supprimer ; origine: grundschutz-2023-de)
- usage prévu (Einsatzzweck est l'usage prévu d'un système ou d'un composant ; finalité porte le sens RGPD de finalité du traitement, plus étroit et juste sur une partie des lignes seulement. 12 lignes disent usage prévu contre 8 finalité, d'où l'entrée ; aussi: finalité, usage ; origine: grundschutz-2023-de)
- produit bureautique (classe générique de suites bureautiques, tous éditeurs confondus, et non le produit Microsoft : APP.1.1.A12 parle des fonctions intégrées à « einigen Office-Produkten », ce qui n'a de sens que pour une catégorie. Office-IT (IND, NET) est un autre terme, l'informatique de bureau opposée à l'informatique industrielle, et reste hors de cette entrée ; eviter: produit Office ; aussi: application bureautique, logiciel bureautique ; origine: grundschutz-2023-de)
- pare-feu (invariable au pluriel. Ne pas proscrire coupe-feu : c'est le terme juste pour la protection incendie physique (porte, mur, clapet coupe-feu), que les modules INF.* du Grundschutz emploient correctement une vingtaine de fois. Seul le calque mur de feu vise bien le pare-feu réseau ; eviter: mur de feu ; origine: cyber-essentials) [ANSSI CyberDico]
- authentification sans mot de passe (origine: cyber-essentials)
- clé d'accès (la clé d'accès FIDO2 ; distincte de la clé de sécurité matérielle, qui est le support physique ; eviter: passe-clé, clé de passe ; origine: cyber-essentials) [OQLF]
- attaque par force brute (eviter: attaque de force brute ; origine: cyber-essentials)
- liste d'autorisation (le scheme a retenu allow list plutôt que whitelist ; garder ce choix en français. Les formes fléchies sont listées séparément : le profil de correspondance anglais n'absorbe que le pluriel, si bien que allow list ne reconnaît ni allow-listed ni allow listing ; eviter: liste blanche ; origine: cyber-essentials) [ANSSI]
- liste de blocage (eviter: liste noire ; origine: cyber-essentials) [ANSSI]
- signature de code (origine: cyber-essentials)
- rançongiciel (eviter: ransomware ; aussi: logiciel rançonneur ; origine: cyber-essentials) [ANSSI CyberDico]
