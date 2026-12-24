import { type FrameColor, measureFrame, toHex } from './color.ts';
import type { Method } from './compose.ts';
import { DEMO_DURATION, DEMO_HEIGHT, DEMO_WIDTH, drawDemoFrame } from './demo.ts';
import { sampleTimes } from './sampling.ts';

export interface Frame extends FrameColor {
  time: number;
  /** The sampled picture as a small JPEG data URL, without any black bars. */
  picture: string;
  /** Width of the picture divided by its height. */
  aspect: number;
}

/** Turns RGBA pixels into a picture URL. Only a browser can do this, so tests pass their own. */
export type Encode = (data: Uint8ClampedArray, width: number, height: number) => string;

export function sampleDemo(count: number, encode: Encode): Frame[] {
  return sampleTimes(DEMO_DURATION, count).map((time) => {
    const data = drawDemoFrame(time, DEMO_WIDTH, DEMO_HEIGHT);
    const picture = encode(data, DEMO_WIDTH, DEMO_HEIGHT);
    const aspect = DEMO_WIDTH / DEMO_HEIGHT;
    return { time, picture, aspect, ...measureFrame(data, DEMO_WIDTH) };
  });
}

export function frameHex(frame: FrameColor, method: Method): string {
  return toHex(frame[method]);
}
