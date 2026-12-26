import type { Region, Rgb, Swatch } from '../core/color.ts';
import { GRID_COLUMNS, GRID_ROWS, PALETTE_SIZE, PROFILE_ROWS } from '../core/color.ts';
import { DEMO_DURATION, DEMO_HEIGHT, DEMO_WIDTH } from '../core/demo.ts';
import type { Frame } from '../core/film.ts';
import { MAX_DURATION } from '../core/sampling.ts';
import { scenesOf, describe as traitsOf } from '../core/scan.ts';
import { indexAt, type Scan, type Selection, select } from '../core/selection.ts';
import type { Edition } from '../doc/document.ts';
import {
  bool,
  DocError,
  list,
  num,
  oneOf,
  orNull,
  pattern,
  type Read,
  shape,
  text,
} from '../doc/read.ts';
import type { Accuracy } from '../engine/source.ts';
import { bytesOf, jpegInfo } from '../export/bytes.ts';

/** Moments that an import reads, spread evenly over the film. Posters choose from these. */
export const SCAN_SIZE = 240;
/** The most moments a film can have, with those that were read afterwards. */
export const MAX_FRAMES = 600;

/** What is known about a film besides its frames. */
export interface FilmFacts {
  /** The name of the file, or `null` for the built-in demo. */
  name: string | null;
  /** Bytes of the file. With its name, this tells whether a file is the same film. */
  size: number;
  duration: number;
  width: number;
  height: number;
  /** Mean number of pictures per second, 0 if it is not known. */
  rate: number;
  /** Such as `MP4, avc`. */
  coding: string;
  accuracy: Accuracy;
  /** Black bars around the picture: measured with it on request, or left out. */
  keepBars: boolean;
  crop: Region | null;
}

/** A film as the app keeps it: moments with their colors and small pictures, never the video. */
export interface FilmScan extends FilmFacts, Scan {
  id: string;
  /** How many moments a running import will have read in the end, or `null` once it is done. */
  expected: number | null;
}

export const isDemo = (film: FilmFacts): boolean => film.name === null;

export const completeFilm = (id: string, facts: FilmFacts, frames: readonly Frame[]): FilmScan => ({
  ...{ id, ...facts, frames, expected: null },
  ...{ traits: traitsOf(frames), scenes: scenesOf(frames, facts.duration) },
});

/** A film that is still being read. Its traits and scenes come with the last frame. */
export const partialFilm = (
  id: string,
  facts: FilmFacts,
  frames: readonly Frame[],
  expected: number,
): FilmScan => ({ id, ...facts, frames, expected, traits: [], scenes: [] });

export const DEMO_FACTS: FilmFacts = {
  ...{ name: null, size: 0, duration: DEMO_DURATION, width: DEMO_WIDTH, height: DEMO_HEIGHT },
  ...{ rate: 0, coding: 'Drawn by the app', accuracy: 'exact', keepBars: false, crop: null },
};

/** Frames of both lists in the order of the film. Where both have a moment, the new one counts. */
export function mergeFrames(old: readonly Frame[], more: readonly Frame[]): Frame[] {
  const all = [...more, ...old].sort((a, b) => a.time - b.time);
  const isNew = new Set(more);
  const merged: Frame[] = [];
  for (const frame of all) {
    const last = merged.at(-1);
    if (last && frame.time - last.time <= 0.002) {
      if (isNew.has(frame) && !isNew.has(last)) merged[merged.length - 1] = frame;
    } else merged.push(frame);
  }
  return merged;
}

/**
 * The samples of a poster in its order. While a film is being read they are spread evenly, with
 * `null` for moments that have not been reached. Empty if the selection leaves nothing.
 */
export function samplesOf(
  film: FilmScan,
  selection: Selection,
  edition: Edition,
): (Frame | null)[] {
  if (film.expected === null) {
    return select(film, selection, edition > 1).map((i) => film.frames[i] as Frame);
  }
  const { expected, frames } = film;
  const count = Math.min(selection.count, expected);
  // The same moments that an even selection takes in the end, so that little moves then: only what a
  // rule leaves out, which is known once everything has been read.
  return Array.from({ length: count }, (_, n) => {
    return frames[Math.ceil(((n + 0.5) * expected) / count) - 1] ?? null;
  });
}

/** The frames that were put into the poster by hand, which artworks with a few pictures show first. */
export function keptOf({ frames }: FilmScan, selection: Selection): ReadonlySet<Frame> {
  if (selection.mode === 'manual') return new Set();
  const times = [...selection.included, ...selection.replaced.map(([, shown]) => shown)];
  return new Set(times.flatMap((time) => frames[indexAt(frames, time)] ?? []));
}

const byte: Read<number> = (value, path) => Math.round(num(0, 255)(value, path));
const exactly =
  <T>(read: Read<T>, length: number): Read<T[]> =>
  (value, path) => {
    const all = list(read, length)(value, path);
    if (all.length !== length) throw new DocError(path, `does not have ${length} entries.`);
    return all;
  };
const rgb: Read<Rgb> = (value, path) => exactly(byte, 3)(value, path) as unknown as Rgb;
const share = num(0, 1);
/** Lightness can go a little over 1 through rounding. */
const lightness = num(-0.01, 1.01);
/** Room for a small picture of 512 pixels with a lot of detail. */
const MAX_PICTURE = 1_500_000;
const JPEG = /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/;
/** Pixels on the longest side of a small picture, with room to spare. */
const MAX_SIDE = 1024;
/** Letters of a data URL that are read for the size of a picture: its beginning and 24 kB. */
const HEAD = 'data:image/jpeg;base64,'.length + 32_768;

/** A few bytes can claim a picture that fills the memory, so its size is read before it is drawn. */
function isSmall(href: string): boolean {
  try {
    const { width, height } = jpegInfo(bytesOf(href.slice(0, HEAD)));
    return Math.min(width, height) > 0 && Math.max(width, height) <= MAX_SIDE;
  } catch {
    return false;
  }
}

const frame = shape<Frame>({
  time: num(0, MAX_DURATION),
  picture: (value, path) => {
    if (typeof value === 'string' && value.length > MAX_PICTURE) {
      throw new DocError(path, 'is too large.');
    }
    if (value === '') return '';
    const href = pattern(JPEG, 'a JPEG picture')(value, path);
    if (!isSmall(href)) throw new DocError(path, 'is not a small picture.');
    return href;
  },
  aspect: num(0.02, 50),
  ...{ average: rgb, dominant: rgb, vivid: rgb, muted: rgb, typical: rgb },
  ...{ highlight: rgb, shadow: rgb, dominantShare: share, chroma: share },
  light: shape<Frame['light']>({ low: lightness, mean: lightness, high: lightness }),
  palette: list(shape<Swatch>({ rgb, share: num(0, 1.001) }), PALETTE_SIZE),
  profile: exactly(rgb, PROFILE_ROWS),
  grid: exactly(byte, GRID_COLUMNS * GRID_ROWS * 3),
});

const side = num(1, 100_000);
const whole = num(0, 100_000);
const facts = {
  name: orNull(text(1000)),
  size: num(0, Number.MAX_SAFE_INTEGER),
  duration: num(0.001, MAX_DURATION + 1),
  ...{ width: side, height: side, rate: num(0, 10_000), coding: text(100) },
  accuracy: oneOf<Accuracy>('exact', 'checked', 'unverified'),
  keepBars: bool,
  crop: orNull(shape<Region>({ x: whole, y: whole, w: side, h: side })),
};

/** What is stored of a film. The rest is worked out again from the frames. */
export type StoredFilm = FilmFacts & { frames: readonly Frame[] };

export function storedFilm(film: FilmScan): StoredFilm {
  const { id: _, traits: _t, scenes: _s, expected: _e, ...stored } = film;
  return stored;
}

/** Turns stored data into a film, or throws a `DocError` that says what is wrong with it. */
export function readFilm(value: unknown, id: string): FilmScan {
  const { frames, ...rest } = shape<StoredFilm>({ ...facts, frames: list(frame, MAX_FRAMES) })(
    value,
    'film',
  );
  if (frames.length === 0) throw new DocError('film.frames', 'is empty.');
  frames.forEach((f, i) => {
    // Moments are looked up by halving, which only works if their times rise.
    if (i > 0 && f.time <= (frames[i - 1] as Frame).time) {
      throw new DocError(`film.frames[${i}].time`, 'does not come after the one before it.');
    }
    if (f.palette.length === 0) throw new DocError(`film.frames[${i}].palette`, 'is empty.');
  });
  return completeFilm(id, rest, frames);
}
