import { describe, expect, it } from 'vitest';
import { findActs } from '../../src/core/acts.ts';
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
