import { describe, expect, it } from 'vitest';
import type { Rgb } from '../../src/core/color.ts';
import type { Frame } from '../../src/core/film.ts';
import { bestCut, bestPictures, pickFrom, reelOf, worth } from '../../src/poster/eye.ts';
import { frame } from './support.ts';

const SKY: Rgb = [120, 150, 190];
const GRASS: Rgb = [70, 110, 50];
const COAT: Rgb = [190, 60, 40];
/** A picture in 16 by 9 cells. */
const drawn = (time: number, at: (column: number, row: number) => Rgb, over: Partial<Frame> = {}) =>
  frame(time, {
    grid: Array.from({ length: 144 }, (_, i) => at(i % 16, Math.floor(i / 16))).flat(),
    ...{ time, picture: '', aspect: 16 / 9, chroma: 0.08 },
    light: { low: 0.3, mean: 0.55, high: 0.85 },
    palette: [{ rgb: SKY, share: 0.4 }],
    ...over,
  });
/** A meadow with somebody standing in it, three cells wide. */
const somebody = (time: number, column: number, coat: Rgb = COAT) =>
  drawn(time, (c, r) => (Math.abs(c - column) <= 1 && r > 1 ? coat : r < 4 ? SKY : GRASS));
const meadow = (time: number) => drawn(time, (_, r) => (r < 4 ? SKY : GRASS));
const plain = (time: number, rgb: Rgb, light: number, over: Partial<Frame> = {}) =>
  drawn(time, () => rgb, {
    ...{ chroma: 0, light: { low: light, mean: light, high: light } },
    ...{ palette: [{ rgb, share: 1 }], ...over },
  });
const black = (time: number) => plain(time, [2, 2, 2], 0.03);

describe('the part of a picture that shows', () => {
  it('follows what stands out in it', () => {
    const across = [2, 5, 8, 11, 14].map((c) => bestCut(somebody(0, c), 0.7).focus[0]);
    expect(across).toEqual([...across].sort((a, b) => a - b));
    expect(across[0]).toBeLessThan(0.2);
    expect(across[4]).toBeGreaterThan(0.8);
    // Whoever it is stands inside the part, whole.
    [2, 5, 8, 11, 14].forEach((column, i) => {
      const w = (16 * 0.7) / (16 / 9);
      const left = (across[i] as number) * (16 - w);
      expect(left).toBeLessThanOrEqual(column - 1);
      expect(left + w).toBeGreaterThanOrEqual(column + 2);
    });
  });
  it('moves up and down in a box that is wider than the picture', () => {
    const at = (row: number) =>
      drawn(0, (c, r) => (Math.abs(r - row) <= 1 && c > 5 && c < 10 ? COAT : SKY));
    expect(bestCut(at(1), 5).focus[1]).toBeLessThan(0.3);
    expect(bestCut(at(7), 5).focus[1]).toBeGreaterThan(0.7);
  });
  it('is the middle where nothing stands out, in any box', () => {
    for (const aspect of [0.02, 0.5, 16 / 9, 4, 90]) {
      for (const [i, value] of bestCut(meadow(0), aspect).focus.entries()) {
        expect(value, `${aspect} ${i}`).toBeGreaterThanOrEqual(0);
        expect(value, `${aspect} ${i}`).toBeLessThanOrEqual(1);
      }
    }
    expect(bestCut(meadow(0), 0.7).focus[0]).toBeCloseTo(0.5);
  });
});

describe('the best pictures', () => {
  const at = { duration: 100, aspect: 0.8 };
  const worthOf = (one: Frame, others: Frame[] = []) =>
    worth(one, 0.8, reelOf([one, ...others], 100));

  it('show somebody rather than an empty meadow, a card, or a white sky', () => {
    const best = worthOf(somebody(50, 8));
    const card = plain(50, [10, 10, 10], 0.1, { light: { low: 0.05, mean: 0.25, high: 0.9 } });
    for (const other of [meadow(50), card, plain(50, [250, 250, 250], 0.98), black(50)]) {
      expect(worthOf(other)).toBeLessThan(best * 0.7);
    }
  });
  it('are not from the first moments, nor from the last', () => {
    expect(worthOf(somebody(1, 8))).toBeLessThan(worthOf(somebody(50, 8)));
    expect(worthOf(somebody(95, 8))).toBeLessThan(worthOf(somebody(50, 8)));
  });
  it('are sharp, as far as the size of the pictures tells', () => {
    const sized = (length: number) => ({ ...somebody(50, 8), picture: 'x'.repeat(length) });
    const all = [sized(100), sized(1000), sized(1000), sized(1000)];
    const reel = reelOf(all, 100);
    expect(worth(sized(100), 0.8, reel)).toBeLessThan(worth(sized(1000), 0.8, reel) * 0.6);
  });
  it('are of different places, the best one first', () => {
    const one = Array.from({ length: 10 }, (_, i) => somebody(20 + i, 8));
    const other = drawn(60, (c, r) => (c > 9 && r > 2 ? [230, 200, 90] : [40, 30, 90]));
    const frames = [...one, other, meadow(70)];
    const found = bestPictures(frames, { ...at, count: 2 });
    expect(found.map(({ time }) => time).toSorted((p, q) => p - q)).toEqual([20, 60]);
    expect(bestPictures(frames, { ...at, count: 2 })).toEqual(found);
  });
  it('are never more than there are, and always numbers', () => {
    for (const frames of [[], [black(0)], [black(0), black(1)], [somebody(3, 5)]]) {
      const found = bestPictures(frames, at);
      expect(new Set(found.map(({ index }) => index)).size).toBe(frames.length);
      for (const { index, time, focus } of found) {
        expect(time).toBe(frames[index]?.time);
        expect(focus.every((value) => value >= 0 && value <= 1)).toBe(true);
      }
    }
    expect(bestPictures([black(0)], { ...at, duration: 0 })).toHaveLength(1);
    expect(pickFrom([black(0), black(1)], [1], 1, reelOf([black(0)], 1))).toBe(1);
  });
});
