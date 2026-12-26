import { chroma, contrast, parseHex, type Rgb, toLab } from '../../core/color.ts';
import type { Frame } from '../../core/film.ts';
import type { Box, Node, Point, Zone } from '../scene.ts';
import { boxPath, circle, even, f, onCircle, polygon, rounded } from '../shapes.ts';
import {
  bands,
  bestIn,
  boxZones,
  type Composition,
  choice,
  clock,
  MOMENT,
  PICK,
  paramOf,
  pickSample,
  range,
  setOff,
  show,
  toggle,
} from './kit.ts';

/** Colors that sink into the paper would take letters with them. */
const CLEAR = toggle('clear', 'Set colors off from the paper', true);

const lettering: Composition = {
  id: 'lettering',
  label: 'Lettering',
  group: 'Type',
  note: 'The title as a window onto the film',
  bleeds: false,
  usesMethod: true,
  drawsTitle: true,
  usesPictures: true,
  controls: [
    choice('fill', 'Letters show', [
      ['colors', 'The colors of the film'],
      ['picture', 'One picture'],
      ['pictures', 'A picture in each line'],
    ]),
    toggle('justify', 'Every line at full width', true),
    toggle('repeat', 'Repeat down the sheet', true),
    CLEAR,
    PICK,
    MOMENT,
  ],
  remark: (values) =>
    paramOf(CLEAR, values) && (values?.fill ?? 'colors') === 'colors'
      ? 'set off from the paper'
      : null,
  draw(studio) {
    const { area, samples } = studio;
    const lines = studio.lettering(area, studio.on('justify'), studio.on('repeat'));
    const fill = studio.str('fill');
    const isClear = studio.on('clear');
    const least = studio.edition === 1 ? 1.7 : 2.4;
    const stripes = (box: Box, from: number, to: number) => {
      const boxes = bands(box, 'x', even(to - from));
      return {
        nodes: boxes.map(
          (own, i): Node => ({
            ...{ kind: 'rect', ...own },
            fill: isClear
              ? setOff(studio.tone(samples[from + i] as Frame), studio.paper, least)
              : studio.tone(samples[from + i] as Frame),
          }),
        ),
        zones: boxes.map((own, i): Zone => ({ kind: 'box', index: from + i, ...own })),
      };
    };
    const seen = (zones: Zone[]) => zones.filter(({ index }) => studio.isRead(index));
    // Without a title there is no window, so the film shows as it is.
    if (lines.length === 0) {
      const { nodes, zones } = stripes(area, 0, samples.length);
      return { nodes, zones: seen(zones) };
    }
    if (fill === 'picture') {
      const aspect = area.w / area.h;
      const index = pickSample(studio, aspect);
      const picture = show(studio, samples[index] as Frame, area);
      const d = lines.map((line) => line.d).join('');
      return {
        chosen: { index, aspect },
        nodes: [{ kind: 'clip', d, nodes: [picture] }],
        zones: seen([{ kind: 'box', index, ...area }]),
      };
    }
    // The film runs through the lines like a text: each goes on where the last one ended.
    const cut = (i: number) => Math.floor((i * samples.length) / lines.length);
    const parts = lines.map(({ d, box }, i) => {
      const from = Math.min(samples.length - 1, cut(i));
      const to = Math.max(from + 1, cut(i + 1));
      if (fill === 'colors') {
        const { nodes, zones } = stripes(box, from, to);
        return { node: { kind: 'clip' as const, d, nodes }, zones };
      }
      const index = bestIn(studio, { from, to }, box.w / box.h);
      const picture = show(studio, samples[index] as Frame, box);
      const zones: Zone[] = [{ kind: 'box', index, ...box }];
      return { node: { kind: 'clip' as const, d, nodes: [picture] }, zones };
    });
    return {
      nodes: parts.map(({ node }) => node),
      zones: seen(parts.flatMap(({ zones }) => zones)),
    };
  },
};

const PLACES = choice(
  'place',
  'Place',
  [
    ['top', 'Above the middle'],
    ['middle', 'In the middle'],
    ['low', 'Below the middle'],
    ['corner', 'Upper right'],
  ],
  'top',
);

const field: Composition = {
  id: 'field',
  label: 'Festival',
  group: 'Type',
  note: 'One color of the film, and one small picture that carries it',
  bleeds: true,
  usesMethod: false,
  usesPictures: true,
  controls: [
    range('color', 'Color of the palette', [0, 16, 1], 0, { least: 'Strongest' }),
    choice('shape', 'Picture', [
      ['frame', 'As it was shot'],
      ['disc', 'Round'],
      ['tall', 'Upright'],
    ]),
    range('size', 'Size', [0.12, 0.9, 0.01], 0.42, { unit: '%' }),
    PLACES,
    PICK,
    MOMENT,
  ],
  ground({ palette, num }) {
    const strongest = palette.reduce((best, c) =>
      chroma(c.lab) * Math.cbrt(c.share + 0.02) > chroma(best.lab) * Math.cbrt(best.share + 0.02)
        ? c
        : best,
    );
    return (palette[Math.min(num('color'), palette.length) - 1] ?? strongest).hex;
  },
  draw(studio) {
    const { area, samples } = studio;
    const shape = studio.str('shape');
    const own = { frame: samples[0]?.aspect ?? 16 / 9, disc: 1, tall: 0.72 }[shape] as number;
    const index = pickSample(studio, own);
    const frame = samples[index] as Frame;
    const aspect = shape === 'frame' ? frame.aspect : own;
    const size = studio.num('size');
    const w = Math.min(area.w * size, area.h * size * aspect);
    const h = w / aspect;
    const place = studio.str('place');
    const down = { top: 0.36, middle: 0.5, low: 0.66, corner: 0 }[place] as number;
    const edge = Math.min(area.w, area.h) * 0.08;
    const box: Box =
      place === 'corner'
        ? { x: area.x + area.w - w - edge, y: area.y + edge, w, h }
        : {
            x: area.x + (area.w - w) / 2,
            y: Math.max(area.y, Math.min(area.y + area.h - h, area.y + area.h * down - h / 2)),
            ...{ w, h },
          };
    const picture = show(studio, frame, box);
    const isDisc = shape === 'disc';
    return {
      chosen: { index, aspect },
      nodes: [
        isDisc
          ? { kind: 'clip', d: circle(box.x + w / 2, box.y + h / 2, w / 2), nodes: [picture] }
          : picture,
      ],
      zones: studio.isRead(index) ? [{ kind: 'box', index, ...box }] : [],
    };
  },
};

const timecodes: Composition = {
  id: 'timecodes',
  label: 'Timecodes',
  group: 'Type',
  note: 'The time at which every scene starts, set in the colors of that scene',
  bleeds: true,
  usesMethod: false,
  controls: [
    range('scenes', 'Scenes', [3, 20, 1], 9),
    choice('height', 'Rows', [
      ['time', 'As high as the scene is long'],
      ['equal', 'Equal'],
    ]),
    choice('align', 'Alignment', [
      ['left', 'Left'],
      ['center', 'Middle'],
      ['right', 'Right'],
    ]),
  ],
  draw(studio) {
    const { area, samples, short, capital } = studio;
    const scenes = studio.passages(studio.num('scenes'));
    const least = studio.str('height') === 'time' ? 0.45 / scenes.length : 1;
    const parts = scenes.map(({ part }) => (least === 1 ? 1 : least + part));
    const rows = bands(area, 'y', parts);
    const align = studio.str('align') as 'left';
    const pad = short * 0.05;
    const nodes = scenes.flatMap(({ from, to }, i): Node[] => {
      const row = rows[i] as Box;
      const frames = samples.slice(from, to);
      const colors = studio.colorsOf(frames, 5);
      const ground = colors.reduce((best, c) => (c.share > best.share ? c : best));
      const under = parseHex(ground.hex) as Rgb;
      const apart = ({ hex }: { hex: string }) => contrast(parseHex(hex) as Rgb, under);
      const other = colors.reduce((best, c) => (apart(c) > apart(best) ? c : best));
      // A scene in one color has nothing to read its time in, so ink steps in.
      const isReadable = apart(other) >= 3;
      const isDark = toLab(under)[0] < 0.6;
      const color = isReadable ? other.hex : isDark ? '#f4f3ee' : '#1b1b1c';
      const high = area.h * ((parts[i] as number) / parts.reduce((sum, p) => sum + p, 0));
      const size = Math.min((high * 0.78) / capital, area.w * 0.36);
      const x = { left: area.x + pad, center: area.x + area.w / 2, right: area.x + area.w - pad };
      const text = clock((samples[from] as Frame).time);
      return [
        { kind: 'rect', ...row, fill: ground.hex },
        ...studio.write(text, x[align], row.y + high / 2 + (size * capital) / 2, size, {
          ...{ align, color, isDisplay: true },
        }),
      ];
    });
    const zones = scenes.flatMap(({ from }, i): Zone[] =>
      studio.isRead(from) ? [{ kind: 'box', index: from, ...(rows[i] as Box) }] : [],
    );
    return { nodes, zones };
  },
};

const palette: Composition = {
  id: 'palette',
  label: 'Palette',
  group: 'Analysis',
  note: 'The colors that make up the film as chips, over the film itself',
  bleeds: false,
  usesMethod: true,
  controls: [
    range('columns', 'Columns', [0, 8, 1], 0, { least: 'Auto' }),
    choice('size', 'Chips', [
      ['equal', 'Equal'],
      ['share', 'By share of the film'],
    ]),
    toggle('values', 'Color values', true),
    range('strip', 'Size of the film', [0, 0.4, 0.01], 0.11, { unit: '%' }),
  ],
  draw(studio) {
    const { area, samples, short, palette: colors } = studio;
    const size = short * 0.0195;
    const gap = short * 0.022;
    const label = studio.on('values') ? size * 3.3 : 0;
    const strip = area.h * studio.num('strip');
    const film = { ...area, y: area.y + area.h - strip, h: strip };
    const stripes = strip > 0 ? bands(film, 'x', even(samples.length)) : [];
    const chips = { ...area, h: area.h - strip - (strip > 0 ? gap * 0.6 : 0) + (label ? 0 : gap) };
    const columns =
      studio.num('columns') || (area.w > area.h * 0.9 ? Math.ceil(colors.length / 2) : 2);
    const rows = Math.ceil(colors.length / columns);
    const isShared = studio.str('size') === 'share';
    const boxes = isShared
      ? bands(
          chips,
          'y',
          colors.map(({ share }) => Math.max(share, 0.035)),
          label ? 0 : gap,
        )
      : colors.map((_, k): Box => {
          const [w, h] = [(chips.w + gap) / columns, chips.h / rows];
          return {
            x: chips.x + (k % columns) * w,
            y: chips.y + Math.floor(k / columns) * h,
            w: w - gap,
            h,
          };
        });
    const nodes = colors.flatMap(({ hex, share }, k): Node[] => {
      const box = boxes[k] as Box;
      const percent = `${(share * 100).toFixed(share < 0.095 ? 1 : 0)}%`;
      if (isShared) {
        const parts: Node[] = [{ kind: 'rect', ...box, fill: hex }];
        if (!label) return parts;
        const color = contrast(parseHex(hex) as Rgb, [27, 27, 28]) > 4.6 ? '#1b1b1c' : '#f4f3ee';
        const y = box.y + size * 1.25;
        return [
          ...parts,
          ...studio.write(hex, box.x + size * 0.7, y, size, { color }),
          ...studio.write(percent, box.x + box.w - size * 0.7, y, size, { color, align: 'right' }),
        ];
      }
      const chip = { ...box, h: box.h - (label || gap) };
      const baseline = chip.y + chip.h + size * 1.15;
      return [
        { kind: 'rect', ...chip, fill: hex },
        ...(label
          ? [
              ...studio.write(hex, box.x, baseline, size),
              ...studio.write(percent, box.x, baseline + size * 1.2, size, { color: studio.quiet }),
            ]
          : []),
      ];
    });
    const lines = stripes.map(
      (box, i): Node => ({ kind: 'rect', ...box, fill: studio.tone(samples[i] as Frame) }),
    );
    return { nodes: [...nodes, ...lines], zones: boxZones(stripes, studio) };
  },
};

const constellation: Composition = {
  id: 'constellation',
  label: 'Constellation',
  group: 'Analysis',
  note: 'The colors of every moment on the color wheel: further out is more colorful',
  bleeds: false,
  usesMethod: true,
  controls: [
    choice('show', 'Points', [
      ['all', 'All main colors'],
      ['one', 'One for each moment'],
    ]),
    range('size', 'Size of the points', [0.3, 5, 0.1], 3.2, { first: 1.6 }),
    range('spread', 'Spread', [0.4, 1, 0.05], 0.6, { unit: '%' }),
    toggle('path', 'Line through the film', true),
    toggle('wheel', 'Circles', false),
    toggle('stretch', 'Fill the sheet', true, { first: false }),
  ],
  draw(studio) {
    const { area, samples, short } = studio;
    const [cx, cy] = [area.x + area.w / 2, area.y + area.h / 2];
    const r = Math.min(area.w, area.h) / 2;
    const isAll = studio.str('show') === 'all';
    const points = samples.flatMap((frame, index) => {
      const single = parseHex(studio.tone(frame)) as Rgb;
      const colors = isAll ? frame.palette : [{ rgb: single, share: 1 }];
      return colors.map(({ rgb, share }) => {
        const hex = isAll ? studio.color(rgb) : studio.tone(frame);
        return { index, share, hex, lab: toLab(parseHex(hex) as Rgb) };
      });
    });
    const furthest = Math.max(...points.map(({ lab }) => chroma(lab)), 0.06);
    const spread = studio.num('spread');
    // Films keep close to gray. A root spreads the middle, where nearly everything happens.
    const onWheel = (lab: readonly [number, number, number]) => {
      const distance = r * 0.95 * (chroma(lab) / furthest) ** spread;
      return onCircle(cx, cy, distance, Math.atan2(lab[2], lab[1]) / (Math.PI * 2) + 0.25);
    };
    const spreadOut = studio.on('stretch')
      ? stretched(
          points.map(({ lab }) => onWheel(lab)),
          area,
        )
      : (point: Point) => point;
    const place = (lab: readonly [number, number, number]) => spreadOut(onWheel(lab));
    const nodes: Node[] = [];
    const thin = short * (studio.edition === 1 ? 0.0009 : 0.0014);
    if (studio.on('wheel')) {
      for (const part of [0.25, 0.5, 0.75, 1]) {
        const own = r * 0.95 * part ** spread;
        const line = { kind: 'line', color: studio.quiet, width: thin, opacity: 0.4 } as const;
        if (!studio.on('stretch')) {
          nodes.push({ ...line, d: circle(cx, cy, own) });
          continue;
        }
        const around = Array.from({ length: 180 }, (_, i) =>
          spreadOut(onCircle(cx, cy, own, i / 180)),
        );
        nodes.push({ kind: 'clip', d: boxPath(area), nodes: [{ ...line, d: polygon(around) }] });
      }
    }
    if (studio.on('path')) {
      const way = samples.map((frame) => place(toLab(parseHex(studio.tone(frame)) as Rgb)));
      const d = way.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)} ${f(y)}`).join('');
      nodes.push({
        ...{ kind: 'line', d, color: studio.ink, width: thin * 1.2, round: true, opacity: 0.45 },
      });
    }
    const zones: Zone[] = [];
    const most = r * 0.05 * studio.num('size') * (isAll ? 1 : 0.7);
    // Large points first, so that small ones are not hidden behind them.
    for (const { index, share, hex, lab } of points.toSorted((p, q) => q.share - p.share)) {
      const [x, y] = place(lab);
      const size = Math.max(short * 0.002, most * Math.sqrt(share));
      const fill = studio.edition === 1 ? hex : setOff(hex, studio.paper, 1.3);
      nodes.push({ kind: 'path', d: circle(x, y, size), fill });
      if (studio.isRead(index)) {
        zones.push({ kind: 'ring', index, cx: x, cy: y, inner: 0, outer: Math.max(size, 12) });
      }
    }
    return { nodes, zones };
  },
};

/** Moves what lies on the wheel so far apart that it reaches over most of the artwork. */
function stretched(points: readonly Point[], area: Box): (point: Point) => Point {
  const along = (axis: 0 | 1, from: number, size: number) => {
    const all = points.map((point) => point[axis]);
    const [low, high] = [Math.min(...all), Math.max(...all)];
    const by = high - low > size * 0.001 ? (size * 0.88) / (high - low) : 0;
    return (v: number) => from + size / 2 + (v - (low + high) / 2) * by;
  };
  const [x, y] = [along(0, area.x, area.w), along(1, area.y, area.h)];
  return ([px, py]) => [x(px), y(py)];
}

const exposure: Composition = {
  id: 'exposure',
  label: 'Exposure',
  group: 'Analysis',
  note: 'From the darkest to the lightest tone of each moment',
  bleeds: false,
  usesMethod: false,
  controls: [
    range('gap', 'Space between', [0, 0.8, 0.05], 0.3, { unit: '%' }),
    toggle('round', 'Round ends', true),
    choice('order', 'Order', [
      ['film', 'Of the film'],
      ['light', 'From dark to light'],
    ]),
    toggle('mean', 'Mark the average', false),
  ],
  draw(studio) {
    const { area, samples, short } = studio;
    const isKept = studio.edition === 1;
    const all = samples.map((_, i) => i);
    // Plain pictures have no range to show and would leave stray dots.
    const ranged = all.filter((i) => {
      const { low, high } = (samples[i] as Frame).light;
      return high - low >= 0.04;
    });
    const order = isKept || ranged.length === 0 ? all : ranged;
    const fillOf = (rgb: Rgb) =>
      isKept ? studio.color(rgb) : setOff(studio.color(rgb), studio.paper, 1.35);
    if (studio.str('order') === 'light') {
      order.sort((a, b) => (samples[a] as Frame).light.mean - (samples[b] as Frame).light.mean);
    }
    const lows = samples.map(({ light }) => light.low);
    const highs = samples.map(({ light }) => light.high);
    const [least, most] = [Math.min(...lows), Math.max(...highs)];
    const span = Math.max(0.05, most - least);
    const boxes = bands(area, 'x', even(order.length), 0);
    const pitch = area.w / order.length;
    const w = pitch * (1 - studio.num('gap'));
    const y = (light: number) => area.y + area.h * (1 - (light - least) / span);
    const nodes = order.flatMap((index, i): Node[] => {
      const { light, highlight, shadow, average } = samples[index] as Frame;
      const x = area.x + pitch * i + (pitch - w) / 2;
      const [top, bottom] = [y(light.high), y(light.low)];
      const h = Math.max(bottom - top, w);
      const box = { x, y: Math.min(top, area.y + area.h - h), w, h };
      const fill = {
        ...{ from: [0, box.y] as const, to: [0, box.y + h] as const },
        stops: [
          { at: 0, color: fillOf(highlight) },
          { at: 0.5, color: fillOf(average) },
          { at: 1, color: fillOf(shadow) },
        ],
      };
      const mark: Node = {
        ...{ kind: 'rect', x, w, h: short * 0.003, fill: studio.paper },
        y: y(light.mean),
      };
      return [
        studio.on('round')
          ? { kind: 'path', d: rounded(box, w / 2), fill }
          : { kind: 'rect', ...box, fill },
        ...(studio.on('mean') ? [mark] : []),
      ];
    });
    const zones = boxes.map((box, i): Zone => ({ kind: 'box', index: order[i] as number, ...box }));
    return { nodes, zones: zones.filter(({ index }) => studio.isRead(index)) };
  },
};

export const TYPE = [lettering, field, timecodes];
export const ANALYSIS = [palette, constellation, exposure];
