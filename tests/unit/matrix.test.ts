import { describe, expect, it } from 'vitest';
import { completeColors, matrixFor } from '../../src/engine/matrix.ts';

describe('the colors of a video that does not name them', () => {
  it('takes small pictures for standard definition, and wide ones for high', () => {
    expect(matrixFor(640, 360)).toBe('smpte170m');
    expect(matrixFor(720, 576)).toBe('smpte170m');
    // Cropped to the picture, but from a film in high definition.
    expect(matrixFor(1280, 534)).toBe('bt709');
    expect(matrixFor(960, 720)).toBe('bt709');
    expect(matrixFor(608, 1080)).toBe('bt709');
  });

  it('keeps everything that the video does say', () => {
    const named = {
      primaries: 'bt470bg',
      transfer: 'smpte170m',
      matrix: 'bt709',
      fullRange: true,
    } as const;
    expect(completeColors(named, 320, 240)).toEqual(named);
    expect(completeColors({ matrix: null, fullRange: true }, 320, 240)).toEqual({
      primaries: 'bt709',
      transfer: 'bt709',
      matrix: 'smpte170m',
      fullRange: true,
    });
  });
});
