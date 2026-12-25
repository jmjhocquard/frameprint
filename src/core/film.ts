import { type FrameColor, type Method, measureFrame, toHex } from './color.ts';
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

/** One moment of the demo, drawn and measured like a frame of a video. */
export function drawSample(time: number, encode: Encode): Frame {
  const data = drawDemoFrame(time, DEMO_WIDTH, DEMO_HEIGHT);
  const picture = encode(data, DEMO_WIDTH, DEMO_HEIGHT);
  const aspect = DEMO_WIDTH / DEMO_HEIGHT;
  return { time, picture, aspect, ...measureFrame(data, DEMO_WIDTH) };
}

export const sampleDemo = (count: number, encode: Encode): Frame[] =>
  sampleTimes(DEMO_DURATION, count).map((time) => drawSample(time, encode));

/** The longest the demo keeps the page waiting, in milliseconds: less than one screen refresh. */
const TURN = 12;

/** The same as `sampleDemo`, but the page stays usable meanwhile and the work can be canceled. */
export async function sampleDemoInTurns(
  count: number,
  encode: Encode,
  signal: AbortSignal,
  onFrame: (frame: Frame, index: number) => void,
): Promise<Frame[]> {
  const frames: Frame[] = [];
  let since = performance.now();
  for (const time of sampleTimes(DEMO_DURATION, count)) {
    if (performance.now() - since > TURN) {
      await new Promise((resolve) => setTimeout(resolve));
      signal.throwIfAborted();
      since = performance.now();
    }
    const frame = drawSample(time, encode);
    frames.push(frame);
    onFrame(frame, frames.length - 1);
  }
  return frames;
}

export function frameHex(frame: FrameColor, method: Method): string {
  return toHex(frame[method]);
}
