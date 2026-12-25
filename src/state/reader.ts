import { DEMO_DURATION, drawDemoFrame } from '../core/demo.ts';
import { createEncoder } from '../core/encoder.ts';
import { drawSample, type Encode, type Frame } from '../core/film.ts';
import { midpoints } from '../core/sampling.ts';
import type { FilmInfo } from '../engine/protocol.ts';
import { FilmSource } from '../engine/source.ts';
import { DEMO_FACTS, type FilmFacts, type FilmScan } from './film.ts';

export interface WholeOptions {
  count: number;
  keepBars: boolean;
  signal: AbortSignal;
  /** Called once the film is open, with the number of moments that will be read. */
  onOpen(facts: FilmFacts, expected: number): void;
  /** Reading can start over, so the index says which frame this one follows. */
  onFrame(frame: Frame, index: number): void;
}

/** Moments to read from a film that is known already. */
export type Wanted = { times: readonly number[] } | { from: number; to: number; count: number };

/** A moment, and how long the longest side of its picture should be in pixels. */
export interface StillRequest {
  time: number;
  side: number;
}

/** Everything the app asks of a film's file. `null` stands for the built-in demo. */
export interface FilmReader {
  whole(file: File | null, options: WholeOptions): Promise<{ facts: FilmFacts; frames: Frame[] }>;
  more(film: FilmScan, file: File | null, wanted: Wanted, signal: AbortSignal): Promise<Frame[]>;
  /** Large pictures of some moments, by time. */
  stills(
    film: FilmScan,
    file: File | null,
    wanted: readonly StillRequest[],
    signal: AbortSignal,
    onStill?: (done: number) => void,
  ): Promise<Map<number, string>>;
}

const factsOf = (file: File, info: FilmInfo, keepBars: boolean): FilmFacts => ({
  ...{ name: file.name, size: file.size, duration: info.duration, keepBars, crop: null },
  ...{ width: info.width, height: info.height, rate: info.rate, accuracy: 'exact' },
  coding: [info.container, info.codec].filter(Boolean).join(', '),
});

/** The longest that drawing the demo keeps the page waiting, in milliseconds. */
const TURN = 12;

async function drawDemo(
  times: readonly number[],
  encode: Encode,
  signal: AbortSignal,
  onFrame?: (frame: Frame, index: number) => void,
): Promise<Frame[]> {
  const frames: Frame[] = [];
  let since = performance.now();
  for (const time of times) {
    if (performance.now() - since > TURN) {
      await new Promise((resolve) => setTimeout(resolve));
      signal.throwIfAborted();
      since = performance.now();
    }
    const frame = drawSample(time, encode);
    frames.push(frame);
    onFrame?.(frame, frames.length - 1);
  }
  return frames;
}

/** The demo changes slowly, so half as many moments as in a video show all of it. */
const DEMO_SCAN = 120;

const timesOf = (wanted: Wanted) =>
  'times' in wanted
    ? [...wanted.times]
    : midpoints(wanted.to - wanted.from, wanted.count).map((time) => wanted.from + time);

async function withSource<T>(
  file: File,
  signal: AbortSignal,
  use: (source: FilmSource) => Promise<T>,
): Promise<T> {
  const source = await FilmSource.open(file, signal);
  try {
    return await use(source);
  } finally {
    source.close();
  }
}

export const browserReader: FilmReader = {
  async whole(file, { count, keepBars, signal, onOpen, onFrame }) {
    if (!file) {
      onOpen(DEMO_FACTS, DEMO_SCAN);
      const times = midpoints(DEMO_DURATION, DEMO_SCAN);
      const frames = await drawDemo(times, createEncoder(), signal, onFrame);
      return { facts: DEMO_FACTS, frames };
    }
    return withSource(file, signal, async (source) => {
      const facts = factsOf(file, source.info, keepBars);
      const moments = await source.moments(count, signal);
      onOpen(facts, moments.length);
      const { frames, crop } = await source.scan(moments, { signal, keepBars, onFrame });
      // How sure the times are is known only after reading: the way of decoding may have changed.
      return { facts: { ...facts, crop, accuracy: source.accuracy }, frames };
    });
  },

  async more(film, file, wanted, signal) {
    if (film.name === null) return drawDemo(timesOf(wanted), createEncoder(), signal);
    if (!file) throw new Error('The file of this film is not open.');
    return withSource(file, signal, async (source) => {
      const moments =
        'times' in wanted
          ? await source.at([...wanted.times], signal)
          : await source.moments(wanted.count, signal, wanted.from, wanted.to);
      const { keepBars, crop } = film;
      const { frames } = await source.scan(moments, {
        ...{ signal, keepBars, crop },
        onFrame: () => undefined,
      });
      return frames;
    });
  },

  async stills(film, file, wanted, signal, onStill) {
    const stills = new Map<number, string>();
    if (film.name === null) {
      const encode = createEncoder();
      for (const { time, side } of wanted) {
        const width = Math.min(side, 1920);
        const height = Math.round((width * film.height) / film.width);
        await new Promise((resolve) => setTimeout(resolve));
        signal.throwIfAborted();
        stills.set(time, encode(drawDemoFrame(time, width, height), width, height));
        onStill?.(stills.size);
      }
      return stills;
    }
    if (!file) return stills;
    return withSource(file, signal, async (source) => {
      for (const { time, side } of wanted) {
        stills.set(time, await source.still(time, film.crop, side, signal));
        onStill?.(stills.size);
      }
      return stills;
    });
  },
};
