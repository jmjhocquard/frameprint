import type * as HarfBuzz from 'harfbuzzjs';

/** One font at one point of its axes. */
export interface FontSpec {
  /** The key it was added with, such as `league-gothic/regular`. */
  face: string;
  /** Values for its axes by tag, the weight included. */
  axes: Readonly<Record<string, number>>;
}

/** Edges of the ink, in ems from the start of the baseline. Down is positive. */
export interface Ink {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Letters that no bundled font has. The system draws them, so they cannot become outlines. */
export interface Live {
  text: string;
  x: number;
  width: number;
}

/** A line of text as outlines. All lengths are in ems. */
export interface SetLine {
  advance: number;
  /** `null` for a line that shows nothing, such as a space. */
  ink: Ink | null;
  live: readonly Live[];
  /** SVG path data with the start of the baseline at `x`, `y`. */
  outline: (x: number, y: number, size: number) => string;
}

export interface Metrics {
  /** Heights above the baseline in ems. */
  capital: number;
  small: number;
  ascender: number;
  /** Below the baseline, as a positive number. */
  descender: number;
}

type Point = number;
interface Glyph {
  commands: readonly { type: string; values: readonly Point[] }[];
  ink: Ink | null;
}
interface Instance {
  font: HarfBuzz.Font;
  upem: number;
  glyphs: Map<number, Glyph>;
}
interface Run {
  text: string;
  instance: Instance | null;
  isRtl: boolean;
}

const RTL = /[\p{sc=Hebrew}\p{sc=Arabic}\p{sc=Syriac}\p{sc=Thaana}\p{sc=Nko}]/u;
const LTR = /[\p{L}\p{N}]/u;
/** Joiners and marks that change letters without a glyph of their own. */
const INVISIBLE = /^\p{Default_Ignorable_Code_Point}$/u;
/** Extra ends of the cache, so that a dragged weight slider does not fill the memory. */
const MAX_INSTANCES = 60;

/** Measures text that only the system can draw, in ems. */
export type MeasureLive = (text: string) => number;

/**
 * Turns text into outlines with HarfBuzz. The preview and every export use the result, so they
 * cannot differ, and exported files need no fonts.
 */
export class Typesetter {
  private readonly hb: typeof HarfBuzz;
  private readonly measureLive: MeasureLive;
  private readonly faces = new Map<string, HarfBuzz.Face>();
  private readonly covered = new Map<string, Set<number>>();
  private readonly instances = new Map<string, Instance>();

  constructor(hb: typeof HarfBuzz, measureLive: MeasureLive) {
    this.hb = hb;
    this.measureLive = measureLive;
  }

  /** Adds an unpacked TrueType or OpenType font. */
  add(key: string, data: Uint8Array): void {
    const face = new this.hb.Face(new this.hb.Blob(data));
    const covered = new Set(face.collectUnicodes());
    if (face.upem < 16 || covered.size === 0) throw new RangeError('The font has no letters.');
    this.faces.set(key, face);
    this.covered.set(key, covered);
  }

  has(key: string): boolean {
    return this.faces.has(key);
  }

  axesOf(key: string) {
    return this.faces.get(key)?.getAxisInfos() ?? {};
  }

  /** The letters of `text` that a font does not have. */
  missing(key: string, text: string): string[] {
    const covered = this.covered.get(key);
    const letters = [...new Set(text)].filter((c) => !/\s/.test(c) && !INVISIBLE.test(c));
    return letters.filter((letter) => !covered?.has(letter.codePointAt(0) as number));
  }

  private instance({ face: key, axes }: FontSpec): Instance | null {
    const face = this.faces.get(key);
    if (!face) return null;
    const settings = Object.entries(axes).sort(([a], [b]) => (a < b ? -1 : 1));
    const id = `${key}?${settings.map(([tag, value]) => `${tag}=${value}`).join('&')}`;
    const known = this.instances.get(id);
    if (known) return known;
    const font = new this.hb.Font(face);
    if (settings.length > 0) {
      font.setVariations(settings.map(([tag, value]) => new this.hb.Variation(tag, value)));
    }
    if (this.instances.size >= MAX_INSTANCES) {
      this.instances.delete(this.instances.keys().next().value as string);
    }
    const made: Instance = { font, upem: face.upem, glyphs: new Map() };
    this.instances.set(id, made);
    return made;
  }

  metrics(spec: FontSpec): Metrics {
    const instance = this.instance(spec);
    if (!instance) return { capital: 0.7, small: 0.5, ascender: 0.95, descender: 0.25 };
    const { font, upem } = instance;
    // Measured from the letters: what fonts say about themselves is often wrong.
    const height = (letter: string) => {
      const glyph = font.glyph(letter.codePointAt(0) as number);
      const top = glyph ? this.glyph(instance, glyph).ink?.top : undefined;
      return top === undefined ? undefined : -top / upem;
    };
    const { ascender, descender } = font.hExtents();
    const capital = height('H') ?? height('I') ?? height('x') ?? (ascender / upem) * 0.75;
    return {
      capital,
      small: height('x') ?? capital * 0.7,
      ascender: ascender / upem,
      descender: Math.abs(descender) / upem,
    };
  }

  private glyph(instance: Instance, id: number): Glyph {
    const known = instance.glyphs.get(id);
    if (known) return known;
    const commands = instance.font.glyphToJson(id);
    let ink: Ink | null = null;
    // The box around all points, control points included, is never smaller than the letter. For
    // the extremes that matter in setting type, fonts have a point on the curve.
    for (const { values } of commands) {
      for (let i = 0; i + 1 < values.length; i += 2) {
        const [x, y] = [values[i] as number, -(values[i + 1] as number)];
        ink ??= { left: x, right: x, top: y, bottom: y };
        ink.left = Math.min(ink.left, x);
        ink.right = Math.max(ink.right, x);
        ink.top = Math.min(ink.top, y);
        ink.bottom = Math.max(ink.bottom, y);
      }
    }
    const made = { commands, ink };
    instance.glyphs.set(id, made);
    return made;
  }

  /** Splits a line into stretches of one font and one direction, in the order they are read. */
  private runs(line: string, specs: readonly FontSpec[]): Run[] {
    const fonts = specs.map((spec) => ({ key: spec.face, instance: this.instance(spec) }));
    const runs: Run[] = [];
    const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(line);
    const isRtlLine = RTL.test(line.match(/\p{L}/u)?.[0] ?? '');
    for (const { segment } of segments) {
      const before = runs.at(-1);
      const found = fonts.find(
        ({ key, instance }) => instance && !this.missing(key, segment).length,
      );
      // A space, or a mark that no font has, belongs to the letters before it.
      const isNeutral = !LTR.test(segment) && !RTL.test(segment);
      const instance =
        isNeutral && before && /^\s*$/.test(segment) ? before.instance : (found?.instance ?? null);
      const isRtl = isNeutral ? (before?.isRtl ?? isRtlLine) : RTL.test(segment);
      if (before && before.instance === instance && before.isRtl === isRtl) before.text += segment;
      else runs.push({ text: segment, instance, isRtl });
    }
    return isRtlLine ? runs.reverse() : inReadingOrder(runs);
  }

  /**
   * Sets one line. `specs` are the font and those to try, in this order, for letters it lacks.
   * `tracking` is in thousandths of an em, and turns ligatures off.
   */
  set(line: string, specs: readonly FontSpec[], tracking = 0): SetLine {
    const { hb } = this;
    const placed: { glyph: Glyph; x: number; y: number; scale: number }[] = [];
    const live: Live[] = [];
    const extra = tracking / 1000;
    let x = 0;
    for (const { text, instance, isRtl } of this.runs(line, specs)) {
      if (!instance) {
        const width = this.measureLive(text);
        live.push({ text, x, width });
        x += width + extra;
        continue;
      }
      const buffer = new hb.Buffer();
      buffer.addText(text);
      buffer.guessSegmentProperties();
      if (!isRtl) buffer.setDirection(hb.Direction.LTR);
      const features = tracking === 0 ? [] : ['liga', 'clig'].map((tag) => new hb.Feature(tag, 0));
      hb.shape(instance.font, buffer, features);
      const scale = 1 / instance.upem;
      const infos = buffer.getGlyphInfosAndPositions();
      infos.forEach((info, i) => {
        placed.push({
          glyph: this.glyph(instance, info.codepoint),
          x: x + (info.xOffset ?? 0) * scale,
          y: -(info.yOffset ?? 0) * scale,
          scale,
        });
        // Marks and the parts of a ligature share a cluster. Space goes between clusters only.
        const isEnd = infos[i + 1]?.cluster !== info.cluster;
        x += (info.xAdvance ?? 0) * scale + (isEnd ? extra : 0);
      });
    }
    // No space after the last letter, or tracked lines would hang to the left of the middle.
    const advance = Math.max(0, x - (x > 0 ? extra : 0));
    let ink: Ink | null = null;
    const include = (left: number, right: number, top: number, bottom: number) => {
      ink = ink
        ? {
            left: Math.min(ink.left, left),
            right: Math.max(ink.right, right),
            top: Math.min(ink.top, top),
            bottom: Math.max(ink.bottom, bottom),
          }
        : { left, right, top, bottom };
    };
    for (const { glyph, x: gx, y: gy, scale } of placed) {
      const { ink: box } = glyph;
      if (!box) continue;
      include(
        gx + box.left * scale,
        gx + box.right * scale,
        gy + box.top * scale,
        gy + box.bottom * scale,
      );
    }
    for (const { x: from, width } of live) include(from, from + width, -0.75, 0.05);
    const outline = (left: number, baseline: number, size: number) => {
      const parts: string[] = [];
      for (const { glyph, x: gx, y: gy, scale } of placed) {
        const [ox, oy, k] = [left + gx * size, baseline + gy * size, scale * size];
        for (const { type, values } of glyph.commands) {
          parts.push(type);
          for (let i = 0; i < values.length; i += 2) {
            const px = ox + (values[i] as number) * k;
            const py = oy - (values[i + 1] as number) * k;
            parts.push(`${i > 0 ? ' ' : ''}${short(px)} ${short(py)}`);
          }
        }
      }
      return parts.join('');
    };
    return { advance, ink, live, outline };
  }
}

const short = (value: number) => String(Math.round(value * 100) / 100);

/** In a line that reads left to right, neighboring right-to-left stretches swap places. */
function inReadingOrder(runs: readonly Run[]): Run[] {
  const ordered: Run[] = [];
  for (let i = 0; i < runs.length; ) {
    let end = i + 1;
    if (runs[i]?.isRtl) while (runs[end]?.isRtl) end++;
    ordered.push(...runs.slice(i, end).reverse());
    i = end;
  }
  return ordered;
}
