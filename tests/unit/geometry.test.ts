import { describe, expect, it } from 'vitest';
import {
  angleTo,
  around,
  between,
  boundsOf,
  fitView,
  HANDLES,
  holdView,
  isOn,
  layersAt,
  layersIn,
  linesOf,
  pullOf,
  resize,
  settleAngle,
  snapHandle,
  snapMove,
  zoomAt,
} from '../../src/editor/geometry.ts';
import { type Box, center, type Layer, type Point, turned } from '../../src/poster/scene.ts';

const box: Box = { x: 100, y: 200, w: 300, h: 100 };
/** Where a handle of a turned box is on the sheet. */
const handleAt = (b: Box, rotation: number, [px, py]: Point): Point => {
  const [cx, cy] = center(b);
  return turned([cx + (b.w / 2) * px, cy + (b.h / 2) * py], [cx, cy], rotation);
};

describe('resizing', () => {
  it.each(HANDLES.flatMap((handle) => [0, 30, 90, -135].map((r) => [handle, r] as const)))(
    'leaves the side opposite of %s in place at %i degrees',
    (handle, rotation) => {
      const [px, py] = pullOf(handle);
      const next = resize(box, rotation, handle, [17, -23]);
      const opposite: Point = [-px, -py];
      const [before, after] = [box, next].map((b) => handleAt(b, rotation, opposite));
      expect(after?.[0]).toBeCloseTo(before?.[0] as number);
      expect(after?.[1]).toBeCloseTo(before?.[1] as number);
    },
  );
  it('follows the pointer with a corner', () => {
    const next = resize(box, 30, 'se', [40, 25]);
    const [x, y] = handleAt(box, 30, [1, 1]);
    const [nx, ny] = handleAt(next, 30, [1, 1]);
    expect(nx - x).toBeCloseTo(40);
    expect(ny - y).toBeCloseTo(25);
  });
  it('keeps the proportions, the middle and a least size if asked to', () => {
    const even = resize(box, 0, 'se', [150, 0], { isEven: true });
    expect(even.w / even.h).toBeCloseTo(3);
    expect(even.w).toBeCloseTo(450);
    expect(center(resize(box, 45, 'ne', [50, -50], { fromCenter: true }))).toEqual(center(box));
    const tiny = resize(box, 0, 'se', [-9999, -9999], { least: 10 });
    expect(tiny).toEqual({ x: 100, y: 200, w: 10, h: 10 });
    const tinyEven = resize(box, 0, 'se', [-9999, -9999], { least: 10, isEven: true });
    expect([tinyEven.w, tinyEven.h]).toEqual([30, 10]);
  });
});

describe('turning', () => {
  it('measures angles clockwise from the top', () => {
    const [cx, cy] = center(box);
    expect(angleTo(box, [cx, cy - 10])).toBeCloseTo(0);
    expect(angleTo(box, [cx + 10, cy])).toBeCloseTo(90);
    expect(angleTo(box, [cx - 10, cy])).toBeCloseTo(-90);
  });
  it.each([
    [1.9, 0],
    [-2, 0],
    [88, 90],
    [-181, 180],
    [359, 0],
    [20.04, 20],
    [46, 45],
  ])('%f settles at %f', (from, to) => {
    expect(settleAngle(from)).toBeCloseTo(to);
  });
  it('finds what a turned box covers', () => {
    const bounds = boundsOf(box, 90);
    expect(bounds.w).toBeCloseTo(100);
    expect(bounds.h).toBeCloseTo(300);
    expect(isOn(box, 0, [110, 210])).toBe(true);
    expect(isOn(box, 90, [110, 210])).toBe(false);
    expect(isOn(box, 90, [250, 110])).toBe(true);
    expect(around([box, { x: 0, y: 0, w: 10, h: 10 }])).toEqual({ x: 0, y: 0, w: 400, h: 300 });
  });
});

describe('snapping', () => {
  const lines = linesOf({ width: 1000, height: 1000 }, 50, [{ x: 700, y: 700, w: 100, h: 100 }]);
  it('pulls edges and the middle onto lines that are close', () => {
    expect(snapMove(box, [-46, 0], lines, 8)).toMatchObject({
      dx: -50,
      guides: { x: [50], y: [] },
    });
    expect(snapMove(box, [247, 0], lines, 8)).toMatchObject({ dx: 250, guides: { x: [500] } });
    expect(snapMove(box, [0, 420], lines, 8).dy).toBe(420);
    expect(snapMove(box, [30, 30], lines, 8)).toEqual({ dx: 30, dy: 30, guides: { x: [], y: [] } });
  });
  it('moves only the edges that a handle pulls', () => {
    const snapped = snapHandle(box, 'e', [97, 40], lines, 8);
    expect(snapped).toEqual({ dx: 100, dy: 40, guides: { x: [500], y: [] } });
  });
});

describe('a frame drawn around elements', () => {
  const layer = (id: string, x: number, y: number, rotation = 0): Layer => ({
    ...{ id, box: { x, y, w: 10, h: 10 }, rotation, opacity: 1, nodes: [] },
  });
  const ground = { ...layer('art', 0, 0), box: { x: 0, y: 0, w: 100, h: 60 } };
  const layers = [ground, layer('near', 20, 20), layer('far', 80, 20), layer('below', 20, 70)];
  const found = (from: Point, to: Point) =>
    layersIn(layers, between(from, to), from).map(({ id }) => id);

  it('takes what it touches, but not the ground that it begins on', () => {
    expect(found([5, 5], [25, 25])).toEqual(['near']);
    expect(found([5, 5], [85, 75])).toEqual(['near', 'far', 'below']);
    expect(found([5, 65], [25, 55])).toEqual(['art']);
  });
  it('can be drawn in every direction', () => {
    expect(between([5, 60], [40, 10])).toEqual({ x: 5, y: 10, w: 35, h: 50 });
    expect(found([40, 40], [25, 25])).toEqual(['near']);
  });
});

describe('the view', () => {
  const sheet = { width: 2000, height: 3000 };
  const room = { width: 800, height: 640 };
  it('fits the sheet in the middle', () => {
    expect(fitView(sheet, room, 20)).toEqual({ scale: 0.2, x: 200, y: 20 });
  });
  it('zooms around the pointer', () => {
    const view = fitView(sheet, room, 20);
    const at: Point = [300, 100];
    const next = zoomAt(view, 0.8, at);
    expect((at[0] - next.x) / next.scale).toBeCloseTo((at[0] - view.x) / view.scale);
    expect((at[1] - next.y) / next.scale).toBeCloseTo((at[1] - view.y) / view.scale);
  });
  it('never loses the sheet', () => {
    expect(holdView({ scale: 0.2, x: 9999, y: -9999 }, sheet, room, 20)).toEqual({
      ...{ scale: 0.2, x: 200, y: 20 },
    });
    const far = holdView({ scale: 1, x: 9999, y: -9999 }, sheet, room, 20);
    expect(far).toEqual({ scale: 1, x: 20, y: 640 - 3000 - 20 });
  });
  it('finds layers from the front to the back', () => {
    const layer = (id: string, b: Box): Layer => ({
      id,
      box: b,
      rotation: 0,
      opacity: 1,
      nodes: [],
    });
    const layers = [layer('art', { x: 0, y: 0, w: 1000, h: 1000 }), layer('title', box)];
    expect(layersAt(layers, [150, 250]).map(({ id }) => id)).toEqual(['title', 'art']);
    expect(layersAt(layers, [50, 50]).map(({ id }) => id)).toEqual(['art']);
  });
});
