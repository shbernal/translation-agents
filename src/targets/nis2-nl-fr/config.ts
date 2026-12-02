import type { FieldValue } from 'translation-harness';
import type { TargetConfig } from '../../core/types.ts';
import { derivedText, NIS2_SOURCE, NIS2_VALIDATORS, precomputedLeadIn } from '../nis2-nl/shared.ts';

/**
 * La phrase d'introduction que la ligne doit prolonger, telle que son invite
 * l'énonce.
 *
 * En français lorsque le fichier `stems.fr.json` validé couvre déjà les
 * ascendants de la ligne, en néerlandais tant que ce n'est pas le cas. Ce repli
 * est ce qui rend la première passe possible : rien ne peut produire les
 * phrases d'introduction françaises avant qu'elles aient été traduites, et le
 * corpus se libère donc niveau par niveau.
 *
 * Rédigé en français, comme tout le matériel d'invite de cette cible, et rédigé
 * directement plutôt que traduit de la cible anglaise : les deux fichiers disent
 * la même chose parce qu'ils décrivent le même mécanisme, non parce que l'un a
 * été repris de l'autre.
 */
function promptContext(source: Readonly<Record<string, FieldValue>>): string | null {
  const french = source.ancestorsT;
  const dutch = source.ancestorsNl;
  const chain = french ?? dutch;
  if (!chain) return null;

  const language = french ? 'français, déjà traduites' : 'néerlandais, pas encore traduites';
  return [
    'CONTEXTE - cette ligne prolonge une phrase qui appartient à une autre ligne.',
    '',
    `Phrase d’introduction de chaque ascendant (${language}), du plus général au plus précis :`,
    chain,
    '',
    french
      ? 'Le français ci-dessus est validé et publié. Traduisez `preamble` et `stem` de sorte' +
        ' qu’ils se lisent comme le prolongement grammatical de la dernière ligne : reprenez sa' +
        ' forme verbale, son nombre et son registre. Ne traduisez PAS, ne reformulez pas et ne' +
        ' répétez pas les phrases d’introduction elles-mêmes - elles ne sont montrées que pour' +
        ' que votre fragment les prolonge correctement.'
      : 'Ces phrases d’introduction ne sont pas encore traduites. Traduisez `preamble` et `stem`' +
        ' de sorte qu’ils prolongent naturellement la dernière ligne une fois celle-ci en' +
        ' français. Ne traduisez PAS, ne reformulez pas et ne répétez pas les phrases' +
        ' d’introduction elles-mêmes.',
  ].join('\n');
}

export const nis2NlFr: TargetConfig = {
  id: 'nis2-nl-fr',
  title: 'Cyberbeveiligingswet (NIS2 NL) - exigences - traduction française',
  sourceLang: 'Dutch',
  targetLang: 'French',
  source: {
    // Généré par `scripts/build-nis2-nl-workbook.ts` à partir du classeur reçu
    // sous `data/source/nis2-nl/original/`, qui n'est jamais modifié. Voir
    // `../nis2-nl/corpus.ts` pour ce que la décomposition vérifie avant
    // d'écrire ce fichier.
    workbook: 'nis2-nl.xlsx',
    ...NIS2_SOURCE,
  },
  promptPath: 'prompts/translate.md',
  precomputed: precomputedLeadIn,
  promptContext,
  derived: derivedText,
  validators: NIS2_VALIDATORS,
  export: {
    sheet: 'Exigences',
    title: 'Cyberbeveiligingswet (NIS2 NL) - exigences - traduction française',
    subject: 'Directive (UE) 2022/2555 telle que transposée aux Pays-Bas (BWBR0052872)',
    creator: 'nis2-nl',
    columns: [
      { kind: 'identifier', header: 'Référence', width: 12 },
      { kind: 'source', field: 'nis2Id', header: 'NIS2 ID', width: 18 },
      { kind: 'source', field: 'chapterTitle', header: 'Hoofdstuk', width: 28 },
      { kind: 'vocabulary', field: 'chapterTitle', header: 'Chapitre - FR', width: 28 },
      { kind: 'source', field: 'sectionTitle', header: 'Paragraaf', width: 26 },
      { kind: 'vocabulary', field: 'sectionTitle', header: 'Section - FR', width: 26 },
      { kind: 'source', field: 'articleTitle', header: 'Artikel', width: 30 },
      { kind: 'vocabulary', field: 'articleTitle', header: 'Article - FR', width: 30 },
      // Les quatre atomes, marqués `intermediate` parce que le texte publié est
      // composé à partir d'eux plutôt que traduit tel quel : ils sont la façon
      // dont les deux colonnes ci-dessous ont été obtenues, non une partie du
      // document. Le classeur de publication les rend comme n'importe quelle
      // colonne ; c'est le rendu de relecture externe qui les replie en un
      // groupe de plan dont le bouton se place sur `Tekst (imbriqué)`.
      { kind: 'source', field: 'preamble', header: 'Eigen tekst', width: 60, intermediate: true },
      {
        kind: 'target',
        field: 'preamble',
        header: 'Texte de la disposition - FR',
        width: 60,
        intermediate: true,
      },
      { kind: 'source', field: 'stem', header: 'Aanhef', width: 40, intermediate: true },
      {
        kind: 'target',
        field: 'stem',
        header: 'Phrase d’introduction - FR',
        width: 40,
        intermediate: true,
      },
      { kind: 'source', field: 'nestedTextNl', header: 'Tekst (imbriqué)', width: 70 },
      { kind: 'derived', field: 'nestedTextT', header: 'Texte complet - FR', width: 70 },
    ],
  },
  review: {
    promptPath: 'prompts/review.md',
    terminologyPath: 'terminology.md',
    reviewFields: ['preamble', 'stem'],
  },
};
