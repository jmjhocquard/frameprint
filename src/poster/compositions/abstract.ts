import {
  chroma,
  fromLab,
  GRID_COLUMNS,
  GRID_ROWS,
  type Lab,
  luminance,
  type Rgb,
  toHex,
} from '../../core/color.ts';
import type { Frame } from '../../core/film.ts';
import type { PaletteColor } from '../palette.ts';
import type { Node, Point, Zone } from '../scene.ts';
import {
  blur,
  boxPath,
  circle,
  curve,
  divide,
  even,
  f,
  onCircle,
  polygon,
  sector,
} from '../shapes.ts';
import {
  bands,
  type Composition,
  choice,
  type Drawing,
  packDiscs,
  range,
  type Studio,
  setOff,
  thin,
  toggle,
  WEIGHT,
  weightsOf,
} from './kit.ts';

const middleOf = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => ({
  cx: x + w / 2,
  cy: y + h / 2,
  r: Math.min(w, h) / 2,
});

const rings: Composition = {
  id: 'rings',
  label: 'Rings',
  group: 'Abstract',
  note: 'The film as the rings of a tree, from the core to the rim',
  bleeds: false,
  usesMethod: true,
  controls: [
    WEIGHT,
    range('core', 'Core', [0, 0.6, 0.01], 0.1, { unit: '%' }),
    range('gap', 'Space between', [0, 0.7, 0.05], 0, { unit: '%' }),
  ],
  draw(studio) {
    const { samples, duration } = studio;
    const { cx, cy, r } = middleOf(studio.area);
    const core = r * studio.num('core');
    const cuts = divide(core, r - core, weightsOf(samples, studio.str('weight'), duration));
    const gap = studio.num('gap');
    const nodes: Node[] = [];
    const zones: Zone[] = [];
    // From the outside in, each disc over the one before, so nothing can show between them.
    for (let index = samples.length - 1; index >= 0; index--) {
      const [inner, outer] = [cuts[index] as number, cuts[index + 1] as number];
      const fill = studio.tone(samples[index] as Frame);
      const d =
        gap > 0
          ? sector(cx, cy, inner + (outer - inner) * gap, outer, 0, 1)
          : circle(cx, cy, outer);
      nodes.push({ kind: 'path', d, fill });
      if (studio.isRead(index)) {
        zones.push({ kind: 'ring', index, cx, cy, inner: index === 0 ? 0 : inner, outer });
      }
    }
    return { nodes, zones };
  },
};

const measureOf = (frame: Frame, by: string) =>
  by === 'color'
    ? Math.min(1, frame.chroma * 6)
    : by === 'range'
      ? frame.light.high - frame.light.low
      : frame.light.mean;

const dial: Composition = {
  id: 'dial',
  label: 'Dial',
  group: 'Abstract',
  note: 'Once around the clock: each ray is as long as its moment is light',
  bleeds: false,
  usesMethod: true,
  controls: [
    choice('by', 'Length', [
      ['light', 'By light'],
      ['color', 'By colorfulness'],
      ['range', 'By contrast'],
    ]),
    range('core', 'Open middle', [0, 0.8, 0.01], 0.26, { unit: '%' }),
    range('gap', 'Space between', [0, 0.8, 0.05], 0.25, { unit: '%' }),
    toggle('inward', 'Rays point inward', false),
  ],
  draw(studio) {
    const { samples } = studio;
    const { cx, cy, r } = middleOf(studio.area);
    const core = r * studio.num('core');
    const values = samples.map((frame) => measureOf(frame, studio.str('by')));
    const most = Math.max(...values, 1e-6);
    const gap = studio.num('gap') / samples.length;
    const nodes: Node[] = [];
    const zones: Zone[] = [];
    samples.forEach((frame, index) => {
      const [from, to] = [index / samples.length, (index + 1) / samples.length];
      const length = (r - core) * (0.06 + 0.94 * ((values[index] as number) / most));
      const [inner, outer] = studio.on('inward') ? [r - length, r] : [core, core + length];
      nodes.push({
        ...{ kind: 'path', fill: studio.tone(frame) },
        d: sector(cx, cy, inner, outer, from + gap / 2, to - gap / 2 + (gap ? 0 : 0.0006)),
      });
      if (studio.isRead(index)) {
        zones.push({ kind: 'ring', index, cx, cy, inner: 0, outer: r, start: from, end: to });
      }
    });
    return { nodes, zones };
  },
};

/** How light each column of a picture is, 0 to 1, from left to right. */
function skyline({ grid }: Frame): number[] {
  return Array.from({ length: GRID_COLUMNS }, (_, column) => {
    let sum = 0;
    for (let row = 0; row < GRID_ROWS; row++) {
      const i = (row * GRID_COLUMNS + column) * 3;
      sum += Math.cbrt(luminance([grid[i], grid[i + 1], grid[i + 2]] as unknown as Rgb));
    }
    return sum / GRID_ROWS;
  });
}

const ridges: Composition = {
  id: 'ridges',
  label: 'Ridges',
  group: 'Abstract',
  note: 'The light of each picture from left to right, as a line of hills',
  bleeds: false,
  usesMethod: true,
  controls: [
    range('lines', 'Lines', [8, 80, 1], 40),
    range('height', 'Height', [0.5, 10, 0.1], 4.5),
    choice('fill', 'Hills', [
      ['color', 'In color'],
      ['line', 'As lines'],
    ]),
  ],
  draw(studio) {
    const { area, samples, short } = studio;
    const chosen = thin(samples.length, studio.num('lines'));
    const profiles = chosen.map((i) => skyline(samples[i] as Frame));
    const tallest = Math.max(
      ...profiles.map((line) => Math.max(...line) - Math.min(...line)),
      0.05,
    );
    // The first hill needs room above it.
    const rise = Math.min(area.h * 0.5, (area.h / chosen.length) * studio.num('height'));
    const step = (area.h - rise) / chosen.length;
    const isLine = studio.str('fill') === 'line';
    const stroke = short * 0.0022;
    const nodes: Node[] = [];
    const zones: Zone[] = [];
    chosen.forEach((index, k) => {
      const profile = profiles[k] as number[];
      const low = Math.min(...profile);
      const base = area.y + rise + step * (k + 1) - (isLine ? stroke : 0);
      const points = profile.map((value, column): Point => {
        const t = column / (GRID_COLUMNS - 1);
        // Hills end flat at both sides, like a page of them would.
        const ease = Math.min(1, Math.sin(Math.PI * t) * 1.9);
        return [area.x + area.w * t, base - ((value - low) / tallest) * rise * ease];
      });
      const [start, end] = [points[0] as Point, points.at(-1) as Point];
      const line = `M${f(start[0])} ${f(start[1])}${curve(points)}`;
      const floor = base + (isLine ? 0 : step * 1.05);
      const closed = `${line}L${f(end[0])} ${f(Math.min(floor, area.y + area.h))}L${f(start[0])} ${f(Math.min(floor, area.y + area.h))}Z`;
      const tone = studio.tone(samples[index] as Frame);
      nodes.push({ kind: 'path', d: closed, fill: isLine ? studio.paper : tone });
      if (isLine) nodes.push({ kind: 'line', d: line, color: tone, width: stroke, round: true });
      if (studio.isRead(index)) {
        zones.push({ kind: 'box', index, x: area.x, y: base - step, w: area.w, h: step });
      }
    });
    return { nodes, zones };
  },
};

const orbits: Composition = {
  id: 'orbits',
  label: 'Orbits',
  group: 'Abstract',
  note: 'Each scene on an orbit of its own, starting where the last one ended',
  bleeds: false,
  usesMethod: true,
  controls: [
    range('scenes', 'Scenes', [3, 40, 1], 11),
    range('turns', 'Turns', [1, 5, 1], 3),
    range('core', 'Open middle', [0, 0.6, 0.01], 0.14, { unit: '%' }),
    range('gap', 'Space between', [0, 0.8, 0.05], 0.15, { unit: '%' }),
    toggle('tracks', 'Show the orbits', true),
  ],
  draw(studio) {
    const { samples, short } = studio;
    const { cx, cy, r } = middleOf(studio.area);
    const scenes = studio.passages(studio.num('scenes'));
    const core = r * studio.num('core');
    const step = (r - core) / scenes.length;
    const nodes: Node[] = [];
    const zones: Zone[] = [];
    if (studio.on('tracks')) {
      scenes.forEach((_, i) => {
        const at = core + step * (i + 0.5);
        const line = { kind: 'line', d: circle(cx, cy, at), color: studio.quiet } as const;
        nodes.push(
          studio.edition === 1
            ? { ...line, width: short * 0.0009, opacity: 0.45 }
            : { ...line, width: short * 0.0024 },
        );
      });
    }
    const turns = studio.num('turns');
    const total = samples.length;
    scenes.forEach(({ from, to }, i) => {
      const inner = core + step * i;
      const outer = inner + step * (1 - studio.num('gap'));
      for (let index = from; index < to; index++) {
        const start = (index / total) * turns;
        const end = ((index + 1) / total) * turns;
        const d = sector(cx, cy, inner, outer, start, end + (index < to - 1 ? 0.0006 : 0));
        nodes.push({ kind: 'path', d, fill: studio.tone(samples[index] as Frame) });
        if (!studio.isRead(index)) continue;
        const [s, e] = [start % 1, (start % 1) + (end - start)];
        zones.push({ kind: 'ring', index, cx, cy, inner, outer: inner + step, start: s, end: e });
      }
    });
    return { nodes, zones };
  },
};

const planets: Composition = {
  id: 'planets',
  label: 'Planets',
  group: 'Abstract',
  note: 'A disc for every scene, as large as it is long, lit from the side of its light',
  bleeds: false,
  usesMethod: false,
  controls: [
    range('scenes', 'Scenes', [3, 40, 1], 16),
    range('colors', 'Colors in each', [1, 5, 1], 4),
    range('spacing', 'Space between', [0, 0.5, 0.01], 0.05, { unit: '%' }),
    toggle('phase', 'Lit from one side', true),
  ],
  draw(studio) {
    const { area, samples } = studio;
    const isKept = studio.edition === 1;
    const scenes = studio.passages(studio.num('scenes'));
    const discs = packDiscs(
      scenes.map(({ part }) => Math.sqrt(part)),
      area,
      studio.num('spacing'),
    );
    const nodes: Node[] = [];
    const zones: Zone[] = [];
    scenes.forEach(({ from, to }, i) => {
      const { cx, cy, r } = discs[i] as (typeof discs)[number];
      const frames = samples.slice(from, to);
      const colors = studio.colorsOf(frames, studio.num('colors')).toReversed();
      const middle = frames[frames.length >> 1] as Frame;
      const [dx, dy] = studio.on('phase') ? lightFrom(middle) : [0, 0];
      let left_ = 1;
      let [x, y, own] = [cx, cy, r];
      for (const { hex, share } of colors) {
        const next = r * Math.sqrt(Math.max(0, left_));
        // Each smaller disc touches the rim on the side that the light comes from.
        x += dx * (own - next) * 0.92;
        y += dy * (own - next) * 0.92;
        own = next;
        left_ -= share;
        // The outermost disc is the one that lies on the paper.
        const fill = isKept || own < r ? hex : setOff(hex, studio.paper, 1.6);
        if (own > r * 0.04) nodes.push({ kind: 'path', d: circle(x, y, own), fill });
      }
      const index = from + ((to - from) >> 1);
      if (studio.isRead(index)) zones.push({ kind: 'ring', index, cx, cy, inner: 0, outer: r });
    });
    return { nodes, zones };
  },
};

/** The direction in which a picture is lighter, as a step of length one. */
function lightFrom({ grid }: Frame): Point {
  let [x, y] = [0, 0];
  for (let i = 0; i < grid.length; i += 3) {
    const cell = i / 3;
    const light = luminance([grid[i], grid[i + 1], grid[i + 2]] as unknown as Rgb);
    x += light * ((cell % GRID_COLUMNS) - (GRID_COLUMNS - 1) / 2);
    y += light * (Math.floor(cell / GRID_COLUMNS) - (GRID_ROWS - 1) / 2) * 1.8;
  }
  const length = Math.hypot(x, y);
  return length > 0 ? [x / length, y / length] : [0, -1];
}

const dots: Composition = {
  id: 'dots',
  label: 'Halftone',
  group: 'Abstract',
  note: 'The film as a screen of dots: across is time, down is the height in the picture',
  bleeds: false,
  usesMethod: false,
  controls: [
    choice(
      'rows',
      'Each row is',
      [
        ['moment', 'A moment, from side to side'],
        ['height', 'A height in the picture, over time'],
      ],
      'moment',
      { first: 'height' },
    ),
    range('columns', 'Dots across', [10, 80, 1], 26, { first: 36 }),
    choice('by', 'Large dots are', [
      ['light', 'Light'],
      ['dark', 'Dark'],
    ]),
    range('size', 'Size', [0.5, 1.5, 0.05], 1, { unit: '%' }),
    toggle('stagger', 'Every other column lower', true),
  ],
  draw(studio) {
    const { area, samples } = studio;
    if (studio.str('rows') === 'moment') return halftone(studio);
    const chosen = thin(samples.length, studio.num('columns'));
    const w = area.w / chosen.length;
    const isStaggered = studio.on('stagger');
    const pitch = isStaggered ? w * 1.155 : w;
    const rows = Math.max(2, Math.round(area.h / pitch - (isStaggered ? 0.5 : 0)));
    const h = area.h / (rows + (isStaggered ? 0.5 : 0));
    const most = (Math.min(w, h) / 2) * studio.num('size') * (isStaggered ? 1.06 : 1);
    const nodes: Node[] = [];
    chosen.forEach((sample, column) => {
      const { profile } = samples[sample] as Frame;
      for (let row = 0; row < rows; row++) {
        const rgb = profile[Math.floor(((row + 0.5) * profile.length) / rows)] as Rgb;
        const light = Math.cbrt(luminance(rgb));
        const value = studio.str('by') === 'light' ? light : 1 - light;
        const r = most * Math.sqrt(Math.min(1, Math.max(0.015, value * 1.15)));
        const shift = isStaggered && column % 2 ? 0.5 : 0;
        const [cx, cy] = [area.x + (column + 0.5) * w, area.y + (row + 0.5 + shift) * h];
        nodes.push({ kind: 'path', d: circle(cx, cy, r), fill: studio.color(rgb) });
      }
    });
    const boxes = bands(area, 'x', even(chosen.length));
    const zones = boxes.map(
      (box, i): Zone => ({ kind: 'box', index: chosen[i] as number, ...box }),
    );
    return { nodes, zones: zones.filter(({ index }) => studio.isRead(index)) };
  },
};

/** A screen of dots in which every row is a moment, seen from its left to its right side. */
function halftone(studio: Studio): Drawing {
  const { area, samples } = studio;
  const columns = studio.num('columns');
  const isStaggered = studio.on('stagger');
  const w = area.w / (columns + (isStaggered ? 0.5 : 0));
  const rows = Math.max(1, Math.round(area.h / (isStaggered ? w * 0.866 : w)));
  const boxes = bands(area, 'y', even(rows), 0);
  const h = area.h / rows;
  const most = (Math.min(w, h * (isStaggered ? 1.155 : 1)) / 2) * studio.num('size');
  const nodes: Node[] = [];
  const zones: Zone[] = [];
  boxes.forEach((box, row) => {
    // With fewer moments than rows, each has several of them.
    const index = Math.floor(((row + 0.5) * samples.length) / rows);
    // The first moments show their upper edge and the last ones their lower edge, so that the rows
    // make up one picture, seen while the film goes by.
    const across = colorsAt(samples[index] as Frame, (row + 0.5) / rows);
    for (let column = 0; column < columns; column++) {
      const at = Math.max(0, Math.min(15, ((column + 0.5) * GRID_COLUMNS) / columns - 0.5));
      const [p, q] = [across[Math.floor(at)] as Rgb, across[Math.ceil(at)] as Rgb];
      const mix = (k: 0 | 1 | 2) => Math.round(p[k] + (q[k] - p[k]) * (at % 1));
      const rgb: Rgb = [mix(0), mix(1), mix(2)];
      const light = Math.cbrt(luminance(rgb));
      const value = studio.str('by') === 'light' ? light : 1 - light;
      // Even the darkest leave a dot, or there would be holes in the screen.
      const r = most * Math.max(0.18, Math.sqrt(Math.min(1, value * 1.15)));
      const cx = area.x + (column + 0.5 + (isStaggered && row % 2 ? 0.5 : 0)) * w;
      const fill = setOff(studio.color(rgb), studio.paper, 1.3);
      nodes.push({ kind: 'path', d: circle(cx, area.y + (row + 0.5) * h, r), fill });
    }
    if (studio.isRead(index)) zones.push({ kind: 'box', index, ...box });
  });
  return { nodes, zones };
}

/** The colors of a picture from its left to its right side, at a height from 0 to 1. */
const colorsAt = ({ grid }: Frame, height: number): Rgb[] =>
  Array.from({ length: GRID_COLUMNS }, (_, column) => {
    const at =
      (Math.min(GRID_ROWS - 1, Math.floor(height * GRID_ROWS)) * GRID_COLUMNS + column) * 3;
    return [grid[at], grid[at + 1], grid[at + 2]] as unknown as Rgb;
  });

const pleats: Composition = {
  id: 'pleats',
  label: 'Pleats',
  group: 'Abstract',
  note: 'Every moment a fold: its lights on one side, its shadows on the other',
  bleeds: true,
  usesMethod: false,
  controls: [
    choice(
      'shape',
      'Folded',
      [
        ['fan', 'Like a fan'],
        ['straight', 'Side by side'],
      ],
      'fan',
      { first: 'straight' },
    ),
    range('folds', 'Folds', [4, 60, 1], 16),
    range('depth', 'Depth', [0, 0.3, 0.01], 0.05, { unit: '%' }),
    range('lit', 'Width of the lit side', [0.2, 0.8, 0.02], 0.6, { unit: '%' }),
  ],
  draw(studio) {
    const { area, samples } = studio;
    const chosen = thin(samples.length, studio.num('folds'));
    if (studio.str('shape') === 'fan') return fan(studio, chosen);
    const boxes = bands(area, 'x', even(chosen.length));
    const depth = area.h * studio.num('depth');
    const lit = studio.num('lit');
    const w = area.w / chosen.length;
    const nodes = chosen.flatMap((index, i): Node[] => {
      const { highlight, shadow, dominant } = samples[index] as Frame;
      const x = area.x + i * w;
      const ridge = x + w * lit;
      const right = x + w;
      const lap = i < chosen.length - 1 ? 1 : 0;
      const [top, bottom] = [area.y, area.y + area.h];
      const across = (from: number, to: number, a: Rgb, b: Rgb) => ({
        from: [from, 0] as const,
        to: [to, 0] as const,
        stops: [
          { at: 0, color: studio.color(a) },
          { at: 1, color: studio.color(b) },
        ],
      });
      return [
        {
          kind: 'path',
          d: polygon([
            [ridge, top],
            [right + lap, top + depth],
            [right + lap, bottom],
            [ridge, bottom - depth],
          ]),
          fill: across(ridge, right, shadow, dominant),
        },
        {
          kind: 'path',
          d: polygon([
            [x, top + depth],
            [ridge + 1, top],
            [ridge + 1, bottom - depth],
            [x, bottom],
          ]),
          fill: across(x, ridge, dominant, highlight),
        },
      ];
    });
    const zones = boxes.map(
      (box, i): Zone => ({ kind: 'box', index: chosen[i] as number, ...box }),
    );
    return { nodes, zones: zones.filter(({ index }) => studio.isRead(index)) };
  },
};

/** Folds that open from one point below the artwork and go on beyond its other edges. */
function fan(studio: Studio, chosen: readonly number[]): Drawing {
  const { area, samples } = studio;
  const [cx, cy] = [area.x + area.w / 2, area.y + area.h * 1.15];
  // Shallow folds have both ends beyond the corners.
  const far = Math.hypot(area.w / 2, area.h * 1.15) * 1.08;
  // From the lower left corner to the lower right one.
  const half = Math.atan2(area.w / 2, area.h * 0.15) / (2 * Math.PI);
  const step = (half * 2) / chosen.length;
  const lit = studio.num('lit');
  // The ridges stand out as teeth at the outer end, if that is on the sheet.
  const depth = studio.num('depth');
  const nodes: Node[] = [];
  const zones: Zone[] = [];
  chosen.forEach((index, i) => {
    const { highlight, shadow, dominant } = samples[index] as Frame;
    const from = i * step - half;
    const [ridge, to] = [from + step * lit, from + step];
    const reach = far * (1 - depth);
    const at = (turn: number, r: number) => onCircle(cx, cy, r, turn);
    const lap = i < chosen.length - 1 ? 0.0006 : 0;
    const side = (a: number, b: number, ends: readonly [number, number], colors: [Rgb, Rgb]) => {
      const [p, q] = [at(a, far * 0.6), at(b, far * 0.6)];
      const stops = colors.map((rgb, k) => ({ at: k, color: studio.color(rgb) }));
      const points: Point[] = [[cx, cy], at(a, ends[0]), at(b, ends[1])];
      nodes.push({ kind: 'path', d: polygon(points), fill: { from: p, to: q, stops } });
    };
    // Chords cut off a little of a circle, so everything reaches a little further than the corners.
    const wide = 1 / Math.cos(step * Math.PI);
    side(ridge, to + lap, [far * wide, reach * wide], [shadow, dominant]);
    side(from, ridge + 0.0003, [reach * wide, far * wide], [dominant, highlight]);
    if (!studio.isRead(index)) return;
    const ring = { kind: 'ring', index, cx, cy, inner: 0, outer: far * 1.2 } as const;
    if (from < 0) zones.push({ ...ring, start: from + 1, end: Math.min(1, to + 1) });
    if (to > 0) zones.push({ ...ring, start: Math.max(0, from), end: to });
  });
  return { nodes: [{ kind: 'clip', d: boxPath(area), nodes }], zones };
}

const arches: Composition = {
  id: 'arches',
  label: 'Arches',
  group: 'Abstract',
  note: 'A gate for every scene: as wide as it is long, as high as it is light',
  bleeds: false,
  usesMethod: false,
  controls: [
    range('scenes', 'Scenes', [2, 16, 1], 7),
    range('rows', 'Rows', [1, 5, 1], 2),
    range('colors', 'Colors in each', [1, 6, 1], 5),
    range('gap', 'Space between', [0, 0.05, 0.001], 0.01, { unit: '%' }),
  ],
  draw(studio) {
    const { area, samples, short } = studio;
    const scenes = studio.passages(studio.num('scenes'));
    const rows = Math.min(studio.num('rows'), scenes.length);
    const gap = studio.num('gap') * short;
    const boxes = bands(area, 'y', even(rows), gap * 2);
    const drawing: Drawing = { nodes: [], zones: [] };
    boxes.forEach((row, j) => {
      const own = scenes.slice(
        Math.round((j * scenes.length) / rows),
        Math.round(((j + 1) * scenes.length) / rows),
      );
      const columns = bands(
        row,
        'x',
        own.map(({ part }) => 0.02 + part),
        gap,
      );
      own.forEach(({ from, to }, i) => {
        const frames = samples.slice(from, to);
        const light = frames.reduce((sum, frame) => sum + frame.light.mean, 0) / frames.length;
        const { x, w, y, h } = columns[i] as (typeof columns)[number];
        const high = Math.max(w / 2, h * Math.min(1, 0.42 + light * 0.85));
        const colors = studio.colorsOf(frames, studio.num('colors')).toReversed();
        // Each gate stands inside the last one, narrower by the part of its color.
        let left = 1;
        for (const { hex, share } of colors) {
          const scale = Math.max(0, left) ** 0.75;
          left -= share;
          const [aw, ah] = [w * scale, high * (0.25 + 0.75 * scale)];
          const [ax, base] = [x + (w - aw) / 2, y + h];
          const r = aw / 2;
          const d = `M${f(ax)} ${f(base)}L${f(ax)} ${f(base - Math.max(0, ah - r))}${archTop(ax, base - Math.max(0, ah - r), r)}L${f(ax + aw)} ${f(base)}Z`;
          if (aw > short * 0.004) drawing.nodes.push({ kind: 'path', d, fill: hex });
        }
        const index = from + ((to - from) >> 1);
        if (studio.isRead(index))
          drawing.zones.push({ kind: 'box', index, x, y: y + h - high, w, h: high });
      });
    });
    return drawing;
  },
};

const archTop = (x: number, y: number, r: number) => {
  const k = r * 0.5523;
  return `C${f(x)} ${f(y - k)} ${f(x + r - k)} ${f(y - r)} ${f(x + r)} ${f(y - r)}C${f(x + r + k)} ${f(y - r)} ${f(x + r * 2)} ${f(y - k)} ${f(x + r * 2)} ${f(y)}`;
};

/**
 * The outlines of everything in a field that is at least `level`, as closed lines with the high
 * side always to the same hand, so that holes run the other way around.
 */
function outlines(field: readonly (readonly number[])[], level: number): Point[][] {
  const [rows, columns] = [field.length, field[0]?.length ?? 0];
  const at = (r: number, c: number) => field[r]?.[c] ?? Number.NEGATIVE_INFINITY;
  const next = new Map<string, { to: string; point: Point }>();
  const key = (r: number, c: number, side: string) => `${r},${c},${side}`;
  const cut = (a: number, b: number) =>
    Number.isFinite(a) && Number.isFinite(b)
      ? Math.min(0.98, Math.max(0.02, (level - a) / (b - a)))
      : 0.5;
  for (let r = -1; r < rows; r++) {
    for (let c = -1; c < columns; c++) {
      const [tl, tr, br, bl] = [at(r, c), at(r, c + 1), at(r + 1, c + 1), at(r + 1, c)];
      const code = [tl, tr, br, bl].reduce((sum, v, i) => sum + (v >= level ? 1 << i : 0), 0);
      if (code === 0 || code === 15) continue;
      const sides = {
        t: [key(r, c, 'h'), [c + cut(tl, tr), r]],
        b: [key(r + 1, c, 'h'), [c + cut(bl, br), r + 1]],
        l: [key(r, c, 'v'), [c, r + cut(tl, bl)]],
        r: [key(r, c + 1, 'v'), [c + 1, r + cut(tr, br)]],
      } as const;
      const lines: Record<number, string> = {
        ...{ 1: 'tl', 2: 'rt', 4: 'br', 8: 'lb', 3: 'rl', 6: 'bt', 12: 'lr', 9: 'tb' },
        ...{ 14: 'lt', 13: 'tr', 11: 'rb', 7: 'bl', 5: 'tlbr', 10: 'rtlb' },
      };
      const path = lines[code] as string;
      for (let i = 0; i < path.length; i += 2) {
        const from = sides[path[i] as 't'];
        const to = sides[path[i + 1] as 't'];
        next.set(from[0], { to: to[0], point: from[1] as unknown as Point });
      }
    }
  }
  const loops: Point[][] = [];
  while (next.size > 0) {
    const loop: Point[] = [];
    let id = next.keys().next().value as string;
    for (;;) {
      const step = next.get(id);
      if (!step) break;
      next.delete(id);
      loop.push(step.point);
      id = step.to;
    }
    if (loop.length > 2) loops.push(loop);
  }
  return loops;
}

const contours: Composition = {
  id: 'contours',
  label: 'Contours',
  group: 'Abstract',
  note: 'A map of the film’s light: across is time, down is the height in the picture',
  bleeds: true,
  usesMethod: false,
  controls: [
    range('levels', 'Levels', [3, 16, 1], 10),
    range('smooth', 'Smoothness', [0.2, 4, 0.1], 2),
    choice('style', 'Drawn as', [
      ['fill', 'Areas of color'],
      ['line', 'Lines'],
    ]),
  ],
  draw(studio) {
    const { area, samples, palette, short } = studio;
    const count = Math.min(samples.length, 72);
    const chosen = thin(samples.length, count);
    const sigma = studio.num('smooth');
    const light = chosen.map((i) =>
      (samples[i] as Frame).profile.map((rgb) => Math.cbrt(luminance(rgb))),
    );
    // Time jumps where a picture hardly changes from top to bottom, so it needs more smoothing.
    const alongTime = blur(light, (sigma * 1.6 * count) / 72);
    const field = turn(blur(turn(alongTime), sigma));
    const map = turn(field);
    const all = map.flat().sort((a, b) => a - b);
    const levels = studio.num('levels');
    // Levels hold equal areas, so that a dark film has as many of them as a light one.
    const cuts = Array.from({ length: levels }, (_, i) =>
      i === 0 ? Number.NEGATIVE_INFINITY : (all[Math.floor((i * all.length) / levels)] as number),
    );
    // A map needs an even ramp: from the darkest color through the most colorful to the lightest.
    const byLight = [...palette].sort((p, q) => p.lab[0] - q.lab[0]);
    const [dark, bright] = [byLight[0] as PaletteColor, byLight.at(-1) as PaletteColor];
    const vivid = byLight.reduce((best, c) => (chroma(c.lab) > chroma(best.lab) ? c : best));
    const colorAt = (i: number) => {
      const t = levels > 1 ? i / (levels - 1) : 0;
      const middle = Math.min(
        0.75,
        Math.max(0.25, (vivid.lab[0] - dark.lab[0]) / Math.max(0.01, bright.lab[0] - dark.lab[0])),
      );
      const [from, to, part] =
        t < middle ? [dark, vivid, t / middle] : [vivid, bright, (t - middle) / (1 - middle)];
      const mixed = from.lab.map(
        (v, k) => v + ((to.lab[k] as number) - v) * part,
      ) as unknown as Lab;
      return toHex(fromLab(mixed));
    };
    const [rows, columns] = [map.length, count];
    const toSheet = ([c, r]: Point): Point => [
      area.x + area.w * Math.min(1, Math.max(0, c / Math.max(1, columns - 1))),
      area.y + area.h * Math.min(1, Math.max(0, r / (rows - 1))),
    ];
    const isLine = studio.str('style') === 'line';
    const nodes: Node[] = isLine ? [] : [{ kind: 'rect', ...area, fill: colorAt(0) }];
    for (let i = 1; i < levels; i++) {
      const loops = outlines(map, cuts[i] as number).map((loop) => loop.map(toSheet));
      const d = loops.map((loop) => smooth(loop, area, isLine)).join('');
      if (!d) continue;
      if (isLine) {
        const isKept = studio.edition === 1;
        const width =
          short * (isKept ? 0.0012 + 0.0022 * (i / levels) : 0.004 + 0.005 * (i / levels));
        const color = isKept ? colorAt(i) : setOff(colorAt(i), studio.paper, 2.2);
        nodes.push({ kind: 'line', d, color, width });
      } else nodes.push({ kind: 'path', d, fill: colorAt(i) });
    }
    const boxes = bands(area, 'x', even(count));
    const zones = boxes.map(
      (box, i): Zone => ({ kind: 'box', index: chosen[i] as number, ...box }),
    );
    return { nodes, zones: zones.filter(({ index }) => studio.isRead(index)) };
  },
};

const turn = (rows: readonly (readonly number[])[]): number[][] =>
  (rows[0] ?? []).map((_, c) => rows.map((row) => row[c] as number));

/**
 * Rounds a closed line through the middles of its sides. Along the edge of the art it stays put, or is
 * left out if it is drawn as a line: there it would look like a broken frame.
 */
function smooth(
  loop: readonly Point[],
  area: { x: number; y: number; w: number; h: number },
  isOpen: boolean,
): string {
  const isEdge = ([x, y]: Point) =>
    x <= area.x + 0.5 ||
    y <= area.y + 0.5 ||
    x >= area.x + area.w - 0.5 ||
    y >= area.y + area.h - 0.5;
  const mid = (p: Point, q: Point): Point => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const start = mid(loop.at(-1) as Point, loop[0] as Point);
  let d = `M${f(start[0])} ${f(start[1])}`;
  loop.forEach((point, i) => {
    const [before, after] = [loop.at(i - 1) as Point, loop[(i + 1) % loop.length] as Point];
    const to = mid(point, after);
    const go = (other: Point) => (isOpen && isEdge(other) ? 'M' : 'L');
    d += isEdge(point)
      ? `${go(before)}${f(point[0])} ${f(point[1])}${go(after)}${f(to[0])} ${f(to[1])}`
      : `Q${f(point[0])} ${f(point[1])} ${f(to[0])} ${f(to[1])}`;
  });
  return isOpen && loop.some(isEdge) ? d : `${d}Z`;
}

export const ABSTRACT = [rings, dial, orbits, ridges, contours, planets, arches, pleats, dots];
