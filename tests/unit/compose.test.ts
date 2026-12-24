import { describe, expect, it } from 'vitest';
import { contrast, parseHex, type Rgb, toHex } from '../../src/core/color.ts';
import {
  composePoster,
  FILM_DARK,
  FILM_LIGHT,
  gridColumns,
  type Layout,
  LONGEST_SIDE,
  type PosterInput,
  paperHex,
  posterFacts,
  posterSize,
  type RatioId,
  usesMethod,
} from '../../src/core/compose.ts';
import { type Scene, type Shape, zoneAt } from '../../src/core/scene.ts';
import { exportName, sceneToSvg } from '../../src/core/svg.ts';
import { cleanTitle, fitTitle, inkFor, titleFromFile } from '../../src/core/type.ts';
import { frame, frames, measure } from './support.ts';

const input = (over: Partial<PosterInput> = {}): PosterInput => ({
  samples: frames(72),
  duration: 96,
  method: 'average',
  synthetic: true,
  title: 'Low Light Ferry',
  layout: 'barcode',
  ratio: '4:3',
  background: '#f4f3ee',
  ...over,
});
const LAYOUTS: Layout[] = [
  'barcode',
  'rows',
  'horizon',
  'rings',
  'strata',
  'scenes',
  'squares',
  'grid',
  'contact',
  'palette',
];
const RATIOS: RatioId[] = ['2:3', '3:4', '1:1', '4:3', '16:9'];
const LONG_TITLE = 'The Extraordinarily Long Passage of the Night Ferry to Skye!';

/** The corners of a shape. Curves stay inside the box of their control points. */
function bounds(shape: Shape) {
  if (shape.kind !== 'path') {
    return { x: shape.x, y: shape.y, right: shape.x + shape.w, bottom: shape.y + shape.h };
  }
  const arc = /^M(\S+) (\S+)A(\S+)/.exec(shape.d);
  if (arc) {
    const [left, cy, r] = arc.slice(1).map(Number) as [number, number, number];
    return { x: left, y: cy - r, right: left + 2 * r, bottom: cy + r };
  }
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [, command, rest] of shape.d.matchAll(/([MHVC])([^MHVCZ]*)/g)) {
    const values = (rest as string).trim().split(' ').map(Number);
    if (command === 'H') xs.push(...values);
    else if (command === 'V') ys.push(...values);
    else values.forEach((v, i) => void (i % 2 ? ys : xs).push(v));
  }
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  };
}

const fills = (scene: Scene) =>
  scene.shapes.map((shape) => (shape.kind === 'image' ? shape.href : shape.fill));

describe('composePoster', () => {
  it.each(RATIOS)('sizes %s to 3000 px on the longest side', (ratio) => {
    const { width, height } = posterSize(ratio);
    const [w, h] = ratio.split(':').map(Number) as [number, number];
    expect(Math.max(width, height)).toBe(LONGEST_SIDE);
    expect(width / height).toBeCloseTo(w / h, 2);
  });

  const cases = LAYOUTS.flatMap((layout) =>
    RATIOS.flatMap((ratio) => [24, 72, 120].map((n) => [layout, ratio, n] as const)),
  );
  it.each(cases)('%s %s with %i samples is whole and stays in bounds', (layout, ratio, n) => {
    const scene = composePoster(input({ layout, ratio, samples: frames(n) }), measure);
    expect(scene.shapes.length).toBeGreaterThan(0);
    for (const shape of scene.shapes) {
      const box = bounds(shape);
      expect(Object.values(box).every(Number.isFinite)).toBe(true);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(scene.width);
      expect(box.bottom).toBeLessThanOrEqual(scene.height);
      if (shape.kind !== 'path') {
        expect([shape.x, shape.y, shape.w, shape.h].every(Number.isInteger)).toBe(true);
        expect(Math.min(shape.w, shape.h)).toBeGreaterThanOrEqual(0);
      }
    }
    // Every sample can be pointed at, exactly once.
    const indices = scene.zones.map((zone) => zone.index).sort((a, b) => a - b);
    expect(indices).toEqual([...Array(n).keys()]);
    for (const zone of scene.zones) {
      const [x, y] =
        zone.kind === 'box'
          ? [zone.x + zone.w / 2, zone.y + zone.h / 2]
          : [zone.cx + (zone.inner + zone.outer) / 2, zone.cy];
      expect(zoneAt(scene, x, y)?.index).toBe(zone.index);
    }
  });

  it.each(LAYOUTS.flatMap((l) => RATIOS.map((r) => [l, r] as const)))(
    '%s %s keeps all text clear of the artwork, the edges and itself',
    (layout, ratio) => {
      for (const title of [
        'Low Light Ferry',
        'Caminandes: Gran Dillama',
        LONG_TITLE,
        'W'.repeat(60),
      ]) {
        const scene = composePoster(input({ layout, ratio, title }), measure);
        const boxes = scene.texts.map((t) => ({
          x: t.x,
          y: t.y - t.size * 0.7,
          right: t.x + measure(t.text, t.font, t.size),
          bottom: t.y + t.size * 0.2,
        }));
        // A title may stand in the corner beside a disc, so discs are tested as circles.
        const discs = scene.zones.flatMap((z) => (z.kind === 'ring' ? [z] : []));
        const art = discs.length > 0 ? [] : scene.shapes.map(bounds);
        for (const [i, box] of boxes.entries()) {
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(scene.width);
          expect(box.bottom).toBeLessThanOrEqual(scene.height);
          const overlaps = (o: typeof box) =>
            box.x < o.right && o.x < box.right && box.y < o.bottom && o.y < box.bottom;
          expect(art.some(overlaps), scene.texts[i]?.text).toBe(false);
          for (const { cx, cy, outer } of discs) {
            const [dx, dy] = [
              Math.max(box.x - cx, 0, cx - box.right),
              Math.max(box.y - cy, 0, cy - box.bottom),
            ];
            expect(Math.hypot(dx, dy), scene.texts[i]?.text).toBeGreaterThan(outer);
          }
          expect(boxes.slice(i + 1).some(overlaps), scene.texts[i]?.text).toBe(false);
        }
      }
    },
  );

  it('prints the chosen reading of every sample, in order', () => {
    const samples = frames(72);
    for (const method of ['average', 'dominant', 'vivid'] as const) {
      const wanted = samples.map((f) => toHex(f[method]));
      for (const layout of LAYOUTS.filter(usesMethod)) {
        const drawn = fills(composePoster(input({ layout, method, samples }), measure));
        // Rings are painted from the rim inwards, each over the last.
        expect(layout === 'rings' ? drawn.reverse() : drawn).toEqual(wanted);
      }
    }
  });

  it('ignores the reading in layouts that use whole palettes', () => {
    for (const layout of LAYOUTS.filter((l) => !usesMethod(l))) {
      const [a, b] = (['average', 'vivid'] as const).map((method) =>
        composePoster(input({ layout, method }), measure),
      );
      expect(a).toEqual(b);
    }
  });

  it('fills the width without gaps in a barcode and the height in rows', () => {
    const barcode = composePoster(input({ samples: frames(84) }), measure);
    let edge = 0;
    for (const zone of barcode.zones) {
      if (zone.kind !== 'box') throw new Error('Expected stripes');
      expect(zone.x).toBe(edge);
      edge += zone.w;
    }
    expect(edge).toBe(barcode.width);
    const rows = composePoster(input({ layout: 'rows', ratio: '16:9' }), measure);
    expect(rows.zones.reduce((sum, z) => sum + (z.kind === 'box' ? z.h : 0), 0)).toBe(rows.height);
  });

  it('gives every color in Squares the area it has in the frame', () => {
    const palette = [0.5, 0.3, 0.2].map((share, i) => ({
      rgb: [i * 80, 10, 10] as const,
      share,
    }));
    const samples = Array.from({ length: 24 }, (_, i) => frame(i, { palette }));
    const { shapes } = composePoster(input({ layout: 'squares', samples }), measure);
    const [outer, middle, inner] = shapes.map((s) => (s.kind === 'rect' ? s.w * s.h : 0));
    const whole = outer as number;
    expect(((outer as number) - (middle as number)) / whole).toBeCloseTo(0.5, 1);
    expect(((middle as number) - (inner as number)) / whole).toBeCloseTo(0.3, 1);
  });

  it('shares out the area in Squares among the four colors it draws', () => {
    const shares = [0.3, 0.2, 0.15, 0.15, 0.1, 0.1];
    const palette = shares.map((share, i) => ({ rgb: [i * 40, 10, 10] as const, share }));
    const samples = Array.from({ length: 24 }, (_, i) => frame(i, { palette }));
    const { shapes } = composePoster(input({ layout: 'squares', samples }), measure);
    const areas = shapes.slice(0, 4).map((s) => (s.kind === 'rect' ? s.w * s.h : 0));
    areas.forEach((area, i) => {
      const visible = (area - (areas[i + 1] ?? 0)) / (areas[0] as number);
      expect(visible).toBeCloseTo((shares[i] as number) / 0.8, 1.7);
    });
    expect(posterFacts(input({ layout: 'squares' }))[2]).toMatch(/four/);
  });

  it('draws no hairlines in Squares', () => {
    const palette = [0.6, 0.38, 0.015, 0.005].map((share, i) => ({
      rgb: [i * 60, 90, 200 - i * 60] as Rgb,
      share,
    }));
    const samples = frames(120).map((f) => ({ ...f, palette }));
    const { shapes, zones } = composePoster(
      input({ samples, layout: 'squares', ratio: '16:9' }),
      measure,
    );
    expect(shapes).toHaveLength(zones.length * 2);
  });

  it('runs a Grid to three edges without gutters', () => {
    for (const ratio of RATIOS) {
      const { zones, width } = composePoster(input({ layout: 'grid', ratio }), measure);
      const boxes = zones.flatMap((z) => (z.kind === 'box' ? [z] : []));
      const bottom = Math.max(...boxes.map((b) => b.y + b.h));
      expect(Math.min(...boxes.map((b) => b.x + b.y))).toBe(0);
      expect(boxes.reduce((sum, b) => sum + b.w * b.h, 0)).toBe(width * bottom);
    }
  });

  it.each([9 / 16, 1, 4 / 3, 16 / 9, 2.39])(
    'fills all four margins with pictures of %f',
    (aspect) => {
      for (const ratio of RATIOS) {
        for (const n of [24, 36, 60, 72, 96, 120]) {
          const samples = Array.from({ length: n }, (_, i) => frame(i, { aspect }));
          const scene = composePoster(input({ layout: 'contact', ratio, samples }), measure);
          const boxes = scene.shapes.map(bounds);
          const margin = Math.round(Math.min(scene.width, scene.height) * 0.05);
          const credits = scene.texts.map((t) => t.y - t.size * 0.69);
          expect(Math.min(...boxes.map((b) => b.x))).toBe(margin);
          expect(Math.min(...boxes.map((b) => b.y))).toBe(margin);
          expect(Math.max(...boxes.map((b) => b.right))).toBe(scene.width - margin);
          const bottom = Math.max(...boxes.map((b) => b.bottom));
          expect(Math.min(...credits) - bottom).toBeLessThan(margin);
          for (const shape of scene.shapes) {
            if (shape.kind !== 'image') throw new Error('Expected pictures');
            expect(Math.abs(Math.log(shape.w / shape.h / aspect))).toBeLessThan(Math.log(1.33));
          }
          const rows = [...new Set(boxes.map((b) => b.y))].sort((a, b) => a - b);
          const [{ y, bottom: end }] = boxes as [ReturnType<typeof bounds>];
          const gap = (rows[1] as number) - (rows[0] as number) - (end - y);
          expect(gap / (end - y), `${ratio} ${n}`).toBeLessThan(0.8);
        }
      }
    },
  );

  it('covers the sheet with Strata from edge to edge, with its points on their zones', () => {
    const scene = composePoster(input({ layout: 'strata', samples: frames(120) }), measure);
    const paths = scene.shapes.flatMap((s) => (s.kind === 'path' ? [s.d] : []));
    // One clean edge below, where a strip of paper cuts off all the layers together.
    const art = Math.max(...scene.zones.map((z) => (z.kind === 'box' ? z.y + z.h : 0)));
    const strip = scene.shapes.at(-1);
    expect(strip).toMatchObject({ kind: 'rect', x: 0, y: art, w: scene.width, fill: '#f4f3ee' });
    for (const shape of scene.shapes.slice(0, -1)) {
      expect(bounds(shape).bottom).toBeGreaterThan(art);
      expect(bounds(shape).bottom).toBeLessThan(art + (strip?.kind === 'rect' ? strip.h : 0));
    }
    // The top layer is a plain sheet: nothing of the paper can show above it.
    const [top] = paths as [string, ...string[]];
    const heights = [...top.matchAll(/C\S+ (\S+) \S+ (\S+) \S+ (\S+?)(?=[CV])/g)];
    expect(heights).toHaveLength(121);
    expect(heights.flatMap((m) => m.slice(1)).every((y) => y === '0')).toBe(true);
    for (const d of paths) {
      const points = [...d.matchAll(/C\S+ \S+ \S+ \S+ (\S+) /g)].map((m) => Number(m[1]));
      expect(d.startsWith('M0 ')).toBe(true);
      expect(points.at(-1)).toBe(scene.width);
      points.slice(0, -1).forEach((x, i) => {
        expect(zoneAt(scene, x, 10)?.index).toBe(i);
      });
    }
  });

  it('turns single frames in Strata into slopes', () => {
    const [red, blue] = [[200, 30, 30] as const, [30, 60, 200] as const];
    const samples = Array.from({ length: 120 }, (_, i) =>
      frame(i, { palette: [{ rgb: i === 60 ? red : blue, share: 1 }] }),
    );
    const scene = composePoster(input({ layout: 'strata', samples }), measure);
    const boxes = scene.shapes.slice(0, -1).map(bounds);
    const layer = Math.max(...boxes.map((b) => b.bottom - b.y));
    const peak = scene.shapes[1]?.kind === 'path' ? scene.shapes[1].d : '';
    const ys = [...peak.matchAll(/C\S+ \S+ \S+ \S+ \S+ (\S+?)(?=[CV])/g)].map((m) => Number(m[1]));
    const lift = Math.max(...ys) - Math.min(...ys);
    expect(lift).toBeGreaterThan(layer * 0.05);
    expect(lift).toBeLessThan(layer * 0.25);
  });

  it('draws no slivers in Scenes: neither short scenes nor stray colors', () => {
    const palette = (main: Rgb) => [
      { rgb: main, share: 0.97 },
      { rgb: [250, 20, 200] as const, share: 0.03 },
    ];
    const flat = (rgb: Rgb) => ({ average: rgb, dominant: rgb, palette: palette(rgb) });
    const cuts: Rgb[] = [
      [240, 240, 240],
      [10, 10, 10],
      [200, 30, 30],
    ];
    const samples = Array.from({ length: 72 }, (_, i) => frame(i, flat(cuts[i] ?? [30, 60, 200])));
    const { shapes, width } = composePoster(input({ layout: 'scenes', samples }), measure);
    for (const shape of shapes) {
      if (shape.kind !== 'rect') throw new Error('Expected blocks');
      expect(shape.w).toBeGreaterThan(width * 0.03);
      expect(shape.fill).not.toBe('#fa14c8');
    }
  });

  it('sets the caption beside the art only where a title has room there', () => {
    const isBeside = (over: Partial<PosterInput>) => {
      const scene = composePoster(input(over), measure);
      const boxes = scene.shapes.map(bounds);
      const left = Math.min(...boxes.map((b) => b.x));
      return left > 2 * (scene.width - Math.max(...boxes.map((b) => b.right)));
    };
    expect(isBeside({ layout: 'rows', ratio: '16:9' })).toBe(true);
    expect(isBeside({ layout: 'rows', ratio: '4:3' })).toBe(false);
    expect(isBeside({ layout: 'rows', ratio: '1:1' })).toBe(false);
    expect(isBeside({ layout: 'rings', ratio: '4:3' })).toBe(true);
    for (const layout of ['rows', 'rings'] as const) {
      expect(isBeside({ layout, ratio: '16:9', title: '' })).toBe(false);
    }
    // One word too long for the column at any readable size.
    const title = 'Supercalifragilisticexpialidocious';
    expect(isBeside({ layout: 'rows', ratio: '16:9', title })).toBe(false);
  });

  it('starts the ink of every title line at the margin', () => {
    const margin = Math.round(2250 * 0.05);
    for (const layout of ['barcode', 'rings'] as const) {
      const { texts } = composePoster(input({ layout, title: 'Blue Low Tide' }), measure);
      const titles = texts.filter((t) => t.font === 'title');
      expect(titles.length).toBeGreaterThan(0);
      for (const t of titles) {
        expect(t.x + measure.bearing(t.text, 'title', t.size)).toBeCloseTo(margin, 5);
      }
      expect(titles[0]?.x).toBeLessThan(margin);
    }
  });

  it('names both parts of a Palette in its credit', () => {
    expect(posterFacts(input({ layout: 'palette' }))[2]).toMatch(/Main colors.*average/);
  });

  it('draws Scenes as wide as they are long', () => {
    const flat = (rgb: Rgb) => ({ average: rgb, dominant: rgb, palette: [{ rgb, share: 1 }] });
    const samples = Array.from({ length: 72 }, (_, i) =>
      frame(i, flat(i < 18 ? [200, 30, 30] : [30, 60, 200])),
    );
    const { shapes } = composePoster(input({ layout: 'scenes', samples }), measure);
    const red = shapes.filter((s) => s.kind === 'rect' && s.fill === '#c81e1e');
    const width = red.reduce((sum, s) => sum + (s.kind === 'rect' ? s.w : 0), 0);
    const all = shapes.reduce((sum, s) => sum + (s.kind === 'rect' ? s.w : 0), 0);
    expect(width / all).toBeCloseTo(0.25, 2);
  });

  it('labels the palette with shares that add up', () => {
    const { texts } = composePoster(input({ layout: 'palette' }), measure);
    const shares = texts
      .filter((t) => /^[\d.]+%$/.test(t.text))
      .map((t) => Number.parseFloat(t.text));
    expect(shares.length).toBeGreaterThan(1);
    expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(100, -0.5);
    expect(texts.filter((t) => /^#[0-9a-f]{6}$/.test(t.text))).toHaveLength(shares.length);
  });

  it('reads a grid left to right, then down', () => {
    const { zones } = composePoster(input({ layout: 'grid' }), measure);
    const [first, second, last] = [zones[0], zones[1], zones.at(-1)];
    if (first?.kind !== 'box' || second?.kind !== 'box' || last?.kind !== 'box') throw new Error();
    expect(second.y).toBe(first.y);
    expect(second.x).toBeGreaterThan(first.x);
    expect(last.y).toBeGreaterThan(first.y);
    expect(72 % gridColumns({ x: 0, y: 0, w: 300, h: 200 }, 72)).toBe(0);
  });

  it.each(LAYOUTS)('draws %s from the samples read so far', (layout) => {
    const some = frames(72).map((f, i) => (i < 10 ? f : null));
    const scene = composePoster(input({ layout, samples: some }), measure);
    expect(scene.zones.map((z) => z.index).sort((a, b) => a - b)).toEqual([...Array(10).keys()]);
    const none = composePoster(input({ layout, samples: some.map(() => null) }), measure);
    expect(none.shapes).toEqual([]);
  });

  it('keeps finished samples in place while others are read', () => {
    const full = composePoster(input(), measure);
    const some = frames(72).map((f, i) => (i < 10 ? f : null));
    const partial = composePoster(input({ samples: some }), measure);
    expect(partial.shapes).toEqual(full.shapes.slice(0, 10));
  });

  it('omits an empty title and is deterministic', () => {
    for (const layout of LAYOUTS) {
      const scene = composePoster(input({ layout, title: '   ' }), measure);
      expect(scene.texts.every((t) => t.font === 'credits')).toBe(true);
      expect(composePoster(input({ layout }), measure)).toEqual(
        composePoster(input({ layout }), measure),
      );
    }
    expect(() => composePoster(input({ samples: [] }), measure)).toThrow(RangeError);
  });

  it('prints the real distance between samples when a picture starts late', () => {
    const samples = Array.from({ length: 24 }, (_, i) => frame(i, { time: 30 + i * 0.25 }));
    expect(posterFacts(input({ samples, duration: 36 }))[1]).toBe('24 samples, one every 0.25 s');
  });

  it('never rounds the distance between samples away', () => {
    const facts = (duration: number, count: number) => {
      const samples = frames(count).map((f, i) => ({ ...f, time: ((i + 0.5) * duration) / count }));
      return posterFacts(input({ samples, duration }))[1];
    };
    expect(facts(0.36, 72)).toBe('72 samples, one every 0.005 s');
    expect(facts(0.9, 72)).toBe('72 samples, one every 0.013 s');
    expect(facts(96, 72)).toBe('72 samples, one every 1.33 s');
    expect(facts(3600, 72)).toBe('72 samples, one every 50.0 s');
  });

  it('describes the colors truthfully and labels only the demo as synthetic', () => {
    const text = (over: Partial<PosterInput>) => posterFacts(input(over)).join(' ');
    expect(text({ method: 'average' })).toMatch(/Average/);
    expect(text({ method: 'average' })).not.toMatch(/Dominant|vivid/i);
    expect(text({ method: 'dominant' })).not.toMatch(/Average/);
    expect(text({ method: 'vivid' })).toMatch(/vivid/);
    expect(text({ layout: 'strata', method: 'dominant' })).not.toMatch(/Dominant/);
    expect(text({ synthetic: true })).toMatch(/Synthetic demo/);
    expect(text({ synthetic: false })).not.toMatch(/Synthetic/);
    expect(text({ duration: 726.4 })).toMatch(/Running time 12:06 /);
    expect(text({ duration: 5.25 })).toMatch(/Running time 0:05\.2 /);
  });

  it('points at nothing between and outside the samples', () => {
    const scene = composePoster(input(), measure);
    expect(zoneAt(scene, 10, scene.height - 1)).toBeNull();
    const rings = composePoster(input({ layout: 'rings' }), measure);
    expect(zoneAt(rings, 1, 1)).toBeNull();
  });
});

describe('paper', () => {
  it('mixes light and dark papers from the film, and passes other colors through', () => {
    const blue = frames(24).map((f) => ({
      ...f,
      palette: [{ rgb: [20, 60, 200] as const, share: 1 }],
    }));
    const light = parseHex(paperHex(FILM_LIGHT, blue)) as Rgb;
    const dark = parseHex(paperHex(FILM_DARK, blue)) as Rgb;
    expect(light[2]).toBeGreaterThan(light[0]);
    expect(dark[2]).toBeGreaterThan(dark[0]);
    expect(contrast(light, dark)).toBeGreaterThan(7);
    // Paper, not a pastel: a tint this faint does not compete with the art.
    expect(Math.max(...light) - Math.min(...light)).toBeLessThan(28);
    expect(paperHex('#336699', blue)).toBe('#336699');
    expect(paperHex(FILM_LIGHT, [])).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('titles and ink', () => {
  it('shrinks, wraps and finally truncates', () => {
    const box = { w: 400, h: 220 };
    const dune = fitTitle('Dune', box, 100, 40, measure);
    expect(dune).toEqual({ lines: ['Dune'], size: 100, leading: 1.02, whole: true });
    expect(fitTitle('Low Light Ferry', box, 100, 40, measure).lines.length).toBeGreaterThan(1);
    const long = fitTitle(LONG_TITLE.repeat(4), box, 100, 40, measure);
    // Its longest word is a little too wide at 40, so the size gives way and not the word.
    expect(long.size).toBeGreaterThan(38);
    expect(long.size).toBeLessThan(40);
    expect(long.whole).toBe(false);
    expect(long.lines.at(-1)).toMatch(/…$/);
    for (const line of long.lines) {
      expect(measure(line, 'title', long.size)).toBeLessThanOrEqual(box.w);
    }
  });

  it('spreads the lines of letters that reach above or below plain capitals', () => {
    const leading = (title: string) =>
      fitTitle(title, { w: 400, h: 220 }, 100, 40, measure).leading;
    for (const plain of ['Low Light Ferry', 'Café Noir', '夜のフェリー', 'Ночной паром']) {
      expect(leading(plain), plain).toBe(1.02);
    }
    for (const tall of ['L’Été À Évian', 'Phố Ẩm Thực', 'เรือข้ามฟาก', 'عبّارة الليل', 'Ferry 🎬']) {
      expect(leading(tall), tall).toBe(1.2);
    }
  });

  it('never breaks a word that fits at three quarters of the smallest size', () => {
    const word = 'Supercalifragilistic';
    const box = { w: word.length * 0.68 * 32, h: 220 };
    const set = fitTitle(word, box, 100, 40, measure);
    expect(set.lines).toEqual([word]);
    expect(set.size).toBeCloseTo(32, 0);
    const narrow = fitTitle(word, { ...box, w: box.w / 2 }, 100, 40, measure);
    expect(narrow.lines.length).toBeGreaterThan(1);
    expect(narrow.whole).toBe(false);
  });

  it('takes fewer lines over a slightly larger size, and evens the lines out', () => {
    // Two lines fit at 100 and one line at 88.
    const box = { w: 15 * 0.68 * 88, h: 220 };
    expect(fitTitle('Low Light Ferry', box, 100, 40, measure).lines).toEqual(['Low Light Ferry']);
    // The first line has room for "Lawrence of", which would leave "Arabia" alone.
    const wide = { w: 12 * 0.68 * 100, h: 220 };
    expect(fitTitle('Lawrence of Arabia', wide, 100, 40, measure).lines).toEqual([
      'Lawrence',
      'of Arabia',
    ]);
  });

  it('sets type that measures nothing, as the miniatures do', () => {
    const nothing = Object.assign(() => 0, { bearing: () => 0 });
    expect(fitTitle('T', { w: 400, h: 220 }, 100, 40, nothing).lines).toEqual(['T']);
    for (const layout of LAYOUTS) {
      expect(composePoster(input({ layout, title: 'T' }), nothing).shapes.length).toBeGreaterThan(
        0,
      );
    }
  });

  it.each([
    ['tears_of_steel_720p.mov', 'Tears of Steel'],
    ['sintel_trailer-1080p.mp4', 'Sintel Trailer'],
    ['BigBuckBunny_320x180.mp4', 'Big Buck Bunny'],
    ['night_ferry.final.mp4', 'Night Ferry Final'],
    ['Spider-Man at the Sea.webm', 'Spider-Man at the Sea'],
    ['the-wind-in-the-willows.x264.1080p.webm', 'The Wind in the Willows'],
    ['McKay.mp4', 'McKay'],
    ['1080p.mp4', '1080p'],
    ['IMG_1234.MOV', 'IMG 1234'],
    ['夜.mp4', '夜'],
    ['élan vital.mp4', 'Élan Vital'],
    ['.mp4', 'Untitled'],
  ])('makes a title of %s', (name, title) => {
    expect(titleFromFile(name)).toBe(title);
  });

  it('removes control characters and collapses whitespace', () => {
    expect(cleanTitle('  Night\n\tFerry\u0000\u0008 ')).toBe('Night Ferry');
  });

  it.each(['#f4f3ee', '#ffffff', '#b4b5b2', '#242628', '#808080', '#c81e1e', '#000000'])(
    'keeps text readable on %s',
    (background) => {
      const { ink, quiet } = inkFor(background);
      const paper = parseHex(background) as Rgb;
      const best = contrast(parseHex(ink) as Rgb, paper);
      expect(best).toBeGreaterThan(3.8);
      expect(contrast(parseHex(quiet) as Rgb, paper)).toBeGreaterThanOrEqual(Math.min(4.5, best));
    },
  );
});

describe('sceneToSvg', () => {
  it('writes one rect per sample, in order, and escapes the title', () => {
    const title = 'Tom & "Jerry" <script>';
    const svg = sceneToSvg(composePoster(input({ title }), measure), title);
    const fills = [...svg.matchAll(/<rect x="[^>]+fill="(#[0-9a-f]{6})"/g)].map((m) => m[1]);
    expect(fills).toEqual(frames(72).map((f) => toHex(f.average)));
    expect(svg).toContain('width="3000" height="2250"');
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('Tom &amp; &quot;Jerry&quot; &lt;script&gt;');
  });

  it('holds every line to its measured width, whatever font an editor sets it in', () => {
    const scene = composePoster(input(), measure);
    const lengths = [...sceneToSvg(scene, 'Demo').matchAll(/<text [^>]*textLength="([\d.]+)"/g)];
    expect(lengths.map((match) => Number(match[1]))).toEqual(
      scene.texts.map((t) => Number(measure(t.text, t.font, t.size).toFixed(2))),
    );
  });

  it('writes gradients, curves and pictures', () => {
    const svg = (layout: Layout) => sceneToSvg(composePoster(input({ layout }), measure), '');
    expect(svg('horizon').match(/<linearGradient /g)).toHaveLength(72);
    expect(svg('horizon').match(/fill="url\(#g\d+\)"/g)).toHaveLength(72);
    expect(svg('strata')).toMatch(/<path d="M\S+ \S+C/);
    expect(svg('contact').match(/<image [^>]*href="data:image\/jpeg/g)).toHaveLength(72);
  });

  it('keeps characters that XML forbids out of the file', () => {
    const title = 'clip\u0001 \u0008one\ud800';
    const svg = sceneToSvg(composePoster(input({ title }), measure), title);
    expect(svg).toContain('<title>clip one</title>');
    expect([...svg].every((c) => c === '\n' || (c >= ' ' && c !== '\ud800'))).toBe(true);
  });

  it('builds safe file names', () => {
    expect(exportName('Été à Paris / 2', '16:9', 6000)).toBe('ete-a-paris-2-16x9-6000px.png');
    expect(exportName('../..', '1:1')).toBe('frameprint-1x1.svg');
    expect(exportName('夜', '2:3')).toBe('夜-2x3.svg');
  });
});
