import { GRID_COLUMNS, GRID_ROWS, type Rgb, toLab } from '../../core/color.ts';
import type { Frame } from '../../core/film.ts';
import { nearest } from '../palette.ts';
import type { Node, Point } from '../scene.ts';
import { blur, boxPath, circle, curve, even, f, sector } from '../shapes.ts';
import {
  AXIS,
  bands,
  boxZones,
  type Composition,
  cells,
  choice,
  range,
  type Studio,
  thin,
  toggle,
  WEIGHT,
  weightsOf,
} from './kit.ts';

const samplesBands = (studio: Studio, gap = 0) => {
  const { area, samples, duration } = studio;
  const axis = studio.str('axis');
  const parts = weightsOf(samples, studio.str('weight'), duration);
  return bands(area, axis, parts, gap);
};

const barcode: Composition = {
  id: 'barcode',
  label: 'Barcode',
  group: 'Color',
  note: 'One stripe for every moment, from the first to the last',
  bleeds: true,
  usesMethod: true,
  controls: [
    AXIS,
    WEIGHT,
    toggle('blend', 'Blend into each other', false),
    range('gap', 'Space between', [0, 0.7, 0.05], 0, { unit: '%' }),
  ],
  draw(studio) {
    const { area, samples } = studio;
    const isAcross = studio.str('axis') === 'x';
    const boxes = samplesBands(studio);
    const zones = boxZones(boxes, studio);
    if (studio.on('blend') && samples.length > 1) {
      const middle = (i: number) => {
        const box = boxes[i] as (typeof boxes)[number];
        return isAcross
          ? (box.x + box.w / 2 - area.x) / area.w
          : (box.y + box.h / 2 - area.y) / area.h;
      };
      const stops = samples.map((frame, i) => ({ at: middle(i), color: studio.tone(frame) }));
      const to: Point = isAcross ? [area.x + area.w, area.y] : [area.x, area.y + area.h];
      const fill = { from: [area.x, area.y] as const, to, stops };
      return { zones, nodes: [{ kind: 'rect', ...area, fill }] };
    }
    const gap = studio.num('gap');
    const nodes = boxes.map((box, i): Node => {
      const fill = studio.tone(samples[i] as Frame);
      if (gap === 0) return { kind: 'rect', ...box, fill };
      const [w, h] = isAcross ? [box.w * (1 - gap), box.h] : [box.w, box.h * (1 - gap)];
      return { kind: 'rect', x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h, fill };
    });
    return { zones, nodes };
  },
};

const horizon: Composition = {
  id: 'horizon',
  label: 'Horizon',
  group: 'Color',
  note: 'Every picture blurred sideways, so skies stay above seas',
  bleeds: false,
  usesMethod: false,
  controls: [
    WEIGHT,
    range('slices', 'Slices from top to bottom', [2, 24, 1], 24),
    toggle('hard', 'Hard edges', false),
  ],
  draw(studio) {
    const boxes = bands(
      studio.area,
      'x',
      weightsOf(studio.samples, studio.str('weight'), studio.duration),
    );
    const count = studio.num('slices');
    const nodes = boxes.map((box, i): Node => {
      const { profile } = studio.samples[i] as Frame;
      const colors = Array.from({ length: count }, (_, k) => {
        const slice = profile.slice(
          Math.floor((k * profile.length) / count),
          Math.max(1, Math.floor(((k + 1) * profile.length) / count)),
        );
        return studio.color(meanOf(slice));
      });
      const stops = studio.on('hard')
        ? colors.flatMap((color, k) => [
            { at: k / count, color },
            { at: (k + 1) / count, color },
          ])
        : colors.map((color, k) => ({ at: (k + 0.5) / count, color }));
      return {
        kind: 'rect',
        ...box,
        fill: { from: [box.x, box.y], to: [box.x, box.y + box.h], stops },
      };
    });
    return { nodes, zones: boxZones(boxes, studio) };
  },
};

const meanOf = (colors: readonly Rgb[]): Rgb =>
  [0, 1, 2].map((k) =>
    Math.round(colors.reduce((sum, c) => sum + (c[k] as number), 0) / Math.max(1, colors.length)),
  ) as unknown as Rgb;

/** Continues the line from `inner` through `edge` for half a step, as shares of a whole. */
function extend(edge: readonly number[], inner: readonly number[]): number[] {
  const row = edge.map((v, k) => Math.max(0, v + (v - (inner[k] as number)) / 2));
  const total = row.reduce((sum, v) => sum + v, 0) || 1;
  return row.map((v) => v / total);
}

const strata: Composition = {
  id: 'strata',
  label: 'Strata',
  group: 'Color',
  note: 'The main colors of the film as layers, each as thick as its share at the time',
  bleeds: true,
  usesMethod: false,
  controls: [
    choice('shape', 'Shape', [
      ['full', 'Fills the picture'],
      ['river', 'As wide as the light'],
    ]),
    range('smooth', 'Smoothness', [0.004, 0.08, 0.002], 0.022, { unit: '%' }),
  ],
  draw(studio) {
    const { area, samples, palette } = studio;
    const boxes = bands(area, 'x', even(samples.length));
    // Dark below light keeps the picture calm. An order set by hand is respected.
    const colors = [...palette];
    const counted = samples.map((frame) => {
      const row = colors.map(() => 0);
      for (const { rgb, share } of frame.palette) {
        const home = nearest(toLab(parse(studio.color(rgb))), colors, 2.5);
        row[home] = (row[home] as number) + share;
      }
      return row;
    });
    const shares = blur(counted, Math.max(0.5, samples.length * studio.num('smooth')));
    const [start, end] = [shares[0] as number[], shares.at(-1) as number[]];
    const step = area.w / samples.length;
    const xs = [area.x, ...samples.map((_, i) => area.x + step * (i + 0.5)), area.x + area.w];
    const rows = [extend(start, shares[1] ?? start), ...shares, extend(end, shares.at(-2) ?? end)];
    const lights = blur(
      samples.map(({ light }) => [light.mean]),
      Math.max(0.5, samples.length * studio.num('smooth')),
    ).map(([v]) => v as number);
    const isRiver = studio.str('shape') === 'river';
    const brightest = Math.max(...lights, 1e-6);
    const reach = [lights[0] as number, ...lights, lights.at(-1) as number].map((light) =>
      isRiver ? 0.12 + 0.88 * (light / brightest) : 1,
    );
    // Two edges closer than this would leave a hairline of the color between them.
    const fine = isRiver ? 0 : 4;
    const edges = rows.map((row, i) => {
      const high = area.h * (reach[i] as number);
      const top = area.y + (area.h - high) / 2;
      let sum = 0;
      return [...row, 0].map((share, k) => {
        const y = high * sum;
        sum += share;
        if (k === 0) return top;
        if (k === row.length) return top + high;
        // Near the top an edge slides out of the sheet. Elsewhere, where a layer thins out, its
        // edge ducks under the next one.
        const clear = y < fine ? Math.max(0, 2 * y - fine) : y;
        return top + Math.min(high + fine, clear + Math.max(0, fine - high * share));
      });
    });
    const line = (k: number) => xs.map((x, i): Point => [x, (edges[i] as number[])[k] as number]);
    const back = (k: number) => {
      const points = line(k);
      const [x, y] = points.at(-1) as Point;
      // The same smooth line, read from right to left.
      const mirrored = curve(points.map(([px, py]): Point => [-px, py]).toReversed());
      return `L${f(x)} ${f(y)}${mirrored.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, a, b) => `${f(-Number(a))} ${b}`)}Z`;
    };
    // Every layer runs down to the very last edge and the next one covers it, so no seam can show.
    const bottom = back(colors.length);
    const nodes = colors.map(({ hex }, k): Node => {
      const points = line(k);
      const [x, y] = points[0] as Point;
      return { kind: 'path', d: `M${f(x)} ${f(y)}${curve(points)}${bottom}`, fill: hex };
    });
    return {
      zones: boxZones(boxes, studio),
      nodes: [{ kind: 'clip', d: boxPath(area), nodes }],
    };
  },
};

const parse = (hex: string): Rgb => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];

const skyline: Composition = {
  id: 'skyline',
  label: 'Skyline',
  group: 'Color',
  note: 'A tower for every scene: as wide as it is long, as high as it is light',
  bleeds: true,
  usesMethod: true,
  controls: [
    range('scenes', 'Scenes', [3, 40, 1], 16),
    choice('stand', 'Towers', [
      ['ground', 'Stand on the ground'],
      ['hang', 'Hang from the top'],
      ['both', 'Alternate'],
    ]),
    range('contrast', 'Difference in height', [0.2, 1, 0.02], 0.8, { unit: '%' }),
    range('gap', 'Space between', [0, 0.04, 0.001], 0, { unit: '%' }),
  ],
  draw(studio) {
    const { area, samples, short } = studio;
    const scenes = studio.passages(studio.num('scenes'));
    const lights = scenes.map(({ from, to }) => {
      const frames = samples.slice(from, to);
      return frames.reduce((sum, { light }) => sum + light.mean, 0) / frames.length;
    });
    const [least, most] = [Math.min(...lights), Math.max(...lights)];
    const columns = bands(
      area,
      'x',
      scenes.map(({ part }) => part),
      studio.num('gap') * short,
    );
    const stand = studio.str('stand');
    const boxes = scenes.flatMap(({ from, to }, i) => {
      const column = columns[i] as (typeof columns)[number];
      const light = most > least ? ((lights[i] as number) - least) / (most - least) : 1;
      const h = area.h * 0.96 * (1 - studio.num('contrast') * (1 - light));
      const isHanging = stand === 'hang' || (stand === 'both' && i % 2 === 1);
      return bands(
        { ...column, y: isHanging ? area.y : area.y + area.h - h, h },
        'x',
        even(to - from),
      );
    });
    const nodes = boxes.map(
      (box, i): Node => ({ kind: 'rect', ...box, fill: studio.tone(samples[i] as Frame) }),
    );
    return { nodes, zones: boxZones(boxes, studio) };
  },
};

const weave: Composition = {
  id: 'weave',
  label: 'Weave',
  group: 'Color',
  note: 'The film as warp and weft, crossed with itself',
  bleeds: true,
  usesMethod: true,
  controls: [
    range('threads', 'Threads', [8, 60, 1], 32),
    choice('pattern', 'Weave', [
      ['plain', 'Plain'],
      ['twill', 'Twill'],
      ['satin', 'Satin'],
    ]),
    range('gap', 'Space between', [0, 0.5, 0.02], 0.12, { unit: '%' }),
  ],
  draw(studio) {
    const { area, samples } = studio;
    const count = Math.min(samples.length, studio.num('threads'));
    const cell = Math.max(area.w, area.h) / count;
    // Square cells: the shorter side shows fewer threads, spread over the whole film.
    const [nx, ny] = [area.w / cell, area.h / cell].map((v) => Math.max(1, Math.round(v))) as [
      number,
      number,
    ];
    const [warp, weft] = [thin(samples.length, nx), thin(samples.length, ny)];
    const gap = cell * studio.num('gap');
    const lap = gap === 0 ? 1 : 0;
    const columns = bands(area, 'x', even(warp.length), 0);
    const rows = bands(area, 'y', even(weft.length), 0);
    const isOver = {
      plain: (i: number, j: number) => (i + j) % 2 === 0,
      twill: (i: number, j: number) => (i + j) % 4 < 2,
      satin: (i: number, j: number) => (i * 2 + j) % 5 !== 0,
    }[studio.str('pattern') as 'plain'];
    const [w, h] = [area.w / warp.length, area.h / weft.length];
    const nodes: Node[] = rows.map((row, j) => ({
      ...{ kind: 'rect', x: area.x, w: area.w, y: row.y + gap / 2, h: h - gap + lap },
      fill: studio.tone(samples[weft[j] as number] as Frame),
    }));
    warp.forEach((sample, i) => {
      const fill = studio.tone(samples[sample] as Frame);
      const x = (columns[i] as { x: number }).x + gap / 2;
      // Stretches that lie on top are drawn in one piece, so nothing shows through between them.
      for (let j = 0; j < weft.length; ) {
        if (!isOver(i, j)) {
          j++;
          continue;
        }
        let end = j + 1;
        while (end < weft.length && isOver(i, end)) end++;
        const y = area.y + j * h;
        nodes.push({ kind: 'rect', x, y, w: w - gap + lap, h: (end - j) * h, fill });
        j = end;
      }
    });
    const zones = columns.map((box, i) => ({
      kind: 'box' as const,
      index: warp[i] as number,
      ...box,
    }));
    return { nodes, zones: zones.filter(({ index }) => studio.isRead(index)) };
  },
};

const grid: Composition = {
  id: 'grid',
  label: 'Color field',
  group: 'Color',
  note: 'One block of color for every moment, in reading order',
  bleeds: true,
  usesMethod: true,
  controls: [
    range('columns', 'Columns', [0, 24, 1], 0, { least: 'Auto' }),
    range('gap', 'Space between', [0, 0.4, 0.02], 0, { unit: '%' }),
    choice('shape', 'Shape', [
      ['block', 'Blocks'],
      ['disc', 'Discs'],
    ]),
  ],
  draw(studio) {
    const { area, samples } = studio;
    const isDisc = studio.str('shape') === 'disc';
    const aspect = isDisc ? 1 : 4 / 3;
    const columns = studio.num('columns') || gridColumnsOf(studio, aspect);
    const gap = (area.w / columns) * studio.num('gap');
    const boxes = cells(area, samples.length, gap, aspect, columns);
    const nodes = boxes.map((box, i): Node => {
      const fill = studio.tone(samples[i] as Frame);
      if (!isDisc) return { kind: 'rect', ...box, fill };
      const r = Math.min(area.w / columns, area.h / Math.ceil(samples.length / columns)) / 2;
      const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
      return { kind: 'path', d: circle(cx, cy, r * (1 - studio.num('gap'))), fill };
    });
    return { nodes, zones: boxZones(boxes, studio) };
  },
};
const gridColumnsOf = ({ area, samples }: Studio, aspect: number) => {
  const all = cells(area, samples.length, 0, aspect);
  return all.filter(({ y }) => y === all[0]?.y).length;
};

const tiles: Composition = {
  id: 'tiles',
  label: 'Tiles',
  group: 'Color',
  note: 'Two colors of each moment, the round one turned to where its light comes from',
  bleeds: true,
  usesMethod: false,
  controls: [
    range('tiles', 'Tiles', [6, 120, 1], 48),
    choice('shape', 'Shape', [
      ['quarter', 'Quarter circles'],
      ['half', 'Half circles'],
      ['corner', 'Triangles'],
    ]),
    choice(
      'turn',
      'Turned to the light',
      [
        ['film', 'Compared with the whole film'],
        ['frame', 'In the picture alone'],
      ],
      'film',
      { first: 'frame' },
    ),
  ],
  draw(studio) {
    const { area, samples } = studio;
    const wanted = Math.min(samples.length, studio.num('tiles'));
    const side = Math.sqrt((area.w * area.h) / wanted);
    const [columns, rows] = [area.w / side, area.h / side].map((v) =>
      Math.max(1, Math.round(v)),
    ) as [number, number];
    const chosen = thin(samples.length, columns * rows);
    const boxes = cells(area, chosen.length, 0, 1, columns);
    const shape = studio.str('shape');
    const [w, h] = [area.w / columns, area.h / rows];
    // Most pictures are lightest at the top. What is lighter than usual tells them apart.
    const all = chosen.map((index) => quarters(samples[index] as Frame));
    const isRelative = studio.str('turn') === 'film';
    const usual = [0, 1, 2, 3].map((k) =>
      isRelative ? all.reduce((sum, own) => sum + (own[k] as number), 0) / all.length : 0,
    );
    const nodes = boxes.flatMap((box, i): Node[] => {
      const frame = samples[chosen[i] as number] as Frame;
      const [ground, figure] = twoColors(frame, studio);
      const lights = (all[i] as number[]).map((light, k) => light - (usual[k] as number));
      const corner = lights.indexOf(Math.max(...lights));
      return [
        { kind: 'rect', ...box, fill: ground },
        { kind: 'path', d: tile({ x: box.x, y: box.y, w, h }, corner, shape), fill: figure },
      ];
    });
    const zones = boxes.map((box, i) => ({
      kind: 'box' as const,
      index: chosen[i] as number,
      ...box,
    }));
    return { nodes, zones: zones.filter(({ index }) => studio.isRead(index)) };
  },
};

/** The color that fills most of a frame, and whichever of the others stands out from it best. */
function twoColors(frame: Frame, studio: Studio): [string, string] {
  const [first, ...others] = frame.palette;
  if (!first) return [studio.color(frame.average), studio.color(frame.vivid)];
  const base = toLab(first.rgb);
  const apart = (rgb: Rgb) => {
    const lab = toLab(rgb);
    return Math.hypot(lab[0] - base[0], (lab[1] - base[1]) * 2, (lab[2] - base[2]) * 2);
  };
  const score = (c: { rgb: Rgb; share: number }) => apart(c.rgb) * Math.cbrt(c.share);
  const second = others.reduce(
    (best, c) => (!best || score(c) > score(best) ? c : best),
    undefined as { rgb: Rgb; share: number } | undefined,
  );
  return [studio.color(first.rgb), studio.color(second?.rgb ?? frame.highlight)];
}

/** The light at the top left, top right, bottom right and bottom left. */
function quarters({ grid: colors }: Frame): number[] {
  const sums = [0, 0, 0, 0];
  for (let row = 0; row < GRID_ROWS; row++) {
    for (let column = 0; column < GRID_COLUMNS; column++) {
      const i = (row * GRID_COLUMNS + column) * 3;
      const light =
        (colors[i] as number) + 2 * (colors[i + 1] as number) + (colors[i + 2] as number);
      const isRight = column >= GRID_COLUMNS / 2;
      const isLow = row > (GRID_ROWS - 1) / 2;
      const quarter = isLow ? (isRight ? 2 : 3) : isRight ? 1 : 0;
      sums[quarter] = (sums[quarter] as number) + light;
    }
  }
  return sums;
}

function tile(
  { x, y, w, h }: { x: number; y: number; w: number; h: number },
  corner: number,
  shape: string,
) {
  const r = Math.min(w, h);
  const corners: Point[] = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
  const [cx, cy] = corners[corner] as Point;
  if (shape === 'corner') {
    const [p, q] = [corners[(corner + 1) % 4] as Point, corners[(corner + 3) % 4] as Point];
    return `M${f(cx)} ${f(cy)}L${f(p[0])} ${f(p[1])}L${f(q[0])} ${f(q[1])}Z`;
  }
  // A quarter around each corner opens into the tile: from the right to the bottom for the first.
  const turn = [0.25, 0.5, 0.75, 0][corner] as number;
  if (shape === 'quarter') return sector(cx, cy, 0, r, turn, turn + 0.25);
  // Half circles sit on the side that lies clockwise before the lightest corner.
  const middle: Point[] = [
    [x + w / 2, y],
    [x + w, y + h / 2],
    [x + w / 2, y + h],
    [x, y + h / 2],
  ];
  const [mx, my] = middle[corner] as Point;
  return sector(mx, my, 0, r / 2, turn, turn + 0.5);
}

const scenes: Composition = {
  id: 'scenes',
  label: 'Scenes',
  group: 'Color',
  note: 'Passages that look alike, as wide as they are long, divided by their colors',
  bleeds: false,
  usesMethod: false,
  controls: [
    range('scenes', 'Scenes', [2, 24, 1], 9),
    range('colors', 'Colors in each', [1, 6, 1], 4),
    AXIS,
    range('gap', 'Space between', [0, 0.03, 0.001], 0, { unit: '%' }),
  ],
  draw(studio) {
    const { area, samples, short } = studio;
    const axis = studio.str('axis');
    const gap = studio.num('gap') * short;
    const parts = studio.passages(studio.num('scenes'));
    const boxes = bands(
      area,
      axis,
      parts.map(({ part }) => part),
      gap,
    );
    const nodes = parts.flatMap(({ from, to }, i): Node[] => {
      const colors = studio.colorsOf(samples.slice(from, to), studio.num('colors'));
      return bands(
        boxes[i] as (typeof boxes)[number],
        axis === 'x' ? 'y' : 'x',
        colors.map(({ share }) => share),
      ).map((box, k) => ({ kind: 'rect', ...box, fill: (colors[k] as { hex: string }).hex }));
    });
    const own = parts.flatMap(({ from, to }, i) =>
      bands(boxes[i] as (typeof boxes)[number], axis, even(to - from)),
    );
    return { nodes, zones: boxZones(own, studio) };
  },
};

const squares: Composition = {
  id: 'squares',
  label: 'Squares',
  group: 'Color',
  note: 'The main colors of each moment inside each other, by their area',
  bleeds: false,
  usesMethod: false,
  controls: [
    range('columns', 'Columns', [0, 20, 1], 0, { least: 'Auto' }),
    range('depth', 'Colors in each', [2, 5, 1], 4),
    range('hang', 'Height of the nest', [0, 1, 0.02], 0.72, { unit: '%' }),
    range('gap', 'Space between', [0, 0.04, 0.001], 0.006, { unit: '%' }),
  ],
  draw(studio) {
    const { area, samples, short } = studio;
    const columns = studio.num('columns') || gridColumnsOf(studio, 1);
    const boxes = cells(area, samples.length, studio.num('gap') * short, 1, columns);
    const nodes = boxes.flatMap((box, i): Node[] => {
      const all = (samples[i] as Frame).palette.slice(0, studio.num('depth'));
      // Colors that fill less than this would print as hairlines around the next one.
      const least = 0.02 * all.reduce((sum, { share }) => sum + share, 0);
      const colors = all.filter(({ share }) => share >= least);
      const whole = colors.reduce((sum, { share }) => sum + share, 0);
      let left = whole;
      return colors.map(({ rgb, share }): Node => {
        const scale = Math.sqrt(Math.max(0, left / whole));
        left -= share;
        const [w, h] = [box.w * scale, box.h * scale];
        return {
          ...{ kind: 'rect', w, h, fill: studio.color(rgb) },
          x: box.x + (box.w - w) / 2,
          y: box.y + (box.h - h) * studio.num('hang'),
        };
      });
    });
    return { nodes, zones: boxZones(boxes, studio) };
  },
};

export const COLOR = [barcode, strata, horizon, scenes, skyline, grid, squares, tiles, weave];
