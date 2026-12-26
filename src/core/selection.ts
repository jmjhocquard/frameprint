import { chroma, labDistance, toLab } from './color.ts';
import type { Frame } from './film.ts';
import type { Scene, Trait } from './scan.ts';

/**
 * How the samples of a poster are chosen from the moments of a scan:
 * `even`: the same time apart; `scenes`: every scene gets its part, at least one each;
 * `change`: close together where the picture changes, far apart where it rests;
 * `color`: the moments that show the most different colors; `manual`: exactly those picked by hand.
 */
export type Mode = 'even' | 'scenes' | 'change' | 'color' | 'manual';

export interface Selection {
  mode: Mode;
  count: number;
  /** In and out points in seconds; `null` is the start or the end of the film. */
  from: number | null;
  to: number | null;
  /** Leaves out moments that are dark, or empty, or repeat the one before, or the credits. */
  skipDark: boolean;
  skipFlat: boolean;
  skipRepeats: boolean;
  skipCredits: boolean;
  /** These rules give way, one after another, where fewer moments than this would be left. */
  least: number;
  /** Moments, by their time, that are never used, always used, or picked by hand. */
  excluded: readonly number[];
  included: readonly number[];
  /** Samples whose picture has been swapped: the time that was chosen, and the one shown. */
  replaced: readonly (readonly [chosen: number, shown: number])[];
  /** Times in poster order, if it is not the order of the film. */
  order: readonly number[] | null;
}

export const DEFAULT_SELECTION: Selection = {
  mode: 'even',
  count: 72,
  from: null,
  to: null,
  skipDark: true,
  skipFlat: true,
  skipRepeats: true,
  skipCredits: true,
  least: 24,
  excluded: [],
  included: [],
  replaced: [],
  order: null,
};

/** Times from a file or an older scan match a moment that is this close. */
const SAME_TIME = 0.002;

/** Index of the frame at `time`, or -1. `frames` are in the order of the film. */
export function indexAt(frames: readonly Frame[], time: number): number {
  const i = nearestIndex(frames, time);
  const found = frames[i];
  return found && Math.abs(found.time - time) <= SAME_TIME ? i : -1;
}

/** Index of the frame closest to `time`, or -1 if there are none. */
export function nearestIndex(frames: readonly Frame[], time: number): number {
  let [low, high] = [0, frames.length - 1];
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((frames[middle] as Frame).time < time) low = middle + 1;
    else high = middle;
  }
  const [before, after] = [frames[low - 1], frames[low]];
  return before && after && time - before.time <= after.time - time ? low - 1 : after ? low : -1;
}

/**
 * Index of the frame that stands for the part of the film between two times: the closest one to its
 * middle on which something can be seen, or the closest of all if there is none. -1 without frames.
 */
export function standFor(
  frames: readonly Frame[],
  traits: readonly Trait[],
  from: number,
  to: number,
): number {
  const middle = (from + to) / 2;
  const nearest = nearestIndex(frames, middle);
  const distance = (i: number) => Math.abs((frames[i] as Frame).time - middle);
  const isClear = (i: number) => !(traits[i]?.dark || traits[i]?.flat);
  if (nearest < 0 || isClear(nearest)) return nearest;
  let best = -1;
  for (let i = nearestIndex(frames, from); i < frames.length; i++) {
    const { time } = frames[i] as Frame;
    if (time > to) break;
    if (time >= from && isClear(i) && (best < 0 || distance(i) < distance(best))) best = i;
  }
  return best < 0 ? nearest : best;
}

/** `count` items of `pool`, spread evenly by the weight that `weigh` gives each of them. */
function spread(pool: readonly number[], count: number, weigh: (i: number) => number): number[] {
  if (pool.length <= count) return [...pool];
  const sums: number[] = [];
  let total = 0;
  for (const i of pool) {
    total += weigh(i);
    sums.push(total);
  }
  const taken = new Set<number>();
  let at = 0;
  for (let n = 0; n < count; n++) {
    const goal = ((n + 0.5) * total) / count;
    while (at < pool.length - 1 && (sums[at] as number) < goal) at++;
    // Heavy moments are asked for more than once. Their turn goes to the next free one, but
    // enough have to be left for the samples still to come.
    const last = pool.length - (count - n);
    const free = [...taken].length === 0 ? 0 : Math.max(...taken) + 1;
    taken.add(Math.min(last, Math.max(at, free)));
  }
  return [...taken].map((k) => pool[k] as number);
}

/**
 * How much of the film each moment stands for, as a multiple of the usual distance between two.
 * Moments that were read later, close together, count for less, or they would crowd out the rest.
 */
export function timeWeights(frames: readonly Frame[]): number[] {
  const times = frames.map(({ time }) => time);
  const gaps = times.slice(1).map((time, i) => time - (times[i] as number));
  const usual = gaps.toSorted((a, b) => a - b)[gaps.length >> 1];
  if (!usual) return times.map(() => 1);
  return times.map((_, i) => {
    const [before, after] = [gaps[i - 1] ?? gaps[i], gaps[i] ?? gaps[i - 1]] as [number, number];
    // Rounded, so that an even scan gives exactly even weights.
    return Math.max(0.001, Math.round(((before + after) / 2 / usual) * 1000) / 1000);
  });
}

/**
 * Shares `count` out in proportion to `weights`, at least one each and never more than there are.
 */
export function apportion(
  sizes: readonly number[],
  count: number,
  weights: readonly number[] = sizes,
): number[] {
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const weight = weights.reduce((sum, w) => sum + w, 0);
  const wanted = Math.min(count, total);
  const shares = sizes.map((size): number => (size > 0 ? 1 : 0));
  let given = shares.reduce((sum, share) => sum + share, 0);
  while (given < wanted) {
    let neediest = -1;
    let most = Number.NEGATIVE_INFINITY;
    sizes.forEach((size, i) => {
      const share = shares[i] as number;
      const need = ((weights[i] as number) / weight) * wanted - share;
      if (share < size && need > most) [neediest, most] = [i, need];
    });
    shares[neediest] = (shares[neediest] as number) + 1;
    given++;
  }
  // More scenes than samples: the longest ones are kept.
  while (given > wanted) {
    let shortest = -1;
    weights.forEach((length, i) => {
      if (shares[i] && (shortest < 0 || length < (weights[shortest] as number))) shortest = i;
    });
    shares[shortest] = 0;
    given--;
  }
  return shares;
}

/** Picks whatever looks least like all that has been picked, starting from the most colorful. */
function mostDifferent(frames: readonly Frame[], pool: readonly number[], count: number): number[] {
  if (pool.length <= count) return [...pool];
  const labs = pool.map((i) => {
    const { vivid, average } = frames[i] as Frame;
    return [toLab(vivid), toLab(average)] as const;
  });
  let next = 0;
  labs.forEach(([vivid], k) => {
    if (chroma(vivid) > chroma((labs[next] as (typeof labs)[number])[0])) next = k;
  });
  const apart = labs.map(() => Number.POSITIVE_INFINITY);
  const taken: number[] = [];
  while (taken.length < count) {
    taken.push(next);
    const [vivid, average] = labs[next] as (typeof labs)[number];
    let farthest = -1;
    labs.forEach((lab, k) => {
      const distance = labDistance(lab[0], vivid) + labDistance(lab[1], average);
      apart[k] = taken.includes(k) ? -1 : Math.min(apart[k] as number, distance);
      if (farthest < 0 || (apart[k] as number) > (apart[farthest] as number)) farthest = k;
    });
    next = farthest;
  }
  return taken.sort((a, b) => a - b).map((k) => pool[k] as number);
}

export interface Scan {
  frames: readonly Frame[];
  traits: readonly Trait[];
  scenes: readonly Scene[];
}

/**
 * The indexes of the moments that a selection takes from a scan, in poster order. The same scan
 * and selection always give the same answer. It is empty only if nothing is left to choose from.
 * If it is `steady`, a moment that is used or left out by hand takes the place of its neighbor, or
 * gives its place to it. Otherwise all the others are spread anew around it.
 */
export function select(
  { frames, traits, scenes }: Scan,
  selection: Selection,
  isSteady = false,
): number[] {
  const { mode, from, to, skipDark, skipFlat, skipRepeats, skipCredits } = selection;
  const weights = timeWeights(frames);
  const weightOf = (i: number) => weights[i] as number;
  const indexesOf = (times: readonly number[]) =>
    times.map((time) => indexAt(frames, time)).filter((i) => i >= 0);
  const excluded = new Set(indexesOf(selection.excluded));
  const included = [...new Set(indexesOf(selection.included))].filter((i) => !excluded.has(i));

  let chosen: number[];
  if (mode === 'manual') chosen = included;
  else {
    const inRange = frames
      .map((_, i) => i)
      .filter((i) => {
        const { time } = frames[i] as Frame;
        return (
          time >= (from ?? Number.NEGATIVE_INFINITY) && time <= (to ?? Number.POSITIVE_INFINITY)
        );
      });
    const allowed = isSteady ? inRange : inRange.filter((i) => !excluded.has(i));
    // In the order in which they give way: a film of still pictures is better than no film.
    const rules = [
      ...(skipRepeats ? (['repeat'] as const) : []),
      ...(skipFlat ? (['flat'] as const) : []),
      ...(skipDark ? (['dark'] as const) : []),
      ...(skipCredits ? (['credits'] as const) : []),
    ];
    const left = () => allowed.filter((i) => !rules.some((rule) => (traits[i] as Trait)[rule]));
    const enough = Math.min(selection.least, selection.count, allowed.length / 3);
    let good = left();
    while (good.length < enough && rules.length > 0) {
      rules.shift();
      good = left();
    }
    const pool = good.length > 0 ? good : allowed;
    if (isSteady) {
      // What was left out by hand is never taken instead of the rest.
      const rest = pool.some((i) => !excluded.has(i))
        ? pool
        : allowed.filter((i) => !excluded.has(i));
      chosen = settled(choose(mode, rest, selection.count), rest);
    } else {
      const others = pool.filter((i) => !included.includes(i));
      const count = Math.max(0, selection.count - included.length);
      chosen = [...included, ...choose(mode, others, count)];
    }
  }

  /** The same moments, but for those that were decided by hand. */
  function settled(all: readonly number[], pool: readonly number[]): number[] {
    const taken = new Set(all);
    const pairs = selection.replaced.map((pair) => indexesOf(pair));
    // Both sides of a swap belong to it, or one of them would be there twice.
    const paired = new Set(pairs.flat());
    const broughtIn = new Set(pairs.map(([, shown]) => shown));
    const nearest = (among: readonly number[], to: number) => {
      const apart = (i: number) => Math.abs((frames[i] as Frame).time - (frames[to] as Frame).time);
      return among.reduce<number | null>(
        (best, i) => (best === null || apart(i) < apart(best) ? i : best),
        null,
      );
    };
    // One that was swapped is not seen, so leaving it out changes nothing about the one shown.
    const hidden = new Set(
      pairs.filter(([, shown]) => shown !== undefined && !excluded.has(shown)).map(([i]) => i),
    );
    for (const i of all.filter((own) => excluded.has(own) && !hidden.has(own))) {
      taken.delete(i);
      // One that was swapped can stand in as well: then the poster shows what it was swapped for.
      const next = nearest(
        pool.filter((own) => !taken.has(own) && !excluded.has(own) && !broughtIn.has(own)),
        i,
      );
      if (next !== null) taken.add(next);
    }
    // A moment that came by a swap is there already, and one that was swapped keeps its swap.
    const swaps = pairs.filter(([i]) => i !== undefined && (taken.has(i) || included.includes(i)));
    const [swapped, brought] = [0, 1].map((k) => new Set(swaps.map((pair) => pair[k]))) as [
      Set<number>,
      Set<number>,
    ];
    for (const i of included) {
      if (taken.has(i) || brought.has(i)) continue;
      const free = [...taken].filter((own) => !included.includes(own));
      const unswapped = free.filter((own) => !swapped.has(own));
      const last = nearest(unswapped.length > 0 ? unswapped : free, i);
      if (last !== null && taken.size >= selection.count) taken.delete(last);
      taken.add(i);
    }
    // Both sides of a swap can be chosen by themselves. The poster shows one of them, so another
    // moment comes in for the second.
    const shownFor = new Map(pairs.map(([own, shown]) => [own, shown]));
    const seen = new Set<number>();
    for (const i of [...taken]) {
      const shown = shownFor.get(i) ?? i;
      if (!seen.has(shown)) {
        seen.add(shown);
        continue;
      }
      taken.delete(i);
      const isFree = (own: number) =>
        ![taken, excluded, paired, seen].some((known) => known.has(own));
      const next = nearest(pool.filter(isFree), i);
      if (next === null) continue;
      taken.add(next);
      seen.add(next);
    }
    return [...taken];
  }

  function choose(way: Exclude<Mode, 'manual'>, pool: number[], count: number): number[] {
    if (count === 0) return [];
    switch (way) {
      case 'even':
        return spread(pool, count, weightOf);
      case 'change': {
        // Without a floor, a film that never cuts would leave its quiet parts out altogether.
        const mean = pool.reduce((sum, i) => sum + (traits[i] as Trait).change, 0) / pool.length;
        return spread(pool, count, (i) => (traits[i] as Trait).change + mean * 0.25);
      }
      case 'color':
        return mostDifferent(frames, pool, count);
      case 'scenes': {
        const parts = scenes.map((scene) => pool.filter((i) => i >= scene.from && i < scene.to));
        const shares = apportion(
          parts.map((part) => part.length),
          count,
          parts.map((part) => part.reduce((sum, i) => sum + weightOf(i), 0)),
        );
        return parts.flatMap((part, k) => spread(part, shares[k] as number, weightOf));
      }
    }
  }

  const inFilm = [...new Set(chosen)].sort((a, b) => a - b);
  const swaps = new Map(
    selection.replaced
      .map(([chosenTime, shown]) => [indexAt(frames, chosenTime), indexAt(frames, shown)] as const)
      .filter(([a, b]) => a >= 0 && b >= 0),
  );
  const swapped = inFilm.map((i) => swaps.get(i) ?? i);
  const shown = isSteady ? [...new Set(swapped)] : swapped;
  if (!selection.order) return shown;
  // Samples that the custom order does not know stay where the film would put them, at the end.
  const rank = new Map(indexesOf(selection.order).map((i, place) => [i, place]));
  return shown
    .map((i, place) => ({ i, rank: rank.get(i) ?? selection.count + frames.length + place }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ i }) => i);
}
