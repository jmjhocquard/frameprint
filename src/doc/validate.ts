import { METHODS, type Method } from '../core/color.ts';
import { DEFAULT_SELECTION, type Selection } from '../core/selection.ts';
import {
  type Art,
  DEFAULT_PALETTE,
  DOC_VERSION,
  defaultDoc,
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
import { DPI, formatProblem, MAX_BLEED, type Unit } from './format.ts';

/** Limits on files that are opened, which may be damaged or made to do harm. */
export const LIMITS = { elements: 200, text: 4000, times: 1000, fixed: 24, params: 40 } as const;

export class DocError extends Error {
  /** Where in the document the problem is, such as `elements[3].opacity`. */
  readonly path: string;
  constructor(path: string, problem: string) {
    super(`${path || 'The document'} ${problem}`);
    this.name = 'DocError';
    this.path = path;
  }
}

type Read<T> = (value: unknown, path: string) => T;
type Fields = Record<string, unknown>;

const record: Read<Fields> = (value, path) => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new DocError(path, 'is not an object.');
  }
  return value as Fields;
};
const num =
  (min: number, max: number): Read<number> =>
  (value, path) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new DocError(path, 'is not a number.');
    }
    if (value < min || value > max) throw new DocError(path, `is not from ${min} to ${max}.`);
    return value;
  };
const bool: Read<boolean> = (value, path) => {
  if (typeof value !== 'boolean') throw new DocError(path, 'is not true or false.');
  return value;
};
const text =
  (max: number): Read<string> =>
  (value, path) => {
    if (typeof value !== 'string') throw new DocError(path, 'is not text.');
    if (value.length > max) throw new DocError(path, `is longer than ${max} characters.`);
    // Control characters are not allowed in the SVG and PDF files that this text ends up in.
    return value.replace(/[^\P{Cc}\n\t]|\p{Cs}|[\uFFFE\uFFFF]/gu, '');
  };
const pattern =
  (form: RegExp, what: string): Read<string> =>
  (value, path) => {
    if (typeof value !== 'string' || !form.test(value)) throw new DocError(path, `is not ${what}.`);
    return value;
  };
const oneOf =
  <T extends string>(...allowed: readonly T[]): Read<T> =>
  (value, path) => {
    if (!allowed.includes(value as T)) {
      throw new DocError(path, `is not one of ${allowed.join(', ')}.`);
    }
    return value as T;
  };
const list =
  <T>(read: Read<T>, max: number): Read<T[]> =>
  (value, path) => {
    if (!Array.isArray(value)) throw new DocError(path, 'is not a list.');
    if (value.length > max) throw new DocError(path, `has more than ${max} entries.`);
    return value.map((entry, i) => read(entry, `${path}[${i}]`));
  };
const orNull =
  <T>(read: Read<T>): Read<T | null> =>
  (value, path) =>
    value === null ? null : read(value, path);
/** Reads exactly the named fields. Others are left behind, so nothing unknown gets in. */
const shape =
  <T extends object>(fields: { [K in keyof T]-?: Read<T[K]> }): Read<T> =>
  (value, path) => {
    const source = record(value, path);
    const entries = Object.entries(fields) as [string, Read<unknown>][];
    return Object.fromEntries(
      entries.map(([key, read]) => [key, read(source[key], path ? `${path}.${key}` : key)]),
    ) as T;
  };
/** The same for objects that name only some of their fields. */
const partial =
  <T extends object>(fields: { [K in keyof T]-?: Read<T[K]> }): Read<Partial<T>> =>
  (value, path) => {
    const source = record(value, path);
    const entries = Object.entries(fields) as [string, Read<unknown>][];
    return Object.fromEntries(
      entries
        .filter(([key]) => Object.hasOwn(source, key))
        .map(([key, read]) => [key, read(source[key], `${path}.${key}`)]),
    ) as Partial<T>;
  };
const dictionary =
  <T>(key: RegExp, read: Read<T>, max: number): Read<Record<string, T>> =>
  (value, path) => {
    const entries = Object.entries(record(value, path));
    if (entries.length > max) throw new DocError(path, `has more than ${max} entries.`);
    return Object.fromEntries(
      entries.map(([name, entry]) => {
        // This also keeps out `__proto__`, which starts with neither a letter nor a digit.
        if (!key.test(name)) throw new DocError(path, 'has a name that is not allowed.');
        return [name, read(entry, `${path}.${name}`)];
      }),
    );
  };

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

const current: Read<PosterDoc> = shape<PosterDoc>({
  version: (value, path) => {
    if (value !== DOC_VERSION) throw new DocError(path, 'is not a version this app knows.');
    return DOC_VERSION;
  },
  format: (value, path) => {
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
  },
  paper: pattern(/^(#[0-9a-f]{6}|film-light|film-dark)$/i, 'a paper'),
  selection,
  palette: shape<PosterDoc['palette']>({
    size: (value, path) => Math.round(num(2, 16)(value, path)),
    hueWeight: num(1, 6),
    lightness: num(-0.5, 0.5),
    saturation: num(0, 3),
    contrast: num(0.2, 3),
    merge: num(0, 0.3),
    skipDark: bool,
    skipLight: bool,
    order: oneOf('light', 'hue', 'share', 'time', 'custom'),
    fixed: list(orNull(hex), LIMITS.fixed),
    snap: bool,
    variant: (value, path) => Math.round(num(0, 999)(value, path)),
  }),
  art: shape<Art>({
    composition: name,
    method: oneOf(...METHODS),
    params: dictionary(/^[a-z][a-z0-9-]*$/i, dictionary(/^[a-z]\w*$/i, param, LIMITS.params), 100),
  }),
  layout: shape<PosterDoc['layout']>({
    scheme: name,
    margin: num(0, 0.3),
    gap: num(0, 0.3),
    artShare: num(0.1, 1),
    fullBleed: bool,
    labels: bool,
  }),
  type: shape<PosterDoc['type']>({ display: voice, text: voice }),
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
  return {
    ...doc,
    format: { width, height, unit: 'px', dpi: 300, bleed: 0 },
    paper: source.background as string,
    selection: { ...DEFAULT_SELECTION, count: (source.samples as number | undefined) ?? 72 },
    palette: DEFAULT_PALETTE,
    art: {
      ...doc.art,
      composition: oneOf(...V1_LAYOUTS)(source.layout, 'layout'),
      method: source.method as Method,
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
    throw new DocError(
      '',
      'was made with a newer version of Frameprint. Reload the page to update.',
    );
  }
  while (version < DOC_VERSION) {
    const migrate = MIGRATIONS[version];
    if (!migrate) throw new DocError('version', 'is not a version this app knows.');
    source = migrate(source) as Fields;
    version++;
  }
  return current(source, '');
}
