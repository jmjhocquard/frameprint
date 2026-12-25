import type { TextStyle } from '../doc/document.ts';
import type { FontSpec, Metrics, SetLine, Typesetter } from './typesetter.ts';

export interface FontAxis {
  tag: string;
  name: string;
  min: number;
  default: number;
  max: number;
}
export interface FontFile {
  /** Below `fonts/`, or empty for a font that was imported. */
  file: string;
  style: string;
  bytes: number;
  /** `null` if the weight is an axis. */
  weight: number | null;
  width: number;
  italic: boolean;
  axes: readonly FontAxis[];
}
export interface FontFamily {
  slug: string;
  family: string;
  foundry: string;
  designer: string;
  sourceUrl: string;
  version: string;
  license: string;
  licenseFile: string;
  copyright: string;
  reservedNames: readonly string[];
  class: string;
  tags: readonly string[];
  scripts: readonly string[];
  glyphs: number;
  files: readonly FontFile[];
}

export type FaceStyle = Pick<TextStyle, 'font' | 'weight' | 'italic' | 'axes'>;

/** The name under which the typesetter knows a file. */
export const faceKey = (family: FontFamily, file: FontFile): string =>
  file.file || `${family.slug}/${file.style}`;

const weightAxis = (file: FontFile) => file.axes.find(({ tag }) => tag === 'wght');

/** The file of a family that comes closest to a style: first upright or italic, then the weight. */
export function pickFile(family: FontFamily, { weight, italic }: FaceStyle): FontFile {
  const cost = (file: FontFile) => {
    const axis = weightAxis(file);
    const apart = axis
      ? Math.max(axis.min - weight, weight - axis.max, 0)
      : Math.abs((file.weight ?? 400) - weight);
    return (file.italic === italic ? 0 : 10_000) + apart;
  };
  return family.files.reduce((best, file) => (cost(file) < cost(best) ? file : best));
}

/** Values for the axes that a file has, kept inside their limits. */
export function axisValues(file: FontFile, { weight, axes }: FaceStyle): Record<string, number> {
  return Object.fromEntries(
    file.axes.map(({ tag, min, max, default: usual }) => {
      const wanted = tag === 'wght' ? weight : (axes[tag] ?? usual);
      return [tag, Math.min(max, Math.max(min, wanted))];
    }),
  );
}

export type SetStyle = FaceStyle & Pick<TextStyle, 'tracking'>;

/** Sets lines in the fonts of the library, as far as their files have been loaded. */
export interface TypeBook {
  set(text: string, style: SetStyle): SetLine;
  metrics(style: FaceStyle): Metrics;
}

/** Tried in this order for letters that the chosen font does not have. */
export const FALLBACKS = [
  ...['archivo', 'ibm-plex-sans', 'cairo', 'frank-ruhl-libre', 'kanit', 'eczar'],
] as const;

/**
 * Lines are remembered, because every change of a poster asks for the same ones again. That holds
 * for the fonts that are there now: once another one has been added, a new book is needed.
 */
export function typeBook(
  typesetter: Typesetter,
  families: ReadonlyMap<string, FontFamily>,
): TypeBook {
  const lines = new Map<string, SetLine>();
  const specOf = (style: FaceStyle, slug: string): FontSpec | null => {
    const family = families.get(slug);
    if (!family) return null;
    const file = pickFile(family, style);
    const face = faceKey(family, file);
    if (!typesetter.has(face)) return null;
    return { face, axes: axisValues(file, slug === style.font ? style : { ...style, axes: {} }) };
  };
  const specs = (style: FaceStyle) =>
    [style.font, ...FALLBACKS]
      .map((slug) => specOf(style, slug))
      .filter((spec): spec is FontSpec => spec !== null);
  return {
    set(text, style) {
      const { font, weight, italic, axes, tracking } = style;
      const key = JSON.stringify([text, font, weight, italic, axes, tracking]);
      const known = lines.get(key);
      if (known) return known;
      if (lines.size > 2000) lines.clear();
      const made = typesetter.set(text, specs(style), tracking);
      lines.set(key, made);
      return made;
    },
    metrics: (style) => typesetter.metrics(specs(style)[0] ?? { face: '', axes: {} }),
  };
}
