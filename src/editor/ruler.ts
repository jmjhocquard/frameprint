import type { Scene } from '../core/scan.ts';

/** Where a timeline is and what lies around a moment, apart from how it is drawn. */

/** Distances between two labels that are easy to count in: seconds, minutes and hours. */
const STEPS = [
  ...[0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30],
  ...[60, 120, 300, 600, 900, 1800, 3600, 7200],
];

/**
 * Round times to write along a stretch of film, at most `most` of them. Counting starts at the
 * beginning of the film, so labels stay with their moments when the stretch is moved.
 */
export function timeMarks(from: number, to: number, most: number): number[] {
  const length = to - from;
  if (!(length > 0) || most < 1) return [];
  const step = STEPS.find((s) => length / s <= most) ?? Math.ceil(length / most / 3600) * 3600;
  const marks: number[] = [];
  // Counted in whole steps, because adding tenths up drifts away from them.
  for (let n = Math.ceil(from / step - 1e-6); n * step <= to + 1e-6; n++) {
    marks.push(Number((n * step).toFixed(3)));
  }
  return marks.slice(0, Math.floor(most) + 1);
}

/** The place of the scene that is on screen at `time`, or -1 if there are no scenes. */
export function sceneAt(scenes: readonly Scene[], time: number): number {
  const next = scenes.findIndex(({ start }) => start > time);
  return next < 0 ? scenes.length - 1 : Math.max(0, next - 1);
}

/** The scene to go to from `time`. Going back first returns to the start of the present one. */
export function sceneBeside(
  scenes: readonly Scene[],
  frames: readonly { time: number }[],
  time: number,
  step: -1 | 1,
): number | null {
  const firstOf = (scene: Scene | undefined) => scene && frames[scene.from]?.time;
  const here = sceneAt(scenes, time);
  const start = firstOf(scenes[here]);
  if (step < 0 && start !== undefined && time > start + 0.002) return start;
  return firstOf(scenes[here + step]) ?? null;
}

/** At most `count` of the items, evenly from the first to the last. */
export function spread<T>(items: readonly T[], count: number): T[] {
  if (items.length <= count) return [...items];
  if (count < 2) return items.slice(0, Math.max(0, count));
  return Array.from({ length: count }, (_, i) => {
    return items[Math.round((i * (items.length - 1)) / (count - 1))] as T;
  });
}
