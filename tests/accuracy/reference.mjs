// What FFmpeg sees around a moment of a film, as the same 16 by 9 grid that the engine measures.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const OUTPUT = { maxBuffer: 1e9, encoding: 'buffer' };
const [COLUMNS, ROWS] = [16, 9];
/** Cells are averaged as light, like in the engine, so they need enough pixels to start from. */
const CELL = 40;
const [WIDTH, HEIGHT] = [COLUMNS * CELL, ROWS * CELL];

const linear = Float64Array.from({ length: 256 }, (_, v) =>
  v <= 10 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
);
const encoded = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

function gridOf(pixels, offset) {
  const sums = new Float64Array(COLUMNS * ROWS * 3);
  for (let y = 0; y < HEIGHT; y++) {
    const row = Math.floor(y / CELL) * COLUMNS;
    for (let x = 0; x < WIDTH; x++) {
      const cell = (row + Math.floor(x / CELL)) * 3;
      const at = offset + (y * WIDTH + x) * 3;
      for (let k = 0; k < 3; k++) sums[cell + k] += linear[pixels[at + k]];
    }
  }
  return [...sums].map((v) => Number(encoded(v / CELL ** 2).toFixed(2)));
}

/** The color matrix that players use: the one the film names, or else the usual one for its size. */
async function matrixOf(file) {
  const { stdout } = await run('ffprobe', [
    ...['-v', 'error', '-select_streams', 'v:0'],
    ...['-show_entries', 'stream=width,height,color_space', '-of', 'json', file],
  ]);
  const { width, height, color_space: named } = JSON.parse(stdout).streams[0];
  if (named === 'bt709') return 'bt709';
  if (['smpte170m', 'bt470bg'].includes(named)) return 'bt601';
  if (named && named !== 'unknown') throw new Error(`No rule for the color matrix ${named}`);
  return width >= 1280 || height > 576 ? 'bt709' : 'bt601';
}

/** The time at which the container starts. */
async function startOf(file) {
  const args = ['-v', 'error', '-show_entries', 'format=start_time', '-of', 'csv=p=0', file];
  const { stdout } = await run('ffprobe', args);
  return Math.max(0, Number.parseFloat(stdout) || 0);
}

/** The time that FFmpeg gives to the first picture. */
export async function firstPicture(file) {
  const { stdout } = await run('ffprobe', [
    ...['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time'],
    ...['-of', 'csv=p=0', '-read_intervals', '%+2', file],
  ]);
  return Math.min(...stdout.split('\n').map(Number.parseFloat).filter(Number.isFinite));
}

/**
 * The frames from `reach` seconds before a container time to as much after it. One decoder runs at
 * a time, and answers are kept in `cache`, so that several browsers can share them.
 */
export async function around(file, time, reach, cache) {
  const [from, to] = [Math.max(0, time - reach), time + reach];
  const { size, mtimeMs } = statSync(file);
  const matrix = await matrixOf(file);
  const key = createHash('sha1')
    .update(JSON.stringify([file, size, mtimeMs, from.toFixed(5), to.toFixed(5), matrix, CELL]))
    .digest('hex');
  mkdirSync(cache, { recursive: true });
  const kept = join(cache, `${key}.json`);
  try {
    return JSON.parse(readFileSync(kept, 'utf8'));
  } catch {
    // Not asked for before.
  }
  const { stdout: list } = await run(
    'ffprobe',
    [
      ...['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time'],
      ...['-of', 'csv=p=0', '-read_intervals', `${Math.max(0, from - 1)}%${to + 1}`, file],
    ],
    OUTPUT,
  );
  const times = [...new Set(list.toString().split('\n').map(Number.parseFloat))]
    .filter((t) => Number.isFinite(t) && t >= from && t <= to)
    .sort((a, b) => a - b);
  if (times.length === 0) return null;
  const { stdout: pixels } = await run(
    'ffmpeg',
    [
      // FFmpeg counts -ss from the start of the file, but -copyts keeps the times of the container.
      ...['-v', 'error', '-copyts', '-ss', `${Math.max(0, from - 0.5 - (await startOf(file)))}`],
      // The end is a number of frames: -to would count from the start of the file too.
      ...['-threads', '2', '-i', file, '-an', '-sn', '-dn', '-frames:v', `${times.length}`],
      '-vf',
      `select='between(t,${from},${to})',` +
        `scale=${WIDTH}:${HEIGHT}:flags=area:in_color_matrix=${matrix}`,
      ...['-fps_mode', 'passthrough', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'],
    ],
    OUTPUT,
  );
  const frameSize = WIDTH * HEIGHT * 3;
  if (times.length * frameSize !== pixels.length) return null;
  const frames = times.map((t, n) => ({ time: t, grid: gridOf(pixels, n * frameSize) }));
  writeFileSync(kept, JSON.stringify(frames));
  return frames;
}

const distance = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;

/** Neighbors that differ by less than this look the same, and none of them would be a mistake. */
const SAME = 0.35;

/** Solves `a x = b` for a small symmetric matrix, by elimination. `b` has three columns. */
function solve(a, b) {
  const n = a.length;
  const rows = a.map((row, i) => [...row, ...b[i]]);
  for (let i = 0; i < n; i++) {
    let pivot = i;
    for (let r = i + 1; r < n; r++) {
      if (Math.abs(rows[r][i]) > Math.abs(rows[pivot][i])) pivot = r;
    }
    [rows[i], rows[pivot]] = [rows[pivot], rows[i]];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const factor = rows[r][i] / rows[i][i];
      for (let c = i; c < n + 3; c++) rows[r][c] -= factor * rows[i][c];
    }
  }
  return rows.map((row, i) => row.slice(n).map((v) => v / row[i]));
}

/** The sums from which the best map from one set of colors to another is found. */
function sums(from, to) {
  const a = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  const b = Array.from({ length: 4 }, () => [0, 0, 0]);
  for (let i = 0; i < from.length; i += 3) {
    const x = [from[i], from[i + 1], from[i + 2], 1];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) a[r][c] += x[r] * x[c];
      for (let c = 0; c < 3; c++) b[r][c] += x[r] * to[i + c];
    }
  }
  return { a, b };
}
const plus = (m, n, sign) => m.map((row, r) => row.map((v, c) => v + sign * n[r][c]));

const mapped = (grid, map) =>
  grid.map((_, i) => {
    const at = i - (i % 3);
    const k = i % 3;
    return grid[at] * map[0][k] + grid[at + 1] * map[1][k] + grid[at + 2] * map[2][k] + map[3][k];
  });

/** The place in `near` that looks most like `grid`, and what that says about the frame at `own`. */
function closest(grid, near, own) {
  const errors = near.map((frame) => distance(grid, frame.grid));
  const best = errors.indexOf(Math.min(...errors));
  const isStill = distance(near[best].grid, near[own].grid) < SAME;
  const verdict = best === own ? 'right' : isStill ? 'still' : 'wrong';
  return { verdict, steps: best - own, error: errors[own] };
}

/**
 * Compares samples with the frames that FFmpeg finds around them. `samples` holds `{ grid, near,
 * own }`, `own` being the place in `near` of the frame that the sample is said to be.
 *
 * `right`: no neighbor looks more like it. `still`: one does, but the two hardly differ.
 * `wrong`: a neighbor looks more like it, whichever way it is compared.
 *
 * `tone`: a neighbor looks more like it only as long as colors are taken as they are. A browser and
 * FFmpeg turn the same frame into slightly different colors, and in a fade or a slow pan that
 * difference is larger than one between neighbors. So one linear map of colors is fitted on all the
 * other samples of the film. If every sample is off by a frame, the map can learn that too, so this
 * verdict proves nothing by itself: `strict` turns it into `wrong`, and `offset` finds such a shift.
 */
export function judge(samples, strict = false) {
  const known = samples.filter(({ near, own }) => near?.[own]);
  const each = new Map(known.map((s) => [s, sums(s.grid, s.near[s.own].grid)]));
  const none = sums([], []);
  const parts = [...each.values()];
  const a = parts.map((p) => p.a).reduce((m, n) => plus(m, n, 1), none.a);
  const b = parts.map((p) => p.b).reduce((m, n) => plus(m, n, 1), none.b);
  // Too few samples, or too few colors, say nothing about a map.
  for (let i = 0; i < 4; i++) a[i][i] += 1e-3;
  return samples.map((sample) => {
    const part = each.get(sample);
    if (!part) return { verdict: 'unknown', steps: 0, error: 0, fitted: 0 };
    const { grid, near, own } = sample;
    const plain = closest(grid, near, own);
    const map = solve(plus(a, part.a, -1), plus(b, part.b, -1));
    const fitted = closest(mapped(grid, map), near, own);
    const isTone = !strict && plain.verdict === 'wrong' && fitted.verdict !== 'wrong';
    return { ...plain, verdict: isTone ? 'tone' : plain.verdict, fitted: fitted.error };
  });
}

/**
 * By how many frames all samples together seem to be off: the step at which their plain errors have
 * the smallest sum. Differences of color weigh on every step alike, so they do not move it.
 */
export function offset(samples, reach = 2) {
  const known = samples.filter(({ near, own }) => near?.[own - reach] && near[own + reach]);
  const steps = Array.from({ length: reach * 2 + 1 }, (_, i) => i - reach);
  const errors = steps.map((step) =>
    known.reduce((sum, { grid, near, own }) => sum + distance(grid, near[own + step].grid), 0),
  );
  return known.length ? steps[errors.indexOf(Math.min(...errors))] : null;
}
