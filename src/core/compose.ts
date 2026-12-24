import { contrast, parseHex, type Rgb, toHex } from './color.ts';
import { formatTime } from './sampling.ts';

export type Layout = 'vertical' | 'horizontal' | 'grid';
export type RatioId = '2:3' | '3:4' | '1:1' | '4:3' | '16:9';
export type Method = 'average' | 'dominant';

export const LONGEST_SIDE = 3000;

const RATIOS: Record<RatioId, readonly [w: number, h: number]> = {
  '2:3': [2, 3],
  '3:4': [3, 4],
  '1:1': [1, 1],
  '4:3': [4, 3],
  '16:9': [16, 9],
};
const BAND_HEIGHT: Record<RatioId, number> = {
  '2:3': 0.18,
  '3:4': 0.18,
  '1:1': 0.2,
  '4:3': 0.19,
  '16:9': 0.22,
};
const SIDE_COLUMN = 0.28;
const LINE_HEIGHT = 1.04;
const CHARCOAL: Rgb = [36, 38, 40];
const STOCK: Rgb = [241, 240, 228];

export type FontRole = 'display' | 'mono';
/** Returns the advance width of `text` in the same unit as `size`. */
export type Measure = (text: string, font: FontRole, size: number) => number;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Cell extends Box {
  index: number;
  fill: string;
}
export interface TextRun {
  x: number;
  /** Alphabetic baseline. */
  y: number;
  text: string;
  font: FontRole;
  size: number;
  fill: string;
}
/** Everything a renderer needs, in output pixels. Preview, SVG and PNG all draw this. */
export interface Scene {
  width: number;
  height: number;
  background: string;
  cells: Cell[];
  texts: TextRun[];
}

export interface PosterInput {
  /** One entry per sample; `null` marks a sample that has not been read yet. */
  colors: readonly (string | null)[];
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

/** Charcoal or stock, whichever reads better on the background, plus a quieter mix of it. */
export function inkFor(background: string): { ink: string; quiet: string } {
  const paper = parseHex(background) ?? STOCK;
  const ink = contrast(CHARCOAL, paper) >= contrast(STOCK, paper) ? CHARCOAL : STOCK;
  const mixed = ink.map((v, i) => Math.round(v * 0.7 + (paper[i] as number) * 0.3)) as [
    number,
    number,
    number,
  ];
  return { ink: toHex(ink), quiet: toHex(contrast(mixed, paper) >= 4.5 ? mixed : ink) };
}

/** Splits `length` into `count` runs on whole pixels, with no gap, overlap or remainder. */
function edges(start: number, length: number, count: number): number[] {
  return Array.from({ length: count + 1 }, (_, i) => start + Math.round((length * i) / count));
}

function stripes(area: Box, colors: PosterInput['colors'], axis: 'x' | 'y'): Cell[] {
  const cuts = edges(area[axis], axis === 'x' ? area.w : area.h, colors.length);
  return colors.flatMap((fill, index) => {
    if (fill === null) return [];
    const from = cuts[index] as number;
    const size = (cuts[index + 1] as number) - from;
    return axis === 'x'
      ? [{ index, fill, x: from, y: area.y, w: size, h: area.h }]
      : [{ index, fill, x: area.x, y: from, w: area.w, h: size }];
  });
}

/** Picks the column count with the fewest empty cells, then the cell shape nearest 4:3. */
export function gridColumns(area: Box, count: number): number {
  let best = { columns: 1, empty: Number.POSITIVE_INFINITY, distance: Number.POSITIVE_INFINITY };
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const empty = rows * columns - count;
    const distance = Math.abs(Math.log(area.w / columns / (area.h / rows) / (4 / 3)));
    if (empty < best.empty || (empty === best.empty && distance < best.distance)) {
      best = { columns, empty, distance };
    }
  }
  return best.columns;
}

function grid(area: Box, colors: PosterInput['colors'], gap: number): Cell[] {
  const columns = gridColumns(area, colors.length);
  const rows = Math.ceil(colors.length / columns);
  const xs = edges(area.x, area.w + gap, columns);
  const ys = edges(area.y, area.h + gap, rows);
  return colors.flatMap((fill, index) => {
    if (fill === null) return [];
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = xs[column] as number;
    const y = ys[row] as number;
    return [
      {
        index,
        fill,
        x,
        y,
        w: (xs[column + 1] as number) - gap - x,
        h: (ys[row + 1] as number) - gap - y,
      },
    ];
  });
}

function wrap(text: string, fits: (line: string) => boolean): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const joined = line ? `${line} ${word}` : word;
    if (fits(joined)) {
      line = joined;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    // A single word wider than the box is broken between characters.
    for (const char of word) {
      if (line && !fits(line + char)) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Sets the title at the largest size that fits the box, wrapping as needed. */
export function fitTitle(
  title: string,
  box: { w: number; h: number },
  maxSize: number,
  minSize: number,
  measure: Measure,
): { lines: string[]; size: number } {
  const at = (size: number) => (line: string) => measure(line, 'display', size) <= box.w;
  const room = (size: number) => Math.max(1, Math.floor(box.h / (size * LINE_HEIGHT)));
  const step = Math.max(1, (maxSize - minSize) / 12);
  for (let size = maxSize; size >= minSize; size -= step) {
    const lines = wrap(title, at(size));
    const breaksWord = lines.join(' ') !== title;
    if (lines.length <= room(size) && !breaksWord) return { lines, size };
  }
  const lines = wrap(title, at(minSize));
  const kept = lines.slice(0, room(minSize));
  if (kept.length < lines.length) {
    let last = kept.pop() as string;
    while (last && !at(minSize)(`${last}…`)) last = last.slice(0, -1);
    kept.push(`${last.trimEnd()}…`);
  }
  return { lines: kept, size: minSize };
}

type Fact = readonly [label: string, value: string];

export function posterFacts(
  input: Pick<PosterInput, 'colors' | 'duration' | 'method' | 'synthetic'>,
): Fact[] {
  const { colors, duration, method, synthetic } = input;
  const interval = duration / colors.length;
  const facts: Fact[] = [
    ['Length', formatTime(duration)],
    ['Samples', `${colors.length}, every ${interval.toFixed(interval < 10 ? 2 : 1)} s`],
    ['Color', method === 'average' ? 'Average of frame' : 'Dominant in frame'],
  ];
  return synthetic ? [...facts, ['Source', 'Synthetic demo']] : facts;
}

/** Collapses whitespace and drops control characters, which are illegal in XML. */
export function cleanTitle(title: string): string {
  return title
    .replace(/\s+/g, ' ')
    .replace(/[\p{Cc}\p{Cs}\uFFFE\uFFFF]/gu, '')
    .trim();
}

export function composePoster(input: PosterInput, measure: Measure): Scene {
  const { colors, layout, ratio, background } = input;
  if (colors.length === 0) throw new RangeError('A poster needs at least one sample.');
  const { width, height } = posterSize(ratio);
  const short = Math.min(width, height);
  const margin = Math.round(short * 0.06);
  const gap = Math.round(short * 0.006);
  const { ink, quiet } = inkFor(background);
  const facts = posterFacts(input);
  const title = cleanTitle(input.title);
  const maxTitle = short * 0.075;
  const minTitle = short * 0.036;
  const texts: TextRun[] = [];

  const setTitle = (box: Box) => {
    const { lines, size } = fitTitle(title, box, maxTitle, minTitle, measure);
    lines.forEach((text, i) => {
      // 0.72 em drops the first baseline so that capitals touch the top of the box.
      const y = box.y + size * (0.72 + i * LINE_HEIGHT);
      texts.push({ text, x: box.x, y, font: 'display', size, fill: ink });
    });
  };
  const widest = (column: 0 | 1, size: number) =>
    Math.max(...facts.map((fact) => measure(fact[column], 'mono', size)));

  if (layout === 'horizontal' && width >= height) {
    const column = Math.round(width * SIDE_COLUMN);
    const inner = column - margin - Math.round(margin * 0.5);
    const base = short * 0.0175;
    const size = Math.min(base, (base * inner) / widest(1, base));
    const step = size * 3.1;
    facts.forEach(([label, value], i) => {
      const y = height - margin - (facts.length - 1 - i) * step;
      texts.push(
        { text: label, x: margin, y: y - size * 1.35, font: 'mono', size, fill: quiet },
        { text: value, x: margin, y, font: 'mono', size, fill: ink },
      );
    });
    if (title) {
      const factsTop = height - margin - (facts.length - 1) * step - size * 3;
      setTitle({ x: margin, y: margin, w: inner, h: factsTop - margin * 1.5 });
    }
    const area = { x: column, y: 0, w: width - column, h: height };
    return { width, height, background, texts, cells: stripes(area, colors, 'y') };
  }

  const band = Math.round(height * BAND_HEIGHT[ratio]);
  const size = short * 0.0175;
  const tableHeight = size * (0.72 + (facts.length - 1) * 1.55);
  // In a grid the artwork already has a margin above it, so the caption sits higher.
  const top = height - band + Math.round((band - tableHeight) * (layout === 'grid' ? 0.42 : 0.5));
  const labelWidth = widest(0, size) + size * 1.6;
  const tableWidth = labelWidth + widest(1, size);
  const tableX = title ? width - margin - tableWidth : margin;
  facts.forEach(([label, value], i) => {
    const y = top + size * (0.72 + i * 1.55);
    texts.push(
      { text: label, x: tableX, y, font: 'mono', size, fill: quiet },
      { text: value, x: tableX + labelWidth, y, font: 'mono', size, fill: ink },
    );
  });
  if (title) {
    setTitle({
      x: margin,
      y: top,
      w: tableX - margin * 1.6,
      h: height - margin * 0.7 - top,
    });
  }

  if (layout === 'grid') {
    const area = { x: margin, y: margin, w: width - margin * 2, h: height - band - margin };
    return { width, height, background, texts, cells: grid(area, colors, gap) };
  }
  const area = { x: 0, y: 0, w: width, h: height - band };
  const axis = layout === 'vertical' ? 'x' : 'y';
  return { width, height, background, texts, cells: stripes(area, colors, axis) };
}

/** The sample under a point in poster coordinates; grid gaps return `null`. */
export function cellAt(scene: Scene, x: number, y: number): Cell | null {
  return scene.cells.find((c) => x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h) ?? null;
}
