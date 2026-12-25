import { describe, expect, it } from 'vitest';
import { formatTime, midpoints } from '../../src/core/sampling.ts';

describe('midpoints', () => {
  it('returns evenly spaced midpoints strictly inside the running time', () => {
    const times = midpoints(48, 24);
    expect(times).toHaveLength(24);
    expect(times[0]).toBe(1);
    expect(times[23]).toBe(47);
    for (let i = 1; i < times.length; i++) {
      expect((times[i] as number) - (times[i - 1] as number)).toBeCloseTo(2);
    }
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('rejects a duration of %s', (duration) => {
    expect(() => midpoints(duration, 24)).toThrow(RangeError);
  });
});

describe('formatTime', () => {
  it.each([
    [0, '0:00.0'],
    [59.96, '0:59.9'],
    [61.25, '1:01.2'],
    [3599.99, '59:59.9'],
    [3600, '1:00:00'],
    [7325.4, '2:02:05'],
    [-3, '0:00.0'],
  ])('formats %d seconds as %s', (seconds, text) => {
    expect(formatTime(seconds)).toBe(text);
  });
});
