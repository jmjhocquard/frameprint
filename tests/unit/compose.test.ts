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
import { cleanTitle, fitTitle, inkFor } from '../../src/core/type.ts';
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
        const art = scene.shapes.map(bounds);
        for (const [i, box] of boxes.entries()) {
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(scene.width);
          expect(box.bottom).toBeLessThanOrEqual(scene.height);
          const overlaps = (o: typeof box) =>
            box.x < o.right && o.x < box.right && box.y < o.bottom && o.y < box.bottom;
          expect(art.some(overlaps), scene.texts[i]?.text).toBe(false);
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
    const rows = composePoster(input({ layout: 'rows' }), measure);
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

  it('runs a Grid to three edges without gutters', () => {
    for (const ratio of RATIOS) {
      const { zones, width } = composePoster(input({ layout: 'grid', ratio }), measure);
      const boxes = zones.flatMap((z) => (z.kind === 'box' ? [z] : []));
      const bottom = Math.max(...boxes.map((b) => b.y + b.h));
      expect(Math.min(...boxes.map((b) => b.x + b.y))).toBe(0);
      expect(boxes.reduce((sum, b) => sum + b.w * b.h, 0)).toBe(width * bottom);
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
    expect(posterFacts(input({ samples, duration: 36 }))[1]).toBe('24 frames, one every 0.25 s');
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
    expect(fitTitle('Dune', box, 100, 40, measure)).toEqual({ lines: ['Dune'], size: 100 });
    expect(fitTitle('Low Light Ferry', box, 100, 40, measure).lines.length).toBeGreaterThan(1);
    const long = fitTitle(LONG_TITLE.repeat(4), box, 100, 40, measure);
    expect(long.size).toBe(40);
    expect(long.lines.at(-1)).toMatch(/…$/);
    for (const line of long.lines) {
      expect(measure(line, 'title', 40)).toBeLessThanOrEqual(box.w);
    }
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

  it('writes gradients, curves and pictures', () => {
    const svg = (layout: Layout) => sceneToSvg(composePoster(input({ layout }), measure), '');
    expect(svg('horizon').match(/<linearGradient /g)).toHaveLength(72);
    expect(svg('horizon').match(/fill="url\(#g\d+\)"/g)).toHaveLength(72);
    expect(svg('strata')).toMatch(/<path d="M\S+ \S+H\S+C/);
    expect(svg('contact').match(/<image [^>]*href="data:image\/jpeg/g)).toHaveLength(72);
  });

  it('keeps characters that XML forbids out of the file', () => {
    const title = 'clip\u0001 \u0008one\ud800';
    const svg = sceneToSvg(composePoster(input({ title }), measure), title);
    expect(svg).toContain('<title>clip one</title>');
    expect([...svg].every((c) => c === '\n' || (c >= ' ' && c !== '\ud800'))).toBe(true);
  });

  it('builds safe file names', () => {
    expect(exportName('Été à Paris / 2', '16:9', 'png')).toBe('ete-a-paris-2-16x9.png');
    expect(exportName('../..', '1:1', 'svg')).toBe('frameprint-1x1.svg');
    expect(exportName('夜', '2:3', 'svg')).toBe('夜-2x3.svg');
  });
});
