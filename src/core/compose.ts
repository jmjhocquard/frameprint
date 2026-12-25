import { findScenes } from './acts.ts';
import {
  clusterColors,
  fromLab,
  type Lab,
  labDistance,
  type Method,
  mostVivid,
  toHex,
  toLab,
} from './color.ts';
import type { Frame } from './film.ts';
import { formatTime } from './sampling.ts';
import type { Box, Measure, Scene, Shape, Zone } from './scene.ts';
import {
  CAP,
  cleanTitle,
  type FittedTitle,
  fitTitle,
  inkFor,
  type Line,
  setLines,
} from './type.ts';

export type Layout =
  | 'barcode'
  | 'rows'
  | 'horizon'
  | 'rings'
  | 'strata'
  | 'scenes'
  | 'squares'
  | 'grid'
  | 'contact'
  | 'palette';
export type RatioId = '2:3' | '3:4' | '1:1' | '4:3' | '16:9';
export type { Method };

export const LONGEST_SIDE = 3000;

const RATIOS: Record<RatioId, readonly [w: number, h: number]> = {
  '2:3': [2, 3],
  '3:4': [3, 4],
  '1:1': [1, 1],
  '4:3': [4, 3],
  '16:9': [16, 9],
};

export interface PosterInput {
  /** One entry per sample; `null` marks a sample that has not been read yet. */
  samples: readonly (Frame | null)[];
  duration: number;
  method: Method;
  synthetic: boolean;
  title: string;
  layout: Layout;
  ratio: RatioId;
  background: string;
}

export function posterSize(ratio: RatioId): { width: number; height: number } {
  const [w, h] = RATIOS[ratio];
  const scale = LONGEST_SIDE / Math.max(w, h);
  return { width: Math.round(w * scale), height: Math.round(h * scale) };
}

/** Layouts that give every sample one color, so the choice of reading changes them. */
export const usesMethod = (layout: Layout): boolean =>
  layout === 'barcode' || layout === 'rows' || layout === 'grid' || layout === 'rings';

/** Papers mixed from the film itself, so they change with it. */
export const FILM_LIGHT = 'film-light';
export const FILM_DARK = 'film-dark';

/** The hex value of a paper. Film papers take the hue of the film's most telling main color. */
export function paperHex(background: string, frames: readonly Frame[]): string {
  if (background !== FILM_LIGHT && background !== FILM_DARK) return background;
  const light = background === FILM_LIGHT;
  const [, a, b] = frames.length > 0 ? mostVivid(mainColors(frames, PALETTE_COLORS)) : [0, 0, 0];
  const strength = Math.min(1, (light ? 0.018 : 0.045) / Math.max(1e-6, Math.hypot(a, b)));
  return hexOf([light ? 0.945 : 0.25, a * strength, b * strength]);
}

const SCENE_COUNT = 9;
/** Scenes shorter than this part of the film would print as slivers. */
const SHORTEST_SCENE = 0.04;
/** Colors that fill less of a scene than this would print as stray lines. */
const LEAST_SHARE = 0.04;
/** Colors that fill less of a frame than this would print as hairlines around the next one. */
const LEAST_RING = 0.02;
const STRATA_COLORS = 8;
/** How far Strata looks to either side of a moment, as a part of the film. */
const STRATA_BLUR = 0.022;
const PALETTE_COLORS = 8;
/** Over a whole film grays outweigh everything, so hue counts for more than lightness. */
const FILM_HUE = 2.5;

/** The lines printed beside the title. They have to stay true for every layout. */
export function posterFacts(
  input: Pick<PosterInput, 'samples' | 'duration' | 'method' | 'layout' | 'synthetic'>,
): string[] {
  const { samples, duration, method, layout, synthetic } = input;
  const [first, last] = [samples[0], samples.at(-1)];
  // Not always an even part of the running time: a film's picture can start late.
  // On average: the frames of a film stand at whole steps, so single distances jump.
  const interval =
    first && last && first !== last
      ? (last.time - first.time) / (samples.length - 1)
      : duration / samples.length;
  const colors: Partial<Record<Layout, string>> = {
    horizon: 'Average colors, top to bottom',
    strata: 'Main colors by share over time',
    scenes: 'Main colors by share and running time',
    squares: 'Up to four colors per frame, by area',
    contact: 'Pictures in order, left to right',
    palette: "Main colors, and each frame's average",
  };
  const single = {
    average: 'Average color of each frame',
    dominant: 'Dominant color of each frame',
    vivid: 'Most vivid main color of each frame',
    muted: 'Calmest main color of each frame',
    typical: 'Most typical main color of each frame',
    highlight: 'Lightest tenth of each frame',
    shadow: 'Darkest tenth of each frame',
  };
  return [
    `Running time ${duration < 60 ? formatTime(duration) : formatTime(duration).replace(/\.\d$/, '')}`,
    `${samples.length} samples, one every ${interval.toFixed(interval < 0.1 ? 3 : interval < 10 ? 2 : 1)} s`,
    colors[layout] ?? single[method],
    ...(synthetic ? ['Synthetic demo'] : []),
  ];
}

/** Splits `length` into `count` runs on whole pixels, with no gap, overlap or remainder. */
function edges(start: number, length: number, count: number): number[] {
  return Array.from({ length: count + 1 }, (_, i) => start + Math.round((length * i) / count));
}

/** Splits `length` in proportion to `parts`, again on whole pixels. */
function divide(start: number, length: number, parts: readonly number[]): number[] {
  const total = parts.reduce((sum, part) => sum + part, 0);
  let sum = 0;
  const cuts = parts.map((part) => {
    sum += part;
    return start + Math.round((length * sum) / total);
  });
  return [start, ...cuts];
}

const span = (cuts: number[], i: number) => {
  const from = cuts[i] as number;
  return { from, size: (cuts[i + 1] as number) - from };
};

interface Art {
  shapes: Shape[];
  zones: Zone[];
  texts?: Line[];
}
type Samples = PosterInput['samples'];

/** One full-length stripe per sample, side by side along the axis. */
function stripeBoxes(area: Box, count: number, axis: 'x' | 'y'): (Box & { index: number })[] {
  const cuts = edges(area[axis], axis === 'x' ? area.w : area.h, count);
  return Array.from({ length: count }, (_, index) => {
    const { from, size } = span(cuts, index);
    return axis === 'x'
      ? { index, x: from, y: area.y, w: size, h: area.h }
      : { index, x: area.x, y: from, w: area.w, h: size };
  });
}

const zonesOf = (boxes: readonly (Box & { index: number })[], samples: Samples): Zone[] =>
  boxes.filter(({ index }) => samples[index]).map((box) => ({ kind: 'box', ...box }));

function stripes(area: Box, samples: Samples, method: Method, axis: 'x' | 'y'): Art {
  const boxes = stripeBoxes(area, samples.length, axis);
  return {
    zones: zonesOf(boxes, samples),
    shapes: boxes.flatMap(({ index, ...box }): Shape[] => {
      const frame = samples[index];
      return frame ? [{ kind: 'rect', ...box, fill: toHex(frame[method]) }] : [];
    }),
  };
}

/** Each frame blurred sideways into one column, so skies stay above seas. */
function horizon(area: Box, samples: Samples): Art {
  const boxes = stripeBoxes(area, samples.length, 'x');
  return {
    zones: zonesOf(boxes, samples),
    shapes: boxes.flatMap(({ index, ...box }): Shape[] => {
      const frame = samples[index];
      return frame ? [{ kind: 'rect', ...box, fill: frame.profile.map(toHex) }] : [];
    }),
  };
}

/** Picks the column count with the fewest empty cells, then the cell shape nearest `aspect`. */
export function gridColumns(area: Box, count: number, aspect = 4 / 3): number {
  let best = { columns: 1, empty: Number.POSITIVE_INFINITY, distance: Number.POSITIVE_INFINITY };
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const empty = rows * columns - count;
    const distance = Math.abs(Math.log(area.w / columns / (area.h / rows) / aspect));
    if (empty < best.empty || (empty === best.empty && distance < best.distance)) {
      best = { columns, empty, distance };
    }
  }
  return best.columns;
}

function cells(area: Box, count: number, gap: number, aspect: number): (Box & { index: number })[] {
  const columns = gridColumns(area, count, aspect);
  const xs = edges(area.x, area.w + gap, columns);
  const ys = edges(area.y, area.h + gap, Math.ceil(count / columns));
  return Array.from({ length: count }, (_, index) => {
    const x = span(xs, index % columns);
    const y = span(ys, Math.floor(index / columns));
    return { index, x: x.from, y: y.from, w: x.size - gap, h: y.size - gap };
  });
}

/** One block of color per sample, edge to edge like a color-field painting. */
function grid(area: Box, samples: Samples, method: Method): Art {
  const boxes = cells(area, samples.length, 0, 4 / 3);
  return {
    zones: zonesOf(boxes, samples),
    shapes: boxes.flatMap(({ index, ...box }): Shape[] => {
      const frame = samples[index];
      return frame ? [{ kind: 'rect', ...box, fill: toHex(frame[method]) }] : [];
    }),
  };
}

/**
 * The main colors of every frame as nested rectangles. Up to four are drawn, so their visible areas
 * match their shares of each other; otherwise the innermost would take the area of the rest.
 */
function squares(area: Box, samples: Samples, gap: number): Art {
  const boxes = cells(area, samples.length, gap, 1);
  return {
    zones: zonesOf(boxes, samples),
    shapes: boxes.flatMap(({ index, ...box }): Shape[] => {
      const frame = samples[index];
      if (!frame) return [];
      const four = frame.palette.slice(0, 4);
      const least = LEAST_RING * four.reduce((sum, { share }) => sum + share, 0);
      const colors = four.filter(({ share }) => share >= least);
      const whole = colors.reduce((sum, { share }) => sum + share, 0);
      let left = whole;
      return colors.map(({ rgb, share }): Shape => {
        // Subtracting shares can end a hair below zero.
        const scale = Math.sqrt(Math.max(0, left / whole));
        left -= share;
        const [w, h] = [Math.round(box.w * scale), Math.round(box.h * scale)];
        // The nest sits low, the way Albers hung his squares.
        const x = box.x + Math.round((box.w - w) / 2);
        const y = box.y + Math.round((box.h - h) * 0.72);
        return { kind: 'rect', x, y, w, h, fill: toHex(rgb) };
      });
    }),
  };
}

const circle = (cx: number, cy: number, r: number) =>
  `M${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}Z`;

/** One ring per sample, from the first at the center to the last at the rim, like a tree. */
function rings(center: { x: number; y: number; r: number }, samples: Samples, method: Method): Art {
  const { x: cx, y: cy, r } = center;
  const core = r * 0.1;
  const radius = (i: number) => Number((core + ((r - core) * i) / samples.length).toFixed(2));
  const shapes: Shape[] = [];
  const zones: Zone[] = [];
  for (let index = samples.length - 1; index >= 0; index--) {
    const frame = samples[index];
    if (!frame) continue;
    const outer = radius(index + 1);
    shapes.push({ kind: 'path', d: circle(cx, cy, outer), fill: toHex(frame[method]) });
    zones.push({ kind: 'ring', index, cx, cy, inner: index === 0 ? 0 : radius(index), outer });
  }
  return { shapes, zones };
}

const read = (samples: Samples) => samples.filter((frame) => frame !== null);

/** The main colors of a run of frames, and what share of their area each one covers. */
function mainColors(frames: readonly Frame[], size: number) {
  return clusterColors(
    frames.flatMap((f) => f.palette.map(({ rgb, share }) => ({ lab: toLab(rgb), weight: share }))),
    size,
    FILM_HUE,
  );
}

/** The index of the color that looks most like `lab`. */
function nearest(lab: Lab, colors: readonly { lab: Lab }[]): number {
  const distances = colors.map((c) => labDistance(lab, c.lab, FILM_HUE));
  return distances.indexOf(Math.min(...distances));
}

const hexOf = (lab: Lab) => toHex(fromLab(lab));

const n = (v: number) => Number(v.toFixed(1));

/**
 * A smooth line through points in rising `xs`, as SVG curves. Each slope is the mean of its two
 * neighbors, capped at three times the gentler one (Fritsch and Carlson), so the line never
 * overshoots a point.
 */
function curve(xs: readonly number[], ys: readonly number[]): string {
  const at = (list: readonly number[], i: number) => list[i] as number;
  const rise = xs.slice(1).map((x, i) => (at(ys, i + 1) - at(ys, i)) / (x - at(xs, i)));
  const slope = ys.map((_, i) => {
    const before = rise[i - 1] ?? rise[i] ?? 0;
    const after = rise[i] ?? before;
    if (before * after <= 0) return 0;
    const gentler = Math.min(Math.abs(before), Math.abs(after));
    return Math.sign(before) * Math.min(Math.abs(before + after) / 2, 3 * gentler);
  });
  return rise
    .map((_, i) => {
      const [x, y, toX, toY] = [at(xs, i), at(ys, i), at(xs, i + 1), at(ys, i + 1)];
      const third = (toX - x) / 3;
      const [c1, c2] = [y + at(slope, i) * third, toY - at(slope, i + 1) * third];
      return `C${n(x + third)} ${n(c1)} ${n(toX - third)} ${n(c2)} ${n(toX)} ${n(toY)}`;
    })
    .join('');
}

/** Averages every row with its neighbors, weighted by a bell curve `sigma` rows wide. */
function blur(rows: readonly number[][], sigma: number): number[][] {
  const reach = Math.ceil(sigma * 3);
  return rows.map((row, i) => {
    const near = rows.slice(Math.max(0, i - reach), i + reach + 1);
    const first = Math.max(0, i - reach);
    const weights = near.map((_, k) => Math.exp(-((first + k - i) ** 2) / (2 * sigma ** 2)));
    const total = weights.reduce((sum, w) => sum + w, 0);
    return row.map(
      (_, c) =>
        near.reduce((sum, r, k) => sum + (r[c] as number) * (weights[k] as number), 0) / total,
    );
  });
}

/** Continues the line from `inner` through `edge` for half a step, as shares of a whole. */
function extend(edge: readonly number[], inner: readonly number[]): number[] {
  const row = edge.map((v, k) => Math.max(0, v + (v - (inner[k] as number)) / 2));
  const total = row.reduce((sum, v) => sum + v, 0);
  return row.map((v) => v / total);
}

/** The film's main colors as layers, dark below light, each as thick as its share at the time. */
function strata(area: Box, samples: Samples, paper: string): Art {
  const boxes = stripeBoxes(area, samples.length, 'x');
  const frames = read(samples);
  const colors = mainColors(frames, STRATA_COLORS).sort((p, q) => q.lab[0] - p.lab[0]);
  if (colors.length === 0) return { shapes: [], zones: [] };
  const counted = frames.map((frame) => {
    const row = colors.map(() => 0);
    for (const { rgb, share } of frame.palette) {
      const home = nearest(toLab(rgb), colors);
      row[home] = (row[home] as number) + share;
    }
    return row;
  });
  // By the length of the whole film, so the shapes hold still while an import adds frames.
  const shares = blur(counted, Math.max(1, samples.length * STRATA_BLUR));
  const [start, end] = [shares[0] as number[], shares.at(-1) as number[]];
  const last = boxes[frames.length - 1] as Box;
  // Points sit in the middle of their stripes. One more at each end carries the line on.
  const xs = [
    area.x,
    ...boxes.slice(0, frames.length).map((box) => box.x + box.w / 2),
    last.x + last.w,
  ];
  const rows = [extend(start, shares[1] ?? start), ...shares, extend(end, shares.at(-2) ?? end)];
  // Two edges closer than this would leave a hairline of the color between them.
  const thin = 4;
  const heights = rows.map((row) => {
    let above = 0;
    return row.map((share, k) => {
      // The top layer always starts at the edge of the sheet, or paper would show above it.
      if (k === 0) {
        above += share;
        return area.y;
      }
      const y = area.h * above;
      above += share;
      // Near the top an edge slides out of the sheet. Elsewhere, where a layer thins out, its
      // edge ducks under the next one.
      const clear = y < thin ? Math.max(0, 2 * y - thin) : y;
      return area.y + Math.min(area.h + thin, clear + Math.max(0, thin - area.h * share));
    });
  });
  const top = (k: number) => {
    const ys = heights.map((row) => row[k] as number);
    return `M${area.x} ${n(ys[0] as number)}${curve(xs, ys)}`;
  };
  // Every layer runs on below the art and the next one covers it, so no seam can show. A strip
  // of paper cuts them all off at once: at most sizes the edges of eight stacked layers fall
  // between two pixels, and the lightest would shine through as a line.
  const base = area.y + area.h;
  const under = base + 8;
  const layers = colors.map(({ lab }, k): Shape => {
    return { kind: 'path', d: `${top(k)}V${under}H${area.x}Z`, fill: hexOf(lab) };
  });
  const cut = { x: area.x, y: base, w: last.x + last.w - area.x, h: 12 };
  return {
    zones: zonesOf(boxes, samples),
    shapes: [...layers, { kind: 'rect', ...cut, fill: paper }],
  };
}

/** The colors that fill enough of a scene to be seen. The others count towards the nearest. */
function visibleColors(frames: readonly Frame[]): { lab: Lab; share: number }[] {
  const colors = mainColors(frames, 4);
  const kept = colors.filter(({ share }) => share >= LEAST_SHARE);
  for (const { lab, share } of colors.filter((c) => c.share < LEAST_SHARE)) {
    const home = kept[nearest(lab, kept)] as (typeof kept)[number];
    home.share += share;
  }
  return kept.sort((p, q) => q.lab[0] - p.lab[0]);
}

/** Passages that look alike, as wide as they are long, divided by the area of each color. */
function scenes(area: Box, samples: Samples): Art {
  const frames = read(samples);
  const boxes = stripeBoxes(area, samples.length, 'x');
  const shortest = Math.max(2, samples.length * SHORTEST_SCENE);
  const shapes = findScenes(frames, SCENE_COUNT, shortest).flatMap(({ from, to }): Shape[] => {
    const x = (boxes[from] as Box).x;
    const last = boxes[to - 1] as Box;
    const w = last.x + last.w - x;
    const colors = visibleColors(frames.slice(from, to));
    const cuts = divide(
      area.y,
      area.h,
      colors.map((c) => c.share),
    );
    return colors.map(({ lab }, k) => {
      const { from: y, size: h } = span(cuts, k);
      return { kind: 'rect', x, y, w, h, fill: hexOf(lab) };
    });
  });
  return { shapes, zones: zonesOf(boxes, samples) };
}

/** Pictures may lose this much of one side to fill the sheet, or the second if they must. */
const CROPS = [1.15, 1.3] as const;

/** Of the column counts that leave no empty cell, the one whose pictures fill the height best. */
function sheetOf(area: Box, count: number, gap: number, aspect: number, crop: number) {
  let best = { columns: 0, h: 0, spare: Number.POSITIVE_INFINITY };
  for (let columns = 1; columns <= count; columns++) {
    if (count % columns !== 0) continue;
    const rows = count / columns;
    const w = (area.w - gap * (columns - 1)) / columns;
    const room = (area.h - gap * (rows - 1)) / rows;
    if (room < w / aspect / crop) continue;
    const h = Math.min(room, (w / aspect) * crop);
    const spare = (room - h) * rows;
    if (spare < best.spare) best = { columns, h, spare };
  }
  return best;
}

/** Pictures from margin to margin, in rows like strips of film with the spare height between. */
function pictureBoxes(area: Box, count: number, gap: number, aspect: number) {
  const [first, second] = CROPS.map((crop) => sheetOf(area, count, gap, aspect, crop)) as [
    ReturnType<typeof sheetOf>,
    ReturnType<typeof sheetOf>,
  ];
  // Gaps over half a picture high would no longer read as one sheet.
  const isLoose = first.spare / Math.max(1, count / first.columns - 1) > first.h / 2;
  const best = isLoose ? second : first;
  const { columns, h } = best;
  // Pictures too tall for any of these are cropped to the cells of a plain sheet.
  if (columns === 0) return cells(area, count, gap, aspect);
  const rows = count / columns;
  const xs = edges(area.x, area.w + gap, columns);
  const height = Math.round(h);
  return Array.from({ length: count }, (_, index) => {
    const { from: x, size } = span(xs, index % columns);
    const row = Math.floor(index / columns);
    const y = area.y + (rows > 1 ? Math.round(((area.h - height) * row) / (rows - 1)) : 0);
    return { index, x, y, w: size - gap, h: height };
  });
}

/** Every sampled picture, in reading order. */
function contact(area: Box, samples: Samples, gap: number): Art {
  const aspect = samples.find((frame) => frame !== null)?.aspect ?? 16 / 9;
  const boxes = pictureBoxes(area, samples.length, gap, aspect);
  return {
    zones: zonesOf(boxes, samples),
    shapes: boxes.flatMap(({ index, ...box }): Shape[] => {
      const frame = samples[index];
      return frame ? [{ kind: 'image', ...box, href: frame.picture }] : [];
    }),
  };
}

/** The colors that make up the whole film as labeled chips, over the film itself. */
function palette(area: Box, samples: Samples, sheet: Sheet): Art {
  const { ink, quiet, credits } = sheet;
  const gap = Math.round(credits * 0.9);
  const label = Math.round(credits * (CREDIT_LEADING + 2.2));
  const strip = Math.round(area.h * 0.11);
  const film = stripes({ ...area, y: area.y + area.h - strip, h: strip }, samples, 'average', 'x');
  const colors = mainColors(read(samples), PALETTE_COLORS);
  const columns = area.w > area.h * 0.9 ? 4 : 2;
  const xs = edges(area.x, area.w + gap, columns);
  const ys = edges(area.y, area.h - strip, PALETTE_COLORS / columns);
  const texts: Line[] = [];
  const shapes = colors.map(({ lab, share }, k): Shape => {
    const across = span(xs, k % columns);
    const down = span(ys, Math.floor(k / columns));
    const fill = hexOf(lab);
    const box = { x: across.from, y: down.from, w: across.size - gap, h: down.size - label };
    const style = { font: 'credits' as const, size: credits, x: box.x };
    const baseline = box.y + box.h + credits * (CAP + 0.45);
    const percent = (share * 100).toFixed(share < 0.095 ? 1 : 0);
    texts.push({ ...style, text: fill, y: baseline, fill: ink });
    texts.push({
      ...style,
      text: `${percent}%`,
      y: baseline + credits * CREDIT_LEADING * 0.92,
      fill: quiet,
    });
    return { kind: 'rect', ...box, fill };
  });
  return { shapes: [...shapes, ...film.shapes], zones: film.zones, texts };
}

const CREDIT_LEADING = 1.22;

interface Sheet {
  width: number;
  height: number;
  short: number;
  margin: number;
  ink: string;
  quiet: string;
  /** Type size of the credits. */
  credits: number;
  title: string;
  facts: string[];
  measure: Measure;
}

const largestTitle = (sheet: Sheet) => sheet.short * 0.088;
const smallestTitle = (sheet: Sheet) => sheet.short * 0.034;

const sizeTitle = (sheet: Sheet, box: { w: number; h: number }): FittedTitle =>
  fitTitle(sheet.title, box, largestTitle(sheet), smallestTitle(sheet), sheet.measure);

/** Sets a title so that the ink of every line, not its bearing, starts at the margin. */
function setTitle(
  sheet: Sheet,
  { lines, size, leading }: FittedTitle,
  from: 'first' | 'last',
): Line[] {
  const { height, margin, ink, measure } = sheet;
  const baseline = from === 'first' ? margin + size * CAP : height - margin;
  const type = { font: 'title' as const, size, fill: ink };
  return setLines(lines, { x: margin, baseline, from }, type, leading).map((run) => ({
    ...run,
    x: run.x - measure.bearing(run.text, 'title', size),
  }));
}

/** The title and the credits share one last baseline and one top edge along the foot. */
function foot(sheet: Sheet): { top: number; texts: Line[] } {
  const { width, height, margin, ink, credits, title, facts, measure } = sheet;
  const block = credits * (3 * CREDIT_LEADING + CAP);
  const baseline = height - margin;
  const top = Math.round(baseline - block);
  const widest = Math.max(...facts.map((fact) => measure(fact, 'credits', credits)));
  const x = title ? width - margin - widest : margin;
  const style = { font: 'credits' as const, size: credits, fill: ink };
  const texts = setLines(facts, { x, baseline, from: 'last' }, style, CREDIT_LEADING);
  if (title)
    texts.unshift(...setTitle(sheet, sizeTitle(sheet, { w: x - margin * 2, h: block }), 'last'));
  return { top, texts };
}

/**
 * A caption column at the left: the title at the top and the credits at the bottom. Only for a
 * title that the column can hold; without one, or with a longer word, the foot reads better.
 */
function side(sheet: Sheet, inner: number, beside?: { w: number; h: number }): Line[] | null {
  const { height, margin, ink, title, facts, measure } = sheet;
  if (!title) return null;
  const base = sheet.credits;
  const widest = Math.max(...facts.map((fact) => measure(fact, 'credits', base)));
  const size = Math.min(base, (base * inner) / widest);
  const box = { w: inner, h: height - margin * 3 - size * CREDIT_LEADING * facts.length };
  const fitted = [sizeTitle(sheet, box), ...(beside ? [sizeTitle(sheet, beside)] : [])]
    .filter(({ whole }) => whole)
    .sort((a, b) => b.size - a.size)[0];
  if (!fitted || fitted.size < smallestTitle(sheet)) return null;
  const style = { font: 'credits' as const, size, fill: ink };
  const at = { x: margin, baseline: height - margin, from: 'last' as const };
  return [...setTitle(sheet, fitted, 'first'), ...setLines(facts, at, style, CREDIT_LEADING)];
}

/** The box above the shoulder of a disc, wider than the column beside its middle. */
function shoulder(center: { x: number; y: number; r: number }, short: number, margin: number) {
  const h = short * 0.17;
  const arc = center.x - Math.sqrt(center.r ** 2 - (center.y - margin - h) ** 2);
  return { w: arc - margin * 2, h };
}

export function composePoster(input: PosterInput, measure: Measure): Scene {
  const { samples, layout, method, ratio, background } = input;
  if (samples.length === 0) throw new RangeError('A poster needs at least one sample.');
  const { width, height } = posterSize(ratio);
  const short = Math.min(width, height);
  const margin = Math.round(short * 0.05);
  const sheet: Sheet = {
    ...{ width, height, short, margin, measure },
    ...inkFor(background),
    credits: short * 0.0255,
    title: cleanTitle(input.title),
    facts: posterFacts(input),
  };
  const finish = (art: Art, texts: Line[]): Scene => ({
    ...{ width, height, background, shapes: art.shapes, zones: art.zones },
    texts: [...texts, ...(art.texts ?? [])].map((run) => ({
      ...run,
      width: measure(run.text, run.font, run.size),
    })),
  });

  if (layout === 'rows' && width > height * 1.5) {
    const column = Math.round(width * 0.3);
    const caption = side(sheet, column - margin * 1.8);
    const area = { x: column, y: 0, w: width - column, h: height };
    if (caption) return finish(stripes(area, samples, method, 'y'), caption);
  }
  if (layout === 'rings' && width > height) {
    const r = height / 2 - margin;
    const center = { x: width - margin - r, y: height / 2, r };
    // On the widest sheets the column is roomy, and a title over the shoulder crowds the disc.
    const above = width > height * 1.5 ? undefined : shoulder(center, short, margin);
    const caption = side(sheet, width - margin * 3 - r * 2, above);
    if (caption) return finish(rings(center, samples, method), caption);
  }

  const { top, texts } = foot(sheet);
  const bleed = { x: 0, y: 0, w: width, h: top - Math.round(margin * 0.8) };
  const inset = { x: margin, y: margin, w: width - margin * 2, h: bleed.h - margin };
  const gap = Math.round(short * 0.006);
  switch (layout) {
    case 'barcode':
      return finish(stripes(bleed, samples, method, 'x'), texts);
    case 'rows':
      return finish(stripes(bleed, samples, method, 'y'), texts);
    case 'horizon':
      return finish(horizon(inset, samples), texts);
    case 'strata':
      return finish(strata(bleed, samples, background), texts);
    case 'scenes':
      return finish(scenes(inset, samples), texts);
    case 'grid':
      return finish(grid(bleed, samples, method), texts);
    case 'squares':
      return finish(squares(inset, samples, gap), texts);
    case 'contact':
      return finish(contact(inset, samples, gap), texts);
    case 'palette':
      return finish(palette(inset, samples, sheet), texts);
    case 'rings': {
      const r = Math.min(inset.w, inset.h) / 2;
      const center = { x: width / 2, y: margin + inset.h / 2, r };
      return finish(rings(center, samples, method), texts);
    }
  }
}
