import { describe, expect, it } from 'vitest';
import type { Rgb } from '../../src/core/color.ts';
import { drawSample, type Frame } from '../../src/core/film.ts';
import { DEFAULT_SELECTION } from '../../src/core/selection.ts';
import { defaultDoc } from '../../src/doc/document.ts';
import { setIn } from '../../src/doc/edit.ts';
import {
  decide,
  freeNeighbor,
  modeChange,
  moveSample,
  orderSamples,
  swappedFrom,
  swapSample,
} from '../../src/editor/moments.ts';

const base = drawSample(1, () => '');
const frame = (time: number, vivid: Rgb): Frame => ({ ...base, time, vivid });
const reel = [
  frame(1, [230, 200, 50]),
  frame(2, [30, 60, 200]),
  frame(3, [20, 20, 20]),
  frame(4, [200, 30, 30]),
  frame(5, [235, 235, 235]),
];
const at = (times: readonly number[]) => times.map((t) => reel[t - 1] as Frame);

describe('another way of choosing', () => {
  it('lets go of what was picked by hand, and of nothing else', () => {
    expect(modeChange('manual', 'scenes')).toEqual({ mode: 'scenes', included: [] });
    expect(modeChange('even', 'scenes')).toEqual({ mode: 'scenes' });
    expect(modeChange('manual', 'manual')).toEqual({ mode: 'manual' });
  });
});

describe('neighbors that are free', () => {
  it('skips moments that are in use', () => {
    expect(freeNeighbor(reel, [2, 3], 2, 1)).toBe(4);
    expect(freeNeighbor(reel, [2, 3], 3, -1)).toBe(1);
  });
  it('finds nothing past the ends', () => {
    expect(freeNeighbor(reel, [5], 5, 1)).toBeNull();
    expect(freeNeighbor(reel, [1, 2], 2, -1)).toBeNull();
  });
});

describe('swapping a sample', () => {
  it('remembers the moment that was chosen', () => {
    const once = { ...DEFAULT_SELECTION, ...swapSample(DEFAULT_SELECTION, 2, 3) };
    expect(once.replaced).toEqual([[2, 3]]);
    expect(swappedFrom(once, 3)).toBe(2);
    const twice = { ...once, ...swapSample(once, 3, 4) };
    expect(twice.replaced).toEqual([[2, 4]]);
  });
  it('is gone once the first moment is back', () => {
    const once = { ...DEFAULT_SELECTION, ...swapSample(DEFAULT_SELECTION, 2, 3) };
    expect(swapSample(once, 3, 2).replaced).toEqual([]);
  });
  it('keeps the place in an order of its own', () => {
    const own = { ...DEFAULT_SELECTION, order: [4, 2, 1] };
    expect(swapSample(own, 2, 3).order).toEqual([4, 3, 1]);
  });
});

describe('deciding about a moment', () => {
  const doc = setIn('selection', { replaced: [[2, 3]], order: [4, 3, 1] })(defaultDoc(''));
  it('hands over to the one shown when one that was asked for and swapped is left out', () => {
    const doc = setIn('selection', { included: [2, 5], replaced: [[2, 3]] })(defaultDoc());
    expect(decide(2, 'never')(doc).selection).toMatchObject({
      ...{ included: [3, 5], excluded: [2], replaced: [] },
    });
  });
  it('brings back one that was swapped for another, in its place', () => {
    const { included, replaced, order } = decide(2, 'always')(doc).selection;
    expect({ included, replaced, order }).toEqual({
      ...{ included: [2], replaced: [], order: [4, 2, 1] },
    });
  });
  it('leaves other swaps alone', () => {
    expect(decide(5, 'always')(doc).selection).toMatchObject({
      ...{ included: [5], replaced: [[2, 3]], order: [4, 3, 1] },
    });
  });
});

describe('ordering samples', () => {
  it('gives the order of the film back as none', () => {
    expect(orderSamples(at([3, 1, 2]), 'film', 'vivid')).toBeNull();
  });
  it('sorts by time, light and hue, with grays in front', () => {
    const all = at([5, 2, 4, 1, 3]);
    expect(orderSamples(all, 'reverse', 'vivid')).toEqual([5, 4, 3, 2, 1]);
    expect(orderSamples(all, 'light', 'vivid')).toEqual([3, 2, 4, 1, 5]);
    expect(orderSamples(all, 'hue', 'vivid')).toEqual([3, 5, 4, 1, 2]);
  });
  it('shuffles the same way for the same number, and loses nothing', () => {
    const once = orderSamples(reel, 'shuffle', 'vivid', 3) as number[];
    expect(orderSamples(reel, 'shuffle', 'vivid', 3)).toEqual(once);
    expect(once.toSorted((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
    const many = Array.from({ length: 6 }, (_, seed) =>
      orderSamples(reel, 'shuffle', 'vivid', seed),
    );
    expect(new Set(many.map(String)).size).toBeGreaterThan(3);
  });
  it('moves one sample a step, but not over the ends', () => {
    expect(moveSample(at([3, 1, 2]), 1, 1)).toEqual([3, 2, 1]);
    expect(moveSample(at([3, 1, 2]), 3, -1)).toEqual([3, 1, 2]);
    expect(moveSample(at([3, 1, 2]), 9, 1)).toEqual([3, 1, 2]);
  });
});
