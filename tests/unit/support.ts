import type { Rgb } from '../../src/core/color.ts';
import type { Frame } from '../../src/core/film.ts';

/** The beginning of a JPEG of 512 by 288 pixels: enough to be taken for one, not to be drawn. */
export const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/wAARCAEgAgADASIAAhEBAxEB';

export function frame(index: number, over: Partial<Frame> = {}): Frame {
  const rgb: Rgb = [(index * 47) % 256, (index * 91) % 256, index % 256];
  return {
    time: index,
    picture: `data:image/jpeg;base64,${index}`,
    aspect: 16 / 9,
    average: rgb,
    dominant: [rgb[2], rgb[0], rgb[1]],
    dominantShare: 0.5,
    vivid: [rgb[1], rgb[2], rgb[0]],
    muted: rgb,
    typical: rgb,
    highlight: [240, 240, 240],
    shadow: [16, 16, 16],
    light: { low: 0.1, mean: 0.5, high: 0.9 },
    chroma: 0.1,
    palette: [
      { rgb, share: 0.7 },
      { rgb: [255 - rgb[0], 200, 40], share: 0.3 },
    ],
    profile: Array.from({ length: 24 }, (): Rgb => rgb),
    grid: Array.from({ length: 16 * 9 }, () => rgb).flat(),
    ...over,
  };
}

export const frames = (count: number) => Array.from({ length: count }, (_, i) => frame(i));
