import { GRID_COLUMNS, GRID_ROWS, type Lab, toLab } from '../core/color.ts';
import type { Frame } from '../core/film.ts';

/**
 * Which picture of a film carries a poster, and which part of it has to stay in view. Everything is
 * worked out from what is kept of a frame: its grid of colors, its light, its main colors, and how
 * many bytes its small picture takes, which says whether it is sharp.
 */

export type Focus = readonly [x: number, y: number];

/** The best part of a picture for a box of some shape. Its values run from 0 to 1. */
interface Cut {
  focus: Focus;
  /** How much stands out from the rest of the picture inside the part. */
  subject: number;
  /** How much of it has the colors of skin, or of sand and wood: this is no search for faces. */
  skin: number;
  detail: number;
  blown: number;
  black: number;
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));
/** Colors count for more than light, or every shadow would be a subject. */
const apart = (p: Lab, q: Lab) => Math.hypot(p[0] - q[0], (p[1] - q[1]) * 2, (p[2] - q[2]) * 2);
const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1] as number;

function isWarm([L, a, b]: Lab): boolean {
  const [chroma, hue] = [Math.hypot(a, b), (Math.atan2(b, a) * 180) / Math.PI];
  return L > 0.38 && L < 0.8 && chroma > 0.025 && chroma < 0.12 && hue > 20 && hue < 72;
}

interface Cell {
  lab: Lab;
  /** How far it is from the outer cells of its row: skies and grounds run on, people do not. */
  out: number;
  edge: number;
  isWarm: boolean;
}
const OUTER = [0, 1, 2, 3, 12, 13, 14, 15];

interface Known {
  cells: readonly Cell[];
  cuts: Map<number, Cut>;
}
const known = new WeakMap<Frame, Known>();
const MAX_CUTS = 40;

function knownOf(frame: Frame): Known {
  const found = known.get(frame);
  if (found) return found;
  const { grid } = frame;
  const labs = Array.from({ length: GRID_COLUMNS * GRID_ROWS }, (_, i) =>
    toLab([grid[i * 3] as number, grid[i * 3 + 1] as number, grid[i * 3 + 2] as number]),
  );
  const usual = Array.from({ length: GRID_ROWS }, (_, row) => {
    const outer = OUTER.map((column) => labs[row * GRID_COLUMNS + column] as Lab);
    return [0, 1, 2].map((k) => median(outer.map((lab) => lab[k] as number))) as unknown as Lab;
  });
  const cells = labs.map((lab, i): Cell => {
    const row = Math.floor(i / GRID_COLUMNS);
    const [right, below] = [(i + 1) % GRID_COLUMNS ? labs[i + 1] : null, labs[i + GRID_COLUMNS]];
    // What stands out in the dark is hardly seen.
    const seen = 0.35 + 0.65 * clamp((lab[0] - 0.15) / 0.45);
    return {
      lab,
      out: apart(lab, usual[row] as Lab) * seen,
      edge: (right ? apart(lab, right) : 0) + (below ? apart(lab, below) : 0),
      isWarm: isWarm(lab),
    };
  });
  const made = { cells, cuts: new Map() };
  known.set(frame, made);
  return made;
}

const PLACES = 20;

/** Looks at the part of a picture that a box of shape `aspect` shows with the given focus. */
function look(cells: readonly Cell[], w: number, h: number, place: number, isAcross: boolean): Cut {
  const [left, top] = isAcross ? [place * (GRID_COLUMNS - w), 0] : [0, place * (GRID_ROWS - h)];
  let [area, middle, out, skin, edge, blown, black] = [0, 0, 0, 0, 0, 0, 0];
  cells.forEach((cell, i) => {
    const [column, row] = [i % GRID_COLUMNS, Math.floor(i / GRID_COLUMNS)];
    const inside =
      clamp(Math.min(column + 1, left + w) - Math.max(column, left)) *
      clamp(Math.min(row + 1, top + h) - Math.max(row, top));
    if (inside <= 0) return;
    // The middle counts most, a little above it more than below. In a band it may be anywhere.
    const u = ((column + 0.5 - left) / w - 0.5) * (isAcross ? 2 : 1);
    const v = ((row + 0.5 - top) / h - 0.45) * 2;
    const near = Math.exp(-1.1 * (u * u + v * v)) * inside;
    area += inside;
    middle += near;
    out += cell.out * near;
    edge += cell.edge * inside;
    if (cell.isWarm) skin += near;
    if (cell.lab[0] > 0.95) blown += inside;
    if (cell.lab[0] < 0.2) black += inside;
  });
  const part = skin / middle;
  return {
    focus: isAcross ? [place, 0.4] : [0.5, place],
    subject: clamp(out / middle / 0.13),
    // Nothing but skin color is a wall, or a desert.
    skin: clamp(part / 0.35) * (part > 0.85 ? 0.4 : 1),
    detail: clamp(edge / area / 0.22),
    blown: blown / area,
    black: black / area,
  };
}

/** The part of a picture to show in a box whose width is `aspect` times its height. */
export function bestCut(frame: Frame, aspect: number): Cut {
  const { cells, cuts } = knownOf(frame);
  // Nobody sees a difference of a hundredth, and a dragged edge would fill the memory.
  const shape = Math.round(Math.log(Math.max(1e-3, aspect)) * 100);
  const found = cuts.get(shape);
  if (found) return found;
  const isAcross = aspect <= frame.aspect;
  const w = isAcross ? Math.max(1, (GRID_COLUMNS * aspect) / frame.aspect) : GRID_COLUMNS;
  const h = isAcross ? GRID_ROWS : Math.max(1, (GRID_ROWS * frame.aspect) / aspect);
  let best: { cut: Cut; value: number } | null = null;
  for (let i = 0; i <= PLACES; i++) {
    const place = i / PLACES;
    const cut = look(cells, w, h, place, isAcross);
    const value = cut.subject + 0.5 * cut.skin + 0.4 * cut.detail - 0.25 * Math.abs(place * 2 - 1);
    if (!best || value > best.value + 1e-9) best = { cut, value };
  }
  const { cut } = best as { cut: Cut };
  if (cuts.size >= MAX_CUTS) cuts.clear();
  cuts.set(shape, cut);
  return cut;
}

/** What a single picture is compared with. */
export interface Reel {
  duration: number;
  /** The size that a small picture of this film usually has, or 0 if there are none. */
  usual: number;
}

export function reelOf(frames: readonly Frame[], duration: number): Reel {
  const sizes = frames.map(({ picture }) => picture.length).sort((a, b) => a - b);
  return { duration, usual: sizes[Math.floor(sizes.length * 0.6)] ?? 0 };
}

/** How well a picture would carry a poster in a box of the given shape. Never negative. */
export function worth(frame: Frame, aspect: number, { duration, usual }: Reel): number {
  const { light, chroma, palette, picture, time } = frame;
  const cut = bestCut(frame, aspect);
  const value =
    cut.subject +
    0.55 * cut.skin +
    0.5 * cut.detail +
    0.45 * clamp((light.high - light.low) / 0.6) +
    0.35 * clamp(chroma / 0.12);
  const seen = clamp((light.mean - 0.2) / 0.22);
  // Blur and empty skies take few bytes. Without pictures nothing is known about it.
  // Most good pictures reach the end of every scale, and then the sharper one wins.
  const size = usual > 0 && picture ? picture.length / usual : 1;
  const sharp = 0.45 + 0.55 * clamp(size) + 0.06 * clamp((size - 1) / 0.5);
  const at = duration > 0 ? time / duration : 0.5;
  // Films begin with names and end with them.
  const place = at < 0.04 ? 0.6 : at > 0.85 ? 0.35 : 1;
  const ground = palette[0];
  const groundLight = ground ? toLab(ground.rgb)[0] : 0.5;
  const isCard =
    !!ground && ground.share > 0.6 && (groundLight < 0.3 || groundLight > 0.93) && chroma < 0.05;
  const isBlown = 1 - 0.7 * clamp((cut.blown - 0.04) / 0.2);
  const isBlack = 1 - 0.6 * clamp((cut.black - 0.35) / 0.4);
  return value * seen * sharp * place * (isCard ? 0.2 : 1) * isBlown * isBlack;
}

/** How different two pictures are, cell by cell. */
function between(p: Frame, q: Frame): number {
  const [a, b] = [knownOf(p).cells, knownOf(q).cells];
  const sum = a.reduce((total, { lab }, i) => {
    const other = (b[i] as Cell).lab;
    return total + Math.hypot(lab[0] - other[0], lab[1] - other[1], lab[2] - other[2]);
  }, 0);
  return sum / a.length;
}
/** Two pictures that differ by less than this show the same place. */
const ANOTHER = 0.15;

/** The best of some frames, by their index, that shows something else than those `taken`. */
export function pickFrom(
  frames: readonly Frame[],
  among: readonly number[],
  aspect: number,
  reel: Reel,
  taken: readonly number[] = [],
): number {
  let best = among[0] ?? 0;
  let most = Number.NEGATIVE_INFINITY;
  for (const i of among) {
    const frame = frames[i] as Frame;
    let value = worth(frame, aspect, reel);
    for (const other of taken) {
      if (value <= most) break;
      value = Math.min(value, value * clamp(between(frame, frames[other] as Frame) / ANOTHER));
    }
    if (value > most) [best, most] = [i, value];
  }
  return best;
}

/** A picture that was picked: its place among the frames, its moment, and the part to show. */
export interface Picked {
  index: number;
  time: number;
  focus: Focus;
}

/**
 * The best pictures of a film for a box whose width is `aspect` times its height, the best one
 * first, each of another moment that looks different from those before it.
 */
export function bestPictures(
  frames: readonly Frame[],
  { duration, aspect, count = 6 }: { duration: number; aspect: number; count?: number },
): Picked[] {
  const reel = reelOf(frames, duration);
  const left = new Set(frames.keys());
  const taken: number[] = [];
  while (taken.length < count && left.size > 0) {
    const index = pickFrom(frames, [...left], aspect, reel, taken);
    taken.push(index);
    left.delete(index);
  }
  return taken.map((index) => {
    const frame = frames[index] as Frame;
    return { index, time: frame.time, focus: bestCut(frame, aspect).focus };
  });
}
