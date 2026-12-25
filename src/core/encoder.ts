import type { Encode } from './film.ts';

/** Draws RGBA pixels into a JPEG data URL. One canvas serves every call. */
export function createEncoder(): Encode {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D is not available in this browser.');
  return (data, width, height) => {
    canvas.width = width;
    canvas.height = height;
    const image = new ImageData(width, height);
    image.data.set(data);
    context.putImageData(image, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.9);
  };
}
