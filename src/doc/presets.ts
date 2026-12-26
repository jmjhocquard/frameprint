import { compositionOf } from '../poster/compositions/index.ts';
import { controlsOf, type ParamValues } from '../poster/compositions/kit.ts';
import pairings from '../type/pairings.json';
import { releaseOrder } from './colors.ts';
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
  /** One sentence for the curated ones. */
  note?: string;
  parts: PresetParts;
}

const isField = (element: PosterDoc['elements'][number]): element is TextElement =>
  // Copies of a text have its source as well, but a style of their own.
  element.kind === 'text' && element.source !== 'free' && element.id === element.source;

/** An order of one's own belongs to the colors of one film. */
const orderOf = ({ order }: PaletteSettings) => (order === 'custom' ? 'light' : order);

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
    color: { paper, palette: { ...palette, fixed: [], arranged: [], order: orderOf(palette) } },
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
    const kept = { ...releaseOrder(doc.palette), order: orderOf(palette) };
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
interface LookSource {
  id: string;
  name: string;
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

const look = ({ id, name, note, layout: [scheme, change], ...source }: LookSource): Preset => {
  const [composition, params = {}, method = 'vivid'] = source.art;
  return {
    ...{ id, name, note },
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
export const LOOKS: readonly Preset[] = [
  look({
    ...{ id: 'sediment', name: 'Sediment', art: ['strata'], paper: '#f4f3ee', pairing: 'house' },
    note: 'The film settles into layers of its own colors.',
    layout: ['foot'],
  }),
  look({
    ...{ id: 'midnight-screening', name: 'Midnight Screening', pairing: 'night-edition' },
    note: 'Every moment a stripe, edge to edge, over near black.',
    ...{ art: ['barcode', { weight: 'change' }], paper: 'film-dark', layout: ['headline'] },
  }),
  look({
    ...{ id: 'cutting-room', name: 'Cutting Room', pairing: 'repertory', paper: '#1b1b1c' },
    note: 'The contact sheet from the editor’s wall, times and all.',
    ...{ art: ['contact', { times: true }], layout: ['foot', { artShare: 0.84 }] },
  }),
  look({
    ...{ id: 'front-row', name: 'Front Row', pairing: 'one-sheet', paper: '#f4f3ee' },
    note: 'One frame, as large as it goes, with a tall title.',
    ...{ art: ['hero', { strip: 0.08 }], layout: ['headline', { gap: 0.03 }] },
  }),
  look({
    ...{ id: 'marquee', name: 'Marquee', pairing: 'left-bank', paper: 'film-dark' },
    note: 'The title is the window. Behind it runs the film.',
    ...{ art: ['lettering', { fill: 'colors' }], layout: ['foot', { artShare: 0.9 }] },
  }),
  look({
    ...{ id: 'premiere', name: 'Premiere', pairing: 'grand-affair', paper: 'film-light' },
    note: 'One strong color, one small picture, a lot of air.',
    ...{ art: ['field', { shape: 'disc', size: 0.5 }], layout: ['centered'] },
  }),
  look({
    ...{ id: 'growth', name: 'Growth Rings', pairing: 'candlelight', paper: '#f4f3ee' },
    note: 'From the first frame at the core to the last at the rim.',
    ...{ art: ['rings', { core: 0.04 }], layout: ['centered', { artShare: 0.74 }] },
  }),
  look({
    ...{ id: 'observatory', name: 'Observatory', pairing: 'orbit', paper: '#0f1216' },
    note: 'Scenes as bodies, large if they are long, lit where their light was.',
    ...{ art: ['planets', { scenes: 14 }], layout: ['foot', { artShare: 0.82 }] },
  }),
  look({
    ...{ id: 'departures', name: 'Departures', pairing: 'last-train', paper: '#1b1b1c' },
    note: 'A timetable of the film: when each scene leaves, in its colors.',
    ...{ art: ['timecodes', { scenes: 10 }], layout: ['side'] },
  }),
  look({
    ...{ id: 'swiss', name: 'Grid System', pairing: 'house', paper: '#ffffff' },
    note: 'Pictures and colors on a strict grid, with room to breathe.',
    ...{ art: ['modules', { columns: 4, empty: 0.2, layout: 7 }], layout: ['side'] },
  }),
  look({
    ...{ id: 'weatherman', name: 'Pressure Map', pairing: 'cold-boot', paper: '#f4f3ee' },
    note: 'Light drawn like weather, with its highs and lows.',
    ...{ art: ['contours', { style: 'line', levels: 14 }], layout: ['corner'] },
  }),
  look({
    ...{ id: 'arcade', name: 'Arcade', pairing: 'picture-palace', paper: 'film-light' },
    note: 'A gate for every scene, like the front of an old cinema.',
    ...{ art: ['arches', { rows: 2, scenes: 7 }], layout: ['foot'] },
  }),
  look({
    ...{ id: 'loom', name: 'Loom', pairing: 'hothouse', paper: '#efe9dc' },
    note: 'The film crossed with itself, thread by thread.',
    ...{ art: ['weave', { threads: 28, pattern: 'twill' }], layout: ['spine'] },
  }),
  look({
    ...{ id: 'three-acts', name: 'Three Acts', pairing: 'old-woods', paper: 'film-dark' },
    note: 'Beginning, middle and end, one picture each.',
    ...{ art: ['triptych', { count: 3, gap: 0.01 }], layout: ['foot', { artShare: 0.86 }] },
  }),
  look({
    ...{ id: 'hill-country', name: 'Hill Country', pairing: 'dust', paper: '#1b1b1c' },
    note: 'The light of each frame as a ridge, the last ones nearest.',
    ...{ art: ['ridges', { lines: 44, height: 5 }], layout: ['foot'] },
  }),
  look({
    ...{ id: 'lab-report', name: 'Lab Report', pairing: 'fever', paper: '#ffffff' },
    note: 'The palette as chips with their values, over the film they came from.',
    ...{ art: ['palette', { size: 'share' }], layout: ['foot'] },
  }),
];
