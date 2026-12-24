import { describe, expect, it } from 'vitest';
import { DEMO_DURATION, drawDemoFrame } from '../../src/core/demo.ts';
import { frameHex, sampleDemo } from '../../src/core/film.ts';

describe('synthetic demo', () => {
  it('is deterministic', () => {
    const hexes = (n: number) => sampleDemo(n).map((f) => frameHex(f, 'average'));
    expect(hexes(48)).toEqual(hexes(48));
    expect(hexes(48).slice(0, 3)).toMatchInlineSnapshot(`
      [
        "#342c29",
        "#3c383b",
        "#3b383c",
      ]
    `);
  });

  it('gives the two color methods genuinely different answers', () => {
    const frames = sampleDemo(72);
    const same = frames.filter((f) => frameHex(f, 'average') === frameHex(f, 'dominant'));
    expect(same.length).toBeLessThan(8);
    for (const f of frames) {
      expect(f.dominantShare).toBeGreaterThan(0.2);
      expect(f.dominantShare).toBeLessThanOrEqual(1);
    }
  });

  it('draws opaque frames across the whole running time', () => {
    for (const time of [0, DEMO_DURATION / 2, DEMO_DURATION]) {
      const data = drawDemoFrame(time, 16, 9);
      expect(data).toHaveLength(16 * 9 * 4);
      expect(data.every((v, i) => i % 4 !== 3 || v === 255)).toBe(true);
    }
  });
});
