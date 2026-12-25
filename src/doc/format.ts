export type Unit = 'px' | 'mm' | 'in';

/** A sheet: its size as the user gave it, and how finely it is printed. */
export interface Format {
  width: number;
  height: number;
  unit: Unit;
  /** Pixels per inch. For sizes in pixels it only tells print programs how large to place them. */
  dpi: number;
  /** Extra picture around the sheet for the printer to cut off, in millimeters. */
  bleed: number;
}

export const MM_PER_INCH = 25.4;
export const DPI = { min: 72, max: 600 } as const;
export const MAX_BLEED = 10;
/** Longest and shortest side of a sheet in pixels, and the most extreme proportions. */
export const SIDE = { min: 200, max: 20_000 } as const;
export const MAX_ASPECT = 5;

/** The side that scenes are composed at. Exports scale the scene to the pixels of the format. */
export const SCENE_SIDE = 3000;

export interface Preset {
  id: string;
  label: string;
  group: 'Screen' | 'ISO' | 'Photo and film';
  width: number;
  height: number;
  unit: Unit;
}

/** Upright sizes. A sheet is turned by swapping its sides. */
export const PRESETS: readonly Preset[] = [
  { id: 'a5', label: 'A5', group: 'ISO', width: 148, height: 210, unit: 'mm' },
  { id: 'a4', label: 'A4', group: 'ISO', width: 210, height: 297, unit: 'mm' },
  { id: 'a3', label: 'A3', group: 'ISO', width: 297, height: 420, unit: 'mm' },
  { id: 'a2', label: 'A2', group: 'ISO', width: 420, height: 594, unit: 'mm' },
  { id: 'a1', label: 'A1', group: 'ISO', width: 594, height: 841, unit: 'mm' },
  { id: 'b2', label: 'B2', group: 'ISO', width: 500, height: 707, unit: 'mm' },
  { id: '8x10', label: '8 × 10 in', group: 'Photo and film', width: 8, height: 10, unit: 'in' },
  { id: '11x14', label: '11 × 14 in', group: 'Photo and film', width: 11, height: 14, unit: 'in' },
  { id: '12x18', label: '12 × 18 in', group: 'Photo and film', width: 12, height: 18, unit: 'in' },
  { id: '18x24', label: '18 × 24 in', group: 'Photo and film', width: 18, height: 24, unit: 'in' },
  {
    id: '30x40',
    label: '30 × 40 cm',
    group: 'Photo and film',
    width: 300,
    height: 400,
    unit: 'mm',
  },
  {
    id: '50x70',
    label: '50 × 70 cm',
    group: 'Photo and film',
    width: 500,
    height: 700,
    unit: 'mm',
  },
  { id: '27x40', label: 'One sheet', group: 'Photo and film', width: 27, height: 40, unit: 'in' },
  { id: '2x3', label: '2:3', group: 'Screen', width: 2000, height: 3000, unit: 'px' },
  { id: '3x4', label: '3:4', group: 'Screen', width: 2250, height: 3000, unit: 'px' },
  { id: '1x1', label: 'Square', group: 'Screen', width: 3000, height: 3000, unit: 'px' },
  { id: '9x16', label: '9:16', group: 'Screen', width: 2160, height: 3840, unit: 'px' },
  { id: '1x2.39', label: 'Panorama', group: 'Screen', width: 1600, height: 3824, unit: 'px' },
];

export function presetOf({ width, height, unit }: Format): Preset | null {
  const [short, long] = [Math.min(width, height), Math.max(width, height)];
  return PRESETS.find((p) => p.width === short && p.height === long && p.unit === unit) ?? null;
}

const perInch = (unit: Unit, dpi: number) => ({ px: dpi, mm: MM_PER_INCH, in: 1 })[unit];

export const toInches = (value: number, { unit, dpi }: Pick<Format, 'unit' | 'dpi'>) =>
  value / perInch(unit, dpi);

/** The same length in another unit, rounded to what makes sense in it. */
export function convert(value: number, from: Unit, to: Unit, dpi: number): number {
  const converted = (value / perInch(from, dpi)) * perInch(to, dpi);
  return Number(converted.toFixed({ px: 0, mm: 1, in: 2 }[to]));
}

/** The pixels of an export, without bleed. */
export function pixelSize(format: Format): { width: number; height: number } {
  const pixels = (value: number) =>
    format.unit === 'px' ? Math.round(value) : Math.round(toInches(value, format) * format.dpi);
  return { width: pixels(format.width), height: pixels(format.height) };
}

/** The sheet in scene units: the longest side is always the same, so designs do not depend on it. */
export function sceneSize({ width, height }: Format): { width: number; height: number } {
  const scale = SCENE_SIDE / Math.max(width, height);
  // As fine as scenes are written. Whole units would leave a gap of a pixel on large sheets.
  const fine = (value: number) => Math.round(value * scale * 100) / 100;
  return { width: fine(width), height: fine(height) };
}

/** Why a sheet cannot be made, or `null` if it can. */
export function formatProblem(format: Format): string | null {
  const { width, height } = pixelSize(format);
  if (!(width > 0 && height > 0)) return 'Enter a width and a height.';
  if (Math.min(width, height) < SIDE.min) return `Each side needs at least ${SIDE.min} pixels.`;
  if (Math.max(width, height) > SIDE.max) {
    return `No side can have more than ${SIDE.max} pixels. Lower the size or the resolution.`;
  }
  if (Math.max(width / height, height / width) > MAX_ASPECT) {
    return `One side can be at most ${MAX_ASPECT} times as long as the other.`;
  }
  return null;
}
