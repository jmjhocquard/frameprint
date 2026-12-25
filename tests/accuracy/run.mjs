// Compares the frames that the engine reads with those that FFmpeg reads.
//   node tests/accuracy/run.mjs <chromium|firefox|webkit> <worker|element> <count> <films…>
// For every sample, FFmpeg decodes the frames around the wanted moment. The sample is right if it
// looks more like the frame at its own time than like any frame beside it.
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromium, firefox, webkit } from '@playwright/test';
import { build } from 'vite';

const [, , browserName, path, countText, ...films] = process.argv;
const count = Number(countText);
const outDir = join(process.env.ACCURACY_OUT ?? '/tmp', `frameprint-accuracy-${process.pid}`);
await build({
  root: fileURLToPath(new URL('.', import.meta.url)),
  configFile: false,
  base: './',
  logLevel: 'error',
  build: { outDir, emptyOutDir: true },
});
const TYPES = { '.html': 'text/html', '.js': 'text/javascript' };
const server = http.createServer((request, response) => {
  const name = request.url === '/' ? '/index.html' : request.url;
  try {
    const body = readFileSync(join(outDir, name.replaceAll('..', '')));
    response.setHeader('content-type', TYPES[extname(name)] ?? 'application/octet-stream');
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, resolve));

const [COLUMNS, ROWS, CELL] = [16, 9, 10];
const [WIDTH, HEIGHT] = [COLUMNS * CELL, ROWS * CELL];
const linear = Float64Array.from({ length: 256 }, (_, v) =>
  v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4,
);
const encoded = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

const run = promisify(execFile);
const OUTPUT = { maxBuffer: 1e9, encoding: 'buffer' };

/** The frames around a container time: their times, and the same grid that the engine makes. */
async function around(file, time, reach) {
  const [from, to] = [Math.max(0, time - reach), time + reach];
  const [{ stdout: list }, { stdout: pixels }] = await Promise.all([
    run(
      'ffprobe',
      [
        ...['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time'],
        ...['-of', 'csv=p=0', '-read_intervals', `${Math.max(0, from - 1)}%${to + 1}`, file],
      ],
      OUTPUT,
    ),
    run(
      'ffmpeg',
      [
        // Without -seek_timestamp, the start of the file would be added to the time.
        ...['-v', 'error', '-copyts', '-seek_timestamp', '1', '-ss', `${Math.max(0, from - 0.5)}`],
        ...['-threads', '2', '-i', file, '-an', '-sn', '-dn', '-to', `${to}`, '-vf'],
        `select='between(t,${from},${to})',scale=${WIDTH}:${HEIGHT}:flags=area`,
        ...['-fps_mode', 'passthrough', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'],
      ],
      OUTPUT,
    ),
  ]);
  const times = [...new Set(list.toString().split('\n').map(Number.parseFloat))]
    .filter((t) => Number.isFinite(t) && t >= from && t <= to)
    .sort((a, b) => a - b);
  const size = WIDTH * HEIGHT * 3;
  if (times.length * size !== pixels.length) return null;
  return times.map((t, n) => {
    const sums = new Float64Array(COLUMNS * ROWS * 3);
    for (let y = 0; y < HEIGHT; y++)
      for (let x = 0; x < WIDTH; x++)
        for (let k = 0; k < 3; k++)
          sums[(Math.floor(y / CELL) * COLUMNS + Math.floor(x / CELL)) * 3 + k] +=
            linear[pixels[n * size + (y * WIDTH + x) * 3 + k]];
    return { time: t, grid: [...sums].map((v) => encoded(v / CELL ** 2)) };
  });
}

/** Runs `work` on every item, a few at a time, and keeps their order. */
async function pool(items, size, work) {
  const results = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await work(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: size }, worker));
  return results;
}

const distance = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;

const browser = await { chromium, firefox, webkit }[browserName].launch();
let failures = 0;
try {
  for (const film of films) {
    const page = await browser.newPage();
    page.setDefaultTimeout(900_000);
    await page.goto(`http://localhost:${server.address().port}/`);
    await page.setInputFiles('#file', film);
    const { stdout } = await run('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=start_time',
      '-of',
      'json',
      film,
    ]);
    const start = JSON.parse(stdout).format.start_time;
    const zero = Math.max(0, Number(start) || 0);
    let result;
    try {
      result = await page.evaluate(([n, p]) => window.read(n, p), [count, path]);
    } catch (error) {
      console.log(browserName, path, basename(film), 'FAILED', error.message.split('\n')[0]);
      failures++;
      continue;
    }
    const tally = { right: 0, still: 0, wrong: 0, unknown: 0 };
    const wrong = [];
    let color = 0;
    const references = await pool(result.frames, 5, ({ time }, i) => {
      const { start, end } = result.moments[i];
      return around(film, time + zero, Math.max(0.02, end - start) * 3.4);
    });
    result.frames.forEach(({ time, grid }, i) => {
      const near = references[i];
      const own = near?.find((f) => Math.abs(f.time - zero - time) < 0.0015);
      if (!own) {
        tally.unknown++;
        wrong.push(`${time.toFixed(3)}: no reference`);
        return;
      }
      const error = distance(grid, own.grid);
      color = Math.max(color, error);
      const best = near.reduce((a, b) => (distance(grid, b.grid) < distance(grid, a.grid) ? b : a));
      if (best === own) tally.right++;
      // Where nothing moves, neighbors look the same, and none of them would be a mistake.
      else if (distance(best.grid, own.grid) < 0.35) tally.still++;
      else {
        tally.wrong++;
        const steps = near.indexOf(best) - near.indexOf(own);
        wrong.push(`${time.toFixed(3)}: ${steps} (${error.toFixed(2)})`);
      }
    });
    failures += tally.wrong + tally.unknown;
    const { info, accuracy, ms } = result;
    console.log(browserName, path, basename(film), JSON.stringify(tally), accuracy);
    console.log(
      `  ${info.container} ${info.codec} ${info.width}x${info.height} ${info.rate.toFixed(3)} fps`,
      `${info.duration.toFixed(3)} s, picture ${info.from.toFixed(3)} to ${info.to.toFixed(3)};`,
      `largest mean color error ${color.toFixed(2)};`,
      Object.entries(ms)
        .map(([k, v]) => `${k} ${Math.round(v)} ms`)
        .join(', '),
    );
    if (wrong.length) console.log('  ', wrong.slice(0, 12).join('  '));
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
process.exitCode = failures ? 1 : 0;
