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
  /** One of the pages of names at the end of the film. */
  credits: boolean;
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

/* The names at the end of a film */

/** Letters are far lighter than any part of the page they stand on, because they are so thin. */
const LETTERS = 0.14;
/** Nothing before this part of the film is taken for its end. */
const LATE = 0.7;
/** So many pages close together are credits. A single one can be a letter or a street at night. */
const PAGES = 3;
const NEAR = 3;

/** How different neighboring cells of a picture are on average. */
function roughness(frame: Frame): number {
  const all = labCells(frame);
  let [sum, count] = [0, 0];
  all.forEach((lab, i) => {
    for (const step of [(i + 1) % GRID_COLUMNS ? 1 : 0, GRID_COLUMNS]) {
      const other = step && all[i + step];
      if (!other) continue;
      sum += labDistance(lab, other);
      count++;
    }
  });
  return sum / count;
}

function lookOf(frame: Frame) {
  const { light, highlight, palette, chroma } = frame;
  const lights = labCells(frame)
    .map(([L]) => L)
    .sort((a, b) => a - b);
  const lightest = lights[Math.floor(lights.length * 0.95)] as number;
  const ground = palette[0];
  return {
    isPage: light.low < 0.3 && toLab(highlight)[0] - lightest > LETTERS,
    /** Mostly black, like a card with a logo or a few words. */
    isCard:
      isDark(frame) ||
      (!!ground && ground.share > 0.55 && toLab(ground.rgb)[0] < 0.25 && chroma < 0.05),
    /** A smooth ground of any color, without strong lights. */
    isPlain: light.high < 0.75 && roughness(frame) < 0.045,
  };
}

/**
 * Which moments are credits: at least a few pages of small letters on a dark ground, in the last part
 * of the film, and whatever cards and smooth grounds they run on from and into. It would rather leave
 * some in than take a picture out: letters over a picture, and light pages, are not found.
 */
export function creditsOf(frames: readonly Frame[]): boolean[] {
  const found = frames.map(() => false);
  const late = frames.findIndex(({ time }) => time >= (frames.at(-1)?.time ?? 0) * LATE);
  const looks = frames.map((frame, i) => (i < late ? null : lookOf(frame)));
  const pages = looks.flatMap((look, i) => (look?.isPage ? [i] : []));
  const groups: number[][] = [];
  for (const i of pages) {
    const last = groups.at(-1);
    if (last && i - (last.at(-1) as number) <= NEAR) last.push(i);
    else groups.push([i]);
  }
  const goesOn = (i: number, from: number) => {
    const look = looks[i];
    if (!look) return false;
    if (look.isPage || look.isCard) return true;
    return look.isPlain && difference(frames[i] as Frame, frames[from] as Frame) < 0.1;
  };
  for (const group of groups) {
    if (group.length < PAGES) continue;
    let [from, to] = [group[0] as number, group.at(-1) as number];
    while (goesOn(from - 1, from)) from--;
    while (goesOn(to + 1, to)) to++;
    found.fill(true, from, to + 1);
  }
  // What is left between two parts of the credits belongs to them.
  for (let i = 0, last = -1; i < found.length; i++) {
    if (!found[i]) continue;
    if (last >= 0 && i - last <= NEAR) found.fill(true, last, i);
    last = i;
  }
  return found;
}

const isFlat = ({ light }: Frame) => light.high - light.low < FLAT;
export const isDark = ({ light }: Frame) => light.high < DARK;

export function describe(frames: readonly Frame[]): Trait[] {
  const credits = creditsOf(frames);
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
      credits: credits[i] as boolean,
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
