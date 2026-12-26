import { type Picture, paintScene, picturesOf } from '../export/canvas.ts';
import type { Scene } from '../poster/scene.ts';

/** Small copies of the film's pictures, shared by all thumbnails. The oldest go first. */
const cache = new Map<string, Promise<ImageBitmap | null>>();
const MAX_KEPT = 400;
const SIDE = 128;

async function loadImage(href: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = href;
  await image.decode();
  return image;
}

function smallPicture(href: string): Promise<ImageBitmap | null> {
  const known = cache.get(href);
  if (known) return known;
  const made = (async () => {
    const image = await loadImage(href);
    const scale = Math.min(1, SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    return createImageBitmap(image, {
      resizeWidth: Math.max(1, Math.round(image.naturalWidth * scale)),
      resizeHeight: Math.max(1, Math.round(image.naturalHeight * scale)),
      resizeQuality: 'medium',
    });
  })().catch(() => null);
  cache.set(href, made);
  if (cache.size > MAX_KEPT) cache.delete(cache.keys().next().value as string);
  return made;
}

interface ThumbOptions {
  bleed?: number;
  isTransparent?: boolean;
  /** Takes the pictures as they are stored, for a drawing that is not that small. */
  isLarge?: boolean;
  signal?: AbortSignal;
}

/** The size of a drawing whose longest side is `side` pixels. */
export function thumbSize(scene: Scene, side: number, bleed = 0) {
  const [across, down] = [scene.width + bleed * 2, scene.height + bleed * 2];
  const scale = side / Math.max(across, down);
  return { width: Math.round(across * scale), height: Math.round(down * scale) };
}

/** Paints a scene into a canvas whose longest side becomes `side` pixels. */
export async function drawThumb(
  canvas: HTMLCanvasElement,
  scene: Scene,
  side: number,
  { bleed = 0, isTransparent = false, isLarge = false, signal }: ThumbOptions = {},
) {
  const hrefs = [...picturesOf(scene).keys()];
  const large = (href: string) =>
    loadImage(href)
      .then((image) => createImageBitmap(image))
      .catch(() => null);
  const load = isLarge ? large : smallPicture;
  const loaded = await Promise.all(hrefs.map(load));
  // Small ones are kept for the next drawing, large ones take too much memory for that.
  const release = () => {
    if (isLarge) for (const image of loaded) image?.close();
  };
  if (signal?.aborted) return release();
  const pictures = new Map<string, Picture>();
  hrefs.forEach((href, i) => {
    const image = loaded[i];
    if (!image) return;
    const { width, height } = image;
    pictures.set(href, { image, left: 0, top: 0, width, height });
  });
  Object.assign(canvas, thumbSize(scene, side, bleed));
  const scale = [
    canvas.width / (scene.width + bleed * 2),
    canvas.height / (scene.height + bleed * 2),
  ] as const;
  const context = canvas.getContext('2d');
  if (!context) return release();
  const tile = { left: 0, top: 0, width: canvas.width, height: canvas.height };
  paintScene(context, scene, {
    ...{ pictures, scale, bleed, isTransparent, tile },
    makeContext(width, height) {
      const layer = document.createElement('canvas');
      Object.assign(layer, { width, height });
      return layer.getContext('2d') as CanvasRenderingContext2D;
    },
  });
  release();
}

/* Thumbnails are made one after another while nothing else is going on. */

type Task = () => Promise<void>;
const waiting = new Map<object, Task>();
let isBusy = false;

/** `requestIdleCallback` is not in every browser. */
const whenIdle = (then: () => void) =>
  'requestIdleCallback' in window
    ? window.requestIdleCallback(then, { timeout: 400 })
    : setTimeout(then, 30);

function next() {
  if (isBusy) return;
  const [entry] = waiting;
  if (!entry) return;
  isBusy = true;
  const [key, task] = entry;
  waiting.delete(key);
  whenIdle(() => {
    void task()
      .catch(() => undefined)
      .finally(() => {
        isBusy = false;
        next();
      });
  });
}

/** Puts a drawing in the queue. Another one with the same key takes its place. */
export function queueThumb(key: object, task: Task): () => void {
  waiting.delete(key);
  waiting.set(key, task);
  next();
  return () => waiting.delete(key);
}
