import { readFile } from 'node:fs/promises';
import { decompress } from 'brotli/decompress.js';
import * as hb from 'harfbuzzjs';
import { fromLab, type Rgb } from '../../src/core/color.ts';
import type { Frame } from '../../src/core/film.ts';
import type { Film } from '../../src/poster/compose.ts';
import { type FontFamily, type TypeBook, typeBook } from '../../src/type/library.ts';
import { Typesetter } from '../../src/type/typesetter.ts';
import { unpackWoff2 } from '../../src/type/woff2.ts';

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

/** One small font under the name of the usual one, so that type can be set without a browser. */
export async function testBook(): Promise<TypeBook> {
  const typesetter = new Typesetter(hb, (text) => [...text].length * 0.6);
  const file = new URL('../fixtures/fonts/league-spartan.woff2', import.meta.url);
  const data = unpackWoff2(new Uint8Array(await readFile(file)), (d, size) => decompress(d, size));
  typesetter.add('archivo/test', data);
  const family = {
    slug: 'archivo',
    files: [
      {
        ...{ file: '', style: 'test', bytes: 0, weight: null, width: 100, italic: false },
        axes: [{ tag: 'wght', name: 'Weight', min: 100, default: 400, max: 900 }],
      },
    ],
  } as unknown as FontFamily;
  return typeBook(typesetter, new Map([['archivo', family]]));
}

/** A film whose colors, light and shapes change, with cuts, so that nothing is degenerate. */
export const film = (count: number, over: Partial<Film> = {}): Film => ({
  samples: Array.from({ length: count }, (_, i): Frame => {
    // Acts of different lengths, and not from dark to light.
    const act = Math.floor((i / count) ** 1.5 * 6);
    const light = 0.25 + 0.1 * ((act * 5) % 6);
    const rgb = fromLab([light, 0.08 * Math.cos(act * 1.7), 0.08 * Math.sin(act * 1.7)]);
    const other = fromLab([light + 0.25, 0.1 * Math.sin(i), 0.05]);
    const profile = Array.from({ length: 24 }, (_, k): Rgb => (k < 12 + (i % 5) ? other : rgb));
    return frame(i, {
      ...{ time: i * 2 + 1, average: rgb, dominant: rgb, vivid: other, profile },
      light: { low: light - 0.1, mean: light, high: light + 0.3 },
      palette: [
        { rgb, share: 0.6 },
        { rgb: other, share: 0.3 },
        { rgb: [240, 236, 220], share: 0.1 },
      ],
      grid: Array.from({ length: 144 }, (_, k) => (k % 16 < 4 + act ? other : rgb)).flat(),
    });
  }),
  duration: count * 2,
  ...over,
});
