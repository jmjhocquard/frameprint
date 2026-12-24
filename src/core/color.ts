export type Rgb = readonly [r: number, g: number, b: number];

export interface FrameColor {
  /** Linear-light mean of every opaque pixel. */
  average: Rgb;
  /** Mean of the pixels in the most populated colour neighbourhood. */
  dominant: Rgb;
  /** Fraction (0–1) of opaque pixels that belong to that neighbourhood. */
  dominantShare: number;
}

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
 * Measures a frame in one pass over its RGBA pixels.
 *
 * Average: pixels are converted to linear light, averaged, then converted back,
 * so half black and half white gives the grey a blurred projection would show.
 *
 * Dominant: a 16×16×16 histogram (4 bits per channel). Each bin at least as full as
 * all its neighbours is a candidate; the candidate whose 3×3×3 neighbourhood holds the
 * most pixels wins. Counting the neighbourhood keeps a colour that straddles a bin
 * boundary from losing to a smaller one that does not. Ties go to the fuller bin, then
 * to the lower bin index, so the result never depends on pixel order.
 */
export function measureFrame(data: ArrayLike<number>): FrameColor {
  assertPixels(data);
  const count = new Uint32Array(BIN_COUNT);
  const sums = new Float64Array(BIN_COUNT * 3);
  let linearR = 0;
  let linearG = 0;
  let linearB = 0;
  let total = 0;

  for (let i = 0; i < data.length; i += 4) {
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
    total++;
  }
  if (total === 0) throw new RangeError('The frame has no opaque pixels.');

  let best: { bins: number[]; peak: number; population: number } | undefined;
  for (let bin = 0; bin < BIN_COUNT; bin++) {
    const peak = count[bin] as number;
    if (peak === 0) continue;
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

  return {
    average: [
      linearToSrgbByte(linearR / total),
      linearToSrgbByte(linearG / total),
      linearToSrgbByte(linearB / total),
    ],
    dominant: [channel(0), channel(1), channel(2)],
    dominantShare: population / total,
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
