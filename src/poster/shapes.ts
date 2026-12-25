import type { Box, Point } from './scene.ts';

export const f = (value: number): number => {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
};
const at = ([x, y]: Point) => `${f(x)} ${f(y)}`;

export const polyline = (points: readonly Point[]): string =>
  points.map((point, i) => `${i ? 'L' : 'M'}${at(point)}`).join('');
export const polygon = (points: readonly Point[]): string => `${polyline(points)}Z`;

export const boxPath = ({ x, y, w, h }: Box): string =>
  polygon([
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ]);

/** A point on a circle. Angles run clockwise from the top, in turns. */
export const onCircle = (cx: number, cy: number, r: number, turn: number): Point => [
  cx + r * Math.sin(turn * 2 * Math.PI),
  cy - r * Math.cos(turn * 2 * Math.PI),
];

/** An arc as curves, without the command that moves to its start. */
export function arc(cx: number, cy: number, r: number, from: number, to: number): string {
  const count = Math.max(1, Math.ceil(Math.abs(to - from) * 4 - 1e-9));
  const step = (to - from) / count;
  const reach = (4 / 3) * Math.tan((step * 2 * Math.PI) / 4) * r;
  let d = '';
  for (let i = 0; i < count; i++) {
    const [a, b] = [from + step * i, from + step * (i + 1)];
    const [p, q] = [onCircle(cx, cy, r, a), onCircle(cx, cy, r, b)];
    const tangent = (turn: number): Point => [
      Math.cos(turn * 2 * Math.PI) * reach,
      Math.sin(turn * 2 * Math.PI) * reach,
    ];
    const [s, t] = [tangent(a), tangent(b)];
    d += `C${at([p[0] + s[0], p[1] + s[1]])} ${at([q[0] - t[0], q[1] - t[1]])} ${at(q)}`;
  }
  return d;
}

export const circle = (cx: number, cy: number, r: number): string =>
  `M${at(onCircle(cx, cy, r, 0))}${arc(cx, cy, r, 0, 1)}Z`;

/** The part of a ring between two angles, or a slice if `inner` is 0. */
export function sector(
  cx: number,
  cy: number,
  inner: number,
  outer: number,
  from: number,
  to: number,
): string {
  const isWhole = to - from >= 1 - 1e-9;
  const start = `M${at(onCircle(cx, cy, outer, from))}${arc(cx, cy, outer, from, to)}`;
  if (inner <= 0) return isWhole ? `${start}Z` : `${start}L${at([cx, cy])}Z`;
  const back = arc(cx, cy, inner, to, from);
  // The inside runs the other way around, or the nonzero rule would fill it.
  return `${start}${isWhole ? 'ZM' : 'L'}${at(onCircle(cx, cy, inner, to))}${back}Z`;
}

/** A box with round corners. */
export function rounded({ x, y, w, h }: Box, radius: number): string {
  const r = Math.min(radius, w / 2, h / 2);
  if (r <= 0) return boxPath({ x, y, w, h });
  const corner = (cx: number, cy: number, turn: number) =>
    `L${at(onCircle(cx, cy, r, turn))}${arc(cx, cy, r, turn, turn + 0.25)}`;
  return `M${at([x + r, y])}${corner(x + w - r, y + r, 0)}${corner(x + w - r, y + h - r, 0.25)}${corner(x + r, y + h - r, 0.5)}${corner(x + r, y + r, 0.75)}Z`;
}

/** Splits `length` in proportion to `parts`: one more edge than there are parts. */
export function divide(start: number, length: number, parts: readonly number[]): number[] {
  const total = parts.reduce((sum, part) => sum + part, 0) || 1;
  let sum = 0;
  return [
    start,
    ...parts.map((part) => {
      sum += part;
      return start + (length * sum) / total;
    }),
  ];
}

export const even = (count: number): number[] => Array.from({ length: count }, () => 1);

/**
 * A smooth line through points in rising `xs`, as curves. Each slope is the mean of its two
 * neighbors, capped at three times the gentler one (Fritsch and Carlson), so the line never
 * overshoots a point.
 */
export function curve(points: readonly Point[]): string {
  const rise = points.slice(1).map(([x, y], i) => {
    const [px, py] = points[i] as Point;
    return x === px ? 0 : (y - py) / (x - px);
  });
  const slope = points.map((_, i) => {
    const before = rise[i - 1] ?? rise[i] ?? 0;
    const after = rise[i] ?? before;
    if (before * after <= 0) return 0;
    const gentler = Math.min(Math.abs(before), Math.abs(after));
    return Math.sign(before) * Math.min(Math.abs(before + after) / 2, 3 * gentler);
  });
  return rise
    .map((_, i) => {
      const [[x, y], [toX, toY]] = [points[i] as Point, points[i + 1] as Point];
      const third = (toX - x) / 3;
      const [c1, c2] = [y + (slope[i] as number) * third, toY - (slope[i + 1] as number) * third];
      return `C${at([x + third, c1])} ${at([toX - third, c2])} ${at([toX, toY])}`;
    })
    .join('');
}

/** Averages every row with its neighbors, weighted by a bell curve `sigma` rows wide. */
export function blur(rows: readonly (readonly number[])[], sigma: number): number[][] {
  if (sigma <= 0) return rows.map((row) => [...row]);
  const reach = Math.ceil(sigma * 3);
  return rows.map((row, i) => {
    const first = Math.max(0, i - reach);
    const near = rows.slice(first, i + reach + 1);
    const weights = near.map((_, k) => Math.exp(-((first + k - i) ** 2) / (2 * sigma ** 2)));
    const total = weights.reduce((sum, w) => sum + w, 0);
    return row.map(
      (_, c) =>
        near.reduce((sum, r, k) => sum + (r[c] as number) * (weights[k] as number), 0) / total,
    );
  });
}
