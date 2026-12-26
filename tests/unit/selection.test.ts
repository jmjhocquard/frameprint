import { describe, expect, it } from 'vitest';
import type { Rgb } from '../../src/core/color.ts';
import type { Frame } from '../../src/core/film.ts';
import { parseTime } from '../../src/core/sampling.ts';
import { creditsOf, scenesOf, describe as traitsOf } from '../../src/core/scan.ts';
import {
  apportion,
  DEFAULT_SELECTION,
  indexAt,
  type Mode,
  nearestIndex,
  type Selection,
  select,
  standFor,
} from '../../src/core/selection.ts';
import { FIRST_SELECTION } from '../../src/doc/first.ts';
import { frame } from './support.ts';

/** A flat picture of one color. */
const plain = (time: number, rgb: Rgb, light = 0.6): Frame =>
  frame(time, {
    time,
    average: rgb,
    dominant: rgb,
    vivid: rgb,
    highlight: rgb,
    grid: Array.from({ length: 16 * 9 }, () => rgb).flat(),
    light: { low: 0.1, mean: light / 2, high: light },
  });
const RED: Rgb = [200, 30, 30];
const BLUE: Rgb = [30, 60, 200];
const GREEN: Rgb = [30, 140, 60];

const scanOf = (frames: Frame[]) => ({
  frames,
  traits: traitsOf(frames),
  scenes: scenesOf(frames, (frames.at(-1)?.time ?? 0) + 1),
});
/** Sixty red moments, then six blue, then thirty-four green. */
const film = scanOf(
  Array.from({ length: 100 }, (_, i) => plain(i, i < 60 ? RED : i < 66 ? BLUE : GREEN)),
);
const pick = (over: Partial<Selection>, scan = film) =>
  select(scan, { ...FIRST_SELECTION, count: 10, ...over });

describe('the frame that stands for a part of the film', () => {
  const frames = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((time) => plain(time, RED));
  const traits = (dark: number[], flat: number[] = []) =>
    traitsOf(frames).map((trait, i) => ({
      ...trait,
      dark: dark.includes(i),
      flat: flat.includes(i),
    }));
  it('is the one in the middle, if something can be seen on it', () => {
    expect(standFor(frames, traits([3]), 2, 6)).toBe(4);
  });
  it('is the closest clear one where the middle is dark or empty', () => {
    expect(standFor(frames, traits([4], [5]), 2, 6)).toBe(3);
    expect(standFor(frames, traits([3, 4, 5]), 2, 6)).toBe(2);
  });
  it('stays in its part, and is dark where all of it is', () => {
    expect(standFor(frames, traits([2, 3, 4, 5, 6]), 2, 6)).toBe(4);
  });
  it('does without knowing anything about the frames, and without frames', () => {
    expect(standFor(frames, [], 2, 6)).toBe(4);
    expect(standFor([], [], 0, 1)).toBe(-1);
  });
});

describe('select', () => {
  it('spreads even samples over the film', () => {
    expect(pick({})).toEqual([4, 14, 24, 34, 44, 54, 64, 74, 84, 94]);
  });

  it.each<Mode>(['even', 'scenes', 'change', 'color'])(
    'takes the wanted number in %s mode, in order, without repeats, every time',
    (mode) => {
      for (const count of [1, 2, 7, 24, 72, 99, 100]) {
        const taken = pick({ mode, count });
        expect(taken).toHaveLength(count);
        expect(new Set(taken).size).toBe(count);
        expect(taken).toEqual([...taken].sort((a, b) => a - b));
        expect(pick({ mode, count })).toEqual(taken);
      }
      expect(pick({ mode, count: 500 })).toHaveLength(100);
    },
  );

  it('gives every scene a sample, however short', () => {
    expect(film.scenes.map(({ from, to }) => [from, to])).toEqual([
      [0, 60],
      [60, 66],
      [66, 100],
    ]);
    const taken = pick({ mode: 'scenes', count: 3 });
    expect(taken.map((i) => (i < 60 ? 'red' : i < 66 ? 'blue' : 'green'))).toEqual([
      'red',
      'blue',
      'green',
    ]);
  });

  it('gathers samples where the picture changes', () => {
    const flicker = scanOf(
      Array.from({ length: 100 }, (_, i) => plain(i, i < 80 || i % 2 ? RED : BLUE)),
    );
    const late = (mode: Mode) => pick({ mode, count: 20 }, flicker).filter((i) => i >= 80).length;
    expect(late('even')).toBe(4);
    expect(late('change')).toBeGreaterThan(12);
  });

  it('finds the most different colors first', () => {
    const colors = pick({ mode: 'color', count: 3 }).map((i) => film.frames[i]?.average);
    expect(new Set(colors)).toEqual(new Set([RED, BLUE, GREEN]));
  });

  it('keeps to the in and out points', () => {
    const taken = pick({ from: 20, to: 40, count: 5 });
    expect(Math.min(...taken)).toBeGreaterThanOrEqual(20);
    expect(Math.max(...taken)).toBeLessThanOrEqual(40);
    expect(pick({ from: 200, to: 300 })).toEqual([]);
  });

  it('honors moments that are excluded, included, swapped and picked by hand', () => {
    expect(pick({ excluded: [4, 14] })).not.toContain(4);
    const kept = pick({ included: [1, 2] });
    expect(kept).toHaveLength(10);
    expect(kept.slice(0, 2)).toEqual([1, 2]);
    expect(pick({ replaced: [[4, 7]] })[0]).toBe(7);
    expect(pick({ mode: 'manual', included: [50, 3, 3, 77.0004] })).toEqual([3, 50, 77]);
    expect(pick({ mode: 'manual', included: [50, 3], excluded: [3] })).toEqual([50]);
  });

  it('never takes a moment twice, whatever was swapped, used or left out by hand', () => {
    const count = 34;
    const steady = (over: Partial<Selection>) =>
      select(film, { ...FIRST_SELECTION, count, ...over }, true);
    const usual = steady({});
    for (let at = 1; at < usual.length - 1; at++) {
      const [before, own, after] = usual.slice(at - 1, at + 2) as [number, number, number];
      for (const shown of [own - 1, own + 1]) {
        const replaced: [number, number][] = [[own, shown]];
        for (const over of [{ excluded: [before] }, { excluded: [after] }, { included: [shown] }]) {
          const taken = steady({ replaced, ...over });
          expect(new Set(taken).size).toBe(taken.length);
          expect(taken).toHaveLength(count);
        }
      }
    }
  });
  it('leaves the other moments alone if it is steady', () => {
    const steady = (over: Partial<Selection>) =>
      select(film, { ...FIRST_SELECTION, count: 10, ...over }, true);
    for (const mode of ['even', 'change', 'scenes', 'color'] as const) {
      const usual = steady({ mode });
      expect(usual).toEqual(pick({ mode }));
      const free = [...film.frames.keys()].filter((i) => !usual.includes(i));
      for (const i of [free[0], free[20], free.at(-1)] as number[]) {
        const next = steady({ mode, included: [i] });
        expect(next).toHaveLength(10);
        expect(next).toContain(i);
        expect(next.filter((own) => usual.includes(own))).toHaveLength(9);
        const [gone] = usual.filter((own) => !next.includes(own)) as [number];
        const apart = usual.map((own) => Math.abs(own - i));
        expect(Math.abs(gone - i)).toBe(Math.min(...apart));
      }
      for (const i of usual) {
        const next = steady({ mode, excluded: [i] });
        expect(next).toHaveLength(10);
        expect(next).not.toContain(i);
        expect(next.filter((own) => usual.includes(own))).toHaveLength(9);
        // One that is in use anyway changes nothing.
        expect(steady({ mode, included: [i] })).toEqual(usual);
      }
      const [first, second] = usual as [number, number];
      const own = free.find((i) => i > second) as number;
      const swapped = steady({ mode, replaced: [[first, own]] });
      expect(swapped).toHaveLength(10);
      expect(steady({ mode, replaced: [[first, own]], included: [own] })).toEqual(swapped);
    }
    expect(steady({ included: [1, 2, 3], count: 2 })).toHaveLength(3);
    expect(steady({ from: 200, to: 300 })).toEqual([]);
    // What is left out makes room for others, even if a rule would skip those.
    const part = { from: 40, to: 49, count: 4, skipRepeats: true, least: 1 };
    const good = steady(part);
    expect(steady({ ...part, excluded: good }).filter((i) => good.includes(i))).toEqual([]);
    expect(steady({ ...part, excluded: good }).length).toBeGreaterThan(0);
  });

  it('keeps the number of moments when one that was asked for is swapped, and the other asked for', () => {
    const steady = (over: Partial<Selection>) =>
      select(film, { ...FIRST_SELECTION, count: 10, ...over }, true);
    const usual = steady({});
    const [own, other] = [...film.frames.keys()].filter((i) => !usual.includes(i)).slice(20) as [
      number,
      number,
    ];
    const swap = { replaced: [[own, other]] as [number, number][] };
    expect(steady({ included: [own], ...swap })).toHaveLength(10);
    const both = steady({ included: [own, other], ...swap });
    expect(both).toHaveLength(10);
    expect(both).toContain(other);
    expect(both).not.toContain(own);
  });

  it('gives as many moments as asked for, however many there are and whatever was swapped', () => {
    const steady = (count: number) =>
      select(film, { ...FIRST_SELECTION, count, replaced: [[40, 41]] }, true);
    // There are 100, and one of them gave its place away.
    for (let count = 2; count < 100; count++) {
      const taken = steady(count);
      expect(new Set(taken).size).toBe(taken.length);
      expect(taken, `${count} moments`).toHaveLength(count);
    }
  });

  it('keeps the moment that is shown when the one it was swapped for is left out', () => {
    const steady = (over: Partial<Selection>) =>
      select(film, { ...FIRST_SELECTION, count: 10, ...over }, true);
    const own = steady({})[3] as number;
    const replaced: [number, number][] = [[own, own + 1]];
    const before = steady({ replaced });
    expect(before).toContain(own + 1);
    expect(steady({ replaced, excluded: [own] })).toEqual(before);
    expect(steady({ replaced, excluded: [own, own + 1] })).not.toContain(own + 1);
  });

  it('shows what a moment is swapped for that stands in for one left out', () => {
    const steady = (over: Partial<Selection>) =>
      select(film, { ...FIRST_SELECTION, count: 10, ...over }, true);
    const usual = steady({});
    for (const own of usual) {
      const excluded = [own];
      const without = steady({ excluded });
      const standIn = without.find((i) => !usual.includes(i)) as number;
      const target = [...film.frames.keys()].find(
        (i) => i > standIn && i !== own && !without.includes(i),
      ) as number;
      const swapped = steady({ excluded, replaced: [[standIn, target]] });
      const wanted = without.map((i) => (i === standIn ? target : i));
      expect([...swapped].sort((a, b) => a - b)).toEqual(wanted.sort((a, b) => a - b));
    }
  });

  it('puts samples in a custom order, and unknown ones after them', () => {
    const chosen = { mode: 'manual', included: [10, 20, 30, 40] } as const;
    expect(pick({ ...chosen, order: [30, 10, 99] })).toEqual([30, 10, 20, 40]);
  });

  it('skips dark, empty and repeated moments, unless nothing else is left', () => {
    const dark = scanOf(
      Array.from({ length: 40 }, (_, i) => plain(i, i % 2 ? RED : BLUE, i < 20 ? 0.1 : 0.6)),
    );
    expect(Math.min(...pick({ skipDark: true }, dark))).toBe(20);
    expect(pick({ skipDark: true, to: 10, count: 4 }, dark)).toHaveLength(4);
    expect(pick({ skipRepeats: true, count: 50 })).toEqual([0, 60, 66]);
  });
});

describe('traits', () => {
  it('tells a fade from a cut', () => {
    const levels = [0.8, 0.8, 0.5, 0.25, 0.02, 0.8];
    const frames = levels.map((high, i) => frame(i, { light: { low: 0, mean: high / 2, high } }));
    expect(traitsOf(frames).map(({ fade }) => fade)).toEqual([
      false,
      false,
      true,
      true,
      false,
      false,
    ]);
    expect(traitsOf(frames).map(({ dark }) => dark)).toEqual([
      false,
      false,
      false,
      true,
      true,
      false,
    ]);
  });
});

describe('helpers', () => {
  it('shares samples out by length, at least one each', () => {
    expect(apportion([60, 6, 34], 10)).toEqual([6, 1, 3]);
    expect(apportion([5, 0, 5], 4)).toEqual([2, 0, 2]);
    expect(apportion([9, 1, 5], 2)).toEqual([1, 0, 1]);
    expect(apportion([2, 2], 10)).toEqual([2, 2]);
  });

  it('finds moments by time', () => {
    expect(indexAt(film.frames, 12.001)).toBe(12);
    expect(indexAt(film.frames, 12.4)).toBe(-1);
    expect(nearestIndex(film.frames, 12.6)).toBe(13);
    expect(nearestIndex(film.frames, -5)).toBe(0);
    expect(nearestIndex(film.frames, 1e6)).toBe(99);
    expect(nearestIndex([], 3)).toBe(-1);
  });

  it('reads times as people type them', () => {
    expect(['75', '1:15', '1:15.5', '1:02:03', ' 0:07,5 '].map(parseTime)).toEqual([
      75, 75, 75.5, 3723, 7.5,
    ]);
    expect(['', 'a', '1:75', '1.5:20', '1:2:3:4', '-3'].map(parseTime)).toEqual(
      Array(6).fill(null),
    );
  });
});

describe('credits', () => {
  /** What the color grid of a picture shows: `rows` of colors, one for each row or for all. */
  const grid = (at: (row: number, column: number) => Rgb) =>
    Array.from({ length: 144 }, (_, i) => at(Math.floor(i / 16), i % 16)).flat();
  /** A scene with a sky, a ground and somebody in the middle. */
  const scene = (time: number): Frame => {
    const [sky, ground, person]: Rgb[] = [
      [150, 180, 220],
      [60 + (time % 7) * 9, 90, 40],
      [200, 130, 90],
    ] as [Rgb, Rgb, Rgb];
    const at = (row: number, column: number) =>
      column > 5 && column < 9 ? person : row < 4 ? sky : ground;
    return frame(time, {
      ...{ grid: grid(at as (row: number, column: number) => Rgb), highlight: [190, 200, 230] },
      light: { low: 0.35, mean: 0.6, high: 0.85 },
    });
  };
  /** White letters, so thin that every part of the page is nearly as dark as its ground. */
  const page = (time: number, over: Partial<Frame> = {}) =>
    frame(time, {
      ...{ grid: grid(() => [38, 38, 38]), highlight: [180, 180, 180], chroma: 0.001 },
      light: { low: 0.1, mean: 0.2, high: 0.68 },
      palette: [{ rgb: [10, 10, 10], share: 0.8 }],
      ...over,
    });
  /** A smooth colored ground with a line or two on it. */
  const plate = (time: number) =>
    page(time, {
      ...{ grid: grid(() => [48, 54, 60]), highlight: [90, 100, 110], chroma: 0.06 },
      light: { low: 0.3, mean: 0.35, high: 0.6 },
      palette: [{ rgb: [60, 80, 110], share: 0.5 }],
    });
  const film = (over: (i: number) => Frame | null) =>
    Array.from({ length: 100 }, (_, i) => over(i) ?? scene(i));
  const found = (frames: Frame[]) => creditsOf(frames).flatMap((is, i) => (is ? [i] : []));

  it('are pages of small letters at the end, with the plates before them', () => {
    const frames = film((i) => (i < 82 || i > 95 ? null : i < 86 ? plate(i) : page(i)));
    // The scene that comes after them is part of the film.
    expect(found(frames)).toEqual(Array.from({ length: 14 }, (_, i) => 82 + i));
    const taken = select(scanOf(frames), { ...DEFAULT_SELECTION, count: 40 });
    expect(taken.some((i) => i >= 82 && i <= 95)).toBe(false);
    expect(taken.some((i) => i > 95)).toBe(true);
  });
  it('are not a single page, a plate alone, or pages in the middle of the film', () => {
    expect(found(film(() => null))).toEqual([]);
    expect(found(film((i) => (i === 88 || i === 95 ? page(i) : null)))).toEqual([]);
    expect(found(film((i) => (i > 90 ? plate(i) : null)))).toEqual([]);
    expect(found(film((i) => (i > 40 && i < 60 ? page(i) : null)))).toEqual([]);
    expect(creditsOf([])).toEqual([]);
    expect(creditsOf([page(0)])).toEqual([false]);
  });
});

describe('rules that would leave nothing', () => {
  const least = (frames: Frame[], over: Partial<Selection> = {}) =>
    select(scanOf(frames), { ...DEFAULT_SELECTION, count: 40, ...over });
  it('give way in a film that stands still', () => {
    const still = Array.from({ length: 100 }, (_, i) => plain(i, RED));
    expect(least(still)).toHaveLength(40);
    // Without a least number they hold, as they did in version 2.0.
    expect(least(still, { least: 0 })).toHaveLength(1);
  });
  it('give way in a film that is dark, but keep the others as long as they can', () => {
    const black: Rgb = [4, 4, 4];
    const dark = Array.from({ length: 100 }, (_, i) =>
      i < 95 ? plain(i, black, 0.05) : plain(i, i % 2 ? RED : BLUE),
    );
    expect(least(dark)).toHaveLength(40);
    const half = Array.from({ length: 100 }, (_, i) =>
      i < 50 ? plain(i, black, 0.05) : plain(i, i % 2 ? RED : BLUE),
    );
    expect(least(half).every((i) => i >= 50)).toBe(true);
  });
});
