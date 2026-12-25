import type { Node, Scene } from '../poster/scene.ts';
import { LIVE_FONTS } from '../poster/svg.ts';
import { bytesOf, jpegInfo } from './bytes.ts';
import { type Context, type Picture, paintScene, picturesOf, type Tile } from './canvas.ts';
import type { Coverage } from './pdf.ts';
import { PngWriter, withDensity } from './png.ts';

export interface RasterSpec {
  type: 'png' | 'jpeg' | 'webp';
  /** Pixels of the whole picture, bleed included. */
  width: number;
  height: number;
  /** Units around the sheet that are part of the picture. */
  bleed: number;
  dpi: number;
  isTransparent: boolean;
  /** For JPEG and WebP, 0 to 1. */
  quality: number;
}
/** An export that cannot be made, with the reason in words for the user. */
export class ExportError extends Error {}

/** The export goes on once this is through, so that the page can have a turn in between. */
export type OnProgress = (done: number) => void | Promise<void>;

/** Rows drawn at a time: enough to be fast, little enough to fit in every browser. */
const STRIP = 256;
/** Formats that browsers write themselves need one canvas, which has its limits. */
export const MAX_CANVAS = { side: 16_384, area: 120_000_000 } as const;

export const fitsCanvas = (width: number, height: number) =>
  Math.max(width, height) <= MAX_CANVAS.side && width * height <= MAX_CANVAS.area;

function makeContext(width: number, height: number): Context {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new ExportError('This browser gave no canvas for the export.');
  return context;
}

/**
 * Decodes the pictures of a scene, and keeps only the part of each that is seen. Seventy frames of
 * a large film would not fit into memory whole.
 */
export async function loadPictures(scene: Scene): Promise<Map<string, Picture>> {
  const pictures = new Map<string, Picture>();
  for (const [href, seen] of picturesOf(scene)) {
    const bytes = bytesOf(href);
    const { width, height } = jpegInfo(bytes);
    // A pixel more on every side, for smoothing at the edges.
    const [left, top] = [
      Math.max(0, Math.floor(seen.x * width) - 1),
      Math.max(0, Math.floor(seen.y * height) - 1),
    ];
    const right = Math.min(width, Math.ceil((seen.x + seen.w) * width) + 1);
    const bottom = Math.min(height, Math.ceil((seen.y + seen.h) * height) + 1);
    const image = await createImageBitmap(
      new Blob([bytes as BlobPart], { type: 'image/jpeg' }),
      ...([left, top, right - left, bottom - top] as const),
    );
    pictures.set(href, { image, left, top, width, height });
  }
  return pictures;
}

export async function sceneToRaster(
  scene: Scene,
  spec: RasterSpec,
  onProgress: OnProgress = () => undefined,
): Promise<Blob> {
  const { type, width, height, bleed, dpi, isTransparent, quality } = spec;
  const pictures = await loadPictures(scene);
  const scale = [width / (scene.width + bleed * 2), height / (scene.height + bleed * 2)] as const;
  const paint = (context: Context, tile: Tile) =>
    paintScene(context, scene, { pictures, scale, bleed, isTransparent, tile, makeContext });
  try {
    if (type !== 'png') {
      if (!fitsCanvas(width, height)) {
        throw new ExportError('This size is only possible as PNG or PDF.');
      }
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext('2d');
      if (!context) throw new ExportError('This browser gave no canvas for the export.');
      paint(context, { left: 0, top: 0, width, height });
      await onProgress(0.7);
      const mime = `image/${type}`;
      const blob = await canvas.convertToBlob({ type: mime, quality });
      // Browsers that cannot write a format answer with a PNG instead of an error.
      if (blob.type !== mime) {
        throw new ExportError("This browser can't write WebP files. Choose PNG or JPEG instead.");
      }
      if (type !== 'jpeg') return blob;
      const data = withDensity(new Uint8Array(await blob.arrayBuffer()), dpi);
      return new Blob([data as BlobPart], { type: mime });
    }
    const writer = new PngWriter({ width, height, dpi, hasAlpha: isTransparent });
    try {
      const context = makeContext(width, Math.min(STRIP, height));
      for (let top = 0; top < height; top += STRIP) {
        const rows = Math.min(STRIP, height - top);
        paint(context, { left: 0, top, width, height: STRIP });
        await writer.write(context.getImageData(0, 0, width, rows).data);
        await onProgress(Math.min(1, (top + rows) / height));
      }
      return await writer.finish();
    } catch (error) {
      writer.abort(error);
      throw error;
    }
  } finally {
    for (const { image } of pictures.values()) image.close();
  }
}

/** Letters of the system as the coverage of their pixels, for a PDF, which cannot hold the font. */
export async function drawLetters(
  node: Extract<Node, { kind: 'text' }>,
  scale: number,
): Promise<Coverage> {
  const { x, y, size, turn } = node;
  const [long, high] = [node.width + size * 0.4, size * 1.7];
  const box = !turn
    ? { x: x - size * 0.2, y: y - size * 1.2, w: long, h: high }
    : turn === 'up'
      ? { x: x - size * 1.2, y: y + size * 0.2 - long, w: high, h: long }
      : { x: x - size * 0.5, y: y - size * 0.2, w: high, h: long };
  const [width, height] = [Math.ceil(box.w * scale), Math.ceil(box.h * scale)];
  const context = makeContext(width, height);
  context.setTransform(width / box.w, 0, 0, height / box.h, 0, 0);
  context.translate(x - box.x, y - box.y);
  if (turn) context.rotate(((turn === 'up' ? -1 : 1) * Math.PI) / 2);
  context.fillStyle = node.color;
  context.font = `100px ${LIVE_FONTS}`;
  const natural = context.measureText(node.text).width || 1;
  context.scale(node.width / natural, node.size / 100);
  context.fillText(node.text, 0, 0);
  const { data } = context.getImageData(0, 0, width, height);
  const alpha = Uint8Array.from({ length: width * height }, (_, i) => data[i * 4 + 3] as number);
  return { box, width, height, alpha, rgb: ownColors(data, node.color) };
}

/** The colors of letters that bring their own, such as emoji, or `null` if all have the given one. */
export function ownColors(data: ArrayLike<number>, color: string): Uint8Array | null {
  const wanted = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
  const rgb = new Uint8Array((data.length / 4) * 3);
  let isOwn = false;
  for (let from = 0, to = 0; from < data.length; from += 4) {
    // Where little of a letter covers a pixel, its color is too coarse to tell.
    const isSolid = (data[from + 3] as number) > 200;
    for (let i = 0; i < 3; i++, to++) {
      const value = data[from + i] as number;
      rgb[to] = value;
      if (isSolid && Math.abs(value - (wanted[i] as number)) > 8) isOwn = true;
    }
  }
  return isOwn ? rgb : null;
}
