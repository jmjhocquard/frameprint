import { type Lab, labDistance, toLab } from './color.ts';
import type { Frame } from './film.ts';

export interface Act {
  /** Index of the first sample, and one past the last. */
  from: number;
  to: number;
}
type Colors = Pick<Frame, 'average' | 'dominant'>;
type Run = Act & { mean: readonly [Lab, Lab] };

const lengthOf = (run: Act) => run.to - run.from;

const single = (frame: Colors, i: number): Run => ({
  from: i,
  to: i + 1,
  mean: [toLab(frame.average), toLab(frame.dominant)],
});

/** The color variance that joining two runs adds (Ward's method). */
function cost(p: Run, q: Run): number {
  const [m, n] = [lengthOf(p), lengthOf(q)];
  const apart = labDistance(p.mean[0], q.mean[0]) ** 2 + labDistance(p.mean[1], q.mean[1]) ** 2;
  return ((m * n) / (m + n)) * apart;
}

/** The cost of joining run `i` to the next one. Past either end nothing can be joined. */
function costAt(runs: readonly Run[], i: number): number {
  const [p, q] = [runs[i], runs[i + 1]];
  return p && q ? cost(p, q) : Number.POSITIVE_INFINITY;
}

/** Replaces run `i` and the next one with a single run. */
function join(runs: Run[], i: number): void {
  const [p, q] = runs.slice(i, i + 2) as [Run, Run];
  const [m, n] = [lengthOf(p), lengthOf(q)];
  const blend = (side: 0 | 1) =>
    p.mean[side].map(
      (v, k) => (v * m + (q.mean[side][k] as number) * n) / (m + n),
    ) as unknown as Lab;
  runs.splice(i, 2, { from: p.from, to: q.to, mean: [blend(0), blend(1)] });
}

/** Joins the two neighbors that look most alike until `count` runs are left. */
function reduce(runs: Run[], count: number): void {
  while (runs.length > Math.max(1, count)) {
    let best = 0;
    runs.forEach((_, i) => {
      if (costAt(runs, i) < costAt(runs, best)) best = i;
    });
    join(runs, best);
  }
}

/** Joins every run shorter than `shortest` to whichever neighbor it resembles more. */
function absorb(runs: Run[], shortest: number): void {
  while (runs.length > 1) {
    let least = 0;
    runs.forEach((run, i) => {
      if (lengthOf(run) < lengthOf(runs[least] as Run)) least = i;
    });
    if (lengthOf(runs[least] as Run) >= shortest) return;
    join(runs, costAt(runs, least - 1) < costAt(runs, least) ? least - 1 : least);
  }
}

const bare = (runs: readonly Run[]): Act[] => runs.map(({ from, to }) => ({ from, to }));

/**
 * Splits a film into at most `count` runs of samples that look alike. Every sample starts as
 * its own run, so a long quiet stretch stays whole and a short, very different one survives.
 */
export function findActs(frames: readonly Colors[], count: number): Act[] {
  const runs = frames.map(single);
  reduce(runs, count);
  return bare(runs);
}

/**
 * Like `findActs`, but no run is shorter than `shortest` samples. Short runs are absorbed
 * once the obvious neighbors have found each other, and before the last, hardest joins. That
 * way a passage of quick cuts becomes one scene instead of vanishing into those beside it.
 */
export function findScenes(frames: readonly Colors[], count: number, shortest: number): Act[] {
  const runs = frames.map(single);
  reduce(runs, Math.max(count * 2, Math.round(frames.length / 3)));
  absorb(runs, shortest);
  reduce(runs, count);
  return bare(runs);
}
