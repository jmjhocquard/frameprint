import type { Frame } from '../../core/film.ts';
import { worth } from '../eye.ts';
import { type Box, inset, type Node, type Point, type Zone } from '../scene.ts';
import { boxPath, divide, even, f, polygon, rounded } from '../shapes.ts';
import {
  acts,
  bands,
  bestIn,
  type Composition,
  choice,
  type Passage,
  range,
  type Studio,
  setOff,
  show,
  thin,
} from './kit.ts';

/* Artworks that came with the second edition. Documents of the first one get them as they are too. */

const seen = ({ isRead }: Studio, zones: readonly Zone[]) =>
  zones.filter(({ index }) => isRead(index));

/** The part of a shape's surroundings that lies on the artwork, for the picture inside it. */
function boxOn(area: Box, points: readonly Point[]): Box | null {
  const xs = points.map(([x]) => Math.min(area.x + area.w, Math.max(area.x, x)));
  const ys = points.map(([, y]) => Math.min(area.y + area.h, Math.max(area.y, y)));
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x, Math.max(...ys) - y];
  return w > 1 && h > 1 ? { x, y, w, h } : null;
}

/** A shape in the color of a moment, or as a window onto its picture. */
function filled(studio: Studio, points: readonly Point[], frame: Frame, isPicture: boolean): Node {
  const d = polygon(points);
  const box = isPicture ? boxOn(studio.area, points) : null;
  return box
    ? { kind: 'clip', d, nodes: [show(studio, frame, box)] }
    : { kind: 'path', d, fill: studio.tone(frame) };
}

/** One picture melts into the next in so many steps of equal strength. */
const STEPS = 32;
/**
 * Steps that start again from the two pictures. Colors are rounded after every layer, so with all
 * steps on top of each other they would end up far from where they should. Halfway the edge of a
 * new start could be seen as a faint line, so there is none.
 */
const FRESH: ReadonlySet<number> = new Set([3, 6, 9, 11, 13, 19, 21, 23, 26, 29]);

/** Where a transition with a soft start and end has come to a strength, both from 0 to 1. */
const placeOf = (strength: number) => 0.5 - Math.sin(Math.asin(1 - 2 * strength) / 3);

/** What lies over a picture, from the start of the overlap on, for the next one to take its place. */
function melt(last: Node, next: Node, isDown: boolean, over: number): Node[] {
  const from = (node: Node, y: number, opacity: number): Node => {
    const { start, length } = spanOf(node, isDown);
    return { ...rest(node, Math.max(0, (y - start) / length), isDown), opacity };
  };
  const { start } = spanOf(next, isDown);
  const nodes: Node[] = [];
  let shown = 0;
  for (let q = 0; q < STEPS; q++) {
    // Half a step early and half a step late, so that on average it is right.
    const y = start + over * placeOf((q + 0.5) / STEPS);
    const wanted = (q + 1) / STEPS;
    if (FRESH.has(q)) {
      // The stronger picture first, whole, and the other one over it.
      nodes.push(
        ...(wanted < 0.5
          ? [from(last, y, 1), from(next, y, wanted)]
          : [from(next, y, 1), from(last, y, 1 - wanted)]),
      );
    } else nodes.push(from(next, y, q < STEPS - 1 ? (wanted - shown) / (1 - shown) : 1));
    shown = wanted;
  }
  return nodes;
}

const spanOf = (node: Node, isDown: boolean) => {
  if (node.kind !== 'image' && node.kind !== 'rect') throw new TypeError('This is no picture.');
  return isDown ? { start: node.y, length: node.h } : { start: node.x, length: node.w };
};

const dissolve: Composition = {
  id: 'dissolve',
  label: 'Dissolve',
  group: 'Photograph',
  note: 'A few pictures that melt into each other, like a cross-fade held still',
  bleeds: true,
  usesMethod: false,
  usesPictures: true,
  controls: [
    range('count', 'Pictures', [2, 5, 1], 3),
    range('overlap', 'Overlap', [0.05, 1, 0.05], 0.6, { unit: '%' }),
    range('other', 'Choice of pictures', [1, 6, 1], 1, { least: 'Best' }),
    choice('axis', 'Direction', [
      ['auto', 'By the format'],
      ['y', 'Downwards'],
      ['x', 'To the right'],
    ]),
  ],
  draw(studio) {
    const { area, samples } = studio;
    const parts = acts(samples.length, studio.num('count'));
    const count = parts.length;
    const reach = 1 + studio.num('overlap') / 2;
    const aspect = samples[0]?.aspect ?? 16 / 9;
    const off = (w: number, h: number) => Math.abs(Math.log(w / h / aspect));
    const isDown =
      studio.str('axis') === 'auto'
        ? off(area.w, (area.h / count) * reach) <= off((area.w / count) * reach, area.h)
        : studio.str('axis') === 'y';
    const [start, length] = isDown ? [area.y, area.h] : [area.x, area.w];
    const step = length / count;
    const over = step * studio.num('overlap');
    const nodes: Node[] = [];
    const zones: Zone[] = [];
    const taken: number[] = [];
    let last: Node | null = null;
    parts.forEach((part, k) => {
      const from = k > 0 ? start + k * step - over / 2 : start;
      const to = k < count - 1 ? start + (k + 1) * step + over / 2 : start + length;
      const cut = (a: number, b: number): Box =>
        isDown ? { ...area, y: a, h: b - a } : { ...area, x: a, w: b - a };
      const box = cut(from, to);
      const index = nthBest(studio, part, box.w / box.h, taken, studio.num('other'));
      taken.push(index);
      const picture = show(studio, samples[index] as Frame, box);
      zones.push({ kind: 'box', index, ...cut(start + k * step, start + (k + 1) * step) });
      if (k === 0) {
        nodes.push(picture);
        last = picture;
        return;
      }
      nodes.push(...melt(last as Node, picture, isDown, over));
      last = picture;
    });
    return { nodes, zones: seen(studio, zones) };
  },
};

/** What is left of a picture, or of a plain color, without its first part. */
function rest(node: Node, part: number, isDown: boolean) {
  if (node.kind !== 'image' && node.kind !== 'rect') throw new TypeError('This is no picture.');
  const less = (box: Box): Box =>
    isDown
      ? { ...box, y: box.y + box.h * part, h: box.h * (1 - part) }
      : { ...box, x: box.x + box.w * part, w: box.w * (1 - part) };
  const { x, y, w, h } = less(node);
  const place = { x, y, w, h };
  return node.kind === 'image'
    ? { ...node, ...place, crop: less(node.crop) }
    : { ...node, ...place };
}

/** The best picture of a passage, or the second best, and so on as far as there are any. */
function nthBest(
  studio: Studio,
  { from, to }: { from: number; to: number },
  aspect: number,
  taken: readonly number[],
  nth: number,
): number {
  const passed: number[] = [];
  for (;;) {
    const index = bestIn(studio, { from, to }, aspect, [...taken, ...passed]);
    if (passed.length + 1 >= nth || passed.includes(index)) return index;
    passed.push(index);
  }
}

/** Millimeters of 35 mm film: the strip, its picture, and the holes that move it. */
const STOCK = {
  ...{ strip: 35, space: 5, picture: 24.9, line: 0.7 },
  hole: { w: 2.8, h: 1.98, pitch: 4.75, edge: 2, radius: 0.5 },
} as const;

const strip: Composition = {
  id: 'strip',
  label: 'Film strip',
  group: 'Photograph',
  note: 'The film as strips of 35 mm stock that run on beyond the sheet',
  bleeds: true,
  usesMethod: false,
  usesPictures: true,
  controls: [
    range('strips', 'Strips', [1, 6, 1], 3),
    range('shift', 'Shift from strip to strip', [0, 1, 0.05], 0.4, { unit: '%' }),
  ],
  draw(studio) {
    const { area, samples, paper } = studio;
    const count = studio.num('strips');
    const { hole } = STOCK;
    const mm = area.w / (STOCK.strip * count + STOCK.space * (count + 1));
    const holes = Math.round(STOCK.picture / (samples[0]?.aspect ?? 16 / 9) / hole.pitch);
    const pitch = Math.min(4, Math.max(2, holes)) * hole.pitch * mm;
    const rows = Math.ceil(area.h / pitch) + 1;
    const chosen = thin(samples.length, count * rows);
    const zones: Zone[] = [];
    const base = setOff('#161412', paper, 1.3);
    const bottom = area.y + area.h;
    const nodes = Array.from({ length: count }, (_, k): Node[] => {
      const x = area.x + (STOCK.space + k * (STOCK.strip + STOCK.space)) * mm;
      const top = area.y - ((k * studio.num('shift')) % 1) * pitch;
      let d = '';
      for (let y = top + 1.4 * mm; y < bottom; y += hole.pitch * mm) {
        if (y + hole.h * mm < area.y) continue;
        for (const side of [hole.edge, STOCK.strip - hole.edge - hole.w]) {
          const box = { x: x + side * mm, y, w: hole.w * mm, h: hole.h * mm };
          d += rounded(box, hole.radius * mm);
        }
      }
      const pictures = Array.from({ length: rows }, (_, j) => {
        const place = Math.floor(((k * rows + j) * chosen.length) / (count * rows));
        const index = chosen[place] as number;
        const box: Box = {
          x: x + ((STOCK.strip - STOCK.picture) / 2) * mm,
          y: top + j * pitch + (STOCK.line / 2) * mm,
          ...{ w: STOCK.picture * mm, h: pitch - STOCK.line * mm },
        };
        zones.push({ kind: 'box', index, ...box });
        return show(studio, samples[index] as Frame, box);
      });
      return [
        { kind: 'rect', x, y: area.y, w: STOCK.strip * mm, h: area.h, fill: base },
        ...(d ? [{ kind: 'path' as const, d, fill: paper }] : []),
        ...pictures,
      ];
    });
    return {
      nodes: [{ kind: 'clip', d: boxPath(area), nodes: nodes.flat() }],
      zones: seen(studio, zones),
    };
  },
};

/** Breaks scenes into rows that are about equally long, with at least one scene in each. */
function rowsOf(parts: readonly Passage[], count: number): Passage[][] {
  const rows: Passage[][] = [[]];
  let sum = 0;
  parts.forEach((part, i) => {
    rows.at(-1)?.push(part);
    sum += part.part;
    const next = parts[i + 1];
    const needed = count - rows.length;
    if (!next || needed === 0) return;
    const goal = rows.length / count;
    const isNear = Math.abs(sum - goal) <= Math.abs(sum + next.part - goal);
    if (isNear || parts.length - i - 1 <= needed) rows.push([]);
  });
  return rows;
}

const shots: Composition = {
  id: 'shots',
  label: 'Shot list',
  group: 'Photograph',
  note: 'A picture for every scene, as wide as the scene is long, set like a paragraph',
  bleeds: false,
  usesMethod: false,
  usesPictures: true,
  controls: [
    range('scenes', 'Scenes', [6, 48, 1], 26),
    range('rows', 'Rows', [0, 14, 1], 0, { least: 'Auto' }),
    range('gap', 'Space between', [0, 0.04, 0.001], 0.008, { unit: '%' }),
  ],
  draw(studio) {
    const { area, samples, short } = studio;
    const parts = studio.passages(studio.num('scenes'));
    const gap = studio.num('gap') * short;
    // As many rows as give a scene of usual length about the shape of a picture.
    const usual = Math.round(Math.sqrt((1.5 * parts.length * area.h) / area.w));
    const count = Math.max(1, Math.min(parts.length, studio.num('rows') || usual));
    const rows = rowsOf(parts, count);
    const boxes = bands(area, 'y', even(rows.length), gap);
    const nodes: Node[] = [];
    const zones: Zone[] = [];
    rows.forEach((row, j) => {
      const widths = row.map(({ part }) => part + 0.012);
      const cells = bands(boxes[j] as Box, 'x', widths, gap);
      row.forEach((part, i) => {
        const box = cells[i] as Box;
        const index = bestIn(studio, part, box.w / box.h);
        nodes.push(show(studio, samples[index] as Frame, box));
        zones.push({ kind: 'box', index, ...box });
      });
    });
    return { nodes, zones: seen(studio, zones) };
  },
};

const coil: Composition = {
  id: 'coil',
  label: 'Coil',
  group: 'Abstract',
  note: 'A shell of chambers: the film starts in its eye and grows beyond the sheet',
  bleeds: true,
  usesMethod: true,
  usesPictures: true,
  controls: [
    range('chambers', 'Chambers', [8, 72, 1], 48),
    range('growth', 'Growth with each turn', [1.3, 4, 0.05], 2),
    choice('fill', 'Chambers show', [
      ['colors', 'Colors'],
      ['pictures', 'Pictures'],
      ['both', 'Both in turn'],
    ]),
  ],
  draw(studio) {
    const { area, samples, short } = studio;
    const [cx, cy] = [area.x + area.w * 0.6, area.y + area.h * 0.4];
    const growth = studio.num('growth');
    const corner = Math.hypot(area.w * 0.6, area.h * 0.6);
    const eye = short * 0.012;
    // The last turn has to have passed the furthest corner before it ends.
    const turns = Math.log((corner * growth) / eye) / Math.log(growth);
    const reach = (turn: number) => eye * growth ** turn;
    const point = (turn: number, r: number): Point => [
      cx + r * Math.sin(turn * 2 * Math.PI),
      cy - r * Math.cos(turn * 2 * Math.PI),
    ];
    const chosen = thin(samples.length, studio.num('chambers'));
    const fill = studio.str('fill');
    const nodes: Node[] = [];
    const zones: Zone[] = [];
    // From the outside in, each a little under the next one, so that no paper shows between them.
    for (let i = chosen.length - 1; i >= 0; i--) {
      const index = chosen[i] as number;
      const from = (i / chosen.length) * turns;
      const to = ((i + 1) / chosen.length) * turns;
      const end = to + (i < chosen.length - 1 ? 0.002 : 0);
      const steps = Math.max(3, Math.ceil((end - from) * 72));
      const turnAt = (k: number) => from + ((end - from) * k) / steps;
      const all = Array.from({ length: steps + 1 }, (_, k) => turnAt(k));
      const outer = all.map((turn) => point(turn, reach(turn)));
      const inner = all.toReversed().map((turn) => point(turn, reach(turn - 1) * 0.995));
      const isPicture = fill === 'pictures' || (fill === 'both' && i % 2 === 0);
      nodes.push(filled(studio, [...outer, ...inner], samples[index] as Frame, isPicture));
      const middle = reach((from + to) / 2);
      const ring = { kind: 'ring', index, cx, cy, inner: middle / growth, outer: middle } as const;
      const start = from % 1;
      const stop = start + Math.min(1, to - from);
      zones.push({ ...ring, start, end: Math.min(1, stop) });
      if (stop > 1) zones.push({ ...ring, start: 0, end: stop - 1 });
    }
    return {
      nodes: [{ kind: 'clip', d: boxPath(area), nodes }],
      zones: seen(studio, zones),
    };
  },
};

const slant: Composition = {
  id: 'slant',
  label: 'Slant',
  group: 'Abstract',
  note: 'A bar for every scene across the sheet: as wide as it is long, as long as it is light',
  bleeds: true,
  usesMethod: true,
  usesPictures: true,
  controls: [
    range('bars', 'Bars', [3, 24, 1], 11),
    range('angle', 'Angle', [15, 75, 1], 52, { unit: '°' }),
    range('photos', 'Bars with pictures', [0, 1, 0.05], 0.2, { unit: '%' }),
  ],
  draw(studio) {
    const { area, samples, short, reel } = studio;
    const angle = (studio.num('angle') * Math.PI) / 180;
    // Along the bars, up to the right, and across them, down to the right.
    const along: Point = [Math.cos(angle), -Math.sin(angle)];
    const across: Point = [Math.sin(angle), Math.cos(angle)];
    const corners: Point[] = [
      ...([area.x, area.x + area.w] as const).flatMap((x): Point[] => [
        [x, area.y],
        [x, area.y + area.h],
      ]),
    ];
    const over = corners.map(([x, y]) => x * across[0] + y * across[1]);
    const [first, last] = [Math.min(...over), Math.max(...over)];
    const parts = studio.passages(studio.num('bars'));
    const best = parts.map((part) => bestIn(studio, part, 1.2));
    const value = parts.map(
      ({ part }, i) => worth(samples[best[i] as number] as Frame, 1.2, reel) * Math.sqrt(part),
    );
    const photos = new Set(
      parts
        .map((_, i) => i)
        .sort((p, q) => (value[q] as number) - (value[p] as number))
        .slice(0, Math.round(studio.num('photos') * parts.length)),
    );
    const gap = short * 0.012;
    const pad = (last - first) * 0.06;
    const length = last - first - pad * 2 + gap;
    const cuts = divide(first + pad, length, widthsOf(parts, photos, (short * 0.16) / length));
    const lights = parts.map(({ from, to }) => {
      const frames = samples.slice(from, to);
      return frames.reduce((sum, { light }) => sum + light.mean, 0) / frames.length;
    });
    const [least, most] = [Math.min(...lights), Math.max(...lights)];
    const at = (p: number, q: number): Point => [
      p * along[0] + q * across[0],
      p * along[1] + q * across[1],
    ];
    const far = area.w + area.h;
    const nodes: Node[] = [];
    const zones: Zone[] = [];
    parts.forEach((_, i) => {
      const [near, end] = [cuts[i] as number, (cuts[i + 1] as number) - gap];
      const [start, stop] = crossing(area, (near + end) / 2, along, across);
      const light = most > least ? ((lights[i] as number) - least) / (most - least) : 1;
      const long = (stop - start) * (0.3 + 0.62 * light);
      // In turn from the lower left and from the upper right, always from beyond the edge.
      const [p0, p1] = i % 2 ? [stop - long, stop + far] : [start - far, start + long];
      const points = [at(p0, near), at(p1, near), at(p1, end), at(p0, end)];
      const index = best[i] as number;
      nodes.push(filled(studio, points, samples[index] as Frame, photos.has(i)));
      const box = boxOn(area, points);
      if (box) zones.push({ kind: 'box', index, ...box });
    });
    return {
      nodes: [{ kind: 'clip', d: boxPath(area), nodes }],
      zones: seen(studio, zones),
    };
  },
};

/** Shares of the sheet for bars, where those with pictures get at least `least`, if they can. */
function widthsOf(parts: readonly Passage[], photos: ReadonlySet<number>, least: number) {
  const usual = parts.map(({ part }) => 0.35 / parts.length + part);
  const total = usual.reduce((sum, w) => sum + w, 0);
  const shares = usual.map((w) => w / total);
  const wide = shares.map((w, i) => (photos.has(i) ? Math.max(w, least) : w));
  const taken = wide.reduce((sum, w, i) => sum + (photos.has(i) ? w : 0), 0);
  const others = shares.reduce((sum, w, i) => sum + (photos.has(i) ? 0 : w), 0);
  if (taken > 0.6 || others === 0) return shares;
  return wide.map((w, i) => (photos.has(i) ? w : (w * (1 - taken)) / others));
}

/** Where a line at `q` across enters and leaves the artwork, as lengths along it. */
function crossing(area: Box, q: number, along: Point, across: Point): [number, number] {
  let [start, stop] = [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY];
  for (const [k, from, to] of [
    [0, area.x, area.x + area.w],
    [1, area.y, area.y + area.h],
  ] as const) {
    const ends = [from, to].map((edge) => (edge - q * across[k]) / along[k]);
    start = Math.max(start, Math.min(...ends));
    stop = Math.min(stop, Math.max(...ends));
  }
  return [start, Math.max(start, stop)];
}

/** Whole minutes, or seconds for what is shorter than one. */
const minutesOf = (duration: number) => {
  const isShort = Math.round(duration) < 60;
  return {
    count: Math.max(1, Math.round(isShort ? duration : duration / 60)),
    unit: isShort ? 'second' : 'minute',
  };
};

const numeral: Composition = {
  id: 'numeral',
  label: 'Running time',
  group: 'Type',
  note: 'The minutes of the film as giant figures, filled with the film',
  bleeds: true,
  usesMethod: true,
  usesPictures: true,
  controls: [
    choice('fill', 'Figures show', [
      ['colors', 'The colors of the film'],
      ['pictures', 'A picture in each'],
    ]),
    range('size', 'Size', [0.4, 1, 0.02], 1, { unit: '%' }),
  ],
  time({ duration }) {
    const { count, unit } = minutesOf(duration);
    return `${count} ${unit}${count === 1 ? '' : 's'}`;
  },
  draw(studio) {
    const { area, samples, short, duration } = studio;
    const figures = [...String(minutesOf(duration).count)].map((figure) => {
      const d = studio
        .write(figure, 0, 0, 1000, { isDisplay: true })
        .map((node) => (node.kind === 'path' ? node.d : ''))
        .join('');
      return { d, box: boundsOf(d) };
    });
    const parts = acts(samples.length, figures.length);
    const stripes = (box: Box, { from, to }: { from: number; to: number }) => {
      const boxes = bands(box, 'y', even(to - from));
      return {
        nodes: boxes.map((own, i): Node => {
          const tone = studio.tone(samples[from + i] as Frame);
          return { kind: 'rect', ...own, fill: setOff(tone, studio.paper, 1.7) };
        }),
        zones: boxes.map((own, i): Zone => ({ kind: 'box', index: from + i, ...own })),
      };
    };
    // Letters that only the system has cannot become a window, so the film shows as it is.
    if (figures.some(({ box }) => !box)) {
      const { nodes, zones } = stripes(area, { from: 0, to: samples.length });
      return { nodes, zones: seen(studio, zones) };
    }
    const places = placesFor(
      inset(area, Math.min(short * 0.05, area.w * 0.1, area.h * 0.1)),
      figures.map(({ box }) => box as Box),
      short * 0.03,
      studio.num('size'),
    );
    const nodes: Node[] = [];
    const zones: Zone[] = [];
    figures.forEach(({ d, box }, i) => {
      const from = box as Box;
      const to = places[i] as Box;
      const by = to.w / from.w;
      const moved = d.replace(
        /(-?[\d.]+) (-?[\d.]+)/g,
        (_, x, y) =>
          `${f(to.x + (Number(x) - from.x) * by)} ${f(to.y + (Number(y) - from.y) * by)}`,
      );
      // With fewer moments than figures, the last ones say it again.
      const part = parts[Math.min(i, parts.length - 1)] as Passage;
      if (studio.str('fill') === 'pictures') {
        const index = bestIn(studio, part, to.w / to.h);
        const picture = show(studio, samples[index] as Frame, to);
        nodes.push({ kind: 'clip', d: moved, nodes: [picture] });
        zones.push({ kind: 'box', index, ...to });
        return;
      }
      const own = stripes(to, part);
      nodes.push({ kind: 'clip', d: moved, nodes: own.nodes });
      zones.push(...own.zones);
    });
    return { nodes, zones: seen(studio, zones) };
  },
};

/** The box around an outline, or `null` if there is none. */
function boundsOf(d: string): Box | null {
  const points = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  if (points.length === 0) return null;
  const [xs, ys] = [points.map((p) => p[0] as number), points.map((p) => p[1] as number)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x, Math.max(...ys) - y];
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

/** Figures in one or more lines, whichever way they get largest, all at the same scale. */
function placesFor(area: Box, figures: readonly Box[], gap: number, size: number): Box[] {
  const highest = Math.max(...figures.map(({ h }) => h));
  const linesOf = (rows: number) => {
    const per = Math.ceil(figures.length / rows);
    return Array.from({ length: rows }, (_, r) => figures.slice(r * per, (r + 1) * per)).filter(
      (line) => line.length > 0,
    );
  };
  const scaleOf = (lines: readonly (readonly Box[])[]) => {
    const wide = lines.map(
      (line) => (area.w - gap * (line.length - 1)) / line.reduce((sum, { w }) => sum + w, 0),
    );
    return Math.min(...wide, (area.h - gap * (lines.length - 1)) / (highest * lines.length));
  };
  const lines = figures
    .map((_, i) => linesOf(i + 1))
    .reduce((best, own) => (scaleOf(own) > scaleOf(best) + 1e-9 ? own : best));
  const by = scaleOf(lines) * size;
  const row = (area.h + gap) / lines.length;
  return lines.flatMap((line, r) => {
    const wide = line.reduce((sum, { w }) => sum + w * by, 0) + gap * (line.length - 1);
    let x = area.x + (area.w - wide) / 2;
    const middle = area.y + row * r + (row - gap) / 2;
    return line.map(({ w, h }) => {
      const box = { x, y: middle - (h * by) / 2, w: w * by, h: h * by };
      x += box.w + gap;
      return box;
    });
  });
}

export const CINEMA = [dissolve, shots, strip, coil, slant, numeral].map(
  (own): Composition => ({ ...own, draw: (studio) => own.draw({ ...studio, edition: 2 }) }),
);
