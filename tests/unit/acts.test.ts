import { describe, expect, it } from 'vitest';
import { findActs, findScenes } from '../../src/core/acts.ts';
import type { Rgb } from '../../src/core/color.ts';

const run = (rgb: Rgb, length: number) =>
  Array.from({ length }, () => ({ average: rgb, dominant: rgb }));

describe('findActs', () => {
  it('cuts where the color changes', () => {
    const film = [...run([200, 20, 20], 10), ...run([20, 20, 200], 3), ...run([240, 240, 200], 17)];
    expect(findActs(film, 3)).toEqual([
      { from: 0, to: 10 },
      { from: 10, to: 13 },
      { from: 13, to: 30 },
    ]);
  });

  it('covers every sample once, in order, whatever the count', () => {
    const film = Array.from({ length: 40 }, (_, i) => run([(i * 37) % 256, i, 90], 1)).flat();
    for (const count of [1, 4, 40, 90]) {
      const acts = findActs(film, count);
      expect(acts).toHaveLength(Math.min(count, 40));
      expect(acts[0]?.from).toBe(0);
      expect(acts.at(-1)?.to).toBe(40);
      acts.slice(1).forEach((act, i) => {
        expect(act.from).toBe(acts[i]?.to);
      });
    }
    expect(findActs([], 5)).toEqual([]);
  });
});

describe('findScenes', () => {
  const [red, blue, white] = [
    [200, 20, 20],
    [20, 20, 200],
    [240, 240, 240],
  ] as [Rgb, Rgb, Rgb];

  it('gives a short run to the neighbor it resembles more', () => {
    const film = [...run(red, 12), ...run([20, 20, 160], 1), ...run(blue, 12)];
    expect(findScenes(film, 2, 3)).toEqual([
      { from: 0, to: 12 },
      { from: 12, to: 25 },
    ]);
  });

  it('keeps every scene at least as long as asked, at either end too', () => {
    const film = [...run(white, 1), ...run(red, 1), ...run(blue, 20), ...run(white, 2)];
    for (const shortest of [2, 3, 5]) {
      const scenes = findScenes(film, 9, shortest);
      expect(scenes[0]?.from).toBe(0);
      expect(scenes.at(-1)?.to).toBe(24);
      for (const { from, to } of scenes) expect(to - from).toBeGreaterThanOrEqual(shortest);
    }
  });

  it('holds on to a film too short to split, and to none at all', () => {
    expect(findScenes(run(red, 2), 9, 3)).toEqual([{ from: 0, to: 2 }]);
    expect(findScenes([], 9, 3)).toEqual([]);
  });
});
