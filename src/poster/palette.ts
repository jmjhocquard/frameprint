import {
  chroma,
  clusterColors,
  contrast,
  fromLab,
  type Lab,
  labDistance,
  mostVivid,
  parseHex,
  type Rgb,
  SAME_COLOR,
  toHex,
  toLab,
  type WeightedColor,
} from '../core/color.ts';
import type { Frame } from '../core/film.ts';
import type { PaletteSettings } from '../doc/document.ts';

export interface PaletteColor {
  hex: string;
  /** The same as measured or as set by hand, without the tone of the palette. */
  raw: string;
  /** Its place in `fixed` of the settings. Places without a color are not in the palette. */
  at: number;
  lab: Lab;
  /** How much of the film looks like it, 0 to 1. */
  share: number;
  /** Whether it was set by hand. */
  isFixed: boolean;
}

const DARK = 0.24;
const LIGHT = 0.9;
/** Colors that differ by no more than what writing them as hex values changes. */
const ROUNDED = 0.01;
/** The lightness that contrast leaves alone. */
const MIDDLE = 0.58;

const linearOf = ([L, a, b]: Lab) => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
};
const isShown = (lab: Lab) => linearOf(lab).every((v) => v >= -1e-4 && v <= 1 + 1e-4);

/**
 * The nearest color that a screen can show with the same hue and lightness. Cutting off each channel
 * by itself would shift the hue instead: a strong blue would turn purple.
 */
export function intoGamut([L, a, b]: Lab): Lab {
  const light = Math.min(1, Math.max(0, L));
  if (isShown([light, a, b])) return [light, a, b];
  let [low, high] = [0, 1];
  for (let i = 0; i < 14; i++) {
    const middle = (low + high) / 2;
    if (isShown([light, a * middle, b * middle])) low = middle;
    else high = middle;
  }
  return [light, a * low, b * low];
}

type Tone = Pick<PaletteSettings, 'lightness' | 'saturation' | 'contrast'>;
const isPlain = ({ lightness, saturation, contrast: c }: Tone) =>
  lightness === 0 && saturation === 1 && c === 1;

export function adjustLab([L, a, b]: Lab, tone: Tone): Lab {
  if (isPlain(tone)) return [L, a, b];
  const light = MIDDLE + (L - MIDDLE) * tone.contrast + tone.lightness;
  return intoGamut([light, a * tone.saturation, b * tone.saturation]);
}
/** A measured color with the light, contrast and saturation that the user has set. */
export const adjust = (rgb: Rgb, tone: Tone): string =>
  toHex(isPlain(tone) ? rgb : fromLab(adjustLab(toLab(rgb), tone)));

/**
 * The main colors of all frames. `lightWeight` lets light areas count for more, or dark ones: at
 * its ends, white counts 20 times as much as black for the same area, or the other way around.
 */
const colorsOf = (frames: readonly Frame[], lightWeight = 0): WeightedColor[] =>
  frames.flatMap((f) =>
    f.palette.map(({ rgb, share }) => {
      const lab = toLab(rgb);
      return { lab, weight: share * Math.exp(lightWeight * Math.log(20) * (lab[0] - 0.5)) };
    }),
  );

/** The main colors of some frames as measured, and what part of their area each of them covers. */
export const mainColors = (
  frames: readonly Frame[],
  size: number,
  { hueWeight, merge, variant }: Pick<PaletteSettings, 'hueWeight' | 'merge' | 'variant'>,
) => clusterColors(colorsOf(frames), size, hueWeight, merge, variant);

/** Place of the color in `colors` that looks most like `lab`. */
export function nearest(lab: Lab, colors: readonly { lab: Lab }[], hue = 1): number {
  let best = 0;
  let least = Number.POSITIVE_INFINITY;
  colors.forEach((c, i) => {
    const distance = labDistance(lab, c.lab, hue);
    if (distance < least) [best, least] = [i, distance];
  });
  return best;
}

const hueOf = ([, a, b]: Lab) => Math.atan2(b, a);

function sort(
  colors: { lab: Lab; share: number }[],
  order: PaletteSettings['order'],
  frames: readonly Frame[],
) {
  switch (order) {
    case 'share':
      return colors.sort((p, q) => q.share - p.share);
    case 'hue': {
      // Grays have no hue to speak of. They come last, light before dark.
      const isGray = ({ lab }: { lab: Lab }) => chroma(lab) < 0.025;
      return colors.sort((p, q) => {
        if (isGray(p) !== isGray(q)) return isGray(p) ? 1 : -1;
        return isGray(p) ? q.lab[0] - p.lab[0] : hueOf(p.lab) - hueOf(q.lab);
      });
    }
    case 'time': {
      // By the middle of all the moments in which a color is seen.
      const sums = colors.map(() => [0, 0] as [number, number]);
      for (const { time, palette } of frames) {
        for (const { rgb, share } of palette) {
          const sum = sums[nearest(toLab(rgb), colors)] as [number, number];
          sum[0] += time * share;
          sum[1] += share;
        }
      }
      const when = new Map(colors.map((c, i) => [c, (sums[i]?.[0] ?? 0) / (sums[i]?.[1] || 1)]));
      return colors.sort((p, q) => (when.get(p) as number) - (when.get(q) as number));
    }
    default:
      return colors.sort((p, q) => q.lab[0] - p.lab[0]);
  }
}

/** The palette of a film, as the settings ask for it. Empty only if there are no frames. */
export function filmPalette(frames: readonly Frame[], settings: PaletteSettings): PaletteColor[] {
  const { size, fixed, skipDark, skipLight, hueWeight, lightWeight } = settings;
  const { merge, variant, order, arranged } = settings;
  const all = colorsOf(frames, lightWeight);
  const isWanted = ({ lab }: WeightedColor) =>
    !(skipDark && lab[0] < DARK) && !(skipLight && lab[0] > LIGHT);
  const wanted = all.filter(isWanted);
  const set = fixed.slice(0, size).map((value, i) => {
    const rgb = value ? parseHex(value) : null;
    if (!rgb) return null;
    const raw = toLab(rgb);
    // Colors that only have their place by hand are still those of the film.
    const isFixed = !arranged.includes(i);
    const lab = isFixed ? raw : adjustLab(raw, settings);
    return { hex: toHex(isFixed ? rgb : fromLab(lab)), raw: toHex(rgb), lab, isFixed };
  });
  const locked = set.filter((color) => color !== null).map(({ lab }) => lab);
  let film = clusterColors(wanted.length > 0 ? wanted : all, size, hueWeight, merge, variant);
  // A locked color stands for the colors that look like it, so the film does not repeat it.
  for (const lab of locked) {
    const shown = film.map((color) => ({ lab: adjustLab(color.lab, settings) }));
    const twin = nearest(lab, shown, hueWeight);
    const isTwin = shown[twin] && labDistance(lab, shown[twin].lab) <= Math.max(merge, ROUNDED);
    if (isTwin || film.length > size - locked.length) film.splice(twin, 1);
  }
  film = sort(film.slice(0, size - locked.length), order, frames);
  const found: PaletteColor[] = [];
  for (let i = 0; i < size; i++) {
    const own = set[i];
    if (own) found.push({ ...own, at: i, share: 0 });
    else {
      const next = film.shift();
      if (!next) continue;
      const lab = adjustLab(next.lab, settings);
      const [hex, raw] = [toHex(fromLab(lab)), toHex(fromLab(next.lab))];
      found.push({ hex, raw, at: i, lab, share: next.share, isFixed: false });
    }
  }
  if (locked.length === 0 && lightWeight === 0) return found;
  // With colors set by hand, or areas that count for more than they cover, shares are counted
  // again, by which color each part is closest to.
  const areas = colorsOf(frames);
  const total = areas.reduce((sum, { weight }) => sum + weight, 0) || 1;
  const shares = found.map(() => 0);
  for (const { lab, weight } of areas) {
    const home = nearest(adjustLab(lab, settings), found, hueWeight);
    shares[home] = (shares[home] as number) + weight / total;
  }
  return found.map((color, i) => ({ ...color, share: shares[i] as number }));
}

/** One moment of the film and how much of its picture a color of the palette covers, 0 to 1. */
export interface Trace {
  frame: Frame;
  share: number;
}

/** Further apart than this, a color of the film is another one, even if no other is closer. */
const ALIKE = 0.14;

/**
 * Where in the film each color of a palette comes from. Every part of every picture belongs to the
 * color that it is closest to, as measured: the tone of the palette plays no part in it.
 */
export function tracesOf(
  colors: readonly Pick<PaletteColor, 'raw'>[],
  frames: readonly Frame[],
): Trace[][] {
  const homes = colors.map(({ raw }) => ({ lab: toLab(parseHex(raw) as Rgb) }));
  const traces = colors.map(() => frames.map((frame) => ({ frame, share: 0 })));
  if (homes.length === 0) return traces;
  frames.forEach(({ palette }, i) => {
    for (const { rgb, share } of palette) {
      const lab = toLab(rgb);
      const home = nearest(lab, homes);
      if (labDistance(lab, (homes[home] as { lab: Lab }).lab) > ALIKE) continue;
      (traces[home]?.[i] as Trace).share += share;
    }
  });
  return traces;
}

/** The frames that show most of a color, the largest part first, and not twice the same moment. */
export function clearest(trace: readonly Trace[], count: number): Frame[] {
  const span = (trace.at(-1)?.frame.time ?? 0) - (trace[0]?.frame.time ?? 0);
  const found: Frame[] = [];
  for (const { frame, share } of trace.toSorted((a, b) => b.share - a.share)) {
    if (share < 0.02 || found.length === count) break;
    if (found.every(({ time }) => Math.abs(time - frame.time) >= span / 20)) found.push(frame);
  }
  return found;
}

/** Papers mixed from the film itself, so they change with it. */
export const FILM_PAPERS = { 'film-light': [0.945, 0.018], 'film-dark': [0.25, 0.045] } as const;

/** The hex value of a paper. Film papers take the hue of the film's most telling main color. */
export function paperHex(paper: string, frames: readonly Frame[]): string {
  const mix = FILM_PAPERS[paper as keyof typeof FILM_PAPERS];
  if (!mix) return paper;
  const [light, most] = mix;
  const [, a, b] =
    frames.length > 0
      ? mostVivid(mainColors(frames, 8, { hueWeight: 2.5, merge: SAME_COLOR, variant: 0 }))
      : [0, 0, 0];
  const strength = Math.min(1, most / Math.max(1e-6, Math.hypot(a, b)));
  return toHex(fromLab([light, a * strength, b * strength]));
}

const CHARCOAL: Rgb = [27, 27, 28];
const STOCK: Rgb = [244, 243, 238];

/** Charcoal or stock, whichever reads better on the paper, plus a quieter mix of it. */
export function inkFor(paper: string): { ink: string; quiet: string } {
  const under = parseHex(paper) ?? STOCK;
  const ink = contrast(CHARCOAL, under) >= contrast(STOCK, under) ? CHARCOAL : STOCK;
  const mixed = ink.map((v, i) => Math.round(v * 0.7 + (under[i] as number) * 0.3)) as [
    number,
    number,
    number,
  ];
  return { ink: toHex(ink), quiet: toHex(contrast(mixed, under) >= 4.5 ? mixed : ink) };
}
