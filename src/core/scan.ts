import { findScenes } from './acts.ts';
import { GRID_COLUMNS, GRID_ROWS, type Lab, labDistance, toLab } from './color.ts';
import type { Frame } from './film.ts';

/** What a moment of the film is like, beyond its colors. */
export interface Trait {
  /** Almost nothing can be seen. */
  dark: boolean;
  /** One even tone: a title card without a title, a flash, or the middle of a fade. */
  flat: boolean;
  /** On the way to black or white, or back. */
  fade: boolean;
  /** Looks the same as the moment before it. */
  repeat: boolean;
  /** How different it looks from the moment before it, in OKLab. The first one counts as new. */
  change: number;
}

/** A run of moments that look alike, with the times at which it starts and ends. */
export interface Scene {
  from: number;
  to: number;
  start: number;
  end: number;
}

const DARK = 0.3;
const FLAT = 0.05;
/** Two pictures whose cells differ less than this on average are one picture to the eye. */
const REPEAT = 0.012;
/** A fade takes the light of a picture down, or up, by at least this much a step. */
const FADE_STEP = 0.04;
const SCENE_LIMIT = 24;
/** Neighboring passages whose average and dominant colors differ by less in sum are one scene. */
const ONE_SCENE = 0.05;

const cells = new WeakMap<Frame, readonly Lab[]>();
function labCells(frame: Frame): readonly Lab[] {
  const known = cells.get(frame);
  if (known) return known;
  const made = Array.from({ length: GRID_COLUMNS * GRID_ROWS }, (_, i) =>
    toLab([
      frame.grid[i * 3] as number,
      frame.grid[i * 3 + 1] as number,
      frame.grid[i * 3 + 2] as number,
    ]),
  );
  cells.set(frame, made);
  return made;
}

/** The mean difference between two pictures, cell by cell, so a moved shape counts as change. */
export function difference(p: Frame, q: Frame): number {
  const [a, b] = [labCells(p), labCells(q)];
  return a.reduce((sum, lab, i) => sum + labDistance(lab, b[i] as Lab), 0) / a.length;
}

const isFlat = ({ light }: Frame) => light.high - light.low < FLAT;
const isDark = ({ light }: Frame) => light.high < DARK;

export function describe(frames: readonly Frame[]): Trait[] {
  return frames.map((frame, i) => {
    const before = frames[i - 1];
    const after = frames[i + 1];
    const change = before ? difference(before, frame) : 1;
    // A fade leads, without turning back, to or from a picture with nothing in it.
    const leads = (next: Frame | undefined, other: Frame | undefined) => {
      // Without a neighbor on the other side there is no telling a fade from a cut.
      if (!next || !other || !(isFlat(next) || isDark(next))) return false;
      const step = next.light.high - frame.light.high;
      const onward = frame.light.high - other.light.high;
      return Math.abs(step) >= FADE_STEP && step * onward > 0;
    };
    const isEmpty = isFlat(frame);
    return {
      dark: isDark(frame),
      flat: isEmpty,
      fade: !isEmpty && (leads(after, before) || leads(before, after)),
      repeat: i > 0 && change < REPEAT,
      change,
    };
  });
}

/** Splits the film into passages that look alike. `end` is the length of the film. */
export function scenesOf(frames: readonly Frame[], end: number, limit = SCENE_LIMIT): Scene[] {
  const shortest = Math.max(2, Math.round(frames.length * 0.012));
  const middle = (i: number) => ((frames[i - 1] as Frame).time + (frames[i] as Frame).time) / 2;
  return findScenes(frames, limit, shortest, ONE_SCENE).map(({ from, to }) => ({
    from,
    to,
    start: from === 0 ? (frames[0]?.time ?? 0) : middle(from),
    end: to === frames.length ? end : middle(to),
  }));
}
