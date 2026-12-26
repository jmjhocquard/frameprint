import { METHODS, type Method } from '../core/color.ts';
import type { Selection } from '../core/selection.ts';
import {
  type Art,
  DOC_VERSION,
  defaultDoc,
  EDITION,
  type Edition,
  type Element,
  emptyFields,
  FIELDS,
  type FilmFields,
  type Param,
  type Place,
  type PosterDoc,
  type TextStyle,
  type Voice,
} from './document.ts';
import { FIRST_DESIGN, FIRST_SELECTION } from './first.ts';
import { DPI, formatProblem, MAX_BLEED, type Unit } from './format.ts';
import {
  bool,
  DocError,
  dictionary,
  type Fields,
  list,
  num,
  oneOf,
  orNull,
  orUsual,
  partial,
  pattern,
  type Read,
  record,
  shape,
  text,
} from './read.ts';

export { DocError } from './read.ts';

/** Limits on files that are opened, which may be damaged or made to do harm. */
export const LIMITS = { elements: 200, text: 4000, times: 1000, fixed: 24, params: 40 } as const;

const HEX = /^#[0-9a-f]{6}$/i;
const hex = pattern(HEX, 'a color such as #1b1b1c');
const name = pattern(/^[a-z0-9][a-z0-9-]{0,63}$/i, 'a valid name');
const color = pattern(/^(#[0-9a-f]{6}|ink|quiet)$/i, 'a color');
const time = num(0, 1e6);
const share = num(0, 1);

const place = shape<Place>({ x: num(-2, 3), y: num(-2, 3), w: num(0.001, 4), h: num(0.001, 4) });

const styleFields: { [K in keyof TextStyle]-?: Read<TextStyle[K]> } = {
  font: pattern(/^(local:)?[a-z0-9][a-z0-9-]{0,63}$/i, 'the name of a font'),
  weight: num(1, 1000),
  italic: bool,
  axes: dictionary(/^[A-Za-z][A-Za-z0-9]{3}$/, num(-10_000, 10_000), 16),
  size: orNull(num(0.002, 1.5)),
  tracking: num(-200, 1000),
  leading: num(0.5, 4),
  align: oneOf('left', 'center', 'right'),
  case: oneOf('as-typed', 'upper', 'lower', 'title'),
  wrap: bool,
  turn: oneOf('none', 'up', 'down'),
  color,
};

const voice = shape<Voice>({
  font: styleFields.font,
  weight: styleFields.weight,
  italic: styleFields.italic,
  axes: styleFields.axes,
  tracking: styleFields.tracking,
  leading: styleFields.leading,
  case: styleFields.case,
});

const commonFields = {
  id: name,
  visible: bool,
  locked: bool,
  place: orNull(place),
  rotation: num(-360, 360),
  opacity: share,
};
const element: Read<Element> = (value, path) => {
  const kind = oneOf(
    'art',
    'text',
    'picture',
    'swatches',
    'figure',
  )(record(value, path).kind, `${path}.kind`);
  const as = <K extends Element['kind']>(k: K) => ({ ...commonFields, kind: oneOf(k) });
  switch (kind) {
    case 'art':
      return shape<Extract<Element, { kind: 'art' }>>(as('art'))(value, path);
    case 'text':
      return shape<Extract<Element, { kind: 'text' }>>({
        ...as('text'),
        source: oneOf(...FIELDS, 'facts', 'free'),
        text: text(LIMITS.text),
        style: partial<TextStyle>(styleFields),
      })(value, path);
    case 'picture':
      return shape<Extract<Element, { kind: 'picture' }>>({
        ...as('picture'),
        time,
        focus: (v, p) => {
          const [x, y] = list(share, 2)(v, p);
          return [x ?? 0.5, y ?? 0.5] as const;
        },
        zoom: num(1, 20),
      })(value, path);
    case 'swatches':
      return shape<Extract<Element, { kind: 'swatches' }>>({
        ...as('swatches'),
        direction: oneOf('across', 'down'),
        labels: bool,
      })(value, path);
    case 'figure':
      return shape<Extract<Element, { kind: 'figure' }>>({
        ...as('figure'),
        figure: oneOf('rule', 'block', 'disc', 'frame'),
        color,
        stroke: num(0, 0.5),
      })(value, path);
  }
};

const pair: Read<readonly [number, number]> = (value, path) => {
  const both = list(time, 2)(value, path);
  if (both.length !== 2) throw new DocError(path, 'does not have two entries.');
  return both as [number, number];
};
const selection = shape<Selection>({
  mode: oneOf('even', 'scenes', 'change', 'color', 'manual'),
  count: (value, path) => Math.round(num(1, 240)(value, path)),
  from: orNull(time),
  to: orNull(time),
  skipDark: bool,
  skipFlat: bool,
  skipRepeats: bool,
  // Posters from before these rules were there do not change because of them.
  skipCredits: orUsual(bool, FIRST_SELECTION.skipCredits),
  least: orUsual((value, path) => Math.round(num(0, 240)(value, path)), FIRST_SELECTION.least),
  excluded: list(time, LIMITS.times),
  included: list(time, LIMITS.times),
  replaced: list(pair, LIMITS.times),
  order: orNull(list(time, LIMITS.times)),
});

const param: Read<Param> = (value, path) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return num(-1e6, 1e6)(value, path);
  return text(64)(value, path);
};

const NEWER = 'was made with a newer version of Frameprint. Reload the page to update.';

/** Whatever was stored without an edition is older than the second one. */
export const readEdition: Read<Edition> = orUsual((value, path) => {
  const edition = num(1, 1e6)(value, path);
  if (edition > EDITION) throw new DocError('', NEWER);
  return edition === EDITION ? EDITION : 1;
}, 1);

/** The parts of a document that presets can hold by themselves. */
export const readFormat: Read<PosterDoc['format']> = (value, path) => {
  const format = shape<PosterDoc['format']>({
    width: num(0.01, 1e5),
    height: num(0.01, 1e5),
    unit: oneOf<Unit>('px', 'mm', 'in'),
    dpi: num(DPI.min, DPI.max),
    bleed: num(0, MAX_BLEED),
  })(value, path);
  const problem = formatProblem(format);
  if (problem) throw new DocError(path, `cannot be used. ${problem}`);
  return format;
};
export const readPaper = pattern(/^(#[0-9a-f]{6}|film-light|film-dark)$/i, 'a paper');
export const readPalette = shape<PosterDoc['palette']>({
  size: (value, path) => Math.round(num(2, 16)(value, path)),
  hueWeight: num(1, 6),
  lightWeight: orUsual(num(-1, 1), 0),
  lightness: num(-0.5, 0.5),
  saturation: num(0, 3),
  contrast: num(0.2, 3),
  merge: num(0, 0.3),
  skipDark: bool,
  skipLight: bool,
  order: oneOf('light', 'hue', 'share', 'time', 'custom'),
  fixed: list(orNull(hex), LIMITS.fixed),
  arranged: orUsual(
    list((value, path) => Math.round(num(0, LIMITS.fixed - 1)(value, path)), LIMITS.fixed),
    [],
  ),
  snap: bool,
  variant: (value, path) => Math.round(num(0, 999)(value, path)),
});
export const readParams = dictionary(/^[a-z]\w*$/i, param, LIMITS.params);
export const readName = name;
export const readMethod = oneOf(...METHODS);
export const readLayout = shape<PosterDoc['layout']>({
  scheme: name,
  margin: num(0, 0.3),
  gap: num(0, 0.3),
  artShare: num(0.1, 1),
  fullBleed: bool,
  labels: bool,
  facts: orUsual(oneOf('short', 'full'), FIRST_DESIGN.layout.facts),
});
export const readType = shape<PosterDoc['type']>({ display: voice, text: voice });
export const readStyle = partial<TextStyle>(styleFields);

const current: Read<PosterDoc> = shape<PosterDoc>({
  version: (value, path) => {
    if (value !== DOC_VERSION) throw new DocError(path, 'is not a version this app knows.');
    return DOC_VERSION;
  },
  edition: readEdition,
  format: readFormat,
  paper: readPaper,
  selection,
  palette: readPalette,
  art: shape<Art>({
    composition: name,
    method: readMethod,
    params: dictionary(/^[a-z][a-z0-9-]*$/i, readParams, 100),
  }),
  layout: readLayout,
  type: readType,
  fields: shape<FilmFields>(
    Object.fromEntries(FIELDS.map((field) => [field, text(LIMITS.text)])) as Record<
      (typeof FIELDS)[number],
      Read<string>
    >,
  ),
  elements: (value, path) => {
    const elements = list(element, LIMITS.elements)(value, path);
    if (new Set(elements.map(({ id }) => id)).size < elements.length) {
      throw new DocError(path, 'has two entries with the same id.');
    }
    if (elements.filter(({ kind }) => kind === 'art').length !== 1) {
      throw new DocError(path, 'needs exactly one artwork.');
    }
    return elements;
  },
});

const V1_LAYOUTS = [
  ...['barcode', 'rows', 'horizon', 'rings', 'strata'],
  ...['scenes', 'squares', 'grid', 'contact', 'palette'],
];
const V1_RATIOS: Record<string, readonly [number, number]> = {
  '2:3': [2000, 3000],
  '3:4': [2250, 3000],
  '1:1': [3000, 3000],
  '4:3': [3000, 2250],
  '16:9': [3000, 1688],
};

/** The settings of version 1, which had no files of its own: a look, a title and a count. */
function fromVersion1(source: Fields): PosterDoc {
  const doc = defaultDoc(text(LIMITS.text)(source.title ?? '', 'title'));
  const [width, height] = V1_RATIOS[
    oneOf(...Object.keys(V1_RATIOS))(source.ratio, 'ratio')
  ] as readonly [number, number];
  const layout = oneOf(...V1_LAYOUTS)(source.layout, 'layout');
  return {
    ...{ ...doc, ...FIRST_DESIGN },
    format: { width, height, unit: 'px', dpi: 300, bleed: 0 },
    paper: source.background as string,
    selection: { ...FIRST_SELECTION, count: (source.samples as number | undefined) ?? 72 },
    art: {
      ...doc.art,
      // Rows were barcodes lying down, and are now a setting of them.
      composition: layout === 'rows' ? 'barcode' : layout,
      method: source.method as Method,
      params: layout === 'rows' ? { barcode: { axis: 'y' } } : {},
    },
    fields: { ...emptyFields(), title: doc.fields.title },
  };
}

/** Each step takes a document of its version to the next one. */
const MIGRATIONS: Record<number, (source: Fields) => object> = { 1: fromVersion1 };

/**
 * Turns whatever was in a file into a document, or throws a `DocError` that says what is wrong.
 * The result is made anew, field by field, so nothing in it is unknown or out of range.
 */
export function readDoc(value: unknown): PosterDoc {
  let source = record(value, '');
  let version = num(1, 1e6)(source.version, 'version');
  if (version > DOC_VERSION) {
    throw new DocError('', NEWER);
  }
  while (version < DOC_VERSION) {
    const migrate = MIGRATIONS[version];
    if (!migrate) throw new DocError('version', 'is not a version this app knows.');
    source = migrate(source) as Fields;
    version++;
  }
  return current(source, '');
}
