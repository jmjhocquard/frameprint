// Tells which frame of a film a picture shows by its edges and textures, whatever its colors are.
//   node tests/accuracy/detail.mjs <chromium|firefox|webkit> <worker|element> <film> <seconds…>
// For the moments that `run.mjs` calls wrong or cannot tell: browsers and FFmpeg may give the same
// frame another brightness, which misleads a comparison of colors, but not one of details.
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromium, firefox, webkit } from '@playwright/test';
import { build } from 'vite';
import { firstPicture } from './reference.mjs';

const run = promisify(execFile);
const [, , browserName, path, film, ...texts] = process.argv;
const [WIDTH, HEIGHT, CELL] = [512, 288, 8];
const BESIDE = 4;

const outDir = mkdtempSync(join(tmpdir(), 'frameprint-detail-'));
const root = fileURLToPath(new URL('.', import.meta.url));
await build({
  ...{ root, configFile: false, base: './', logLevel: 'error' },
  build: { outDir, emptyOutDir: true },
});
const server = http.createServer((request, response) => {
  const name = basename(request.url === '/' ? 'index.html' : request.url);
  const type = { '.html': 'text/html', '.js': 'text/javascript' }[extname(name)];
  try {
    const folder = name === 'index.html' ? outDir : join(outDir, 'assets');
    const body = readFileSync(join(folder, name));
    response.setHeader('content-type', type ?? 'application/octet-stream');
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, resolve));

/** Only what differs from the mean of its cell, so that brightness and contrast do not count. */
function details(gray) {
  const out = new Float64Array(gray.length);
  for (let top = 0; top < HEIGHT; top += CELL) {
    for (let left = 0; left < WIDTH; left += CELL) {
      let sum = 0;
      for (let y = top; y < top + CELL; y++) {
        for (let x = left; x < left + CELL; x++) sum += gray[y * WIDTH + x];
      }
      for (let y = top; y < top + CELL; y++) {
        for (let x = left; x < left + CELL; x++) {
          out[y * WIDTH + x] = gray[y * WIDTH + x] - sum / CELL ** 2;
        }
      }
    }
  }
  return out;
}
/** 1 for the same details, 0 for unrelated ones. */
function likeness(a, b) {
  let [ab, aa, bb] = [0, 0, 0];
  for (let i = 0; i < a.length; i++) {
    ab += a[i] * b[i];
    aa += a[i] ** 2;
    bb += b[i] ** 2;
  }
  return ab / Math.sqrt(aa * bb || 1);
}
const scale = `scale=${WIDTH}:${HEIGHT}:flags=area`;
const gray = ['-pix_fmt', 'gray', '-f', 'rawvideo', 'pipe:1'];
const OUTPUT = { maxBuffer: 1e9, encoding: 'buffer' };

const browser = await { chromium, firefox, webkit }[browserName].launch();
let failures = 0;
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(300_000);
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.setInputFiles('#file', film);
  const seen = await page.evaluate(([t, p]) => window.look(t, p), [texts.map(Number), path]);
  const shift = (await firstPicture(film)) - seen.info.from;
  for (const [i, { time, picture }] of seen.frames.entries()) {
    const { start, end } = seen.moments[i];
    const [at, step] = [start + shift, end - start];
    const jpeg = join(outDir, `${i}.jpg`);
    writeFileSync(jpeg, Buffer.from(picture.split(',')[1], 'base64'));
    const own = await run('ffmpeg', ['-v', 'error', '-i', jpeg, '-vf', scale, ...gray], OUTPUT);
    const mine = details(own.stdout);
    const from = Math.max(0, at - (BESIDE + 0.5) * step);
    const { stdout, stderr } = await run(
      'ffmpeg',
      [
        ...['-copyts', '-ss', `${Math.max(0, from - 1)}`, '-i', film, '-an', '-sn', '-dn'],
        ...['-frames:v', `${BESIDE * 2 + 1}`, '-fps_mode', 'passthrough'],
        ...['-vf', `select='gte(t,${from})',showinfo,${scale}`, ...gray],
      ],
      OUTPUT,
    );
    const times = [...stderr.toString().matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1]));
    const size = WIDTH * HEIGHT;
    // FFmpeg lists frames that it looked at beyond the last one that it wrote.
    const like = times.slice(0, stdout.length / size).map((t, k) => ({
      steps: Math.round((t - at) / step),
      value: likeness(mine, details(stdout.subarray(k * size, (k + 1) * size))),
    }));
    const best = like.reduce((a, b) => (b.value > a.value ? b : a));
    if (best.steps !== 0) failures += 1;
    const listed = like.map(({ steps, value }) => `${steps}: ${value.toFixed(4)}`).join('  ');
    console.log(browserName, basename(film), time.toFixed(3), `shows frame ${best.steps};`, listed);
  }
} finally {
  await browser.close();
  server.close();
  rmSync(outDir, { recursive: true });
}
process.exitCode = failures ? 1 : 0;
