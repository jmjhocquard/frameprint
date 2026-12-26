import { findScenes } from '../core/acts.ts';
import { fromLab, type Rgb, SAME_COLOR, toHex, toLab } from '../core/color.ts';
import type { Frame } from '../core/film.ts';
import type {
  Edition,
  Element,
  PosterDoc,
  TextElement,
  TextStyle,
  Voice,
} from '../doc/document.ts';
import { isBuiltIn } from '../doc/edit.ts';
import { sceneSize, toInches } from '../doc/format.ts';
import type { TypeBook } from '../type/library.ts';
import { compositionOf } from './compositions/index.ts';
import {
  bleedsOf,
  clock,
  controlsOf,
  type ParamValues,
  paramOf,
  type Studio,
} from './compositions/kit.ts';
import { reelOf } from './eye.ts';
import {
  adjust,
  adjustLab,
  filmPalette,
  inkFor,
  mainColors,
  nearest,
  type PaletteColor,
  paperHex,
} from './palette.ts';
import type { Item, Placed, Plan, Stack } from './plan.ts';
import type { Box, Layer, Node, Scene } from './scene.ts';
import { arrange } from './schemes.ts';
import { boxPath, circle, f } from './shapes.ts';
import { type Block, type BlockStyle, cleanText, inCase, paintBlock, setBlock } from './text.ts';

/** What was read from the film, as far as a poster needs it. */
export interface Film {
  /** The samples in the order of the poster. `null` marks one that has not been read yet. */
  samples: readonly (Frame | null)[];
  /** Those that were put into the poster by hand. */
  kept?: ReadonlySet<Frame>;
  duration: number;
  /** Set for the demo, which is drawn by the app and not filmed. */
  isSynthetic?: boolean;
}

export interface Composed extends Scene {
  /** For the palette editor and the inspector, which show the same colors as the poster. */
  palette: readonly PaletteColor[];
  ink: string;
  quiet: string;
  /**
   * The picture that the artwork is built around, by its place among the samples, and the width of
   * its box divided by the height. Only set for artworks with such a picture.
   */
  chosen?: { index: number; aspect: number };
}

/** What a sample shows until it has been read. */
function blank(paper: string, known: Frame | undefined, time: number): Frame {
  const [L, a, b] = toLab(parse(paper));
  const rgb = fromLab([L + (L > 0.5 ? -0.06 : 0.06), a, b]);
  return {
    ...{ time, picture: '', aspect: known?.aspect ?? 16 / 9 },
    ...{ average: rgb, dominant: rgb, dominantShare: 1, vivid: rgb, muted: rgb, typical: rgb },
    ...{ highlight: rgb, shadow: rgb, light: { low: L, mean: L, high: L }, chroma: 0 },
    palette: [{ rgb, share: 1 }],
    profile: Array.from({ length: 24 }, () => rgb),
    grid: Array.from({ length: 144 }, () => rgb).flat(),
  };
}
const parse = (hex: string): Rgb =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb;

/** Type sizes as parts of the short side. The layout may make them smaller to fit. */
const SIZES: Record<TextElement['source'], number> = {
  ...{ title: 0.11, originalTitle: 0.027, subtitle: 0.034, director: 0.023 },
  ...{ cinematographer: 0.023, year: 0.023, runtime: 0.023, country: 0.023 },
  ...{ credits: 0.019, notes: 0.019, facts: 0.019, free: 0.026 },
};
/** People stand out from what was measured since the second edition. */
const NEW_SIZES: typeof SIZES = {
  ...SIZES,
  ...{ director: 0.026, cinematographer: 0.026, year: 0.026, runtime: 0.026, country: 0.026 },
  ...{ facts: 0.0135 },
};
/** Nothing that the layout sets is smaller than this on paper, in points. */
const LEAST_POINTS = 6.5;

const LABELS: Partial<Record<TextElement['source'], string>> = {
  ...{ director: 'Director', cinematographer: 'Cinematography', year: 'Year' },
  ...{ runtime: 'Runtime', country: 'Country' },
};
const HEADS = new Set<TextElement['source']>(['originalTitle', 'subtitle']);

const METHOD_FACTS = {
  average: 'Average color of each frame',
  dominant: 'Dominant color of each frame',
  vivid: 'Most vivid main color of each frame',
  muted: 'Calmest main color of each frame',
  typical: 'Most typical main color of each frame',
  highlight: 'Lightest tenth of each frame',
  shadow: 'Darkest tenth of each frame',
} as const;

/** The measured lines. They have to stay true for every composition and selection. */
function factsOf(doc: PosterDoc, film: Film): string {
  const { samples, duration, isSynthetic } = film;
  const composition = compositionOf(doc.art.composition);
  const time = `Running time ${composition.time?.(film) ?? clock(duration)}`;
  const synthetic = isSynthetic ? ['Synthetic demo'] : [];
  if (doc.layout.facts === 'short') return [time, ...synthetic].join('\n');
  const count = `${samples.length} ${samples.length === 1 ? 'sample' : 'samples'}`;
  const how = {
    even: 'evenly spaced',
    scenes: 'by scene',
    change: 'where the picture changes',
    color: 'by difference in color',
    manual: 'chosen by hand',
  }[doc.selection.mode];
  const read = composition.usesMethod
    ? doc.palette.snap
      ? 'Colors matched to the palette'
      : METHOD_FACTS[doc.art.method]
    : composition.note;
  const remark = composition.remark?.(doc.art.params[composition.id] as ParamValues | undefined);
  return [time, `${count}, ${how}`, remark ? `${read}, ${remark}` : read, ...synthetic].join('\n');
}

export function textOf(element: TextElement, doc: PosterDoc, film: Film): string {
  if (element.source === 'free') return element.text;
  if (element.source === 'facts') return factsOf(doc, film);
  return doc.fields[element.source];
}

/**
 * The complete style of an element: its own settings over those of its voice. The edition matters
 * for the color of the measured lines, which are quiet since the second one.
 */
export function styleOf(
  element: TextElement,
  type: PosterDoc['type'],
  edition: Edition = 1,
): Omit<TextStyle, 'size'> {
  const voice: Voice = element.source === 'title' ? type.display : type.text;
  const { size: _, ...own } = element.style;
  const color = edition > 1 && element.source === 'facts' ? 'quiet' : 'ink';
  const usual = { align: 'left', wrap: true, turn: 'none', color } as const;
  // Settings of the voice's font mean nothing to another one.
  const axes = own.font && own.font !== voice.font ? {} : voice.axes;
  return { ...usual, ...voice, axes, ...own };
}

const placeBox = ({ x, y, w, h }: Box, width: number, height: number): Box => ({
  ...{ x: x * width, y: y * height, w: w * width, h: h * height },
});

/** Draws the whole poster. The same document, film and fonts always give the same scene. */
export function compose(doc: PosterDoc, film: Film, book: TypeBook): Composed {
  if (film.samples.length === 0) throw new RangeError('A poster needs at least one sample.');
  const { edition } = doc;
  const { width, height } = sceneSize(doc.format);
  const short = Math.min(width, height);
  const perMm = doc.format.unit === 'mm' ? width / doc.format.width : short / 500;
  const bleed = doc.format.bleed * perMm;

  const known = film.samples.filter((frame) => frame !== null);
  const chosenPaper = paperHex(doc.paper, known);
  const step = film.duration / film.samples.length;
  const samples = film.samples.map(
    (frame, i) => frame ?? blank(chosenPaper, known[0], (i + 0.5) * step),
  );
  const palette = filmPalette(known.length ? known : samples.slice(0, 1), doc.palette);
  const composition = compositionOf(doc.art.composition);
  const values = doc.art.params[composition.id] as ParamValues | undefined;
  const params = new Map(controlsOf(composition, edition).map((c) => [c.id, paramOf(c, values)]));
  const num = (id: string) => params.get(id) as number;
  const paper = composition.ground?.({ palette, num }) ?? chosenPaper;
  const { ink, quiet } = inkFor(paper);

  const colorFor = (style: Pick<TextStyle, 'color'>, on = { ink, quiet }) =>
    style.color === 'ink' ? on.ink : style.color === 'quiet' ? on.quiet : style.color;

  // Text that the layout makes room for: everything visible that is part of every poster. What has
  // been moved by hand keeps its room too, or the rest would fall into the gap and lie below it.
  const texts = doc.elements.filter((e) => e.kind === 'text' && e.visible) as TextElement[];
  // Letters that only the system has cannot become a window, so the layout sets such a title.
  const isOutlined = (e: TextElement) => {
    const style = styleOf(e, doc.type);
    return book.set(inCase(cleanText(textOf(e, doc, film)), style.case), style).live.length === 0;
  };
  const isDrawn = (e: TextElement) =>
    composition.drawsTitle && e.source === 'title' && isOutlined(e);
  const automatic = texts.filter(
    (e) => (!e.place || isBuiltIn(e)) && !isDrawn(e) && textOf(e, doc, film).trim(),
  );
  const byId = new Map(automatic.map((e) => [e.id, e]));
  const labelOf = (e: TextElement) => (doc.layout.labels ? LABELS[e.source] : undefined);
  const itemOf = (e: TextElement): Item => ({ id: e.id, isTitle: e.source === 'title' });
  const blockOf = (
    id: string,
    room: { w: number; h: number; size: number; fits: boolean },
    maxLines?: number,
  ) => {
    const element = byId.get(id) as TextElement;
    const { size } = element.style;
    const style = styleOf(element, doc.type) as BlockStyle;
    // Moved by hand it may have been made larger than the layout has room for.
    const own = !size
      ? {}
      : element.place
        ? { size: Math.min(size * short, room.size) }
        : { size: size * short, fits: false };
    return setBlock(
      textOf(element, doc, film),
      style,
      { ...room, ...own, label: labelOf(element), ...(maxLines ? { maxLines } : {}) },
      book,
    );
  };

  const sizes = edition === 1 ? SIZES : NEW_SIZES;
  // On a sheet the size of a stamp this would be large, so there it gives way.
  const perPoint = width / toInches(doc.format.width, doc.format) / 72;
  const smallest = edition === 1 ? 0 : Math.min(LEAST_POINTS * perPoint, short * 0.02);

  const stack = (items: readonly Item[], w: number, h: number, scale = 1): Stack => {
    const build = (by: number, w: number) => {
      let height = 0;
      let last = 0;
      const rows = items.flatMap(({ id }) => {
        const element = byId.get(id) as TextElement;
        const size = Math.max(smallest, sizes[element.source] * short * scale * by);
        const block = blockOf(id, { w, h: Number.POSITIVE_INFINITY, size, fits: false });
        if (!block) return [];
        // Between two elements the same distance as between two lines, and a little more.
        const leading = styleOf(element, doc.type).leading;
        if (last > 0) height += Math.max(last, block.size) * Math.max(0.2, leading * 1.04 - 0.7);
        // What was measured stands a little apart from the people.
        if (last > 0 && edition > 1 && element.source === 'facts') height += last * 0.35;
        const top = height;
        height += block.height;
        last = block.size;
        return [{ id, block, top }];
      });
      return { rows, height, width: Math.max(0, ...rows.map(({ block }) => block.width)) };
    };
    let by = 1;
    let built = build(by, w);
    if (edition > 1 && w > 0) {
      // A little smaller is better than a name on two lines. Long texts are broken all the same.
      const fits = w / build(1, Number.POSITIVE_INFINITY).width;
      if (fits < 1 && fits > 0.7) {
        by = fits * 0.998;
        built = build(by, w);
      }
    }
    while (built.height > h && by > 0.45) {
      by *= 0.93;
      built = build(by, w);
    }
    const { rows, height, width } = built;
    return {
      ...{ height, width },
      place: (column, top) =>
        rows.map(({ id, block, top: y }): Placed => {
          const { align } = (byId.get(id) as TextElement).style;
          const box = { x: column.x, y: top + y, w: column.w, h: block.height };
          return { id, block, box, align: align ?? column.align, turn: 'none' };
        }),
    };
  };

  const title = automatic.find((e) => e.source === 'title');
  const plan: Plan = {
    ...{ edition, width, height, short },
    margin: doc.layout.margin * short,
    gap: doc.layout.gap * short,
    artShare: doc.layout.artShare,
    bleeds: bleedsOf(composition, doc.art.params[composition.id], edition) && doc.layout.fullBleed,
    title: title ? itemOf(title) : null,
    heads: automatic.filter((e) => HEADS.has(e.source)).map(itemOf),
    details: automatic.filter((e) => e.source !== 'title' && !HEADS.has(e.source)).map(itemOf),
    fitTitle: ({ w, h }, most, maxLines) =>
      title && w > 0 && h > 0
        ? blockOf(title.id, { w, h, size: most, fits: true }, maxLines)
        : null,
    stack,
  };
  const { art, texts: arranged, card } = arrange(doc.layout.scheme, plan);
  const placed = new Map(arranged.map((p) => [p.id, p]));

  const write: Studio['write'] = (text, x, y, size, options = {}) => {
    const voice = options.isDisplay ? doc.type.display : doc.type.text;
    const line = book.set(text, options.isDisplay ? { ...voice, tracking: 0 } : voice);
    const ink0 = line.ink ?? { left: 0, right: line.advance };
    const align = options.align ?? 'left';
    const left = { left: ink0.left, center: (ink0.left + ink0.right) / 2, right: ink0.right }[
      align
    ];
    const d = line.outline(x - left * size, y, size);
    return d ? [{ kind: 'path', d, fill: options.color ?? ink }] : [];
  };

  const drawArt = (element: Element & { kind: 'art' }): Layer => {
    const own = element.place && placeBox(element.place, width, height);
    const box = own ?? { ...art, w: Math.max(1, art.w), h: Math.max(1, art.h) };
    // Where the artwork reaches the edge of the sheet, it goes on into the bleed.
    const near = 1;
    const [l, t] = [box.x <= near ? bleed : 0, box.y <= near ? bleed : 0];
    const r = box.x + box.w >= width - near ? bleed : 0;
    const b = box.y + box.h >= height - near ? bleed : 0;
    const area = { x: box.x - l, y: box.y - t, w: box.w + l + r, h: box.h + t + b };
    const color = (rgb: Rgb) => adjust(rgb, doc.palette);
    const tone = (frame: Frame) => {
      const rgb = frame[doc.art.method];
      if (!doc.palette.snap) return color(rgb);
      const lab = adjustLab(toLab(rgb), doc.palette);
      return (palette[nearest(lab, palette, 1.6)] as PaletteColor).hex;
    };
    const drawing = composition.draw({
      edition,
      ...{ area, short, samples, duration: film.duration, palette, tone, color, paper, ink, quiet },
      isRead: (index) => film.samples[index] != null,
      isKept: (index) => film.kept?.has(samples[index] as Frame) ?? false,
      reel: reelOf(samples, film.duration),
      passages: (count) => {
        const shortest = Math.max(
          1,
          Math.min(samples.length * 0.04, (samples.length / count) * 0.4),
        );
        return findScenes(samples, Math.min(count, samples.length), shortest).map((run) => ({
          ...run,
          part: (run.to - run.from) / samples.length,
        }));
      },
      colorsOf(frames, count) {
        const least = 0.04;
        const settings = { hueWeight: doc.palette.hueWeight, merge: SAME_COLOR, variant: 0 };
        const colors = mainColors(frames, count, settings);
        const kept = colors.filter(({ share }) => share >= least);
        for (const { lab, share } of colors.filter((c) => c.share < least)) {
          const home = kept[nearest(lab, kept, 2.5)];
          if (home) home.share += share;
        }
        return kept
          .sort((p, q) => q.lab[0] - p.lab[0])
          .map(({ lab, share }) => {
            const shown = adjustLab(lab, doc.palette);
            const hex = doc.palette.snap
              ? (palette[nearest(shown, palette, 1.6)] as PaletteColor).hex
              : toHex(fromLab(shown));
            return { hex, share };
          });
      },
      picture: (frame, target, focus = [0.5, 0.5], zoom = 1) =>
        pictureNode(frame, target, focus, zoom, color),
      write,
      capital: book.metrics(doc.type.display).capital,
      lettering(target, isJustified, repeats) {
        const element = texts.find((e) => e.source === 'title');
        return element && isDrawn(element) ? letters(element, target, isJustified, repeats) : [];
      },
      num,
      str: (id) => params.get(id) as string,
      on: (id) => params.get(id) as boolean,
    });
    zones = drawing.zones;
    chosen = drawing.chosen;
    return { ...frameOf(element, box), nodes: drawing.nodes };
  };

  const letters = (element: TextElement, target: Box, isJustified: boolean, repeats: boolean) => {
    const text = doc.fields.title;
    const style = styleOf(element, doc.type) as BlockStyle;
    const room = { w: target.w, h: target.h, size: height * 2, fits: true };
    const block = setBlock(text, style, room, book);
    if (!block) return [];
    const { capital } = book.metrics(style);
    const between = Math.max(0.06, style.leading - capital) * 0.55;
    // Lines of their own sizes fill the width, and shrink together if that makes them too high.
    const sized = block.lines.map(({ set }) => {
      const ink0 = set.ink ?? { left: 0, right: 1, top: -capital, bottom: 0 };
      const size = isJustified ? target.w / (ink0.right - ink0.left) : block.size;
      return { set, ink0, size, high: (ink0.bottom - ink0.top) * size };
    });
    const space = isJustified ? between * short * 0.12 : between * block.size;
    const once = sized.reduce((sum, { high }) => sum + high + space, 0);
    // As often as it goes, and then a little larger or smaller, so that the last line ends below.
    const times = repeats ? Math.max(1, Math.round((target.h + space) / once)) : 1;
    let all = Array.from({ length: times }, () => sized).flat();
    let total = once * times - space;
    if (edition > 1 && isJustified && repeats && once - space <= target.h) {
      // Full width comes first: as many lines as there is room for, even if the last title breaks.
      all = Array.from({ length: times + 1 }, () => sized).flat();
      total = once * (times + 1) - space;
      while (total > target.h) total -= (all.pop()?.high ?? 0) + space;
    }
    const by = Math.min(1, target.h / total);
    total *= by;
    const spare = repeats && all.length > 1 ? (target.h - total) / (all.length - 1) : 0;
    let y = target.y + (spare > 0 ? 0 : (target.h - total) / 2);
    return all.map(({ set, ink0, size, high }) => {
      const own = size * by;
      const x = target.x - ink0.left * own;
      const d = set.outline(x, y - ink0.top * own, own);
      const box = { x: target.x, y, w: (ink0.right - ink0.left) * own, h: high * by };
      y += high * by + space * by + spare;
      return { d, box };
    });
  };

  const frameOf = (element: Element, box: Box) => ({
    ...{ id: element.id, box, rotation: element.rotation, opacity: element.opacity },
  });

  const drawText = (element: TextElement): Layer | null => {
    if (isDrawn(element) && !element.place) return null;
    const style = styleOf(element, doc.type, edition);
    const isOnCard = card && !element.place;
    const color = colorFor(style, isOnCard ? { ink, quiet } : undefined);
    const auto = placed.get(element.id);
    if (auto && !element.place) {
      return textLayer(
        element,
        auto.block,
        auto.box,
        auto.align,
        style.turn === 'none' ? auto.turn : style.turn,
        color,
      );
    }
    if (!element.place) return null;
    const box = placeBox(element.place, width, height);
    const isTurned = style.turn !== 'none';
    const [w, h] = isTurned ? [box.h, box.w] : [box.w, box.h];
    const own = element.style.size;
    const room = own ? { size: own * short, fits: false } : { size: height * 2, fits: true };
    const label = labelOf(element);
    const block = setBlock(
      textOf(element, doc, film),
      style as BlockStyle,
      { w, h, ...room, label },
      book,
    );
    return block && textLayer(element, block, box, style.align, style.turn, color);
  };

  const textLayer = (
    element: TextElement,
    block: Block,
    box: Box,
    align: TextStyle['align'],
    turn: TextStyle['turn'],
    color: string,
  ): Layer => {
    const layer = {
      ...frameOf(element, box),
      size: block.size / short,
      overflows: block.overflows,
      ...{ align, turn },
    };
    if (turn === 'none') return { ...layer, nodes: paintBlock(block, box, align, color, quiet) };
    // Set lying down around the origin, then stood up into the box.
    const flat = paintBlock(block, { x: 0, y: 0, w: box.h }, align, color, quiet);
    return { ...layer, nodes: flat.flatMap((node) => stand(node, box, block, turn)) };
  };

  let zones: Scene['zones'] = [];
  let chosen: Composed['chosen'];
  const layers: Layer[] = [];
  for (const element of doc.elements) {
    if (!element.visible) continue;
    if (element.kind === 'art') {
      layers.push(drawArt(element));
      if (card) layers.push(cardLayer(card, paper));
    } else if (element.kind === 'text') {
      const layer = drawText(element);
      if (layer) layers.push(layer);
    } else {
      const middle = { x: 0.35, y: 0.35, w: 0.3, h: 0.3 };
      const box = placeBox(element.place ?? middle, width, height);
      const nodes = drawOther(element, box);
      layers.push({ ...frameOf(element, box), nodes });
    }
  }

  function drawOther(element: Exclude<Element, { kind: 'art' | 'text' }>, box: Box): Node[] {
    switch (element.kind) {
      case 'picture': {
        const frame = known.reduce<Frame | undefined>(
          (best, x) =>
            !best || Math.abs(x.time - element.time) < Math.abs(best.time - element.time)
              ? x
              : best,
          undefined,
        );
        const color = (rgb: Rgb) => adjust(rgb, doc.palette);
        return frame ? [pictureNode(frame, box, element.focus, element.zoom, color)] : [];
      }
      case 'swatches': {
        const isAcross = element.direction === 'across';
        const count = palette.length;
        return palette.flatMap(({ hex }, i): Node[] => {
          const part = isAcross
            ? { x: box.x + (box.w * i) / count, y: box.y, w: box.w / count, h: box.h }
            : { x: box.x, y: box.y + (box.h * i) / count, w: box.w, h: box.h / count };
          const size = Math.min(part.w * 0.2, part.h * 0.3, short * 0.016);
          const chip = element.labels ? { ...part, h: part.h - size * 1.6 } : part;
          return [
            { kind: 'rect', ...chip, fill: hex },
            ...(element.labels ? write(hex, part.x, part.y + part.h - size * 0.2, size) : []),
          ];
        });
      }
      case 'figure': {
        const fill = colorFor(element);
        const line = element.stroke * short;
        if (element.figure === 'rule') {
          const y = box.y + (box.h - line) / 2;
          return [{ kind: 'rect', x: box.x, y, w: box.w, h: line, fill }];
        }
        if (element.figure === 'block') return [{ kind: 'rect', ...box, fill }];
        if (element.figure === 'disc') {
          const d = circle(box.x + box.w / 2, box.y + box.h / 2, Math.min(box.w, box.h) / 2);
          return [{ kind: 'path', d, fill }];
        }
        const half = line / 2;
        const inside = { x: box.x + half, y: box.y + half, w: box.w - line, h: box.h - line };
        return [{ kind: 'line', d: boxPath(inside), color: fill, width: line }];
      }
    }
  }

  return {
    ...{ width, height, bleed, paper, layers, zones, palette, ink, quiet },
    ...(chosen ? { chosen } : {}),
  };
}

const cardLayer = (box: Box, paper: string): Layer => ({
  ...{ id: 'card', box, rotation: 0, opacity: 1 },
  nodes: [{ kind: 'rect', ...box, fill: paper }],
});

/** A picture that fills a box, cut where it does not fit. Without one, its average color. */
function pictureNode(
  frame: Frame,
  box: Box,
  focus: readonly [number, number],
  zoom: number,
  color: (rgb: Rgb) => string,
): Node {
  if (!frame.picture) return { kind: 'rect', ...box, fill: color(frame.average) };
  const aspect = box.w / Math.max(1e-6, box.h);
  const w = Math.min(1, aspect / frame.aspect) / zoom;
  const h = Math.min(1, frame.aspect / aspect) / zoom;
  const crop = { x: (1 - w) * focus[0], y: (1 - h) * focus[1], w, h };
  return { kind: 'image', time: frame.time, href: frame.picture, crop, ...box };
}

/** Turns flat text by a quarter, so that it reads up or down a box. */
function stand(node: Node, box: Box, block: Block, turn: 'up' | 'down'): Node[] {
  const isUp = turn === 'up';
  // Letters that hang below the line keep to the inside of the box.
  const depth = block.height;
  const x = (v: number) => (isUp ? box.x + v : box.x + depth - v);
  const y = (v: number) => (isUp ? box.y + box.h - v : box.y + v);
  if (node.kind === 'text') return [{ ...node, x: x(node.y), y: y(node.x), turn }];
  if (node.kind !== 'path') return [];
  const d = node.d.replace(
    /(-?[\d.]+) (-?[\d.]+)/g,
    (_, px, py) => `${f(x(Number(py)))} ${f(y(Number(px)))}`,
  );
  return [{ ...node, d }];
}
