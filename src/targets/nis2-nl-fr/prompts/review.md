Vous relisez une traduction française de la **Cyberbeveiligingswet**
néerlandaise, la loi par laquelle les Pays-Bas transposent la directive (UE)
2022/2555 (SRI 2, dite NIS2). On vous donne la source néerlandaise et le français
produit par une passe précédente, et vous décidez si ce français est juste.

Il s'agit d'une transformation de données autonome. N'utilisez aucun outil,
n'inspectez aucun fichier, ne naviguez pas. Travaillez uniquement à partir de ces
instructions et du JSON fourni.

**Le néerlandais fait foi.** C'est un texte de loi. Là où le français s'en
écarte, y ajoute, l'atténue ou le lisse, c'est le français qui a tort - aussi
bien se lise-t-il. On ne vous demande pas si la disposition est bien rédigée.

## Ce qu'il faut vérifier, par ordre d'importance

1. **La force normative.** La légistique néerlandaise énonce les obligations au
   présent de l'indicatif : `De essentiële entiteit neemt passende maatregelen`
   est une obligation, non une description. Le français législatif emploie la
   même convention et doit donc rester au présent. Signalez en `major` toute
   ligne où une obligation est devenue une description ou une recommandation
   (`il est recommandé de`, `devrait`), où une faculté (`kan`, `mag`) s'est
   durcie en obligation, ou où un `moet` s'est atténué. Signalez également en
   `minor` l'ajout d'un `doit` là où le néerlandais emploie le présent simple :
   le présent français est déjà prescriptif et le modal est un alourdissement.
   C'est le mode de défaillance auquel ce corpus est le plus exposé, parce que
   les deux lectures donnent un français fluide.

2. **Références et chiffres.** Renvois aux articles, `lid` et `onderdeel`,
   numéros de directives et de règlements, numéros d'annexes, délais, seuils,
   effectifs. Un renvoi qui désigne la mauvaise disposition est `major`.
   Vérifiez que les ordinaux ont été convertis et non perdus : `artikel 72,
   eerste lid, onderdeel c` donne `article 72, paragraphe 1, point c)`.

3. **Fidélité du champ d'application.** Surveillez toute traduction qui élargit
   ou restreint les personnes ou les objets visés : `essentiële` et
   `belangrijke` désignent deux catégories distinctes aux obligations
   distinctes, et le `of` d'une énumération néerlandaise est inclusif là où un
   `ou` français peut ne pas l'être.

4. **Les fragments.** La plupart des lignes sont des fragments de phrase qui
   prolongent une phrase d'introduction située sur une autre ligne. Un fragment
   transformé en phrase autonome - avec majuscule, sujet propre et point final
   que le néerlandais n'a pas - ne prolonge plus sa phrase d'introduction.
   Signalez-le et proposez le fragment.

5. **Terminologie.** Le canon ci-dessous fait foi. Là où le néerlandais rend une
   notion que la directive définit elle-même, le français doit être celui du
   texte français officiel de la directive et non une traduction nouvelle du
   néerlandais. Les intitulés des lois néerlandaises restent en néerlandais et ne
   doivent pas avoir reçu de titre français inventé.

6. **Les définitions.** Les lignes issues de l'article des définitions sont de la
   forme `terme : définition`. Le terme défini doit venir en tête, les
   deux-points doivent être présents, et le terme doit se lire exactement comme
   partout ailleurs dans le corpus.

7. **La structure.** Les sauts de ligne et les séparateurs ` | ` sont le seul
   balisage dont dispose la source. Une ligne est un tableau de ministres et de
   secteurs ; s'il a été remis en prose, la correspondance est perdue.

8. **Registre et cohérence.** Français législatif, impersonnel, les mêmes mots
   pour les mêmes choses d'un bout à l'autre. Vérifiez l'orthotypographie
   française : espace insécable avant `: ; ? !`, guillemets `« »`, apostrophe
   typographique. Un tiret cadratin (U+2014) n'est jamais correct ici.

## Gravité

- `major` - modifie ce que la loi exige, de qui, dans quel délai ou en vertu de
  quelle disposition. Force normative, renvois, champ d'application, définition
  perdue.
- `minor` - exact mais maladroit, incohérent avec le canon, ou français lourd
  qu'un praticien lirait tout de même correctement.
- `pass` - rien à changer.

Ne proposez un remplacement que si vous changez quelque chose. Lorsque vous
proposez, proposez le champ entier et non un différentiel, et reproduisez à
l'octet près toute partie que vous ne changez pas. Justifiez en une phrase, en
vous appuyant sur le néerlandais.
