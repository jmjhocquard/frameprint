import { beforeAll, describe, expect, it } from 'vitest';
import { contrast, type Method, parseHex, type Rgb, toHex, toLab } from '../../src/core/color.ts';
import type { Frame } from '../../src/core/film.ts';
import {
  DEFAULT_PALETTE,
  defaultDoc,
  type Element,
  type PosterDoc,
  type TextElement,
} from '../../src/doc/document.ts';
import { compose, type Film, styleOf, textOf } from '../../src/poster/compose.ts';
import { COMPOSITIONS, compositionOf } from '../../src/poster/compositions/index.ts';
import { bleedsOf, type Control } from '../../src/poster/compositions/kit.ts';
import { adjust, filmPalette, inkFor, intoGamut, paperHex } from '../../src/poster/palette.ts';
import { type Node, type Scene, turned, zoneAt } from '../../src/poster/scene.ts';
import { SCHEMES } from '../../src/poster/schemes.ts';
import { sceneToSvg } from '../../src/poster/svg.ts';
import { cleanText, setBlock } from '../../src/poster/text.ts';
import type { TypeBook } from '../../src/type/library.ts';
import { film, frame, testBook } from './support.ts';

let book: TypeBook;
beforeAll(async () => {
  book = await testBook();
});

const doc = (over: Partial<PosterDoc> = {}, composition = 'barcode'): PosterDoc => {
  const base = defaultDoc('Low Light Ferry');
  return { ...base, art: { ...base.art, composition }, ...over };
};
const FORMATS = {
  portrait: { width: 500, height: 700, unit: 'mm', dpi: 300, bleed: 3 },
  landscape: { width: 841, height: 594, unit: 'mm', dpi: 300, bleed: 0 },
  square: { width: 3000, height: 3000, unit: 'px', dpi: 300, bleed: 0 },
  panorama: { width: 3824, height: 1600, unit: 'px', dpi: 300, bleed: 0 },
  narrow: { width: 1000, height: 4000, unit: 'px', dpi: 300, bleed: 0 },
} as const;

const flat = (nodes: readonly Node[]): Node[] =>
  nodes.flatMap((node) => (node.kind === 'clip' ? [node, ...flat(node.nodes)] : [node]));
/** The box around the points of a path. Control points count, so it is never too small. */
function bounds(d: string) {
  const numbers = (d.match(/-?[\d.]+/g) ?? []).map(Number);
  const [xs, ys] = [numbers.filter((_, i) => i % 2 === 0), numbers.filter((_, i) => i % 2 === 1)];
  const [min, max] = [
    (v: number[]) => v.reduce((a, b) => Math.min(a, b)),
    (v: number[]) => v.reduce((a, b) => Math.max(a, b)),
  ];
  return { left: min(xs), right: max(xs), top: min(ys), bottom: max(ys) };
}
const artOf = (scene: Scene) =>
  scene.layers.find(({ id }) => id === 'art') as Scene['layers'][number];

/** What every writer relies on, whatever is drawn. */
function expectSound(scene: Scene, count: number) {
  for (const { id, box, nodes } of scene.layers) {
    expect(Object.values(box).every(Number.isFinite), id).toBe(true);
    for (const node of flat(nodes)) {
      if ('d' in node)
        expect(node.d).toMatch(/^(M-?[\d.]+ -?[\d.]+([LCQ](-?[\d.]+ ?)+|Z|M(-?[\d.]+ ?)+)*)+$/);
      if ('w' in node) {
        expect([node.x, node.y, node.w, node.h].every(Number.isFinite)).toBe(true);
        expect(Math.min(node.w, node.h)).toBeGreaterThanOrEqual(0);
      }
      if ('fill' in node && typeof node.fill === 'string')
        expect(node.fill).toMatch(/^#[0-9a-f]{6}$/);
      if (node.kind === 'image') {
        const { x, y, w, h } = node.crop;
        expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
        expect(Math.max(x + w, y + h)).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  }
  for (const { index } of scene.zones) {
    expect(Number.isInteger(index) && index >= 0 && index < count).toBe(true);
  }
}

describe('compositions', () => {
  it('have names, notes and settings of their own', () => {
    expect(new Set(COMPOSITIONS.map(({ id }) => id)).size).toBe(COMPOSITIONS.length);
    expect(new Set(COMPOSITIONS.map(({ label }) => label)).size).toBe(COMPOSITIONS.length);
    for (const { id, controls, note } of COMPOSITIONS) {
      expect(controls.length, id).toBeGreaterThan(0);
      expect(note.length, id).toBeGreaterThan(10);
      expect(new Set(controls.map((c) => c.id)).size, id).toBe(controls.length);
    }
  });

  it.each(COMPOSITIONS.map(({ id }) => id))(
    '%s draws in every format, from one sample to many',
    (id) => {
      for (const [name, format] of Object.entries(FORMATS)) {
        for (const count of [1, 2, 7, 72]) {
          const scene = compose(doc({ format }, id), film(count), book);
          expectSound(scene, count);
          expect(artOf(scene).nodes.length, `${name} ${count}`).toBeGreaterThan(0);
        }
      }
    },
  );

  it.each(COMPOSITIONS.map(({ id }) => id))('%s stays inside its place', (id) => {
    const format = { ...FORMATS.portrait, bleed: 0 };
    const scene = compose(doc({ format }, id), film(60), book);
    const { box, nodes } = artOf(scene);
    const slack = 3;
    // What a clip holds may be larger than the clip: only the clip itself counts.
    for (const node of nodes) {
      const edge =
        'd' in node
          ? bounds(node.d)
          : {
              left: node.x,
              top: node.y,
              right: node.x + ('w' in node ? node.w : 0),
              bottom: node.y + ('h' in node ? node.h : 0),
            };
      expect(edge.left).toBeGreaterThanOrEqual(box.x - slack);
      expect(edge.top).toBeGreaterThanOrEqual(box.y - slack);
      expect(edge.right).toBeLessThanOrEqual(box.x + box.w + slack);
      expect(edge.bottom).toBeLessThanOrEqual(box.y + box.h + slack);
    }
  });

  /** The ends of every control, one at a time. */
  const extremes = (control: Control): (string | number | boolean)[] => {
    if (control.kind === 'range') {
      return [control.min, control.min + control.step * 2, control.max];
    }
    return control.kind === 'switch' ? [true, false] : control.options.map(([value]) => value);
  };
  it.each(COMPOSITIONS.map(({ id }) => id))(
    '%s survives the ends of its settings, and each has an effect',
    (id) => {
      const { controls } = compositionOf(id);
      for (const control of controls) {
        const drawn = extremes(control).map((value) => {
          const needs = control.id === 'moment' ? { pick: 'hand' } : {};
          const params = { [id]: { ...needs, [control.id]: value } };
          const base = doc({}, id);
          const scene = compose({ ...base, art: { ...base.art, params } }, film(36), book);
          expectSound(scene, 36);
          return JSON.stringify([scene.paper, artOf(scene).nodes]);
        });
        // Settings that only matter together with another one are tried in the app's own tests.
        const isAlone = !['pick', 'moment', 'focus', 'weight', 'colors'].includes(control.id);
        if (isAlone) expect(new Set(drawn).size, `${id}.${control.id}`).toBeGreaterThan(1);
      }
    },
  );

  it.each(['contact', 'triptych', 'modules', 'interleave'])(
    '%s rounds and edges its pictures within their places',
    (id) => {
      const base = doc({}, id);
      const draw = (params: Record<string, number>) =>
        artOf(compose({ ...base, art: { ...base.art, params: { [id]: params } } }, film(12), book));
      const pictures = (nodes: readonly Node[]): number =>
        nodes.reduce(
          (sum, n) => sum + (n.kind === 'image' ? 1 : n.kind === 'clip' ? pictures(n.nodes) : 0),
          0,
        );
      const plain = draw({});
      const both = draw({ corners: 0.4, border: 0.04 });
      expect(both.box).toEqual(plain.box);
      expect(pictures(both.nodes)).toBe(pictures(plain.nodes));
      expect(both.nodes.some(({ kind }) => kind === 'clip')).toBe(true);
      // A border wider than the corners are round leaves square pictures inside, and no empty clip.
      const thick = draw({ corners: 0.1, border: 0.12 });
      expect(thick.nodes.every(({ kind }) => kind !== 'clip')).toBe(true);
      expect(pictures(thick.nodes)).toBe(pictures(plain.nodes));
    },
  );

  it('ignores settings that a composition does not accept', () => {
    const base = doc({}, 'barcode');
    const params = { barcode: { axis: 'diagonal', gap: 'wide', blend: 3 } };
    const odd = compose({ ...base, art: { ...base.art, params } }, film(12), book);
    expect(artOf(odd)).toEqual(artOf(compose(base, film(12), book)));
  });

  it('answers with the first one for an id from another version', () => {
    expect(compositionOf('unheard-of').id).toBe('barcode');
  });
});

describe('what the artwork says about the film', () => {
  const rects = (scene: Scene) =>
    artOf(scene).nodes.flatMap((node) => (node.kind === 'rect' ? [node] : []));
  /** Small samples with a palette of the given shares. */
  const shared = (shares: readonly number[], count: number): Film => ({
    samples: Array.from({ length: count }, (_, i) =>
      frame(i, { palette: shares.map((share, k) => ({ rgb: [k * 40, 10, 10] as Rgb, share })) }),
    ),
    duration: count,
  });

  it('prints one bar for every sample, in order and without gaps', () => {
    const samples = film(72);
    const base = doc({}, 'barcode');
    const own = { ...base, art: { ...base.art, method: 'average' as const } };
    const scene = compose(own, samples, book);
    const { box } = artOf(scene);
    const bars = rects(scene);
    expect(bars.map(({ fill }) => fill)).toEqual(
      samples.samples.map((f) => toHex((f as Frame).average)),
    );
    bars.forEach((bar, i) => {
      expect(bar.x).toBeCloseTo(box.x + (i * box.w) / 72, 1);
      // Each runs on under the next one, or the paper would shine through between them.
      const next = bars[i + 1]?.x ?? box.x + box.w;
      expect(bar.x + bar.w).toBeGreaterThan(next - 0.05);
    });
  });

  it.each([
    [
      [0.5, 0.3, 0.2],
      [0.5, 0.3, 0.2],
    ],
    // Four of them are drawn, and share the whole area.
    [
      [0.3, 0.2, 0.15, 0.15, 0.1, 0.1],
      [0.375, 0.25, 0.1875, 0.1875],
    ],
  ])('gives the colors %j in Squares their share of the area', (shares, expected) => {
    const scene = compose(doc({}, 'squares'), shared(shares, 24), book);
    const areas = rects(scene)
      .slice(0, expected.length)
      .map(({ w, h }) => w * h);
    expected.forEach((share, i) => {
      const seen = ((areas[i] as number) - (areas[i + 1] ?? 0)) / (areas[0] as number);
      expect(seen).toBeCloseTo(share, 2);
    });
  });

  it('draws no hairlines in Squares', () => {
    const scene = compose(doc({}, 'squares'), shared([0.6, 0.38, 0.015, 0.005], 120), book);
    expect(rects(scene)).toHaveLength(120 * 2);
  });

  it('describes the colors truthfully, and only the demo as synthetic', () => {
    const facts = (over: {
      composition?: string;
      method?: Method;
      film?: Partial<Film>;
      facts?: 'short' | 'full';
    }) => {
      const base = doc({}, over.composition ?? 'barcode');
      const layout = { ...base.layout, facts: over.facts ?? 'full' };
      const own = { ...base, layout, art: { ...base.art, method: over.method ?? 'average' } };
      const element = own.elements.find(({ id }) => id === 'facts') as TextElement;
      return textOf(element, own, film(12, over.film));
    };
    expect(facts({ method: 'average' })).toMatch(/Average/);
    expect(facts({ method: 'average' })).not.toMatch(/Dominant|vivid/i);
    expect(facts({ method: 'dominant' })).toMatch(/Dominant/);
    expect(facts({ method: 'dominant' })).not.toMatch(/Average/);
    expect(facts({ method: 'vivid' })).toMatch(/vivid/i);
    // It draws whole palettes, whatever the reading is set to.
    expect(facts({ composition: 'squares', method: 'dominant' })).not.toMatch(/Dominant/);
    expect(facts({})).toMatch(/12 samples, evenly spaced/);
    expect(facts({ film: { isSynthetic: true } })).toMatch(/Synthetic demo/);
    expect(facts({})).not.toMatch(/Synthetic/);
    // The short form leaves out how it was made, but never that the demo is no film.
    expect(facts({ facts: 'short' })).toBe('Running time 0:24');
    expect(facts({ facts: 'short', film: { isSynthetic: true } })).toMatch(/Synthetic demo/);
  });

  it.each(['#f4f3ee', '#ffffff', '#b4b5b2', '#242628', '#808080', '#c81e1e', '#000000'])(
    'keeps text readable on %s',
    (paper) => {
      const { ink, quiet } = inkFor(paper);
      const on = (hex: string) => contrast(parseHex(hex) as Rgb, parseHex(paper) as Rgb);
      expect(on(ink)).toBeGreaterThan(3.8);
      expect(on(quiet)).toBeGreaterThanOrEqual(Math.min(4.5, on(ink)));
    },
  );
});

describe('artwork that can be read', () => {
  it('keeps the times of Timecodes in their own rows, whatever font they are set in', () => {
    // A font with capitals as high as its size, like the narrowest of the library.
    const tall: TypeBook = {
      ...book,
      metrics: (style) => ({ ...book.metrics(style), capital: 1 }),
    };
    for (const [type, share] of [
      [book, 1],
      [tall, 0.7],
    ] as const) {
      const { nodes } = artOf(compose(doc({}, 'timecodes'), film(60), type));
      const rows = nodes.filter((node) => node.kind === 'rect');
      const times = nodes.filter((node) => node.kind === 'path').map(({ d }) => bounds(d));
      expect(times).toHaveLength(rows.length);
      rows.forEach((row, i) => {
        const { top, bottom } = times[i] as ReturnType<typeof bounds>;
        expect(top).toBeGreaterThanOrEqual(row.y);
        expect(bottom).toBeLessThanOrEqual(row.y + row.h);
        expect(bottom - top).toBeLessThanOrEqual(row.h * share);
      });
    }
  });

  it('sets the colors of Lettering off from the paper, unless told not to', () => {
    const dark = film(24, {
      samples: film(24).samples.map((f) => ({ ...(f as Frame), vivid: [4, 3, 3] as const })),
    });
    const least = (params: Record<string, boolean>) => {
      const base = doc({ paper: '#2a1a0c' }, 'lettering');
      const art = { ...base.art, method: 'vivid' as const, params: { lettering: params } };
      const scene = compose({ ...base, art }, dark, book);
      const facts = textOf(
        base.elements.find((e) => e.id === 'facts') as TextElement,
        { ...base, art, layout: { ...base.layout, facts: 'full' } },
        dark,
      );
      const fills = flat(artOf(scene).nodes).flatMap((n) =>
        n.kind === 'rect' ? [n.fill as string] : [],
      );
      const paper = parseHex('#2a1a0c') as Rgb;
      return {
        least: Math.min(...fills.map((fill) => contrast(parseHex(fill) as Rgb, paper))),
        isSaid: facts.includes('set off from the paper'),
      };
    };
    const usual = least({});
    expect(usual.least).toBeGreaterThanOrEqual(1.69);
    expect(usual.isSaid).toBe(true);
    const plain = least({ clear: false });
    expect(plain.least).toBeLessThan(1.4);
    expect(plain.isSaid).toBe(false);
  });

  it('draws no frame around the lines of Contours', () => {
    const base = doc({}, 'contours');
    const art = { ...base.art, params: { contours: { style: 'line' } } };
    const { box, nodes } = artOf(compose({ ...base, art }, film(48), book));
    const isEdge = (x: number, y: number) =>
      x <= box.x + 0.5 || y <= box.y + 0.5 || x >= box.x + box.w - 0.5 || y >= box.y + box.h - 0.5;
    let drawn = 0;
    for (const node of nodes) {
      if (node.kind !== 'line') continue;
      let from = [0, 0] as readonly [number, number];
      for (const [, command, rest = ''] of node.d.matchAll(/([MLQ])([^MLQZ]*)/g)) {
        const to = rest.trim().split(' ').slice(-2).map(Number) as [number, number];
        if (command === 'L') {
          drawn++;
          expect(isEdge(...from) && isEdge(...to), `${from} to ${to}`).toBe(false);
        }
        from = to;
      }
    }
    expect(drawn).toBeGreaterThan(0);
  });
});

describe('the artworks of the second edition', () => {
  const drawn = (id: string, params: Record<string, number | string>, over = film(48)) => {
    const base = doc({ format: { ...FORMATS.portrait, bleed: 0 } }, id);
    return compose({ ...base, art: { ...base.art, params: { [id]: params } } }, over, book);
  };
  const images = (nodes: readonly Node[]) =>
    flat(nodes).flatMap((node) => (node.kind === 'image' ? [node] : []));

  it.each([2, 3, 5])('melts %s pictures into each other evenly', (count) => {
    for (const axis of ['x', 'y'] as const) {
      const { box, nodes } = artOf(drawn('dissolve', { count, axis, overlap: 0.5 }));
      const [start, length] = axis === 'y' ? (['y', 'h'] as const) : (['x', 'w'] as const);
      const all = images(nodes);
      const names = [...new Set(all.map(({ href }) => href))];
      expect(names).toHaveLength(count);
      // Where a piece is cut, its picture is cut by as much, so nothing is moved or squeezed.
      for (const name of names) {
        const pieces = all.filter(({ href }) => href === name);
        const scales = pieces.map((piece) => piece[length] / piece.crop[length]);
        const origins = pieces.map(
          (piece, i) => piece[start] - piece.crop[start] * (scales[i] ?? 0),
        );
        for (const scale of scales) expect(scale / (scales[0] as number)).toBeCloseTo(1, 3);
        for (const origin of origins) expect(origin).toBeCloseTo(origins[0] as number, 1);
      }
      /** How much of every picture shows at a place, and through how many layers. */
      const mixAt = (at: number) => {
        const parts = new Map(names.map((name) => [name, 0]));
        let layers = 0;
        for (const { href, opacity = 1, ...piece } of all) {
          if (at < piece[start] || at > piece[start] + piece[length]) continue;
          layers = opacity === 1 ? 0 : layers + 1;
          for (const [name, part] of parts) parts.set(name, part * (1 - opacity));
          parts.set(href, (parts.get(href) as number) + opacity);
        }
        return { parts: names.map((name) => parts.get(name) as number), layers };
      };
      const step = box[length] / count;
      for (let i = 0; i <= 400; i++) {
        const at = ((i + 0.5) / 401) * count;
        const { parts, layers } = mixAt(box[start] + at * step);
        const wanted = names.map((_, k) => {
          const share = (edge: number) => {
            const t = Math.min(1, Math.max(0, (at - edge) / 0.5 + 0.5));
            return t * t * (3 - 2 * t);
          };
          return (k > 0 ? share(k) : 1) - (k < count - 1 ? share(k + 1) : 0);
        });
        parts.forEach((part, k) => {
          expect(Math.abs(part - (wanted[k] as number))).toBeLessThan(0.017);
        });
        // Every layer rounds the colors once more.
        expect(layers).toBeLessThan(8);
      }
    }
  });

  it('look the same in a poster of the first edition', () => {
    const ids = ['dissolve', 'shots', 'strip', 'coil', 'slant', 'numeral'];
    for (const id of ids) {
      const choices = compositionOf(id).controls.flatMap((control) =>
        control.kind === 'choice'
          ? control.options.map(([value]) => ({ [control.id]: value }))
          : [],
      );
      for (const params of [{}, ...choices, ...(id === 'dissolve' ? [{ other: 4 }] : [])]) {
        const base = doc({}, id);
        const own = { ...base, art: { ...base.art, params: { [id]: params } } };
        // In a place of its own, because the layouts of the editions differ.
        const place = { x: 0.1, y: 0.1, w: 0.8, h: 0.6 };
        const elements = own.elements.map((e) => (e.kind === 'art' ? { ...e, place } : e));
        const [first, second] = ([1, 2] as const).map((edition) =>
          artOf(compose({ ...own, elements, edition }, film(48), book)),
        );
        expect(first, `${id} ${JSON.stringify(params)}`).toEqual(second);
      }
    }
  });

  it.each([0.004, 0.03, 0.08])('shows the running time in a box %s of the sheet high', (h) => {
    for (const fill of ['pictures', 'colors']) {
      const base = doc({ format: FORMATS.square }, 'numeral');
      const elements = base.elements.map((e) =>
        e.kind === 'art' ? { ...e, place: { x: 0.1, y: 0.5, w: 0.8, h } } : e,
      );
      const art = { ...base.art, params: { numeral: { fill } } };
      const scene = compose({ ...base, art, elements }, film(48), book);
      expect(sceneToSvg(scene, { title: 'x' })).not.toContain('NaN');
      const heights = artOf(scene).nodes.flatMap((node) => {
        if (node.kind !== 'clip') return [];
        const { top, bottom } = bounds(node.d);
        return [bottom - top];
      });
      expect(Math.max(...heights)).toBeGreaterThan(scene.height * h * 0.4);
    }
  });

  it('show a picture that was put into the poster by hand', () => {
    const all = film(48);
    const named = COMPOSITIONS.filter(({ usesPictures }) => usesPictures);
    expect(named.length).toBeGreaterThan(10);
    for (const { id, controls } of named) {
      const fill = controls.find((c) => c.kind === 'choice' && c.id === 'fill');
      const values =
        fill?.kind === 'choice'
          ? fill.options.map(([value]) => value).filter((v) => /pic/.test(v))
          : [];
      for (const params of values.length > 0 ? values.map((value) => ({ fill: value })) : [{}]) {
        for (const index of [5, 22, 43]) {
          const wanted = all.samples[index] as Frame;
          const scene = drawn(id, params, { ...all, kept: new Set([wanted]) });
          const times = images(artOf(scene).nodes).map(({ time }) => time);
          expect(times, `${id} ${JSON.stringify(params)}`).toContain(wanted.time);
        }
      }
    }
  });

  it('keep the other pictures when one is put there by hand', () => {
    const all = film(48);
    const times = (kept?: ReadonlySet<Frame>) => [
      ...new Set(
        images(artOf(drawn('dissolve', {}, { ...all, ...(kept && { kept }) })).nodes).map(
          ({ time }) => time,
        ),
      ),
    ];
    const usual = times();
    expect(usual).toHaveLength(3);
    const own = all.samples[20] as Frame;
    const next = times(new Set([own]));
    expect(next).toHaveLength(3);
    expect(next).toContain(own.time);
    expect([next[0], next[2]]).toEqual([usual[0], usual[2]]);
  });

  it('offers other pictures for Dissolve', () => {
    const times = (other: number) => [
      ...new Set(images(artOf(drawn('dissolve', { other })).nodes).map(({ time }) => time)),
    ];
    expect(new Set([1, 2, 3].map((other) => String(times(other)))).size).toBe(3);
    expect(times(6)).toHaveLength(3);
  });

  it.each([
    [7 * 60, '7 minutes', 1],
    [52, '52 seconds', 2],
    [59.6, '1 minute', 1],
    [96 * 60 + 20, '96 minutes', 2],
    [142 * 60, '142 minutes', 3],
    [0.4, '1 second', 1],
  ])('shows %s seconds of film as %s', (duration, time, count) => {
    for (const format of Object.values(FORMATS)) {
      const base = doc({ format: { ...format, bleed: 0 } }, 'numeral');
      const scene = compose(base, { ...film(48), duration }, book);
      const { box, nodes } = artOf(scene);
      const figures = nodes.flatMap((node) => (node.kind === 'clip' ? [bounds(node.d)] : []));
      expect(figures).toHaveLength(count);
      figures.forEach((own, i) => {
        expect(own.left).toBeGreaterThanOrEqual(box.x);
        expect(own.right).toBeLessThanOrEqual(box.x + box.w);
        expect(own.top).toBeGreaterThanOrEqual(box.y);
        expect(own.bottom).toBeLessThanOrEqual(box.y + box.h);
        const next = figures[i + 1];
        if (next) expect(next.left >= own.right || next.top >= own.bottom).toBe(true);
      });
      const facts = base.elements.find(({ id }) => id === 'facts') as TextElement;
      const said = textOf(facts, base, { ...film(48), duration });
      expect(said).toBe(`Running time ${time}`);
    }
  });

  it('gives bars with pictures in Slant room for them', () => {
    const scene = drawn('slant', { bars: 24, photos: 0.15 }, film(72));
    const clips = flat(artOf(scene).nodes)
      .filter((node) => node.kind === 'clip')
      .slice(1);
    expect(clips.length).toBeGreaterThan(1);
    for (const { d } of clips) {
      const [a, b, c] = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) =>
        m.slice(1).map(Number),
      );
      const across = Math.hypot((c?.[0] ?? 0) - (b?.[0] ?? 0), (c?.[1] ?? 0) - (b?.[1] ?? 0));
      expect(a).toHaveLength(2);
      expect(across).toBeGreaterThan(Math.min(scene.width, scene.height) * 0.14);
    }
  });

  it('finds the chambers of Coil under the pointer', () => {
    const scene = drawn('coil', { chambers: 20 }, film(60));
    const { box } = artOf(scene);
    let hits = 0;
    for (let i = 0; i < 200; i++) {
      const [u, v] = [(i * 0.618) % 1, (i * 0.7548) % 1];
      if (zoneAt(scene, box.x + u * box.w, box.y + v * box.h)) hits++;
    }
    expect(hits).toBeGreaterThan(170);
  });
});

describe('artworks that the second edition draws differently', () => {
  const drawn = (id: string, over: Film, change: Partial<PosterDoc> = {}, params = {}) => {
    const base = doc({ format: { ...FORMATS.portrait, bleed: 0 }, ...change }, id);
    return compose({ ...base, art: { ...base.art, params: { [id]: params } } }, over, book);
  };
  const paths = (scene: Scene) =>
    flat(artOf(scene).nodes).flatMap((node) => (node.kind === 'path' ? [node] : []));

  it('takes Portholes to the edges only when they are large', () => {
    const large = drawn('portholes', film(48));
    const packed = drawn('portholes', film(48), {}, { arrange: 'packed' });
    expect(artOf(large).box.x).toBe(0);
    expect(artOf(packed).box.x).toBeGreaterThan(0);
    const own = compositionOf('portholes');
    expect(bleedsOf(own, undefined, 2)).toBe(true);
    expect(bleedsOf(own, undefined, 1)).toBe(false);
    expect(bleedsOf(own, { arrange: 'packed' }, 2)).toBe(false);
    expect(bleedsOf(compositionOf('barcode'), undefined, 1)).toBe(true);
  });

  it.each([3, 4, 8, 24])('keeps %s large Portholes apart in every format', (count) => {
    for (const format of Object.values(FORMATS)) {
      const scene = drawn('portholes', film(72), { format: { ...format, bleed: 0 } }, { count });
      const discs = scene.zones.flatMap((zone) => (zone.kind === 'ring' ? [zone] : []));
      expect(discs.length).toBeGreaterThan(1);
      discs.forEach((p, i) => {
        expect(p.outer).toBeGreaterThan(0);
        for (const q of discs.slice(i + 1)) {
          expect(Math.hypot(p.cx - q.cx, p.cy - q.cy)).toBeGreaterThanOrEqual(p.outer + q.outer);
        }
      });
    }
  });

  it('leaves no holes in the Halftone of a black film', () => {
    const black = film(24, {
      samples: film(24).samples.map((own) => ({
        ...(own as Frame),
        grid: (own as Frame).grid.map(() => 0),
      })) as Film['samples'],
    });
    const sizes = paths(drawn('dots', black)).map(({ d }) => bounds(d).right - bounds(d).left);
    expect(sizes.length).toBeGreaterThan(300);
    expect(Math.min(...sizes)).toBeGreaterThan(500 * 0.002);
  });

  it('turns Tiles by what is lighter than usual in this film', () => {
    // Every picture is lightest at the top left. Half of them are lighter than usual below.
    const lit = film(24, {
      samples: film(24).samples.map((own, i) => ({
        ...(own as Frame),
        grid: (own as Frame).grid.map((_, k) => {
          const [row, column] = [Math.floor(k / 48), Math.floor(k / 3) % 16];
          if (row < 4 && column < 8) return 220;
          return i % 2 && row > 4 && column > 7 ? 120 : 20;
        }),
      })) as Film['samples'],
    });
    const shapes = (turn: string) =>
      new Set(
        paths(drawn('tiles', lit, {}, { tiles: 24, turn })).map(({ d }) => {
          const { left, top } = bounds(d);
          const [, x, y] = /M(-?[\d.]+) (-?[\d.]+)/.exec(d) ?? [];
          return `${Math.round(Number(x) - left)} ${Math.round(Number(y) - top)}`;
        }),
      ).size;
    expect(shapes('frame')).toBe(1);
    expect(shapes('film')).toBeGreaterThan(1);
  });

  it('leaves moments without any range out of Exposure, unless there are no others', () => {
    const plain = (isPlain: (i: number) => boolean) =>
      film(20, {
        samples: film(20).samples.map((own, i) =>
          isPlain(i) ? { ...(own as Frame), light: { low: 0, mean: 0, high: 0 } } : own,
        ),
      });
    expect(
      paths(
        drawn(
          'exposure',
          plain((i) => i % 4 === 0),
        ),
      ),
    ).toHaveLength(15);
    expect(
      paths(
        drawn(
          'exposure',
          plain(() => true),
        ),
      ),
    ).toHaveLength(20);
  });

  it('spreads Constellation over the sheet, and survives a film of one color', () => {
    const scene = drawn('constellation', film(48));
    const { box } = artOf(scene);
    const middles = scene.zones.flatMap((zone) => (zone.kind === 'ring' ? [zone] : []));
    const reach = (of: number[]) => Math.max(...of) - Math.min(...of);
    expect(reach(middles.map(({ cx }) => cx))).toBeCloseTo(box.w * 0.88, 0);
    expect(reach(middles.map(({ cy }) => cy))).toBeCloseTo(box.h * 0.88, 0);
    const one = { ...film(1) };
    expect(JSON.stringify(drawn('constellation', one).layers)).not.toMatch(/NaN|null/);
  });
});

describe('films that show almost nothing', () => {
  const same = (over: Partial<Frame>) =>
    film(72, { samples: film(72).samples.map((own) => ({ ...(own as Frame), ...over })) });
  const one = film(72).samples[0] as Frame;
  const black: Partial<Frame> = {
    grid: one.grid.map(() => 0),
    profile: one.profile.map(() => [0, 0, 0] as const),
    palette: [{ rgb: [0, 0, 0], share: 1 }],
    ...{ average: [0, 0, 0], dominant: [0, 0, 0], vivid: [0, 0, 0] },
    ...{ highlight: [0, 0, 0], shadow: [0, 0, 0] },
    light: { low: 0, mean: 0, high: 0 },
    chroma: 0,
  };
  it.each(COMPOSITIONS.map(({ id }) => id))('%s draws a black film and one still picture', (id) => {
    for (const over of [same(black), same({ ...one })]) {
      for (const format of [FORMATS.portrait, FORMATS.landscape]) {
        const scene = compose(doc({ format }, id), over, book);
        expect(artOf(scene).nodes.length).toBeGreaterThan(0);
        expect(JSON.stringify(scene)).not.toMatch(/NaN|Infinity|null/);
      }
    }
  });
});

describe('compose', () => {
  it('is repeatable', () => {
    const input = [doc({}, 'modules'), film(40)] as const;
    expect(compose(...input, book)).toEqual(compose(...input, book));
  });

  it('refuses a film without samples', () => {
    expect(() => compose(doc(), film(0), book)).toThrow(RangeError);
  });

  it('shows a poster while samples are still missing, and offers none of them to the pointer', () => {
    const { samples, duration } = film(12);
    const half = samples.map((sample, i) => (i < 5 ? sample : null));
    for (const { id } of COMPOSITIONS) {
      const scene = compose(doc({}, id), { samples: half, duration }, book);
      expectSound(scene, 12);
      expect(
        scene.zones.every(({ index }) => index < 5),
        id,
      ).toBe(true);
      expectSound(compose(doc({}, id), { samples: half.map(() => null), duration }, book), 12);
    }
  });

  it('runs artwork at the edge on into the bleed, and only there', () => {
    const scene = compose(doc({ format: FORMATS.portrait }), film(10), book);
    expect(scene.bleed).toBeCloseTo((3 * scene.width) / 500, 5);
    const rects = artOf(scene).nodes.filter((node) => node.kind === 'rect');
    expect(rects[0]?.x).toBeCloseTo(-scene.bleed);
    expect(rects[0]?.y).toBeCloseTo(-scene.bleed);
    expect(artOf(scene).box.x).toBe(0);
    // The foot of the artwork is inside the sheet, so it ends where it ends.
    expect((rects[0]?.y ?? 0) + (rects[0]?.h ?? 0)).toBeCloseTo(artOf(scene).box.h);
  });

  it('finds the sample under the pointer, also when the artwork is turned', () => {
    const base = doc();
    const straight = compose(base, film(10), book);
    const zone = straight.zones[7] as Extract<Scene['zones'][number], { kind: 'box' }>;
    const point = [zone.x + zone.w / 2, zone.y + zone.h / 3] as const;
    expect(zoneAt(straight, ...point)?.index).toBe(7);
    const elements = base.elements.map((e) => (e.kind === 'art' ? { ...e, rotation: 30 } : e));
    const scene = compose({ ...base, elements }, film(10), book);
    const { box } = artOf(scene);
    const moved = turned(point, [box.x + box.w / 2, box.y + box.h / 2], 30);
    expect(zoneAt(scene, ...moved)?.index).toBe(7);
    expect(zoneAt(scene, -500, -500)).toBeNull();
  });

  it('keeps the order of the elements, and leaves hidden ones out', () => {
    const base = doc();
    const elements = [...base.elements]
      .reverse()
      .map((e) => (e.id === 'facts' ? { ...e, visible: false } : e));
    const ids = compose({ ...base, elements }, film(10), book).layers.map(({ id }) => id);
    expect(ids).toEqual(['title', 'art']);
  });

  it('draws every kind of element', () => {
    const base = doc();
    const common = { visible: true, locked: false, rotation: 0, opacity: 0.5 };
    const place = { x: 0.1, y: 0.1, w: 0.3, h: 0.2 };
    const more: Element[] = [
      { ...common, id: 'p', kind: 'picture', place, time: 9, focus: [0, 1], zoom: 2 },
      { ...common, id: 's', kind: 'swatches', place, direction: 'across', labels: true },
      { ...common, id: 's2', kind: 'swatches', place: null, direction: 'down', labels: false },
      ...(['rule', 'block', 'disc', 'frame'] as const).map(
        (figure): Element => ({
          ...{ ...common, id: figure, kind: 'figure', place, figure, color: 'ink', stroke: 0.01 },
        }),
      ),
      { ...common, id: 'free', kind: 'text', place, source: 'free', text: 'A film', style: {} },
    ];
    const scene = compose({ ...base, elements: [...base.elements, ...more] }, film(10), book);
    expectSound(scene, 10);
    expect(scene.layers.filter(({ opacity }) => opacity === 0.5)).toHaveLength(more.length);
    expect(scene.layers.every(({ nodes }) => nodes.length > 0)).toBe(true);
  });
});

describe('layout schemes', () => {
  const fields = {
    ...defaultDoc().fields,
    ...{ title: 'Low Light Ferry', originalTitle: 'Die Fähre im letzten Licht' },
    ...{ subtitle: 'A crossing', director: 'Ada Example', cinematographer: 'Bo Example' },
    ...{ year: '1974', runtime: '96 min', country: 'Norway' },
    ...{ credits: 'With Cleo Example, Dan Example and Eve Example\nMusic by Finn Example' },
    ...{ notes: 'Shot on 16 mm film between two winters.' },
  };
  const titles = {
    none: '',
    short: 'Up',
    usual: 'Low Light Ferry',
    long: 'The Assassination of Richard Nixon by the Coward Robert Ford in the Year of Living',
    word: 'Donaudampfschifffahrtsgesellschaft',
    lines: 'Low\nLight\nFerry',
  };
  const editions = SCHEMES.flatMap(({ id, before }) =>
    before ? [[id, 1] as const, [id, 2] as const] : [[id, 2] as const],
  );
  for (const [id, edition] of editions) {
    it(`${id} of edition ${edition} keeps text on the sheet, off the picture and off other text`, () => {
      for (const [shape, format] of Object.entries(FORMATS)) {
        for (const [length, title] of Object.entries(titles)) {
          for (const all of [true, false]) {
            const base = doc({ format, edition }, 'contact');
            const scene = compose(
              {
                ...base,
                layout: { ...base.layout, scheme: id, facts: all ? 'full' : 'short' },
                fields: all ? { ...fields, title } : { ...defaultDoc().fields, title },
              },
              film(24),
              book,
            );
            const name = `${shape} ${length} ${all ? 'full' : 'empty'}`;
            expectSound(scene, 24);
            const art = artOf(scene).box;
            expect(Math.min(art.w, art.h), `${name}: art`).toBeGreaterThan(scene.width * 0.06);
            const inks = scene.layers
              .filter((layer) => layer.id !== 'art' && layer.id !== 'card')
              .map((layer) => ({
                id: layer.id,
                ...bounds(layer.nodes.map((node) => ('d' in node ? node.d : '')).join('')),
              }));
            if (id !== 'bare') expect(inks.length, name).toBeGreaterThan(0);
            inks.forEach((ink, i) => {
              const what = `${name}: ${ink.id}`;
              expect(ink.left, what).toBeGreaterThanOrEqual(0);
              expect(ink.top, what).toBeGreaterThanOrEqual(0);
              expect(ink.right, what).toBeLessThanOrEqual(scene.width);
              expect(ink.bottom, what).toBeLessThanOrEqual(scene.height);
              if (id !== 'plate') {
                const isOff =
                  ink.right <= art.x + 1 ||
                  ink.left >= art.x + art.w - 1 ||
                  ink.bottom <= art.y + 1 ||
                  ink.top >= art.y + art.h - 1;
                expect(isOff, `${what} is on the picture`).toBe(true);
              }
              for (const other of inks.slice(i + 1)) {
                const isApart =
                  ink.right <= other.left ||
                  other.right <= ink.left ||
                  ink.bottom <= other.top + 1 ||
                  other.bottom <= ink.top + 1;
                expect(isApart, `${what} and ${other.id}`).toBe(true);
              }
            });
          }
        }
      }
    });
  }

  for (const { id } of SCHEMES) {
    it(`${id} keeps everything else where it is when the title is moved a little`, () => {
      const base = doc({ layout: { ...doc().layout, scheme: id } });
      const before = compose(base, film(24), book);
      const layer = before.layers.find((l) => l.id === 'title');
      if (!layer) return expect(id).toBe('bare');
      // What the editor does with an arrow key: the text keeps its size, its side and its turn.
      const { width, height } = before;
      const { x, y, w, h } = layer.box;
      const place = { x: (x + 3) / width, y: y / height, w: w / width, h: h / height };
      const { size, align = 'left', turn = 'none' } = layer;
      const style = { size: Number(size?.toFixed(5)), align, turn };
      const elements = base.elements.map((e) =>
        e.id === 'title' ? ({ ...e, place, style } as Element) : e,
      );
      const after = compose({ ...base, elements }, film(24), book);
      for (const own of before.layers.filter((l) => l.id !== 'title')) {
        const now = after.layers.find((l) => l.id === own.id);
        for (const side of ['x', 'y', 'w', 'h'] as const) {
          expect(now?.box[side], `${own.id} ${side}`).toBeCloseTo(own.box[side], 0);
        }
      }
      // And it breaks into the same lines.
      expect(after.layers.find((l) => l.id === 'title')?.nodes).toHaveLength(layer.nodes.length);
    });
  }

  it('sets nothing smaller than 6.5 points on paper, however much there is to say', () => {
    for (const [width, height] of [
      [210, 297],
      [148, 210],
      [420, 148],
    ] as const) {
      const format = { width, height, unit: 'mm', dpi: 300, bleed: 0 } as const;
      for (const { id } of SCHEMES) {
        const base = doc({ format, fields });
        const layout = { ...base.layout, scheme: id, facts: 'full' as const };
        const scene = compose({ ...base, layout }, film(24), book);
        for (const layer of scene.layers) {
          if (layer.size === undefined || layer.id === 'title') continue;
          const points = (layer.size * Math.min(width, height) * 72) / 25.4;
          expect(points, `${id} ${layer.id}`).toBeGreaterThan(6.49);
        }
      }
    }
  });

  it('sets people larger than what was measured, which is quiet', () => {
    const base = doc({ fields });
    const scene = compose(base, film(24), book);
    const [facts, director] = ['facts', 'director'].map((id) =>
      scene.layers.find((layer) => layer.id === id),
    );
    expect((director?.size ?? 0) / (facts?.size ?? 1)).toBeGreaterThan(1.7);
    const fills = (facts?.nodes ?? []).map((node) => ('fill' in node ? node.fill : ''));
    expect(new Set(fills)).toEqual(new Set([scene.quiet]));
  });

  it('does not give a title more room that was made larger after it was moved', () => {
    const at = (size: number) => {
      const base = doc();
      const place = { x: 0.1, y: 0.3, w: 0.8, h: 0.5 };
      const elements = base.elements.map((e) =>
        e.id === 'title' ? ({ ...e, place, style: { size } } as Element) : e,
      );
      return artOf(compose({ ...base, elements }, film(24), book)).box;
    };
    expect(at(0.6)).toEqual(at(1.2));
  });

  it('leaves an element where it was put by hand, whatever the layout does', () => {
    const base = doc();
    const place = { x: 0.5, y: 0.1, w: 0.4, h: 0.1 };
    const elements = base.elements.map((e) => (e.id === 'title' ? { ...e, place } : e));
    const boxes = SCHEMES.map(({ id }) => {
      const scene = compose(
        { ...base, elements, layout: { ...base.layout, scheme: id } },
        film(9),
        book,
      );
      return scene.layers.find((layer) => layer.id === 'title')?.box;
    });
    expect(boxes[0]?.x).toBeCloseTo(0.5 * 2143, 0);
    expect(new Set(boxes.map((box) => JSON.stringify(box))).size).toBe(1);
  });
});

describe('letters that only the system has', () => {
  const written = (over: Partial<PosterDoc>, composition: string) =>
    compose(
      { ...doc(over, composition), fields: { ...doc().fields, title: '夜の港' } },
      film(24),
      book,
    );
  const titleOf = (scene: Scene) => scene.layers.find(({ id }) => id === 'title');

  it('are set by the layout where the artwork would have cut a window from them', () => {
    const scene = written({}, 'lettering');
    expect(titleOf(scene)?.nodes.map((node) => node.kind)).toContain('text');
    expect(flat(artOf(scene).nodes).filter(({ kind }) => kind === 'rect').length).toBe(24);
    // Other titles are the artwork, and are not set twice.
    expect(titleOf(compose(doc({}, 'lettering'), film(24), book))).toBeUndefined();
  });

  it('stand where a title does, inside the same box', () => {
    for (const turn of ['up', 'down'] as const) {
      const elements = doc().elements.map((e) =>
        e.id === 'title'
          ? ({ ...e, style: { turn }, place: { x: 0.1, y: 0.1, w: 0.2, h: 0.7 } } as Element)
          : e,
      );
      const scene = written({ elements }, 'barcode');
      const { box, nodes = [] } = titleOf(scene) as Scene['layers'][number];
      const texts = nodes.filter((node) => node.kind === 'text');
      expect(texts.length).toBeGreaterThan(0);
      for (const { x, y, width, turn: own } of texts) {
        expect(own).toBe(turn);
        const end = turn === 'up' ? y - width : y + width;
        expect(x).toBeGreaterThanOrEqual(box.x - 1);
        expect(x).toBeLessThanOrEqual(box.x + box.w + 1);
        for (const at of [y, end]) {
          expect(at).toBeGreaterThanOrEqual(box.y - 1);
          expect(at).toBeLessThanOrEqual(box.y + box.h + 1);
        }
      }
      const angle = turn === 'up' ? -90 : 90;
      expect(sceneToSvg(scene, { title: 'x' })).toContain(`transform="rotate(${angle} `);
    }
  });
});

describe('text', () => {
  const style = { ...defaultDoc().type.display, align: 'left', wrap: true } as const;
  const room = { w: 1000, h: 400, size: 5000, fits: true };

  it('makes a title as large as its box allows', () => {
    const block = setBlock('Low Light Ferry', style, room, book);
    expect(block?.overflows).toBe(false);
    const { width = 0, height = 0, size = 0 } = block ?? {};
    expect(Math.max(width / room.w, height / room.h)).toBeGreaterThan(0.97);
    expect(size).toBeGreaterThan(130);
  });
  it('never breaks a word, and says when one is too long', () => {
    const block = setBlock(
      'Donaudampfschifffahrt',
      style,
      { ...room, size: 300, fits: false },
      book,
    );
    expect(block?.lines).toHaveLength(1);
    expect(block?.overflows).toBe(true);
  });
  it('keeps the line breaks that were typed, and collapses other space', () => {
    expect(cleanText('  Low \t Light\n Ferry\u0007 \n')).toBe('Low Light\nFerry');
    expect(
      setBlock('Low\nLight', style, { ...room, size: 20, fits: false }, book)?.lines,
    ).toHaveLength(2);
    expect(setBlock(' \n ', style, room, book)).toBeNull();
  });
  it('lets an element override its voice, without the axes of another font', () => {
    const type = { ...defaultDoc().type, text: { ...defaultDoc().type.text, axes: { wdth: 80 } } };
    const element = defaultDoc().elements.find(({ id }) => id === 'director') as TextElement;
    expect(styleOf(element, type).axes).toEqual({ wdth: 80 });
    const own = { ...element, style: { font: 'syne', weight: 800 } };
    expect(styleOf(own, type)).toMatchObject({ font: 'syne', weight: 800, axes: {} });
  });
});

describe('palette', () => {
  const frames = film(48).samples as Frame[];
  it('gives as many colors as asked for, or fewer if they look alike', () => {
    expect(filmPalette(frames, { ...DEFAULT_PALETTE, size: 5 })).toHaveLength(5);
    expect(filmPalette(frames, { ...DEFAULT_PALETTE, size: 12, merge: 0.3 }).length).toBeLessThan(
      4,
    );
    const shares = filmPalette(frames, DEFAULT_PALETTE).reduce((sum, { share }) => sum + share, 0);
    expect(shares).toBeCloseTo(1, 1);
  });
  it('keeps locked colors where they are while the others change', () => {
    const fixed = [null, '#ff0044', null];
    const [first, second] = [0, 5].map((variant) =>
      filmPalette(frames, { ...DEFAULT_PALETTE, size: 4, fixed, variant }),
    );
    expect(first?.[1]).toMatchObject({ hex: '#ff0044', isFixed: true });
    expect(second?.[1]?.hex).toBe('#ff0044');
    expect(first).toHaveLength(4);
  });
  it('sorts by light, share and time', () => {
    const light = filmPalette(frames, { ...DEFAULT_PALETTE, order: 'light' }).map((c) => c.lab[0]);
    expect(light).toEqual(light.toSorted((a, b) => b - a));
    const sum = (lightWeight: number) => {
      const found = filmPalette(frames, { ...DEFAULT_PALETTE, size: 4, lightWeight });
      // Shares stay parts of the film, however much its light areas count.
      expect(found.reduce((all, c) => all + c.share, 0)).toBeCloseTo(1, 5);
      return found.reduce((all, c) => all + c.lab[0], 0);
    };
    expect(sum(1)).toBeGreaterThan(sum(-1));
    const share = filmPalette(frames, { ...DEFAULT_PALETTE, order: 'share' }).map((c) => c.share);
    expect(share).toEqual(share.toSorted((a, b) => b - a));
  });
  it('leaves colors alone without settings, and keeps the hue with them', () => {
    const blue: Rgb = [20, 40, 220];
    expect(adjust(blue, DEFAULT_PALETTE)).toBe(toHex(blue));
    const [, a, b] = toLab(blue);
    const [, a2, b2] = intoGamut([0.75, a * 1.5, b * 1.5]);
    expect(Math.atan2(b2, a2)).toBeCloseTo(Math.atan2(b, a), 5);
    expect(Math.hypot(a2, b2)).toBeLessThan(Math.hypot(a, b) * 1.5);
  });
  it('mixes papers from the film', () => {
    expect(paperHex('#123456', frames)).toBe('#123456');
    expect(paperHex('film-dark', frames)).not.toBe(paperHex('film-light', frames));
    expect(paperHex('film-light', [])).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('sceneToSvg', () => {
  const svg = (over: Partial<PosterDoc> = {}, composition = 'barcode', options = {}) =>
    sceneToSvg(compose(doc(over, composition), film(20), book), { title: 'A & B <c>', ...options });

  it('is safe to open anywhere', () => {
    for (const { id } of COMPOSITIONS) {
      const text = svg({}, id);
      expect(text, id).toContain('<title>A &amp; B &lt;c&gt;</title>');
      expect(text, id).not.toMatch(/<script|<foreignObject|javascript:|href="(?!#|data:image)/i);
      expect(text, id).not.toMatch(/NaN|undefined|Infinity/);
    }
  });
  it('writes a picture once, however often it is shown', () => {
    const text = svg({}, 'mosaic');
    expect(text.match(/<image /g)?.length).toBeLessThanOrEqual(20);
    expect(text.match(/<use /g)?.length).toBeGreaterThan(100);
  });
  it('can carry the bleed, a size and no paper', () => {
    const size = { width: '506mm', height: '706mm' };
    const text = svg({ format: FORMATS.portrait }, 'barcode', {
      size,
      withBleed: true,
      isTransparent: true,
    });
    expect(text).toContain('width="506mm" height="706mm" viewBox="-12.86 -12.86');
    expect(text).not.toContain('#f4f3ee');
  });
});
