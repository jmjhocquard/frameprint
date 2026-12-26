import type { Method } from '../core/color.ts';
import { DEFAULT_SELECTION, type Selection } from '../core/selection.ts';
import type { Format } from './format.ts';

export const DOC_VERSION = 2;

/**
 * How a poster is drawn where the document does not say it: usual settings of artworks, the picture
 * that is chosen, sizes of type, and layouts. Posters of version 2.0 are of the first edition and
 * keep it, so an update never changes them. New ones are of the latest.
 */
export type Edition = 1 | 2;
export const EDITION = 2;

/** Parts of the sheet, 0 to 1: `x` and `w` of its width, `y` and `h` of its height. */
export interface Place {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the user says about the film. Nothing is looked up, and empty fields take no room. */
export const FIELDS = [
  'title',
  'originalTitle',
  'subtitle',
  'director',
  'cinematographer',
  'year',
  'runtime',
  'country',
  'credits',
  'notes',
] as const;
export type Field = (typeof FIELDS)[number];
export type FilmFields = Record<Field, string>;

export type Align = 'left' | 'center' | 'right';
export type Case = 'as-typed' | 'upper' | 'lower' | 'title';

export interface TextStyle {
  /** The slug of a bundled font, or `local:` and the id of an imported one. */
  font: string;
  weight: number;
  italic: boolean;
  /** Values for variable axes other than the weight, by tag. */
  axes: Readonly<Record<string, number>>;
  /** As a part of the short side of the sheet. `null` is as large as fits its box. */
  size: number | null;
  /** Extra space between letters, in thousandths of the type size. */
  tracking: number;
  /** Distance between two lines as a multiple of the type size. */
  leading: number;
  align: Align;
  case: Case;
  /** Whether lines break by themselves at the edge of the box. */
  wrap: boolean;
  /** Letters stacked on their side, reading up or down the sheet. */
  turn: 'none' | 'up' | 'down';
  /** A hex value, or `ink` for whichever reads best on the paper, or `quiet` for a softer one. */
  color: string;
}

interface Common {
  id: string;
  visible: boolean;
  locked: boolean;
  /** `null` while the layout places the element; its own place once it was moved by hand. */
  place: Place | null;
  /** Clockwise, in degrees, around the middle. */
  rotation: number;
  opacity: number;
}

export type ArtElement = Common & { kind: 'art' };
export type TextElement = Common & {
  kind: 'text';
  /** Which of the film's fields it shows, `facts` for what was measured, or `free` text. */
  source: Field | 'facts' | 'free';
  /** The words of a `free` text. */
  text: string;
  /** Only what differs from the style that the layout gives it. */
  style: Partial<TextStyle>;
};
export type PictureElement = Common & {
  kind: 'picture';
  /** The moment of the film it shows. */
  time: number;
  /** Which part stays in view when the picture is cropped, 0 to 1. */
  focus: readonly [x: number, y: number];
  zoom: number;
};
export type SwatchElement = Common & {
  kind: 'swatches';
  direction: 'across' | 'down';
  labels: boolean;
};
export type FigureElement = Common & {
  kind: 'figure';
  figure: 'rule' | 'block' | 'disc' | 'frame';
  color: string;
  /** Thickness of a rule or a frame, as a part of the short side. */
  stroke: number;
};
export type Element = ArtElement | TextElement | PictureElement | SwatchElement | FigureElement;

/** How the colors of the film are turned into the palette that compositions draw with. */
export interface PaletteSettings {
  size: number;
  /** How much a colorful area counts beside a gray one: 1 is by area alone. */
  hueWeight: number;
  /** The same for light areas beside dark ones: 0 is by area alone, below it dark ones win. */
  lightWeight: number;
  /** Added to the lightness, and multiplied with the chroma, of every color. */
  lightness: number;
  saturation: number;
  /** Stretches the range of light around its middle; 1 leaves it. */
  contrast: number;
  /** Colors closer than this in OKLab are merged. */
  merge: number;
  skipDark: boolean;
  skipLight: boolean;
  order: 'light' | 'hue' | 'share' | 'time' | 'custom';
  /** Colors set by hand. `null` in a place means that the film decides. */
  fixed: readonly (string | null)[];
  /** Places in `fixed` that only keep an order of one's own. Their colors still follow the tone. */
  arranged: readonly number[];
  /** Whether single-color compositions use the nearest palette color instead of the measured one. */
  snap: boolean;
  /** Another number gives another, equally fair choice of colors from the same film. */
  variant: number;
}

export type Param = number | string | boolean;

export interface Art {
  composition: string;
  method: Method;
  /** Settings by composition, so that going back to one finds it as it was left. */
  params: Readonly<Record<string, Readonly<Record<string, Param>>>>;
}

export interface Layout {
  scheme: string;
  /** The outer margin and the space between parts, as parts of the short side. */
  margin: number;
  gap: number;
  /** How much of the sheet the picture takes, where the scheme leaves a choice. */
  artShare: number;
  /** Whether the picture runs to the edges where the scheme allows it. */
  fullBleed: boolean;
  /** Whether names and facts say what they are, as in `Director`. */
  labels: boolean;
  /** What the small print says: only the running time, or also what was measured and how. */
  facts: 'short' | 'full';
}

/** How the letters of one voice of the poster look, wherever an element does not say otherwise. */
export type Voice = Pick<
  TextStyle,
  'font' | 'weight' | 'italic' | 'axes' | 'tracking' | 'leading' | 'case'
>;

/** Everything a user designs, and nothing else. The film itself is kept apart from it. */
export interface PosterDoc {
  version: typeof DOC_VERSION;
  edition: Edition;
  format: Format;
  /** A hex value, or one of the papers mixed from the film. */
  paper: string;
  selection: Selection;
  palette: PaletteSettings;
  art: Art;
  layout: Layout;
  /** The title is set in `display`, everything else in `text`. */
  type: { display: Voice; text: Voice };
  fields: FilmFields;
  /** From the back to the front. There is always exactly one `art`. */
  elements: readonly Element[];
}

const common = { visible: true, locked: false, place: null, rotation: 0, opacity: 1 } as const;

export const artElement = (): ArtElement => ({ ...common, id: 'art', kind: 'art' });
export const fieldElement = (source: Field | 'facts'): TextElement => ({
  ...common,
  ...{ id: source, kind: 'text', source, text: '', style: {} },
});

export const DEFAULT_PALETTE: PaletteSettings = {
  size: 8,
  hueWeight: 2.5,
  lightWeight: 0,
  lightness: 0,
  saturation: 1,
  contrast: 1,
  merge: 0.045,
  skipDark: false,
  skipLight: false,
  order: 'light',
  fixed: [],
  arranged: [],
  snap: false,
  variant: 0,
};

const voice = {
  weight: 400,
  italic: false,
  axes: {},
  tracking: 0,
  leading: 1,
  case: 'as-typed',
} as const;
export const DEFAULT_TYPE: PosterDoc['type'] = {
  display: { ...voice, font: 'archivo', weight: 700, tracking: -10, leading: 0.98 },
  text: { ...voice, font: 'archivo', axes: { wdth: 88 }, leading: 1.28 },
};

export const emptyFields = (): FilmFields =>
  Object.fromEntries(FIELDS.map((field) => [field, ''])) as FilmFields;

export const defaultDoc = (title = ''): PosterDoc => ({
  version: DOC_VERSION,
  edition: EDITION,
  format: { width: 500, height: 700, unit: 'mm', dpi: 300, bleed: 0 },
  paper: '#f4f3ee',
  selection: DEFAULT_SELECTION,
  palette: DEFAULT_PALETTE,
  art: { composition: 'strata', method: 'vivid', params: {} },
  layout: {
    ...{ scheme: 'foot', margin: 0.05, gap: 0.04, artShare: 0.8, fullBleed: true, labels: true },
    facts: 'short',
  },
  type: DEFAULT_TYPE,
  fields: { ...emptyFields(), title },
  elements: [artElement(), ...FIELDS.map(fieldElement), fieldElement('facts')],
});
