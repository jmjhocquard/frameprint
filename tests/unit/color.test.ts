import { describe, expect, it } from 'vitest';
import {
  clusterColors,
  contrast,
  fromLab,
  labDistance,
  measureFrame,
  PROFILE_ROWS,
  parseHex,
  type Rgb,
  toHex,
  toLab,
} from '../../src/core/color.ts';

function pixels(...runs: [Rgb, number][]): Uint8ClampedArray {
  return Uint8ClampedArray.from(
    runs.flatMap(([rgb, n]) => Array.from({ length: n }, () => [...rgb, 255]).flat()),
  );
}

describe('measureFrame', () => {
  it.each<Rgb>([
    [0, 0, 0],
    [255, 255, 255],
    [255, 0, 0],
    [17, 130, 201],
    [128, 128, 128],
  ])('returns a solid colour unchanged (%i, %i, %i)', (...rgb) => {
    const result = measureFrame(pixels([rgb, 500]));
    expect(result.average).toEqual(rgb);
    expect(result.dominant).toEqual(rgb);
    expect(result.dominantShare).toBe(1);
  });

  it('averages in linear light, not in gamma-encoded values', () => {
    const { average } = measureFrame(pixels([[0, 0, 0], 50], [[255, 255, 255], 50]));
    expect(average).toEqual([188, 188, 188]);
  });

  it('keeps the dominant colour distinct from the average', () => {
    const result = measureFrame(pixels([[200, 30, 20], 60], [[20, 40, 200], 40]));
    expect(result.dominant).toEqual([200, 30, 20]);
    expect(result.dominantShare).toBeCloseTo(0.6);
    expect(result.average).not.toEqual(result.dominant);
  });

  it('does not let a colour lose because it straddles a bin boundary', () => {
    // 60 % of the frame is one grey, split over the 127/128 boundary; 40 % is a single red bin.
    const result = measureFrame(
      pixels([[127, 127, 127], 30], [[128, 128, 128], 30], [[220, 10, 10], 40]),
    );
    expect(result.dominant).toEqual([128, 128, 128]);
    expect(result.dominantShare).toBeCloseTo(0.6);
  });

  it('never picks a colour that lies between two groups', () => {
    // Bins 4 and 6 hold everything; the nearly empty bin 5 touches both.
    const result = measureFrame(
      pixels([[72, 72, 72], 50], [[88, 88, 88], 1], [[104, 104, 104], 49]),
    );
    expect(result.dominant[0]).toBeLessThan(74);
  });

  it('is independent of pixel order, including on ties', () => {
    const a = measureFrame(pixels([[255, 0, 0], 50], [[0, 0, 255], 50]));
    const b = measureFrame(pixels([[0, 0, 255], 50], [[255, 0, 0], 50]));
    // The grid says where the colors are, so there the order has to count.
    expect({ ...a, grid: null }).toEqual({ ...b, grid: null });
    expect(a.dominant).toEqual([0, 0, 255]);
  });

  it('ignores transparent pixels', () => {
    const data = Uint8ClampedArray.from([10, 200, 30, 255, 255, 255, 255, 0]);
    expect(measureFrame(data).average).toEqual([10, 200, 30]);
  });

  it('rejects empty, malformed and fully transparent buffers', () => {
    expect(() => measureFrame(new Uint8ClampedArray())).toThrow(RangeError);
    expect(() => measureFrame(new Uint8ClampedArray(5))).toThrow(RangeError);
    expect(() => measureFrame(new Uint8ClampedArray(4))).toThrow(/opaque/);
  });
});

describe('hex and contrast helpers', () => {
  it('round-trips hex', () => {
    expect(toHex([1, 171, 255])).toBe('#01abff');
    expect(parseHex('#01ABff')).toEqual([1, 171, 255]);
    expect(parseHex('red')).toBeNull();
    expect(parseHex('#fff')).toBeNull();
  });

  it('computes WCAG contrast', () => {
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21);
  });
});

describe('OKLab', () => {
  it('survives a round trip', () => {
    for (const rgb of [
      [0, 0, 0],
      [255, 255, 255],
      [12, 200, 99],
      [255, 0, 0],
      [3, 5, 250],
    ] as Rgb[]) {
      expect(fromLab(toLab(rgb))).toEqual(rgb);
    }
    expect(toLab([255, 255, 255])[0]).toBeCloseTo(1, 4);
  });
});

describe('palette', () => {
  const near = (a: Rgb, b: Rgb) => expect(labDistance(toLab(a), toLab(b))).toBeLessThan(0.01);

  it('returns the colors of a frame with their shares, largest first', () => {
    const { palette } = measureFrame(
      pixels([[200, 30, 30], 60], [[30, 60, 200], 30], [[235, 235, 235], 10]),
    );
    expect(palette.map((c) => c.share)).toEqual([0.6, 0.3, 0.1]);
    near(palette[0]?.rgb as Rgb, [200, 30, 30]);
    near(palette[1]?.rgb as Rgb, [30, 60, 200]);
    near(palette[2]?.rgb as Rgb, [235, 235, 235]);
  });

  it('joins shades that look the same, and loses no area doing so', () => {
    const { palette } = measureFrame(
      pixels([[120, 120, 120], 40], [[126, 126, 126], 40], [[132, 132, 132], 20]),
    );
    expect(palette).toHaveLength(1);
    expect(palette[0]?.share).toBeCloseTo(1);
  });

  it('is deterministic, bounded and complete for noisy frames', () => {
    const noise = Uint8ClampedArray.from({ length: 4000 }, (_, i) =>
      i % 4 === 3 ? 255 : (i * 7919) % 256,
    );
    const first = measureFrame(noise);
    expect(measureFrame(noise)).toEqual(first);
    expect(first.palette.length).toBeLessThanOrEqual(6);
    expect(first.palette.reduce((sum, c) => sum + c.share, 0)).toBeCloseTo(1);
  });

  it('answers an empty list with no clusters', () => {
    expect(clusterColors([], 4)).toEqual([]);
  });

  it('keeps a small colorful area apart when hue weighs more', () => {
    const grays = Array.from({ length: 12 }, (_, i) => ({
      lab: [0.2 + i * 0.05, 0, 0] as const,
      weight: 100,
    }));
    const teal = { lab: [0.5, -0.06, -0.02] as const, weight: 4 };
    const colorful = (hue: number) =>
      clusterColors([...grays, teal], 4, hue).some(({ lab }) => lab[1] < -0.05);
    expect(colorful(1)).toBe(false);
    expect(colorful(6)).toBe(true);
  });
});

describe('vivid', () => {
  it('prefers a colorful area to a larger dull one', () => {
    const { vivid, dominant } = measureFrame(pixels([[90, 85, 80], 80], [[230, 90, 20], 20]));
    expect(dominant).toEqual([90, 85, 80]);
    expect(labDistance(toLab(vivid), toLab([230, 90, 20]))).toBeLessThan(0.01);
  });

  it('answers a frame without color with its largest area, not its lettering', () => {
    const { vivid } = measureFrame(pixels([[4, 4, 5], 97], [[250, 249, 246], 3]));
    expect(Math.max(...vivid)).toBeLessThan(10);
  });
});

describe('specks', () => {
  it('does not let a speck of color stand for a black and white frame', () => {
    // A small red channel logo: 0.1% of the frame, then 1% of it.
    const frameWith = (red: number) =>
      pixels(
        [[235, 235, 235] as Rgb, 6000],
        [[20, 20, 20] as Rgb, 4000 - red],
        [[230, 20, 20] as Rgb, red],
      );
    const spread = ([r, g, b]: Rgb) => Math.max(r, g, b) - Math.min(r, g, b);
    expect(spread(measureFrame(frameWith(10), 100).vivid)).toBeLessThan(6);
    expect(spread(measureFrame(frameWith(100), 100).vivid)).toBeGreaterThan(150);
  });
});

describe('regions and profile', () => {
  // Four pixels wide: a black line, ten red, ten blue, and another black line.
  const line = (rgb: Rgb, rows: number): [Rgb, number] => [rgb, rows * 4];
  const data = pixels(
    line([0, 0, 0], 1),
    line([255, 0, 0], 12),
    line([0, 0, 255], 12),
    line([0, 0, 0], 1),
  );

  it('measures only the given region', () => {
    const inside = measureFrame(data, 4, { x: 0, y: 1, w: 4, h: 12 });
    expect(inside.average).toEqual([255, 0, 0]);
    expect(measureFrame(data, 4).average).not.toEqual(inside.average);
  });

  it('records the light from top to bottom', () => {
    const { profile } = measureFrame(data, 4, { x: 0, y: 1, w: 4, h: 24 });
    expect(profile).toHaveLength(PROFILE_ROWS);
    expect(profile.slice(0, 12).every((c) => toHex(c) === '#ff0000')).toBe(true);
    expect(profile.slice(12).every((c) => toHex(c) === '#0000ff')).toBe(true);
  });

  it('fills the profile of a frame with fewer rows than slices', () => {
    const { profile } = measureFrame(pixels([[9, 9, 9], 4]), 2);
    expect(profile).toHaveLength(PROFILE_ROWS);
    expect(profile.every((c) => toHex(c) === '#090909')).toBe(true);
  });
});
