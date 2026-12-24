import { describe, expect, it } from 'vitest';
import { contrast, measureFrame, parseHex, type Rgb, toHex } from '../../src/core/color.ts';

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
    expect(a).toEqual(b);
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
