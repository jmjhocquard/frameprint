import { findActs } from './acts.ts';
import { clusterColors, fromLab, type Lab, labDistance, mostVivid, toHex, toLab } from './color.ts';
import type { Frame } from './film.ts';
import { formatTime } from './sampling.ts';
import type { Box, Measure, Scene, Shape, TextRun, Zone } from './scene.ts';
import { CAP, cleanTitle, fitTitle, inkFor, setLines } from './type.ts';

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
export type Method = 'average' | 'dominant' | 'vivid';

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
const STRATA_COLORS = 8;
const PALETTE_COLORS = 8;
/** Over a whole film grays outweigh everything, so hue counts for more than lightness. */
const FILM_HUE = 2.5;

/** The lines printed beside the title. They have to stay true for every layout. */
export function posterFacts(
  input: Pick<PosterInput, 'samples' | 'duration' | 'method' | 'layout' | 'synthetic'>,
): string[] {
  const { samples, duration, method, layout, synthetic } = input;
  const [first, second] = samples;
  // Not always an even part of the running time: a film's picture can start late.
  const interval = first && second ? second.time - first.time : duration / samples.length;
  const colors: Partial<Record<Layout, string>> = {
    horizon: 'Average colors, top to bottom',
    strata: 'Main colors by share of each frame',
    scenes: 'Main colors by share and running time',
    squares: 'Up to four colors per frame, by area',
    contact: 'Pictures in order, left to right',
    palette: "Main colors, and each frame's average",
  };
  const single = {
    average: 'Average color of each frame',
    dominant: 'Dominant color of each frame',
    vivid: 'Most vivid main color of each frame',
  };
  return [
    `Running time ${duration < 60 ? formatTime(duration) : formatTime(duration).replace(/\.\d$/, '')}`,
    `${samples.length} frames, one every ${interval.toFixed(interval < 10 ? 2 : 1)} s`,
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
  texts?: TextRun[];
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
 * The main colors of every frame as nested rectangles. Four are drawn, so their visible areas
 * match their shares of those four; otherwise the innermost would take the area of the rest.
 */
function squares(area: Box, samples: Samples, gap: number): Art {
  const boxes = cells(area, samples.length, gap, 1);
  return {
    zones: zonesOf(boxes, samples),
    shapes: boxes.flatMap(({ index, ...box }): Shape[] => {
      const frame = samples[index];
      if (!frame) return [];
      const colors = frame.palette.slice(0, 4);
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

const hexOf = (lab: Lab) => toHex(fromLab(lab));

const n = (v: number) => Number(v.toFixed(1));

/**
 * A smooth line through points in rising `xs`, as SVG curves. The slopes follow Fritsch and
 * Carlson, so the line never overshoots a point and layers cannot cross.
 */
function curve(xs: readonly number[], ys: readonly number[]): string {
  const at = (list: readonly number[], i: number) => list[i] as number;
  const rise = xs.slice(1).map((x, i) => (at(ys, i + 1) - at(ys, i)) / (x - at(xs, i)));
  const slope = ys.map((_, i) => {
    const [before, after] = [rise[i - 1], rise[i]];
    if (before === undefined || after === undefined || before * after <= 0) return 0;
    return (2 * before * after) / (before + after);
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

/** The film's main colors as layers, dark below light, each as thick as its share of the frame. */
function strata(area: Box, samples: Samples): Art {
  const boxes = stripeBoxes(area, samples.length, 'x');
  const frames = read(samples);
  const colors = mainColors(frames, STRATA_COLORS).sort((p, q) => q.lab[0] - p.lab[0]);
  if (colors.length === 0) return { shapes: [], zones: [] };
  let shares = frames.map((frame) => {
    const row = colors.map(() => 0);
    for (const { rgb, share } of frame.palette) {
      const lab = toLab(rgb);
      let home = 0;
      colors.forEach((c, k) => {
        const best = labDistance(lab, (colors[home] as typeof c).lab, FILM_HUE);
        if (labDistance(lab, c.lab, FILM_HUE) < best) home = k;
      });
      row[home] = (row[home] as number) + share;
    }
    return row;
  });
  // Two light passes over neighboring frames turn steps into slopes.
  for (let pass = 0; pass < 2; pass++) {
    const from = shares;
    shares = from.map((row, i) =>
      row.map((v, k) => {
        const before = (from[i - 1] ?? row)[k] as number;
        const after = (from[i + 1] ?? row)[k] as number;
        return (before + 2 * v + after) / 4;
      }),
    );
  }
  const last = boxes[frames.length - 1] as Box;
  const xs = boxes.slice(0, frames.length).map((box) => box.x + box.w / 2);
  const heights = shares.map((row) => {
    let above = 0;
    return row.map((share) => {
      const y = area.y + area.h * above;
      above += share;
      // Where a layer thins out, its edge ducks under the next one. Were they to share an
      // edge, antialiasing would leave a hairline of the hidden color.
      return Math.min(area.y + area.h, y + Math.max(0, 4 - area.h * share));
    });
  });
  const top = (k: number) => {
    const ys = heights.map((row) => row[k] as number);
    return `M${area.x} ${n(ys[0] as number)}H${n(xs[0] as number)}${curve(xs, ys)}H${last.x + last.w}`;
  };
  return {
    zones: zonesOf(boxes, samples),
    // Every layer reaches the bottom and the next one covers it, so no seam can show.
    shapes: colors.map(({ lab }, k) => ({
      kind: 'path',
      d: `${top(k)}V${area.y + area.h}H${area.x}Z`,
      fill: hexOf(lab),
    })),
  };
}

/** Passages that look alike, as wide as they are long, divided by the area of each color. */
function scenes(area: Box, samples: Samples): Art {
  const frames = read(samples);
  const boxes = stripeBoxes(area, samples.length, 'x');
  const shapes = findActs(frames, SCENE_COUNT).flatMap(({ from, to }): Shape[] => {
    const x = (boxes[from] as Box).x;
    const last = boxes[to - 1] as Box;
    const w = last.x + last.w - x;
    const colors = mainColors(frames.slice(from, to), 4).sort((p, q) => q.lab[0] - p.lab[0]);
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

/** Every sampled picture, in reading order. */
function contact(area: Box, samples: Samples, gap: number): Art {
  const aspect = samples.find((frame) => frame !== null)?.aspect ?? 16 / 9;
  let boxes = cells(area, samples.length, gap, aspect);
  // Pictures may lose a sliver to fill the sheet, but never more than a tenth.
  const { w, h } = boxes[0] as Box;
  const shape = Math.min(aspect * 1.1, Math.max(aspect / 1.1, w / h));
  if (Math.abs(shape - w / h) > 1e-6) {
    const columns = gridColumns(area, samples.length, aspect);
    const width = Math.min(w, Math.floor(h * shape));
    const height = Math.min(h, Math.floor(w / shape));
    const left = area.x;
    boxes = boxes.map(({ index }) => ({
      index,
      x: left + (index % columns) * (width + gap),
      y: area.y + Math.floor(index / columns) * (height + gap),
      w: width,
      h: height,
    }));
  }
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
  const texts: TextRun[] = [];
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

/** The title and the credits share one last baseline and one top edge along the foot. */
function foot(sheet: Sheet): { top: number; texts: TextRun[] } {
  const { width, height, short, margin, ink, credits, title, facts, measure } = sheet;
  const block = credits * (3 * CREDIT_LEADING + CAP);
  const baseline = height - margin;
  const top = Math.round(baseline - block);
  const widest = Math.max(...facts.map((fact) => measure(fact, 'credits', credits)));
  const x = title ? width - margin - widest : margin;
  const style = { font: 'credits' as const, size: credits, fill: ink };
  const texts = setLines(facts, { x, baseline, from: 'last' }, style, CREDIT_LEADING);
  if (title) {
    const box = { w: x - margin * 2, h: block };
    const { lines, size } = fitTitle(title, box, short * 0.088, short * 0.034, measure);
    const type = { font: 'title' as const, size, fill: ink };
    texts.unshift(...setLines(lines, { x: margin, baseline, from: 'last' }, type));
  }
  return { top, texts };
}

/** A caption column at the left: the title at the top and the credits at the bottom. */
function side(sheet: Sheet, inner: number): TextRun[] {
  const { height, short, margin, ink, title, facts, measure } = sheet;
  const base = sheet.credits;
  const widest = Math.max(...facts.map((fact) => measure(fact, 'credits', base)));
  const size = Math.min(base, (base * inner) / widest);
  const style = { font: 'credits' as const, size, fill: ink };
  const baseline = height - margin;
  const texts = setLines(facts, { x: margin, baseline, from: 'last' }, style, CREDIT_LEADING);
  if (title) {
    const box = { w: inner, h: height - margin * 3 - size * CREDIT_LEADING * facts.length };
    const { lines, size: big } = fitTitle(title, box, short * 0.088, short * 0.034, measure);
    const type = { font: 'title' as const, size: big, fill: ink };
    texts.unshift(
      ...setLines(lines, { x: margin, baseline: margin + big * CAP, from: 'first' }, type),
    );
  }
  return texts;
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
  const finish = (art: Art, texts: TextRun[]): Scene => ({
    ...{ width, height, background, shapes: art.shapes, zones: art.zones },
    texts: [...texts, ...(art.texts ?? [])],
  });
  const wide = width >= height;

  if (layout === 'rows' && wide) {
    const column = Math.round(width * 0.3);
    const area = { x: column, y: 0, w: width - column, h: height };
    return finish(stripes(area, samples, method, 'y'), side(sheet, column - margin * 1.8));
  }
  if (layout === 'rings' && width > height) {
    const r = height / 2 - margin;
    const center = { x: width - margin - r, y: height / 2, r };
    return finish(rings(center, samples, method), side(sheet, width - margin * 3 - r * 2));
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
      return finish(strata(bleed, samples), texts);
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
