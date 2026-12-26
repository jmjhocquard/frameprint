import { type Rgb, toLab } from '../../core/color.ts';
import type { Frame } from '../../core/film.ts';
import { bestCut, worth } from '../eye.ts';
import { type Box, inset, type Node, type Zone } from '../scene.ts';
import { boxPath, circle, even, rounded } from '../shapes.ts';
import {
  AXIS,
  acts,
  bands,
  bestIn,
  bestOfEach,
  boxZones,
  type Composition,
  cells,
  chance,
  choice,
  clock,
  FOCUS,
  focusOn,
  keptIn,
  MOMENT,
  PICK,
  packDiscs,
  pickSample,
  range,
  type Studio,
  show,
  showPart,
  thin,
  thinned,
  toggle,
} from './kit.ts';

const aspectOf = ({ samples }: Studio) => samples[0]?.aspect ?? 16 / 9;
const GAP = range('gap', 'Space between', [0, 0.05, 0.001], 0.006, { unit: '%' });

/** How each picture is cut and edged, for compositions that show pictures side by side. */
const MOUNT = [
  range('corners', 'Round corners', [0, 1, 0.02], 0, { unit: '%' }),
  range('border', 'Border', [0, 0.12, 0.004], 0, { unit: '%' }),
];

/** Something that fills a box, with the corners and the border that `MOUNT` asks for. */
function mounted(studio: Studio, box: Box, draw: (box: Box) => Node): Node[] {
  const short = Math.min(box.w, box.h);
  const [radius, border] = [(studio.num('corners') * short) / 2, studio.num('border') * short];
  if (radius === 0 && border === 0) return [draw(box)];
  const inner = inset(box, border);
  const picture = draw(inner);
  const inside = Math.max(0, radius - border);
  const nodes: Node[] = [];
  if (border > 0) nodes.push({ kind: 'path', d: rounded(box, radius), fill: studio.ink });
  nodes.push(inside > 0 ? { kind: 'clip', d: rounded(inner, inside), nodes: [picture] } : picture);
  return nodes;
}

const zonesFor = (boxes: readonly Box[], chosen: readonly number[], studio: Studio) =>
  boxes.flatMap((box, i) => {
    const index = chosen[i];
    return index !== undefined && studio.isRead(index)
      ? [{ kind: 'box' as const, index, ...box }]
      : [];
  });

/** Pictures may lose this much of one side to fill the sheet, or the second if they must. */
const CROPS = [1.15, 1.35] as const;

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
function pictureBoxes(area: Box, count: number, gap: number, aspect: number): Box[] {
  const [first, second] = [
    sheetOf(area, count, gap, aspect, CROPS[0]),
    sheetOf(area, count, gap, aspect, CROPS[1]),
  ];
  // Gaps over half a picture high would no longer read as one sheet.
  const isLoose = first.spare / Math.max(1, count / first.columns - 1) > first.h / 2;
  const { columns, h } = isLoose ? second : first;
  if (columns === 0) return cells(area, count, gap, aspect);
  const rows = count / columns;
  const w = (area.w + gap) / columns;
  return Array.from({ length: count }, (_, index) => ({
    x: area.x + (index % columns) * w,
    y: area.y + (rows > 1 ? ((area.h - h) * Math.floor(index / columns)) / (rows - 1) : 0),
    w: w - gap,
    h,
  }));
}

const contact: Composition = {
  id: 'contact',
  label: 'Contact sheet',
  group: 'Photograph',
  note: 'Every picture in order, left to right',
  bleeds: false,
  usesMethod: false,
  usesPictures: true,
  controls: [
    range('columns', 'Columns', [0, 16, 1], 0, { least: 'Auto' }),
    GAP,
    ...MOUNT,
    toggle('times', 'Times', false),
  ],
  draw(studio) {
    const { area, samples, short } = studio;
    const gap = studio.num('gap') * short;
    const label = studio.on('times') ? short * 0.0125 : 0;
    const columns = studio.num('columns');
    const isAuto = columns === 0 && !label;
    const boxes = isAuto
      ? pictureBoxes(area, samples.length, gap, aspectOf(studio))
      : cells(
          label ? { ...area, h: area.h + gap } : area,
          samples.length,
          label ? Math.max(gap, short * 0.012) : gap,
          aspectOf(studio) * (label ? 0.86 : 1),
          ...(columns ? [columns] : []),
        );
    const nodes = boxes.flatMap((box, i): Node[] => {
      const frame = samples[i] as Frame;
      const put = (place: Box) => mounted(studio, place, (inner) => show(studio, frame, inner));
      if (!label) return put(box);
      const picture = { ...box, h: box.h - label * 1.5 };
      const y = box.y + box.h - label * 0.3;
      return [
        ...put(picture),
        ...studio.write(clock(frame.time), box.x, y, label, { color: studio.quiet }),
      ];
    });
    return { nodes, zones: boxZones(boxes, studio) };
  },
};

const slit: Composition = {
  id: 'slit',
  label: 'Slit scan',
  group: 'Photograph',
  note: 'One slice out of every picture: together they form a single one, spread over the film',
  bleeds: true,
  usesMethod: false,
  usesPictures: true,
  controls: [
    AXIS,
    choice('follow', 'Slices', [
      ['move', 'Move through the picture'],
      ['stay', 'Stay in one place'],
    ]),
    range('slices', 'Number of slices', [0, 96, 1], 40, { least: 'Every moment', first: 0 }),
    range('focus', 'Part in view', [0, 1, 0.01], 0.5, { unit: '%' }),
  ],
  draw(studio) {
    const { area, samples } = studio;
    const axis = studio.str('axis');
    const chosen = thinned(studio, studio.num('slices') || samples.length);
    const boxes = bands(area, axis, even(chosen.length));
    const moves = studio.str('follow') === 'move';
    const nodes = boxes.map((box, i): Node => {
      const frame = samples[chosen[i] as number] as Frame;
      const place = chosen.length > 1 ? i / (chosen.length - 1) : 0.5;
      const along = moves ? place : studio.num('focus');
      const isAcross = axis === 'x';
      // Shown at the scale at which the whole picture would cover the artwork.
      const scale = Math.max(area.w / frame.aspect, area.h);
      const zoom = isAcross
        ? scale / Math.max(box.w / frame.aspect, box.h)
        : scale / Math.max(box.w / frame.aspect, box.h);
      const focus = isAcross ? ([along, 0.5] as const) : ([0.5, along] as const);
      return studio.picture(frame, box, focus, Math.max(1, zoom));
    });
    const zones = boxes.map(
      (box, i): Zone => ({ kind: 'box', index: chosen[i] as number, ...box }),
    );
    return { nodes, zones: zones.filter(({ index }) => studio.isRead(index)) };
  },
};

const hero: Composition = {
  id: 'hero',
  label: 'Single frame',
  group: 'Photograph',
  note: 'One picture, with the colors of the whole film beside it',
  bleeds: true,
  usesMethod: true,
  usesPictures: true,
  controls: [
    PICK,
    MOMENT,
    FOCUS,
    choice('side', 'Colors', [
      ['bottom', 'Below'],
      ['top', 'Above'],
      ['left', 'At the left'],
      ['right', 'At the right'],
    ]),
    range('strip', 'Size of the colors', [0, 0.5, 0.01], 0.12, { unit: '%' }),
    range('zoom', 'Zoom', [1, 4, 0.05], 1),
  ],
  draw(studio) {
    const { area, samples } = studio;
    const side = studio.str('side');
    const part = studio.num('strip');
    const isLevel = side === 'bottom' || side === 'top';
    const [w, h] = [area.w * part, area.h * part];
    const picture: Box = {
      x: side === 'left' ? area.x + w : area.x,
      y: side === 'top' ? area.y + h : area.y,
      w: isLevel ? area.w : area.w - w,
      h: isLevel ? area.h - h : area.h,
    };
    const strip: Box = {
      x: side === 'right' ? area.x + area.w - w : area.x,
      y: side === 'bottom' ? area.y + area.h - h : area.y,
      w: isLevel ? area.w : w,
      h: isLevel ? h : area.h,
    };
    const aspect = picture.w / picture.h;
    const chosen = pickSample(studio, aspect);
    const frame = samples[chosen] as Frame;
    const boxes = part > 0 ? bands(strip, isLevel ? 'x' : 'y', even(samples.length)) : [];
    return {
      chosen: { index: chosen, aspect },
      zones: [...zonesFor([picture], [chosen], studio), ...boxZones(boxes, studio)],
      nodes: [
        showPart(studio, frame, picture, studio.num('zoom')),
        ...boxes.map(
          (box, i): Node => ({ kind: 'rect', ...box, fill: studio.tone(samples[i] as Frame) }),
        ),
      ],
    };
  },
};

const triptych: Composition = {
  id: 'triptych',
  label: 'Triptych',
  group: 'Photograph',
  note: 'The strongest picture of each part of the film',
  bleeds: false,
  usesMethod: false,
  usesPictures: true,
  controls: [
    range('count', 'Pictures', [2, 7, 1], 3),
    choice('axis', 'Arrangement', [
      ['auto', 'By the format'],
      ['y', 'Stacked'],
      ['x', 'Side by side'],
    ]),
    choice('size', 'Size', [
      ['equal', 'Equal'],
      ['time', 'By length of the part'],
    ]),
    range('gap', 'Space between', [0, 0.08, 0.002], 0.016, { unit: '%' }),
    ...MOUNT,
    FOCUS,
  ],
  draw(studio) {
    const { area, samples, short } = studio;
    const isTimed = studio.str('size') === 'time';
    // Scenes would often give a whole part to a title or a logo, so equal parts are cut by time.
    const parts =
      studio.edition === 1 || isTimed
        ? studio.passages(studio.num('count'))
        : acts(samples.length, studio.num('count'));
    const count = parts.length;
    // Whichever way leaves the pictures closest to their own shape.
    const off = (w: number, h: number) => Math.abs(Math.log(w / h / aspectOf(studio)));
    const best = off(area.w, area.h / count) <= off(area.w / count, area.h) ? 'y' : 'x';
    const axis = studio.str('axis') === 'auto' ? best : studio.str('axis');
    const sizes = parts.map(({ part }) => (isTimed ? 0.12 + part : 1));
    const boxes = bands(area, axis, sizes, studio.num('gap') * short);
    const chosen = bestOfEach(studio, parts, (i) => {
      const { w, h } = boxes[i] as Box;
      return w / h;
    });
    return {
      nodes: boxes.flatMap((box, i) => {
        const frame = samples[chosen[i] as number] as Frame;
        return mounted(studio, box, (inner) => showPart(studio, frame, inner));
      }),
      zones: zonesFor(boxes, chosen, studio),
    };
  },
};

const slivers: Composition = {
  id: 'slivers',
  label: 'Slivers',
  group: 'Photograph',
  note: 'Wide slivers of pictures, stacked from the beginning to the end',
  bleeds: true,
  usesMethod: false,
  usesPictures: true,
  controls: [range('rows', 'Slivers', [4, 40, 1], 14), focusOn('Height in the picture', 0.45), GAP],
  draw(studio) {
    const { area, samples, short } = studio;
    const parts = studio.passages(studio.num('rows'));
    const isEnough = parts.length >= studio.num('rows');
    const count = isEnough ? parts.length : Math.min(samples.length, studio.num('rows'));
    const boxes = bands(area, 'y', even(count), studio.num('gap') * short);
    const aspect = area.w / (area.h / count);
    const chosen = isEnough
      ? bestOfEach(studio, parts, () => aspect, { recent: 2 })
      : thinned(studio, count);
    return {
      nodes: boxes.map((box, i) => {
        const frame = samples[chosen[i] as number] as Frame;
        const by = studio.num('focus');
        return by < 0 ? showPart(studio, frame, box) : studio.picture(frame, box, [0.5, by]);
      }),
      zones: zonesFor(boxes, chosen, studio),
    };
  },
};

const modules: Composition = {
  id: 'modules',
  label: 'Modules',
  group: 'Photograph',
  note: 'A layout grid of pictures and colors, read in the order of the film',
  bleeds: false,
  usesMethod: true,
  usesPictures: true,
  controls: [
    range('columns', 'Columns', [3, 9, 1], 4),
    range('photos', 'Pictures and colors', [0, 1, 0.05], 0.6, { unit: '%' }),
    range('empty', 'Empty fields', [0, 0.5, 0.05], 0.1, { unit: '%' }),
    range('layout', 'Arrangement', [1, 24, 1], 3),
    range('gap', 'Space between', [0, 0.04, 0.001], 0.012, { unit: '%' }),
    ...MOUNT,
  ],
  draw(studio) {
    const { area, samples, short } = studio;
    const columns = studio.num('columns');
    const gap = studio.num('gap') * short;
    const cell = (area.w + gap) / columns;
    const rows = Math.max(2, Math.round((area.h + gap) / (cell / 1.25)));
    const high = (area.h + gap) / rows;
    const seed = studio.num('layout');
    const taken = new Set<string>();
    const isFree = (x: number, y: number, w: number, h: number) => {
      for (let j = y; j < y + h; j++) {
        for (let i = x; i < x + w; i++) {
          if (i >= columns || j >= rows || taken.has(`${i} ${j}`)) return false;
        }
      }
      return true;
    };
    const fields: { x: number; y: number; w: number; h: number }[] = [];
    const take = (x: number, y: number, w: number, h: number) => {
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) taken.add(`${i} ${j}`);
      fields.push({ x, y, w, h });
    };
    // One large field first, which everything else is arranged around.
    const big = [Math.max(2, Math.round(columns * 0.62)), Math.max(2, Math.round(rows * 0.4))];
    const [bw, bh] = big as [number, number];
    take(
      Math.round(chance(seed, 1) * (columns - bw)),
      Math.round(chance(seed, 2) * (rows - bh)),
      bw,
      bh,
    );
    const sizes = [
      [2, 2],
      [2, 1],
      [1, 2],
      [1, 1],
      [1, 1],
    ] as const;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        if (taken.has(`${x} ${y}`)) continue;
        const n = y * columns + x;
        const [w, h] = sizes[Math.floor(chance(seed, n + 11) * sizes.length)] as [number, number];
        if (isFree(x, y, w, h)) take(x, y, w, h);
        else take(x, y, 1, 1);
      }
    }
    const hero = fields[0];
    fields.sort((p, q) => p.y - q.y || p.x - q.x);
    const chosen = thin(samples.length, fields.length);
    const boxes: Box[] = [];
    const shown: number[] = [];
    /** What the fields would show if nothing had been chosen by hand, which changes no others. */
    const before: number[] = [];
    const free: Studio = { ...studio, isKept: () => false };
    const nodes: Node[] = [];
    fields.forEach((field, i) => {
      const isBig = field === hero;
      const box = {
        x: area.x + field.x * cell,
        y: area.y + field.y * high,
        w: field.w * cell - gap,
        h: field.h * high - gap,
      };
      const luck = chance(seed, i + 400);
      const cut = (k: number) => Math.floor((k * samples.length) / fields.length);
      const kept = keptIn(studio, { from: cut(i), to: cut(i + 1) });
      const isSmall = !isBig && field.w * field.h === 1;
      if (isSmall && kept === null && luck < studio.num('empty')) return;
      // There can be more fields than samples, and then some moments are seen twice.
      const at = chosen[Math.floor((i * chosen.length) / fields.length)] as number;
      const span = Math.max(1, Math.floor(samples.length / fields.length));
      const near = {
        from: Math.max(0, at - (span >> 1)),
        to: Math.min(samples.length, at + (span >> 1) + 1),
      };
      const usual = bestIn(free, near, box.w / box.h, before.slice(-3));
      before.push(usual);
      const index = kept ?? usual;
      const frame = samples[index] as Frame;
      const isPhoto = isBig || kept !== null || chance(seed, i + 900) < studio.num('photos');
      boxes.push(box);
      shown.push(index);
      nodes.push(
        ...mounted(studio, box, (inner) =>
          isPhoto
            ? show(studio, frame, inner)
            : { kind: 'rect', ...inner, fill: studio.tone(frame) },
        ),
      );
    });
    return { nodes, zones: zonesFor(boxes, shown, studio) };
  },
};

const interleave: Composition = {
  id: 'interleave',
  label: 'Interleave',
  group: 'Photograph',
  note: 'Every picture beside its own color',
  bleeds: true,
  usesMethod: true,
  usesPictures: true,
  controls: [
    range('columns', 'Columns', [1, 8, 1], 2),
    range('rows', 'Rows', [2, 24, 1], 7),
    choice('pattern', 'Pattern', [
      ['checker', 'Checkerboard'],
      ['columns', 'Columns'],
      ['rows', 'Rows'],
    ]),
    range('gap', 'Space between', [0, 0.04, 0.001], 0, { unit: '%' }),
    ...MOUNT,
  ],
  draw(studio) {
    const { area, samples, short } = studio;
    const [pairs, rows] = [studio.num('columns'), studio.num('rows')];
    const pattern = studio.str('pattern');
    const isRows = pattern === 'rows';
    const [columns, lines] = isRows ? [pairs, rows * 2] : [pairs * 2, rows];
    const boxes = cells(area, columns * lines, studio.num('gap') * short, 1, columns);
    const chosen = thinned(studio, pairs * rows);
    const shown: number[] = [];
    const nodes = boxes.flatMap((box, i): Node[] => {
      const [column, row] = [i % columns, Math.floor(i / columns)];
      const pair = isRows
        ? Math.floor(row / 2) * columns + column
        : row * pairs + Math.floor(column / 2);
      const index = chosen[Math.floor((pair * chosen.length) / (pairs * rows))] as number;
      const frame = samples[index] as Frame;
      shown.push(index);
      const isPhoto = {
        checker: (column + row) % 2 === 0,
        columns: column % 2 === 0,
        rows: row % 2 === 0,
      }[pattern as 'checker'];
      return mounted(studio, box, (inner) =>
        isPhoto ? show(studio, frame, inner) : { kind: 'rect', ...inner, fill: studio.tone(frame) },
      );
    });
    return { nodes, zones: zonesFor(boxes, shown, studio) };
  },
};

const mosaic: Composition = {
  id: 'mosaic',
  label: 'Mosaic',
  group: 'Photograph',
  note: 'All pictures of the film, arranged so that they form one of them',
  bleeds: true,
  usesMethod: false,
  usesPictures: true,
  controls: [
    PICK,
    MOMENT,
    range('across', 'Pictures across', [10, 44, 1], 24),
    range('tint', 'Tint', [0, 0.9, 0.05], 0.6, { unit: '%' }),
  ],
  draw(studio) {
    const { area, samples } = studio;
    const shape = area.w / area.h;
    const index = pickSample(studio, shape);
    const hero = samples[index] as Frame;
    const [fx, fy] = studio.edition === 1 ? [0.5, 0.5] : bestCut(hero, shape).focus;
    const columns = studio.num('across');
    const aspect = aspectOf(studio);
    const rows = Math.max(1, Math.round(area.h / (area.w / columns / aspect)));
    const boxes = cells(area, columns * rows, 0, aspect, columns);
    // The big picture fills the artwork like any other: what does not fit is cut off.
    const scale = Math.max(area.w / hero.aspect, area.h);
    const [w, h] = [(scale * hero.aspect) / area.w, scale / area.h];
    const labs = samples.map(({ average }) => toLab(average));
    const used = samples.map(() => 0);
    const shown: number[] = [];
    const nodes = boxes.flatMap((box, i): Node[] => {
      const u = (((i % columns) + 0.5) / columns - fx) / w + fx;
      const v = ((Math.floor(i / columns) + 0.5) / rows - fy) / h + fy;
      const target = colorAt(hero, u, v);
      const lab = toLab(target);
      let best = 0;
      let least = Number.POSITIVE_INFINITY;
      labs.forEach((own, k) => {
        // The same picture again and again would read as wallpaper.
        const again = (used[k] as number) * 0.012 + (shown.at(-1) === k ? 0.04 : 0);
        const cost =
          Math.hypot(own[0] - lab[0], (own[1] - lab[1]) * 1.5, (own[2] - lab[2]) * 1.5) + again;
        if (cost < least) [best, least] = [k, cost];
      });
      used[best] = (used[best] as number) + 1;
      shown.push(best);
      const tint = studio.num('tint');
      return [
        show(studio, samples[best] as Frame, box),
        ...(tint > 0
          ? [{ kind: 'rect' as const, ...box, fill: studio.color(target), opacity: tint }]
          : []),
      ];
    });
    const chosen = { index, aspect: shape };
    return { nodes, zones: zonesFor(boxes, shown, studio), chosen };
  },
};

/** The color of a picture at a point, mixed from the four cells of its grid around it. */
function colorAt({ grid }: Frame, u: number, v: number): Rgb {
  const [columns, rows] = [16, 9];
  const [x, y] = [
    Math.min(columns - 1, Math.max(0, u * columns - 0.5)),
    Math.min(rows - 1, Math.max(0, v * rows - 0.5)),
  ];
  const [x0, y0] = [Math.floor(x), Math.floor(y)];
  const [x1, y1] = [Math.min(columns - 1, x0 + 1), Math.min(rows - 1, y0 + 1)];
  const at = (cx: number, cy: number, k: number) => grid[(cy * columns + cx) * 3 + k] as number;
  return [0, 1, 2].map((k) => {
    const top = at(x0, y0, k) * (1 - x + x0) + at(x1, y0, k) * (x - x0);
    const low = at(x0, y1, k) * (1 - x + x0) + at(x1, y1, k) * (x - x0);
    return Math.round(top * (1 - y + y0) + low * (y - y0));
  }) as unknown as Rgb;
}

const portholes: Composition = {
  id: 'portholes',
  label: 'Portholes',
  group: 'Photograph',
  note: 'A round piece of each part of the film, as large as the part is long',
  bleeds: false,
  bleedsWith: ['arrange', 'large'],
  usesMethod: true,
  usesPictures: true,
  controls: [
    choice(
      'arrange',
      'Arrangement',
      [
        ['large', 'A few large ones, cut by the edges'],
        ['packed', 'Close together'],
      ],
      'large',
      { first: 'packed' },
    ),
    range('count', 'Pictures', [3, 24, 1], 4, { first: 14 }),
    range('rim', 'Rim of color', [0, 0.4, 0.01], 0, { unit: '%', first: 0.08 }),
    choice(
      'size',
      'Size',
      [
        ['best', 'The best picture largest'],
        ['time', 'By length of the part'],
        ['equal', 'Equal'],
      ],
      'best',
      { first: 'time' },
    ),
  ],
  draw(studio) {
    const { area, samples } = studio;
    const parts = studio.passages(studio.num('count'));
    const taken = bestOfEach(studio, parts, () => 1);
    const by = studio.str('size');
    const values = taken.map((index) => worth(samples[index] as Frame, 1, studio.reel));
    const ranks = values.map((own) => values.filter((other) => other > own).length);
    const sizes = parts.map(({ part }, i) => {
      if (by === 'best') return Math.max(0.3, 0.72 ** (ranks[i] as number));
      return by === 'equal' ? 1 : Math.sqrt(part + 0.02);
    });
    const isLarge = studio.str('arrange') === 'large';
    const discs = isLarge ? scattered(sizes, area) : packDiscs(sizes, area, 0.012);
    const nodes: Node[] = [];
    const zones = taken.flatMap((index, i) => {
      const frame = samples[index] as Frame;
      const { cx, cy, r } = discs[i] as (typeof discs)[number];
      const inner = r * (1 - studio.num('rim'));
      const box = { x: cx - inner, y: cy - inner, w: inner * 2, h: inner * 2 };
      if (inner < r || !isLarge) {
        nodes.push({ kind: 'path', d: circle(cx, cy, r), fill: studio.tone(frame) });
      }
      nodes.push({ kind: 'clip', d: circle(cx, cy, inner), nodes: [show(studio, frame, box)] });
      return studio.isRead(index)
        ? [{ kind: 'ring' as const, index, cx, cy, inner: 0, outer: r }]
        : [];
    });
    if (!isLarge) return { nodes, zones };
    return { nodes: [{ kind: 'clip', d: boxPath(area), nodes }], zones };
  },
};

/**
 * Discs of clearly different sizes, the longest part first. The first one is off the middle, and
 * each of the others goes where there is most room, partly beyond the edge.
 */
function scattered(sizes: readonly number[], area: Box) {
  const order = sizes.map((_, i) => i).sort((p, q) => (sizes[q] as number) - (sizes[p] as number));
  const most = Math.min(Math.min(area.w, area.h) * 0.5, Math.max(area.w, area.h) * 0.36);
  const isEqual = Math.max(...sizes) === Math.min(...sizes);
  const placed: { cx: number; cy: number; r: number }[] = [];
  const gap = most * 0.05;
  const discs = sizes.map(() => ({ cx: 0, cy: 0, r: 0 }));
  order.forEach((i, rank) => {
    const wanted = isEqual ? most * 0.62 : most * ([1, 0.62, 0.48, 0.38, 0.3][rank] ?? 0.22);
    // The edge clearly cuts the first one, not only touches it.
    const first = { cx: area.x + area.w - most * 0.84, cy: area.y + most * 0.98 };
    let best = { ...first, r: rank ? 0 : wanted, free: 0 };
    for (let k = 0; rank > 0 && k < 41 * 41; k++) {
      const cx = area.x + (area.w * (k % 41)) / 40;
      const cy = area.y + (area.h * Math.floor(k / 41)) / 40;
      const free = Math.min(...placed.map((p) => Math.hypot(p.cx - cx, p.cy - cy) - p.r)) - gap;
      // At least two thirds of its radius stay on the sheet on every side.
      const [across, down] = [cx - area.x, cy - area.y];
      const edge = Math.min(across, area.w - across, down, area.h - down) / 0.66;
      const r = Math.min(wanted, free, edge);
      // Of the places with enough room, the one furthest from the others.
      const isEven = Math.abs(r - best.r) <= 1e-6;
      if (isEven ? free > best.free : r > best.r) best = { cx, cy, r, free };
    }
    placed.push(best);
    discs[i] = best;
  });
  return discs;
}

export const PHOTO = [
  ...[contact, hero, triptych, slivers, slit, modules, interleave, portholes, mosaic],
];
