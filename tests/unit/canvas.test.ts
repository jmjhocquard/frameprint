import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Context, type Picture, paintScene, picturesOf } from '../../src/export/canvas.ts';
import { ownColors } from '../../src/export/raster.ts';
import type { Layer, Node, Scene } from '../../src/poster/scene.ts';
import { escapeXml } from '../../src/poster/svg.ts';

/** A canvas that only writes down what it is asked to do. */
function recorder() {
  const calls: [name: string, ...unknown[]][] = [];
  const context = new Proxy({ canvas: { width: 0 } } as Record<string, unknown>, {
    get: (own, name: string) =>
      name in own ? own[name] : (...given: unknown[]) => void calls.push([name, ...given]),
    set(own, name: string, value) {
      own[name] = value;
      if (name === 'globalAlpha') calls.push([name, value]);
      return true;
    },
  }) as unknown as Context;
  return { calls, context, named: (name: string) => calls.filter(([own]) => own === name) };
}

const layer = (nodes: Node[], opacity = 1): Layer => ({
  ...{ id: 'art', box: { x: 0, y: 0, w: 100, h: 300 }, rotation: 0, opacity, nodes },
});
const scene = (layers: Layer[], width = 200): Scene => ({
  ...{ width, height: 300, bleed: 0, paper: '#ffffff', zones: [], layers },
});
const band: Node = { kind: 'rect', x: 0, y: 0, w: 100, h: 300, fill: '#123456' };
const image = (href: string, x: number, w: number): Node => ({
  ...{ kind: 'image', time: 0, href, x: 0, y: 0, w: 10, h: 300, crop: { x, y: 0, w, h: 1 } },
});

function paint(
  from: Scene,
  pictures = new Map<string, Picture>(),
  [width, height]: readonly [number, number] = [200, 300],
) {
  const [page, group] = [recorder(), recorder()];
  let groups = 0;
  paintScene(page.context, from, {
    ...{ pictures, bleed: 0, isTransparent: false },
    scale: [width / from.width, height / from.height],
    tile: { left: 0, top: 0, width, height },
    makeContext() {
      groups++;
      return group.context;
    },
  });
  return { page, group, groups };
}

beforeEach(() => vi.stubGlobal('Path2D', class {}));
afterEach(() => vi.unstubAllGlobals());

describe('painting a scene', () => {
  it('draws what a faint clip holds as one, so that nothing shines through', () => {
    const clip: Node = { kind: 'clip', d: 'M0 0L1 0L1 1Z', nodes: [band, band] };
    const { page, group, groups } = paint(scene([layer([clip], 0.5)]));
    expect(groups).toBe(1);
    expect(group.named('fillRect')).toHaveLength(2);
    expect(group.named('globalAlpha').every(([, alpha]) => alpha === 1)).toBe(true);
    expect(page.named('drawImage')).toHaveLength(1);
    expect(page.named('globalAlpha')).toContainEqual(['globalAlpha', 0.5]);
  });

  it('draws a single faint shape without another canvas', () => {
    const { page, groups } = paint(scene([layer([band], 0.5)]));
    expect(groups).toBe(0);
    expect(page.named('globalAlpha')).toContainEqual(['globalAlpha', 0.5]);
  });

  it('fills the last row and column of a sheet whose sides are rounded to pixels', () => {
    const all: Node = { ...band, w: 200, h: 300 } as Node;
    const { page } = paint(scene([layer([all])]), new Map(), [133, 201]);
    const [, x, y, w, h] = page.named('fillRect').at(-1) as [string, ...number[]];
    const [across, down] = [133 / 200, 201 / 300];
    expect([x, y]).toEqual([0, 0]);
    expect((w as number) * across).toBeCloseTo(133, 6);
    expect((h as number) * down).toBeCloseTo(201, 6);
  });

  it('knows which part of each picture is seen', () => {
    const inClip: Node = { kind: 'clip', d: 'M0 0Z', nodes: [image('a', 0.5, 0.1)] };
    const seen = picturesOf(scene([layer([image('a', 0.2, 0.1), image('b', 0, 1), inClip])]));
    expect([...seen.keys()]).toEqual(['a', 'b']);
    expect(seen.get('a')?.x).toBeCloseTo(0.2);
    expect(seen.get('a')?.w).toBeCloseTo(0.4);
    expect(seen.get('b')).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  it('takes the same pixels from a part of a picture as from all of it', () => {
    const part: Picture = {
      ...{ image: {} as ImageBitmap, left: 199, top: 0, width: 1000, height: 500 },
    };
    const { page } = paint(scene([layer([image('a', 0.2, 0.1)])]), new Map([['a', part]]));
    const [, , x, y, w, h] = page.named('drawImage')[0] as [string, unknown, ...number[]];
    expect([x, y, w, h].map((value) => Math.round(value as number))).toEqual([1, 0, 100, 500]);
  });
});

describe('letters of the system', () => {
  it('are told apart by whether they bring their own colors', () => {
    // Solid in the given color, a coarse edge, and nothing.
    const plain = [16, 32, 48, 255, 0, 0, 255, 9, 0, 0, 0, 0];
    expect(ownColors(plain, '#102030')).toBeNull();
    expect(ownColors([...plain, 250, 200, 10, 255], '#102030')?.slice(-3)).toEqual(
      new Uint8Array([250, 200, 10]),
    );
  });
});

describe('text in an SVG', () => {
  it('has nothing in it that XML forbids', () => {
    expect(escapeXml('Night\u000bFerry\u0000 <&> "\ud800" 🎬\n')).toBe(
      'Night Ferry  &lt;&amp;&gt; &quot; &quot; 🎬\n',
    );
  });
});
