import { compositionOf } from '../poster/compositions/index.ts';
import { controlsOf, type ParamValues } from '../poster/compositions/kit.ts';
import pairings from '../type/pairings.json';
import { releaseOrder, withoutOwnColors } from './colors.ts';
import {
  type Art,
  DEFAULT_PALETTE,
  DEFAULT_TYPE,
  EDITION,
  type Edition,
  type Layout,
  type PaletteSettings,
  type Param,
  type PosterDoc,
  type TextElement,
  type TextStyle,
  type Voice,
} from './document.ts';
import { patch } from './edit.ts';
import { DocError, dictionary, list, num, type Read, record, shape, text } from './read.ts';
import {
  readEdition,
  readLayout,
  readMethod,
  readName,
  readPalette,
  readPaper,
  readParams,
  readStyle,
  readType,
} from './validate.ts';

/** What a preset can change. Each part can be applied, or left alone, by itself. */
export const PARTS = ['art', 'color', 'type', 'layout'] as const;
export type Part = (typeof PARTS)[number];
export const PART_LABELS: Record<Part, string> = {
  ...{ art: 'Artwork', color: 'Colors', type: 'Type', layout: 'Layout' },
};

export interface PresetParts {
  /** The edition it was made in, which says what it leaves unsaid. */
  edition: Edition;
  art?: { composition: string; method: Art['method']; params: Readonly<Record<string, Param>> };
  /** Colors locked by hand belong to one film, so they are not part of it. */
  color?: { paper: string; palette: PaletteSettings };
  /** `styles` are what the built-in texts have of their own, by source. */
  type?: PosterDoc['type'] & { styles: Readonly<Record<string, Partial<TextStyle>>> };
  layout?: Layout;
}
export interface Preset {
  id: string;
  name: string;
  /** A few words for the curated ones. */
  note?: string;
  parts: PresetParts;
}

const isField = (element: PosterDoc['elements'][number]): element is TextElement =>
  // Copies of a text have its source as well, but a style of their own.
  element.kind === 'text' && element.source !== 'free' && element.id === element.source;

/** The design of a document as a preset, or only some parts of it. */
export function partsOf(doc: PosterDoc, parts: readonly Part[] = PARTS): PresetParts {
  const { art, palette, paper, type, layout } = doc;
  const { composition, method } = art;
  const styles = Object.fromEntries(
    doc.elements
      .filter(isField)
      .filter(({ style }) => Object.keys(style).length > 0)
      .map(({ source, style }) => [source, style]),
  );
  const all: Omit<Required<PresetParts>, 'edition'> = {
    art: { composition, method, params: art.params[composition] ?? {} },
    color: { paper, palette: withoutOwnColors(palette) },
    type: { ...type, styles },
    layout,
  };
  const chosen = Object.fromEntries(parts.map((part) => [part, all[part]]));
  return { edition: doc.edition, ...chosen };
}

/**
 * The settings of an artwork for a document of another edition: what they leave unsaid is written
 * down where the two editions differ about it.
 */
function translated(composition: string, params: ParamValues, from: Edition, to: Edition) {
  if (from === to) return params;
  const artwork = compositionOf(composition);
  const usual = controlsOf(artwork, to);
  const unsaid = controlsOf(artwork, from).filter(
    ({ id, value }, i) => params[id] === undefined && value !== usual[i]?.value,
  );
  if (unsaid.length === 0) return params;
  return { ...params, ...Object.fromEntries(unsaid.map(({ id, value }) => [id, value])) };
}

/**
 * Puts parts of a preset into a document. Words, film, format and everything that was placed by hand
 * stay as they are. Only a complete design brings its edition along: with less, texts or layout
 * would move although nobody asked for that.
 */
export function applyParts(
  doc: PosterDoc,
  preset: PresetParts,
  parts: readonly Part[] = PARTS,
): PosterDoc {
  const has = (part: Part) => parts.includes(part);
  const isWhole = PARTS.every((part) => preset[part] && has(part));
  const edition = isWhole ? preset.edition : doc.edition;
  let next = patch(doc, { edition });
  if (preset.art && has('art')) {
    const { composition, method, params } = preset.art;
    const all = {
      ...doc.art.params,
      [composition]: translated(composition, params, preset.edition, edition),
    };
    next = patch(next, { art: { composition, method, params: all } });
  }
  if (preset.color && has('color')) {
    const { paper, palette } = preset.color;
    // Colors that were set by hand stay. An order of one's own gives way to the one of the preset.
    const kept = { ...releaseOrder(doc.palette), order: withoutOwnColors(palette).order };
    next = patch(next, { paper, palette: { ...palette, ...kept } });
  }
  if (preset.type && has('type')) {
    const { display, text: small, styles } = preset.type;
    const elements = next.elements.map((element) =>
      isField(element) ? patch(element, { style: styles[element.source] ?? {} }) : element,
    );
    next = patch(next, { type: { display, text: small }, elements });
  }
  if (preset.layout && has('layout')) next = patch(next, { layout: preset.layout });
  return next;
}

/** Whether two values say the same. What is `undefined` counts as not there, and order as nothing. */
function isSame(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const [one, other] = [a, b] as Record<string, unknown>[];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) =>
    isSame(one?.[key], other?.[key]),
  );
}

/** Whether a design is as this preset makes it: taking it over once more would change nothing. */
export const isInUse = (doc: PosterDoc, preset: PresetParts): boolean =>
  isSame(applyParts(doc, preset), doc);

/* Files */

export const PRESET_TYPE = 'frameprint-presets';
const MAX_PRESETS = 200;

const readParts: Read<PresetParts> = (value, path) => {
  const source = record(value, path);
  const parts: PresetParts = { edition: readEdition(source.edition, `${path}.edition`) };
  if (source.art !== undefined) {
    parts.art = shape<NonNullable<PresetParts['art']>>({
      ...{ composition: readName, method: readMethod, params: readParams },
    })(source.art, `${path}.art`);
  }
  if (source.color !== undefined) {
    parts.color = shape<NonNullable<PresetParts['color']>>({
      ...{ paper: readPaper, palette: readPalette },
    })(source.color, `${path}.color`);
  }
  if (source.type !== undefined) {
    const { styles } = record(source.type, `${path}.type`);
    parts.type = {
      ...readType(source.type, `${path}.type`),
      styles: dictionary(/^[a-z]+$/i, readStyle, 20)(styles, `${path}.type.styles`),
    };
  }
  if (source.layout !== undefined) parts.layout = readLayout(source.layout, `${path}.layout`);
  if (!PARTS.some((part) => parts[part])) throw new DocError(path, 'has no design in it.');
  return parts;
};

export const readPresetContent: Read<Omit<Preset, 'id' | 'note'>> = (value, path) => {
  const source = record(value, path);
  const name = text(100)(source.name, `${path}.name`).trim() || 'Preset';
  return { name, parts: readParts(source.parts, `${path}.parts`) };
};

export const presetFile = (presets: readonly Preset[]): Blob =>
  new Blob(
    [
      JSON.stringify(
        {
          ...{ type: PRESET_TYPE, version: 1 },
          presets: presets.map(({ name, parts }) => ({ name, parts })),
        },
        null,
        2,
      ),
    ],
    { type: 'application/json' },
  );

export function readPresetFile(source: string): Omit<Preset, 'id' | 'note'>[] {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new DocError('', 'is damaged or has no Frameprint presets.');
  }
  const fields = record(value, '');
  if (fields.type !== PRESET_TYPE) throw new DocError('', 'has no Frameprint presets.');
  if (num(1, 1e6)(fields.version, 'version') > 1) {
    throw new DocError(
      '',
      'was made with a newer version of Frameprint. Reload the page to update.',
    );
  }
  return list(readPresetContent, MAX_PRESETS)(fields.presets, 'presets');
}

/* Pairings */

interface PairingVoice {
  slug: string;
  weight: number;
  axes: Record<string, number>;
  case?: string;
  tracking?: number;
}
export interface Pairing {
  id: string;
  name: string;
  note: string;
  type: PosterDoc['type'];
}
const voiceOf = (base: Voice, { slug, weight, axes, ...own }: PairingVoice): Voice => ({
  ...{ ...base, font: slug, weight, axes, italic: false },
  case: (own.case as Voice['case'] | undefined) ?? 'as-typed',
  tracking: own.tracking ?? 0,
});
export const PAIRINGS: readonly Pairing[] = [
  {
    ...{ id: 'house', name: 'House Style', type: DEFAULT_TYPE },
    note: 'One family in two widths. Plain, exact, and never in the way of the picture.',
  },
  ...(
    pairings as {
      id: string;
      name: string;
      note: string;
      display: PairingVoice;
      text: PairingVoice;
    }[]
  ).map(({ id, name, note, display, text: small }) => ({
    ...{ id, name, note },
    type: {
      display: voiceOf(DEFAULT_TYPE.display, display),
      text: voiceOf(DEFAULT_TYPE.text, small),
    },
  })),
];
const pairing = (id: string) =>
  (PAIRINGS.find((p) => p.id === id) ?? (PAIRINGS[0] as Pairing)).type;

/** The usual settings for the font that a voice has now: those of its pairing if there is one. */
export function usualVoice(type: PosterDoc['type'], role: 'display' | 'text'): Voice {
  const { font } = type[role];
  const known = PAIRINGS.filter((pairing) => pairing.type[role].font === font);
  const other = role === 'display' ? 'text' : 'display';
  const same = known.find((pairing) => pairing.type[other].font === type[other].font);
  return (same ?? known[0])?.type[role] ?? DEFAULT_TYPE[role];
}

/* Curated looks */

type Styles = NonNullable<PresetParts['type']>['styles'];
/** What a look is made of first of all, so that a library can be searched by it. */
export const FAMILIES = ['Color', 'Pictures', 'Pattern', 'Type'] as const;
export type Family = (typeof FAMILIES)[number];
export interface Look extends Preset {
  note: string;
  family: Family;
}

interface LookSource {
  id: string;
  name: string;
  family: Family;
  note: string;
  art: [composition: string, params?: Record<string, Param>, method?: Art['method']];
  paper: string;
  palette?: Partial<PaletteSettings>;
  pairing: string;
  styles?: Styles;
  layout: [scheme: string, change?: Partial<Layout>];
}

const PLAIN_LAYOUT: Omit<Layout, 'scheme'> = {
  ...{ margin: 0.05, gap: 0.04, artShare: 0.8, fullBleed: true, labels: true, facts: 'short' },
};

const look = ({ layout: [scheme, change], ...source }: LookSource): Look => {
  const { id, name, note, family } = source;
  const [composition, params = {}, method = 'vivid'] = source.art;
  return {
    ...{ id, name, note, family },
    parts: {
      edition: EDITION,
      art: { composition, method, params },
      color: { paper: source.paper, palette: { ...DEFAULT_PALETTE, ...source.palette } },
      type: { ...pairing(source.pairing), styles: source.styles ?? {} },
      layout: { ...PLAIN_LAYOUT, scheme, ...change },
    },
  };
};

/** Complete designs. Each one has its own idea of what the film is about. */
export const LOOKS: readonly Look[] = [
  look({
    ...{ id: 'sediment', name: 'Sediment', family: 'Color', pairing: 'house' },
    note: 'The film settles into layers of its colors',
    ...{ art: ['strata'], paper: '#f4f3ee', layout: ['foot'] },
  }),
  look({
    ...{ id: 'double-exposure', name: 'Double Exposure', family: 'Pictures', pairing: 'nerve' },
    note: 'Three moments melted into one picture',
    ...{ art: ['dissolve'], paper: '#0f0f10', layout: ['headline'] },
  }),
  look({
    ...{ id: 'midnight-screening', name: 'Midnight Screening', family: 'Color' },
    note: 'Every moment a stripe, over near black',
    ...{ art: ['barcode', { weight: 'change' }], paper: 'film-dark' },
    ...{ pairing: 'night-edition', layout: ['headline'] },
  }),
  look({
    ...{ id: 'nautilus', name: 'Nautilus', family: 'Pattern', pairing: 'house' },
    note: 'A shell that grows with the film',
    ...{ art: ['coil'], paper: '#f4f2ec', layout: ['spine'] },
  }),
  look({
    ...{ id: 'front-row', name: 'Front Row', family: 'Pictures', pairing: 'one-sheet' },
    note: 'One frame, large, under a tall title',
    ...{ art: ['hero', { strip: 0.08 }], paper: '#f4f3ee', layout: ['headline', { gap: 0.03 }] },
  }),
  look({
    ...{ id: 'swiss-diagonal', name: 'Swiss Diagonal', family: 'Pattern', pairing: 'house' },
    note: 'Scenes as bars across the sheet',
    ...{ art: ['slant'], paper: '#ffffff', layout: ['foot'] },
  }),
  look({
    ...{ id: 'marquee', name: 'Marquee', family: 'Type', pairing: 'left-bank' },
    note: 'The title is a window onto the film',
    ...{ art: ['lettering', { fill: 'colors' }], paper: 'film-dark' },
    layout: ['foot', { artShare: 0.9 }],
  }),
  look({
    ...{ id: 'long-exposure', name: 'Long Exposure', family: 'Color', pairing: 'photo-finish' },
    note: 'From the darkest to the lightest tone',
    ...{ art: ['exposure'], paper: '#101113', layout: ['headline'] },
  }),
  look({
    ...{ id: 'cutting-room', name: 'Cutting Room', family: 'Pictures', pairing: 'repertory' },
    note: 'The editor’s contact sheet, times and all',
    ...{ art: ['contact', { times: true }], paper: '#1b1b1c' },
    layout: ['foot', { artShare: 0.84 }],
  }),
  look({
    ...{ id: 'premiere', name: 'Premiere', family: 'Pictures', pairing: 'grand-affair' },
    note: 'One color, one small picture, a lot of air',
    ...{ art: ['field', { shape: 'disc', size: 0.5 }], paper: 'film-light', layout: ['centered'] },
  }),
  look({
    ...{ id: 'growth', name: 'Growth Rings', family: 'Pattern', pairing: 'candlelight' },
    note: 'The first frame at the core, the last outside',
    ...{ art: ['rings', { core: 0.04 }], paper: '#f4f3ee' },
    layout: ['centered', { artShare: 0.74 }],
  }),
  look({
    ...{ id: 'homage', name: 'Homage', family: 'Color', pairing: 'odd-sunday' },
    note: 'Every moment as nested squares of color',
    ...{ art: ['squares'], paper: '#efe9dc', layout: ['foot'] },
  }),
  look({
    ...{ id: 'blinds', name: 'Blinds', family: 'Pictures', pairing: 'nerve' },
    note: 'The film seen through its slats',
    ...{ art: ['slivers'], paper: '#f4f2ec', layout: ['foot'] },
  }),
  look({
    ...{ id: 'departures', name: 'Departures', family: 'Type', pairing: 'last-train' },
    note: 'A timetable of when each scene leaves',
    ...{ art: ['timecodes', { scenes: 10 }], paper: '#1b1b1c', layout: ['side'] },
  }),
  look({
    ...{ id: 'swiss', name: 'Grid System', family: 'Pictures', pairing: 'house' },
    note: 'Pictures and colors on a strict grid',
    ...{ art: ['modules', { columns: 4, empty: 0, layout: 7 }], paper: '#ffffff' },
    layout: ['side'],
  }),
  look({
    ...{ id: 'observatory', name: 'Observatory', family: 'Pattern', pairing: 'orbit' },
    note: 'Scenes as bodies, lit where their light was',
    ...{ art: ['planets', { scenes: 14 }], paper: '#0f1216', layout: ['foot', { artShare: 0.82 }] },
  }),
  look({
    ...{ id: 'weatherman', name: 'Pressure Map', family: 'Pattern', pairing: 'repertory' },
    note: 'Light drawn like weather, highs and lows',
    ...{ art: ['contours', { style: 'fill', levels: 9 }], paper: '#f4f3ee', layout: ['corner'] },
  }),
  look({
    ...{ id: 'arcade', name: 'Arcade', family: 'Pattern', pairing: 'picture-palace' },
    note: 'A gate for every scene of the film',
    ...{ art: ['arches', { rows: 2, scenes: 7 }], paper: 'film-light', layout: ['foot'] },
  }),
  look({
    ...{ id: 'loom', name: 'Loom', family: 'Pattern', pairing: 'hothouse' },
    note: 'The film crossed with itself',
    ...{ art: ['weave', { threads: 18, pattern: 'twill', gap: 0.08 }], paper: '#efe9dc' },
    layout: ['spine'],
  }),
  look({
    ...{ id: 'three-acts', name: 'Three Acts', family: 'Pictures', pairing: 'old-woods' },
    note: 'Beginning, middle and end',
    ...{ art: ['triptych', { count: 3, gap: 0.01 }], paper: 'film-dark' },
    layout: ['foot', { artShare: 0.8 }],
  }),
  look({
    ...{ id: 'hill-country', name: 'Hill Country', family: 'Pattern', pairing: 'dust' },
    note: 'The light of each frame as a ridge',
    ...{ art: ['ridges', { lines: 44, height: 5 }], paper: '#1b1b1c', layout: ['foot'] },
  }),
  look({
    ...{ id: 'lab-report', name: 'Lab Report', family: 'Color', pairing: 'orbit' },
    note: 'The palette as chips, with their values',
    ...{ art: ['palette', { size: 'share' }], paper: '#ffffff', layout: ['foot'] },
  }),
];
