import type { FramePixels } from '../core/film.ts';

/** Wraps sampled pixels in a canvas, so they can be drawn at any size. */
export function toCanvas({ width, height, data }: FramePixels): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const image = new ImageData(width, height);
  image.data.set(data);
  canvas.getContext('2d')?.putImageData(image, 0, 0);
  return canvas;
}
