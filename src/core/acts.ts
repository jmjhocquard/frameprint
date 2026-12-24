import { type Lab, labDistance, toLab } from './color.ts';
import type { Frame } from './film.ts';

export interface Act {
  /** Index of the first sample, and one past the last. */
  from: number;
  to: number;
}

/**
 * Splits a film into at most `count` runs of samples that look alike. Every sample starts as
 * its own run. The two neighbors whose joining adds the least color variance (Ward's method)
 * are merged until `count` are left, so a long quiet stretch stays whole and a short, very
 * different scene survives.
 */
export function findActs(
  frames: readonly Pick<Frame, 'average' | 'dominant'>[],
  count: number,
): Act[] {
  type Run = Act & { mean: readonly [Lab, Lab] };
  const runs: Run[] = frames.map((frame, i) => ({
    from: i,
    to: i + 1,
    mean: [toLab(frame.average), toLab(frame.dominant)],
  }));
  const blend = (p: Run, q: Run, side: 0 | 1): Lab => {
    const [m, n] = [p.to - p.from, q.to - q.from];
    return p.mean[side].map(
      (v, i) => (v * m + (q.mean[side][i] as number) * n) / (m + n),
    ) as unknown as Lab;
  };
  const cost = (p: Run, q: Run) => {
    const [m, n] = [p.to - p.from, q.to - q.from];
    const apart = labDistance(p.mean[0], q.mean[0]) ** 2 + labDistance(p.mean[1], q.mean[1]) ** 2;
    return ((m * n) / (m + n)) * apart;
  };
  while (runs.length > Math.max(1, count)) {
    let best = 0;
    let least = Number.POSITIVE_INFINITY;
    for (let i = 0; i + 1 < runs.length; i++) {
      const c = cost(runs[i] as Run, runs[i + 1] as Run);
      if (c < least) {
        least = c;
        best = i;
      }
    }
    const [p, q] = runs.slice(best, best + 2) as [Run, Run];
    runs.splice(best, 2, { from: p.from, to: q.to, mean: [blend(p, q, 0), blend(p, q, 1)] });
  }
  return runs.map(({ from, to }) => ({ from, to }));
}
