import { describe, expect, it } from 'vitest';
import { contrast, parseHex, type Rgb } from '../../src/core/color.ts';
import {
  cellAt,
  cleanTitle,
  composePoster,
  fitTitle,
  inkFor,
  type Layout,
  LONGEST_SIDE,
  type Measure,
  type PosterInput,
  posterFacts,
  posterSize,
  type RatioId,
} from '../../src/core/compose.ts';
import { exportName, sceneToSvg } from '../../src/core/svg.ts';

const measure: Measure = (text, font, size) => text.length * size * (font === 'mono' ? 0.6 : 0.46);
const colors = (n: number) =>
  Array.from({ length: n }, (_, i) => `#${i.toString(16).padStart(6, '0')}`);
const input = (over: Partial<PosterInput> = {}): PosterInput => ({
  colors: colors(72),
  duration: 96,
  method: 'average',
  synthetic: true,
  title: 'Low Light Ferry',
  layout: 'vertical',
  ratio: '4:3',
  background: '#f1f0e4',
  ...over,
});
const LAYOUTS: Layout[] = ['vertical', 'horizontal', 'grid'];
const RATIOS: RatioId[] = ['2:3', '3:4', '1:1', '4:3', '16:9'];
const LONG_TITLE = 'The Extraordinarily Long Passage of the Night Ferry to Skye!';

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
  it.each(cases)('%s %s with %i samples stays ordered, whole and in bounds', (layout, ratio, n) => {
    const scene = composePoster(input({ layout, ratio, colors: colors(n) }), measure);
    expect(scene.cells.map((c) => c.index)).toEqual([...Array(n).keys()]);
    expect(scene.cells.map((c) => c.fill)).toEqual(colors(n));
    for (const c of scene.cells) {
      expect([c.x, c.y, c.w, c.h].every(Number.isInteger)).toBe(true);
      expect(Math.min(c.w, c.h)).toBeGreaterThan(0);
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.x + c.w).toBeLessThanOrEqual(scene.width);
      expect(c.y + c.h).toBeLessThanOrEqual(scene.height);
    }
  });

  it.each(LAYOUTS.flatMap((l) => RATIOS.map((r) => [l, r] as const)))(
    '%s %s keeps the caption clear of the artwork, the edges and itself',
    (layout, ratio) => {
      for (const title of ['Low Light Ferry', LONG_TITLE, 'W'.repeat(60)]) {
        const scene = composePoster(input({ layout, ratio, title }), measure);
        const boxes = scene.texts.map((t) => ({
          x: t.x,
          y: t.y - t.size * 0.75,
          w: measure(t.text, t.font, t.size),
          h: t.size * 0.95,
        }));
        for (const [i, box] of boxes.entries()) {
          expect(box.x + box.w).toBeLessThanOrEqual(scene.width);
          expect(box.y + box.h).toBeLessThanOrEqual(scene.height);
          const overlaps = (o: { x: number; y: number; w: number; h: number }) =>
            box.x < o.x + o.w && o.x < box.x + box.w && box.y < o.y + o.h && o.y < box.y + box.h;
          expect(scene.cells.some(overlaps)).toBe(false);
          expect(boxes.slice(i + 1).some(overlaps)).toBe(false);
        }
      }
    },
  );

  it('fills the width without gaps in vertical and the height in horizontal', () => {
    const vertical = composePoster(input({ colors: colors(84) }), measure);
    let edge = 0;
    for (const c of vertical.cells) {
      expect(c.x).toBe(edge);
      edge += c.w;
    }
    expect(edge).toBe(vertical.width);
    const horizontal = composePoster(input({ layout: 'horizontal' }), measure);
    expect(horizontal.cells.reduce((sum, c) => sum + c.h, 0)).toBe(horizontal.height);
  });

  it('reads a grid left to right, then down', () => {
    const { cells } = composePoster(input({ layout: 'grid' }), measure);
    const [first, second] = cells;
    expect(second?.y).toBe(first?.y);
    expect(second?.x).toBeGreaterThan(first?.x as number);
    expect(cells.at(-1)?.y).toBeGreaterThan(first?.y as number);
  });

  it('leaves unread samples blank without moving the others', () => {
    const full = composePoster(input(), measure);
    const partial = composePoster(
      input({ colors: colors(72).map((c, i) => (i < 10 ? c : null)) }),
      measure,
    );
    expect(partial.cells).toEqual(full.cells.slice(0, 10));
  });

  it('omits an empty title and is deterministic', () => {
    const scene = composePoster(input({ title: '   ' }), measure);
    expect(scene.texts.every((t) => t.font === 'mono')).toBe(true);
    expect(composePoster(input(), measure)).toEqual(composePoster(input(), measure));
    expect(() => composePoster(input({ colors: [] }), measure)).toThrow(RangeError);
  });

  it('prints the color method truthfully and labels only the demo as synthetic', () => {
    const text = (over: Partial<PosterInput>) => posterFacts(input(over)).flat().join(' ');
    expect(text({ method: 'average' })).toMatch(/Average/);
    expect(text({ method: 'average' })).not.toMatch(/Dominant/);
    expect(text({ method: 'dominant' })).not.toMatch(/Average/);
    expect(text({ synthetic: true })).toMatch(/Synthetic demo/);
    expect(text({ synthetic: false })).not.toMatch(/Synthetic/);
  });

  it('finds the sample under a point', () => {
    const scene = composePoster(input(), measure);
    const cell = scene.cells[30] as (typeof scene.cells)[number];
    expect(cellAt(scene, cell.x, cell.y + 5)?.index).toBe(30);
    expect(cellAt(scene, 10, scene.height - 1)).toBeNull();
  });
});

describe('titles and ink', () => {
  it('shrinks, wraps and finally truncates', () => {
    const box = { w: 400, h: 220 };
    expect(fitTitle('Dune', box, 100, 50, measure)).toEqual({ lines: ['Dune'], size: 100 });
    expect(fitTitle('Low Light Ferry', box, 100, 50, measure).lines.length).toBeGreaterThan(1);
    const long = fitTitle(LONG_TITLE.repeat(4), box, 100, 50, measure);
    expect(long.size).toBe(50);
    expect(long.lines.at(-1)).toMatch(/…$/);
    for (const line of long.lines) {
      expect(measure(line, 'display', 50)).toBeLessThanOrEqual(box.w);
    }
  });

  it('removes control characters and collapses whitespace', () => {
    expect(cleanTitle('  Night\n\tFerry\u0000\u0008 ')).toBe('Night Ferry');
  });

  it.each(['#f1f0e4', '#ffffff', '#b4b5b2', '#242628', '#808080', '#c81e1e', '#000000'])(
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
    expect(fills).toEqual(colors(72));
    expect(svg).toContain('width="3000" height="2250"');
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('Tom &amp; &quot;Jerry&quot; &lt;script&gt;');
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
