import type { Node, Scene } from '../poster/scene.ts';
import { LIVE_FONTS } from '../poster/svg.ts';
import { bytesOf } from './bytes.ts';
import { type Context, hrefsOf, type Pictures, paintScene, type Tile } from './canvas.ts';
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
export type OnProgress = (done: number) => void;

/** Rows drawn at a time: enough to be fast, little enough to fit in every browser. */
const STRIP = 256;
/** Formats that browsers write themselves need one canvas, which has its limits. */
export const MAX_CANVAS = { side: 16_384, area: 120_000_000 } as const;

export const fitsCanvas = (width: number, height: number) =>
  Math.max(width, height) <= MAX_CANVAS.side && width * height <= MAX_CANVAS.area;

function makeContext(width: number, height: number): Context {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('This browser gave no canvas for the export.');
  return context;
}

export async function loadPictures(scene: Scene): Promise<Pictures> {
  const pictures = new Map<string, ImageBitmap>();
  for (const href of hrefsOf(scene)) {
    const blob = new Blob([bytesOf(href) as BlobPart], { type: 'image/jpeg' });
    pictures.set(href, await createImageBitmap(blob));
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
  const scale = width / (scene.width + bleed * 2);
  const paint = (context: Context, tile: Tile) =>
    paintScene(context, scene, { pictures, scale, bleed, isTransparent, tile, makeContext });
  try {
    if (type !== 'png') {
      if (!fitsCanvas(width, height)) throw new Error('This size is only possible as PNG or PDF.');
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('This browser gave no canvas for the export.');
      paint(context, { left: 0, top: 0, width, height });
      onProgress(0.7);
      const mime = `image/${type}`;
      const blob = await canvas.convertToBlob({ type: mime, quality });
      // Browsers that cannot write a format answer with a PNG instead of an error.
      if (blob.type !== mime) throw new Error(`This browser can't write ${type.toUpperCase()}.`);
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
        onProgress(Math.min(1, (top + rows) / height));
      }
      return await writer.finish();
    } catch (error) {
      writer.abort(error);
      throw error;
    }
  } finally {
    for (const picture of pictures.values()) picture.close();
  }
}

/** Letters of the system as the coverage of their pixels, for a PDF, which cannot hold the font. */
export async function drawLetters(
  node: Extract<Node, { kind: 'text' }>,
  scale: number,
): Promise<Coverage> {
  const box = {
    x: node.x - node.size * 0.2,
    y: node.y - node.size * 1.2,
    w: node.width + node.size * 0.4,
    h: node.size * 1.7,
  };
  const [width, height] = [Math.ceil(box.w * scale), Math.ceil(box.h * scale)];
  const context = makeContext(width, height);
  context.setTransform(width / box.w, 0, 0, height / box.h, 0, 0);
  context.translate(node.x - box.x, node.y - box.y);
  context.font = `100px ${LIVE_FONTS}`;
  const natural = context.measureText(node.text).width || 1;
  context.scale(node.width / natural, node.size / 100);
  context.fillText(node.text, 0, 0);
  const { data } = context.getImageData(0, 0, width, height);
  const alpha = Uint8Array.from({ length: width * height }, (_, i) => data[i * 4 + 3] as number);
  return { box, width, height, alpha };
}
