import { chroma, type Method, toLab } from '../core/color.ts';
import type { Frame } from '../core/film.ts';
import type { Mode, Selection } from '../core/selection.ts';
import type { PosterDoc } from '../doc/document.ts';
import { setIn } from '../doc/edit.ts';

/** What can be done with single samples of a poster. Moments are named by their time. */

const SAME = 0.002;
const isSame = (a: number, b: number) => Math.abs(a - b) <= SAME;

/**
 * What another way of choosing frames changes. Those that were picked by hand would otherwise all
 * stay in the poster.
 */
export const modeChange = (from: Mode, mode: Mode): Partial<Selection> =>
  from === 'manual' && mode !== 'manual' ? { mode, included: [] } : { mode };

/** The next moment before or after `time` that the poster does not show yet, or `null`. */
export function freeNeighbor(
  frames: readonly Frame[],
  used: readonly number[],
  time: number,
  step: -1 | 1,
): number | null {
  const isFree = (frame: Frame) =>
    (frame.time - time) * step > SAME && !used.some((t) => isSame(t, frame.time));
  const found = step > 0 ? frames.find(isFree) : frames.findLast(isFree);
  return found?.time ?? null;
}

/** Shows another moment in the place of one sample. Its place in the poster stays the same. */
export function swapSample(selection: Selection, time: number, shown: number): Partial<Selection> {
  const { replaced, order } = selection;
  // A sample that was swapped before goes back to the moment that was chosen for it.
  const known = replaced.find((pair) => isSame(pair[1], time));
  const chosen = known ? known[0] : time;
  const others = replaced.filter((pair) => pair !== known && !isSame(pair[0], chosen));
  return {
    replaced: isSame(chosen, shown) ? others : [...others, [chosen, shown]],
    ...(order && { order: order.map((t) => (isSame(t, time) ? shown : t)) }),
  };
}

/** The moment that was chosen before it was swapped for `time`, or `null` if it was not. */
export const swappedFrom = ({ replaced }: Selection, time: number): number | null =>
  replaced.find((pair) => isSame(pair[1], time))?.[0] ?? null;

/** Whether a moment is always in the poster, or never, or if the way of choosing decides. */
export const decide =
  (time: number, use: 'always' | 'never' | 'auto') =>
  (doc: PosterDoc): PosterDoc => {
    const { included, excluded, replaced, order } = doc.selection;
    // A frame that came by a swap goes together with the one it stands for, or that one would
    // bring it back.
    const swaps = use === 'never' ? replaced.filter(([, shown]) => isSame(shown, time)) : [];
    // One that was swapped for another comes back in its place, or asking for it would do nothing.
    const undone = use === 'always' ? replaced.filter(([chosen]) => isSame(chosen, time)) : [];
    // One that was asked for and then swapped hands that over to the one shown, if it is left out.
    const shownFor =
      use === 'never' && included.some((t) => isSame(t, time))
        ? replaced.filter(([chosen]) => isSame(chosen, time))
        : [];
    const over = [...swaps, ...undone, ...shownFor];
    const times = [time, ...swaps.map(([chosen]) => chosen)];
    const without = (all: readonly number[]) =>
      all.filter((t) => !times.some((own) => isSame(own, t)));
    const joined = (all: readonly number[]) => [...without(all), ...times].sort((a, b) => a - b);
    return setIn('selection', {
      included:
        use === 'always'
          ? joined(included)
          : [...without(included), ...shownFor.map(([, shown]) => shown)].sort((a, b) => a - b),
      excluded: use === 'never' ? joined(excluded) : without(excluded),
      ...(over.length > 0 && { replaced: replaced.filter((pair) => !over.includes(pair)) }),
      ...(order &&
        undone.length > 0 && {
          order: order.map((t) => (undone.some(([, shown]) => isSame(shown, t)) ? time : t)),
        }),
    })(doc);
  };

export const ORDERS = [
  { value: 'film', label: 'As in the film' },
  { value: 'reverse', label: 'Last to first' },
  { value: 'light', label: 'Dark to light' },
  { value: 'hue', label: 'By hue' },
  { value: 'shuffle', label: 'Shuffled' },
] as const;
export type Order = (typeof ORDERS)[number]['value'];

/** Grays have no hue worth sorting by, so they come first, from dark to light. */
const GRAY = 0.02;

/** A fixed, even mix: the same number always gives the same order. */
function shuffled<T>(items: readonly T[], seed: number): T[] {
  const mixed = [...items];
  let state = (seed * 2654435761 + 1) >>> 0;
  for (let i = mixed.length - 1; i > 0; i--) {
    state = (Math.imul(state ^ (state >>> 15), 2246822519) + 3266489917) >>> 0;
    const k = Math.floor((state / 2 ** 32) * (i + 1));
    [mixed[i], mixed[k]] = [mixed[k] as T, mixed[i] as T];
  }
  return mixed;
}

/** Times of the samples in another order, or `null` for the order of the film. */
export function orderSamples(
  samples: readonly Frame[],
  order: Order,
  method: Method,
  seed = 1,
): number[] | null {
  const inFilm = samples.toSorted((a, b) => a.time - b.time);
  const times = (frames: readonly Frame[]) => frames.map(({ time }) => time);
  const lightOf = (frame: Frame) => toLab(frame[method])[0];
  const hueOf = (frame: Frame) => {
    const lab = toLab(frame[method]);
    return chroma(lab) < GRAY ? lab[0] - 2 : (Math.atan2(lab[2], lab[1]) / Math.PI + 2) % 2;
  };
  switch (order) {
    case 'film':
      return null;
    case 'reverse':
      return times(inFilm.toReversed());
    case 'light':
      return times(inFilm.toSorted((a, b) => lightOf(a) - lightOf(b)));
    case 'hue':
      return times(inFilm.toSorted((a, b) => hueOf(a) - hueOf(b)));
    case 'shuffle':
      return times(shuffled(inFilm, seed));
  }
}

/** Moves one sample earlier or later in the poster. Returns the order of all of them. */
export function moveSample(samples: readonly Frame[], time: number, step: -1 | 1): number[] {
  const times = samples.map((frame) => frame.time);
  const from = times.findIndex((t) => isSame(t, time));
  const to = from + step;
  if (from < 0 || to < 0 || to >= times.length) return times;
  [times[from], times[to]] = [times[to] as number, times[from] as number];
  return times;
}
