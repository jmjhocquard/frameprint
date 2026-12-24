import { describe, expect, it } from 'vitest';
import { findPicture, holds, litRegion } from '../../src/core/bars.ts';
import type { Region } from '../../src/core/color.ts';

const [W, H] = [160, 90];

/** A frame that is `bar` (nearly black) except for one lit region. */
function screen(lit: Region | null, bar = 16): Uint8ClampedArray {
  const data = new Uint8ClampedArray(W * H * 4).fill(bar);
  if (!lit) return data;
  for (let y = lit.y; y < lit.y + lit.h; y++) {
    for (let x = lit.x; x < lit.x + lit.w; x++)
      data.fill(150, (y * W + x) * 4, (y * W + x) * 4 + 3);
  }
  return data;
}
const lit = (region: Region | null) => litRegion(screen(region), W, H);
const wide: Region = { x: 0, y: 12, w: W, h: 66 };

describe('black bars', () => {
  it('finds letterbox bars, less one soft line on each side', () => {
    expect(lit(wide)).toEqual(wide);
    expect(findPicture([lit(wide), lit(null), lit(wide)], W, H)).toEqual({
      x: 0,
      y: 13,
      w: W,
      h: 64,
    });
  });

  it('finds the bars beside an upright phone video', () => {
    const upright = { x: 55, y: 0, w: 50, h: H };
    expect(findPicture([lit(upright)], W, H)).toEqual({ x: 56, y: 0, w: 48, h: H });
  });

  it('keeps full frames, all-black films and off-center pictures whole', () => {
    expect(findPicture([lit({ x: 0, y: 0, w: W, h: H })], W, H)).toBeNull();
    expect(findPicture([lit(null), lit(null)], W, H)).toBeNull();
    expect(findPicture([lit({ x: 0, y: 0, w: W, h: 70 })], W, H)).toBeNull();
  });

  it('takes the widest picture that any frame shows', () => {
    const title = { x: 60, y: 40, w: 40, h: 10 };
    expect(findPicture([lit(title), lit({ x: 0, y: 0, w: W, h: H })], W, H)).toBeNull();
    // A film of small titles in the middle of the screen has no bars either.
    expect(findPicture([lit(title)], W, H)).toBeNull();
  });

  it('ignores specks of noise, and notices a frame that breaks out of the bars', () => {
    const data = screen(wide);
    data.fill(255, 0, 3);
    expect(litRegion(data, W, H)).toEqual(wide);
    const picture = findPicture([lit(wide)], W, H) as Region;
    expect(holds(picture, lit(wide))).toBe(true);
    expect(holds(picture, lit(null))).toBe(true);
    expect(holds(picture, lit({ x: 0, y: 0, w: W, h: H }))).toBe(false);
  });
});
