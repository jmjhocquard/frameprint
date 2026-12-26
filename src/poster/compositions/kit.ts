import type { Rgb } from '../../core/color.ts';
import { chroma, contrast, fromLab, parseHex, toHex, toLab } from '../../core/color.ts';
import type { Frame } from '../../core/film.ts';
import type { Edition, Param } from '../../doc/document.ts';
import { bestCut, type Focus, pickFrom, type Reel } from '../eye.ts';
import type { PaletteColor } from '../palette.ts';
import type { Box, Node, Point, Zone } from '../scene.ts';
import { divide, onCircle } from '../shapes.ts';

/** A setting of a composition. The inspector makes its controls from these. */
export type Control = {
  id: string;
  label: string;
  /** What posters of the first edition have where they say nothing, if it is not `value`. */
  first?: Param;
} & (
  | {
      kind: 'range';
      min: number;
      max: number;
      step: number;
      value: number;
      /** `%` shows a fraction as a percentage. */
      unit?: '%' | '°';
      /** Shown in the place of the lowest value, such as `Auto`. */
      least?: string;
    }
  | { kind: 'choice'; options: readonly (readonly [value: string, label: string])[]; value: string }
  | { kind: 'switch'; value: boolean }
);

/** A passage of the poster: samples next to each other that look alike. */
export interface Passage {
  /** Places among the samples: the first, and one past the last. */
  from: number;
  to: number;
  /** Its part of the whole, 0 to 1. */
  part: number;
}

export interface TextOptions {
  align?: 'left' | 'center' | 'right';
  color?: string;
  /** Sets it in the font of the title instead of that of the small text. */
  isDisplay?: boolean;
}

/** What a composition can draw with. Boxes are in units of the sheet. */
export interface Studio {
  edition: Edition;
  /** The place for the artwork, with the bleed if it reaches the edge of the sheet. */
  area: Box;
  /** The short side of the sheet, for lengths that have to look the same in every format. */
  short: number;
  /** One for every sample, in the order of the poster. Those not read yet are blank. */
  samples: readonly Frame[];
  isRead(index: number): boolean;
  /** Whether the user put it into the poster by hand. */
  isKept(index: number): boolean;
  duration: number;
  /** What single pictures are compared with, to find the best ones. */
  reel: Reel;
  /** The colors of the film, after all settings. Never empty. */
  palette: readonly PaletteColor[];
  /** The one color that speaks for a sample. */
  tone(frame: Frame): string;
  /** A measured color with the user's light, contrast and saturation. */
  color(rgb: Rgb): string;
  paper: string;
  ink: string;
  quiet: string;
  /** At most `count` passages that look alike. */
  passages(count: number): Passage[];
  /** The main colors of some samples, lightest first. Colors too small to be seen are left out. */
  colorsOf(frames: readonly Frame[], count: number): { hex: string; share: number }[];
  /** A picture that fills a box. `focus` is the part that stays in view, 0 to 1. */
  picture(frame: Frame, box: Box, focus?: Focus, zoom?: number): Node;
  /** The height of capitals in the font of the title, in ems. */
  capital: number;
  write(text: string, x: number, y: number, size: number, options?: TextOptions): Node[];
  /**
   * Outlines of the title as large as fits a box, line by line, over and over if there is room.
   * Empty without a title, or if only the system has its letters.
   */
  lettering(box: Box, isJustified: boolean, repeats: boolean): { d: string; box: Box }[];
  num(id: string): number;
  str(id: string): string;
  on(id: string): boolean;
}

export interface Drawing {
  nodes: Node[];
  zones: Zone[];
  /** The one picture that it is built around, and the shape in which it shows. */
  chosen?: { index: number; aspect: number };
}

export type Group = 'Color' | 'Photograph' | 'Abstract' | 'Type' | 'Analysis';

export interface Composition {
  id: string;
  label: string;
  group: Group;
  /** What of the film it shows, in a few words. */
  note: string;
  /** Whether it looks right up to the edges of the sheet. Others keep a margin. */
  bleeds: boolean;
  /** The choice with which it reaches the edges after all, if there is one. */
  bleedsWith?: readonly [control: string, value: string];
  /** Whether each sample shows as one color, so that the choice of reading changes it. */
  usesMethod: boolean;
  /** How the running time is told in the small print, if the artwork shows it as well. */
  time?(film: { duration: number }): string;
  /** What the small print has to add about the colors, for some settings. */
  remark?(values: ParamValues | undefined): string | null;
  /** Whether it draws the title itself, so that the layout leaves it out. */
  drawsTitle?: boolean;
  /** Whether pictures of the film are part of it. */
  usesPictures?: boolean;
  controls: readonly Control[];
  /** Colors the whole sheet instead of the paper that was chosen. */
  ground?(studio: Pick<Studio, 'palette' | 'num'>): string;
  draw(studio: Studio): Drawing;
}

export type ParamValues = Readonly<Record<string, Param>>;

/** The controls of a composition with the usual values that they have in an edition. */
export const controlsOf = ({ controls }: Composition, edition: Edition): readonly Control[] =>
  edition === 1
    ? controls.map((control) =>
        control.first === undefined ? control : ({ ...control, value: control.first } as Control),
      )
    : controls;

/** Whether a control counts something, such as columns, so that parts make no sense. */
export const isCounted = (control: Control): boolean =>
  control.kind === 'range' && !control.unit && Number.isInteger(control.step);

/** The value of a control, or its default if there is none that it accepts. */
export function paramOf(control: Control, values: ParamValues | undefined): Param {
  const value = values?.[control.id];
  switch (control.kind) {
    case 'range':
      if (typeof value !== 'number') return control.value;
      return Math.min(
        control.max,
        Math.max(control.min, isCounted(control) ? Math.round(value) : value),
      );
    case 'choice':
      return control.options.some(([id]) => id === value) ? (value as string) : control.value;
    case 'switch':
      return typeof value === 'boolean' ? value : control.value;
  }
}

/** Whether an artwork looks right up to the edges of the sheet with these settings. */
export function bleedsOf(
  composition: Composition,
  values: ParamValues | undefined,
  edition: Edition,
): boolean {
  const [id, value] = composition.bleedsWith ?? [];
  const control = controlsOf(composition, edition).find((own) => own.id === id);
  return composition.bleeds || (control !== undefined && paramOf(control, values) === value);
}

type Extra = { unit?: '%' | '°'; least?: string; first?: number };
export const range = (
  id: string,
  label: string,
  [min, max, step]: readonly [number, number, number],
  value: number,
  extra: Extra = {},
): Control => ({ kind: 'range', id, label, min, max, step, value, ...extra });
export const choice = (
  id: string,
  label: string,
  options: readonly (readonly [string, string])[],
  value = options[0]?.[0] as string,
  extra: { first?: string } = {},
): Control => ({ kind: 'choice', id, label, options, value, ...extra });
export const toggle = (
  id: string,
  label: string,
  value: boolean,
  extra: { first?: boolean } = {},
): Control => ({ kind: 'switch', id, label, value, ...extra });

export const AXIS = choice('axis', 'Direction', [
  ['x', 'Upright'],
  ['y', 'Level'],
]);
export const WEIGHT = choice('weight', 'Width', [
  ['equal', 'Equal'],
  ['time', 'By duration'],
  ['change', 'By change'],
  ['light', 'By light'],
]);

/** How much room each sample gets, by what the film does at that moment. */
export function weightsOf(samples: readonly Frame[], by: string, duration: number): number[] {
  switch (by) {
    case 'time': {
      // From the middle between a moment and the one before it to the middle after it.
      const times = samples.map(({ time }) => time).sort((a, b) => a - b);
      return samples.map(({ time }) => {
        const i = times.indexOf(time);
        const from = i > 0 ? ((times[i - 1] as number) + time) / 2 : 0;
        const to = i < times.length - 1 ? ((times[i + 1] as number) + time) / 2 : duration;
        return Math.max(to - from, duration / 2000);
      });
    }
    case 'change': {
      const changes = samples.map((frame, i) => {
        const other = samples[i - 1] ?? samples[i + 1];
        if (!other) return 1;
        const [p, q] = [toLab(frame.average), toLab(other.average)];
        return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      });
      const mean = changes.reduce((sum, c) => sum + c, 0) / changes.length;
      return changes.map((c) => c + mean * 0.35 + 1e-6);
    }
    case 'light':
      return samples.map(({ light }) => 0.08 + light.mean ** 1.6);
    default:
      return samples.map(() => 1);
  }
}

/** Neighboring bands lie over each other by this much, so that no paper can show between them. */
const LAP = 2;

/** Boxes side by side along an axis. Without a gap, each runs on below the next one. */
export function bands(area: Box, axis: string, parts: readonly number[], gap = 0): Box[] {
  const isAcross = axis === 'x';
  const [start, length] = isAcross ? [area.x, area.w] : [area.y, area.h];
  const cuts = divide(start, length + gap, parts);
  return parts.map((_, i) => {
    const from = cuts[i] as number;
    const size = Math.max(0, (cuts[i + 1] as number) - from - gap);
    const lap = gap > 0 || i === parts.length - 1 ? 0 : LAP;
    return isAcross
      ? { x: from, y: area.y, w: size + lap, h: area.h }
      : { x: area.x, y: from, w: area.w, h: size + lap };
  });
}

export const boxZones = (boxes: readonly Box[], studio: Studio): Zone[] =>
  boxes.flatMap((box, index): Zone[] =>
    studio.isRead(index) ? [{ kind: 'box', index, ...box }] : [],
  );

/** `count` samples spread evenly over all of them, by their places. */
export function thin(total: number, count: number): number[] {
  const n = Math.max(1, Math.min(total, Math.round(count)));
  return Array.from({ length: n }, (_, i) => Math.floor(((i + 0.5) * total) / n));
}

/** The same, but a picture that was put into the poster by hand comes before its neighbors. */
export function thinned(studio: Studio, count: number): number[] {
  const total = studio.samples.length;
  const usual = thin(total, count);
  const cut = (i: number) => Math.floor((i * total) / usual.length);
  return usual.map((own, i) => keptIn(studio, { from: cut(i), to: cut(i + 1) }) ?? own);
}

/** Equal parts of the samples. */
export const acts = (total: number, wanted: number): Passage[] => {
  const count = Math.min(total, wanted);
  const cut = (i: number) => Math.floor((i * total) / count);
  return Array.from({ length: count }, (_, i) => ({
    ...{ from: cut(i), to: cut(i + 1), part: 1 / count },
  }));
};

/** Picks the column count with the fewest empty cells, then the cell shape nearest `aspect`. */
export function gridColumns(area: Box, count: number, aspect: number): number {
  let best = { columns: 1, empty: Number.POSITIVE_INFINITY, distance: Number.POSITIVE_INFINITY };
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const empty = rows * columns - count;
    const distance = Math.abs(Math.log(area.w / columns / (area.h / rows) / aspect));
    // One long row fits any number, but it is no grid.
    if (distance > 1.4 && columns < count) continue;
    if (empty < best.empty || (empty === best.empty && distance < best.distance)) {
      best = { columns, empty, distance };
    }
  }
  return best.columns;
}

/** Cells in reading order. Without a gap they lie over each other a little. */
export function cells(
  area: Box,
  count: number,
  gap: number,
  aspect: number,
  columns = gridColumns(area, count, aspect),
): Box[] {
  const rows = Math.ceil(count / columns);
  const [w, h] = [(area.w + gap) / columns, (area.h + gap) / rows];
  const lap = gap > 0 ? 0 : LAP;
  return Array.from({ length: count }, (_, i) => {
    const [column, row] = [i % columns, Math.floor(i / columns)];
    return {
      x: area.x + column * w,
      y: area.y + row * h,
      w: w - gap + (column < columns - 1 ? lap : 0),
      h: h - gap + (row < rows - 1 ? lap : 0),
    };
  });
}

export const PICK = choice('pick', 'Moment', [
  ['strong', 'Strongest'],
  ['vivid', 'Most colorful'],
  ['light', 'Lightest'],
  ['dark', 'Darkest'],
  ['hand', 'Chosen by hand'],
]);
export const MOMENT = range('moment', 'Place in the film', [0, 1, 0.01], 0.5, { unit: '%' });

/** A color moved away from the paper, only as far as it takes to tell it from it. */
export function setOff(hex: string, paper: string, least: number): string {
  const under = parseHex(paper) as Rgb;
  const [light, a, b] = toLab(parseHex(hex) as Rgb);
  const isUp = contrast([255, 255, 255], under) > contrast([0, 0, 0], under);
  let shown = hex;
  for (let l = light; contrast(parseHex(shown) as Rgb, under) < least; ) {
    l += isUp ? 0.02 : -0.02;
    if (l < 0 || l > 1) break;
    shown = toHex(fromLab([l, a, b]));
  }
  return shown;
}

/** How well a single picture would carry a poster: light and dark, color, and something in it. */
function strength(frame: Frame): number {
  const { light, chroma: color, palette } = frame;
  const range = light.high - light.low;
  const variety = 1 - (palette[0]?.share ?? 1);
  const isSeen = Math.min(1, Math.max(0, (light.mean - 0.12) / 0.2));
  return (range + color * 2.2 + variety * 0.35) * isSeen;
}

/** Which part of a picture shows, from its left or upper edge. Below 0 it is the best one. */
export const focusOn = (label: string, first: number): Control =>
  range('focus', label, [-0.01, 1, 0.01], -0.01, { unit: '%', least: 'Auto', first });
export const FOCUS = focusOn('Part in view', 0.5);

/** A picture that fills a box and shows its best part, or in the first edition its middle. */
export function show(studio: Studio, frame: Frame, box: Box, zoom = 1): Node {
  if (studio.edition === 1) return studio.picture(frame, box, [0.5, 0.5], zoom);
  return studio.picture(frame, box, bestCut(frame, box.w / box.h).focus, zoom);
}

/** The same for artworks with the control `FOCUS`. */
export function showPart(studio: Studio, frame: Frame, box: Box, zoom = 1): Node {
  const by = studio.num('focus');
  const aspect = box.w / box.h;
  if (by < 0) return studio.picture(frame, box, bestCut(frame, aspect).focus, zoom);
  // It can only move in the direction in which something is cut off.
  const isLow = studio.edition > 1 && aspect > frame.aspect;
  return studio.picture(frame, box, isLow ? [0.5, by] : [by, 0.5], zoom);
}

/**
 * The place, from `from` up to `to`, of the picture that is best for a box of this shape, and shows
 * something else than those that were `taken`. One that was put there by hand comes first.
 */
export function bestIn(
  studio: Studio,
  { from, to }: { from: number; to: number },
  aspect: number,
  taken: readonly number[] = [],
): number {
  const { edition, samples, reel } = studio;
  if (edition === 1) return bestOf(samples, from, to);
  const kept = keptIn(studio, { from, to }, taken);
  if (kept !== null) return kept;
  const among = Array.from({ length: to - from }, (_, i) => from + i);
  return pickFrom(samples, among, aspect, reel, taken);
}

/** The first picture of a passage that was put into the poster by hand, if it has one. */
export function keptIn(
  { edition, isKept }: Studio,
  { from, to }: { from: number; to: number },
  taken: readonly number[] = [],
): number | null {
  if (edition === 1) return null;
  for (let i = from; i < to; i++) if (isKept(i) && !taken.includes(i)) return i;
  return null;
}

/**
 * The best picture of every passage, each unlike the `recent` ones before it. One that was put there
 * by hand takes the place of the best one of its passage, and the others stay as they were.
 */
export function bestOfEach(
  studio: Studio,
  parts: readonly { from: number; to: number }[],
  aspect: (i: number) => number,
  { recent = parts.length, nth = 1 } = {},
): number[] {
  const free: Studio = { ...studio, isKept: () => false };
  const usual: number[] = [];
  return parts.map((part, i) => {
    const before = usual.slice(-recent);
    const passed: number[] = [];
    let index = bestIn(free, part, aspect(i), before);
    // The second best, and so on, as far as there are any.
    while (passed.length + 1 < nth && !passed.includes(index)) {
      passed.push(index);
      index = bestIn(free, part, aspect(i), [...before, ...passed]);
    }
    usual.push(index);
    return keptIn(studio, part) ?? index;
  });
}

/** The place of the picture that a composition is built around, in a box of the given shape. */
export function pickSample(studio: Studio, aspect: number): number {
  const { samples } = studio;
  const pick = studio.str('pick');
  if (pick === 'hand') return Math.round(studio.num('moment') * (samples.length - 1));
  if (pick === 'strong') return bestIn(studio, { from: 0, to: samples.length }, aspect);
  const score: Record<string, (frame: Frame) => number> = {
    vivid: (frame) => frame.chroma + chroma(toLab(frame.vivid)) * 0.3,
    light: (frame) => frame.light.mean,
    dark: (frame) => (frame.light.high > 0.35 ? -frame.light.mean : -2),
  };
  return bestOf(samples, 0, samples.length, score[pick] ?? strength);
}

/** The place, from `from` up to `to`, of the sample with the highest score. */
export function bestOf(
  samples: readonly Frame[],
  from: number,
  to: number,
  score = strength,
): number {
  let best = from;
  for (let i = from; i < to; i++) {
    if (score(samples[i] as Frame) > score(samples[best] as Frame)) best = i;
  }
  return best;
}

/** The mean of a few neighboring values out of 0 to 1, repeatable for the same numbers. */
export function chance(seed: number, n: number): number {
  let x = Math.imul((seed + 1) * 374761393 + (n + 1) * 668265263, 1274126177);
  x = Math.imul(x ^ (x >>> 15), 2246822519);
  return ((x ^ (x >>> 13)) >>> 0) / 4294967296;
}

/** `m:ss`, or `h:mm:ss` for the longer ones. */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const [h, m, s] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60];
  const two = (value: number) => String(value).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** Places discs close together, the largest first, each as near to the middle as it can be. */
function pack(sizes: readonly number[], aspect: number, spacing: number): Point[] {
  const order = sizes.map((_, i) => i).sort((a, b) => (sizes[b] as number) - (sizes[a] as number));
  const placed: { i: number; x: number; y: number }[] = [];
  for (const i of order) {
    const r = (sizes[i] as number) * spacing;
    let best: { x: number; y: number; cost: number } | null = null;
    // Every place at which a disc touches one that is there already.
    const around = placed.length ? placed : [{ i: -1, x: 0, y: 0 }];
    for (const other of around) {
      const reach = other.i < 0 ? 0 : (sizes[other.i] as number) * spacing + r;
      for (let k = 0; k < 72; k++) {
        const [x, y] = onCircle(other.x, other.y, reach, (k + (i % 7) / 7) / 72);
        const isFree = placed.every(
          (p) =>
            Math.hypot(p.x - x, p.y - y) >=
            (sizes[p.i] as number) * spacing + r - 1e-6 * reach - 1e-9,
        );
        const cost = Math.hypot(x / Math.sqrt(aspect), y * Math.sqrt(aspect));
        if (isFree && (!best || cost < best.cost)) best = { x, y, cost };
      }
    }
    placed.push({ i, x: best?.x ?? 0, y: best?.y ?? 0 });
  }
  const places: Point[] = sizes.map(() => [0, 0]);
  for (const { i, x, y } of placed) places[i] = [x, y];
  return places;
}

/** Discs of the given relative sizes, close together, as large as the area allows. */
export function packDiscs(sizes: readonly number[], area: Box, spacing: number) {
  const places = pack(sizes, area.w / area.h, 1 + spacing);
  const edge = (axis: 0 | 1, sign: 1 | -1) =>
    Math.max(...places.map((p, i) => sign * p[axis] + (sizes[i] as number)));
  const [right, left, down, up] = [edge(0, 1), edge(0, -1), edge(1, 1), edge(1, -1)];
  const scale = Math.min(area.w / (right + left), area.h / (down + up));
  return places.map(([x, y], i) => ({
    cx: area.x + area.w / 2 + (x - (right - left) / 2) * scale,
    cy: area.y + area.h / 2 + (y - (down - up) / 2) * scale,
    r: (sizes[i] as number) * scale,
  }));
}
