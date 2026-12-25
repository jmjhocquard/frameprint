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
/** What an untagged file may mean. Browsers and FFmpeg do not guess the same. */
export const MATRICES = ['bt709', 'bt601'];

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

/** The time at which the container starts. */
export async function startOf(file) {
  const args = ['-v', 'error', '-show_entries', 'format=start_time', '-of', 'csv=p=0', file];
  const { stdout } = await run('ffprobe', args);
  return Math.max(0, Number.parseFloat(stdout) || 0);
}

/**
 * The frames from `reach` seconds before a container time to as much after it. One decoder runs at
 * a time, and answers are kept in `cache`, so that several browsers can share them.
 */
export async function around(file, time, reach, matrix, cache) {
  const [from, to] = [Math.max(0, time - reach), time + reach];
  const { size, mtimeMs } = statSync(file);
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

export const distance = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;

/** Neighbors that differ by less than this look the same, and none of them would be a mistake. */
const SAME = 0.35;

/**
 * Compares the grid of the frame that starts at `time` with the reference. `own` is `right` if no
 * neighbor is a better match, `still` if one is but nothing moves, or else `wrong`.
 */
export function judge(near, time, grid) {
  const own = near?.find((f) => Math.abs(f.time - time) < 0.0015);
  if (!own) return { verdict: 'unknown', error: 0, steps: 0 };
  const error = distance(grid, own.grid);
  const best = near.reduce((a, b) => (distance(grid, b.grid) < distance(grid, a.grid) ? b : a));
  const steps = near.indexOf(best) - near.indexOf(own);
  if (best === own) return { verdict: 'right', error, steps };
  return { verdict: distance(best.grid, own.grid) < SAME ? 'still' : 'wrong', error, steps };
}
