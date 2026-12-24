import { type FrameColor, measureFrame, toHex } from './color.ts';
import type { Method } from './compose.ts';
import { DEMO_DURATION, drawDemoFrame } from './demo.ts';
import { sampleTimes } from './sampling.ts';

/** Longest side, in pixels, of the buffer each frame is reduced to before it is measured. */
export const BUFFER_SIDE = 160;

export interface FramePixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}
export interface Frame extends FrameColor {
  time: number;
  pixels: FramePixels;
}

export function measure(time: number, pixels: FramePixels): Frame {
  return { time, pixels, ...measureFrame(pixels.data) };
}

export function sampleDemo(count: number): Frame[] {
  const width = BUFFER_SIDE;
  const height = 90;
  return sampleTimes(DEMO_DURATION, count).map((time) =>
    measure(time, { width, height, data: drawDemoFrame(time, width, height) }),
  );
}

export function frameHex(frame: Frame, method: Method): string {
  return toHex(frame[method]);
}
