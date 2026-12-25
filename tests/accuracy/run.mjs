// Compares the frames that the engine reads with those that FFmpeg reads.
//   node tests/accuracy/run.mjs <chromium|firefox|webkit> <worker|element> <count> <films…>
// For every sample, FFmpeg decodes the frames around the wanted moment. The sample is right if it
// looks more like the frame at its own time than like any frame beside it. What the browser read
// is kept in a file, which `compare.mjs` can judge again.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from '@playwright/test';
import { build } from 'vite';
import { compare } from './compare.mjs';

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

const records = join(process.env.ACCURACY_OUT ?? '/tmp', 'frameprint-records');
mkdirSync(records, { recursive: true });

const browser = await { chromium, firefox, webkit }[browserName].launch();
let failures = 0;
try {
  for (const film of films) {
    const page = await browser.newPage();
    page.setDefaultTimeout(900_000);
    await page.goto(`http://localhost:${server.address().port}/`);
    await page.setInputFiles('#file', film);
    let result;
    try {
      result = await page.evaluate(([n, p]) => window.read(n, p), [count, path]);
    } catch (error) {
      console.log(browserName, path, basename(film), 'FAILED', error.message.split('\n')[0]);
      failures++;
      continue;
    }
    const record = { browserName, path, film, ...result };
    writeFileSync(
      join(records, `${browserName}-${path}-${basename(film)}.json`),
      JSON.stringify(record),
    );
    failures += await compare(record);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
process.exitCode = failures ? 1 : 0;
