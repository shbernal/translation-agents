// The colour system every workbook this project writes draws from. One module
// owns the palette so a reviewer opening the plain export, the single-run review
// workbook and the staged chain sees the same colour mean the same thing in all
// three.
//
// PROVENANCE. Every ramp is the Tailwind CSS default palette (v4, sRGB hex), so
// nothing here belongs to anyone's brand. To restyle every export, replace these
// ramps: exporters name roles, never hex values.
//
// The reference ramps (blue, indigo, slate) are cool by construction, so a
// human-input column takes a warm hue to read as an instruction rather than as
// one more reference column, and emerald marks the authoritative translation.

import type { Border, CellStyle, Fill, Font } from '@shbernal/ts-xlsx';

/** A 50 (lightest) to 950 (darkest) ramp, as bare 6-hex RRGGBB. */
export type Ramp = Record<
  '50' | '100' | '200' | '300' | '400' | '500' | '600' | '700' | '800' | '900' | '950',
  string
>;

/** Blue, for the source-language columns. */
export const blue: Ramp = {
  '50': 'EFF6FF',
  '100': 'DBEAFE',
  '200': 'BEDBFF',
  '300': '8EC5FF',
  '400': '51A2FF',
  '500': '2B7FFF',
  '600': '155DFC',
  '700': '1447E6',
  '800': '193CB8',
  '900': '1C398E',
  '950': '162456',
};

/** Indigo, the primary accent: the corpus and what a review produced. */
export const indigo: Ramp = {
  '50': 'EEF2FF',
  '100': 'E0E7FF',
  '200': 'C6D2FF',
  '300': 'A3B3FF',
  '400': '7C86FF',
  '500': '615FFF',
  '600': '4F39F6',
  '700': '432DD7',
  '800': '372AAC',
  '900': '312C85',
  '950': '1E1A4D',
};

/** Emerald, the highlight tone: the published translation. */
export const emerald: Ramp = {
  '50': 'ECFDF5',
  '100': 'D0FAE5',
  '200': 'A4F4CF',
  '300': '5EE9B5',
  '400': '00D492',
  '500': '00BC7D',
  '600': '009966',
  '700': '007A55',
  '800': '006045',
  '900': '004F3B',
  '950': '002C22',
};

/** Slate, the cool neutral for scanning aids and context, so grey copy sits
 *  with the blues instead of reading as flat Excel grey. */
export const slate: Ramp = {
  '50': 'F8FAFC',
  '100': 'F1F5F9',
  '200': 'E2E8F0',
  '300': 'CAD5E2',
  '400': '90A1B9',
  '500': '62748E',
  '600': '45556C',
  '700': '314158',
  '800': '1D293D',
  '900': '0F172B',
  '950': '020618',
};

/** Warm stops reserved for the columns a human writes into, for the diff's
 *  deletion mark, and for the one column that has to read as "not this one". */
export const warm = {
  amber50: 'FFFBEB',
  amber300: 'FFD230',
  amber400: 'FFB900',
  amber600: 'E17100',
  amber700: 'BB4D00',
  orange50: 'FFF7ED',
  orange700: 'CA3500',
  red50: 'FEF2F2',
  red700: 'C10007',
} as const;

/** Near-white surface and its stroke. */
export const surface = { fill: slate['50'], line: slate['200'] } as const;

/** The typeface. Excel substitutes if it is absent. It reaches every cell
 *  through the workbook's default font (`newWorkbook`), so only a cell that
 *  departs from the body face - a header, a diff mark - states a font at all. */
export const FONT_FAMILY = 'Aptos';

/** Bare RRGGBB to the AARRGGBB form the cell styles take. */
export function argb(hex: string): string {
  return `FF${hex}`;
}

/** A solid pattern fill in a bare-hex colour. */
export function solidFill(hex: string): Fill {
  return { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(hex) } };
}

/** A thin box border on all four edges - the "you may type here" frame. */
export function boxBorder(hex: string): Border {
  const edge = { style: 'thin', color: { argb: argb(hex) } } as const;
  return { top: edge, bottom: edge, left: edge, right: edge };
}

/** Bold white header text. */
export function headerFont(): Font {
  return { name: FONT_FAMILY, bold: true, color: { argb: 'FFFFFFFF' } };
}

/** Bold dark header text, for a header fill too light to carry white. */
export function headerFontDark(): Font {
  return { name: FONT_FAMILY, bold: true, color: { argb: argb(slate['900']) } };
}

/** The body face, authored as the workbook's default font: what every cell that
 *  names none of its own renders in, empty cells included. */
export const BODY_FONT: Font = { name: FONT_FAMILY, size: 10, color: { argb: argb(slate['900']) } };

/**
 * What a column is for. The colour carries the meaning: cool blues for
 * read-only reference columns, emerald for the authoritative French value,
 * slate neutral for scanning aids and context, warm for the cells a human
 * fills in.
 */
export type ColumnRole =
  | 'identifier'
  | 'source'
  | 'corpus'
  | 'target'
  | 'review'
  | 'diff'
  | 'final'
  | 'rejected'
  | 'comments'
  | 'decision'
  | 'custom'
  | 'passthrough';

export interface RoleStyle {
  readonly headerFill: Fill;
  readonly headerFont: Font;
  /** Body tint, for the few columns that must stand out down the whole sheet. */
  readonly bodyFill?: Fill;
  /** Body box border. Present exactly on the columns a human types into, which
   *  is what makes an empty input cell look like an input cell. */
  readonly bodyBorder?: Border;
}

export const ROLE: Record<ColumnRole, RoleStyle> = {
  // Row identity: the darkest slate neutral, so the key column anchors the
  // left edge without competing with the blue reference columns.
  identifier: { headerFill: solidFill(slate['900']), headerFont: headerFont() },
  // English source: the deepest blue.
  source: { headerFill: solidFill(blue['950']), headerFont: headerFont() },
  // The accepted French corpus a review started from.
  corpus: { headerFill: solidFill(indigo['700']), headerFont: headerFont() },
  // The published French value in the plain export. No body tint: it is most of
  // the sheet, and a fill down every row of the deliverable reads as noise
  // rather than as emphasis.
  target: { headerFill: solidFill(emerald['700']), headerFont: headerFont() },
  // What a review stage produced.
  review: { headerFill: solidFill(indigo['600']), headerFont: headerFont() },
  // Rich-text diff: a scanning aid, so it recedes into slate neutral.
  diff: { headerFill: solidFill(slate['700']), headerFont: headerFont() },
  // The authoritative value at the end of a chain: emerald, tinted down the
  // column so the eye lands on it when the intermediate groups are collapsed.
  final: {
    headerFill: solidFill(emerald['700']),
    headerFont: headerFont(),
    bodyFill: solidFill(emerald['50']),
  },
  // A rendering shown for comparison that must not be adopted. The reference ramps
  // are all cool and all mean "reference", so a column carrying a superseded
  // value would read as one more of them; red is the one signal a reader does
  // not have to be taught, and it is tinted down the body as well as the header
  // because the warning has to hold wherever the eye lands in the column.
  rejected: {
    headerFill: solidFill(warm.red700),
    headerFont: headerFont(),
    bodyFill: solidFill(warm.red50),
  },
  // Free-text reviewer notes.
  comments: {
    headerFill: solidFill(warm.amber700),
    headerFont: headerFont(),
    bodyFill: solidFill(warm.amber50),
    bodyBorder: boxBorder(warm.amber400),
  },
  // Pick-one-from-the-list.
  decision: {
    headerFill: solidFill(warm.orange700),
    headerFont: headerFont(),
    bodyFill: solidFill(warm.orange50),
  },
  // Free-text override.
  custom: {
    headerFill: solidFill(warm.amber600),
    headerFont: headerFont(),
    bodyFill: solidFill(warm.amber50),
    bodyBorder: boxBorder(warm.amber400),
  },
  // Untranslated context carried through from the source.
  passthrough: { headerFill: solidFill(slate['200']), headerFont: headerFontDark() },
};

/**
 * What a role paints over its data rows, or null when it leaves the body alone.
 * Exporters hand this to `styleBlock`, which bounds it to the rows that hold
 * data instead of letting it run to the foot of the sheet.
 */
export function bodyStyle(role: RoleStyle): CellStyle | null {
  if (!role.bodyFill && !role.bodyBorder) return null;
  const style: CellStyle = {};
  if (role.bodyFill) style.fill = role.bodyFill;
  if (role.bodyBorder) style.border = role.bodyBorder;
  return style;
}

/**
 * The workbook-wide palette, handed to `Workbook.setTheme`. It restyles nothing
 * we write (every cell above names its colour outright) - it sets what the
 * *reader* gets: the theme row of Excel's colour picker, and the colour any
 * chart or table style they add on top follows. `dk1`/`lt1` are deliberately
 * left alone so they keep following the viewer's window colours.
 */
export const WORKBOOK_THEME = {
  colors: {
    dk2: blue['950'],
    lt2: surface.fill,
    accent1: indigo['800'],
    accent2: emerald['200'],
    accent3: indigo['500'],
    accent4: emerald['600'],
    accent5: slate['600'],
    accent6: warm.amber600,
    hlink: indigo['800'],
    folHlink: blue['700'],
  },
  fonts: { major: FONT_FAMILY, minor: FONT_FAMILY },
} as const;

/**
 * The look a destination gets on a sheet that holds more than one of them, by
 * the order the targets were named.
 *
 * On a single-destination workbook `ROLE.target` is enough: everything green is
 * the translation and everything blue is the source, and a body tint down what
 * is most of the sheet would read as noise rather than as emphasis. A combined
 * sheet states the same provision three times over (`export-combined.ts`), and
 * there the question a reader asks of a column is not "is this a translation"
 * but "which language is this", which a single green cannot answer. So each
 * destination takes a hue of its own, and takes it in the body as well as the
 * header - a header tells you what a column is only while it is on screen, and
 * these are 70-character columns scrolled a long way down.
 *
 * The source keeps `ROLE.source` and is the one untinted content column, so the
 * three-part rhythm of the sheet reads as itself: white is what was received,
 * and each colour is one destination's answer to it.
 *
 * The order is the palette's, not a language's. Nothing here knows that entry 0
 * is English on the NIS2 NL deliverable, and naming the targets the other way
 * round swaps the colours with them, exactly as it swaps the sheet name and the
 * headers.
 */
export const DESTINATION: readonly RoleStyle[] = [
  // Emerald, the tone `ROLE.target` already gives a published translation.
  {
    headerFill: solidFill(emerald['700']),
    headerFont: headerFont(),
    bodyFill: solidFill(emerald['50']),
  },
  // Indigo. It leans violet at this stop rather than navy, so it
  // separates from the deep blue of the source column beside it.
  {
    headerFill: solidFill(indigo['700']),
    headerFont: headerFont(),
    bodyFill: solidFill(indigo['50']),
  },
  // Slate neutral, for a third destination. No corpus here has one yet; a
  // fourth is refused rather than given a colour already in use.
  {
    headerFill: solidFill(slate['700']),
    headerFont: headerFont(),
    bodyFill: solidFill(slate['100']),
  },
];
