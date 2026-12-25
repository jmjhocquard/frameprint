// Compares the frames that the engine reads with those that FFmpeg reads.
//   node tests/accuracy/run.mjs <chromium|firefox|webkit> <worker|element> <count> <films…>
// For every sample, FFmpeg decodes the frames around the wanted moment. The sample is right if it
// looks more like the frame at its own time than like any frame beside it.
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from '@playwright/test';
import { build } from 'vite';
import { around, judge, MATRICES, startOf } from './reference.mjs';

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

const cache = join(process.env.ACCURACY_OUT ?? '/tmp', 'frameprint-reference');

const browser = await { chromium, firefox, webkit }[browserName].launch();
let failures = 0;
try {
  for (const film of films) {
    const page = await browser.newPage();
    page.setDefaultTimeout(900_000);
    await page.goto(`http://localhost:${server.address().port}/`);
    await page.setInputFiles('#file', film);
    const zero = await startOf(film);
    let result;
    try {
      result = await page.evaluate(([n, p]) => window.read(n, p), [count, path]);
    } catch (error) {
      console.log(browserName, path, basename(film), 'FAILED', error.message.split('\n')[0]);
      failures++;
      continue;
    }
    // The color matrix is chosen for the film as a whole, by the mean error. It cannot hide a wrong
    // frame, because each sample is still compared with its own neighbors.
    const readings = [];
    for (const matrix of MATRICES) {
      const judged = [];
      for (const [i, { time, grid }] of result.frames.entries()) {
        const { start, end } = result.moments[i];
        const at = time + zero;
        const near = await around(film, at, Math.max(0.02, end - start) * 3.4, matrix, cache);
        judged.push({ time, ...judge(near, at, grid) });
      }
      const mean = judged.reduce((sum, { error }) => sum + error, 0) / judged.length;
      readings.push({ matrix, judged, mean });
    }
    const { matrix, judged, mean } = readings.sort((a, b) => a.mean - b.mean)[0];
    const number = (verdict) => judged.filter((j) => j.verdict === verdict).length;
    const tally = Object.fromEntries(
      ['right', 'still', 'wrong', 'unknown'].map((verdict) => [verdict, number(verdict)]),
    );
    const wrong = judged
      .filter(({ verdict }) => verdict === 'wrong' || verdict === 'unknown')
      .map(({ time, verdict, steps, error }) =>
        verdict === 'wrong'
          ? `${time.toFixed(3)}: ${steps} (${error.toFixed(2)})`
          : `${time.toFixed(3)}: no reference`,
      );
    failures += wrong.length;
    const { info, accuracy, ms } = result;
    console.log(browserName, path, basename(film), JSON.stringify(tally), accuracy);
    console.log(
      `  ${info.container} ${info.codec} ${info.width}x${info.height} ${info.rate.toFixed(3)} fps`,
      `${info.duration.toFixed(3)} s, picture ${info.from.toFixed(3)} to ${info.to.toFixed(3)};`,
      `${matrix}, mean color error ${mean.toFixed(2)};`,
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
