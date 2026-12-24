export type Rgb = readonly [r: number, g: number, b: number];
export type Lab = readonly [L: number, a: number, b: number];

export interface Swatch {
  rgb: Rgb;
  /** Fraction (0–1) of the measured pixels this color stands for. */
  share: number;
}

export interface FrameColor {
  /** Linear-light mean of every opaque pixel. */
  average: Rgb;
  /** Mean of the pixels in the most populated colour neighbourhood. */
  dominant: Rgb;
  /** Fraction (0–1) of opaque pixels that belong to that neighbourhood. */
  dominantShare: number;
  /** The palette color with the best balance of colorfulness and area. */
  vivid: Rgb;
  /** Up to six main colors of the frame, largest first. Shares add up to 1. */
  palette: readonly Swatch[];
  /** Linear-light mean of each of `PROFILE_ROWS` equal slices, top to bottom. */
  profile: readonly Rgb[];
}

/** A window into a larger buffer, in whole pixels. */
export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const PROFILE_ROWS = 24;
export const PALETTE_SIZE = 6;
const LEVELS = 16;
const BIN_COUNT = LEVELS ** 3;

/** Linear-light value (0–1) of each 8-bit sRGB level. */
export const SRGB_TO_LINEAR = Float64Array.from({ length: 256 }, (_, value) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

export function linearToSrgbByte(linear: number): number {
  const c = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;
  return Math.min(255, Math.max(0, Math.round(c * 255)));
}

/* OKLab conversion, Björn Ottosson, public domain: https://bottosson.github.io/posts/oklab/ */
export function toLab(rgb: Rgb): Lab {
  const r = SRGB_TO_LINEAR[rgb[0]] as number;
  const g = SRGB_TO_LINEAR[rgb[1]] as number;
  const b = SRGB_TO_LINEAR[rgb[2]] as number;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function fromLab([L, a, b]: Lab): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    linearToSrgbByte(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    linearToSrgbByte(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    linearToSrgbByte(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

export const chroma = ([, a, b]: Lab): number => Math.hypot(a, b);
/** How different two colors look. `hue` above 1 counts a change of hue for more than one of light. */
export const labDistance = (p: Lab, q: Lab, hue = 1): number =>
  Math.hypot(p[0] - q[0], (p[1] - q[1]) * hue, (p[2] - q[2]) * hue);

export interface WeightedColor {
  lab: Lab;
  weight: number;
}

/** Colors closer than this in OKLab read as one color, so their clusters are joined. */
const SAME_COLOR = 0.045;

/**
 * Groups weighted colors into at most `size` clusters: k-means in OKLab, where equal
 * distances look about equally different. The seeds are fixed (the heaviest color, then
 * whichever color is worst served by the seeds so far), so the result is deterministic.
 * A `hue` weight above 1 keeps small colorful areas from dissolving into large gray ones.
 * Returns the clusters, heaviest first, with weights as fractions of the total.
 */
export function clusterColors(
  colors: readonly WeightedColor[],
  size: number,
  hue = 1,
): { lab: Lab; share: number }[] {
  const total = colors.reduce((sum, c) => sum + c.weight, 0);
  if (total === 0) return [];
  let heaviest = colors[0] as WeightedColor;
  for (const color of colors) if (color.weight > heaviest.weight) heaviest = color;
  const centers: Lab[] = [heaviest.lab];
  const nearest = colors.map((c) => labDistance(c.lab, heaviest.lab, hue));
  while (centers.length < size) {
    let pick = -1;
    let worst = 0;
    colors.forEach((c, i) => {
      const cost = Math.sqrt(c.weight) * (nearest[i] as number) ** 2;
      if (cost > worst) {
        worst = cost;
        pick = i;
      }
    });
    if (pick < 0) break;
    const { lab } = colors[pick] as WeightedColor;
    centers.push(lab);
    colors.forEach((c, i) => {
      nearest[i] = Math.min(nearest[i] as number, labDistance(c.lab, lab, hue));
    });
  }

  let clusters: { lab: Lab; share: number }[] = [];
  for (let round = 0; round < 10; round++) {
    const sums = centers.map(() => [0, 0, 0, 0] as [number, number, number, number]);
    for (const { lab, weight } of colors) {
      let home = 0;
      let distance = Number.POSITIVE_INFINITY;
      centers.forEach((center, k) => {
        const d = labDistance(lab, center, hue);
        if (d < distance) {
          distance = d;
          home = k;
        }
      });
      const sum = sums[home] as [number, number, number, number];
      sum[0] += lab[0] * weight;
      sum[1] += lab[1] * weight;
      sum[2] += lab[2] * weight;
      sum[3] += weight;
    }
    clusters = sums
      .filter((sum) => sum[3] > 0)
      .map(([L, a, b, w]) => ({ lab: [L / w, a / w, b / w] as const, share: w / total }));
    const moved = clusters.some((c, k) => labDistance(c.lab, centers[k] as Lab) > 1e-4);
    centers.splice(0, centers.length, ...clusters.map((c) => c.lab));
    if (!moved) break;
  }

  clusters.sort((p, q) => q.share - p.share);
  const kept: { lab: Lab; share: number }[] = [];
  for (const cluster of clusters) {
    const twin = kept.find((k) => labDistance(k.lab, cluster.lab) < SAME_COLOR);
    if (!twin) kept.push({ ...cluster });
    else {
      const share = twin.share + cluster.share;
      twin.lab = twin.lab.map(
        (v, i) => (v * twin.share + (cluster.lab[i] as number) * cluster.share) / share,
      ) as unknown as Lab;
      twin.share = share;
    }
  }
  return kept.sort((p, q) => q.share - p.share);
}

/** Less chroma than this reads as gray: compression noise, or the tint of a white title. */
const GRAY = 0.02;

/** A channel logo or a stray light does not speak for the frame. */
const SPECK = 0.005;

/**
 * Favors colorful clusters, but a small one has to be very colorful to win, and a speck cannot.
 * A frame without any color answers with its largest cluster.
 */
export function mostVivid(clusters: readonly { lab: Lab; share: number }[]): Lab {
  const score = (c: { lab: Lab; share: number }) =>
    c.share < SPECK ? 0 : Math.max(0, chroma(c.lab) - GRAY) * Math.cbrt(c.share);
  return clusters.reduce((best, c) => (score(c) > score(best) ? c : best)).lab;
}

function assertPixels(data: ArrayLike<number>): void {
  if (data.length === 0 || data.length % 4 !== 0) {
    throw new RangeError('Expected a non-empty RGBA pixel buffer.');
  }
}

/** Bins that share a face, edge or corner with `bin`, plus `bin` itself, clamped at the cube walls. */
function neighbourhood(bin: number): number[] {
  const r = bin >> 8;
  const g = (bin >> 4) & 15;
  const b = bin & 15;
  const bins: number[] = [];
  for (let nr = Math.max(0, r - 1); nr <= Math.min(LEVELS - 1, r + 1); nr++) {
    for (let ng = Math.max(0, g - 1); ng <= Math.min(LEVELS - 1, g + 1); ng++) {
      for (let nb = Math.max(0, b - 1); nb <= Math.min(LEVELS - 1, b + 1); nb++) {
        bins.push((nr << 8) | (ng << 4) | nb);
      }
    }
  }
  return bins;
}

/**
 * Measures a frame in one pass over its RGBA pixels, or over a `region` of them.
 *
 * Average: pixels are converted to linear light, averaged, then converted back,
 * so half black and half white gives the grey a blurred projection would show.
 *
 * Dominant: a 16×16×16 histogram (4 bits per channel). Each bin at least as full as
 * all its neighbours is a candidate; the candidate whose 3×3×3 neighbourhood holds the
 * most pixels wins. Counting the neighbourhood keeps a colour that straddles a bin
 * boundary from losing to a smaller one that does not. Ties go to the fuller bin, then
 * to the lower bin index, so the result never depends on pixel order.
 *
 * Palette: the mean color of every occupied bin, clustered in OKLab (`clusterColors`).
 */
export function measureFrame(
  data: ArrayLike<number>,
  width = data.length / 4,
  region: Region = { x: 0, y: 0, w: width, h: data.length / 4 / width },
): FrameColor {
  assertPixels(data);
  const count = new Uint32Array(BIN_COUNT);
  const sums = new Float64Array(BIN_COUNT * 3);
  /** Linear red, green, blue and pixel count of each profile slice. */
  const slices = new Float64Array(PROFILE_ROWS * 4);

  for (let row = 0; row < region.h; row++) {
    const slice = Math.floor((row * PROFILE_ROWS) / region.h) * 4;
    const from = ((region.y + row) * width + region.x) * 4;
    let linearR = 0;
    let linearG = 0;
    let linearB = 0;
    let opaque = 0;
    for (let i = from; i < from + region.w * 4; i += 4) {
      if ((data[i + 3] as number) < 128) continue;
      const r = data[i] as number;
      const g = data[i + 1] as number;
      const b = data[i + 2] as number;
      linearR += SRGB_TO_LINEAR[r] as number;
      linearG += SRGB_TO_LINEAR[g] as number;
      linearB += SRGB_TO_LINEAR[b] as number;
      const bin = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      count[bin] = (count[bin] as number) + 1;
      sums[bin * 3] = (sums[bin * 3] as number) + r;
      sums[bin * 3 + 1] = (sums[bin * 3 + 1] as number) + g;
      sums[bin * 3 + 2] = (sums[bin * 3 + 2] as number) + b;
      opaque++;
    }
    slices[slice] = (slices[slice] as number) + linearR;
    slices[slice + 1] = (slices[slice + 1] as number) + linearG;
    slices[slice + 2] = (slices[slice + 2] as number) + linearB;
    slices[slice + 3] = (slices[slice + 3] as number) + opaque;
  }
  const whole = [0, 1, 2, 3].map((k) => {
    let sum = 0;
    for (let i = k; i < slices.length; i += 4) sum += slices[i] as number;
    return sum;
  });
  const total = whole[3] as number;
  if (total === 0) throw new RangeError('The frame has no opaque pixels.');
  const mean = (sum: ArrayLike<number>, at: number): Rgb => {
    const n = sum[at + 3] as number;
    return [
      linearToSrgbByte((sum[at] as number) / n),
      linearToSrgbByte((sum[at + 1] as number) / n),
      linearToSrgbByte((sum[at + 2] as number) / n),
    ];
  };

  let best: { bins: number[]; peak: number; population: number } | undefined;
  const occupied: WeightedColor[] = [];
  for (let bin = 0; bin < BIN_COUNT; bin++) {
    const peak = count[bin] as number;
    if (peak === 0) continue;
    const channel = (k: number) => Math.round((sums[bin * 3 + k] as number) / peak);
    occupied.push({ lab: toLab([channel(0), channel(1), channel(2)]), weight: peak });
    const bins = neighbourhood(bin);
    if (bins.some((n) => (count[n] as number) > peak)) continue;
    const population = bins.reduce((sum, n) => sum + (count[n] as number), 0);
    if (
      !best ||
      population > best.population ||
      (population === best.population && peak > best.peak)
    ) {
      best = { bins, peak, population };
    }
  }
  // A fullest bin always exists once total > 0, and it is always a candidate.
  const { bins, population } = best as NonNullable<typeof best>;
  const channel = (offset: number) =>
    Math.round(bins.reduce((sum, n) => sum + (sums[n * 3 + offset] as number), 0) / population);

  const average = mean(whole, 0);
  const clusters = clusterColors(occupied, PALETTE_SIZE);
  const profile: Rgb[] = [];
  for (let slice = 0; slice < PROFILE_ROWS; slice++) {
    // A region shorter than the profile leaves some slices without pixels of their own.
    const hasPixels = (slices[slice * 4 + 3] as number) > 0;
    profile.push(hasPixels ? mean(slices, slice * 4) : (profile.at(-1) ?? average));
  }
  return {
    average,
    dominant: [channel(0), channel(1), channel(2)],
    dominantShare: population / total,
    vivid: fromLab(mostVivid(clusters)),
    palette: clusters.map(({ lab, share }) => ({ rgb: fromLab(lab), share })),
    profile,
  };
}

export function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export function parseHex(hex: string): Rgb | null {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) return null;
  return [
    Number.parseInt(match[1] as string, 16),
    Number.parseInt(match[2] as string, 16),
    Number.parseInt(match[3] as string, 16),
  ];
}

/** WCAG relative luminance. */
export function luminance([r, g, b]: Rgb): number {
  return (
    0.2126 * (SRGB_TO_LINEAR[r] as number) +
    0.7152 * (SRGB_TO_LINEAR[g] as number) +
    0.0722 * (SRGB_TO_LINEAR[b] as number)
  );
}

export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
