import type { Region } from './color.ts';

/** Bars are video black (16 in 8-bit video, 0 on screen) plus compression noise. */
const BLACK = 28;
/** A line still counts as black when this fraction of it is not. */
const SPECKS = 0.01;
/** Thinner edges than this are encoder padding, not bars. */
const MIN_BARS = 0.02;
/** Bars are centered: their two sides may differ by this fraction of the frame. */
const MAX_SKEW = 0.02;
/** The bars beside an upright phone video in a wide frame take up about this much per side. */
const MAX_SIDE = 0.36;

const isLit = (data: ArrayLike<number>, i: number) =>
  Math.max(data[i] as number, data[i + 1] as number, data[i + 2] as number) > BLACK;

/** Whether `count` pixels, `step` bytes apart, are black but for a few specks. */
function isBlackLine(data: ArrayLike<number>, from: number, step: number, count: number): boolean {
  let lit = 0;
  for (let n = 0; n < count; n++) if (isLit(data, from + n * step)) lit++;
  return lit <= count * SPECKS;
}

/** The smallest region that holds everything lit in the frame, or `null` if it is all black. */
export function litRegion(data: ArrayLike<number>, width: number, height: number): Region | null {
  const row = (y: number) => isBlackLine(data, y * width * 4, 4, width);
  const column = (x: number) => isBlackLine(data, x * 4, width * 4, height);
  let top = 0;
  while (top < height && row(top)) top++;
  if (top === height) return null;
  let bottom = height;
  while (row(bottom - 1)) bottom--;
  let left = 0;
  while (left < width && column(left)) left++;
  let right = width;
  while (right > left && column(right - 1)) right--;
  return right > left ? { x: left, y: top, w: right - left, h: bottom - top } : null;
}

/**
 * Finds the picture inside letterbox or pillarbox bars from the lit regions of several
 * frames. Only edges that are black in all of them and roughly centered count as bars.
 * Returns `null` when there are none.
 */
export function findPicture(
  lit: readonly (Region | null)[],
  width: number,
  height: number,
): Region | null {
  const regions = lit.filter((region) => region !== null);
  if (regions.length === 0) return null;
  const axis = (from: (r: Region) => number, size: (r: Region) => number, length: number) => {
    const start = Math.min(...regions.map(from));
    const end = Math.max(...regions.map((r) => from(r) + size(r)));
    const after = length - end;
    const isBars =
      start + after >= length * MIN_BARS &&
      Math.abs(start - after) <= length * MAX_SKEW &&
      Math.max(start, after) <= length * MAX_SIDE;
    // One more line on each side drops the soft edge between bar and picture.
    return isBars ? { from: start + 1, size: end - start - 2 } : { from: 0, size: length };
  };
  const across = axis(
    (r) => r.x,
    (r) => r.w,
    width,
  );
  const down = axis(
    (r) => r.y,
    (r) => r.h,
    height,
  );
  if (across.size === width && down.size === height) return null;
  return { x: across.from, y: down.from, w: across.size, h: down.size };
}

/** Whether everything lit in a frame lies within the picture, give or take its soft edge. */
export function holds(picture: Region, lit: Region | null): boolean {
  if (!lit) return true;
  const slack = 3;
  return (
    lit.x >= picture.x - slack &&
    lit.y >= picture.y - slack &&
    lit.x + lit.w <= picture.x + picture.w + slack &&
    lit.y + lit.h <= picture.y + picture.h + slack
  );
}
