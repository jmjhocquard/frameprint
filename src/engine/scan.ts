import { findPicture, holds, litRegion } from '../core/bars.ts';
import { measureFrame, type Region } from '../core/color.ts';
import type { Frame } from '../core/film.ts';
import { videoError } from './errors.ts';

/** Frames are measured at full size up to this many pixels on the longest side. */
export const MEASURE_SIDE = 1920;
/** Longest side of the small pictures that are kept with a film. */
export const PICTURE_SIDE = 512;
const PICTURE_QUALITY = 0.85;
/** Frames looked at before the scan starts, to find black bars. */
const PROBES = 8;

export interface Size {
  width: number;
  height: number;
}

type Canvas = HTMLCanvasElement | OffscreenCanvas;
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const shrink = (width: number, height: number, side: number): Size => {
  const scale = Math.min(1, side / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
};

/** Works in the page and in a worker, where there is no document. */
function makeCanvas(size: Size, options?: CanvasRenderingContext2DSettings): Context {
  const canvas: Canvas =
    typeof document === 'undefined'
      ? new OffscreenCanvas(size.width, size.height)
      : Object.assign(document.createElement('canvas'), size);
  const context = canvas.getContext('2d', options) as Context | null;
  if (!context) throw new Error('Canvas 2D is not available in this browser.');
  return context;
}

async function toDataUrl(canvas: Canvas, quality: number): Promise<string> {
  if (!(canvas instanceof OffscreenCanvas)) return canvas.toDataURL('image/jpeg', quality);
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Draws the current picture of a decoder over the whole of a canvas. */
export type Paint = (context: Context, width: number, height: number) => void;

/** The one picture that is being looked at, at the size it is measured. */
export class Easel {
  readonly width: number;
  readonly height: number;
  /** Whether anything at all has been painted yet. */
  hasDrawn = false;
  private readonly full: Context;
  private readonly small: Context;

  constructor(picture: Size, side = MEASURE_SIDE) {
    const size = shrink(picture.width, picture.height, side);
    this.width = size.width;
    this.height = size.height;
    this.full = makeCanvas(size, { willReadFrequently: true });
    this.small = makeCanvas({ width: 1, height: 1 });
  }

  /** On black, as players show it, or earlier frames would shine through a transparent video. */
  read(paint: Paint): Uint8ClampedArray {
    if (!this.hasDrawn) {
      this.full.clearRect(0, 0, this.width, this.height);
      paint(this.full, this.width, this.height);
      const { data } = this.full.getImageData(0, 0, this.width, this.height);
      this.hasDrawn = data.some((value, i) => i % 4 === 3 && value > 0);
    }
    this.full.fillStyle = '#000';
    this.full.fillRect(0, 0, this.width, this.height);
    paint(this.full, this.width, this.height);
    return this.full.getImageData(0, 0, this.width, this.height).data;
  }

  /** The given part of the last picture that was read, as a JPEG. */
  picture({ x, y, w, h }: Region, side = PICTURE_SIDE, quality = PICTURE_QUALITY): Promise<string> {
    const { canvas } = this.small;
    Object.assign(canvas, shrink(w, h, side));
    this.small.imageSmoothingQuality = 'high';
    this.small.drawImage(this.full.canvas, x, y, w, h, 0, 0, canvas.width, canvas.height);
    return toDataUrl(canvas, quality);
  }

  release() {
    this.full.canvas.width = 1;
    this.small.canvas.width = 1;
  }
}

/** A decoded picture and the time its frame starts, in seconds on the film's own clock. */
export interface Shown {
  time: number;
  paint: Paint;
}

export interface ScanOptions {
  /** Measure black bars as part of the picture instead of leaving them out. */
  keepBars: boolean;
  /** What an earlier scan of the film found, so that later readings show the same part of it. */
  crop?: Region | null;
  onFrame: (frame: Frame, index: number) => void;
}

export interface Scanned {
  frames: Frame[];
  /** Where the picture is, on a canvas of `MEASURE_SIDE`, if there are black bars around it. */
  crop: Region | null;
}

/**
 * Measures the pictures at the given times, which have to rise. `decode` yields one picture for
 * every time. The scan starts over if the picture turns out to be larger than the first look said.
 */
export async function scanFrames(
  size: Size,
  times: readonly number[],
  decode: (times: readonly number[]) => AsyncIterable<Shown>,
  { keepBars, crop: known, onFrame }: ScanOptions,
): Promise<Scanned> {
  const easel = new Easel(size);
  const { width, height } = easel;
  try {
    let crop: Region | null = known ?? null;
    if (!keepBars && known === undefined) {
      const lit: (Region | null)[] = [];
      const step = Math.max(1, times.length / PROBES);
      const probes = times.filter((_, i) => Math.floor(i / step) !== Math.floor((i - 1) / step));
      for await (const { paint } of decode(probes)) {
        const region = litRegion(easel.read(paint), width, height);
        lit.push(region);
        // A picture that reaches all four edges settles it: this film has no bars.
        if (region && region.w === width && region.h === height) break;
      }
      crop = findPicture(lit, width, height);
    }
    for (;;) {
      const frames: Frame[] = [];
      const region: Region = crop ?? { x: 0, y: 0, w: width, h: height };
      let isWhole = true;
      for await (const { time, paint } of decode(times)) {
        const data = easel.read(paint);
        if (crop && !known && !holds(crop, litRegion(data, width, height))) {
          // Something is shown where the bars were, so they are part of the picture after all.
          isWhole = false;
          break;
        }
        const frame: Frame = {
          time,
          picture: await easel.picture(region),
          aspect: region.w / region.h,
          ...measureFrame(data, width, region),
        };
        frames.push(frame);
        onFrame(frame, frames.length - 1);
      }
      if (isWhole) {
        // Better no poster than a black one that looks like a measurement.
        if (!easel.hasDrawn) throw videoError('codec');
        return { frames, crop };
      }
      crop = null;
    }
  } finally {
    easel.release();
  }
}
